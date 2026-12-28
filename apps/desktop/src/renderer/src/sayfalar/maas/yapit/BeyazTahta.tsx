/** Yapıt: Beyaz tahta. Not, kutu, elips, metin, canlı rakam kartı, oklar, serbest çizim; sürükle, boyutlandır, yakınlaştır. */
import { useKalici } from "../kalici";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { ArrowRight, Circle, Copy, Hash, Minus, Pencil, Plus, Square, StickyNote, Trash2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ISLEMLER, PALET, biçim, hesapla, yeniId, type Baglam, type Islem } from "./tipler";
import { sayisalSutun, sel } from "./ortak";

interface Oge { id: string; tur: "not" | "kutu" | "elips" | "metin" | "kart"; x: number; y: number; w: number; h: number; renk: number; metin: string; kaynak?: string; sutun?: number; islem?: Islem }
interface Ok { id: string; a: string; b: string }
interface Cizgi { id: string; renk: number; noktalar: Array<[number, number]> }
const BOY = { w: 2400, h: 1600 };

export function BeyazTahta({ baglam, aktif }: { baglam: Baglam; aktif: boolean }) {
  const [ogeler, setOgeler] = useKalici<Oge[]>("ogeler", []);
  const [oklar, setOklar] = useKalici<Ok[]>("oklar", []);
  const [cizgiler, setCizgiler] = useKalici<Cizgi[]>("cizgiler", []);
  const [secili, setSecili] = useState<string | null>(null);
  const [duzenle, setDuzenle] = useState<string | null>(null);
  const [mod, setMod] = useState<"sec" | "ok" | "kalem">("sec");
  const [okBas, setOkBas] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [renk, setRenk] = useState(1);
  const tut = useRef<{ id: string; dx: number; dy: number; boyut?: boolean; cizgi?: boolean } | null>(null);
  const cizim = useRef<Cizgi | null>(null);
  const tahta = useRef<HTMLDivElement>(null);
  const nokta = (e: { clientX: number; clientY: number }): [number, number] => { const r = tahta.current!.getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom]; };

  const ekle = (tur: Oge["tur"]) => {
    const n = ogeler.length;
    const k = baglam.kaynaklar.find((x) => x.ad === baglam.maasAd) ?? baglam.kaynaklar[0];
    const o: Oge = { id: yeniId(), tur, x: 60 + (n % 5) * 250, y: 60 + Math.floor(n / 5) * 170 + (n % 2) * 20, w: tur === "metin" ? 240 : tur === "kutu" ? 220 : tur === "kart" ? 200 : tur === "elips" ? 180 : 180, h: tur === "metin" ? 44 : tur === "kutu" ? 120 : tur === "kart" ? 100 : tur === "elips" ? 110 : 130, renk: tur === "not" ? 3 : renk, metin: tur === "not" ? "Not" : tur === "kutu" ? "Başlık" : tur === "elips" ? "Fikir" : tur === "kart" ? "Toplam" : "Metin", ...(tur === "kart" && k ? { kaynak: k.ad, sutun: sayisalSutun(k), islem: "toplam" as Islem } : {}) };
    setOgeler((l) => [...l, o]); setSecili(o.id); setDuzenle(tur === "kart" ? null : o.id); setMod("sec");
  };
  const guncelle = (id: string, p: Partial<Oge>) => setOgeler((l) => l.map((o) => (o.id === id ? { ...o, ...p } : o)));
  const sil = () => {
    if (!secili) return;
    setOgeler((l) => l.filter((o) => o.id !== secili)); setOklar((l) => l.filter((o) => o.id !== secili && o.a !== secili && o.b !== secili)); setCizgiler((l) => l.filter((c) => c.id !== secili)); setSecili(null);
  };
  const cogalt = () => { const o = ogeler.find((x) => x.id === secili); if (o) { const y = { ...o, id: yeniId(), x: o.x + 30, y: o.y + 30 }; setOgeler((l) => [...l, y]); setSecili(y.id); } };

  useEffect(() => {
    if (!aktif) return;
    const k = (e: KeyboardEvent) => { if ((e.key === "Delete" || e.key === "Backspace") && secili && !duzenle && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) sil(); if (e.key === "Escape") { setMod("sec"); setOkBas(null); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });

  const ogeDown = (e: PointerEvent, o: Oge) => {
    e.stopPropagation();
    if (mod === "ok") {
      if (!okBas) { setOkBas(o.id); setSecili(o.id); } else if (okBas !== o.id) { setOklar((l) => [...l, { id: yeniId(), a: okBas, b: o.id }]); setOkBas(null); setMod("sec"); }
      return;
    }
    if (duzenle === o.id) return;
    const [x, y] = nokta(e);
    tut.current = { id: o.id, dx: x - o.x, dy: y - o.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSecili(o.id);
  };
  const boyutDown = (e: PointerEvent, o: Oge) => { e.stopPropagation(); const [x, y] = nokta(e); tut.current = { id: o.id, dx: x - o.w, dy: y - o.h, boyut: true }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setSecili(o.id); };
  const tasi = (e: PointerEvent) => {
    const [x, y] = nokta(e);
    if (cizim.current) { const cc = cizim.current; cc.noktalar.push([x, y]); const kopya = { ...cc, noktalar: [...cc.noktalar] }; setCizgiler((l) => l.map((c) => (c.id === kopya.id ? kopya : c))); return; }
    const t = tut.current; if (!t) return;
    if (t.cizgi) {
      const ax = x - t.dx, ay = y - t.dy;
      if (ax || ay) setCizgiler((l) => l.map((c) => (c.id === t.id ? { ...c, noktalar: c.noktalar.map(([px, py]) => [px + ax, py + ay] as [number, number]) } : c)));
      t.dx = x; t.dy = y;
      return;
    }
    if (t.boyut) guncelle(t.id, { w: Math.max(60, x - t.dx), h: Math.max(32, y - t.dy) });
    else guncelle(t.id, { x: Math.max(0, x - t.dx), y: Math.max(0, y - t.dy) });
  };
  const cizgiDown = (e: PointerEvent, c: Cizgi) => {
    if (mod !== "sec") return;
    e.stopPropagation();
    const [x, y] = nokta(e);
    tut.current = { id: c.id, dx: x, dy: y, cizgi: true };
    tahta.current?.setPointerCapture(e.pointerId);
    setSecili(c.id); setDuzenle(null);
  };
  const zeminDown = (e: PointerEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.zemin) return;
    if (mod === "kalem") { const c: Cizgi = { id: yeniId(), renk, noktalar: [nokta(e)] }; cizim.current = c; setCizgiler((l) => [...l, c]); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); return; }
    setSecili(null); setDuzenle(null); setOkBas(null);
  };
  const bitir = () => { tut.current = null; cizim.current = null; };

  const merkez = useMemo(() => new Map(ogeler.map((o) => [o.id, [o.x + o.w / 2, o.y + o.h / 2, o.w, o.h] as const])), [ogeler]);
  const kenar = (a: readonly number[], b: readonly number[]): [number, number] => {
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!; const s = Math.min(Math.abs(dx) ? a[2]! / 2 / Math.abs(dx) : Infinity, Math.abs(dy) ? a[3]! / 2 / Math.abs(dy) : Infinity);
    return [a[0]! + dx * s, a[1]! + dy * s];
  };
  const sec = ogeler.find((o) => o.id === secili);
  const kart = (o: Oge) => { const k = baglam.kaynaklar.find((x) => x.ad === o.kaynak); return k ? biçim(hesapla(k.satirlar.map((r) => r[o.sutun ?? 0] ?? null), o.islem ?? "toplam")) : "—"; };
  const buton = (m: typeof mod, ad: string, I: typeof Pencil) => <Button size="sm" variant={mod === m ? "default" : "outline"} onClick={() => { setMod(mod === m ? "sec" : m); setOkBas(null); }}><I className="size-3.5" /> {ad}</Button>;

  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-2" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" variant="outline" onClick={() => ekle("not")}><StickyNote className="size-3.5" /> Not</Button>
        <Button size="sm" variant="outline" onClick={() => ekle("kutu")}><Square className="size-3.5" /> Kutu</Button>
        <Button size="sm" variant="outline" onClick={() => ekle("elips")}><Circle className="size-3.5" /> Elips</Button>
        <Button size="sm" variant="outline" onClick={() => ekle("metin")}><Type className="size-3.5" /> Metin</Button>
        <Button size="sm" variant="outline" onClick={() => ekle("kart")} disabled={!baglam.kaynaklar.length} title="Kaynak tablodan canlı rakam"><Hash className="size-3.5" /> Rakam kartı</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        {buton("ok", okBas ? "İkinci öğeyi seç" : "Ok", ArrowRight)}{buton("kalem", "Kalem", Pencil)}
        <span className="mx-1 h-5 w-px bg-border" />
        {PALET.slice(0, 6).map((h, i) => <button key={h} type="button" onClick={() => { setRenk(i); if (sec) guncelle(sec.id, { renk: i }); }} className={cn("size-5 rounded-full border", (sec ? sec.renk : renk) === i && "ring-2 ring-primary ring-offset-1 ring-offset-background")} style={{ background: h }} aria-label={`Renk ${i + 1}`} />)}
        {secili && <><Button size="sm" variant="outline" onClick={cogalt} disabled={!sec}><Copy className="size-3.5" /> Çoğalt</Button><Button size="sm" variant="outline" className="text-destructive" onClick={sil}><Trash2 className="size-3.5" /> Sil</Button></>}
        {sec?.tur === "kart" && (() => { const k = baglam.kaynaklar.find((x) => x.ad === sec.kaynak); return <>
          <select className={sel} value={sec.kaynak} onChange={(e) => guncelle(sec.id, { kaynak: e.target.value, sutun: 0 })}>{baglam.kaynaklar.map((x) => <option key={x.id} value={x.ad}>{x.ad}</option>)}</select>
          <select className={sel} value={sec.sutun} onChange={(e) => guncelle(sec.id, { sutun: Number(e.target.value) })}>{(k?.basliklar ?? []).map((b, i) => <option key={i} value={i}>{b}</option>)}</select>
          <select className={sel} value={sec.islem} onChange={(e) => guncelle(sec.id, { islem: e.target.value as Islem })}>{Object.entries(ISLEMLER).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></>; })()}
        <div className="ml-auto flex items-center gap-1"><Button size="icon" variant="outline" className="size-8" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(1)))} aria-label="Uzaklaştır"><Minus className="size-3.5" /></Button><span className="w-10 text-center tabular">%{Math.round(zoom * 100)}</span><Button size="icon" variant="outline" className="size-8" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))} aria-label="Yakınlaştır"><Plus className="size-3.5" /></Button></div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-card">
        <div ref={tahta} data-zemin="1" onPointerDown={zeminDown} onPointerMove={tasi} onPointerUp={bitir} className={cn("relative origin-top-left", mod === "kalem" && "cursor-crosshair")}
          style={{ width: BOY.w, height: BOY.h, transform: `scale(${zoom})`, backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)", backgroundSize: "20px 20px" }}>
          <svg className="pointer-events-none absolute inset-0" width={BOY.w} height={BOY.h} style={{ overflow: "visible" }}>
            <defs><marker id="ok" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--muted-foreground)" /></marker></defs>
            {oklar.map((o) => { const a = merkez.get(o.a), b = merkez.get(o.b); if (!a || !b) return null; const [x1, y1] = kenar(a, b), [x2, y2] = kenar(b, a); return <line key={o.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted-foreground)" strokeWidth={2} markerEnd="url(#ok)" />; })}
            {cizgiler.map((c) => {
              const nk = c.noktalar.map((p) => p.join(",")).join(" ");
              return (
                <g key={c.id}>
                  {secili === c.id && <polyline points={nk} fill="none" stroke="var(--primary)" strokeOpacity={0.35} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />}
                  <polyline points={nk} fill="none" stroke={PALET[c.renk]} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                  <polyline points={nk} fill="none" stroke="transparent" strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: mod === "sec" ? "stroke" : "none", cursor: "move" }} onPointerDown={(e) => cizgiDown(e, c)} />
                </g>
              );
            })}
          </svg>
          {ogeler.length === 0 && oklar.length === 0 && cizgiler.length === 0 && <div className="pointer-events-none absolute left-0 top-0 flex h-[60vh] w-full items-center justify-center text-sm text-muted-foreground">Boş tahta: not, kutu, elips, metin, rakam kartı ekleyin; ok ve kalemle bağlayın.</div>}
          {ogeler.map((o) => (
            <div key={o.id} onPointerDown={(e) => ogeDown(e, o)} onDoubleClick={() => { if (o.tur !== "kart") { setDuzenle(o.id); setSecili(o.id); } }}
              style={{ left: o.x, top: o.y, width: o.w, height: o.h, background: o.tur === "metin" ? "transparent" : `color-mix(in srgb, ${PALET[o.renk]} ${o.tur === "not" ? 45 : 18}%, var(--card))`, borderColor: o.tur === "kutu" || o.tur === "elips" || o.tur === "kart" ? PALET[o.renk] : undefined, borderRadius: o.tur === "elips" ? "50%" : undefined }}
              className={cn("absolute select-none overflow-hidden rounded-md p-2 text-sm", mod === "ok" ? "cursor-pointer" : "cursor-grab active:cursor-grabbing", (o.tur === "kutu" || o.tur === "elips" || o.tur === "kart") && "border-2", o.tur === "not" && "shadow-md", o.tur === "elips" && "flex items-center justify-center text-center", secili === o.id && "outline outline-2 outline-primary", okBas === o.id && "outline-dashed")}>
              {o.tur === "kart"
                ? <div className="flex h-full flex-col justify-center"><div className="truncate text-[11px] text-muted-foreground">{duzenle === o.id ? "" : o.metin} · {o.kaynak}</div><div className="font-mono text-2xl font-semibold tabular">{kart(o)}</div></div>
                : duzenle === o.id
                  ? <textarea autoFocus value={o.metin} onChange={(e) => guncelle(o.id, { metin: e.target.value })} onBlur={() => setDuzenle(null)} onPointerDown={(e) => e.stopPropagation()} className="h-full w-full resize-none bg-transparent text-inherit outline-none" />
                  : <div className="h-full w-full whitespace-pre-wrap break-words">{o.metin}</div>}
              {secili === o.id && <div onPointerDown={(e) => boyutDown(e, o)} className="absolute bottom-0 right-0 size-3 cursor-nwse-resize rounded-sm bg-primary" />}
            </div>
          ))}
        </div>
      </div>
      <div className="text-[11px] text-muted-foreground">Sürükle: taşı · köşe: boyutlandır · çift tık: yaz · Ok: iki öğeyi bağlar · çizgiye tıkla: seç, taşı, Del ile sil · Del: sil · Esc: modu bırak</div>
    </div>
  );
}
