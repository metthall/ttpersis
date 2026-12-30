/**
 * Multinet kart numarası ve yükleme Excel'i (yalnız web / sunucu sürümü).
 * Kart numarası hassas: liste maskeli (son 4 hane); tam numara yalnız "kartgor" izni olanlara gelir.
 * Yükleme Excel'i yalnız ONAYLI ay listesinden, Multinet şablonuyla birebir üretilir; kart eksik/yinelenen kişi varsa dosya üretilmez.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { DosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin } from "@/lib/dogrulama";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { MultinetKartExcelDosya, MultinetKartExcelOnizleme, MultinetKartGecmisSatiri, MultinetKartSatiri, MultinetYuklemeKontrolu, MultinetYuklemeTuru } from "@bordro/db/tipler";
import { islemIzni } from "../../lib/alan-izin";
import { BilgiSeridi, DurumRozeti, FiltreCubugu } from "./YanHaklarOrtak";
import { useVeriTazele } from "@/lib/tazele";

const tl = (kurus: number) => kurustanMetin(kurus) || "0,00";
const TUR_AD: Record<MultinetYuklemeTuru, string> = { TOPLAM: "Tek dosya (yemek + yol toplamı)", YEMEK: "Yalnız yemek", YOL: "Yalnız yol" };

/* ------------------------------------------------------------------ Yükleme Excel'i ------------------------------------------------------------------ */
export function YuklemeExcelPenceresi({ firmaId, yil, ay, acik, kapat }: { firmaId: number; yil: number; ay: number; acik: boolean; kapat: () => void }) {
  const [tur, setTur] = useState<MultinetYuklemeTuru>("TOPLAM");
  const [kontrol, setKontrol] = useState<MultinetYuklemeKontrolu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  useEffect(() => {
    if (!acik) return;
    let iptal = false;
    setKontrol(null); setHata(null);
    window.api["yemek:yuklemeKontrol"](firmaId, yil, ay, tur).then((k) => { if (!iptal) setKontrol(k); }).catch((e) => { if (!iptal) setHata(hataMesaji(e)); });
    return () => { iptal = true; };
  }, [acik, firmaId, yil, ay, tur]);
  const indir = async () => {
    setMesgul(true);
    try {
      const yol = await window.api["yemek:yuklemeExcel"](firmaId, yil, ay, tur);
      toast.success(`Excel hazır${yol ? ` (${yol})` : ""}: ${kontrol?.kisi ?? 0} kişi, ${tl(kontrol?.toplamKurus ?? 0)} ₺`);
    } catch (e) { toast.error(`Excel üretilemedi: ${hataMesaji(e)}`); } finally { setMesgul(false); }
  };
  const sorunVar = !!kontrol?.sorunlar.length;
  const hazir = !!kontrol && kontrol.onayliSatir > 0 && !sorunVar && kontrol.kisi > 0;
  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Multinet yükleme Excel'i · {String(ay).padStart(2, "0")}.{yil}</DialogTitle>
          <DialogDescription>Yalnız ONAYLI yükleme listesinden üretilir. Tutar = karta yüklenecek net tutar (mahsup düşülmüş); tutarı 0 ya da eksi olanlar dosyaya yazılmaz.</DialogDescription>
        </DialogHeader>
        <details className="text-sm" open={tur !== "TOPLAM"}>
          <summary className="cursor-pointer text-muted-foreground">Gelişmiş: yemek ve yolu ayrı dosyalara böl (varsayılan: tek toplam)</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(TUR_AD) as MultinetYuklemeTuru[]).map((t) => (
              <label key={t} className="flex items-center gap-1.5"><input type="radio" name="mn-tur" checked={tur === t} onChange={() => setTur(t)} /> {TUR_AD[t]}</label>
            ))}
          </div>
        </details>
        {tur !== "TOPLAM" && <BilgiSeridi>Ayrı dosyada mahsup önce yemek tutarından düşülür; artan kısmı yoldan düşülür (varsayım — AÇIK, kullanıcıyla doğrulanacak).</BilgiSeridi>}
        {hata && <BilgiSeridi>{hata}</BilgiSeridi>}
        {!kontrol && !hata && <div className="text-sm text-muted-foreground">Kontrol ediliyor…</div>}
        {kontrol && (
          <div className="space-y-2 text-sm">
            {kontrol.onayliSatir === 0 ? <BilgiSeridi>Bu ay için ONAYLI satır yok. Önce yükleme listesini onaylayın.</BilgiSeridi> : (
              <div className="flex flex-wrap items-center gap-3">
                <DurumRozeti ton={sorunVar ? "tehlike" : "bilgi"}>{kontrol.kisi} kişi</DurumRozeti>
                <span>Dosya toplamı: <b className="tabular">{tl(kontrol.toplamKurus)} ₺</b></span>
                {kontrol.sifirAtlanan > 0 && <span className="text-muted-foreground">{kontrol.sifirAtlanan} kişi 0 ya da eksi tutarlı, yazılmayacak</span>}
              </div>
            )}
            {sorunVar && (
              <div className="rounded border border-destructive/40 p-2">
                <div className="mb-1 font-medium text-destructive">Dosya üretilmez — {kontrol.sorunlar.length} kişide kart sorunu var:</div>
                <ul className="max-h-48 overflow-auto text-xs">
                  {kontrol.sorunlar.map((s) => <li key={s.personelId}>{s.ad}{s.sicilNo ? ` (${s.sicilNo})` : ""} — {s.ayrinti}</li>)}
                </ul>
                <div className="mt-1 text-xs text-muted-foreground">Kart numaralarını "Kartlar" sekmesinden girin ya da Excel'den alın.</div>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Kapat</Button>
          <Button disabled={!hazir || mesgul || !islemIzni("multinet.yukle")} onClick={() => void indir()}>
            <FileSpreadsheet className="size-3.5" /> {mesgul ? "Hazırlanıyor…" : "Excel'i indir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Kart numaraları sekmesi ------------------------------------------------------------------ */
export function KartNumaralari({ firmaId, saltOkunur }: { firmaId: number; saltOkunur: boolean }) {
  const [liste, setListe] = useState<MultinetKartSatiri[]>([]);
  const [ara, setAra] = useState("");
  const [duzen, setDuzen] = useState<MultinetKartSatiri | null>(null);
  const [excel, setExcel] = useState<{ dosya: MultinetKartExcelDosya; onizleme: MultinetKartExcelOnizleme } | null>(null);
  const yaz = !saltOkunur && islemIzni("multinet.kartyaz");
  const yenile = useCallback(() => { window.api["yemek:kartlar"](firmaId).then(setListe).catch((e) => toast.error(hataMesaji(e))); }, [firmaId]);
  useEffect(yenile, [yenile]);
  useVeriTazele(yenile);
  const goster = useMemo(() => {
    const a = ara.trim().toLocaleLowerCase("tr-TR");
    return a ? liste.filter((s) => `${s.ad} ${s.sicilNo ?? ""}`.toLocaleLowerCase("tr-TR").includes(a)) : liste;
  }, [liste, ara]);
  const kartli = liste.filter((s) => s.kartMaske).length;
  const excelSec = async () => {
    try {
      const yol = await window.api["dosya:excelSec"]();
      if (yol) await onizle(yol);
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const onizle = async (yol: string) => {
    try { setExcel(await window.api["yemek:kartExcelOnizle"](firmaId, yol)); } catch (e) { toast.error(`Excel okunamadı: ${hataMesaji(e)}`); }
  };
  // Belge Okuyucu'dan gelen dosya
  useBekleyenDosya("yhMultinet", onizle, firmaId);
  const excelUygula = async () => {
    if (!excel) return;
    try {
      const r = await window.api["yemek:kartExcelUygula"](firmaId, excel.dosya.anahtar);
      toast.success(`${r.yeni} yeni, ${r.degisen} değişen kart yazıldı${r.atlanan ? `; ${r.atlanan} satır atlandı` : ""}`);
      setExcel(null); yenile();
    } catch (e) { toast.error(`Kartlar yazılamadı: ${hataMesaji(e)}`); }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <FiltreCubugu>
        <AramaIkonu yerTutucu="Ad ya da sicil ara..." deger={ara} degisti={setAra} />
        <span className="text-muted-foreground">{kartli} / {liste.length} kişide kart var</span>
        <div className="flex-1" />
        {yaz && <DosyadanAl hedefler={["multinet"]} className="h-7 text-xs" />}
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!yaz} onClick={() => void excelSec()}>
          <Upload className="size-3.5" /> Excel'den kart no al
        </Button>
      </FiltreCubugu>
      <BilgiSeridi>Kart numarası hassas veridir: liste yalnız son 4 haneyi gösterir; tam numara için ayrı izin gerekir. Numara metin olarak saklanır (baştaki sıfırlar korunur); aynı firmada tek kişide aktiftir, değişimde eski kart geçmişe kalır.</BilgiSeridi>
      <div className="min-h-0 flex-1 overflow-auto rounded border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted/60 text-left text-xs"><tr><th className="p-2">Sicil</th><th className="p-2">Ad soyad</th><th className="p-2">Kart numarası</th><th className="p-2">Başlangıç</th><th className="p-2" /></tr></thead>
          <tbody>
            {goster.map((s) => (
              <tr key={s.personelId} className="border-t">
                <td className="p-2 tabular">{s.sicilNo ?? "—"}</td>
                <td className="p-2">{s.ad} {s.ayrildi && <DurumRozeti ton="bilgi">ayrıldı</DurumRozeti>}</td>
                <td className="p-2 tabular">{s.kartNo ?? s.kartMaske ?? <span className="text-muted-foreground">— yok —</span>} {s.yinelenen && <DurumRozeti ton="tehlike">yinelenen</DurumRozeti>}</td>
                <td className="p-2 tabular">{s.baslangic ? s.baslangic.split("-").reverse().join(".") : ""}</td>
                <td className="p-2 text-right"><Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setDuzen(s)}>{yaz ? "Düzenle / geçmiş" : "Geçmiş"}</Button></td>
              </tr>
            ))}
            {!goster.length && <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">Kişi yok.</td></tr>}
          </tbody>
        </table>
      </div>
      {duzen && <KartDuzenle firmaId={firmaId} satir={duzen} yaz={yaz} kapat={() => { setDuzen(null); yenile(); }} />}
      <Dialog open={!!excel} onOpenChange={(a) => !a && setExcel(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Kart numaralarını Excel'den al</DialogTitle>
            <DialogDescription>{excel?.dosya.dosya}. Sütunlar başlıktan bulunur: "Kart Numarası" ve "Sicil" ya da "TC". Hatalı satırlar atlanır, aynı dosya ikinci kez kayıt çoğaltmaz.</DialogDescription>
          </DialogHeader>
          {excel?.onizleme.genelHatalar.map((h) => <BilgiSeridi key={h}>{h}</BilgiSeridi>)}
          {excel && !excel.onizleme.genelHatalar.length && (
            <>
              <div className="flex gap-3 text-sm"><span>Yeni: <b>{excel.onizleme.yeni}</b></span><span>Değişen: <b>{excel.onizleme.degisir}</b></span><span>Aynı: <b>{excel.onizleme.ayni}</b></span><span className={excel.onizleme.hatali ? "text-destructive" : ""}>Hatalı: <b>{excel.onizleme.hatali}</b></span></div>
              <div className="max-h-72 overflow-auto rounded border text-xs">
                <table className="w-full"><thead className="bg-muted/60 text-left"><tr><th className="p-1.5">Satır</th><th className="p-1.5">Kimlik</th><th className="p-1.5">Kişi</th><th className="p-1.5">Kart</th><th className="p-1.5">Durum</th></tr></thead>
                  <tbody>{excel.onizleme.satirlar.map((s) => (
                    <tr key={s.satir} className="border-t"><td className="p-1.5 tabular">{s.satir}</td><td className="p-1.5">{s.kimlik}</td><td className="p-1.5">{s.ad ?? "—"}</td><td className="p-1.5 tabular">{s.kartMaske ?? "—"}</td>
                      <td className="p-1.5">{s.durum === "HATA" ? <span className="text-destructive">{s.hata}</span> : s.durum === "YENI" ? "Yeni" : s.durum === "DEGISIR" ? "Kart değişir" : "Aynı"}</td></tr>))}</tbody></table>
              </div>
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setExcel(null)}>Vazgeç</Button>
            <Button disabled={!excel || !!excel.onizleme.genelHatalar.length || excel.onizleme.yeni + excel.onizleme.degisir === 0} onClick={() => void excelUygula()}>Geçerli satırları yaz</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KartDuzenle({ firmaId, satir, yaz, kapat }: { firmaId: number; satir: MultinetKartSatiri; yaz: boolean; kapat: () => void }) {
  const [no, setNo] = useState(satir.kartNo ?? "");
  const [neden, setNeden] = useState("");
  const [gecmis, setGecmis] = useState<MultinetKartGecmisSatiri[]>([]);
  useEffect(() => { window.api["yemek:kartGecmisi"](firmaId, satir.personelId).then(setGecmis).catch(() => setGecmis([])); }, [firmaId, satir.personelId]);
  const kaydet = async (kaldir: boolean) => {
    try {
      const r = await window.api["yemek:kartKaydet"](firmaId, satir.personelId, kaldir ? null : no.trim(), neden.trim() || undefined);
      toast.success(r.sonuc === "AYNI" ? "Kart zaten aynı" : kaldir ? "Kart kaldırıldı" : "Kart kaydedildi");
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{satir.ad}</DialogTitle><DialogDescription>Multinet kart numarası (yalnız rakam, 8–32 hane).</DialogDescription></DialogHeader>
        {yaz ? (
          <div className="space-y-2">
            {satir.kartMaske && !satir.kartNo && <BilgiSeridi>Mevcut kart {satir.kartMaske}. Tam numarayı görme izniniz yok; yeni numara yazarsanız eski kart geçmişe kalır.</BilgiSeridi>}
            <Input inputMode="numeric" autoComplete="off" value={no} onChange={(e) => setNo(e.target.value)} placeholder="Kart numarası" />
            <Input value={neden} onChange={(e) => setNeden(e.target.value)} placeholder="Neden (örn. kart kaybı) — isteğe bağlı" />
          </div>
        ) : <BilgiSeridi>Kart numarası girme izniniz yok.</BilgiSeridi>}
        <div className="text-xs">
          <div className="mb-1 font-medium">Kart geçmişi</div>
          {gecmis.length ? <ul>{gecmis.map((g) => <li key={g.id} className="tabular">{g.kartMaske} · {g.baslangic.split("-").reverse().join(".")} – {g.bitis ? g.bitis.split("-").reverse().join(".") : "aktif"}{g.neden ? ` · ${g.neden}` : ""}</li>)}</ul> : <span className="text-muted-foreground">Kayıt yok.</span>}
        </div>
        <DialogFooter>
          {yaz && satir.kartMaske && <Button variant="outline" onClick={() => void kaydet(true)}>Kartı kaldır</Button>}
          <Button variant="outline" onClick={kapat}>Kapat</Button>
          {yaz && <Button disabled={!no.trim()} onClick={() => void kaydet(false)}>Kaydet</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
