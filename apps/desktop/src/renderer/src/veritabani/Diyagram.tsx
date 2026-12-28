/**
 * İlişki diyagramı: tablolar yabancı anahtar derinliğine göre sütunlara dizilir (başvurulan solda),
 * her yabancı anahtar kaynak kolondan hedef kolona bir eğriyle çizilir. Tabloya tıklamak ayrıntısını açar.
 */
import { useMemo, useState } from "react";
import { KeyRound, Link2, Minus, Plus } from "lucide-react";
import type { SemaNesnesi } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { useDb } from "./baglam";

const GEN = 230, BAS = 28, SATIR = 19, ARA_X = 110, ARA_Y = 28, KENAR = 24;

interface Kutu { t: SemaNesnesi; x: number; y: number; kolonlar: SemaNesnesi["kolonlar"]; h: number }

export function Diyagram() {
  const { sema, semaHata, sec } = useDb();
  const [tumKolonlar, setTumKolonlar] = useState(false);
  const [olcek, setOlcek] = useState(1);
  const [vurgu, setVurgu] = useState<string | null>(null);

  const { kutular, cizgiler, gen, yuk } = useMemo(() => {
    const tablolar = (sema?.tablolar ?? []).filter((t) => t.tur === "TABLO");
    const ada = new Map(tablolar.map((t) => [t.ad, t]));
    const seviye = new Map<string, number>();
    const hesapla = (ad: string, yol: Set<string>): number => {
      if (seviye.has(ad)) return seviye.get(ad)!;
      const t = ada.get(ad);
      if (!t || yol.has(ad)) return 0;
      yol.add(ad);
      const hedefler = t.iliskiler.map((r) => r.hedefTablo).filter((h) => h !== ad && ada.has(h));
      const s = hedefler.length ? 1 + Math.max(...hedefler.map((h) => hesapla(h, yol))) : 0;
      yol.delete(ad);
      seviye.set(ad, s);
      return s;
    };
    tablolar.forEach((t) => hesapla(t.ad, new Set()));
    // İlişkisi olmayan tablolar (ayar, denetim izi...) en sağdaki ayrı sütuna
    const bagli = new Set(tablolar.flatMap((t) => (t.iliskiler.length ? [t.ad, ...t.iliskiler.map((r) => r.hedefTablo)] : [])));
    const maxS = Math.max(0, ...[...seviye.entries()].filter(([a]) => bagli.has(a)).map(([, s]) => s));
    const sutunlar: SemaNesnesi[][] = [];
    for (const t of tablolar) {
      const s = bagli.has(t.ad) ? seviye.get(t.ad)! : maxS + 1;
      (sutunlar[s] ??= []).push(t);
    }
    const kutular = new Map<string, Kutu>();
    let yuk = 0;
    sutunlar.forEach((liste, i) => {
      let y = KENAR;
      for (const t of liste ?? []) {
        const fk = new Set(t.iliskiler.map((r) => r.kolon));
        const kolonlar = tumKolonlar ? t.kolonlar : t.kolonlar.filter((k) => k.birincilAnahtar || fk.has(k.ad));
        const h = BAS + Math.max(1, kolonlar.length) * SATIR + 6;
        kutular.set(t.ad, { t, x: KENAR + i * (GEN + ARA_X), y, kolonlar, h });
        y += h + ARA_Y;
      }
      yuk = Math.max(yuk, y);
    });
    const satirY = (k: Kutu, kolon: string) => {
      const i = k.kolonlar.findIndex((c) => c.ad === kolon);
      return k.y + BAS + (i < 0 ? 0 : i) * SATIR + SATIR / 2 + 2;
    };
    const cizgiler = [...kutular.values()].flatMap((k) => k.t.iliskiler.flatMap((r) => {
      const h = kutular.get(r.hedefTablo);
      if (!h) return [];
      const y1 = satirY(k, r.kolon), y2 = satirY(h, r.hedefKolon);
      let d: string;
      if (h === k) {
        const x = k.x + GEN;
        d = `M ${x} ${y1} C ${x + 40} ${y1}, ${x + 40} ${y2}, ${x} ${y2}`;
      } else if (h.x < k.x) {
        const x1 = k.x, x2 = h.x + GEN, m = (x1 - x2) / 2;
        d = `M ${x1} ${y1} C ${x1 - m} ${y1}, ${x2 + m} ${y2}, ${x2} ${y2}`;
      } else {
        const x1 = k.x + GEN, x2 = h.x, m = Math.max(40, (x2 - x1) / 2);
        d = `M ${x1} ${y1} C ${x1 + m} ${y1}, ${x2 - m} ${y2}, ${x2} ${y2}`;
      }
      return [{ anahtar: `${k.t.ad}.${r.kolon}`, kaynak: k.t.ad, hedef: r.hedefTablo, d }];
    }));
    return { kutular: [...kutular.values()], cizgiler, gen: KENAR * 2 + sutunlar.length * (GEN + ARA_X) - ARA_X, yuk: yuk + KENAR };
  }, [sema, tumKolonlar]);

  if (!sema && semaHata) return <div role="alert" className="p-6 text-sm">{semaHata}</div>;
  if (!sema) return <div className="p-6 text-sm text-muted-foreground">Şema yükleniyor…</div>;
  const ilgili = (a: string, b: string) => vurgu !== null && (vurgu === a || vurgu === b);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-4 border-b px-6 py-2 text-sm">
        <span className="font-medium">İlişki diyagramı</span>
        <span className="text-xs text-muted-foreground">Ok yönü: yabancı anahtar → başvurulan tablo. Tabloya tıklayınca ayrıntısı açılır.</span>
        <div className="flex-1" />
        <label className="flex items-center gap-2 text-xs">
          <Checkbox checked={tumKolonlar} onCheckedChange={(c) => setTumKolonlar(c === true)} /> Tüm kolonlar
        </label>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="size-7" onClick={() => setOlcek((o) => Math.max(0.3, +(o - 0.1).toFixed(1)))}><Minus className="size-3.5" /></Button>
          <button className="w-12 text-center text-xs tabular-nums" onClick={() => setOlcek(1)} title="%100">{Math.round(olcek * 100)}%</button>
          <Button variant="outline" size="icon" className="size-7" onClick={() => setOlcek((o) => Math.min(2, +(o + 0.1).toFixed(1)))}><Plus className="size-3.5" /></Button>
        </div>
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto bg-muted/30"
        onWheel={(e) => { if (e.ctrlKey) { e.preventDefault(); setOlcek((o) => Math.min(2, Math.max(0.3, +(o - Math.sign(e.deltaY) * 0.1).toFixed(1)))); } }}
      >
        <svg width={gen * olcek} height={yuk * olcek} viewBox={`0 0 ${gen} ${yuk}`} className="select-none">
          <defs>
            <marker id="ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-muted-foreground" />
            </marker>
            <marker id="ok-v" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-primary" />
            </marker>
          </defs>
          {cizgiler.map((c) => (
            <path key={c.anahtar} d={c.d} fill="none" markerEnd={ilgili(c.kaynak, c.hedef) ? "url(#ok-v)" : "url(#ok)"}
              className={cn("transition-opacity", ilgili(c.kaynak, c.hedef) ? "stroke-primary" : "stroke-muted-foreground/60", vurgu && !ilgili(c.kaynak, c.hedef) && "opacity-20")}
              strokeWidth={ilgili(c.kaynak, c.hedef) ? 2 : 1.25} />
          ))}
          {kutular.map((k) => {
            const fk = new Set(k.t.iliskiler.map((r) => r.kolon));
            const soluk = vurgu !== null && vurgu !== k.t.ad && !cizgiler.some((c) => ilgili(c.kaynak, c.hedef) && (c.kaynak === k.t.ad || c.hedef === k.t.ad));
            return (
              <g key={k.t.ad} transform={`translate(${k.x} ${k.y})`} className={cn("cursor-pointer transition-opacity", soluk && "opacity-40")}
                onMouseEnter={() => setVurgu(k.t.ad)} onMouseLeave={() => setVurgu(null)} onClick={() => sec({ tur: "tablo", ad: k.t.ad })}>
                <rect width={GEN} height={k.h} rx={7} className={cn("fill-card", vurgu === k.t.ad ? "stroke-primary" : "stroke-border")} strokeWidth={vurgu === k.t.ad ? 2 : 1} />
                <path d={`M 0 7 a 7 7 0 0 1 7 -7 h ${GEN - 14} a 7 7 0 0 1 7 7 v ${BAS - 7} h ${-GEN} z`} className="fill-primary/10" />
                <text x={10} y={18} className="fill-foreground font-mono text-[12px] font-semibold">{k.t.ad}</text>
                <text x={GEN - 10} y={18} textAnchor="end" className="fill-muted-foreground text-[10px]">{k.t.satirSayisi?.toLocaleString("tr-TR")}</text>
                {k.kolonlar.map((c, i) => (
                  <g key={c.ad} transform={`translate(0 ${BAS + i * SATIR})`}>
                    <foreignObject x={8} y={3} width={14} height={14}>
                      {c.birincilAnahtar ? <KeyRound className="size-3 text-amber-600" /> : fk.has(c.ad) ? <Link2 className="size-3 text-sky-600" /> : null}
                    </foreignObject>
                    <text x={26} y={14} className="fill-foreground font-mono text-[11px]">{c.ad}</text>
                    <text x={GEN - 10} y={14} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">{c.tip.toLowerCase()}</text>
                  </g>
                ))}
                {!k.kolonlar.length && <text x={26} y={BAS + 14} className="fill-muted-foreground text-[11px]">(anahtar kolon yok)</text>}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
