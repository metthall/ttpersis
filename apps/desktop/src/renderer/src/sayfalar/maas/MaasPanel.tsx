/** Elektronik Tablo sağ paneli: Biçim, Sırala (çok düzeyli + özel liste), Hücre, Sürüm, Aktar sekmelerinin içeriği. */
import { useState } from "react";
import { ArrowDownUp, Download, History, Info, Paintbrush, Plus, X } from "lucide-react";
import type { PanelSekme } from "@/components/SagPanel";
import { cn } from "@/lib/utils";
import type { Bicim, Stil } from "./formul";
import type { SiraDuzeyi } from "./duzen";

const YAZI_TIPLERI = [{ ad: "Varsayılan", css: "" }, { ad: "Arial", css: "Arial, Helvetica, sans-serif" }, { ad: "Calibri", css: "Calibri, Carlito, sans-serif" }, { ad: "Mono", css: "ui-monospace, monospace" }];
const PUNTOLAR = [9, 10, 11, 12, 14, 16];
const DOLGULAR = ["", "#fef3c7", "#dcfce7", "#fee2e2", "#dbeafe", "#e2e8f0"];
const YAZI_RENKLERI = ["", "#c2410c", "#1d4ed8", "#15803d", "#7e22ce", "#64748b"];

export interface OzelListe { ad: string; degerler: string }
const LISTE_ANAHTAR = "maas:ozelListeler";
export function ozelListeleriOku(): OzelListe[] {
  try { const v = JSON.parse(localStorage.getItem(LISTE_ANAHTAR) ?? "null"); if (Array.isArray(v)) return v; } catch { /* yok say */ }
  return [{ ad: "Durum sırası", degerler: "Onay, Taslak" }, { ad: "Ay sırası", degerler: "Ocak, Şubat, Mart, Nisan, Mayıs, Haziran, Temmuz, Ağustos, Eylül, Ekim, Kasım, Aralık" }];
}
const listeYaz = (l: OzelListe[]) => { try { localStorage.setItem(LISTE_ANAHTAR, JSON.stringify(l)); } catch { /* yok say */ } };

interface DuzeyForm { c: number; olcut: "deger" | "liste"; artan: boolean; liste: string }
const sel = "h-7 min-w-0 flex-1 rounded-md border bg-card px-1.5 text-xs";
const Baslik = ({ children }: { children: string }) => <div className="mt-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">{children}</div>;
const dgm = (a?: boolean) => cn("flex h-7 min-w-7 items-center justify-center rounded border px-1.5 text-xs hover:bg-accent", a ? "border-primary bg-primary/10 text-primary" : "bg-card");

