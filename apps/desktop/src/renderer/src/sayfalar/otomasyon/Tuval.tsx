/** Akış çizimi (React Flow). Düzenleyici ve çalışma geçmişi aynı kutuları kullanır. */
import { memo, useMemo } from "react";
import { Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps, type ReactFlowProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { PauseCircle } from "lucide-react";
import { dugumAdi, dugumCikislari, dugumTanimi, GRUPLAR, MODULLER, type AkisCizimi, type AkisDugum, type AkisDugumVerisi, type Alan, type Kosullar } from "@bordro/db/akis";
import { cn } from "@/lib/utils";
import { GRUP_RENGI, SimgeKutusu } from "./ortak";

export interface AdimIzi { durum: "TAMAM" | "BEKLİYOR" | "HATA" | "ÇALIŞIYOR"; giren: number; cikan: Record<string, number>; bekleyen?: number }
export interface KutuVerisi extends AkisDugumVerisi { _iz?: AdimIzi; _izVar?: boolean; _sorun?: number; _ozet?: string }
export type Kutu = Node<KutuVerisi, "adim">;

/** Kutudaki tek satırlık özet: seçilen koşul, metin ya da zaman */
export function ozetYaz(d: AkisDugum, alanlar: ReadonlyMap<string, string>): string {
  const a = d.data.ayar, t = dugumTanimi(d.data.tur), ad = (x: string) => alanlar.get(x) ?? x, metin = (x: unknown) => String(x ?? "").replace(/\{([^{}:]+)(:[^{}]*)?\}/g, (_m, y: string) => `‹${ad(y.trim())}›`);
  const kosul = (k: Kosullar | undefined) => (k?.satirlar ?? []).filter((x) => x.alan).map((x) => `${ad(x.alan)} ${x.op}${x.op === "boş" || x.op === "dolu" ? "" : ` ${metin(x.deger)}`}`).join(k?.bagla === "veya" ? " veya " : " ve ");
  const sec = (alan: string) => { const s = t?.ayarlar.find((x) => x.ad === alan); return s?.secenekler?.find((x) => x.kod === String(a[alan] ?? s.varsayilan ?? ""))?.ad ?? ""; };
  switch (d.data.tur) {
    case "zaman": { const g = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"]; return a.siklik === "dakika" ? `${String(a.dakika)} dakikada bir` : `${a.siklik === "haftalik" ? ((a.gunler ?? []) as number[]).map((x) => g[x - 1]).join(", ") : a.siklik === "aylik" ? `Ayın ${a.ayGunu === "son" ? "son günü" : `${String(a.ayGunu ?? 28)}. günü`}` : "Her gün"} ${String(a.saat ?? "09:00")}`; }
    case "yaklasan": return `${String(a.gun ?? 7)} gün kala`;
    case "kosul": case "filtre": return kosul(a.kosullar as Kosullar);
    case "bekle": return a.bicim === "tarih" ? `${ad(String(a.alan ?? "tarih"))} gününe kadar` : a.bicim === "saat" ? `Saat ${String(a.saat)} olana kadar` : `${String(a.miktar ?? 1)} ${sec("birim").toLocaleLowerCase("tr")}`;
    case "hesapla": return ((a.alanlar ?? []) as Array<{ ad: string }>).map((x) => x.ad).join(", ");
    case "ozetle": return ((a.grup ?? []) as string[]).length ? `${((a.grup ?? []) as string[]).map(ad).join(", ")} başına` : "Tek satıra toplar";
    case "sirala": return ad(String(a.alan ?? ""));
    case "sinirla": return `İlk ${String(a.adet ?? 10)}`;
    case "onay": case "sor": return metin(a.baslik);
    case "liste": return metin(a.satir);
    case "belgeKontrol": return String(a.belge ?? "");
    case "rapor": return sec("rapor");
    case "bordroKalemi": return String(a.kalem ?? "");
    default: return metin(a.metin ?? a.mesaj ?? "");
  }
}

const KutuGorunumu = memo(({ id, data, selected }: NodeProps<Kutu>) => {
  const t = dugumTanimi(data.tur), g = GRUP_RENGI[t?.grup ?? "eylem"], cikislar = dugumCikislari({ id, data }), iz = data._iz, adli = cikislar.length > 1 || Boolean(cikislar[0]?.ad);
  return (
    <div className={cn("w-60 rounded-lg border border-l-4 bg-card text-xs shadow-sm transition-shadow", g.serit, selected && "ring-2 ring-primary", data.kapali && "border-dashed opacity-60", data._izVar && !iz && "opacity-45",
      iz?.durum === "HATA" && "ring-2 ring-rose-500", iz?.durum === "BEKLİYOR" && "ring-2 ring-amber-500", !iz && data._sorun ? "ring-1 ring-amber-500/70" : "")}>
      {t?.grup !== "tetik" && <Handle type="target" position={Position.Left} className={cn("!size-3 !border-2 !border-background", g.tutamak)} style={{ top: 26 }} />}
      <div className="flex items-start gap-2 px-2.5 py-2">
        <SimgeKutusu tur={data.tur} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{dugumAdi({ id, data })}</div>
          <div className="line-clamp-2 text-muted-foreground" title={data._ozet}>{data._ozet || (data.ad?.trim() ? t?.ad : t?.modul ? MODULLER[t.modul] : GRUPLAR[t?.grup ?? "eylem"])}</div>
        </div>
        {data.kapali && <PauseCircle className="size-4 text-muted-foreground" aria-label="Kapalı adım" />}
        {iz && <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums", iz.durum === "HATA" ? "bg-rose-500 text-white" : iz.durum === "BEKLİYOR" ? "bg-amber-500 text-white" : "bg-emerald-600 text-white")} title="Giren kayıt">{iz.giren}</span>}
      </div>
      {adli ? (
        <div className="border-t py-1">
          {cikislar.map((c) => (
            <div key={c.kod} className={cn("relative flex items-center justify-end gap-1.5 px-3 py-0.5 text-[11px]", c.olumsuz ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>
              {iz?.cikan[c.kod] ? <span className="font-semibold tabular-nums">{iz.cikan[c.kod]}</span> : null}{c.ad || "Sonra"}
              <Handle id={c.kod} type="source" position={Position.Right} className={cn("!size-3 !border-2 !border-background", c.olumsuz ? "!bg-rose-500" : "!bg-emerald-600")} />
            </div>
          ))}
        </div>
      ) : cikislar[0] ? <Handle id={cikislar[0].kod} type="source" position={Position.Right} className={cn("!size-3 !border-2 !border-background", g.tutamak)} style={{ top: 26 }} /> : null}
    </div>
  );
});
const TURLER = { adim: KutuGorunumu };

export const kutuyaCevir = (c: AkisCizimi): Kutu[] => c.nodes.map((n) => ({ id: n.id, type: "adim", position: n.position ?? { x: 0, y: 0 }, initialWidth: 240, initialHeight: 80, data: n.data }));
export const bagaCevir = (c: AkisCizimi): Edge[] => c.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle || "cikis" }));
export const cizimeCevir = (nodes: Kutu[], edges: Edge[]): AkisCizimi => ({
  nodes: nodes.map((n) => ({ id: n.id, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: { tur: n.data.tur, ayar: n.data.ayar, ...(n.data.ad ? { ad: n.data.ad } : {}), ...(n.data.hata ? { hata: n.data.hata } : {}), ...(n.data.kapali ? { kapali: true } : {}), ...(n.data.not ? { not: n.data.not } : {}) } })),
  edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle || "cikis" })),
});

