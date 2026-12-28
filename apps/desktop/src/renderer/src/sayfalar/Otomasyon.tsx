/**
 * Otomasyon kuralları: tetikleyici → koşul (evet/hayır) → eylem akışlarını sürükle-bırak kurar (React Flow).
 * Kurallar veritabanında (şema v27, denetim izli). Aktif kurallar gerçek olaylarda (işe giriş, çıkış, izin, icra,
 * ay kilidi) ÖNERİ üretir; öneriler "Öneriler" sekmesinde onaylanınca uygulanır. Simülasyon yan etkisizdir.
 */
import { memo, useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, addEdge, useEdgesState,
  useNodesState, useReactFlow, type Connection, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toast } from "sonner";
import {
  AlertTriangle, Check, CircleDot, Copy, GitBranch, Inbox, ListChecks, Play, Plus, RotateCcw, Save, Sparkles, Trash2, X, Zap,
} from "lucide-react";
import {
  EYLEMLER, EYLEM_KODLARI, OPERATORLER, TETIKLER, TETIK_KODLARI, akisCalistir, akisDenetle, degiskenEtiketi, eylemOzeti,
  type Akis, type CalismaSonucu, type DugumVerisi, type EylemAyari, type EylemKodu, type OneriKarari, type Operator,
  type OtomasyonKurali, type OtomasyonOnerisi, type TetikKodu,
} from "@bordro/db/otomasyon-hesap";
import type { SablonBilgisi } from "@bordro/db/tipler";
import type { CalismaAlaniOzeti } from "../../../shared/api";
import type { Personel } from "../../../shared/tablolar";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../lib/alan-izin";
import { useCalisma } from "../calisma";
import { FirmaBolumleri } from "@/components/FirmaBolumleri";
import { useSaltOkunur } from "../uygulama";

type KNode = Node<DugumVerisi>;
const yeniId = () => Math.random().toString(36).slice(2, 9);

// ---------- Düğümler ----------
const kutu = "w-52 rounded-lg border-2 bg-card px-3 py-2 text-xs shadow-sm";
const TetikDugumu = memo(({ data, selected }: NodeProps<KNode>) => (
  <div className={cn(kutu, "border-violet-500", selected && "ring-2 ring-violet-400")}>
    <div className="flex items-center gap-1 font-semibold text-violet-600 dark:text-violet-400"><Zap className="size-3.5" /> Tetikleyici</div>
    <div className="mt-0.5 font-medium">{data.tetik ? TETIKLER[data.tetik].ad : "Olay seçin"}</div>
    <Handle type="source" position={Position.Right} className="!size-2.5 !bg-violet-500" />
  </div>
));
const KosulDugumu = memo(({ data, selected }: NodeProps<KNode>) => {
  const k = data.kosul;
  const deger = k && (k.op === "boş" || k.op === "dolu" ? "" : ` ${k.deger || "…"}`);
  return (
    <div className={cn(kutu, "border-sky-500", selected && "ring-2 ring-sky-400")}>
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-sky-500" />
      <div className="flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400"><GitBranch className="size-3.5" /> Koşul</div>
      <div className="mt-0.5 font-medium">{k ? `${degiskenEtiketi(data.kokTetik as TetikKodu | undefined, k.degisken) || "alan seçin"} ${k.op}${deger}` : "Tanımsız"}</div>
      <div className="mt-1 text-right text-[10px] text-emerald-600">evet ▸</div>
      <div className="text-right text-[10px] text-rose-600">hayır ▸</div>
      <Handle id="evet" type="source" position={Position.Right} style={{ top: "62%" }} className="!size-2.5 !bg-emerald-500" />
      <Handle id="hayir" type="source" position={Position.Right} style={{ top: "86%" }} className="!size-2.5 !bg-rose-500" />
    </div>
  );
});
/** Kutuda "{adSoyad}" yerine "‹Ad soyad›" gösterir (kayıtlı metin aynı kalır). */
const okunur = (metin: string, tetik: TetikKodu | undefined) => metin.replace(/\{(\w+)\}/g, (_m, ad: string) => `‹${degiskenEtiketi(tetik, ad)}›`);
const EylemDugumu = memo(({ data, selected }: NodeProps<KNode>) => (
  <div className={cn(kutu, "border-emerald-600", selected && "ring-2 ring-emerald-400")}>
    <Handle type="target" position={Position.Left} className="!size-2.5 !bg-emerald-600" />
    <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"><CircleDot className="size-3.5" /> {data.eylem ? EYLEMLER[data.eylem.tur].ad : "Eylem"}</div>
    <div className="mt-0.5 line-clamp-2 text-muted-foreground" title={data.eylem ? okunur(eylemOzeti(data.eylem), data.kokTetik as TetikKodu | undefined) : ""}>{data.eylem ? okunur(eylemOzeti(data.eylem), data.kokTetik as TetikKodu | undefined) || "—" : "—"}</div>
    <Handle type="source" position={Position.Right} className="!size-2.5 !bg-emerald-600" />
  </div>
));
const TURLER = { tetik: TetikDugumu, kosul: KosulDugumu, eylem: EylemDugumu };

