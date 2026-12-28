/** Kişisel kotalar: mağaza mağaza kişinin kotası, satışı ve başarısı. Kota buradan elle değişir; boşaltınca dosyadaki kota döner. */
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { PrimAyi, PrimHucreSonucu, PrimKisiMagazasi, PrimKisiSatiri } from "../../../../shared/api";
import { CokluSecim } from "@/components/CokluSecim";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { Bos, gorevAdi, hucreDegeri, Kart, KisiSec, oran, Tablo, tam, tdN, tdS, thN, thS, yuzde } from "./ortak";

interface Props { veri: PrimAyi; yaz: boolean; kisiAc: (id: number) => void; kisiGeldi: (s: PrimHucreSonucu, personelId: number) => void; eslestirmeyeGit: () => void }
interface Satir { k: PrimKisiSatiri; m: PrimKisiMagazasi }
const YOK = { satisKurus: 0, iadeKurus: 0, netKurus: 0, kotaKurus: 0, dosyaKotaKurus: 0, yuzde: null };

export function KisiselKotalar({ veri, yaz, kisiAc, kisiGeldi, eslestirmeyeGit }: Props) {
  const [ara, setAra] = useState(""), [magaza, setMagaza] = useState<string[]>([]), [yalniz, setYalniz] = useState<string | null>(null);
  const [yeni, setYeni] = useState<number | null>(null);
  const gruplar = useMemo(() => {
    const h = new Map<number, Satir[]>();
    const ekle = (k: PrimKisiSatiri, m: PrimKisiMagazasi) => { const l = h.get(m.magazaId); if (l) l.push({ k, m }); else h.set(m.magazaId, [{ k, m }]); };
    for (const k of veri.kisiler) {
      for (const m of k.magazalar) if (m.kotaKurus || m.dosyaKotaKurus || k.degisiklikler.some((d) => d.hucre === "kot" && d.magazaId === m.magazaId)) ekle(k, m);
      // Kadrosu bu mağazada olan satıcının kotası yoksa da görünür
      for (const g of k.gorevler) if (g.gorev === "SATIS" && g.magazaId !== null && !h.get(g.magazaId)?.some((s) => s.k === k)) ekle(k, k.magazalar.find((m) => m.magazaId === g.magazaId) ?? { ...YOK, magazaId: g.magazaId });
    }
    return h;
  }, [veri.kisiler]);
  const a = ara.trim().toLocaleLowerCase("tr");
  const uyar = ({ k, m }: Satir) => (!a || `${k.adSoyad} ${k.sicil}`.toLocaleLowerCase("tr").includes(a)) && (yalniz !== "kotasiz" || !m.kotaKurus) && (yalniz !== "altinda" || (m.yuzde !== null && Number(m.yuzde) < 1)) && (yalniz !== "ustunde" || (m.yuzde !== null && Number(m.yuzde) >= 1)) && (yalniz !== "elle" || k.degisiklikler.some((d) => d.hucre === "kot" && d.magazaId === m.magazaId));
  const liste = veri.magazalar.filter((m) => !magaza.length || magaza.includes(String(m.id))).map((m) => ({ m, hepsi: gruplar.get(m.id) ?? [], l: (gruplar.get(m.id) ?? []).filter(uyar) })).filter((x) => x.l.length);
  const hepsi = [...gruplar.values()].flat(), kotali = hepsi.filter((s) => s.m.kotaKurus > 0), tutturan = kotali.filter((s) => Number(s.m.yuzde) >= 1).length;
  const bekleyen = veri.eslesmeyenler.filter((e) => e.tur === "kota").length;

  const kotaYaz = async (id: number, ad: string, magazaId: number, girdi: string): Promise<boolean> => {
    try { kisiGeldi(await window.api["prim:hucre"](veri.yil, veri.ay, id, "kot", magazaId, hucreDegeri("kot", girdi)), id); return true; }
    catch (e) { toast.error(`${ad}: ${hataMesaji(e)}`); return false; }
  };
  const sebepYaz = async (k: PrimKisiSatiri, sebep: string) => {
    try { kisiGeldi(await window.api["prim:sebep"](veri.yil, veri.ay, k.personelId, sebep), k.personelId); } catch (e) { toast.error(`${k.adSoyad}: ${hataMesaji(e)}`); }
  };
  return (
    <Kart className="flex min-h-0 flex-col" baslik={`${kotali.length} kişisel kota, ${tutturan} kişi kotasını tutturdu`}
      sag={<div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-44" placeholder="Kişi ya da sicil ara…" aria-label="Kişi ya da sicil ara" value={ara} onChange={(e) => setAra(e.target.value)} />
        <CokluSecim deger={magaza} degisti={setMagaza} bos="Tüm mağazalar" secenekler={veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }))} />
        <Secim className="w-44" deger={yalniz} degisti={setYalniz} bos="Herkes" secenekler={[{ deger: "altinda", etiket: "Kotasının altında" }, { deger: "ustunde", etiket: "Kotasını tutturan" }, { deger: "kotasiz", etiket: "Kotası olmayan" }, { deger: "elle", etiket: "Kotası elle değişen" }]} />
        {yaz && <KisiSec veri={veri} sec={setYeni} yerTutucu="Kişiye kota ver…" className="w-44" />}
      </div>}>
      {bekleyen > 0 && <p className="flex items-center justify-between gap-3 border-b px-4 py-2 text-sm text-amber-700 dark:text-amber-400">Dosyadaki {bekleyen} kotanın kişisi ya da mağazası bulunamadı, burada görünmüyor.<Button size="sm" variant="outline" onClick={eslestirmeyeGit}>Eşleştir</Button></p>}
      {yeni !== null && <YeniKota veri={veri} personelId={yeni} kapat={() => setYeni(null)} kaydet={kotaYaz} />}
      {liste.length ? (
        <Tablo basliklar={<><th className={thS}>Kişi</th><th className={thS}>Görev</th><th className={thN}>Kota (TL)</th><th className={thN}>Net satış (TL)</th><th className={thN}>Fark (TL)</th><th className={thN}>Başarı</th><th className={thN}>Satış primi</th><th className={thS}>Not</th></>}>
          {liste.map(({ m, hepsi, l }) => { const toplam = hepsi.reduce((t, s) => t + s.m.kotaKurus, 0), f = toplam - m.kotaKurus; return (
            <Fragment key={m.id}>
              <tr className="bg-muted/50" data-kota-magaza={m.ad}>
                <td colSpan={8} className="px-3 py-1.5 text-xs">
                  <b className="text-sm font-semibold">{m.ad}</b>
                  <span className="ml-3 text-muted-foreground">Mağaza kotası {tam(m.kotaKurus)} · kişisel kotalar toplamı {tam(toplam)} · mağaza başarısı {m.kotaKurus ? yuzde(m.yuzde) : "–"}</span>
                  {!!toplam && !!f && <span className="ml-2 text-amber-700 dark:text-amber-400">Kişisel toplam {tam(Math.abs(f))} TL {f > 0 ? "fazla" : "eksik"}</span>}
                </td>
              </tr>
              {l.map(({ k, m: s }) => {
                const d = k.degisiklikler.find((x) => x.hucre === "kot" && x.magazaId === m.id), y = Number(s.yuzde), prim = k.sonuc.satirlar.find((r) => r.magazaId === m.id && r.kuralCarpan !== null && r.tur !== "MUDUR");
                return (
                  <tr key={k.personelId}>
                    <td className={tdS}><button type="button" className="text-left font-medium hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}</button>{k.sicil && <small className="ml-2 text-muted-foreground">{k.sicil}</small>}</td>
                    <td className={cn(tdS, "text-xs text-muted-foreground")}>{[...new Set(k.gorevler.map((g) => gorevAdi(g.gorev)))].join(", ") || "–"}</td>
                    <td className={tdN}><KotaHucresi kurus={s.kotaKurus} elle={!!d} yaz={yaz} etiket={`Kota, ${k.adSoyad}, ${m.ad}`} degisti={(g) => kotaYaz(k.personelId, k.adSoyad, m.id, g)} /></td>
                    <td className={tdN}>{tam(s.netKurus)}</td>
                    <td className={tdN}>{s.kotaKurus ? tam(s.netKurus - s.kotaKurus) : "–"}</td>
                    <td className={cn(tdN, "font-semibold", s.yuzde === null ? "text-muted-foreground" : y >= 1 ? "text-emerald-700 dark:text-emerald-400" : y < Number(veri.parametre.magazaEsik) ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400")}>{s.yuzde === null ? "–" : yuzde(s.yuzde)}</td>
                    <td className={tdN}>{prim ? <>{tam(prim.kurus)}<small className="block text-muted-foreground">%{oran(prim.carpan ?? "0")}</small></> : "–"}</td>
                    <td className={cn(tdS, "text-xs")}>
                      {d ? <><span className="text-muted-foreground">Dosyada {tam(s.dosyaKotaKurus)}{d.kuralDegisti && " (sonradan değişti)"}</span><SebepHucresi deger={d.sebep} yaz={yaz} etiket={`Sebep, ${k.adSoyad}`} degisti={(x) => void sebepYaz(k, x)} /></>
                        : !s.kotaKurus && <span className="text-amber-700 dark:text-amber-400">Kotası yok</span>}
                    </td>
                  </tr>);
              })}
            </Fragment>); })}
        </Tablo>
      ) : <Bos>{hepsi.length ? "Bu süzgece uyan kişi yok." : "Kişisel kotalar aylık prim dosyasının Kişisel Kota sayfasından gelir. Dosyayı alınca liste dolar."}</Bos>}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">Kota hücresini boşaltınca dosyadaki kota geri gelir. Değiştirilen kotanın sebebi yazılmadan primler bordroya gönderilmez.</p>
    </Kart>
  );
}

