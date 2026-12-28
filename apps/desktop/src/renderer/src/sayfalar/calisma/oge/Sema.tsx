/**
 * Akış şeması: kutu (işlem / karar / başlangıç-bitiş) ekle, sürükleyerek yerleştir, "Bağla" ile iki kutu arasına ok çek, çift tıkla metni düzenle.
 * Düz SVG; veri `{ dugumler, oklar }`. Kaydet sürüm denetimlidir (başkası değiştirdiyse uyarır).
 */
import { useRef, useState } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import type { CalismaAlaniIci, CalismaOge } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useOgeler } from "./ortak";

type Tip = "islem" | "karar" | "baslangic";
interface Dugum { id: string; x: number; y: number; tip: Tip; metin: string }
interface Ok { id: string; k: string; h: string; etiket: string }
const W = 150, H = 54;
const yid = () => Math.random().toString(36).slice(2, 8);
const merkez = (d: Dugum) => ({ x: d.x + W / 2, y: d.y + H / 2 });
/**
 * Ok kutuların kenar orta noktalarından çıkar/girer ve dirsekli (yatay-dikey) çizilir; böylece kutuların içinden geçmez.
 * Hedef daha çok aşağıda/yukarıdaysa alt/üst kenar, daha çok yanındaysa sağ/sol kenar kullanılır.
 */
function yol(k: Dugum, h: Dugum): { d: string; ex: number; ey: number; mx: number; my: number } {
  const a = merkez(k), b = merkez(h);
  const dx = b.x - a.x, dy = b.y - a.y;
  let p: Array<[number, number]>;
  if (Math.abs(dy) >= Math.abs(dx)) {
    const s: [number, number] = [a.x, a.y + Math.sign(dy || 1) * H / 2], e: [number, number] = [b.x, b.y - Math.sign(dy || 1) * H / 2];
    const my = (s[1] + e[1]) / 2;
    p = [s, [s[0], my], [e[0], my], e];
  } else {
    const s: [number, number] = [a.x + Math.sign(dx) * W / 2, a.y], e: [number, number] = [b.x - Math.sign(dx) * W / 2, b.y];
    const mx = (s[0] + e[0]) / 2;
    p = [s, [mx, s[1]], [mx, e[1]], e];
  }
  const o = p[1]!, q = p[2]!, e = p[3]!;
  return { d: p.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" "), ex: e[0], ey: e[1], mx: (o[0] + q[0]) / 2, my: (o[1] + q[1]) / 2 };
}

export default function Sema({ ic }: { ic: CalismaAlaniIci }) {
  const { liste, kaydet, sil } = useOgeler(ic, "SEMA");
  const [acik, setAcik] = useState<{ id?: number; surum?: number; baslik: string; dugumler: Dugum[]; oklar: Ok[] } | null>(null);
  const [yeniAd, setYeniAd] = useState("");
  const ac = (o: CalismaOge) => setAcik({ id: o.id, surum: o.surum, baslik: o.baslik, dugumler: o.veri?.dugumler ?? [], oklar: o.veri?.oklar ?? [] });
  const olustur = () => { if (yeniAd.trim()) { setAcik({ baslik: yeniAd.trim(), dugumler: [{ id: yid(), x: 60, y: 40, tip: "baslangic", metin: "Başla" }], oklar: [] }); setYeniAd(""); } };
  return (
    <div className="space-y-3 text-sm">
      {!acik ? (
        <div className="max-w-3xl space-y-2">
          {ic.duzenle && <div className="flex gap-2"><Input className="w-72" placeholder="Şema adı (örn. İşe alım süreci)" value={yeniAd} onChange={(e) => setYeniAd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && olustur()} /><Button size="sm" disabled={!yeniAd.trim()} onClick={olustur}><Plus className="size-3.5" /> Yeni şema</Button></div>}
          {liste?.map((o) => (
            <div key={o.id} className="flex items-center gap-2 rounded border bg-card px-3 py-2">
              <button className="flex-1 text-left hover:text-primary" onClick={() => ac(o)}><b>{o.baslik}</b> <span className="text-xs text-muted-foreground">· {o.veri?.dugumler?.length ?? 0} kutu · {o.yazan ?? ""}</span></button>
              {ic.duzenle && <button aria-label="Sil" className="text-muted-foreground hover:text-destructive" onClick={() => void sil(o.id)}><Trash2 className="size-3.5" /></button>}
            </div>
          ))}
          {liste?.length === 0 && <p className="text-muted-foreground">Henüz akış şeması yok.</p>}
        </div>
      ) : <Editor ic={ic} s={acik} setS={setAcik} kapat={() => setAcik(null)} kaydet={async () => {
        const r = await kaydet({ id: acik.id, surum: acik.surum, baslik: acik.baslik, veri: { dugumler: acik.dugumler, oklar: acik.oklar } });
        if (r) setAcik({ ...acik, id: r.id, surum: r.surum });
        return !!r;
      }} />}
    </div>
  );
}

