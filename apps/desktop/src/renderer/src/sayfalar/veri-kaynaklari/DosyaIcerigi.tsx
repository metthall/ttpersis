/** Klasördeki dosyaları, Excel sayfasını ve sütunları işaretleyerek seçme. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import type { VeriKaynagiAyar, VeriKaynagiGirdi, VeriKaynagiYapisi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { okunanHedef, secimSinifi, zaman } from "./ortak";

const dizi = (v: VeriKaynagiAyar[string] | undefined): string[] => (Array.isArray(v) ? v : []);
const kucuk = (s: string) => s.toLocaleLowerCase("tr");

function IsaretListesi({ baslik, ogeler, secili, degis, bos }: { baslik: string; ogeler: Array<{ ad: string; ek?: string }>; secili: (ad: string) => boolean; degis: (secilenler: string[]) => void; bos: string }) {
  const [ara, setAra] = useState("");
  const gorunen = ogeler.filter((o) => kucuk(o.ad).includes(kucuk(ara)));
  const degistir = (adlar: string[], isaretli: boolean) => { const g = new Set(adlar); degis(ogeler.filter((o) => (g.has(o.ad) ? isaretli : secili(o.ad))).map((o) => o.ad)); };
  const topluca = (isaretli: boolean) => degistir(gorunen.map((o) => o.ad), isaretli);
  return (
    <fieldset className="min-w-0 rounded border sm:col-span-2">
      <legend className="ml-2 px-1 text-xs">{baslik} ({ogeler.filter((o) => secili(o.ad)).length}/{ogeler.length})</legend>
      <div className="flex flex-wrap items-center gap-1 px-2 pb-1">
        {ogeler.length > 12 && <Input aria-label={`${baslik}: ara`} className="h-7 max-w-48 text-xs" value={ara} placeholder="Ara" onChange={(e) => setAra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />}
        <Button type="button" size="sm" variant="ghost" disabled={!gorunen.length} onClick={() => topluca(true)}>Hepsini işaretle</Button>
        <Button type="button" size="sm" variant="ghost" disabled={!gorunen.length} onClick={() => topluca(false)}>Hepsini kaldır</Button>
      </div>
      <div className="grid max-h-52 gap-x-3 overflow-auto px-2 pb-2 sm:grid-cols-2">
        {gorunen.map((o) => (
          <label key={o.ad} className="flex min-w-0 items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted" title={o.ad}>
            <input type="checkbox" checked={secili(o.ad)} onChange={(e) => degistir([o.ad], e.target.checked)} />
            <span className="truncate">{o.ad}</span>{o.ek && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{o.ek}</span>}
          </label>))}
        {!gorunen.length && <p className="p-1 text-xs text-muted-foreground">{bos}</p>}
      </div>
    </fieldset>
  );
}

/** `tetik` değişince (dosya seçildi, yol yazılıp çıkıldı) liste kendiliğinden gelir. */
export function DosyaIcerigi({ girdi, id, tetik, ayar }: { girdi: VeriKaynagiGirdi; id?: number; tetik: number; ayar: (p: VeriKaynagiAyar) => void }) {
  const [yapi, setYapi] = useState<VeriKaynagiYapisi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const sira = useRef(0), son = useRef(girdi); son.current = girdi;
  const sgk = okunanHedef(girdi.hedef), klasorMu = girdi.tur === "KLASOR", a = girdi.ayar, secimli = klasorMu && !sgk && Array.isArray(a.dosyalar), dosyalar = dizi(a.dosyalar), gizli = dizi(a.gizliSutunlar);

  const getir = useCallback(async () => {
    const g = son.current, no = ++sira.current;
    if (!g.klasor || (g.tur === "EXCEL_DOSYA" && !/\.\w+$/.test(g.desen))) { setYapi(null); return; }
    setYukleniyor(true); setHata(null);
    try {
      const bosSecim = g.tur === "KLASOR" && !dizi(g.ayar.dosyalar).length;   // henüz dosya işaretlenmedi: yalnız liste istenir
      const r = await window.api["vk:yapi"]({ ...g, ad: g.ad.trim().length < 2 ? "Yeni kaynak" : g.ad, gizli: g.gizli || null, ayar: { ...g.ayar, ...(bosSecim ? { dosyalar: null } : {}) } }, id);
      if (no === sira.current) setYapi(r);
    } catch (e) { if (no === sira.current) { setYapi(null); setHata(hataMesaji(e)); } }
    finally { if (no === sira.current) setYukleniyor(false); }
  }, [id]);
  // SGK raporlarında klasördeki bütün PDF/resimler okunur (yalnız yeni gelenler taranır); "işaretlenen dosyalar" kipi anlamsızdır
  useEffect(() => { if (sgk && Array.isArray(a.dosyalar)) ayar({ dosyalar: null }); }, [sgk, a.dosyalar]); // eslint-disable-line react-hooks/exhaustive-deps
  const secilenAnahtar = JSON.stringify(a.dosyalar ?? null);
  useEffect(() => { const t = setTimeout(() => void getir(), 400); return () => clearTimeout(t); }, [getir, tetik, girdi.hedef, girdi.desen, a.sayfa, a.baslikSatiri, secilenAnahtar]);

  const dosyaListesi = yapi ? [...yapi.dosyalar.map((d) => ({ ad: d.ad, ek: zaman(d.degisim) })), ...dosyalar.filter((ad) => !yapi.dosyalar.some((d) => d.ad === ad)).map((ad) => ({ ad, ek: "klasörde yok" }))] : [];
  const icerikVar = yapi && (secimli ? dosyalar.length > 0 : !klasorMu || yapi.dosyalar.length > 0);
  const tabloVar = Boolean(icerikVar && (yapi.sayfalar.length > 0 || yapi.sutunlar.length > 0));
  const bosMesaji = girdi.hedef === null
    ? "Bu klasörde uygun dosya yok."
    : "Bu klasörde Excel ya da tablo dosyası yok. PDF okumak için yukarıdan 'Açılacağı ekran'ı Genel, Belge Okuyucu veya SGK Raporlu Günler seçin.";
  if (sgk) return <div className="flex flex-wrap items-center gap-2 text-xs sm:col-span-2">
    <Button type="button" size="sm" variant="outline" disabled={yukleniyor || !girdi.klasor} onClick={() => void getir()}>{yukleniyor ? <Loader2 className="animate-spin" /> : <RefreshCw />} Klasördeki dosyaları say</Button>
    {yapi && <span>Klasörde {yapi.dosyalar.length}{yapi.dosyalar.length >= 500 ? "+" : ""} {girdi.hedef === "belge" ? "belge" : "PDF/resim dosyası"} var; hepsi okunur, sonraki taramalarda yalnız yeni gelenler okunur.</span>}
    {hata && <span role="alert" className="text-destructive">{hata}</span>}
    {!klasorMu && <span className="text-destructive">Kaynak türü "Klasör" olmalı; klasör seçince otomatik değişir.</span>}
  </div>;
  return <>
    {klasorMu && (
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-2" role="radiogroup" aria-label="Okunacak dosyalar">
        <label className="flex items-center gap-2"><input type="radio" checked={secimli} onChange={() => ayar({ dosyalar: [] })} /> İşaretlediğim dosyalar</label>
        <label className="flex items-center gap-2"><input type="radio" checked={!secimli} onChange={() => ayar({ dosyalar: null })} /> Klasöre en son gelen dosya</label>
      </div>
    )}
    <div className="flex items-center gap-2 text-xs sm:col-span-2">
      <Button type="button" size="sm" variant="outline" disabled={yukleniyor || !girdi.klasor} onClick={() => void getir()}>{yukleniyor ? <Loader2 className="animate-spin" /> : <RefreshCw />} {klasorMu ? "Dosyaları ve sütunları listele" : "Sayfaları ve sütunları listele"}</Button>
      {hata && <span role="alert" className="text-destructive">{hata}</span>}
    </div>
    {secimli && yapi && <IsaretListesi baslik="Dosyalar" ogeler={dosyaListesi} secili={(ad) => dosyalar.includes(ad)} degis={(s) => ayar({ dosyalar: s })} bos={bosMesaji} />}
    {icerikVar && secimli && dosyalar.length > 1 && <p className="text-xs text-muted-foreground sm:col-span-2">Seçilen dosyalar alt alta tek tabloda toplanır; ilk sütunda dosya adı yazar.</p>}
    {tabloVar && <>
      {yapi!.sayfalar.length > 0 && <label className="block space-y-1 text-xs"><span>Sayfa ({yapi!.sayfalar.length} sayfa var)</span>
        <select className={secimSinifi} value={String(a.sayfa ?? "")} onChange={(e) => ayar({ sayfa: e.target.value || null, gizliSutunlar: [] })}>
          <option value="">İlk sayfa ({yapi!.sayfalar[0]})</option>
          {yapi!.sayfalar.map((s) => <option key={s} value={s}>{s}</option>)}
          {!!a.sayfa && !yapi!.sayfalar.includes(String(a.sayfa)) && <option value={String(a.sayfa)}>{String(a.sayfa)} (dosyada yok)</option>}
        </select></label>}
      <label className="block space-y-1 text-xs"><span>Sütun adları kaçıncı satırda</span><Input type="number" min={1} max={100} value={Number(a.baslikSatiri) || ""} onChange={(e) => ayar({ baslikSatiri: Number(e.target.value) || 1, gizliSutunlar: [] })} /></label>
      <IsaretListesi baslik="Gösterilecek sütunlar" ogeler={yapi!.sutunlar.map((ad) => ({ ad }))} secili={(ad) => !gizli.includes(ad)} degis={(s) => { const acik = new Set(s); ayar({ gizliSutunlar: yapi!.sutunlar.filter((x) => !acik.has(x)) }); }} bos="Bu sayfada veri yok." />
    </>}
  </>;
}
