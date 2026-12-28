/** Yapıt: Pano (dashboard). Gösterge, hedef, çubuk, çizgi, pasta, histogram, en yüksek N, tablo, metin ve Python çıktısı; genel süzgeç, boyut ve sıra ayarı. */
import { useKalici } from "../kalici";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, ArrowRight, Maximize2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { sayisalSutun } from "./ortak";
import { ISLEMLER, PALET, biçim, grupla, hesapla, sayiya, yeniId, type Baglam, type Islem, type Kaynak } from "./tipler";

type Tur = "kpi" | "hedef" | "cubuk" | "cizgi" | "pasta" | "histogram" | "enyuksek" | "tablo" | "metin" | "python";
interface Parca { id: string; tur: Tur; baslik: string; kaynak: string; etiket: number; deger: number; islem: Islem; pythonId: string; genis: 1 | 2 | 3; hedef: number; metin: string; n: number }
const TURLER: Record<Tur, string> = { kpi: "Gösterge (KPI)", hedef: "Hedef göstergesi", cubuk: "Çubuk grafik", cizgi: "Çizgi grafik", pasta: "Pasta grafik", histogram: "Histogram (dağılım)", enyuksek: "En yüksek N", tablo: "Tablo", metin: "Metin / başlık", python: "Python çıktısı" };
const AX = { fontSize: 11, fill: "var(--muted-foreground)" };
const ipucu = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 12 } };
const kisa = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}B` : String(v));
const bos = (): Parca => ({ id: "", tur: "kpi", baslik: "", kaynak: "", etiket: 0, deger: 0, islem: "toplam", pythonId: "", genis: 1, hedef: 100000, metin: "", n: 5 });
type Suzgec = { sutun: string; deger: string };

export function Pano({ baglam, aktif }: { baglam: Baglam; aktif: boolean }) {
  const [parcalar, setParcalar] = useKalici<Parca[]>("parcalar", []);
  const [dlg, setDlg] = useState(false);
  const [f, setF] = useState<Parca>(bos());
  const [suzgec, setSuzgec] = useKalici<Suzgec[]>("suzgec", []);
  const [yeniSz, setYeniSz] = useState("");
  const pyIds = Object.keys(baglam.pythonCiktilari);
  const fk = baglam.kaynaklar.find((k) => k.ad === (f.kaynak || baglam.maasAd || baglam.kaynaklar[0]?.ad));

  const ortakSutunlar = useMemo(() => { const m = new Map<string, number>(); baglam.kaynaklar.forEach((k) => new Set(k.basliklar).forEach((b) => m.set(b, (m.get(b) ?? 0) + 1))); return [...m].filter(([, n]) => n >= 1).map(([b]) => b); }, [baglam.kaynaklar]);
  const degerler = (sutun: string) => [...new Set(baglam.kaynaklar.flatMap((k) => { const i = k.basliklar.indexOf(sutun); return i < 0 ? [] : k.satirlar.map((r) => String(r[i] ?? "").trim()).filter(Boolean); }))].sort((a, b) => a.localeCompare(b, "tr")).slice(0, 200);
  const suz = (k: Kaynak): Kaynak => suzgec.length === 0 ? k : { ...k, satirlar: k.satirlar.filter((r) => suzgec.every((z) => { const i = k.basliklar.indexOf(z.sutun); return i < 0 || String(r[i] ?? "").trim() === z.deger; })) };

  const ac = (p?: Parca) => {
    if (p) setF(p); else { const k = baglam.kaynaklar.find((x) => x.ad === baglam.maasAd) ?? baglam.kaynaklar[0]; setF({ ...bos(), kaynak: k?.ad ?? "", deger: sayisalSutun(k), etiket: 0 }); }
    setDlg(true);
  };
  const kaydet = () => {
    const kaynak = f.kaynak || baglam.maasAd || baglam.kaynaklar[0]?.ad || "";
    const p: Parca = { ...f, kaynak, pythonId: f.pythonId || pyIds[0] || "", baslik: f.baslik.trim() || TURLER[f.tur] };
    setParcalar((l) => (p.id ? l.map((x) => (x.id === p.id ? p : x)) : [...l, { ...p, id: yeniId() }]));
    setDlg(false);
  };
  const tasi = (id: string, d: number) => setParcalar((l) => { const i = l.findIndex((x) => x.id === id), j = i + d; if (i < 0 || j < 0 || j >= l.length) return l; const y = [...l]; [y[i], y[j]] = [y[j]!, y[i]!]; return y; });
  const boyut = (id: string) => setParcalar((l) => l.map((x) => (x.id === id ? { ...x, genis: (x.genis % 3 + 1) as 1 | 2 | 3 } : x)));

  const ciz = (p: Parca) => {
    if (p.tur === "metin") return <div className="whitespace-pre-wrap text-sm">{p.metin || "(metin ekleyin)"}</div>;
    if (p.tur === "python") {
      const c = baglam.pythonCiktilari[p.pythonId];
      if (!c) return <div className="text-xs text-muted-foreground">Python betiği henüz çalıştırılmadı.</div>;
      return <div className="flex flex-col gap-2">{c.sonuc.grafikler.map((g, i) => <img key={i} alt="" className="rounded-md border bg-white" src={`data:image/png;base64,${g}`} />)}{c.sonuc.grafikler.length === 0 && <pre className="whitespace-pre-wrap font-mono text-xs">{c.sonuc.stdout || "(çıktı yok)"}</pre>}</div>;
    }
    const k0 = baglam.kaynaklar.find((x) => x.ad === p.kaynak);
    if (!k0) return <div className="text-xs text-destructive">Kaynak bulunamadı: {p.kaynak}</div>;
    const k = suz(k0);
    const sayilar = k.satirlar.map((r) => r[p.deger] ?? null);
    if (p.tur === "kpi") return <div className="py-4 font-mono text-3xl font-semibold tabular">{biçim(hesapla(sayilar, p.islem))}</div>;
    if (p.tur === "hedef") { const v = hesapla(sayilar, p.islem); const o = p.hedef ? (v / p.hedef) * 100 : 0; return <div className="py-2"><div className="flex items-baseline justify-between"><span className="font-mono text-2xl font-semibold tabular">{biçim(v)}</span><span className="text-xs text-muted-foreground">hedef {biçim(p.hedef)}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"><div className={`h-full ${o > 100 ? "bg-destructive" : "bg-success"}`} style={{ width: `${Math.min(100, o)}%` }} /></div><div className="mt-1 text-xs text-muted-foreground">%{o.toFixed(1)}</div></div>; }
    if (p.tur === "tablo") return <div className="max-h-64 overflow-auto"><table className="tablo"><thead><tr>{k.basliklar.map((b) => <th key={b}>{b}</th>)}</tr></thead><tbody>{k.satirlar.slice(0, 12).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{typeof v === "number" ? v.toLocaleString("tr-TR") : v}</td>)}</tr>)}</tbody></table></div>;
    if (p.tur === "enyuksek") {
      const l = k.satirlar.map((r) => ({ ad: String(r[p.etiket] ?? ""), v: sayiya(r[p.deger] ?? null) ?? 0 })).sort((a, b) => b.v - a.v).slice(0, p.n);
      return <div className="h-56"><ResponsiveContainer><BarChart data={[...l].reverse()} layout="vertical" margin={{ left: 20 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} /><XAxis type="number" tick={AX} tickFormatter={kisa} /><YAxis type="category" dataKey="ad" tick={AX} width={80} /><Tooltip {...ipucu} /><Bar dataKey="v" fill={PALET[0]} radius={[0, 3, 3, 0]} /></BarChart></ResponsiveContainer></div>;
    }
    if (p.tur === "histogram") {
      const v = sayilar.map(sayiya).filter((x): x is number => x !== null);
      if (!v.length) return <div className="text-xs text-muted-foreground">Sayısal veri yok.</div>;
      const mn = Math.min(...v), mx = Math.max(...v), n = Math.min(10, Math.max(3, Math.round(Math.sqrt(v.length)))), w = (mx - mn) / n || 1;
      const kutu = Array.from({ length: n }, (_, i) => ({ aralik: `${kisa(mn + i * w)}–${kisa(mn + (i + 1) * w)}`, kisi: 0 }));
      v.forEach((x) => { kutu[Math.min(n - 1, Math.floor((x - mn) / w))]!.kisi++; });
      const ort = v.reduce((a, b) => a + b, 0) / v.length;
      return <div className="h-56"><ResponsiveContainer><BarChart data={kutu}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} /><XAxis dataKey="aralik" tick={{ ...AX, fontSize: 10 }} /><YAxis tick={AX} allowDecimals={false} width={28} /><Tooltip {...ipucu} /><ReferenceLine x={kutu[Math.min(n - 1, Math.floor((ort - mn) / w))]?.aralik} stroke={PALET[0]} strokeDasharray="4 3" label={{ value: "ort.", fontSize: 10, fill: PALET[0] }} /><Bar dataKey="kisi" name="Kişi" fill={PALET[1]} radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>;
    }
    const veri = grupla(k, p.etiket, p.deger, p.islem);
    return (
      <div className="h-56"><ResponsiveContainer>
        {p.tur === "pasta"
          ? <PieChart><Pie data={veri} dataKey="v" nameKey="ad" innerRadius={44} outerRadius={80} paddingAngle={2}>{veri.map((_, i) => <Cell key={i} fill={PALET[i % 8]} stroke="var(--card)" />)}</Pie><Tooltip {...ipucu} /><Legend wrapperStyle={{ fontSize: 11 }} /></PieChart>
          : p.tur === "cizgi"
            ? <LineChart data={veri}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} /><XAxis dataKey="ad" tick={AX} /><YAxis tick={AX} tickFormatter={kisa} width={40} /><Tooltip {...ipucu} /><Line type="monotone" dataKey="v" stroke={PALET[0]} strokeWidth={2} dot /></LineChart>
            : <BarChart data={veri}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} /><XAxis dataKey="ad" tick={AX} /><YAxis tick={AX} tickFormatter={kisa} width={40} /><Tooltip {...ipucu} /><Bar dataKey="v" radius={[3, 3, 0, 0]}>{veri.map((_, i) => <Cell key={i} fill={PALET[i % 8]} />)}</Bar></BarChart>}
      </ResponsiveContainer></div>
    );
  };
  const sutunSec = (v: number, on: (n: number) => void, ad: string) => <label className="flex flex-col gap-1">{ad}<select value={v} onChange={(e) => on(Number(e.target.value))} className="h-9 rounded-md border bg-card px-2">{(fk?.basliklar ?? []).map((b, i) => <option key={i} value={i}>{b}</option>)}</select></label>;
  const veriTuru = f.tur !== "metin" && f.tur !== "python";

  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-2" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" onClick={() => ac()}><Plus className="size-3.5" /> Parça ekle</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        <span className="text-muted-foreground">Süzgeç:</span>
        {suzgec.map((z, i) => <span key={i} className="flex items-center gap-1 rounded-md border bg-card px-2 py-1">{z.sutun} = <b>{z.deger}</b><button type="button" onClick={() => setSuzgec((l) => l.filter((_, k) => k !== i))} aria-label="Süzgeci kaldır"><X className="size-3" /></button></span>)}
        <select value={yeniSz} onChange={(e) => setYeniSz(e.target.value)} className="h-8 rounded-md border bg-card px-1.5"><option value="">Sütun…</option>{ortakSutunlar.map((b) => <option key={b}>{b}</option>)}</select>
        {yeniSz && <select value="" onChange={(e) => { if (e.target.value) { setSuzgec((l) => [...l.filter((z) => z.sutun !== yeniSz), { sutun: yeniSz, deger: e.target.value }]); setYeniSz(""); } }} className="h-8 rounded-md border bg-card px-1.5"><option value="">Değer…</option>{degerler(yeniSz).map((d) => <option key={d}>{d}</option>)}</select>}
        <span className="ml-auto text-muted-foreground">Süzgeç, o sütuna sahip tüm kaynaklardaki parçalara uygulanır.{baglam.maasAd && <> Varsayılan kaynak: <b>{baglam.maasAd}</b>.</>}</span>
      </div>
      {parcalar.length === 0
        ? <div className="flex flex-1 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">Boş pano: gösterge, grafik, tablo, metin ya da Python çıktısı ekleyin.</div>
        : (
          <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-auto md:grid-cols-2 xl:grid-cols-3">
            {parcalar.map((p) => (
              <div key={p.id} className={`rounded-md border bg-card p-3 ${p.genis === 2 ? "md:col-span-2" : p.genis === 3 ? "md:col-span-2 xl:col-span-3" : ""}`}>
                <div className="mb-2 flex items-start gap-1"><div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold">{p.baslik}</div>{p.tur !== "python" && p.tur !== "metin" && <div className="truncate text-[11px] text-muted-foreground">{p.kaynak}{p.tur !== "tablo" && p.tur !== "enyuksek" && p.tur !== "histogram" ? ` · ${ISLEMLER[p.islem]}` : ""}</div>}</div>
                  {([[() => tasi(p.id, -1), ArrowLeft, "Sola taşı"], [() => tasi(p.id, 1), ArrowRight, "Sağa taşı"], [() => boyut(p.id), Maximize2, "Genişliği değiştir"], [() => ac(p), Pencil, "Düzenle"], [() => setParcalar((l) => l.filter((x) => x.id !== p.id)), Trash2, "Sil"]] as const).map(([fn, I, t]) => <button key={t} type="button" className="text-muted-foreground hover:text-foreground" onClick={fn} aria-label={t} title={t}><I className="size-3.5" /></button>)}</div>
                {ciz(p)}
              </div>
            ))}
          </div>
        )}
      <Dialog open={dlg} onOpenChange={setDlg}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{f.id ? "Parçayı düzenle" : "Pano parçası ekle"}</DialogTitle></DialogHeader>
          <div className="grid gap-3 text-xs">
            <label className="flex flex-col gap-1">Tür<select value={f.tur} onChange={(e) => setF({ ...f, tur: e.target.value as Tur })} className="h-9 rounded-md border bg-card px-2">{Object.entries(TURLER).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
            <label className="flex flex-col gap-1">Başlık<Input value={f.baslik} onChange={(e) => setF({ ...f, baslik: e.target.value })} /></label>
            {f.tur === "metin" && <label className="flex flex-col gap-1">Metin<textarea value={f.metin} onChange={(e) => setF({ ...f, metin: e.target.value })} className="h-24 rounded-md border bg-[var(--ed-inset)] p-2" /></label>}
            {f.tur === "python" && <label className="flex flex-col gap-1">Python yapıtı<select value={f.pythonId} onChange={(e) => setF({ ...f, pythonId: e.target.value })} className="h-9 rounded-md border bg-card px-2">{pyIds.length === 0 && <option value="">(önce bir betik çalıştırın)</option>}{pyIds.map((id) => <option key={id} value={id}>{baglam.pythonCiktilari[id]!.yapitAd}</option>)}</select></label>}
            {veriTuru && (
              <>
                <label className="flex flex-col gap-1">Kaynak<select value={fk?.ad ?? ""} onChange={(e) => { const k = baglam.kaynaklar.find((x) => x.ad === e.target.value); setF({ ...f, kaynak: e.target.value, etiket: 0, deger: sayisalSutun(k) }); }} className="h-9 rounded-md border bg-card px-2">{baglam.kaynaklar.map((k) => <option key={k.id} value={k.ad}>{k.ad}</option>)}</select></label>
                {["cubuk", "cizgi", "pasta", "enyuksek"].includes(f.tur) && sutunSec(f.etiket, (n) => setF({ ...f, etiket: n }), "Etiket sütunu (grup)")}
                {f.tur !== "tablo" && sutunSec(f.deger, (n) => setF({ ...f, deger: n }), "Değer sütunu")}
                {["kpi", "hedef", "cubuk", "cizgi", "pasta"].includes(f.tur) && <label className="flex flex-col gap-1">İşlem<select value={f.islem} onChange={(e) => setF({ ...f, islem: e.target.value as Islem })} className="h-9 rounded-md border bg-card px-2">{Object.entries(ISLEMLER).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>}
                {f.tur === "hedef" && <label className="flex flex-col gap-1">Hedef<Input type="number" value={f.hedef} onChange={(e) => setF({ ...f, hedef: Number(e.target.value) })} /></label>}
                {f.tur === "enyuksek" && <label className="flex flex-col gap-1">Kaç kayıt<Input type="number" min={1} max={30} value={f.n} onChange={(e) => setF({ ...f, n: Math.max(1, Number(e.target.value)) })} /></label>}
              </>
            )}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlg(false)}>Vazgeç</Button><Button onClick={kaydet} disabled={veriTuru && baglam.kaynaklar.length === 0}>{f.id ? "Kaydet" : "Ekle"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
