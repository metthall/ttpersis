/** Bir akışın düzenleyicisi: adım listesi, tuval, ayar paneli, deneme, sürümler. Taslak çalışan sürümü değiştirmez. */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { addEdge, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Connection, type Edge } from "@xyflow/react";
import { AlertTriangle, ArrowLeft, Copy, FlaskConical, History, LayoutGrid, Loader2, Play, Redo2, Save, Search, Trash2, Undo2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  akisiDenetle, dugumAdi, dugumCikislari, DUGUMLER, dugumTanimi, gelenAlanlar, GRUPLAR, MODULLER, siralama, tetikDugumu, varsayilanAyar,
  type AkisCizimi, type AkisDetayi, type AkisDugumVerisi, type AkisSecenekleri, type DenemeSonucu, type Deger, type Girdi, type GrupKodu,
} from "@bordro/db/akis";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { AdimSonucu, izCikar } from "./Adimlar";
import { AyarPaneli } from "./AyarPaneli";
import { butunAlanlar, Calismalar } from "./Calismalar";
import { GirdiPenceresi } from "./GirdiPenceresi";
import { SimgeKutusu, yeniId, zamanYaz } from "./ortak";
import { bagaCevir, cizimeCevir, kutuyaCevir, Tuval, type Kutu } from "./Tuval";

/** Kaydedilmemiş yeni akış (boş, şablondan ya da kopya) */
export interface YeniAkis { ad: string; aciklama: string | null; firmaId: number | null; cizim: AkisCizimi }
type Sekme = "akis" | "calismalar" | "ayarlar";
interface Props { baslangic: AkisDetayi | YeniAkis; yazar: boolean; geri: () => void; onayaGit: () => void }

export function Duzenleyici(p: Props) { return <ReactFlowProvider><Icerik {...p} /></ReactFlowProvider>; }

