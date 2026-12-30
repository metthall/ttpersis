/**
 * Belge Okuyucu (yalnız web/sunucu sürümü): Excel, CSV, PDF ve taranmış belgeler kayıtlı şablonla okunur, satırlar görülüp onaylanınca alınır.
 * Yapay zekâ kullanılmaz; dosya sunucudan çıkmaz. Şablona uymayan belge tahmin edilmez, "Elle bakılacak" sekmesinde bekler.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, EyeOff, FileScan, FileUp, Loader2, Pencil, RotateCcw, ScanText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { hedefTanimi, type BelgeDurumu, type BelgeHedef, type BelgeSablonu, type GelenBelge } from "@bordro/db/belge-okuyucu";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { zaman } from "./veri-kaynaklari/ortak";
import { Onizleme } from "./belge-oku/Onizleme";
import { SablonTanimla } from "./belge-oku/SablonTanimla";

const DURUM: Record<BelgeDurumu | "VERILDI", { ad: string; sinif: string }> = {
  HAZIR: { ad: "Onay bekliyor", sinif: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  ELLE_BAK: { ad: "Elle bak", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  OKUNAMADI: { ad: "Okunamadı", sinif: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  TAMAM: { ad: "Alındı", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  VERILDI: { ad: "Ekrana verildi", sinif: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300" },
  YOKSAYILDI: { ad: "Yok sayıldı", sinif: "bg-muted text-muted-foreground" },
};
/** Başka ekrana verilen belge "alındı" sayılmaz: kayıt orada onaylanınca yapılır. */
const durumu = (b: GelenBelge) => DURUM[b.durum === "TAMAM" && b.hedef && hedefTanimi(b.hedef).yol === "DIS" ? "VERILDI" : b.durum];
type Sekme = "hazir" | "elle" | "biten" | "sablon";
const hedefAdi = (h: BelgeHedef | null) => (h ? hedefTanimi(h).ad : "");

