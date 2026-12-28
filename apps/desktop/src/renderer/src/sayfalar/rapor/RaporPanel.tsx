/** Rapor Merkezi sağ paneli: sütun seçimi ve şablonlar, çıktı, odaktaki satırın tüm alanları, rapor özeti. */
import { Download, ListTree, Rows3, Sigma } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { RaporSablonu, RaporTablosu } from "@bordro/db/tipler";
import type { PanelSekme } from "@/components/SagPanel";
import { Input } from "@/components/ui/input";
import { tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const Satir = ({ a, b, kalin }: { a: ReactNode; b: ReactNode; kalin?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Bos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;
const Dugme = ({ children, onClick, devreDisi }: { children: ReactNode; onClick: () => void; devreDisi?: boolean }) => (
  <button type="button" disabled={devreDisi} onClick={onClick} className="h-7 rounded-md border bg-card px-2.5 hover:bg-accent disabled:opacity-40">{children}</button>
);
const deger = (k: RaporTablosu["kolonlar"][number], v: string | number | null | undefined): string => (v == null || v === "" ? "—" : k.tur === "para" ? tl(v as string) : String(v));

export interface RaporPanelVeri {
  rapor: RaporTablosu | null;
  seciliKolonlar: string[] | null;
  kolonSec: (k: string[] | null) => void;
  sablonlar: RaporSablonu[];
  sablonKaydet: (ad: string) => void;
  sablonSil: (id: string) => void;
  odak: Record<string, string | number | null> | null;
  excel: () => void;
  pdf: () => void;
  grafikAcik: boolean;
  grafikDegis: () => void;
}

function KolonIcerik({ v }: { v: RaporPanelVeri }) {
  const [ad, setAd] = useState("");
  const r = v.rapor;
  if (!r) return <Bos>Rapor yüklenince sütunlar burada seçilir.</Bos>;
  const secili = new Set(v.seciliKolonlar?.length ? v.seciliKolonlar : r.kolonlar.map((k) => k.alan));
  const degis = (alan: string) => {
    const s = new Set(secili);
    if (s.has(alan)) s.delete(alan); else s.add(alan);
    v.kolonSec(s.size ? r.kolonlar.filter((k) => s.has(k.alan)).map((k) => k.alan) : null);
  };
  return (
    <>
      <div className="flex gap-1.5"><Dugme onClick={() => v.kolonSec(null)}>Hepsi</Dugme><Dugme onClick={() => v.kolonSec([r.kolonlar[0]!.alan])}>Yalnız ilki</Dugme></div>
      <div className="space-y-0.5">
        {r.kolonlar.map((k) => (
          <label key={k.alan} className="flex cursor-pointer items-center gap-2 py-0.5">
            <input type="checkbox" checked={secili.has(k.alan)} onChange={() => degis(k.alan)} />{k.baslik}
          </label>
        ))}
      </div>
      <Baslik>Şablonlar</Baslik>
      {v.sablonlar.length ? v.sablonlar.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-2">
          <button type="button" className="text-left hover:underline" onClick={() => v.kolonSec(s.kolonlar)}>{s.ad}</button>
          <button type="button" className="text-muted-foreground hover:text-destructive" aria-label={`${s.ad} şablonunu sil`} onClick={() => v.sablonSil(s.id)}>×</button>
        </div>
      )) : <Bos>Bu rapor için kayıtlı şablon yok.</Bos>}
      <div className="flex gap-1.5">
        <Input className="h-7" value={ad} placeholder="Şablon adı" aria-label="Şablon adı" onChange={(e) => setAd(e.target.value)} />
        <Dugme devreDisi={!ad.trim()} onClick={() => { v.sablonKaydet(ad); setAd(""); }}>Kaydet</Dugme>
      </div>
    </>
  );
}

function SatirIcerik({ v }: { v: RaporPanelVeri }) {
  const r = v.rapor;
  if (!r || !v.odak) return <Bos>Tabloda bir satıra basınca tüm alanları burada görünür (gizli sütunlar dahil).</Bos>;
  return <>{r.kolonlar.map((k) => <Satir key={k.alan} a={k.baslik} b={deger(k, v.odak![k.alan])} />)}</>;
}

function CiktiIcerik({ v }: { v: RaporPanelVeri }) {
  const r = v.rapor;
  return (
    <>
      <div className="flex flex-wrap gap-1.5"><Dugme devreDisi={!r} onClick={v.excel}>Excel’e aktar</Dugme><Dugme devreDisi={!r} onClick={v.pdf}>PDF (antetli)</Dugme></div>
      {r && <Satir a="Satır" b={r.satirlar.length} />}
      {r?.grafikler?.length ? <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={v.grafikAcik} onChange={v.grafikDegis} />Grafikleri göster</label> : null}
      <Bos>Çıktıda yalnız seçili sütunlar yer alır.</Bos>
    </>
  );
}

function OzetIcerik({ v }: { v: RaporPanelVeri }) {
  const r = v.rapor;
  if (!r) return <Bos>Rapor yükleniyor…</Bos>;
  return (
    <>
      {r.kpiler?.map((k) => <Satir key={k.etiket} a={k.etiket} b={k.deger} kalin />)}
      {r.toplam && <><Baslik>Toplam</Baslik>{r.kolonlar.filter((k) => r.toplam![k.alan] != null && k.tur !== "metin").map((k) => <Satir key={k.alan} a={k.baslik} b={deger(k, r.toplam![k.alan])} />)}</>}
      {r.uyarilar.map((u) => <div key={u} className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 leading-snug text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{u}</div>)}
      {!r.kpiler?.length && !r.toplam && !r.uyarilar.length && <Bos>Bu rapor için özet yok.</Bos>}
    </>
  );
}

export function raporPanelSekmeleri(v: RaporPanelVeri): PanelSekme[] {
  return [
    { id: "kolon", ikon: ListTree, ad: "Sütunlar ve şablonlar", icerik: <KolonIcerik v={v} /> },
    { id: "satir", ikon: Rows3, ad: "Seçili satır", icerik: <SatirIcerik v={v} /> },
    { id: "cikti", ikon: Download, ad: "Çıktı", icerik: <CiktiIcerik v={v} /> },
    { id: "ozet", ikon: Sigma, ad: "Özet", rozet: v.rapor?.uyarilar.length || undefined, icerik: <OzetIcerik v={v} /> },
  ];
}