interface Props extends Omit<ReactFlowProps<Kutu, Edge>, "nodes" | "edges" | "nodeTypes"> { nodes: Kutu[]; edges: Edge[]; izler?: ReadonlyMap<string, AdimIzi> | null; sorunlar?: ReadonlyMap<string, number>; alanlar: ReadonlyMap<string, Alan> }
export function Tuval({ nodes, edges, izler, sorunlar, alanlar, children, ...rf }: Props) {
  const etiketler = useMemo(() => new Map([...alanlar].map(([k, a]) => [k, a.etiket])), [alanlar]);
  const kutular = useMemo(() => nodes.map((n): Kutu => ({ ...n, data: { ...n.data, _iz: izler?.get(n.id), _izVar: Boolean(izler), _sorun: sorunlar?.get(n.id), _ozet: ozetYaz({ id: n.id, data: n.data }, etiketler) } })), [nodes, izler, sorunlar, etiketler]);
  const baglar = useMemo(() => {
    const m = new Map(nodes.map((n) => [n.id, n]));
    return edges.map((e): Edge => {
      const d = m.get(e.source), kod = e.sourceHandle || "cikis", olumsuz = d && dugumCikislari({ id: d.id, data: d.data }).find((c) => c.kod === kod)?.olumsuz, sayi = izler?.get(e.source)?.cikan[kod] ?? 0, gecti = Boolean(sayi);
      const renk = olumsuz ? "#e11d48" : gecti ? "#059669" : "#94a3b8";
      return { ...e, animated: gecti, style: { stroke: renk, strokeWidth: gecti ? 2.5 : 1.5, opacity: izler && !gecti ? 0.35 : 1 }, markerEnd: { type: MarkerType.ArrowClosed, color: renk }, ...(gecti ? { label: String(sayi), labelStyle: { fontSize: 11, fontWeight: 600 } } : {}) };
    });
  }, [nodes, edges, izler]);
  return (
    <ReactFlow nodes={kutular} edges={baglar} nodeTypes={TURLER} proOptions={{ hideAttribution: true }} fitView fitViewOptions={{ padding: 40, maxZoom: 1 }} minZoom={0.2} {...rf}>
      <Background gap={20} /><Controls showInteractive={false} />{nodes.length > 8 && <MiniMap pannable zoomable />}{children}
    </ReactFlow>
  );
}