function SiralaIcerik({ sutunlar, uygula, seciliSutun }: { sutunlar: string[]; uygula: (d: SiraDuzeyi[]) => void; seciliSutun: number }) {
  const [duzeyler, setDuzeyler] = useState<DuzeyForm[]>([{ c: seciliSutun, olcut: "deger", artan: true, liste: "" }]);
  const [listeler, setListeler] = useState<OzelListe[]>(ozelListeleriOku);
  const [yAd, setYAd] = useState(""), [yDeger, setYDeger] = useState("");
  const guncelle = (i: number, p: Partial<DuzeyForm>) => setDuzeyler((l) => l.map((d, k) => (k === i ? { ...d, ...p } : d)));
  const calistir = () => uygula(duzeyler.map((d) => {
    const l = d.olcut === "liste" ? listeler.find((x) => x.ad === d.liste) : undefined;
    return { c: d.c, artan: d.artan, liste: l ? l.degerler.split(",").map((s) => s.trim()).filter(Boolean) : undefined };
  }));
  return (
    <>
      <Baslik>Düzeyler</Baslik>
      {duzeyler.map((d, i) => (
        <div key={i} className="flex flex-col gap-1.5 rounded-md border bg-muted/30 p-2">
          <div className="flex items-center gap-1.5">
            <span className="w-10 shrink-0 text-muted-foreground">{i ? "Sonra" : "Önce"}</span>
            <select className={sel} value={d.c} onChange={(e) => guncelle(i, { c: Number(e.target.value) })}>{sutunlar.map((s, c) => <option key={c} value={c}>{s}</option>)}</select>
            {duzeyler.length > 1 && <button type="button" className="text-muted-foreground hover:text-destructive" title="Düzeyi sil" onClick={() => setDuzeyler((l) => l.filter((_, k) => k !== i))}><X className="size-3.5" /></button>}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-10 shrink-0 text-muted-foreground">Ölçüt</span>
            <select className={sel} value={d.olcut} onChange={(e) => guncelle(i, { olcut: e.target.value as "deger" | "liste" })}><option value="deger">Hücre değeri</option><option value="liste">Özel liste</option></select>
            {d.olcut === "liste"
              ? <select className={sel} value={d.liste} onChange={(e) => guncelle(i, { liste: e.target.value })}><option value="">Liste seç…</option>{listeler.map((l) => <option key={l.ad}>{l.ad}</option>)}</select>
              : <select className={sel} value={d.artan ? "a" : "z"} onChange={(e) => guncelle(i, { artan: e.target.value === "a" })}><option value="a">A→Z / küçük→büyük</option><option value="z">Z→A / büyük→küçük</option></select>}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <button type="button" className={dgm()} onClick={() => setDuzeyler((l) => [...l, { c: seciliSutun, olcut: "deger", artan: true, liste: "" }])}><Plus className="mr-1 size-3" /> Düzey ekle</button>
        <span className="flex-1" />
        <button type="button" className="h-7 rounded-md border border-primary bg-primary px-3 text-primary-foreground" onClick={calistir}>Sırala</button>
      </div>
      <Baslik>Özel listeler</Baslik>
      {listeler.map((l) => (
        <div key={l.ad} className="flex items-start gap-2 rounded-md border p-2">
          <div className="min-w-0 flex-1"><div className="font-medium">{l.ad}</div><div className="truncate text-muted-foreground" title={l.degerler}>{l.degerler}</div></div>
          <button type="button" title="Listeyi sil" className="text-muted-foreground hover:text-destructive" onClick={() => { const y = listeler.filter((x) => x.ad !== l.ad); setListeler(y); listeYaz(y); }}><X className="size-3.5" /></button>
        </div>
      ))}
      <input value={yAd} onChange={(e) => setYAd(e.target.value)} placeholder="Liste adı (örn. Şube sırası)" className="h-7 rounded-md border bg-card px-2" />
      <textarea value={yDeger} onChange={(e) => setYDeger(e.target.value)} placeholder="Değerler, virgülle: Şube 3, Şube 1, Şube 2" className="h-14 resize-none rounded-md border bg-card p-2" />
      <button type="button" className={cn(dgm(), "self-start")} disabled={!yAd.trim() || !yDeger.trim()}
        onClick={() => { const y = [...listeler.filter((x) => x.ad !== yAd.trim()), { ad: yAd.trim(), degerler: yDeger.trim() }]; setListeler(y); listeYaz(y); setYAd(""); setYDeger(""); }}>Listeyi kaydet</button>
    </>
  );
}

export interface MaasPanelProp {
  stil: Stil | undefined; stilUygula: (p: Partial<Stil>) => void;
  sutunlar: string[]; seciliSutun: number; siralaCoklu: (d: SiraDuzeyi[]) => void;
  hucre: { adres: string; deger: string; adet: number; toplam: string | null };
  surum: { sayi: number; ad: string; kirli: boolean; kaydet: () => void; ac: () => void };
  aktar: { ice: () => void; yapistir: () => void; disa: () => void };
}

export function maasPanelSekmeleri(p: MaasPanelProp): PanelSekme[] {
  const st = p.stil;
  return [
    {
      id: "bicim", ikon: Paintbrush, ad: "Biçim", icerik: (
        <>
          <Baslik>Yazı tipi</Baslik>
          <div className="flex gap-1.5">
            <select className={sel} value={st?.f ?? ""} onChange={(e) => p.stilUygula({ f: e.target.value || undefined })}>{YAZI_TIPLERI.map((f) => <option key={f.ad} value={f.css}>{f.ad}</option>)}</select>
            <select className="h-7 w-16 rounded-md border bg-card px-1.5 text-xs" value={st?.pt ?? ""} onChange={(e) => p.stilUygula({ pt: e.target.value ? Number(e.target.value) : undefined })}><option value="">Boyut</option>{PUNTOLAR.map((x) => <option key={x}>{x}</option>)}</select>
          </div>
          <div className="flex gap-1.5">
            <button type="button" className={dgm(st?.b)} onClick={() => p.stilUygula({ b: !st?.b })}><b>B</b></button>
            <button type="button" className={dgm(st?.i)} onClick={() => p.stilUygula({ i: !st?.i })}><i>I</i></button>
            {(["sol", "orta", "sag"] as const).map((h) => <button key={h} type="button" className={dgm(st?.h === h)} onClick={() => p.stilUygula({ h: st?.h === h ? undefined : h })}>{h === "sol" ? "⇤" : h === "orta" ? "⇔" : "⇥"}</button>)}
          </div>
          <Baslik>Sayı biçimi</Baslik>
          <select className="h-7 w-full rounded-md border bg-card px-1.5 text-xs" value={st?.bicim ?? "genel"} onChange={(e) => p.stilUygula({ bicim: e.target.value as Bicim })}><option value="genel">Genel</option><option value="tl">₺ Para</option><option value="sayi">Sayı (0,00)</option><option value="yuzde">Yüzde</option></select>
          <Baslik>Dolgu rengi</Baslik>
          <div className="flex flex-wrap gap-1.5">{DOLGULAR.map((d) => <button key={d || "yok"} type="button" title={d || "Dolgu yok"} onClick={() => p.stilUygula({ bg: d || undefined })} className={cn("flex size-5 items-center justify-center rounded border text-[10px]", st?.bg === (d || undefined) && "ring-2 ring-primary ring-offset-1")} style={{ background: d || "transparent" }}>{d ? "" : "×"}</button>)}</div>
          <Baslik>Yazı rengi</Baslik>
          <div className="flex flex-wrap gap-1.5">{YAZI_RENKLERI.map((d) => <button key={d || "yok"} type="button" title={d || "Varsayılan"} onClick={() => p.stilUygula({ fg: d || undefined })} className={cn("flex size-5 items-center justify-center rounded border text-[10px]", st?.fg === (d || undefined) && "ring-2 ring-primary ring-offset-1")} style={{ background: d || "transparent" }}>{d ? "" : "A"}</button>)}</div>
        </>
      )
    },
    { id: "sirala", ikon: ArrowDownUp, ad: "Sırala", icerik: <SiralaIcerik sutunlar={p.sutunlar} uygula={p.siralaCoklu} seciliSutun={p.seciliSutun} /> },
    {
      id: "hucre", ikon: Info, ad: "Hücre", icerik: (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md border p-2"><div className="text-[10.5px] text-muted-foreground">Seçim</div><b className="font-mono">{p.hucre.adres}</b></div>
            <div className="rounded-md border p-2"><div className="text-[10.5px] text-muted-foreground">Adet</div><b>{p.hucre.adet}</b></div>
            {p.hucre.toplam !== null && <div className="col-span-2 rounded-md border p-2"><div className="text-[10.5px] text-muted-foreground">Toplam</div><b className="tabular">{p.hucre.toplam}</b></div>}
          </div>
          <Baslik>Değer / formül</Baslik>
          <div className="rounded-md border bg-muted/30 p-2 font-mono break-all">{p.hucre.deger || "—"}</div>
        </>
      )
    },
    {
      id: "surum", ikon: History, ad: "Sürüm", rozet: p.surum.sayi, icerik: (
        <>
          <div className="rounded-md border p-2"><div className="text-[10.5px] text-muted-foreground">Aktif sürüm</div><b>{p.surum.ad}</b><div className={p.surum.kirli ? "text-amber-600" : "text-muted-foreground"}>{p.surum.kirli ? "Kaydedilmemiş değişiklik var" : "Değişiklik yok"}</div></div>
          <button type="button" className={dgm()} onClick={p.surum.kaydet}>Sürüm olarak kaydet</button>
          <button type="button" className={dgm()} onClick={p.surum.ac}>Sürüm listesini aç ({p.surum.sayi})</button>
        </>
      )
    },
    {
      id: "aktar", ikon: Download, ad: "Aktar", icerik: (
        <>
          <button type="button" className={dgm()} onClick={p.aktar.ice}>xlsx / csv içe aktar…</button>
          <button type="button" className={dgm()} onClick={p.aktar.yapistir}>Excel'den yapıştır (Ctrl+V)</button>
          <button type="button" className={dgm()} onClick={p.aktar.disa}>Excel'e aktar</button>
          <div className="text-muted-foreground">Değişiklikler otomatik kaydedilir.</div>
        </>
      )
    },
  ];
}