function KotaHucresi({ kurus, elle, yaz, etiket, degisti }: { kurus: number; elle: boolean; yaz: boolean; etiket: string; degisti: (girdi: string) => Promise<boolean> }) {
  const asil = kurus || elle ? tam(kurus) : "";
  const [metin, setMetin] = useState(asil);
  useEffect(() => setMetin(asil), [asil]);
  // Kaydedilemeyen ya da kurala eşit çıkan değer eski hâline döner
  return <Input className={cn("ml-auto h-7 w-28 text-right tabular", elle && "bg-[#f5c400]/30")} aria-label={etiket} placeholder="–" disabled={!yaz} value={metin} onChange={(e) => setMetin(e.target.value)} onBlur={() => metin !== asil && void degisti(metin).then((ok) => { if (!ok) setMetin(asil); })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}
function SebepHucresi({ deger, yaz, etiket, degisti }: { deger: string; yaz: boolean; etiket: string; degisti: (s: string) => void }) {
  const [metin, setMetin] = useState(deger);
  useEffect(() => setMetin(deger), [deger]);
  return <Input className={cn("mt-1 h-7 min-w-44 text-xs", !deger && "border-red-400")} aria-label={etiket} placeholder="Neden değiştirildi?" maxLength={500} disabled={!yaz} value={metin} onChange={(e) => setMetin(e.target.value)} onBlur={() => metin.trim() !== deger && degisti(metin.trim())} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

function YeniKota({ veri, personelId, kapat, kaydet }: { veri: PrimAyi; personelId: number; kapat: () => void; kaydet: (id: number, ad: string, magazaId: number, girdi: string) => Promise<boolean> }) {
  const k = veri.kisiler.find((x) => x.personelId === personelId), ad = k?.adSoyad ?? veri.digerKisiler.find((x) => x.id === personelId)?.ad ?? "Kişi";
  const ilk = k?.gorevler.find((g) => g.magazaId !== null)?.magazaId;
  const [magaza, setMagaza] = useState<string | null>(ilk ? String(ilk) : null), [tutar, setTutar] = useState("");
  return (
    <form className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm" onSubmit={(e) => { e.preventDefault(); void kaydet(personelId, ad, Number(magaza), tutar).then((ok) => { if (ok) kapat(); }); }}>
      <b className="font-medium">{ad}</b>
      <Secim className="w-52" deger={magaza} yerTutucu="Mağaza seçin" degisti={setMagaza} secenekler={veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }))} />
      <Input className="h-8 w-32 text-right tabular" placeholder="Kota (TL)" aria-label="Yeni kota" value={tutar} onChange={(e) => setTutar(e.target.value)} />
      <Button size="sm" type="submit" disabled={!magaza || !tutar.trim()}>Kaydet</Button><Button size="sm" type="button" variant="ghost" onClick={kapat}>Vazgeç</Button>
    </form>
  );
}