export default function BelgeOkuyucu() {
  const { acilacakBelge, belgeOkuyucuAc } = useCalisma();
  const saltOkunur = useSaltOkunur(), icerik = islemIzni("alan.tc") && islemIzni("alan.ucret");
  const yazar = !saltOkunur && icerik && islemIzni("belgeoku.yaz"), sablonYazar = icerik && islemIzni("belgeoku.sablon");
  const [bekleyen, setBekleyen] = useState<GelenBelge[] | null>(null), [biten, setBiten] = useState<GelenBelge[]>([]), [sablonlar, setSablonlar] = useState<BelgeSablonu[]>([]);
  const [sekme, setSekme] = useState<Sekme>("hazir"), [acik, setAcik] = useState<{ belge: GelenBelge; kip: "onizle" | "sablon"; sablon?: BelgeSablonu } | null>(null);
  const [okunan, setOkunan] = useState(""), [oneri, setOneri] = useState<BelgeHedef | null>(null), [beklenen, setBeklenen] = useState<{ belge: number; id: number; ad: string } | null>(null), [silinecek, setSilinecek] = useState<BelgeSablonu | null>(null);

  const yukle = useCallback(async () => {
    const [a, b, s] = await Promise.all([window.api["belgeoku:liste"](false), window.api["belgeoku:liste"](true), window.api["belgeoku:sablonlar"]()]);
    setBekleyen(a); setBiten(b); setSablonlar(s);
  }, []);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const ac = (b: GelenBelge) => { if (icerik && b.durum !== "OKUNAMADI") setAcik({ belge: b, kip: b.durum === "ELLE_BAK" ? "sablon" : "onizle" }); };
  const al = async (yollar: readonly string[], hedefler: readonly BelgeHedef[] = [], kisi?: { id: number; ad: string }) => {
    const l: GelenBelge[] = [];
    for (const [i, yol] of yollar.entries()) {
      setOkunan(yollar.length > 1 ? `${i + 1}/${yollar.length} okunuyor…` : "Belge okunuyor…");
      try { l.push(await window.api["belgeoku:yukle"](yol, hedefler.length === 1 ? hedefler[0]! : null)); } catch (e) { toast.error(`${yol.split("/").slice(1).join("/")}: ${hataMesaji(e)}`, { duration: 10_000 }); }
    }
    setOkunan("");
    if (!l.length) return;
    setBeklenen(kisi && l.length === 1 ? { ...kisi, belge: l[0]!.id } : null);
    setSekme(l.some((x) => x.durum === "HAZIR") ? "hazir" : "elle");
    if (l.length === 1) { if (l[0]!.durum === "OKUNAMADI") toast.error(l[0]!.neden ?? "Belge okunamadı", { duration: 10_000 }); else ac(l[0]!); }
    else toast.success(`${l.length} belge okundu: ${l.filter((x) => x.durum === "HAZIR").length} onaya hazır, ${l.filter((x) => x.durum !== "HAZIR").length} elle bakılacak`);
  };
  // "Dosyadan al" ile gelen dosyalar bir kez okunur
  const islenen = useRef<unknown>(null);
  useEffect(() => {
    if (!acilacakBelge || islenen.current === acilacakBelge) return;
    islenen.current = acilacakBelge; belgeOkuyucuAc(null);
    setOneri(acilacakBelge.hedefler[0] ?? null);
    void al(acilacakBelge.yollar, acilacakBelge.hedefler, acilacakBelge.kisi);
  }, [acilacakBelge]); // eslint-disable-line react-hooks/exhaustive-deps -- yalnız yeni istek gelince

  const calistir = async (is: () => Promise<unknown>, mesaj?: string) => { try { await is(); if (mesaj) toast.success(mesaj); } catch (e) { toast.error(hataMesaji(e)); } };
  const hazir = useMemo(() => (bekleyen ?? []).filter((b) => b.durum === "HAZIR"), [bekleyen]), elle = useMemo(() => (bekleyen ?? []).filter((b) => b.durum !== "HAZIR"), [bekleyen]);
  const kapat = () => { setAcik(null); void yukle().catch(() => undefined); };

  if (acik?.kip === "sablon") return <SablonTanimla key={`s${acik.belge.id}`} belge={acik.belge} sablon={acik.sablon ?? null} sablonlar={sablonlar} oneri={oneri} yazar={sablonYazar} secebilir={yazar} kapat={kapat} hazir={(b) => { setAcik({ belge: b, kip: "onizle" }); void yukle().catch(() => undefined); }} />;
  if (acik) return <Onizleme key={`o${acik.belge.id}`} belge={acik.belge} yazar={yazar} beklenen={beklenen?.belge === acik.belge.id ? beklenen : null} kapat={kapat} sablonDegistir={sablonYazar || yazar ? () => setAcik({ belge: acik.belge, kip: "sablon", sablon: sablonlar.find((s) => s.id === acik.belge.sablonId) }) : null} />;

  const liste = sekme === "hazir" ? hazir : sekme === "elle" ? elle : biten;
  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Belge Okuyucu</h1>
          <p className="text-sm text-muted-foreground">Excel, CSV, PDF ve taranmış belgeleri kendi tanımladığınız şablonla okur. Siz onaylamadan hiçbir şey kaydedilmez.</p>
        </div>
        {yazar && <Button size="sm" disabled={!!okunan} onClick={() => void window.api["dosya:belgeSec"]().then((l) => { setOneri(null); if (l.length) void al(l); })}>{okunan ? <Loader2 className="animate-spin" /> : <FileUp />} {okunan || "Belge yükle"}</Button>}
      </div>
      {!icerik && <p className="rounded border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">Belgelerin içini görmek için TC ve ücret görme izni gerekir; siz yalnız listeyi görüyorsunuz.</p>}

      <Tabs value={sekme} onValueChange={(v) => setSekme(v as Sekme)}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="hazir">Onay bekleyen ({hazir.length})</TabsTrigger>
          <TabsTrigger value="elle">Elle bakılacak ({elle.length})</TabsTrigger>
          <TabsTrigger value="biten">Biten</TabsTrigger>
          <TabsTrigger value="sablon">Şablonlar ({sablonlar.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      {sekme === "sablon" ? (
        <ul className="divide-y rounded-lg border" data-belge-sablonlar>
          {sablonlar.map((s) => { const ornek = [...(bekleyen ?? []), ...biten].find((b) => b.sablonId === s.id); return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1"><span className="font-medium">{s.ad}</span>{!s.aktif && <span className="ml-2 text-xs text-muted-foreground">kapalı</span>}
                <span className="block truncate text-xs text-muted-foreground">{hedefAdi(s.tanim.hedef)} · {s.tanim.bicim === "TABLO" ? "tablo" : "form"} · {Object.keys(s.tanim.alanlar).length} alan · {s.olusturan}, {zaman(s.guncelleme)}</span></span>
              {sablonYazar && <>
                <Button size="sm" variant="ghost" onClick={() => void calistir(() => window.api["belgeoku:sablonKaydet"]({ id: s.id, ad: s.ad, tanim: s.tanim, aktif: !s.aktif }), s.aktif ? "Şablon kapatıldı" : "Şablon açıldı")}>{s.aktif ? "Kapat" : "Aç"}</Button>
                <Button size="sm" variant="ghost" disabled={!ornek} title={ornek ? "Bu şablonla okunmuş son belge üzerinde düzenlenir" : "Düzenlemek için bu düzende bir belge yükleyin"} onClick={() => ornek && setAcik({ belge: ornek, kip: "sablon", sablon: s })}><Pencil /> Düzenle</Button>
                <Button size="icon" variant="ghost" title="Şablonu sil" aria-label={`${s.ad} şablonunu sil`} onClick={() => setSilinecek(s)}><Trash2 /></Button>
              </>}
            </li>); })}
          {!sablonlar.length && <li className="p-8 text-center text-sm text-muted-foreground">Henüz şablon yok. Bir belge yükleyin; hangi alanın nerede olduğunu bir kez gösterirsiniz, aynı düzendeki sonraki belgeler kendiliğinden okunur.</li>}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-lg border" data-belge-liste>
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Belge</th><th className="px-3 py-2 font-medium">Durum</th><th className="px-3 py-2 font-medium">Ne için</th><th className="px-3 py-2 text-right font-medium">Kayıt</th><th className="px-3 py-2 font-medium">Geldi</th><th className="w-24" /></tr></thead>
            <tbody>
              {liste.map((b) => (
                <tr key={b.id} className={cn("border-t align-top", icerik && b.durum !== "OKUNAMADI" && "cursor-pointer hover:bg-muted/40")} onClick={() => ac(b)}>
                  <td className="px-4 py-2"><button type="button" className="text-left font-medium" disabled={!icerik || b.durum === "OKUNAMADI"}>{b.dosyaAdi}</button><span className="block text-xs text-muted-foreground">{b.kaynak ? `${b.kaynak} klasöründen` : "Elle yüklendi"}{b.ocr ? " · taranmış belge" : ""}</span></td>
                  <td className="px-3 py-2"><span className={cn("rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", durumu(b).sinif)}>{durumu(b).ad}</span>{(b.neden || b.sonuc) && <span className="mt-1 block max-w-md text-xs text-muted-foreground">{b.neden ?? b.sonuc}</span>}</td>
                  <td className="px-3 py-2">{hedefAdi(b.hedef)}{b.sablon && <span className="block text-xs text-muted-foreground">{b.sablon}</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.satirSayisi || ""}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{zaman(b.islemZaman ?? b.olusturma)}{b.islemKullanici && <span className="block text-xs">{b.islemKullanici}</span>}</td>
                  <td className="px-2 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                    <span className="flex justify-end">
                      {icerik && <Button size="icon" variant="ghost" title="Belgenin aslını aç" aria-label={`${b.dosyaAdi}: aslını aç`} onClick={() => void calistir(() => window.api["belgeoku:dosya"](b.id))}><FileScan /></Button>}
                      {yazar && sekme === "biten" && <Button size="icon" variant="ghost" title="Yeniden aç" aria-label={`${b.dosyaAdi}: yeniden aç`} onClick={() => void calistir(() => window.api["belgeoku:yenidenAc"](b.id), "Belge yeniden açıldı")}><RotateCcw /></Button>}
                      {yazar && sekme !== "biten" && <Button size="icon" variant="ghost" title="Yok say" aria-label={`${b.dosyaAdi}: yok say`} onClick={() => void calistir(() => window.api["belgeoku:yoksay"](b.id), "Belge listeden kaldırıldı; Biten sekmesinden geri açılabilir")}><EyeOff /></Button>}
                      {icerik && b.durum !== "OKUNAMADI" && <ChevronRight className="mt-2.5 size-4 text-muted-foreground" />}
                    </span>
                  </td>
                </tr>))}
              {bekleyen && !liste.length && <tr><td colSpan={6} className="p-10 text-center text-sm text-muted-foreground"><ScanText className="mx-auto mb-2 size-6" />{sekme === "biten" ? "Biten belge yok." : sekme === "elle" ? "Elle bakılacak belge yok." : "Onay bekleyen belge yok. Belge yükleyin ya da Veri Kaynakları'nda bir klasörü Belge Okuyucu'ya bağlayın; klasöre düşen dosyalar buraya gelir."}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {(sekme === "hazir" || sekme === "elle") && !!liste.length && <p className="text-xs text-muted-foreground">90 gün onaylanmayan belgenin dosyası silinir; kaydı Biten sekmesine geçer.</p>}
      {sekme === "biten" && <p className="text-xs text-muted-foreground">Biten belgelerin dosyası 30 gün sonra silinir; kayıt burada kalır.</p>}
      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`"${silinecek?.ad ?? ""}" silinsin mi?`} aciklama="Bu şablonla onay bekleyen belgeler Elle bakılacak sekmesine düşer. Alınmış kayıtlar değişmez." onayla={() => calistir(() => window.api["belgeoku:sablonSil"](silinecek!.id), "Şablon silindi")} />
    </div>
  );
}
