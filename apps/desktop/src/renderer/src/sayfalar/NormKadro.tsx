/**
 * Norm Kadro (dönemli): seçilen ayda her kişinin fiili yeri o ayın puantajındaki lokasyondan (en çok gün) gelir;
 * kişi-ay bazında elle değiştirilebilir. Puantaj yoksa kartın Kadro Lokasyonu kullanılır. Bordroya yazmaz.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Undo2 } from "lucide-react";
import type { NormKadroKisi, NormKadroOzeti } from "@bordro/db/tipler";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { KadroOneriPaneli } from "@/components/KadroOneri";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const SAYFA = 50;
const adSoyad = (k: NormKadroKisi) => `${k.ad} ${k.soyad}`;
const KAYNAK: Record<NormKadroKisi["kaynak"], { ad: string; sinif: string }> = {
  ELLE: { ad: "Elle", sinif: "text-blue-700" },
  PUANTAJ: { ad: "Puantaj", sinif: "text-emerald-700" },
  KART: { ad: "Kart", sinif: "text-muted-foreground" },
  YOK: { ad: "—", sinif: "text-muted-foreground" },
};

function sonBitenAy(): { yil: number; ay: number } {
  const b = new Date();
  return b.getMonth() === 0 ? { yil: b.getFullYear() - 1, ay: 12 } : { yil: b.getFullYear(), ay: b.getMonth() };
}

export default function NormKadro() {
  const saltOkunur = useSaltOkunur();
  const [donem, setDonem] = useState(sonBitenAy);
  const [veri, setVeri] = useState<NormKadroOzeti | null>(null);
  const [acik, setAcik] = useState<Set<number>>(new Set());
  const [hedef, setHedef] = useState<string | null>(null);
  const [kalici, setKalici] = useState(false);
  const [tarih, setTarih] = useState(() => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }));
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [ara, setAra] = useState("");
  const [sayfa, setSayfa] = useState(1);
  const [yalnizSapma, setYalnizSapma] = useState(false);

  const yukle = useCallback(async () => {
    setVeri(await window.api["puantaj:normKadro"](donem.yil, donem.ay));
  }, [donem]);
  useEffect(() => {
    setVeri(null); setSecili(new Set());
    yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  const git = (fark: number) => setDonem((d) => {
    const t = d.yil * 12 + (d.ay - 1) + fark;
    return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
  });

  const isaretle = async (k: NormKadroKisi, disi: boolean) => {
    try {
      await window.api["kayit:guncelle"]("personel", k.personelId, { norm_kadro_disi: disi ? 1 : 0 });
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const ata = async (idler: number[], lok: number | null) => {
    try {
      if (lok !== null && kalici) {
        const gruplar = new Map<number, number[]>();
        for (const l of veri?.lokasyonlar ?? []) for (const k of l.kisiler) if (idler.includes(k.personelId)) gruplar.set(k.firmaId, [...(gruplar.get(k.firmaId) ?? []), k.personelId]);
        for (const k of veri?.kadrosuz ?? []) if (idler.includes(k.personelId)) gruplar.set(k.firmaId, [...(gruplar.get(k.firmaId) ?? []), k.personelId]);
        for (const [firmaId, ids] of gruplar) {
          await window.api["pdks:kadroTasi"](firmaId, ids.map((personelId) => ({ personelId, lokasyonId: lok, tarih, aciklama: "Norm Kadro ekranından kalıcı rotasyon" })));
        }
      }
      await window.api["puantaj:normKadroAta"](donem.yil, donem.ay, idler, lok);
      toast.success(lok === null ? "Elle atama kaldırıldı" : kalici ? `${idler.length} kişiye kalıcı rotasyon yazıldı` : `${idler.length} kişi bu ay için atandı`);
      setSecili(new Set());
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const sec = (id: number) => setAcik((s) => { const y = new Set(s); if (y.has(id)) y.delete(id); else y.add(id); return y; });

  const baslik = (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-lg font-semibold">Norm Kadro</h1>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="outline" onClick={() => git(-1)}><ChevronLeft /></Button>
        <span className="w-32 text-center text-sm font-medium">{AY_ADI[donem.ay - 1]} {donem.yil}</span>
        <Button size="icon" variant="outline" onClick={() => git(1)}><ChevronRight /></Button>
      </div>
    </div>
  );
  if (!veri) return <div className="space-y-3 p-4">{baslik}<div className="text-sm text-muted-foreground">Yükleniyor…</div></div>;

  const secenekler = veri.lokasyonlar.map((l) => ({ deger: String(l.id), etiket: l.ad }));
  const satirlar = veri.lokasyonlar.filter((l) => !yalnizSapma || l.fark !== 0);
  const q = ara.trim().toLocaleLowerCase("tr");
  const filtreli = veri.kadrosuz.filter((k) => !q || `${k.ad} ${k.soyad} ${k.sicil ?? ""} ${k.subeKod} ${k.firmaKod}`.toLocaleLowerCase("tr").includes(q));
  const gorunen = filtreli.slice(0, SAYFA * sayfa);
  const toggle = (id: number) => setSecili((s) => { const y = new Set(s); if (y.has(id)) y.delete(id); else y.add(id); return y; });

  return (
    <div className="space-y-5 p-4">
      {baslik}
      <KadroOneriPaneli degisti={() => { void yukle(); }} />
      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <span>Norm {veri.toplamNorm} · Fiili {veri.toplamFiili} · Yeri belli olmayan {veri.kadrosuz.length} · Sayılmayan {veri.sayilmayan.length}</span>
        <label className="ml-auto flex items-center gap-2 text-foreground">
          <input type="checkbox" checked={yalnizSapma} onChange={(e) => setYalnizSapma(e.target.checked)} /> Yalnız norm ≠ fiili olanlar
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Kişinin yeri, o ayın puantajında en çok çalıştığı lokasyondur; lokasyon eşleştirmesi puantaj aktarımında yapılan kod/ad eşleştirmesine dayanır.
        Dilerseniz kişi bazında elle değiştirebilirsiniz (yalnız bu ay için). Bordroyu etkilemez.
      </p>

      {!saltOkunur && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2">
          <span className="text-xs text-muted-foreground">Kişileri işaretleyin (lokasyon satırlarını açarak ya da aşağıdaki listeden), bu ay için yerini seçin:</span>
          <div className="w-72"><Secim deger={hedef} degisti={setHedef} bos="Atanacak lokasyon" secenekler={secenekler} /></div>
          <label className="flex items-center gap-1 text-xs"><input type="radio" checked={!kalici} onChange={() => setKalici(false)} /> Bu ay için</label>
          <label className="flex items-center gap-1 text-xs"><input type="radio" checked={kalici} onChange={() => setKalici(true)} /> Kalıcı rotasyon</label>
          {kalici && <input type="date" className="h-8 rounded-md border bg-background px-2 text-sm" value={tarih} onChange={(e) => setTarih(e.target.value)} />}
          <Button size="sm" variant="outline" disabled={!hedef || !secili.size || (kalici && !tarih)} onClick={() => ata([...secili], Number(hedef))}>{secili.size} kişiyi ata</Button>
          <Button size="sm" variant="ghost" disabled={!secili.size} onClick={() => setSecili(new Set())}>Seçimi temizle</Button>
        </div>
      )}

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-muted-foreground">
            <th className="w-6" /><th className="py-2">Kod</th><th>Lokasyon</th><th>Firma</th>
            <th className="text-right">Norm</th><th className="text-right">Fiili</th><th className="text-right">Fark</th>
          </tr>
        </thead>
        <tbody>
          {satirlar.map((l) => (
            <Fragment key={l.id}>
              <tr className="cursor-pointer border-b hover:bg-muted/40" onClick={() => sec(l.id)}>
                <td>{l.kisiler.length ? (acik.has(l.id) ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />) : null}</td>
                <td className="py-1.5 font-mono">{l.kod}</td><td>{l.ad}</td><td className="text-muted-foreground">{l.firmaKod}</td>
                <td className="text-right tabular-nums">{l.norm ?? "—"}</td>
                <td className="text-right tabular-nums">{l.fiili}</td>
                <td className={cn("text-right tabular-nums", l.norm !== null && l.fark > 0 && "font-medium text-red-700", l.norm !== null && l.fark < 0 && "font-medium text-amber-700")}>
                  {l.norm === null ? "—" : l.fark > 0 ? `+${l.fark}` : l.fark}
                </td>
              </tr>
              {acik.has(l.id) && l.kisiler.map((k) => (
                <tr key={k.personelId} className="border-b bg-muted/20 text-xs">
                  <td>{!saltOkunur && <input type="checkbox" checked={secili.has(k.personelId)} onChange={() => toggle(k.personelId)} />}</td><td className="py-1 font-mono">{k.sicil ?? "—"}</td>
                  <td>{adSoyad(k)}<div className="text-muted-foreground">{k.dagilim}</div></td>
                  <td className="text-muted-foreground">{k.firmaKod} · {k.subeKod}</td>
                  <td colSpan={2} className={KAYNAK[k.kaynak].sinif}>{KAYNAK[k.kaynak].ad}</td>
                  <td className="text-right">
                    {!saltOkunur && (
                      <>
                        {k.kaynak === "ELLE" && <Button size="sm" variant="ghost" title="Elle atamayı kaldır (puantaja dön)" onClick={() => ata([k.personelId], null)}><Undo2 /></Button>}
                        <Button size="sm" variant="ghost" title="Norm kadroda sayma" onClick={() => isaretle(k, true)}><EyeOff /></Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>

      {veri.kadrosuz.length > 0 && (
        <section>
          <h2 className="mb-1 text-sm font-semibold">Bu ay yeri belli olmayanlar ({veri.kadrosuz.length})</h2>
          <p className="mb-2 text-xs text-muted-foreground">Puantajda lokasyonu bulunamayan ve kartında kadro lokasyonu olmayan kişiler. İşaretleyip tek lokasyon seçerek bu ay için atayın; istemiyorsanız göz düğmesiyle sayımdan çıkarın.</p>
          {!saltOkunur && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <input className="h-8 w-56 rounded-md border bg-background px-2 text-sm" placeholder="Ara (ad, sicil, şube)" value={ara} onChange={(e) => { setAra(e.target.value); setSayfa(1); }} />
              <Button size="sm" variant="ghost" onClick={() => setSecili(new Set(gorunen.map((k) => k.personelId)))}>Görünenleri seç</Button>
            </div>
          )}
          <table className="w-full border-collapse text-sm">
            <tbody>
              {gorunen.map((k) => (
                <tr key={k.personelId} className="border-b">
                  <td className="w-8 py-1">{!saltOkunur && <input type="checkbox" checked={secili.has(k.personelId)} onChange={() => toggle(k.personelId)} />}</td>
                  <td className="w-24 font-mono">{k.sicil ?? "—"}</td>
                  <td>{adSoyad(k)}</td><td className="text-muted-foreground">{k.firmaKod} · {k.subeKod}</td>
                  <td className="w-16 text-right">{!saltOkunur && <Button size="sm" variant="ghost" title="Norm kadroda sayma" onClick={() => isaretle(k, true)}><EyeOff /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtreli.length > gorunen.length && (
            <Button size="sm" variant="ghost" className="mt-1" onClick={() => setSayfa((n) => n + 1)}>Daha fazla göster ({filtreli.length - gorunen.length} kişi daha)</Button>
          )}
        </section>
      )}

      {veri.sayilmayan.length > 0 && (
        <section>
          <h2 className="mb-1 text-sm font-semibold">Norm kadroda sayılmayanlar ({veri.sayilmayan.length})</h2>
          <table className="w-full border-collapse text-sm">
            <tbody>
              {veri.sayilmayan.map((k) => (
                <tr key={k.personelId} className="border-b">
                  <td className="w-24 py-1 font-mono">{k.sicil ?? "—"}</td><td>{adSoyad(k)}</td>
                  <td className="text-muted-foreground">{k.firmaKod} · {k.subeKod}</td>
                  <td className="w-24 text-right">{!saltOkunur && <Button size="sm" variant="ghost" title="Yeniden say" onClick={() => isaretle(k, false)}><Eye /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