function Editor({ ic, s, setS, kapat, kaydet }: { ic: CalismaAlaniIci; s: { baslik: string; dugumler: Dugum[]; oklar: Ok[] }; setS: (x: any) => void; kapat: () => void; kaydet: () => Promise<boolean> }) {
  const [secili, setSecili] = useState<string | null>(null);
  const [bagla, setBagla] = useState<string | null | false>(false); // false = kapalı, null = kaynak bekliyor, id = hedef bekliyor
  const [duz, setDuz] = useState<string | null>(null);
  const [kirli, setKirli] = useState(false);
  const surukle = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const degis = (p: Partial<typeof s>) => { setS({ ...s, ...p }); setKirli(true); };
  const nokta = (e: React.PointerEvent) => { const r = svg.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const ekle = (tip: Tip) => degis({ dugumler: [...s.dugumler, { id: yid(), x: 80 + (s.dugumler.length % 6) * 30, y: 80 + (s.dugumler.length % 6) * 30, tip, metin: tip === "karar" ? "Karar?" : tip === "baslangic" ? "Bitiş" : "İşlem" }] });
  const tikla = (id: string) => {
    if (bagla === null) { setBagla(id); return; }
    if (typeof bagla === "string") {
      if (bagla !== id && !s.oklar.some((o) => o.k === bagla && o.h === id)) degis({ oklar: [...s.oklar, { id: yid(), k: bagla, h: id, etiket: "" }] });
      setBagla(null); return;
    }
    setSecili(id);
  };
  const dugumSil = () => { if (!secili) return; degis({ dugumler: s.dugumler.filter((d) => d.id !== secili), oklar: s.oklar.filter((o) => o.k !== secili && o.h !== secili) }); setSecili(null); };
  const bul = (id: string) => s.dugumler.find((d) => d.id === id);
  const boyut = { w: Math.max(900, ...s.dugumler.map((d) => d.x + W + 60)), h: Math.max(480, ...s.dugumler.map((d) => d.y + H + 60)) };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={kapat}>← Şemalar</Button>
        <Input className="w-64" value={s.baslik} disabled={!ic.duzenle} onChange={(e) => degis({ baslik: e.target.value })} aria-label="Şema adı" />
        {ic.duzenle && <>
          <Button size="sm" variant="outline" onClick={() => ekle("islem")}><Plus className="size-3" /> İşlem</Button>
          <Button size="sm" variant="outline" onClick={() => ekle("karar")}><Plus className="size-3" /> Karar</Button>
          <Button size="sm" variant="outline" onClick={() => ekle("baslangic")}><Plus className="size-3" /> Başla/Bitir</Button>
          <Button size="sm" variant={bagla === false ? "outline" : "default"} onClick={() => setBagla(bagla === false ? null : false)}><Link2 className="size-3" /> {bagla === false ? "Bağla" : bagla === null ? "Kaynak kutuyu seç" : "Hedef kutuyu seç"}</Button>
          <Button size="sm" variant="outline" disabled={!secili} onClick={dugumSil}><Trash2 className="size-3" /> Kutuyu sil</Button>
          <span className="flex-1" />
          <Button size="sm" disabled={!kirli || !s.baslik.trim()} onClick={() => void kaydet().then((ok) => ok && setKirli(false))}>{kirli ? "Kaydet" : "Kaydedildi"}</Button>
        </>}
      </div>
      <div className="overflow-auto rounded-md border bg-card" style={{ maxHeight: "calc(100vh - 20rem)" }}>
        <svg ref={svg} width={boyut.w} height={boyut.h} className="select-none"
          onPointerMove={(e) => { const d = surukle.current; if (!d) return; const p = nokta(e); degis({ dugumler: s.dugumler.map((x) => (x.id === d.id ? { ...x, x: Math.max(0, p.x - d.dx), y: Math.max(0, p.y - d.dy) } : x)) }); }}
          onPointerUp={() => { surukle.current = null; }} onPointerLeave={() => { surukle.current = null; }}
          onClick={(e) => { if (e.target === svg.current) { setSecili(null); if (bagla !== false) setBagla(null); } }}>
          <defs><marker id="ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor" /></marker></defs>
          {s.oklar.map((o) => {
            const k = bul(o.k), h = bul(o.h); if (!k || !h) return null;
            const y = yol(k, h);
            return <g key={o.id} className="text-muted-foreground">
              <path d={y.d} fill="none" stroke="currentColor" strokeWidth={1.5} markerEnd="url(#ok)" />
              {ic.duzenle ? <text x={y.mx} y={y.my - 4} textAnchor="middle" className="cursor-pointer fill-current text-[11px]" onDoubleClick={() => { const t = window.prompt("Ok etiketi (boş bırakıp Tamam: oku sil)", o.etiket); if (t === null) return; degis(t === "" && !o.etiket ? { oklar: s.oklar.filter((x) => x.id !== o.id) } : { oklar: s.oklar.map((x) => (x.id === o.id ? { ...x, etiket: t } : x)) }); }}>{o.etiket || "·"}</text>
                : o.etiket && <text x={y.mx} y={y.my - 4} textAnchor="middle" className="fill-current text-[11px]">{o.etiket}</text>}
            </g>;
          })}
          {s.dugumler.map((d) => (
            <g key={d.id} transform={`translate(${d.x},${d.y})`} className={cn(ic.duzenle && "cursor-move")}
              onPointerDown={(e) => { if (!ic.duzenle || bagla !== false) return; const p = nokta(e); surukle.current = { id: d.id, dx: p.x - d.x, dy: p.y - d.y }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
              onClick={(e) => { e.stopPropagation(); tikla(d.id); }} onDoubleClick={() => ic.duzenle && setDuz(d.id)}>
              {d.tip === "karar" ? <polygon points={`${W / 2},0 ${W},${H / 2} ${W / 2},${H} 0,${H / 2}`} className={cn("fill-amber-500/10 stroke-amber-600", secili === d.id && "stroke-[3]")} strokeWidth={1.5} />
                : <rect width={W} height={H} rx={d.tip === "baslangic" ? H / 2 : 6} className={cn(d.tip === "baslangic" ? "fill-emerald-500/10 stroke-emerald-600" : "fill-primary/10 stroke-primary", secili === d.id && "stroke-[3]")} strokeWidth={1.5} />}
              {duz === d.id ? <foreignObject x={6} y={H / 2 - 14} width={W - 12} height={28}><input autoFocus defaultValue={d.metin} className="h-7 w-full rounded border bg-background px-1 text-xs" onBlur={(e) => { degis({ dugumler: s.dugumler.map((x) => (x.id === d.id ? { ...x, metin: e.target.value.slice(0, 200) } : x)) }); setDuz(null); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></foreignObject>
                : <text x={W / 2} y={H / 2 + 4} textAnchor="middle" className="pointer-events-none fill-foreground text-xs">{d.metin.length > 22 ? `${d.metin.slice(0, 21)}…` : d.metin}</text>}
            </g>
          ))}
        </svg>
      </div>
      <p className="text-xs text-muted-foreground">Kutuyu sürükleyin, çift tıklayıp metnini yazın. Ok etiketine çift tıklayın (etiketsiz okta çift tık oku siler). Akışa TC, IBAN, ücret yazmayın.</p>
    </div>
  );
}
