import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  NodeResizer,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Copy, Download, FileText, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { StudyoBelge, StudyoSemaOzeti } from "@bordro/db/tipler";
import type { Firma } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Onay } from "@/components/Onay";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { ORNEK_WHITEBOARD, turBilgisi } from "./tipler";

interface SemaDugumVerisi extends Record<string, unknown> {
  title: string;
  color?: string;
  note?: string;
  docCode?: string;
  docType?: string;
}

const DortPort = () => (
  <>
    <Handle type="target" position={Position.Left} id="l" className="!size-2.5 !bg-primary" />
    <Handle type="target" position={Position.Top} id="t" className="!size-2.5 !bg-primary" />
    <Handle type="source" position={Position.Right} id="r" className="!size-2.5 !bg-primary" />
    <Handle type="source" position={Position.Bottom} id="b" className="!size-2.5 !bg-primary" />
  </>
);

const DocNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => {
  const renk = data.color || turBilgisi(data.docType || "FRM").renk;
  return (
    <div className={cn("w-56 rounded-lg border-2 bg-card p-3 text-xs shadow-sm", selected ? "border-primary ring-2 ring-primary/30" : "border-border")}>
      <DortPort />
      <div className="mb-1 flex items-center justify-between gap-1">
        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white" style={{ backgroundColor: renk }}>{data.docType || "FRM"}</span>
        <span className="truncate font-mono text-[10px] text-muted-foreground">{data.docCode || ""}</span>
      </div>
      <div className="line-clamp-2 font-semibold leading-snug">{data.title}</div>
      {data.note && <div className="mt-1 truncate text-[10px] text-muted-foreground">{data.note}</div>}
    </div>
  );
});

const FrameNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => {
  const renk = data.color || "#2563EB";
  return (
    <div
      className={cn("h-full min-h-[160px] w-full min-w-[200px] rounded-xl border-2 border-dashed p-3", selected && "ring-2 ring-primary/30")}
      style={{ borderColor: renk, backgroundColor: `${renk}0d` }}
    >
      <NodeResizer isVisible={selected} minWidth={180} minHeight={120} lineStyle={{ borderColor: renk }} />
      <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: renk }}>{data.title}</div>
    </div>
  );
});

const DiamondNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => {
  const renk = data.color || "#D97706";
  return (
    <div className={cn("relative flex h-28 w-36 items-center justify-center p-4 text-center text-xs font-semibold", selected && "drop-shadow-md")}>
      <DortPort />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <polygon points="50,3 97,50 50,97 3,50" className="fill-card" stroke={selected ? "var(--primary)" : renk} strokeWidth="3" />
      </svg>
      <span className="relative z-10 line-clamp-3">{data.title}</span>
    </div>
  );
});

const CylinderNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => {
  const renk = data.color || "#0891B2";
  return (
    <div className="relative flex h-24 w-40 items-center justify-center px-3 pt-5 text-center text-xs font-semibold">
      <DortPort />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d="M4,20 L4,82 A46,14 0 0,0 96,82 L96,20 Z" className="fill-card" stroke={selected ? "var(--primary)" : renk} strokeWidth="2.5" />
        <ellipse cx="50" cy="20" rx="46" ry="14" className="fill-secondary" stroke={selected ? "var(--primary)" : renk} strokeWidth="2.5" />
      </svg>
      <span className="relative z-10 line-clamp-2">{data.title}</span>
    </div>
  );
});

const PillNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => {
  const renk = data.color || "#059669";
  return (
    <div className={cn("min-w-[140px] rounded-full border-2 bg-card px-5 py-2.5 text-center text-xs font-semibold shadow-sm", selected && "ring-2 ring-primary/30")} style={{ borderColor: renk }}>
      <DortPort />
      {data.title}
    </div>
  );
});

const StickyNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => (
  <div
    className={cn("w-48 rounded-md border p-3 text-xs font-medium text-neutral-900 shadow-sm", selected && "ring-2 ring-primary")}
    style={{ backgroundColor: data.color || "#FEF3C7", borderColor: "rgba(0,0,0,0.12)" }}
  >
    <DortPort />
    {data.title}
  </div>
));

const RectNode = memo(({ data, selected }: NodeProps<Node<SemaDugumVerisi>>) => (
  <div
    className={cn("w-44 rounded-lg border-2 bg-card p-3 text-center text-xs font-semibold shadow-sm", selected ? "border-primary ring-2 ring-primary/30" : "border-border")}
    style={data.color ? { borderColor: data.color } : undefined}
  >
    <DortPort />
    {data.title}
  </div>
));

