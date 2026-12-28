/**
 * Multinet > Ayrılış Uzlaştırma (yalnız web / sunucu sürümü; gerçek veri).
 * Merkez/Depo ön ödemeli kişilerin ay içi çıkışı: hak edilmeyen tutar → kartta kalandan geri çekim → fazlası maaştan "MULTİNET KESİNTİSİ"
 * (çıkış ayı bordrosuna; net yetmezse kalan "Açık / 196 Avans" olarak izlenir). Muhasebe fişi üretilmez.
 * Kartta kalan tutar elle girilir (Multinet'ten bakılır). Onay bordroya yazar: multinet.onayla + bordro.yaz izni ve dönem kilidi ister.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import type { YemekAyrilisSatiri } from "@bordro/db/tipler";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { islemIzni } from "../../lib/alan-izin";
import { BilgiSeridi, DurumRozeti, OrnekTablo } from "./YanHaklarOrtak";
import { useVeriTazele } from "@/lib/tazele";

const tl = (kurus: number) => kurustanMetin(kurus) || "0,00";
const trTarih = (t: string) => t.split("-").reverse().join(".");

function KartKalanKutusu({ satir, yaz, kaydet }: { satir: YemekAyrilisSatiri; yaz: boolean; kaydet: (kurus: number | null) => Promise<void> }) {
  const [metin, setMetin] = useState(satir.kartKalanKurus == null ? "" : kurustanMetin(satir.kartKalanKurus));
  useEffect(() => setMetin(satir.kartKalanKurus == null ? "" : kurustanMetin(satir.kartKalanKurus)), [satir.kartKalanKurus]);
  if (satir.durum === "ONAYLI" || !yaz) return <span className="tabular text-muted-foreground">{satir.kartKalanKurus == null ? "—" : tl(satir.kartKalanKurus)}</span>;
  const bitir = () => {
    const t = metin.trim();
    let kurus: number | null;
    try { kurus = t === "" ? null : metindenKurus(t); } catch { toast.error("Tutar geçersiz (örnek: 1.250,00)"); return; }
    if (kurus === satir.kartKalanKurus) return;
    void kaydet(kurus);
  };
  return <Input className="h-7 w-28 text-right tabular" inputMode="decimal" placeholder="0,00" value={metin} aria-label={`${satir.ad} kartta kalan tutar`}
    onChange={(e) => setMetin(e.target.value)} onBlur={bitir} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}

export function AyrilisUzlastirma({ firmaId, yil, ay, saltOkunur }: { firmaId: number; yil: number; ay: number; saltOkunur: boolean }) {
  const [satirlar, setSatirlar] = useState<YemekAyrilisSatiri[] | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<number | null>(null);
  const yenile = useCallback(async () => {
    try { setSatirlar(await window.api["yemek:ayrilis"](firmaId, yil, ay)); setHata(null); } catch (e) { setHata(hataMesaji(e)); }
  }, [firmaId, yil, ay]);
  useEffect(() => { setSatirlar(null); void yenile(); }, [yenile]);
  useVeriTazele(yenile);

  const yazar = !saltOkunur && islemIzni("multinet.yaz");
  const onaylar = !saltOkunur && islemIzni("multinet.onayla") && islemIzni("bordro.yaz");
  const calistir = async (pid: number, is: () => Promise<string | void>) => {
    setMesgul(pid);
    try { const m = await is(); if (m) toast.success(m); await yenile(); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(null); }
  };
  const kaydet = (pid: number) => (kurus: number | null) => calistir(pid, async () => { await window.api["yemek:ayrilisKaydet"](firmaId, yil, ay, pid, kurus); });
  const onayla = (s: YemekAyrilisSatiri) => calistir(s.personelId, async () => {
    const r = await window.api["yemek:ayrilisOnayla"](firmaId, yil, ay, s.personelId);
    return `Onaylandı: geri çekim ${tl(r.geriCekimKurus)} ₺, maaştan kesinti ${tl(r.kesintiKurus)} ₺${r.acikKurus ? `, açık (196 Avans) ${tl(r.acikKurus)} ₺` : ""}`;
  });
  const geriAl = (s: YemekAyrilisSatiri) => calistir(s.personelId, async () => {
    const r = await window.api["yemek:ayrilisGeriAl"](firmaId, yil, ay, s.personelId);
    if (r.uyari) toast.warning(r.uyari);
    return "Onay geri alındı";
  });
  const acikKapat = (s: YemekAyrilisSatiri, kapali: boolean) => {
    const not = kapali ? window.prompt("Kapanış notu (örnek: ödendi / sonraki aya kesildi)", s.acikKapanisNotu ?? "") : null;
    if (kapali && not === null) return Promise.resolve();
    return calistir(s.personelId, async () => { await window.api["yemek:ayrilisAcikKapat"](firmaId, yil, ay, s.personelId, kapali, not || null); return kapali ? "Açık kalem kapatıldı" : "Açık kalem yeniden açıldı"; });
  };

  const ton = (s: YemekAyrilisSatiri) => s.durum === "ONERI" ? { ad: "Öneri", ton: "uyari" as const }
    : s.acikKurus && !s.acikKapali ? { ad: "Açık — 196 Avans", ton: "tehlike" as const }
      : s.acikKurus ? { ad: "Açık kapandı", ton: "yesil" as const } : s.kesintiKurus ? { ad: "Maaştan kesildi", ton: "bilgi" as const } : { ad: "Geri çekim", ton: "yesil" as const };

  return (
    <>
      <BilgiSeridi>
        Merkez/Depo ön ödemeli kişilerin ay içi çıkışı <b>çıkış kaydından</b> otomatik listelenir. Hak edilmeyen = kalan takvim günü / ayın takvim günü × aylık tutar (tarihli tarife; onayda sabitlenir).
        Kartta kalan tutarı Multinet'ten bakıp girin: önce o kadarı <b>geri çekilir</b> (bakiye defterine), fazlası çıkış ayı bordrosuna <b>"MULTİNET KESİNTİSİ"</b> olarak netten kesilir
        (SGK/GV/damga matrahını azaltmaz; icra/nafaka/BES/avanstan sonra kalan net kadar). Net yetmezse kalan <b>Açık / 196 Avans</b> görünür, ödenince ya da kesilince kapatılır. Muhasebe fişi üretilmez.
        Onay bordroya yazar; kilitli aya yazılmaz, onay geri alınabilir.
      </BilgiSeridi>
      {hata && <BilgiSeridi>{hata}</BilgiSeridi>}
      {!satirlar && !hata && <div className="text-sm text-muted-foreground">Yükleniyor…</div>}
      {satirlar && satirlar.length === 0 && <BilgiSeridi>Bu ayda Merkez/Depo çıkışı yok.</BilgiSeridi>}
      {satirlar && satirlar.length > 0 && (
        <OrnekTablo
          baslik="Ayrılış Uzlaştırma"
          basliklar={[
            { ad: "Sicil" }, { ad: "Personel" }, { ad: "Çıkış / Ay günü", sag: true }, { ad: "Hak Edilmeyen (₺)", sag: true }, { ad: "Kartta Kalan (₺)", sag: true },
            { ad: "Geri Çekim (₺)", sag: true }, { ad: "Fazla Harcama (₺)", sag: true }, { ad: "Maaştan Kesinti (₺)", sag: true }, { ad: "Açık / 196 (₺)", sag: true },
            { ad: "Durum" }, { ad: "İşlem" },
          ]}
          altBilgi={<span>{satirlar.length} kişi · kartta kalan tutar kullanıcı girişidir</span>}
        >
          {satirlar.map((s) => {
            const d = ton(s);
            const m = mesgul === s.personelId;
            return (
              <tr key={s.personelId} className="hover:bg-accent/40 align-top">
                <td className="px-3 py-2 tabular text-muted-foreground">{s.sicilNo ?? "—"}</td>
                <td className="px-3 py-2">
                  <div className="font-medium">{s.ad}</div>
                  <div className="text-[11px] text-muted-foreground">{s.lokasyonAd ?? ""}</div>
                  {s.uyarilar.map((u) => <div key={u} className="text-[11px] text-amber-700 dark:text-amber-400">⚠ {u}</div>)}
                </td>
                <td className="px-3 py-2 text-right tabular">{trTarih(s.cikisTarihi)} <span className="text-[10px] text-muted-foreground">({s.kalanGun}/{s.ayGunu} gün kalan)</span></td>
                <td className="px-3 py-2 text-right tabular">{tl(s.hakEdilmeyenKurus)}</td>
                <td className="px-3 py-2 text-right"><KartKalanKutusu satir={s} yaz={yazar} kaydet={kaydet(s.personelId)} /></td>
                <td className="px-3 py-2 text-right tabular text-emerald-700 dark:text-emerald-400">{s.geriCekimKurus ? `+${tl(s.geriCekimKurus)}` : "—"}</td>
                <td className="px-3 py-2 text-right tabular">{s.fazlaKurus ? tl(s.fazlaKurus) : "—"}</td>
                <td className="px-3 py-2 text-right tabular">{s.kesintiKurus ? tl(s.kesintiKurus) : "—"}</td>
                <td className={cn("px-3 py-2 text-right tabular", s.acikKurus && !s.acikKapali ? "font-semibold text-red-700 dark:text-red-400" : "text-muted-foreground")}>{s.acikKurus ? tl(s.acikKurus) : "—"}</td>
                <td className="px-3 py-2"><DurumRozeti ton={d.ton}>{d.ad}</DurumRozeti>{s.acikKapanisNotu && <div className="text-[11px] text-muted-foreground">{s.acikKapanisNotu}</div>}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {s.durum === "ONERI" && <Button size="sm" disabled={m || !onaylar || s.kartKalanKurus == null} onClick={() => void onayla(s)}
                    title={onaylar ? (s.kartKalanKurus == null ? "Önce kartta kalan tutarı girin" : "Bordroya yaz ve onayla") : "Bu işlem için izniniz yok (multinet.onayla + bordro.yaz)"}>Onayla</Button>}
                  {s.durum === "ONAYLI" && <Button size="sm" variant="outline" disabled={m || !onaylar} onClick={() => void geriAl(s)}>Geri al</Button>}
                  {s.durum === "ONAYLI" && !!s.acikKurus && <Button size="sm" variant="ghost" className="ml-1" disabled={m || !onaylar} onClick={() => void acikKapat(s, !s.acikKapali)}>{s.acikKapali ? "Yeniden aç" : "Açığı kapat"}</Button>}
                </td>
              </tr>
            );
          })}
        </OrnekTablo>
      )}
    </>
  );
}