function Icerik({ baslangic, yazar, geri, onayaGit }: Props) {
  const { firmalar } = useCalisma(), { screenToFlowPosition, fitView, setCenter } = useReactFlow();
  const ilk = "taslak" in baslangic ? baslangic.taslak : baslangic.cizim;
  const [akis, setAkis] = useState<AkisDetayi | null>("taslak" in baslangic ? baslangic : null), [ad, setAd] = useState(baslangic.ad), [aciklama, setAciklama] = useState(baslangic.aciklama ?? ""), [firmaId, setFirmaId] = useState(baslangic.firmaId);
  const [nodes, setNodes, dugumDegisti] = useNodesState<Kutu>(kutuyaCevir(ilk)), [edges, setEdges, bagDegisti] = useEdgesState<Edge>(bagaCevir(ilk));
  const [sekme, setSekme] = useState<Sekme>("akis"), [kirli, setKirli] = useState(!akis && ilk.nodes.length > 0), [seciliId, setSeciliId] = useState<string | null>(null), [panel, setPanel] = useState<"ayar" | "veri">("ayar"), [arama, setArama] = useState("");
  const [secenekler, setSecenekler] = useState<AkisSecenekleri | null>(null), [deneme, setDeneme] = useState<{ sonuc: DenemeSonucu; cizim: AkisCizimi; eski: boolean } | null>(null), [is, setIs] = useState<"" | "kaydet" | "yayimla" | "dene" | "calistir">("");
  const [girdiSor, setGirdiSor] = useState<"dene" | "calistir" | null>(null), [sorunlarAcik, setSorunlarAcik] = useState(false), [geriDonulen, setGeriDonulen] = useState<number | null>(null), [silme, setSilme] = useState(false), [acilacak, setAcilacak] = useState<number | null>(null);
  const gecmis = useRef<{ eski: AkisCizimi[]; yeni: AkisCizimi[] }>({ eski: [], yeni: [] }), sonGirdi = useRef<Record<string, Deger>>({}), sonAyar = useRef(0);

  useEffect(() => { void window.api["otomasyon:secenekler"]().then(setSecenekler, (e) => toast.error(hataMesaji(e))); }, []);
  const cizim = useMemo(() => cizimeCevir(nodes, edges), [nodes, edges]), sorunlar = useMemo(() => akisiDenetle(cizim), [cizim]), alanlar = useMemo(() => butunAlanlar(cizim), [cizim]);
  const sorunSayisi = useMemo(() => { const m = new Map<string, number>(); for (const s of sorunlar) if (s.dugum) m.set(s.dugum, (m.get(s.dugum) ?? 0) + 1); return m; }, [sorunlar]);
  const secili = nodes.find((n) => n.id === seciliId) ?? null, tetik = tetikDugumu(cizim), izler = useMemo(() => (deneme ? izCikar(deneme.sonuc.adimlar) : null), [deneme]);

  // Geri al / yinele: her yapısal değişiklikten önceki çizim saklanır; art arda yazılan ayarlar tek adım sayılır.
  const sakla = useCallback(() => { const g = gecmis.current; g.eski = [...g.eski.slice(-49), cizim]; g.yeni = []; setKirli(true); setDeneme((d) => (d && !d.eski ? { ...d, eski: true } : d)); }, [cizim]);
  const yukle = useCallback((c: AkisCizimi) => { setNodes(kutuyaCevir(c)); setEdges(bagaCevir(c)); setKirli(true); }, [setNodes, setEdges]);
  const geriAl = () => { const g = gecmis.current, o = g.eski.pop(); if (o) { g.yeni.push(cizim); yukle(o); } }, yinele = () => { const g = gecmis.current, o = g.yeni.pop(); if (o) { g.eski.push(cizim); yukle(o); } };
  const guncelle = (f: (d: AkisDugumVerisi) => AkisDugumVerisi) => {
    if (!seciliId) return;
    if (Date.now() - sonAyar.current > 1500) sakla(); else { setKirli(true); setDeneme((d) => (d && !d.eski ? { ...d, eski: true } : d)); }
    sonAyar.current = Date.now();
    const yeni = nodes.map((n) => (n.id === seciliId ? { ...n, data: f(n.data) } : n)), k = yeni.find((n) => n.id === seciliId)!, cikis = new Set(dugumCikislari({ id: k.id, data: k.data }).map((c) => c.kod));
    setNodes(yeni);
    // Kalkan çıkışın (silinen dal, kapanan onay) bağlantısı da kalkar
    setEdges((es) => es.filter((e) => e.source !== seciliId || cikis.has(e.sourceHandle || "cikis")));
  };
  const ekle = (tur: string, yer?: { x: number; y: number }) => {
    const t = dugumTanimi(tur)!; sakla();
    const eskiTetik = t.grup === "tetik" ? tetik : undefined, id = yeniId(), data: AkisDugumVerisi = { tur, ayar: varsayilanAyar(tur) };
    // Akışta tek tetikleyici olur: yenisi eskisinin yerine geçer, bağlantıları kalır
    if (eskiTetik) { setNodes((l) => l.map((n) => (n.id === eskiTetik.id ? { ...n, data } : n))); setEdges((l) => l.map((e) => (e.source === eskiTetik.id ? { ...e, sourceHandle: "cikis" } : e))); setSeciliId(eskiTetik.id); setPanel("ayar"); return; }
    const kaynak = yer || t.grup === "tetik" ? null : secili ?? nodes.at(-1) ?? null, bosCikis = kaynak && dugumCikislari({ id: kaynak.id, data: kaynak.data }).find((c) => !edges.some((e) => e.source === kaynak.id && (e.sourceHandle || "cikis") === c.kod));
    let position = yer ?? (kaynak ? { x: kaynak.position.x + 320, y: kaynak.position.y } : { x: 0, y: 0 });
    while (!yer && nodes.some((n) => Math.abs(n.position.x - position.x) < 250 && Math.abs(n.position.y - position.y) < 110)) position = { ...position, y: position.y + 140 };
    setNodes((l) => [...l.map((n) => (n.selected ? { ...n, selected: false } : n)), { id, type: "adim", position, data, selected: true }]);
    if (kaynak && bosCikis) setEdges((l) => [...l, { id: `e${yeniId()}`, source: kaynak.id, target: id, sourceHandle: bosCikis.kod }]);
    setSeciliId(id); setPanel("ayar");
    if (!yer) setTimeout(() => void setCenter(position.x + 60, position.y + 60, { zoom: 0.9, duration: 250 }), 50);
  };
  const baglan = useCallback((c: Connection) => { if (c.source === c.target) return; sakla(); setEdges((l) => addEdge({ ...c, id: `e${yeniId()}` }, l)); }, [sakla, setEdges]);
  const sil = (id: string) => { sakla(); setNodes((l) => l.filter((n) => n.id !== id)); setEdges((l) => l.filter((e) => e.source !== id && e.target !== id)); setSeciliId(null); };
  const kopyala = (n: Kutu) => { sakla(); const id = yeniId(); setNodes((l) => [...l.map((x) => ({ ...x, selected: false })), { id, type: "adim", position: { x: n.position.x + 40, y: n.position.y + 130 }, data: structuredClone(n.data), selected: true }]); setSeciliId(id); };
  /** Soldan sağa sıraya dizer. */
  const diz = () => {
    const sira = siralama(cizim); if (!sira) { toast.error("Akış kendine dönüyor; dizilemedi"); return; }
    sakla();
    const kat = new Map<string, number>(), satir = new Map<number, number>();
    for (const n of [...nodes].sort((a, b) => (sira.get(a.id) ?? 0) - (sira.get(b.id) ?? 0))) kat.set(n.id, Math.max(0, ...edges.filter((e) => e.target === n.id).map((e) => (kat.get(e.source) ?? 0) + 1)));
    const yeni = new Map([...nodes].sort((a, b) => a.position.y - b.position.y).map((n) => { const k = kat.get(n.id)!, y = satir.get(k) ?? 0; satir.set(k, y + (dugumCikislari({ id: n.id, data: n.data }).length > 1 ? 170 : 130)); return [n.id, { x: k * 320, y }] as const; }));
    setNodes((l) => l.map((n) => ({ ...n, position: yeni.get(n.id)! })));
    setTimeout(() => void fitView({ padding: 0.2, maxZoom: 1, duration: 250 }), 60);
  };
  const birak = (e: DragEvent) => { const tur = e.dataTransfer.getData("application/otomasyon"); if (!tur) return; e.preventDefault(); ekle(tur, screenToFlowPosition({ x: e.clientX - 40, y: e.clientY - 20 })); };

  const kaydet = async (sessiz = false): Promise<number | null> => {
    if (!ad.trim()) { toast.error("Akışa bir ad verin"); setSekme("ayarlar"); return null; }
    try {
      const id = await window.api["otomasyon:akisKaydet"]({ ...(akis ? { id: akis.id } : {}), ad: ad.trim(), aciklama: aciklama.trim() || null, firmaId, taslak: cizim });
      setKirli(false); setAkis(await window.api["otomasyon:akis"](id));
      if (!sessiz) toast.success("Taslak kaydedildi");
      return id;
    } catch (e) { toast.error(hataMesaji(e)); return null; }
  };
  const islem = async (ne: typeof is, f: () => Promise<unknown>) => { setIs(ne); try { await f(); } catch (e) { toast.error(hataMesaji(e)); } finally { setIs(""); } };
  const yayimla = () => islem("yayimla", async () => {
    if (sorunlar.length) { setSorunlarAcik(true); toast.error("Önce eksikleri tamamlayın"); return; }
    const id = await kaydet(true); if (id === null) return;
    const y = await window.api["otomasyon:akisYayimla"](id); setAkis(await window.api["otomasyon:akis"](id));
    toast.success(`${y.surum}. sürüm yayında, akış açık`);
  });
  const girdiler = (tetik?.data.tur === "elle" ? tetik.data.ayar.girdiler ?? [] : []) as Girdi[];
  const dene = (g?: Record<string, Deger>) => islem("dene", async () => {
    if (g) sonGirdi.current = g; else if (girdiler.length) { setGirdiSor("dene"); return; }
    setGirdiSor(null);
    const s = await window.api["otomasyon:dene"]({ cizim, firmaId, girdiler: sonGirdi.current });
    if (!s.adimlar.length) { setSorunlarAcik(true); toast.error(s.sorunlar[0]?.mesaj ?? "Denenemedi"); return; }
    setDeneme({ sonuc: s, cizim, eski: false }); setPanel("veri");
    setSeciliId(s.adimlar.find((x) => x.durum === "HATA")?.dugum ?? seciliId ?? s.adimlar.at(-1)!.dugum);
  });
  const calistir = (g?: Record<string, Deger>) => islem("calistir", async () => {
    if (!g && girdiler.length) { setGirdiSor("calistir"); return; }
    setGirdiSor(null);
    const id = await window.api["otomasyon:calistir"](akis!.id, g ?? {});
    if (id === null) toast.info("Şu an bu akışa uyan kayıt yok"); else { setAcilacak(id); setSekme("calismalar"); }
  });
  const surumeDon = async (no: number) => { try { const c = await window.api["otomasyon:akisSurum"](akis!.id, no); sakla(); yukle(c); setSekme("akis"); setSeciliId(null); setDeneme(null); toast.success(`${no}. sürüm taslağa alındı. Çalışması için yayımlayın.`); setTimeout(() => void fitView({ padding: 0.2, maxZoom: 1 }), 80); } catch (e) { toast.error(hataMesaji(e)); } };
  const cik = async () => { if (!yazar || !kirli) { geri(); return; } setIs("kaydet"); const id = await kaydet(true); setIs(""); if (id !== null) geri(); };
  const son = useRef({ kirli, kaydet, yazar, kapandi: false }); useEffect(() => { son.current = { ...son.current, kirli, kaydet, yazar }; });
  // Sol menüden başka ekrana geçilince de taslak kaybolmaz
  useEffect(() => () => { if (son.current.kirli && son.current.yazar) void son.current.kaydet(true); }, []);
  const gorSorun = (dugum: string | null) => { if (!dugum) return; const n = nodes.find((x) => x.id === dugum); setSekme("akis"); setSeciliId(dugum); setPanel("ayar"); if (n) void setCenter(n.position.x + 120, n.position.y + 60, { zoom: 1, duration: 250 }); };
  const elleOlur = Boolean(akis?.surum) && ["elle", "zaman", "yaklasan"].includes(akis?.tetik ?? "");
  const yayinda = akis?.surum ? (kirli || akis.taslakFarkli ? `${akis.surum}. sürüm yayında · taslakta değişiklik var` : `${akis.surum}. sürüm yayında`) : "Yalnız taslak";

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-4" onKeyDown={(e) => {
      if (!yazar || !(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest("input, textarea, [role=dialog]")) return;
      if (e.key === "z" && !e.shiftKey) { e.preventDefault(); geriAl(); } else if (e.key === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) { e.preventDefault(); yinele(); } else if (e.key === "s") { e.preventDefault(); void islem("kaydet", () => kaydet()); }
    }}>
      <header className="flex flex-wrap items-center gap-2">
        <Button size="icon" variant="ghost" aria-label="Akışlara dön" disabled={is !== ""} onClick={() => void cik()}><ArrowLeft /></Button>
        <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{ad || "Adsız akış"}</h1><p className="text-xs text-muted-foreground">{yayinda}{akis && akis.surum !== null && !akis.acik && " · kapalı"}</p></div>
        <nav className="ml-4 flex rounded-lg border p-0.5">{([["akis", "Akış"], ["calismalar", "Çalışmalar"], ["ayarlar", "Ayarlar"]] as const).map(([k, y]) => <Button key={k} size="sm" variant={sekme === k ? "secondary" : "ghost"} disabled={k === "calismalar" && !akis?.surum} onClick={() => { setSekme(k); setAcilacak(null); }}>{y}</Button>)}</nav>
        <span className="flex-1" />
        {sorunlar.length > 0 && <Button size="sm" variant="ghost" className="text-amber-700 dark:text-amber-400" onClick={() => setSorunlarAcik((x) => !x)}><AlertTriangle /> {sorunlar.length} eksik</Button>}
        {yazar && <>
          <Button size="sm" variant="outline" disabled={is !== "" || !nodes.length} onClick={() => void dene()}>{is === "dene" ? <Loader2 className="animate-spin" /> : <FlaskConical />} Dene</Button>
          {elleOlur && <Button size="sm" variant="outline" disabled={is !== ""} title="Yayındaki sürümü şimdi çalıştırır" onClick={() => void calistir()}>{is === "calistir" ? <Loader2 className="animate-spin" /> : <Play />} Şimdi çalıştır</Button>}
          <Button size="sm" variant="outline" disabled={is !== "" || !kirli} onClick={() => void islem("kaydet", () => kaydet())}><Save /> Kaydet</Button>
          <Button size="sm" disabled={is !== "" || !nodes.length || (akis?.surum != null && !kirli && !akis.taslakFarkli)} onClick={() => void yayimla()}>{is === "yayimla" ? <Loader2 className="animate-spin" /> : <Upload />} Yayına al</Button>
        </>}
      </header>
      {sorunlarAcik && sorunlar.length > 0 && <ul className="max-h-36 overflow-y-auto rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-xs">{sorunlar.map((s, i) => { const n = nodes.find((x) => x.id === s.dugum); return <li key={i}><button type="button" className="w-full rounded px-2 py-1 text-left hover:bg-amber-500/10" onClick={() => gorSorun(s.dugum)}>{n && <b>{dugumAdi(n)}: </b>}{s.mesaj}</button></li>; })}</ul>}

      {sekme === "calismalar" && akis ? <Calismalar key={acilacak ?? 0} akisId={akis.id} yazar={yazar} acilacak={acilacak} onayaGit={onayaGit} />
        : sekme === "ayarlar" ? (
          <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto lg:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1"><Label htmlFor="akis-ad">Akışın adı</Label><Input id="akis-ad" value={ad} maxLength={120} disabled={!yazar} onChange={(e) => { setAd(e.target.value); setKirli(true); }} /></div>
              <div className="space-y-1"><Label htmlFor="akis-ac">Açıklama</Label><Textarea id="akis-ac" rows={3} maxLength={500} value={aciklama} disabled={!yazar} onChange={(e) => { setAciklama(e.target.value); setKirli(true); }} /></div>
              <div className="space-y-1"><Label>Hangi firmada çalışsın</Label><Secim deger={firmaId === null ? null : String(firmaId)} bos="Erişebildiğim bütün firmalar" devreDisi={!yazar} degisti={(v) => { setFirmaId(v ? Number(v) : null); setKirli(true); }} secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: f.unvan }))} /></div>
              {akis && <p className="text-sm text-muted-foreground">Sahibi: {akis.sahip ?? "yok"}. Akış, sahibinin yetkisiyle okur; yayına alan kişi sahibi olur.</p>}
              {akis && yazar && <Button variant="outline" size="sm" className="text-rose-600" onClick={() => setSilme(true)}><Trash2 /> Akışı sil</Button>}
            </div>
            <div className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><History className="size-4" /> Sürümler</h2>
              {!akis?.surumler.length ? <p className="text-sm text-muted-foreground">Henüz yayımlanmadı.</p> : <ul className="divide-y rounded-lg border text-sm">{akis.surumler.map((s) => <li key={s.no} className="flex items-center gap-2 px-3 py-2"><b>{s.no}. sürüm</b><span className="flex-1 text-xs text-muted-foreground">{zamanYaz(s.zaman)} · {s.yayimlayan}</span>{s.no === akis.surum && <span className="text-xs text-emerald-700 dark:text-emerald-400">yayında</span>}{yazar && <Button size="sm" variant="ghost" onClick={() => setGeriDonulen(s.no)}>Taslağa al</Button>}</li>)}</ul>}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 gap-3">
            {yazar && <AdimListesi arama={arama} setArama={setArama} ekle={ekle} />}
            <div className="relative min-w-0 flex-1 rounded-lg border" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={yazar ? birak : undefined}>
              <Tuval nodes={nodes} edges={edges} izler={izler} sorunlar={sorunSayisi} alanlar={alanlar} nodesDraggable={yazar} nodesConnectable={yazar} deleteKeyCode={yazar ? ["Delete", "Backspace"] : null}
                onNodesChange={dugumDegisti} onEdgesChange={bagDegisti} onConnect={baglan} onNodeDragStart={sakla} onNodeClick={(_e, n) => setSeciliId(n.id)} onPaneClick={() => setSeciliId(null)}
                onBeforeDelete={async (x) => { sakla(); if (x.nodes.some((n) => n.id === seciliId)) setSeciliId(null); return true; }} />
              {yazar && <div className="absolute top-2 left-2 flex rounded-md border bg-card shadow-sm"><Button size="icon" variant="ghost" className="size-8" title="Geri al (Ctrl+Z)" aria-label="Geri al" onClick={geriAl}><Undo2 /></Button><Button size="icon" variant="ghost" className="size-8" title="Yinele (Ctrl+Y)" aria-label="Yinele" onClick={yinele}><Redo2 /></Button><Button size="icon" variant="ghost" className="size-8" title="Kutuları diz" aria-label="Kutuları diz" onClick={diz}><LayoutGrid /></Button></div>}
              {deneme && <div role="status" className="absolute inset-x-0 bottom-3 mx-auto flex w-fit max-w-[70%] items-center gap-2 rounded-full border bg-card px-4 py-1.5 text-xs shadow-md"><FlaskConical className="size-4 text-sky-600" /><span><b>Deneme: hiçbir yere yazılmadı.</b> {deneme.eski ? "Akış sonradan değişti, yeniden deneyin." : deneme.sonuc.not}</span><button type="button" aria-label="Denemeyi kapat" onClick={() => { setDeneme(null); setPanel("ayar"); }}><X className="size-4" /></button></div>}
              {!nodes.length && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted-foreground">Soldan bir tetikleyici seçerek başlayın.</div>}
            </div>
            <aside className="flex w-96 shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border p-3">
              {!secili ? <p className="text-xs text-muted-foreground">Ayarlarını görmek için bir adıma tıklayın.</p> : <>
                <div className="flex items-center gap-1">
                  {deneme && <div className="flex rounded-md border p-0.5">{([["ayar", "Ayar"], ["veri", "Veri"]] as const).map(([k, y]) => <Button key={k} size="sm" variant={panel === k ? "secondary" : "ghost"} className="h-7" onClick={() => setPanel(k)}>{y}</Button>)}</div>}
                  <span className="flex-1 truncate text-sm font-semibold">{deneme && dugumAdi(secili)}</span>
                  {yazar && <>{dugumTanimi(secili.data.tur)?.grup !== "tetik" && <Button size="icon" variant="ghost" className="size-7" title="Kopyala" aria-label="Adımı kopyala" onClick={() => kopyala(secili)}><Copy /></Button>}<Button size="icon" variant="ghost" className="size-7" title="Sil" aria-label="Adımı sil" onClick={() => sil(secili.id)}><Trash2 /></Button></>}
                </div>
                {deneme && panel === "veri" ? <AdimSonucu key={secili.id} cizim={deneme.cizim} dugum={secili.id} adimlar={deneme.sonuc.adimlar} />
                  : <AyarPaneli key={secili.id} dugum={secili} alanlar={gelenAlanlar(cizim, secili.id)} secenekler={secenekler} akisId={akis?.id ?? null} firmaId={firmaId} kapali={!yazar} ornek={deneme?.sonuc.adimlar.find((x) => x.dugum === secili.id)?.girenOrnek[0] ?? null} guncelle={guncelle} />}
              </>}
            </aside>
          </div>
        )}
      {girdiSor && <GirdiPenceresi baslik={girdiSor === "dene" ? "Denemede kullanılacak bilgiler" : ad} dugme={girdiSor === "dene" ? "Dene" : "Çalıştır"} girdiler={girdiler} firmaId={firmaId} kapat={() => setGirdiSor(null)} gonder={(g) => void (girdiSor === "dene" ? dene(g) : calistir(g))} />}
      <Onay acik={geriDonulen !== null} kapat={() => setGeriDonulen(null)} baslik={`${geriDonulen ?? ""}. sürüm taslağa alınsın mı?`} aciklama="Şu anki taslağın yerine geçer. Yayındaki sürüm, siz yayımlayana kadar değişmez." onayMetni="Taslağa al" onayla={() => surumeDon(geriDonulen!)} />
      <Onay acik={silme} kapat={() => setSilme(false)} baslik="Akış silinsin mi?" aciklama={`"${ad}" ve çalışma geçmişi silinir, süren çalışmalar durur. Yapılmış işler kalır.`} onayla={async () => { try { await window.api["otomasyon:akisSil"](akis!.id); son.current.kirli = false; setKirli(false); toast.success("Akış silindi"); geri(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </div>
  );
}

/** Adım listesi: gruplara, veri ve eylemler modüllerine göre ayrılır. Tıklayınca seçili adıma bağlanır, sürüklenince bırakılan yere konur. */
function AdimListesi({ arama, setArama, ekle }: { arama: string; setArama: (s: string) => void; ekle: (tur: string) => void }) {
  const q = arama.trim().toLocaleLowerCase("tr"), l = DUGUMLER.filter((d) => !q || `${d.ad} ${d.aciklama} ${d.modul ? MODULLER[d.modul] : ""} ${GRUPLAR[d.grup]}`.toLocaleLowerCase("tr").includes(q));
  return (
    <aside className="flex w-60 shrink-0 flex-col rounded-lg border">
      <div className="relative border-b p-2"><Search className="absolute top-4 left-4 size-4 text-muted-foreground" /><Input value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Adım ara" className="h-8 pl-8 text-xs" /></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {(Object.keys(GRUPLAR) as GrupKodu[]).map((g) => {
          const bu = l.filter((d) => d.grup === g); if (!bu.length) return null;
          return (
            <details key={g} open className="mb-2">
              <summary className="cursor-pointer px-1 py-1 text-xs font-semibold select-none">{GRUPLAR[g]}</summary>
              {bu.map((d, i) => (
                <div key={d.kod}>
                  {d.modul && d.modul !== bu[i - 1]?.modul && <div className="px-2 pt-1.5 text-[10px] text-muted-foreground">{MODULLER[d.modul]}</div>}
                  <button type="button" draggable title={d.aciklama} onDragStart={(e) => { e.dataTransfer.setData("application/otomasyon", d.kod); e.dataTransfer.effectAllowed = "move"; }} onClick={() => ekle(d.kod)} className={cn("flex w-full cursor-grab items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent")}><SimgeKutusu tur={d.kod} /> {d.ad}</button>
                </div>
              ))}
            </details>
          );
        })}
        {!l.length && <p className="p-3 text-center text-xs text-muted-foreground">Bu adda adım yok.</p>}
      </div>
    </aside>
  );
}