// ---------- Örnek kurallar (pasif eklenir) ----------
const dugum = (id: string, x: number, y: number, data: DugumVerisi) => ({ id, type: data.tur, position: { x, y }, data });
const kenar = (source: string, target: string, sourceHandle?: string) => ({ id: `e${yeniId()}`, source, target, sourceHandle: sourceHandle ?? null });
const ORNEKLER: Array<{ ad: string; akis: Akis }> = [
  {
    ad: "İşten çıkış: kıdem ödemesi ve bildirge",
    akis: {
      nodes: [
        dugum("t", 0, 110, { tur: "tetik", tetik: "cikis" }),
        dugum("k", 250, 100, { tur: "kosul", kosul: { degisken: "kidemHakki", op: "=", deger: "EVET" } }),
        dugum("f", 500, 0, { tur: "eylem", eylem: { tur: "finans", metin: "{adSoyad} kıdem tazminatı", tutarDegiskeni: "kidemTutari", gun: 7 } }),
        dugum("g", 500, 210, { tur: "eylem", eylem: { tur: "gorev", metin: "{adSoyad} — SGK işten ayrılış bildirgesi ({cikisTarihi})", gun: 10 } }),
      ],
      edges: [kenar("t", "k"), kenar("k", "f", "evet"), kenar("t", "g")],
    },
  },
  {
    ad: "Ay kilidi: eksik günlü personeli bildir",
    akis: {
      nodes: [
        dugum("t", 0, 60, { tur: "tetik", tetik: "kilitKisi" }),
        dugum("k", 250, 50, { tur: "kosul", kosul: { degisken: "primGunu", op: "<", deger: "30" } }),
        dugum("u", 500, 30, { tur: "eylem", eylem: { tur: "uyari", metin: "{adSoyad}: {donem} prim günü {primGunu}" } }),
      ],
      edges: [kenar("t", "k"), kenar("k", "u", "evet")],
    },
  },
  {
    ad: "İşe giriş: BES otomatik katılım",
    akis: {
      nodes: [
        dugum("t", 0, 60, { tur: "tetik", tetik: "giris" }),
        dugum("k", 250, 50, { tur: "kosul", kosul: { degisken: "yas", op: "<", deger: "45" } }),
        dugum("g", 500, 30, { tur: "eylem", eylem: { tur: "gorev", metin: "{adSoyad} BES kaydı (kartta BES oranı)", gun: 30 } }),
      ],
      edges: [kenar("t", "k"), kenar("k", "g", "evet")],
    },
  },
];

const bosAkis = (): Akis => ({ nodes: [dugum(yeniId(), 0, 100, { tur: "tetik", tetik: "cikis" })], edges: [] });