const NODE_TYPES = {
  doc: DocNode,
  frame: FrameNode,
  diamond: DiamondNode,
  cylinder: CylinderNode,
  pill: PillNode,
  sticky: StickyNode,
  rect: RectNode,
};

const xmlKacis = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const guvenliRenk = (r: unknown, varsayilan = "#334155") => {
  const s = String(r ?? "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : varsayilan;
};
const guvenliSayi = (n: unknown, varsayilan = 0) => (typeof n === "number" && Number.isFinite(n) ? n : varsayilan);

export interface WhiteboardSekmesiProps {
  semalar: StudyoSemaOzeti[];
  belgeler: StudyoBelge[];
  firmalar: Firma[];
  bekleyenBelge: StudyoBelge | null;
  onBekleyenTuketildi: () => void;
  onYenile: () => Promise<void>;
  onBelgeAc: (kod: string) => void;
}

const SEKIL_PALETI = [
  { tip: "doc", etiket: "Belge Kartı" },
  { tip: "frame", etiket: "Süreç Çerçevesi" },
  { tip: "diamond", etiket: "Karar Baklavası" },
  { tip: "pill", etiket: "Başlangıç / Bitiş" },
  { tip: "cylinder", etiket: "Veritabanı / Arşiv" },
  { tip: "rect", etiket: "Süreç Adımı" },
  { tip: "sticky", etiket: "Yapışkan Not" },
] as const;

function WhiteboardIc(p: WhiteboardSekmesiProps) {
  const yazar = islemIzni("parametre.yaz");
  const { fitView, screenToFlowPosition } = useReactFlow();
  const [aktifId, setAktifId] = useState<number | null>(null);
  const [semaAd, setSemaAd] = useState("İK Belge Mimarisi");
  const [firmaId, setFirmaId] = useState<number | null>(null);
  const [izgara, setIzgara] = useState(true);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<SemaDugumVerisi>>(ORNEK_WHITEBOARD.nodes as Node<SemaDugumVerisi>[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    ORNEK_WHITEBOARD.edges.map((e) => ({
      ...e,
      markerEnd: { type: MarkerType.ArrowClosed, color: e.data?.color ?? "#64748B" },
      style: { stroke: e.data?.color ?? "#64748B", strokeWidth: 2, ...(e.data?.dashed ? { strokeDasharray: "6 4" } : {}) },
    })),
  );
  const [seciliNodeId, setSeciliNodeId] = useState<string | null>(null);
  const [seciliEdgeId, setSeciliEdgeId] = useState<string | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [silinecek, setSilinecek] = useState<boolean>(false);
  const kapRef = useRef<HTMLDivElement | null>(null);
  const ilkAcilisRef = useRef(false);

  const semaAc = useCallback(async (id: number) => {
    try {
      const s = await window.api["studyo:semaAc"](id);
      setAktifId(s.id);
      setSemaAd(s.ad);
      setFirmaId(s.firmaId);
      setNodes((s.cizim.nodes as Node<SemaDugumVerisi>[]) ?? []);
      setEdges((s.cizim.edges as Edge[]) ?? []);
      setSeciliNodeId(null);
      setSeciliEdgeId(null);
      setTimeout(() => void fitView({ padding: 0.15 }), 50);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [setNodes, setEdges, fitView]);

  useEffect(() => {
    if (ilkAcilisRef.current || !p.semalar.length) return;
    ilkAcilisRef.current = true;
    void semaAc(p.semalar[0]!.id);
  }, [p.semalar, semaAc]);

  // Envanter'den "Whiteboard'a Ekle" ile gelen belge
  useEffect(() => {
    if (!p.bekleyenBelge) return;
    const b = p.bekleyenBelge;
    const yeni: Node<SemaDugumVerisi> = {
      id: `n-${Date.now()}`,
      type: "doc",
      position: { x: 180 + Math.floor(Math.random() * 140), y: 120 + Math.floor(Math.random() * 100) },
      data: {
        title: b.ad,
        docCode: b.kod,
        docType: b.turKodu,
        note: `${b.firmaKod ?? "Ortak"} · Rev ${String(b.revizyon).padStart(2, "0")}`,
        color: turBilgisi(b.turKodu).renk,
      },
    };
    setNodes((eski) => [...eski, yeni]);
    setSeciliNodeId(yeni.id);
    setSeciliEdgeId(null);
    p.onBekleyenTuketildi();
    toast.success(`${b.kod} Whiteboard tuvaline eklendi.`);
  }, [p, setNodes]);

  const onConnect = useCallback((conn: Connection) => {
    setEdges((eski) =>
      addEdge(
        {
          ...conn,
          type: "default",
          label: "İlişki",
          markerEnd: { type: MarkerType.ArrowClosed, color: "#64748B" },
          style: { stroke: "#64748B", strokeWidth: 2 },
          data: { color: "#64748B", dashed: false },
        },
        eski,
      ),
    );
  }, [setEdges]);

  const sekilEkle = (tip: string) => {
    const pos = screenToFlowPosition({ x: window.innerWidth * 0.45, y: window.innerHeight * 0.45 });
    const varsayilan: Record<string, SemaDugumVerisi> = {
      doc: { title: "Yeni Belge Kartı", docCode: "İK-FRM-00001", docType: "FRM", note: "Taslak", color: "#2563EB" },
      frame: { title: "YENİ SÜREÇ ÇERÇEVESİ", color: "#2563EB" },
      diamond: { title: "Onay Kararı?", color: "#D97706" },
      pill: { title: "Başlangıç / Bitiş", color: "#059669" },
      cylinder: { title: "Arşiv / Veritabanı", color: "#0891B2" },
      rect: { title: "Süreç Adımı", color: "#475569" },
      sticky: { title: "Notunuzu yazın...", color: "#FEF3C7" },
    };
    const yeni: Node<SemaDugumVerisi> = {
      id: `n-${Date.now()}`,
      type: tip,
      position: { x: Math.round(pos.x), y: Math.round(pos.y) },
      ...(tip === "frame" ? { style: { width: 280, height: 220 } } : {}),
      data: varsayilan[tip] ?? { title: "Öğe" },
    };
    setNodes((eski) => [...eski, yeni]);
    setSeciliNodeId(yeni.id);
    setSeciliEdgeId(null);
  };

  const kaydet = async () => {
    if (!semaAd.trim()) { toast.error("Şema adı yazın."); return; }
    setKaydediliyor(true);
    try {
      const id = await window.api["studyo:semaKaydet"]({
        id: aktifId ?? undefined,
        ad: semaAd.trim(),
        firmaId,
        cizim: { nodes, edges },
      });
      setAktifId(id);
      await p.onYenile();
      toast.success("Whiteboard şeması kaydedildi.");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  const yeniSema = () => {
    setAktifId(null);
    setSemaAd("Yeni Belge Mimarisi");
    setNodes([]);
    setEdges([]);
    setSeciliNodeId(null);
    setSeciliEdgeId(null);
  };

  const ornekYukle = () => {
    setAktifId(null);
    setSemaAd("İK Belge Mimarisi (Örnek)");
    setNodes(ORNEK_WHITEBOARD.nodes as Node<SemaDugumVerisi>[]);
    setEdges(
      ORNEK_WHITEBOARD.edges.map((e) => ({
        ...e,
        markerEnd: { type: MarkerType.ArrowClosed, color: e.data?.color ?? "#64748B" },
        style: { stroke: e.data?.color ?? "#64748B", strokeWidth: 2, ...(e.data?.dashed ? { strokeDasharray: "6 4" } : {}) },
      })),
    );
    setTimeout(() => void fitView({ padding: 0.15 }), 50);
  };

  const svgIndir = () => {
    if (!nodes.length) { toast.info("İndirilecek düğüm yok."); return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const nodeMap = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const n of nodes) {
      const x = guvenliSayi(n.position.x);
      const y = guvenliSayi(n.position.y);
      const w = n.type === "frame" ? 280 : 200;
      const h = n.type === "frame" ? 220 : 68;
      nodeMap.set(n.id, { x, y, w, h });
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
    }
    const pad = 40;
    const vbX = Math.round(minX - pad);
    const vbY = Math.round(minY - pad);
    const vbW = Math.max(400, Math.round(maxX - minX + pad * 2));
    const vbH = Math.max(300, Math.round(maxY - minY + pad * 2));

    const kenarSvg = edges.map((e) => {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (!a || !b) return "";
      const x1 = Math.round(a.x + a.w / 2);
      const y1 = Math.round(a.y + a.h / 2);
      const x2 = Math.round(b.x + b.w / 2);
      const y2 = Math.round(b.y + b.h / 2);
      const veri = (e.data ?? {}) as { color?: string; dashed?: boolean };
      const renk = guvenliRenk(veri.color, "#64748B");
      const dash = veri.dashed ? ` stroke-dasharray="6 4"` : "";
      const etiket = e.label
        ? `<text x="${Math.round((x1 + x2) / 2)}" y="${Math.round((y1 + y2) / 2 - 4)}" font-family="sans-serif" font-size="10" text-anchor="middle" fill="${renk}">${xmlKacis(e.label)}</text>`
        : "";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${renk}" stroke-width="2"${dash}/>${etiket}`;
    }).join("");

    const dugumSvg = nodes.map((n) => {
      const box = nodeMap.get(n.id)!;
      const renk = guvenliRenk(n.data.color, "#334155");
      const fill = n.type === "sticky" ? guvenliRenk(n.data.color, "#FEF3C7") : "#ffffff";
      const dash = n.type === "frame" ? ` stroke-dasharray="6 4" fill-opacity="0.08"` : "";
      return `<rect x="${Math.round(box.x)}" y="${Math.round(box.y)}" width="${box.w}" height="${box.h}" rx="8" fill="${n.type === "frame" ? renk : fill}" stroke="${renk}" stroke-width="2"${dash}/>`
        + `<text x="${Math.round(box.x + 12)}" y="${Math.round(box.y + (n.type === "frame" ? 22 : 36))}" font-family="sans-serif" font-size="12" fill="#0f172a">${xmlKacis(n.data.title)}</text>`;
    }).join("");

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="${vbX} ${vbY} ${vbW} ${vbH}"><rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#f8fafc"/>${kenarSvg}${dugumSvg}</svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${semaAd.replace(/[^A-Za-z0-9ÇĞİÖŞÜçğıöşü_-]+/g, "-") || "sema"}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Whiteboard SVG indirildi.");
  };

  const seciliNode = useMemo(() => nodes.find((n) => n.id === seciliNodeId) ?? null, [nodes, seciliNodeId]);
  const seciliEdge = useMemo(() => edges.find((e) => e.id === seciliEdgeId) ?? null, [edges, seciliEdgeId]);

  const nodeGuncelle = (kismi: Partial<SemaDugumVerisi>) => {
    if (!seciliNodeId) return;
    setNodes((eski) => eski.map((n) => (n.id === seciliNodeId ? { ...n, data: { ...n.data, ...kismi } } : n)));
  };

  const edgeGuncelle = (kismi: { label?: string; type?: string; color?: string; dashed?: boolean }) => {
    if (!seciliEdgeId) return;
    setEdges((eski) =>
      eski.map((e) => {
        if (e.id !== seciliEdgeId) return e;
        const veri = (e.data ?? {}) as { color?: string; dashed?: boolean };
        const color = kismi.color ?? veri.color ?? "#64748B";
        const dashed = kismi.dashed ?? veri.dashed ?? false;
        return {
          ...e,
          ...(kismi.label !== undefined ? { label: kismi.label } : {}),
          ...(kismi.type !== undefined ? { type: kismi.type } : {}),
          data: { ...veri, color, dashed },
          markerEnd: { type: MarkerType.ArrowClosed, color },
          style: { stroke: color, strokeWidth: 2, ...(dashed ? { strokeDasharray: "6 4" } : {}) },
        };
      }),
    );
  };

  const seciliKopyala = () => {
    if (!seciliNode) return;
    const kopya: Node<SemaDugumVerisi> = {
      ...seciliNode,
      id: `n-${Date.now()}`,
      position: { x: seciliNode.position.x + 28, y: seciliNode.position.y + 28 },
      selected: false,
    };
    setNodes((eski) => [...eski, kopya]);
    setSeciliNodeId(kopya.id);
  };

  const seciliSil = () => {
    if (seciliNodeId) {
      setNodes((eski) => eski.filter((n) => n.id !== seciliNodeId));
      setEdges((eski) => eski.filter((e) => e.source !== seciliNodeId && e.target !== seciliNodeId));
      setSeciliNodeId(null);
    } else if (seciliEdgeId) {
      setEdges((eski) => eski.filter((e) => e.id !== seciliEdgeId));
      setSeciliEdgeId(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full max-w-full min-w-0 flex-col overflow-hidden bg-background">
      {/* Üst araç çubuğu */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b bg-card px-3 py-1.5 text-xs">
        <select
          className="h-7 max-w-[180px] rounded-md border bg-secondary px-2 text-xs"
          value={aktifId ?? ""}
          onChange={(e) => { if (e.target.value) void semaAc(Number(e.target.value)); }}
        >
          {!aktifId && <option value="">(Kaydedilmemiş Şema)</option>}
          {p.semalar.map((s) => <option key={s.id} value={s.id}>{s.ad} ({s.dugumSayisi})</option>)}
        </select>
        <Input className="h-7 w-44 text-xs" value={semaAd} onChange={(e) => setSemaAd(e.target.value)} placeholder="Şema adı..." disabled={!yazar} />
        <select className="h-7 rounded-md border bg-secondary px-2 text-xs" value={firmaId ?? ""} onChange={(e) => setFirmaId(e.target.value ? Number(e.target.value) : null)} disabled={!yazar}>
          <option value="">Ortak</option>
          {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}
        </select>
        <Button size="sm" variant={izgara ? "default" : "outline"} className="h-7 px-2 text-[11px]" onClick={() => setIzgara((v) => !v)}>Izgara</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => void fitView({ padding: 0.15 })}>Sığdır</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={svgIndir}><Download className="size-3" /> SVG</Button>
        <div className="ml-auto flex items-center gap-1">
          {yazar && <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={ornekYukle}>Örnek Yükle</Button>}
          {yazar && <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={yeniSema}><Plus className="size-3" /> Yeni</Button>}
          {yazar && <Button size="sm" className="h-7 px-2.5 text-[11px]" disabled={kaydediliyor} onClick={() => void kaydet()}><Save className="size-3" /> {kaydediliyor ? "..." : "Kaydet"}</Button>}
          {yazar && aktifId && <Button size="sm" variant="destructive" className="h-7 px-2 text-[11px]" onClick={() => setSilinecek(true)}><Trash2 className="size-3" /></Button>}
        </div>
      </div>

      {/* Gövde */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Sol Palet */}
        <aside className="flex w-44 shrink-0 flex-col gap-1.5 overflow-y-auto border-r bg-card p-2.5 text-xs">
          <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Şekiller &amp; Kartlar</div>
          {SEKIL_PALETI.map((s) => (
            <Button key={s.tip} size="sm" variant="outline" className="h-7 justify-start text-[11px]" disabled={!yazar} onClick={() => sekilEkle(s.tip)}>
              + {s.etiket}
            </Button>
          ))}
          <p className="mt-2 border-t pt-2 text-[10px] leading-relaxed text-muted-foreground">
            Taşımak için sürükleyin, bağlantı kurmak için kenardaki noktalardan diğer karta çekin.
          </p>
        </aside>

        {/* Merkez React Flow */}
        <div ref={kapRef} className="h-full min-h-0 min-w-0 flex-1">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => { setSeciliNodeId(n.id); setSeciliEdgeId(null); }}
            onEdgeClick={(_, e) => { setSeciliEdgeId(e.id); setSeciliNodeId(null); }}
            onPaneClick={() => { setSeciliNodeId(null); setSeciliEdgeId(null); }}
            nodeTypes={NODE_TYPES}
            snapToGrid={izgara}
            snapGrid={[16, 16]}
            nodesDraggable={yazar}
            nodesConnectable={yazar}
            deleteKeyCode={yazar ? ["Backspace", "Delete"] : null}
            fitView
          >
            <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
            <Controls />
            <MiniMap zoomable pannable />
          </ReactFlow>
        </div>

        {/* Sağ Denetçi */}
        {(seciliNode || seciliEdge) && (
          <aside className="flex w-60 shrink-0 flex-col gap-2.5 overflow-y-auto border-l bg-card p-3 text-xs">
            {seciliNode ? (
              <>
                <div className="font-semibold">Eleman Özellikleri</div>
                {seciliNode.type === "doc" && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">Envanterden Bağla</Label>
                    <select
                      disabled={!yazar}
                      className="h-8 w-full rounded-md border bg-secondary px-2 text-xs"
                      value={seciliNode.data.docCode ?? ""}
                      onChange={(e) => {
                        const b = p.belgeler.find((x) => x.kod === e.target.value);
                        if (b) {
                          nodeGuncelle({
                            docCode: b.kod,
                            docType: b.turKodu,
                            title: b.ad,
                            note: `${b.firmaKod ?? "Ortak"} · Rev ${String(b.revizyon).padStart(2, "0")}`,
                            color: turBilgisi(b.turKodu).renk,
                          });
                        }
                      }}
                    >
                      <option value="">— Seçiniz —</option>
                      {p.belgeler.map((b) => <option key={b.id} value={b.kod}>{b.kod} · {b.ad}</option>)}
                    </select>
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-[11px]">Başlık / Metin</Label>
                  <Input className="h-8 text-xs" disabled={!yazar} value={seciliNode.data.title} onChange={(e) => nodeGuncelle({ title: e.target.value })} />
                </div>
                {seciliNode.type === "doc" && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">Alt Not</Label>
                    <Input className="h-8 text-xs" disabled={!yazar} value={seciliNode.data.note ?? ""} onChange={(e) => nodeGuncelle({ note: e.target.value })} />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-[11px]">Renk</Label>
                  <input type="color" disabled={!yazar} className="h-7 w-full cursor-pointer rounded border bg-secondary p-0.5" value={seciliNode.data.color ?? "#2563EB"} onChange={(e) => nodeGuncelle({ color: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5 pt-2">
                  {seciliNode.data.docCode && p.belgeler.some((x) => x.kod === seciliNode.data.docCode) && (
                    <Button size="sm" className="h-7 text-[11px]" onClick={() => p.onBelgeAc(seciliNode.data.docCode!)}>
                      <FileText className="size-3" /> A4 Editörde Aç
                    </Button>
                  )}
                  {yazar && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" className="h-7 flex-1 text-[11px]" onClick={seciliKopyala}><Copy className="size-3" /> Kopyala</Button>
                      <Button size="sm" variant="destructive" className="h-7 px-2 text-[11px]" onClick={seciliSil}><Trash2 className="size-3" /></Button>
                    </div>
                  )}
                </div>
              </>
            ) : seciliEdge ? (
              <>
                <div className="font-semibold">Bağlantı Ayarları</div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Etiket</Label>
                  <Input className="h-8 text-xs" disabled={!yazar} value={String(seciliEdge.label ?? "")} onChange={(e) => edgeGuncelle({ label: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Çizgi Tipi</Label>
                  <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" disabled={!yazar} value={seciliEdge.type ?? "default"} onChange={(e) => edgeGuncelle({ type: e.target.value })}>
                    <option value="default">Eğri (Bezier)</option>
                    <option value="straight">Düz</option>
                    <option value="smoothstep">Dirsekli</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" disabled={!yazar} checked={Boolean((seciliEdge.data as { dashed?: boolean } | undefined)?.dashed)} onChange={(e) => edgeGuncelle({ dashed: e.target.checked })} />
                  Kesikli Çizgi
                </label>
                <div className="space-y-1">
                  <Label className="text-[11px]">Renk</Label>
                  <input type="color" disabled={!yazar} className="h-7 w-full cursor-pointer rounded border bg-secondary p-0.5" value={String((seciliEdge.data as { color?: string } | undefined)?.color ?? "#64748B")} onChange={(e) => edgeGuncelle({ color: e.target.value })} />
                </div>
                {yazar && (
                  <Button size="sm" variant="destructive" className="h-7 text-[11px]" onClick={seciliSil}>
                    <Trash2 className="size-3" /> Bağlantıyı Sil
                  </Button>
                )}
              </>
            ) : null}
          </aside>
        )}
      </div>

      <Onay
        acik={silinecek}
        kapat={() => setSilinecek(false)}
        baslik="Whiteboard Şemasını Sil"
        aciklama={<span><strong>{semaAd}</strong> şemasını kalıcı olarak silmek istediğinize emin misiniz?</span>}
        onayMetni="Evet, Sil"
        onayla={async () => {
          if (!aktifId) return;
          try {
            await window.api["studyo:semaSil"](aktifId);
            setSilinecek(false);
            yeniSema();
            await p.onYenile();
            toast.success("Şema silindi.");
          } catch (e) {
            toast.error(hataMesaji(e));
          }
        }}
      />
    </div>
  );
}

export function WhiteboardSekmesi(p: WhiteboardSekmesiProps) {
  return (
    <ReactFlowProvider>
      <WhiteboardIc {...p} />
    </ReactFlowProvider>
  );
}