// ---------- Kural editörü ----------
function Editor({ firmaId, saltOkunur }: { firmaId: number; saltOkunur: boolean }) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [kurallar, setKurallar] = useState<OtomasyonKurali[]>([]);
  const [seciliKural, setSeciliKural] = useState<number | "yeni" | null>(null);
  const [ad, setAd] = useState("");
  const [aktif, setAktif] = useState(false);
  const [genel, setGenel] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<KNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [kirli, setKirli] = useState(false);
  const [seciliId, setSeciliId] = useState<string | null>(null);
  const [iz, setIz] = useState<CalismaSonucu | null>(null);
  const [degerler, setDegerler] = useState<Record<string, string>>({});
  const [sablonlar, setSablonlar] = useState<SablonBilgisi[]>([]);
  const [alanlar, setAlanlar] = useState<CalismaAlaniOzeti[]>([]);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [ornekPersonel, setOrnekPersonel] = useState<string | null>(null);
  const [silOnay, setSilOnay] = useState(false);

  const yukle = useCallback(async (sec?: number) => {
    const k = await window.api["otomasyon:kurallar"](firmaId);
    setKurallar(k);
    return sec != null ? k.find((x) => x.id === sec) : undefined;
  }, [firmaId]);

  const ac = useCallback((k: OtomasyonKurali | null) => {
    const akis = k?.akis ?? bosAkis();
    setSeciliKural(k?.id ?? "yeni");
    setAd(k?.ad ?? "Yeni kural");
    setAktif(k?.aktif ?? false);
    setGenel(k ? k.firmaId == null : false);
    setNodes(akis.nodes.map((n) => ({ id: n.id, type: n.data.tur, position: n.position ?? { x: 0, y: 0 }, data: n.data })));
    setEdges(akis.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })));
    setSeciliId(null); setIz(null); setDegerler({}); setKirli(false);
    setTimeout(() => void fitView({ padding: 0.15, maxZoom: 1, duration: 200 }), 60);
  }, [setNodes, setEdges, fitView]);

  useEffect(() => {
    void (async () => {
      try {
        const [k, s, p, al] = await Promise.all([
          window.api["otomasyon:kurallar"](firmaId), window.api["sablon:liste"](firmaId),
          window.api["kayit:liste"]("personel", { firma_id: firmaId }, ["soyad", "ad"]),
          window.api["alan:liste"]().catch(() => [] as CalismaAlaniOzeti[]),
        ]);
        setKurallar(k); setSablonlar(s.filter((x) => x.aktif)); setPersoneller(p); setAlanlar(al);
        ac(k[0] ?? null);
      } catch (e) { toast.error(hataMesaji(e)); }
    })();
  }, [firmaId, ac]);

  const akis = useMemo<Akis>(() => ({
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })),
  }), [nodes, edges]);
  const tetik = nodes.find((n) => n.data.tur === "tetik")?.data.tetik;
  const degiskenler = tetik ? TETIKLER[tetik].degiskenler : [];
  const sorunlar = useMemo(() => akisDenetle(akis), [akis]);
  const secili = nodes.find((n) => n.id === seciliId);

  const degisti = () => { setIz(null); setKirli(true); };
  const veriGuncelle = (id: string, f: (d: DugumVerisi) => DugumVerisi) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: f(n.data) } : n)));
    degisti();
  };

  const kaydet = async (kopya = false) => {
    try {
      const id = await window.api["otomasyon:kuralKaydet"]({
        id: kopya || seciliKural === "yeni" ? undefined : seciliKural ?? undefined,
        firmaId: genel ? null : firmaId, ad: kopya ? `${ad} (kopya)` : ad, aktif: kopya ? false : aktif, akis,
      });
      const k = await yukle(id);
      if (k) ac(k);
      toast.success(kopya ? "Kopya pasif olarak kaydedildi" : aktif ? "Kural kaydedildi ve aktif" : "Kural kaydedildi (pasif)");
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const sil = async () => {
    if (typeof seciliKural !== "number") { ac(kurallar[0] ?? null); return; }
    try {
      await window.api["otomasyon:kuralSil"](seciliKural);
      const k = await window.api["otomasyon:kurallar"](firmaId);
      setKurallar(k); ac(k[0] ?? null);
      toast.success("Kural silindi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const ornekleriEkle = async () => {
    try {
      let son = 0;
      for (const o of ORNEKLER) son = await window.api["otomasyon:kuralKaydet"]({ firmaId, ad: o.ad, aktif: false, akis: o.akis });
      const k = await yukle(son);
      ac(k ?? null);
      toast.success("3 örnek kural pasif olarak eklendi; inceleyip aktifleştirin");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const baglan = useCallback((c: Connection) => {
    setEdges((es) => addEdge({ ...c, id: `e${yeniId()}` }, es.filter((e) => !(e.source === c.source && e.sourceHandle === c.sourceHandle && e.target === c.target))));
    setIz(null); setKirli(true);
  }, [setEdges]);

  const birak = (e: DragEvent) => {
    e.preventDefault();
    if (saltOkunur) return;
    const tur = e.dataTransfer.getData("application/otomasyon") as DugumVerisi["tur"];
    if (!tur) return;
    const data: DugumVerisi = tur === "tetik" ? { tur, tetik: "cikis" }
      : tur === "kosul" ? { tur, kosul: { degisken: degiskenler[0]?.ad ?? "", op: "=", deger: "" } }
      : { tur, eylem: { tur: "gorev", metin: "" } };
    const id = yeniId();
    setNodes((ns) => [...ns, { id, type: tur, position: screenToFlowPosition({ x: e.clientX, y: e.clientY }), data }]);
    setSeciliId(id); degisti();
  };

  const simuleEt = () => {
    const d = Object.fromEntries(degiskenler.map((v) => [v.ad, degerler[v.ad] ?? v.ornek]));
    setIz(akisCalistir(akis, d));
  };
  const gercekDoldur = async (personelId: number | null) => {
    if (!tetik) return;
    try {
      const d = await window.api["otomasyon:ornekDegerler"](firmaId, tetik, personelId);
      if (!Object.keys(d).length) { toast.info("Bu olay için kayıt bulunamadı"); return; }
      setDegerler(d); setIz(null);
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  // Koşul düğümü alan etiketini tetikleyiciye göre gösterebilsin.
  const gorunenNodes = useMemo(() => nodes.map((n) => ({
    ...n,
    data: n.data.tur !== "tetik" ? { ...n.data, kokTetik: tetik } : n.data,
    className: iz && !iz.dugumler.includes(n.id) ? "opacity-35" : "",
  })), [nodes, iz, tetik]);
  const gorunenEdges = useMemo(() => edges.map((e) => {
    const renk = e.sourceHandle === "evet" ? "#10b981" : e.sourceHandle === "hayir" ? "#f43f5e" : "#94a3b8";
    const gecti = iz?.kenarlar.includes(e.id);
    return {
      ...e, animated: !!gecti,
      style: { stroke: renk, strokeWidth: gecti ? 3 : 1.5, opacity: iz && !gecti ? 0.3 : 1 },
      markerEnd: { type: MarkerType.ArrowClosed, color: renk },
      label: e.sourceHandle === "evet" ? "evet" : e.sourceHandle === "hayir" ? "hayır" : undefined,
      labelStyle: { fontSize: 10, fill: renk },
    };
  }), [edges, iz]);

  const palet = (tur: DugumVerisi["tur"], etiket: string, ikon: ReactNode, renk: string) => (
    <div
      draggable={!saltOkunur}
      onDragStart={(e) => { e.dataTransfer.setData("application/otomasyon", tur); e.dataTransfer.effectAllowed = "move"; }}
      className={cn("flex items-center gap-2 rounded-md border-2 bg-card px-2 py-1.5 text-xs font-medium", renk, saltOkunur ? "opacity-50" : "cursor-grab active:cursor-grabbing")}
    >{ikon} {etiket}</div>
  );

  const kuralSecenekleri = [
    ...kurallar.map((k) => ({ deger: String(k.id), etiket: `${k.aktif ? "● " : "○ "}${k.ad}${k.firmaId == null ? " (tüm firmalar)" : ""}` })),
    ...(seciliKural === "yeni" ? [{ deger: "yeni", etiket: "○ (kaydedilmemiş yeni kural)" }] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Secim deger={seciliKural == null ? null : String(seciliKural)} yerTutucu="Kural yok"
          degisti={(v) => { const k = kurallar.find((x) => String(x.id) === v); if (k) ac(k); }} secenekler={kuralSecenekleri} className="w-80" />
        {!saltOkunur && (
          <>
            <Button size="sm" variant="outline" onClick={() => ac(null)}><Plus /> Yeni</Button>
            <Button size="sm" variant="outline" disabled={seciliKural == null} onClick={() => void kaydet(true)}><Copy /> Kopyala</Button>
            <Button size="sm" variant="outline" disabled={seciliKural == null} onClick={() => setSilOnay(true)}><Trash2 /> Sil</Button>
            {kurallar.length === 0 && <Button size="sm" variant="outline" onClick={() => void ornekleriEkle()}><Sparkles /> Örnek kuralları ekle</Button>}
          </>
        )}
        {kirli && <span className="text-xs text-amber-600">Kaydedilmemiş değişiklik var</span>}
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <aside className="flex w-44 shrink-0 flex-col gap-2 overflow-y-auto">
          <Label className="text-xs">Kural adı</Label>
          <Input value={ad} onChange={(e) => { setAd(e.target.value); setKirli(true); }} className="h-8" disabled={saltOkunur} />
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={aktif} disabled={saltOkunur} onCheckedChange={(v) => { setAktif(v === true); setKirli(true); }} /> Aktif</label>
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={genel} disabled={saltOkunur} onCheckedChange={(v) => { setGenel(v === true); setKirli(true); }} /> Tüm firmalarda</label>
          {!saltOkunur && (
            <Button size="sm" onClick={() => void kaydet()} disabled={aktif && sorunlar.length > 0} title={aktif && sorunlar.length ? "Aktif kural sorunlu kaydedilemez" : undefined}>
              <Save /> Kaydet
            </Button>
          )}
          <div className="mt-2 text-xs font-semibold text-muted-foreground">Ekle (sürükle)</div>
          {palet("kosul", "Koşul", <GitBranch className="size-3.5 text-sky-500" />, "border-sky-500/60")}
          {palet("eylem", "Eylem", <CircleDot className="size-3.5 text-emerald-600" />, "border-emerald-600/60")}
          {!tetik && palet("tetik", "Tetikleyici", <Zap className="size-3.5 text-violet-500" />, "border-violet-500/60")}
          <p className="text-[10px] text-muted-foreground">Kutuları uçlarından bağlayın. Seçili kutu/bağlantı Delete ile silinir.</p>
          {sorunlar.length > 0 && (
            <div className="space-y-1 rounded-md bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-400">
              {sorunlar.map((s) => <div key={s} className="flex gap-1"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{s}</div>)}
            </div>
          )}
        </aside>

        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={birak}>
          <ReactFlow
            nodes={gorunenNodes}
            edges={gorunenEdges}
            nodeTypes={TURLER}
            onNodesChange={(c) => {
              onNodesChange(c);
              if (c.getByType("remove").length || c.getByType("add").length || c.getByType("position").some((x) => !x.dragging)) degisti();
            }}
            onEdgesChange={(c) => { onEdgesChange(c); if (c.getByType("remove").length) degisti(); }}
            onConnect={baglan}
            isValidConnection={(c) => c.source !== c.target && nodes.find((n) => n.id === c.target)?.data.tur !== "tetik"}
            onNodeClick={(_, n) => setSeciliId(n.id)}
            onPaneClick={() => setSeciliId(null)}
            nodesDraggable={!saltOkunur}
            nodesConnectable={!saltOkunur}
            elementsSelectable={!saltOkunur}
            deleteKeyCode={saltOkunur ? null : ["Delete"]}
            proOptions={{ hideAttribution: true }}
            fitView
            fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          >
            <Background gap={20} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable />
          </ReactFlow>
        </div>

        <aside className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto">
          <div className="rounded-lg border p-3">
            <div className="mb-2 text-xs font-semibold">Seçili kutu</div>
            {!secili ? <p className="text-xs text-muted-foreground">Düzenlemek için bir kutuya tıklayın.</p> : (
              <KutuAyari dugum={secili} tetik={tetik} sablonlar={sablonlar} alanlar={alanlar} saltOkunur={saltOkunur}
                guncelle={(f) => veriGuncelle(secili.id, f)} />
            )}
          </div>

          <div className="rounded-lg border p-3">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              Simülasyon
              <Button size="sm" onClick={simuleEt} disabled={!tetik}><Play /> Simüle et</Button>
            </div>
            {tetik && TETIKLER[tetik].kisi && (
              <div className="mb-2 flex gap-1">
                <Secim deger={ornekPersonel} yerTutucu="Gerçek personelden doldur" className="flex-1"
                  degisti={(v) => { setOrnekPersonel(v); if (v) void gercekDoldur(Number(v)); }}
                  secenekler={personeller.map((p) => ({ deger: String(p.id), etiket: `${p.ad} ${p.soyad}${p.isten_cikis ? " (çıkış)" : ""}` }))} />
              </div>
            )}
            {tetik && !TETIKLER[tetik].kisi && (
              <Button size="sm" variant="outline" className="mb-2 w-full" onClick={() => void gercekDoldur(null)}>Son kilitli aydan doldur</Button>
            )}
            <div className="space-y-1.5">
              {degiskenler.map((v) => (
                <div key={v.ad} className="flex items-center gap-2">
                  <Label className="w-28 shrink-0 text-[11px]" title={`{${v.ad}}`}>{v.etiket}</Label>
                  <Input value={degerler[v.ad] ?? v.ornek} onChange={(e) => { setDegerler((d) => ({ ...d, [v.ad]: e.target.value })); setIz(null); }} className="h-7 text-xs" />
                </div>
              ))}
            </div>
            {iz && (
              <div className="mt-3 space-y-1 rounded-md bg-muted/50 p-2 text-[11px]">
                {iz.gunluk.map((g, i) => <div key={i} className={cn(g.startsWith("●") && "font-medium text-emerald-700 dark:text-emerald-400")}>{g}</div>)}
                <div className="pt-1 text-muted-foreground">Simülasyon hiçbir şeyi uygulamaz. Aktif kural gerçek olayda bu önerileri "Öneriler" sekmesine yazar.</div>
              </div>
            )}
          </div>
        </aside>
      </div>
      <Onay acik={silOnay} kapat={() => setSilOnay(false)} baslik="Kural silinsin mi?"
        aciklama={`"${ad}" silinecek. Daha önce ürettiği öneriler kalır.`} onayla={sil} />
    </div>
  );
}

/** Seçili kutunun ayar paneli. */
function KutuAyari({ dugum: n, tetik, sablonlar, alanlar, saltOkunur, guncelle }: {
  dugum: KNode; tetik: TetikKodu | undefined; sablonlar: SablonBilgisi[]; alanlar: CalismaAlaniOzeti[]; saltOkunur: boolean; guncelle: (f: (d: DugumVerisi) => DugumVerisi) => void;
}) {
  const degiskenler = tetik ? TETIKLER[tetik].degiskenler : [];
  if (n.data.tur === "tetik") {
    return (
      <div className="space-y-2 text-xs">
        <Label className="text-xs">Olay</Label>
        <Secim deger={n.data.tetik ?? null} devreDisi={saltOkunur} degisti={(v) => v && guncelle((d) => ({ ...d, tetik: v as TetikKodu }))}
          secenekler={TETIK_KODLARI.map((k) => ({ deger: k, etiket: TETIKLER[k].ad }))} />
        {n.data.tetik && <p className="text-[11px] text-muted-foreground">{TETIKLER[n.data.tetik].aciklama}</p>}
      </div>
    );
  }
  if (n.data.tur === "kosul") {
    const k = n.data.kosul ?? { degisken: "", op: "=" as Operator, deger: "" };
    const set = (p: Partial<typeof k>) => guncelle((d) => ({ ...d, kosul: { ...k, ...p } }));
    return (
      <div className="space-y-2 text-xs">
        <Label className="text-xs">Alan</Label>
        <Secim deger={k.degisken || null} devreDisi={saltOkunur} degisti={(v) => v && set({ degisken: v })} yerTutucu="Önce tetikleyici seçin"
          secenekler={degiskenler.map((d) => ({ deger: d.ad, etiket: d.etiket }))} />
        <div className="flex gap-2">
          <Secim deger={k.op} devreDisi={saltOkunur} degisti={(v) => v && set({ op: v as Operator })} secenekler={[...OPERATORLER]} className="w-24" />
          {k.op !== "boş" && k.op !== "dolu" && <Input value={k.deger} disabled={saltOkunur} onChange={(e) => set({ deger: e.target.value })} className="h-8" placeholder="Değer" />}
        </div>
      </div>
    );
  }
  const e: EylemAyari = n.data.eylem ?? { tur: "gorev", metin: "" };
  const set = (p: Partial<EylemAyari>) => guncelle((d) => ({ ...d, eylem: { ...e, ...p } }));
  const sayilar = degiskenler.filter((d) => d.tip === "sayi");
  const metinEtiketi = e.tur === "eposta" ? "Konu" : e.tur === "finans" ? "Ödeme başlığı" : e.tur === "belge" ? "Not (isteğe bağlı)" : "Metin";
  return (
    <div className="space-y-2 text-xs">
      <Label className="text-xs">Eylem</Label>
      <Secim deger={e.tur} devreDisi={saltOkunur} degisti={(v) => v && set({ tur: v as EylemKodu })}
        secenekler={EYLEM_KODLARI.map((k) => ({ deger: k, etiket: EYLEMLER[k].ad }))} />
      <p className="text-[11px] text-muted-foreground">{EYLEMLER[e.tur].aciklama}</p>
      {e.tur === "belge" && (
        <>
          <Label className="text-xs">Word şablonu</Label>
          <Secim deger={e.sablonId ? String(e.sablonId) : null} devreDisi={saltOkunur} yerTutucu={sablonlar.length ? "Şablon seçin" : "Belgeler ekranında şablon yok"}
            degisti={(v) => { const s = sablonlar.find((x) => String(x.id) === v); if (s) set({ sablonId: s.id, sablonAdi: s.ad }); }}
            secenekler={sablonlar.map((s) => ({ deger: String(s.id), etiket: s.ad }))} />
        </>
      )}
      {e.tur === "gorev" && (
        <>
          <Label className="text-xs">Görevin yazılacağı çalışma alanı</Label>
          <Secim deger={e.alanId ? String(e.alanId) : ""} devreDisi={saltOkunur} bos="Onaylayanın kişisel alanı"
            degisti={(v) => set({ alanId: v ? Number(v) : null })}
            secenekler={alanlar.filter((a) => a.tur === "KISISEL" || a.uye).map((a) => ({ deger: String(a.id), etiket: a.ad }))} />
        </>
      )}
      {e.tur === "finans" && (
        <>
          <Label className="text-xs">Tutar alanı</Label>
          <Secim deger={e.tutarDegiskeni ?? null} devreDisi={saltOkunur} degisti={(v) => v && set({ tutarDegiskeni: v })} yerTutucu="Sayı alanı seçin"
            secenekler={sayilar.map((d) => ({ deger: d.ad, etiket: d.etiket }))} />
        </>
      )}
      <Label className="text-xs">{metinEtiketi}</Label>
      <Input value={e.metin} disabled={saltOkunur} onChange={(x) => set({ metin: x.target.value })} className="h-8" />
      {(e.tur === "eposta" || e.tur === "gorev" || e.tur === "finans") && (
        <>
          <Label className="text-xs">{e.tur === "eposta" ? "E-posta metni" : "Açıklama"}</Label>
          <Textarea value={e.aciklama ?? ""} disabled={saltOkunur} onChange={(x) => set({ aciklama: x.target.value })} rows={3} className="text-xs" />
        </>
      )}
      {(e.tur === "gorev" || e.tur === "finans") && (
        <div className="flex items-center gap-2">
          <Label className="text-xs">Vade: olaydan</Label>
          <Input type="number" min={0} value={e.gun ?? 0} disabled={saltOkunur} onChange={(x) => set({ gun: Math.max(0, Number(x.target.value) || 0) })} className="h-8 w-20" />
          <span>gün sonra</span>
        </div>
      )}
      {degiskenler.length > 0 && !saltOkunur && (
        <div>
          <div className="mb-1 text-[10px] text-muted-foreground">Metne alan ekle (tıklayın):</div>
          <div className="flex flex-wrap gap-1">
            {degiskenler.map((d) => (
              <button key={d.ad} type="button" onClick={() => set({ metin: `${e.metin}{${d.ad}}` })}
                className="rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] hover:bg-accent" title={`{${d.ad}}`}>{d.etiket}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Öneriler ----------
const DURUM_RENGI: Record<OtomasyonOnerisi["durum"], string> = {
  "BEKLİYOR": "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "YAPILACAK": "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  "UYGULANDI": "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  "REDDEDİLDİ": "bg-muted text-muted-foreground",
  "HATA": "bg-rose-500/15 text-rose-700 dark:text-rose-400",
};
const tarihGoster = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");

function Oneriler({ firmaId, saltOkunur, sayiDegisti }: { firmaId: number; saltOkunur: boolean; sayiDegisti: () => void }) {
  const { personelAc } = useCalisma();
  const [liste, setListe] = useState<OtomasyonOnerisi[]>([]);
  const [tumu, setTumu] = useState(false);
  const [calisan, setCalisan] = useState<number | null>(null);
  const yukle = useCallback(async () => {
    try { setListe(await window.api["otomasyon:oneriler"](firmaId, !tumu)); } catch (e) { toast.error(hataMesaji(e)); }
  }, [firmaId, tumu]);
  useEffect(() => void yukle(), [yukle]);

  const karar = async (o: OtomasyonOnerisi, k: OneriKarari) => {
    setCalisan(o.id);
    try {
      const y = await window.api["otomasyon:karar"](o.id, k);
      if (y.durum === "HATA") toast.error(`Uygulanamadı: ${y.sonuc ?? ""}`);
      else if (k === "onayla") toast.success(`Uygulandı${y.sonuc ? `: ${y.sonuc}` : ""}`);
      if (y.baglanti) window.open(y.baglanti, "_self");
      await yukle(); sayiDegisti();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setCalisan(null); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-2"><Checkbox checked={tumu} onCheckedChange={(v) => setTumu(v === true)} /> Sonuçlananları da göster</label>
        <span className="text-muted-foreground">Onaylayınca: görev çalışma alanı panosuna, ödeme Finans planına, belge özlük dosyasına yazılır; e-posta taslağı açılır (gönderme sizde). Kendi yetkinizle yapılır.</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
        {liste.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {tumu ? "Henüz öneri yok." : "Karar bekleyen öneri yok."} Aktif kurallar işe giriş, çıkış, izin, icra ve ay kilidinde öneri üretir.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted/80 text-left backdrop-blur">
              <tr>
                {["Durum", "Olay", "Personel", "Öneri", "Vade", "Kural", "Sonuç", ""].map((b) => <th key={b} className="px-2 py-1.5 font-medium">{b}</th>)}
              </tr>
            </thead>
            <tbody>
              {liste.map((o) => (
                <tr key={o.id} className="border-t align-top">
                  <td className="px-2 py-1.5"><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", DURUM_RENGI[o.durum])}>{o.durum}</span></td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{TETIKLER[o.tetik]?.ad ?? o.tetik}<div className="text-muted-foreground">{tarihGoster(o.olayTarihi)}</div></td>
                  <td className="px-2 py-1.5">
                    {o.personelId ? <button type="button" className="text-left hover:underline" onClick={() => personelAc(o.personelId)}>{o.personelAdi}</button> : <span className="text-muted-foreground">Firma</span>}
                  </td>
                  <td className="px-2 py-1.5"><div className="font-medium">{EYLEMLER[o.eylem.tur]?.ad}</div><div className="text-muted-foreground">{eylemOzeti(o.eylem, o.degerler)}</div></td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{tarihGoster(o.vade)}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{o.kuralAdi}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{o.sonuc}{o.kararVeren && <div>{o.kararVeren} · {tarihGoster(o.kararZamani)}</div>}</td>
                  <td className="px-2 py-1.5">
                    {!saltOkunur && (
                      <div className="flex justify-end gap-1">
                        {o.durum === "BEKLİYOR" && <>
                          <Button size="sm" disabled={calisan === o.id} onClick={() => void karar(o, "onayla")}><Check /> Onayla</Button>
                          <Button size="sm" variant="outline" disabled={calisan === o.id} onClick={() => void karar(o, "reddet")}><X /> Reddet</Button>
                        </>}
                        {(o.durum === "REDDEDİLDİ" || o.durum === "HATA") && <Button size="sm" variant="ghost" disabled={calisan === o.id} onClick={() => void karar(o, "geriAl")}><RotateCcw /> Geri al</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------- Sayfa ----------
export default function Otomasyon() {
  const { firma } = useCalisma();
  const goruntu = useSaltOkunur();
  const kuralYazar = islemIzni("otomasyon.yaz");
  const onaylar = islemIzni("otomasyon.onayla");
  const [sekme, setSekme] = useState<"kurallar" | "oneriler">("kurallar");
  const [acik, setAcik] = useState({ bekliyor: 0, yapilacak: 0 });
  const sayiYenile = useCallback(() => {
    if (firma) void window.api["otomasyon:acikSayisi"](firma.id).then(setAcik, () => undefined);
  }, [firma]);
  useEffect(sayiYenile, [sayiYenile, sekme]);

  if (!firma) return <FirmaBolumleri Sayfa={Otomasyon} />;
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Otomasyon Kuralları</h1>
          <p className="text-xs text-muted-foreground">Kurallar olaylarda öneri üretir; hiçbir şey onayınız olmadan uygulanmaz.</p>
        </div>
        <div className="flex rounded-lg border p-0.5">
          <Button size="sm" variant={sekme === "kurallar" ? "secondary" : "ghost"} onClick={() => setSekme("kurallar")}><ListChecks /> Kurallar</Button>
          <Button size="sm" variant={sekme === "oneriler" ? "secondary" : "ghost"} onClick={() => setSekme("oneriler")}>
            <Inbox /> Öneriler
            {acik.bekliyor > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white">{acik.bekliyor}</span>}
            {acik.yapilacak > 0 && <span className="rounded-full bg-sky-500 px-1.5 text-[10px] font-semibold text-white" title="Yapılacak görev">{acik.yapilacak}</span>}
          </Button>
        </div>
      </div>
      {sekme === "kurallar"
        ? <ReactFlowProvider><Editor key={firma.id} firmaId={firma.id} saltOkunur={goruntu || !kuralYazar} /></ReactFlowProvider>
        : <Oneriler key={firma.id} firmaId={firma.id} saltOkunur={goruntu || !onaylar} sayiDegisti={sayiYenile} />}
    </div>
  );
}
