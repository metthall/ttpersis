/**
 * Veri Modeli (anlamsal katman denemesi): kaynak seç, alanları sürükle → tablo/grafik.
 * - Keşfet: solda kaynaktan ulaşılabilen alanlar (boyut / ölçü, ilişkili tablolara göre gruplu); Satırlar, Değerler ve
 *   Süzgeçler alanlarına bırakılır. Ölçünün toplaması değiştirilebilir, hesaplanan alan eklenebilir. Sonuç AG Grid + AG Charts.
 * - Ölçüler: ölçü dilinde (70+ fonksiyon) kayıtlı ölçüler ve kullanıcı fonksiyonları; CodeMirror editörü.
 * - Model: tablolar, alanları ve çoka-bir ilişkiler (React Flow).
 * SQL'i kullanıcı yazmaz: @bordro/db/veri-modeli üretir, ana süreçte salt okunur çalışır.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toast } from "sonner";
import {
  ArrowLeft, BarChart3, Calculator, Code2, Columns3, FileDown, FileSpreadsheet, Filter, FolderOpen, Gauge, GripVertical, LineChart, PieChart, Plus,
  RotateCcw, Save, Search, Sigma, Table2, Tag, Trash2, X,
} from "lucide-react";
import {
  FILTRE_ADLARI, MODEL_TABLOLARI, TOPLAMA_ADLARI, alanTablosu, kullanilabilirAlanlar, modelAlani, modelIzniniAyarla, pivotla,
  ulasilanTablolar, type FiltreOp, type HesaplananAlan, type KayitliSorgu, type ModelAlani, type ModelSonucu, type ModelSorgusu, type OlcuTanimi,
  type SorguGorunumu,
  type SorguFiltresi, type Toplama, type VeriTuru,
} from "@bordro/db/veri-modeli";
import { FormulEditoru } from "@/components/FormulEditoru";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { useEkranBilgisi } from "@/lib/ekran-bilgisi";
import { useTema } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { useCalisma, useTumFirmalarSecimi } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { BICIMLER, OlcuStudyosu, editorBaglami } from "./veri-modeli/OlcuStudyosu";
import { Panolar } from "./veri-modeli/Panolar";
import { SonucGorunumu, raporTablosu } from "./veri-modeli/SonucGorunumu";
import { Onay } from "@/components/Onay";
import { ALAN_IKONU, AlanSatiri, Birakma, Cip, KonumSecimi, SuzgecDialog } from "./veri-modeli/ortak";

const SAKLA = "bordro.veriModeli.sorgu";
type Gorunum = SorguGorunumu;

const ORNEKLER: Array<{ ad: string; sorgu: ModelSorgusu }> = [
  { ad: "Departmana göre aylık maliyet", sorgu: { kaynak: "bordro", boyutlar: ["bordro.donem", "personel.departman"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }, { alan: "bordro.kisi", toplama: "tekil" }], hesaplananlar: [{ ad: "Kişi başı maliyet", ifade: "[bordro.maliyet] / [bordro.kisi]", veriTuru: "para" }] } },
  { ad: "Aylık bordro özeti", sorgu: { kaynak: "bordro", boyutlar: ["bordro.donem"], olculer: [{ alan: "bordro.brut", toplama: "toplam" }, { alan: "bordro.net", toplama: "toplam" }, { alan: "bordro.isverenSgk", toplama: "toplam" }] } },
  { ad: "Şubeye göre teşvik", sorgu: { kaynak: "bordro", boyutlar: ["sube.ad"], olculer: [{ alan: "bordro.tesvik", toplama: "toplam" }, { alan: "bordro.isverenSgk", toplama: "toplam" }], hesaplananlar: [{ ad: "Teşvik oranı", ifade: "YUVARLA(YÜZDE([bordro.tesvik]; [bordro.isverenSgk]); 2)", veriTuru: "yuzde" }] } },
  { ad: "Aylık maliyet: birikimli ve değişim %", sorgu: { kaynak: "bordro", boyutlar: ["bordro.donem"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }], hesaplananlar: [{ ad: "Yıl başından", ifade: "YIL_BAŞINDAN(TOPLAM([bordro.maliyet]))", veriTuru: "para" }, { ad: "Aydan aya değişim", ifade: "YUVARLA(DEĞİŞİM_%(TOPLAM([bordro.maliyet])); 1)", veriTuru: "yuzde" }, { ad: "Asgari ücretin katı (ort. brüt)", ifade: "YUVARLA(ORTALAMA([bordro.brut]) / ASGARİ_ÜCRET([bordro.donem]); 2)", veriTuru: "sayi" }] } },
  { ad: "Departman payı ve sırası", sorgu: { kaynak: "bordro", boyutlar: ["personel.departman"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }], hesaplananlar: [{ ad: "Maliyet payı", ifade: "YUVARLA(PAY(TOPLAM([bordro.maliyet])); 1)", veriTuru: "yuzde" }, { ad: "Sıra", ifade: "SIRA(TOPLAM([bordro.maliyet]))", veriTuru: "sayi" }, { ad: "Ortalama kıdem (yıl)", ifade: "YUVARLA(ORTALAMA(KIDEM_YILI([personel.iseGiris])); 1)", veriTuru: "sayi" }] } },
  { ad: "İzin türüne göre gün", sorgu: { kaynak: "izin", boyutlar: ["izin.tur"], olculer: [{ alan: "izin.gun", toplama: "toplam" }, { alan: "izin.kisi", toplama: "tekil" }] } },
  { ad: "Departmana göre çalışan ve ortalama ücret", sorgu: { kaynak: "personel", boyutlar: ["personel.departman"], olculer: [{ alan: "personel.kisi", toplama: "tekil" }, { alan: "personel.ucret", toplama: "ortalama" }], filtreler: [{ alan: "personel.durum", op: "esit", deger: "Çalışıyor" }] } },
  { ad: "Ödeme durumuna göre kalan", sorgu: { kaynak: "finans", boyutlar: ["finans.tur", "finans.durum"], olculer: [{ alan: "finans.tutar", toplama: "toplam" }, { alan: "finans.kalan", toplama: "toplam" }] } },
];

const bosSorgu = (kaynak = "bordro"): ModelSorgusu => ({ kaynak, boyutlar: [], olculer: [], hesaplananlar: [], filtreler: [] });

// ---------- Model diyagramı ----------
type TabloDugumu = Node<{ tablo: (typeof MODEL_TABLOLARI)[number] }, "tablo">;
const TabloKutusu = memo(({ data }: NodeProps<TabloDugumu>) => {
  const t = data.tablo;
  return (
    <div className="w-56 overflow-hidden rounded-lg border bg-card text-xs shadow-sm">
      <Handle type="target" position={Position.Left} className="!size-2 !bg-muted-foreground" />
      <div className={cn("flex items-center gap-2 border-b px-2.5 py-1.5", t.olgu ? "bg-primary/10" : "bg-muted/60")}>
        <span className="font-semibold">{t.ad}</span>
        <Badge variant="outline" className="ml-auto h-4 px-1 text-[10px]">{t.olgu ? "olgu" : "boyut"}</Badge>
      </div>
      <div className="px-2.5 py-1.5 text-[10px] text-muted-foreground">{t.aciklama}</div>
      <ul className="space-y-0.5 px-2.5 pb-2">
        {t.alanlar.map((a) => {
          const Ikon = ALAN_IKONU[a.tur];
          return (
            <li key={a.id} className="flex items-center gap-1.5">
              <Ikon className={cn("size-3", a.tur === "olcu" ? "text-emerald-600" : "text-sky-600")} />
              <span className="truncate">{a.ad}</span>
              {a.toplama && <span className="ml-auto text-[10px] text-muted-foreground">{TOPLAMA_ADLARI[a.toplama].toLocaleLowerCase("tr")}</span>}
            </li>
          );
        })}
      </ul>
      <Handle type="source" position={Position.Right} className="!size-2 !bg-muted-foreground" />
    </div>
  );
});
TabloKutusu.displayName = "TabloKutusu";
const DUGUM_TURLERI = { tablo: TabloKutusu };
const KONUM: Record<string, [number, number]> = {
  bordro: [0, 0], izin: [0, 420], avans: [0, 670], finans: [0, 890], icra: [0, 1160], personel: [460, 330], sube: [900, 20], lokasyon: [900, 640], firma: [1340, 340],
};

function ModelDiyagrami() {
  const { nodes, edges } = useMemo(() => {
    const nodes: TabloDugumu[] = MODEL_TABLOLARI.map((t) => ({
      id: t.id, type: "tablo", position: { x: KONUM[t.id]?.[0] ?? 0, y: KONUM[t.id]?.[1] ?? 0 }, data: { tablo: t },
    }));
    const edges: Edge[] = MODEL_TABLOLARI.flatMap((t) => t.iliskiler.map((i) => ({
      id: `${t.id}-${i.hedef}`, source: t.id, target: i.hedef, label: `${i.ad} · çok → bir`,
      labelStyle: { fontSize: 10 }, labelBgStyle: { fillOpacity: 0.85 }, markerEnd: { type: MarkerType.ArrowClosed },
      style: { strokeWidth: 1.5 },
    })));
    return { nodes, edges };
  }, []);
  return (
    <div className="h-full min-h-[520px] rounded-lg border">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={DUGUM_TURLERI} fitView fitViewOptions={{ padding: 0.06 }} proOptions={{ hideAttribution: true }}
        nodesConnectable={false} minZoom={0.2} maxZoom={1.6}>
        <Background gap={20} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

// ---------- Sayfa ----------
export default function VeriModeli() {
  // Oturumun izinlerine göre model (izni olmayan tablo/alan listelerde çıkmaz; asıl denetim sunucuda).
  useState(() => { const l = (window as unknown as { __izinler?: string[] }).__izinler; modelIzniniAyarla(l ? (i) => l.includes(i) : null); });
  const { firma, git, acilacakSorgu, veriModeliAc } = useCalisma();
  const { koyu } = useTema();
  const saltOkunur = useSaltOkunur();
  const [sorgu, setSorgu] = useState<ModelSorgusu>(() => {
    try { return { ...bosSorgu(), ...(JSON.parse(localStorage.getItem(SAKLA) ?? "") as ModelSorgusu) }; } catch { return ORNEKLER[0]!.sorgu; }
  });
  const [tumu, setTumu] = useTumFirmalarSecimi();
  const [gorunum, setGorunum] = useState<Gorunum>("tablo");
  const [sonuc, setSonuc] = useState<ModelSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [sqlAcik, setSqlAcik] = useState(false);
  const [ara, setAra] = useState("");
  const [hesap, setHesap] = useState<{ indeks: number | null; deger: HesaplananAlan } | null>(null);
  const [suzgec, setSuzgec] = useState<{ indeks: number; deger: SorguFiltresi } | null>(null);
  const firmaId = tumu ? null : firma?.id ?? null;
  const [sekme, setSekme] = useState("kesfet");
  const [acik, setAcik] = useState<KayitliSorgu | null>(null);
  const [kaydetAcik, setKaydetAcik] = useState<"kaydet" | "farkli" | null>(null);
  const [listeAcik, setListeAcik] = useState(false);
  const [gecmis, setGecmis] = useState<ModelSorgusu[]>([]);
  const [tanimlar, setTanimlar] = useState<OlcuTanimi[]>([]);
  const tanimYenile = useCallback(() => {
    window.api["model:olculer"](firmaId).then(setTanimlar, (e) => toast.error(hataMesaji(e)));
  }, [firmaId]);
  useEffect(() => { tanimYenile(); }, [tanimYenile]);
  const kayitliOlculer = useMemo(() => tanimlar.filter((t) => t.tur === "OLCU" && t.kaynak === sorgu.kaynak), [tanimlar, sorgu.kaynak]);

  useEffect(() => { localStorage.setItem(SAKLA, JSON.stringify(sorgu)); }, [sorgu]);

  // Sorguyu değişiklikten kısa süre sonra çalıştır.
  const sayac = useRef(0);
  useEffect(() => {
    if (!tumu && !firma) return;
    if (!sorgu.boyutlar.length && !sorgu.olculer.length && !sorgu.hesaplananlar?.length) { setSonuc(null); setHata(null); return; }
    const no = ++sayac.current;
    setYukleniyor(true);
    const z = setTimeout(() => {
      window.api["model:sorgula"](firmaId, sorgu).then(
        (s) => { if (no === sayac.current) { setSonuc(s); setHata(null); } },
        (e) => { if (no === sayac.current) { setHata(hataMesaji(e)); setSonuc(null); } },
      ).finally(() => no === sayac.current && setYukleniyor(false));
    }, 250);
    return () => clearTimeout(z);
  }, [sorgu, firmaId, tumu, firma]);

  // Asistanın hazırladığı sorgu. Ekrandaki sorgu kaybolmaz: "Geri" ile dönülür.
  useEffect(() => {
    if (!acilacakSorgu) return;
    const { sorgu: yeni, gorunum: g, firmaId: f, baslik } = acilacakSorgu;
    const dolu = sorgu.boyutlar.length || sorgu.olculer.length || sorgu.hesaplananlar?.length;
    setGecmis((l) => (dolu ? [...l.slice(-19), sorgu] : l));
    setSorgu({ ...bosSorgu(yeni.kaynak), ...structuredClone(yeni) }); setGorunum(g); setTumu(f === null); setAcik(null); setSekme("kesfet");
    toast.info(`Asistan hazırladı: ${baslik}`);
    veriModeliAc(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acilacakSorgu]);
  useEkranBilgisi("veriModeli", () => (sekme !== "kesfet" ? { sekme } : {
    sekme, sorgu, gorunum, tumFirmalar: tumu, kayitliSorgu: acik?.ad ?? null, calisiyor: yukleniyor, hata: hata?.slice(0, 4000) ?? null,
    satirSayisi: sonuc ? pivotla(sonuc).satirlar.length : null,
  }));

  const alanlar = useMemo(() => kullanilabilirAlanlar(sorgu.kaynak), [sorgu.kaynak]);
  const yollar = useMemo(() => ulasilanTablolar(sorgu.kaynak), [sorgu.kaynak]);
  const gruplar = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return MODEL_TABLOLARI.filter((t) => yollar.has(t.id)).map((t) => ({
      tablo: t,
      yol: yollar.get(t.id)!.map((i) => i.ad).join(" → "),
      alanlar: alanlar.filter((a) => alanTablosu(a.id) === t.id && (!q || a.ad.toLocaleLowerCase("tr").includes(q))),
    })).filter((g) => g.alanlar.length);
  }, [alanlar, yollar, ara]);

  const guncelle = (f: (s: ModelSorgusu) => ModelSorgusu) => setSorgu((s) => f({ ...s }));
  const boyutEkle = (id: string) => guncelle((s) => (s.boyutlar.includes(id) ? s : { ...s, boyutlar: [...s.boyutlar, id] }));
  const olcuEkle = (id: string) => guncelle((s) => ({ ...s, olculer: [...s.olculer, { alan: id, toplama: modelAlani(id)?.toplama ?? "toplam" }] }));
  const suzgecEkle = (id: string) => setSuzgec({ indeks: sorgu.filtreler?.length ?? 0, deger: { alan: id, op: "esit", deger: "" } });
  const ekle = (a: ModelAlani) => (a.tur === "boyut" ? boyutEkle(a.id) : olcuEkle(a.id));
  const kaynakDegis = (k: string) => { setSorgu(bosSorgu(k)); setAcik(null); setGecmis([]); };
  const sutunEkle = (id: string) => guncelle((s) => ((s.sutunlar ?? []).includes(id) ? s : { ...s, sutunlar: [...(s.sutunlar ?? []), id], boyutlar: s.boyutlar.filter((x) => x !== id) }));
  /** Detaya inme: tıklanan satırın boyut değerleriyle süzgeç ekler (geri alınabilir). */
  const detayaIn = useCallback((degerler: Array<{ alan: string; deger: string | number | null }>) => {
    if (!degerler.length) return;
    setGecmis((g) => [...g.slice(-19), sorgu]);
    setSorgu((s) => {
      const alanlar = new Set(degerler.map((d) => d.alan));
      const yeni = degerler.map((d) => (d.deger === null || d.deger === "—"
        ? { alan: d.alan, op: "bos" as const } : { alan: d.alan, op: "esit" as const, deger: d.deger }));
      return { ...s, filtreler: [...(s.filtreler ?? []).filter((f) => !alanlar.has(f.alan)), ...yeni] };
    });
    toast.info(`Detay: ${degerler.map((d) => `${modelAlani(d.alan)?.ad} = ${d.deger ?? "boş"}`).join(", ")}. Satırlara alt boyut ekleyebilirsiniz.`);
  }, [sorgu]);
  const cikti = async (tur: "excel" | "pdf") => {
    if (!sonuc) return;
    try {
      const yol = await window.api[tur === "excel" ? "rapor:excel" : "rapor:pdf"](firmaId, raporTablosu(acik?.ad ?? "Veri modeli sorgusu", sonuc, sorgu));
      if (yol) toast.success(`Kaydedildi: ${yol}`);
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const kayitliEkle = (ad: string) => {
    const t = kayitliOlculer.find((x) => x.ad === ad);
    if (!t) { toast.error("Bu ölçü bu kaynakta yok."); return; }
    guncelle((s) => ({ ...s, hesaplananlar: [...(s.hesaplananlar ?? []), { ad: t.ad, ifade: `[${t.ad}]`, veriTuru: t.veriTuru }] }));
  };

  if (!firma && !tumu) {
    return <div className="p-6 text-sm text-muted-foreground">Önce üst çubuktan bir firma seçin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button></div>;
  }

  const kaynakTablosu = MODEL_TABLOLARI.find((t) => t.id === sorgu.kaynak)!;
  const filtreMetni = (f: SorguFiltresi) => {
    const a = modelAlani(f.alan);
    const d = Array.isArray(f.deger) ? f.deger.join(f.op === "arasinda" ? " – " : ", ") : f.deger ?? "";
    return `${a?.ad ?? f.alan} ${FILTRE_ADLARI[f.op]}${f.op === "bos" || f.op === "dolu" ? "" : ` ${d}`}`;
  };

  return (
    <Tabs value={sekme} onValueChange={(v) => { setSekme(v); if (v === "kesfet") tanimYenile(); }} className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-semibold tracking-tight">Veri Modeli</h1>
        <TabsList>
          <TabsTrigger value="kesfet">Keşfet</TabsTrigger>
          <TabsTrigger value="olculer">Ölçüler</TabsTrigger>
          <TabsTrigger value="panolar">Panolar</TabsTrigger>
          <TabsTrigger value="model">Model</TabsTrigger>
        </TabsList>
        <span className="text-xs text-muted-foreground">Alanları sürükleyin; SQL'i model üretir, veriler yalnız okunur.</span>
        <label className="ml-auto flex items-center gap-2 text-xs"><Checkbox checked={tumu} onCheckedChange={(v) => setTumu(v === true)} /> Tüm firmalar</label>
      </div>

      <TabsContent value="model" className="min-h-0 flex-1"><ModelDiyagrami /></TabsContent>
      <TabsContent value="panolar" className="flex min-h-0 flex-1 flex-col">
        <Panolar firmaId={firmaId} koyu={koyu} sorguAc={(q, g, kayitliSorgu) => { setSorgu({ ...bosSorgu(q.kaynak), ...structuredClone(q) }); setGorunum(g); setAcik(kayitliSorgu ?? null); setGecmis([]); setSekme("kesfet"); }} />
      </TabsContent>
      <TabsContent value="olculer" className="flex min-h-0 flex-1"><OlcuStudyosu firmaId={firmaId} tanimlar={tanimlar} yenile={tanimYenile} /></TabsContent>

      <TabsContent value="kesfet" className="flex min-h-0 flex-1 gap-3">
        {/* Sol: kaynak + alanlar */}
        <aside className="flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-card p-2">
          <div className="space-y-1">
            <Label className="text-xs">Kaynak</Label>
            <Secim deger={sorgu.kaynak} degisti={(v) => v && kaynakDegis(v)}
              secenekler={MODEL_TABLOLARI.filter((t) => t.olgu).map((t) => ({ deger: t.id, etiket: t.ad }))} />
            <p className="text-[11px] text-muted-foreground">{kaynakTablosu.aciklama}</p>
          </div>
          <div className="relative">
            <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
            <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Alan ara" className="h-8 pl-7 text-xs" />
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {gruplar.map((g) => (
              <div key={g.tablo.id}>
                <div className="px-1.5 text-[11px] font-semibold">{g.tablo.ad}</div>
                {g.yol && <div className="px-1.5 text-[10px] text-muted-foreground">↳ {g.yol}</div>}
                {g.alanlar.map((a) => <AlanSatiri key={a.id} alan={a} ekle={() => ekle(a)} />)}
              </div>
            ))}
            {kayitliOlculer.length > 0 && (
              <div>
                <div className="px-1.5 text-[11px] font-semibold">Ölçülerim</div>
                {kayitliOlculer.filter((t) => !ara.trim() || t.ad.toLocaleLowerCase("tr").includes(ara.trim().toLocaleLowerCase("tr"))).map((t) => (
                  <button key={t.id} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/olcu", t.ad)} onClick={() => kayitliEkle(t.ad)}
                    title={`${t.aciklama ? `${t.aciklama}\n` : ""}${t.ifade}`}
                    className="group flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-accent">
                    <Calculator className="size-3.5 shrink-0 text-violet-600" />
                    <span className="truncate">{t.ad}</span>
                    <GripVertical className="ml-auto size-3 shrink-0 opacity-0 group-hover:opacity-40" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 border-t pt-2 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1"><Tag className="size-3 text-sky-600" /> boyut</span>
            <span className="flex items-center gap-1"><Sigma className="size-3 text-emerald-600" /> ölçü</span>
            <span className="flex items-center gap-1"><Calculator className="size-3 text-violet-600" /> hesap</span>
          </div>
        </aside>

        {/* Orta: sorgu + sonuç */}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="space-y-1.5 rounded-lg border bg-card p-2">
            <Birakma baslik="Satırlar" ikon={Tag} ipucu="Boyut bırakın (ör. Departman, Dönem)" bos={!sorgu.boyutlar.length} kabul={(a) => a.tur === "boyut"} birak={boyutEkle}>
              {sorgu.boyutlar.map((id) => (
                <Cip key={id} renk="border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950"
                  sil={() => guncelle((s) => ({ ...s, boyutlar: s.boyutlar.filter((x) => x !== id) }))}>{modelAlani(id)?.ad ?? id}</Cip>
              ))}
            </Birakma>
            <Birakma baslik="Sütunlar" ikon={Columns3} ipucu="Pivot için boyut bırakın (ör. İzin türü)" bos={!sorgu.sutunlar?.length} kabul={(a) => a.tur === "boyut"} birak={sutunEkle}>
              {(sorgu.sutunlar ?? []).map((id) => (
                <Cip key={id} renk="border-cyan-300 bg-cyan-50 dark:border-cyan-800 dark:bg-cyan-950"
                  sil={() => guncelle((s) => ({ ...s, sutunlar: (s.sutunlar ?? []).filter((x) => x !== id) }))}>{modelAlani(id)?.ad ?? id}</Cip>
              ))}
            </Birakma>
            <Birakma baslik="Değerler" ikon={Sigma} ipucu="Ölçü bırakın (ör. Toplam maliyet)" bos={!sorgu.olculer.length && !sorgu.hesaplananlar?.length} kabul={(a) => a.tur === "olcu"} birak={olcuEkle} birakOlcu={kayitliEkle}>
              {sorgu.olculer.map((o, i) => {
                const a = modelAlani(o.alan);
                return (
                  <span key={`${o.alan}-${i}`} className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-xs dark:border-emerald-800 dark:bg-emerald-950">
                    <select value={o.toplama} aria-label="Toplama"
                      onChange={(e) => guncelle((s) => ({ ...s, olculer: s.olculer.map((x, j) => (j === i ? { ...x, toplama: e.target.value as Toplama } : x)) }))}
                      className="rounded bg-transparent text-[11px] font-medium outline-none">
                      {(Object.keys(TOPLAMA_ADLARI) as Toplama[]).map((t) => <option key={t} value={t}>{TOPLAMA_ADLARI[t]}</option>)}
                    </select>
                    <span>{a?.ad ?? o.alan}</span>
                    <button type="button" aria-label="Kaldır" className="opacity-60 hover:opacity-100"
                      onClick={() => guncelle((s) => ({ ...s, olculer: s.olculer.filter((_, j) => j !== i) }))}><X className="size-3" /></button>
                  </span>
                );
              })}
              {(sorgu.hesaplananlar ?? []).map((h, i) => (
                <Cip key={`h${i}`} renk="border-violet-300 bg-violet-50 dark:border-violet-800 dark:bg-violet-950"
                  tikla={() => setHesap({ indeks: i, deger: h })}
                  sil={() => guncelle((s) => ({ ...s, hesaplananlar: (s.hesaplananlar ?? []).filter((_, j) => j !== i) }))}>
                  <Calculator className="mr-0.5 inline size-3" />{h.ad}
                </Cip>
              ))}
              <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => setHesap({ indeks: null, deger: { ad: "", ifade: "", veriTuru: "sayi" } })}>
                <Plus className="size-3" /> Hesaplanan alan
              </Button>
            </Birakma>
            <Birakma baslik="Süzgeçler" ikon={Filter} ipucu="Boyut bırakın (ör. İzin türü = Yıllık)" bos={!sorgu.filtreler?.length} kabul={(a) => a.tur === "boyut"} birak={suzgecEkle}>
              {(sorgu.filtreler ?? []).map((f, i) => (
                <Cip key={`f${i}`} renk="border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950"
                  tikla={() => setSuzgec({ indeks: i, deger: f })}
                  sil={() => guncelle((s) => ({ ...s, filtreler: (s.filtreler ?? []).filter((_, j) => j !== i) }))}>{filtreMetni(f)}</Cip>
              ))}
            </Birakma>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5">
              {([["tablo", Table2, "Tablo"], ["bar", BarChart3, "Çubuk"], ["line", LineChart, "Çizgi"], ["donut", PieChart, "Halka"], ["kpi", Gauge, "KPI"]] as const).map(([g, I, ad]) => (
                <Button key={g} size="sm" variant={gorunum === g ? "secondary" : "ghost"} className="h-7" onClick={() => setGorunum(g)}><I /> {ad}</Button>
              ))}
            </div>
            <Secim deger={null} bos="Hazır örnekler…" degisti={(v) => { const o = ORNEKLER.find((x) => x.ad === v); if (o) { setSorgu(structuredClone(o.sorgu)); setAcik(null); setGecmis([]); } }}
              secenekler={ORNEKLER.map((o) => o.ad)} className="w-64" />
            <Button size="sm" variant="ghost" onClick={() => { setSorgu(bosSorgu(sorgu.kaynak)); setAcik(null); setGecmis([]); }}><RotateCcw /> Temizle</Button>
            {gecmis.length > 0 && <Button size="sm" variant="ghost" title="Detaya inmeden önceki sorguya dön"
              onClick={() => { setSorgu(gecmis.at(-1)!); setGecmis((g) => g.slice(0, -1)); }}><ArrowLeft /> Geri</Button>}
            <Button size="sm" variant="ghost" onClick={() => setListeAcik(true)}><FolderOpen /> Aç</Button>
            <Button size="sm" variant="ghost" disabled={saltOkunur} onClick={() => setKaydetAcik("kaydet")}><Save /> {acik ? "Kaydet" : "Kaydet…"}</Button>
            <Button size="sm" variant="ghost" disabled={!sonuc} onClick={() => void cikti("excel")}><FileSpreadsheet /> Excel</Button>
            <Button size="sm" variant="ghost" disabled={!sonuc} onClick={() => void cikti("pdf")}><FileDown /> PDF</Button>
            <Button size="sm" variant={sqlAcik ? "secondary" : "ghost"} onClick={() => setSqlAcik(!sqlAcik)}><Code2 /> SQL</Button>
            <span className="ml-auto text-xs text-muted-foreground">
              {acik && <span className="mr-2 font-medium text-foreground">{acik.ad}</span>}
              {yukleniyor ? "Çalışıyor…" : sonuc ? `${pivotla(sonuc).satirlar.length.toLocaleString("tr-TR")} satır${sonuc.kesildi ? " (ilk 1.000)" : ""}` : ""}
            </span>
          </div>

          {sqlAcik && sonuc && <pre className="max-h-40 overflow-auto rounded-lg border bg-muted/40 p-2 text-[11px] leading-relaxed">{sonuc.sql}</pre>}
          {hata && <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">{hata}</div>}

          <div className="min-h-0 flex-1 rounded-lg border bg-card">
            {!sonuc && !hata && (
              <div className="flex h-full flex-col items-center justify-center gap-1 p-6 text-center text-sm text-muted-foreground">
                <Table2 className="size-8 opacity-40" />
                Soldan alanları Satırlar ve Değerler'e sürükleyin ya da tıklayın.
                <span className="text-xs">Örnek: Kaynak "Bordro" → Satırlar: Departman · Değerler: Toplam maliyet</span>
              </div>
            )}
            {sonuc && <SonucGorunumu sonuc={sonuc} sorgu={sorgu} gorunum={gorunum} koyu={koyu} detay={detayaIn} />}
          </div>
        </div>
      </TabsContent>

      {hesap && <HesapDialog kaynak={sorgu.kaynak} baslangic={hesap.deger} kapat={() => setHesap(null)} firmaId={firmaId} tanimlar={tanimlar}
        olcuKaydedildi={tanimYenile}
        kaydet={(h) => { guncelle((s) => { const l = [...(s.hesaplananlar ?? [])]; if (hesap.indeks === null) l.push(h); else l[hesap.indeks] = h; return { ...s, hesaplananlar: l }; }); setHesap(null); }} />}
      {kaydetAcik && <SorguKaydetDialog acik={kaydetAcik === "kaydet" ? acik : null} firmaId={firmaId} gorunum={gorunum} sorgu={sorgu}
        kapat={() => setKaydetAcik(null)} kaydedildi={(q) => { setAcik(q); setKaydetAcik(null); }} />}
      {listeAcik && <SorguListesi firmaId={firmaId} kapat={() => setListeAcik(false)}
        ac={(q) => { setSorgu({ ...bosSorgu(q.sorgu.kaynak), ...q.sorgu }); setGorunum(q.gorunum); setAcik(q); setGecmis([]); setListeAcik(false); }} />}
      {suzgec && <SuzgecDialog kaynak={sorgu.kaynak} firmaId={firmaId} baslangic={suzgec.deger} kapat={() => setSuzgec(null)}
        kaydet={(f) => { guncelle((s) => { const l = [...(s.filtreler ?? [])]; l[suzgec.indeks] = f; return { ...s, filtreler: l }; }); setSuzgec(null); }} />}
    </Tabs>
  );
}

function HesapDialog({ kaynak, baslangic, kapat, kaydet, firmaId, tanimlar, olcuKaydedildi }: {
  kaynak: string; baslangic: HesaplananAlan; kapat: () => void; kaydet: (h: HesaplananAlan) => void;
  firmaId: number | null; tanimlar: OlcuTanimi[]; olcuKaydedildi: () => void;
}) {
  const salt = useSaltOkunur();
  const [h, setH] = useState(baslangic);
  const editor = useRef<{ ekle: (m: string) => void } | null>(null);
  const baglam = useMemo(() => editorBaglami(kaynak, tanimlar, firmaId), [kaynak, tanimlar, firmaId]);
  const hata = useMemo(() => (h.ifade.trim() ? baglam.dogrula?.(h.ifade) ?? null : { mesaj: "", bas: 0, son: 0 }), [baglam, h.ifade]);
  const olculer = kullanilabilirAlanlar(kaynak).filter((a) => a.tur === "olcu");
  const olcuOlarakKaydet = async () => {
    try {
      await window.api["model:olcuKaydet"]({ firmaId, tur: "OLCU", ad: h.ad.trim(), kaynak, parametreler: [], ifade: h.ifade, veriTuru: h.veriTuru, aciklama: null });
      toast.success(`"${h.ad.trim()}" ölçülerinize kaydedildi.`);
      olcuKaydedildi();
      kaydet({ ...h, ad: h.ad.trim(), ifade: `[${h.ad.trim()}]` });
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Hesaplanan alan</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-[1fr_10rem] gap-2">
            <div className="space-y-1"><Label>Ad</Label><Input value={h.ad} onChange={(e) => setH({ ...h, ad: e.target.value })} placeholder="ör. Kişi başı maliyet" /></div>
            <div className="space-y-1"><Label>Biçim</Label>
              <Secim deger={h.veriTuru} degisti={(v) => setH({ ...h, veriTuru: (v ?? "sayi") as VeriTuru })} secenekler={BICIMLER} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Formül</Label>
            <FormulEditoru deger={h.ifade} degisti={(v) => setH((x) => ({ ...x, ifade: v }))} baglam={baglam} odak={editor} />
            <div className={cn("text-xs", hata?.mesaj ? "text-destructive" : "text-emerald-600")}>
              {!h.ifade.trim() ? <span className="text-muted-foreground">Fonksiyon adı yazın; [ ile alan, " ile değer önerilir. 70+ fonksiyonun listesi Ölçüler sekmesinde.</span>
                : hata ? hata.mesaj : "Formül geçerli."}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">Ölçü ekle (çıplak alan varsayılan toplamasını alır)</div>
            <div className="flex flex-wrap gap-1">
              {olculer.map((a) => (
                <button key={a.id} type="button" onClick={() => editor.current?.ekle(`[${a.id}]`)}
                  className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px] dark:border-emerald-800 dark:bg-emerald-950">{a.ad}</button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button variant="secondary" disabled={salt || !!hata || !h.ad.trim()} onClick={() => void olcuOlarakKaydet()}
            title="Formülü adıyla Ölçülerim'e kaydeder; başka sorgularda da kullanılır"><Save /> Ölçülerime kaydet</Button>
          <Button disabled={!!hata || !h.ad.trim()} onClick={() => kaydet(h)}>Tamam</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Kayıtlı sorgular ----------
function SorguKaydetDialog({ acik, firmaId, gorunum, sorgu, kapat, kaydedildi }: {
  acik: KayitliSorgu | null; firmaId: number | null; gorunum: SorguGorunumu; sorgu: ModelSorgusu; kapat: () => void; kaydedildi: (q: KayitliSorgu) => void;
}) {
  const [ad, setAd] = useState(acik?.ad ?? "");
  const [klasor, setKlasor] = useState(acik?.klasor ?? "");
  const [aciklama, setAciklama] = useState(acik?.aciklama ?? "");
  const [genel, setGenel] = useState(acik ? acik.firmaId === null : firmaId === null);
  const [konum, setKonum] = useState<number | null>(acik?.alanId ?? null);
  const kaydet = async () => {
    try {
      const girdi = { id: acik?.id, firmaId: genel ? null : firmaId, ad, klasor, sorgu, gorunum, aciklama, alanId: konum };
      const id = await window.api["model:sorguKaydet"](girdi);
      toast.success("Sorgu kaydedildi.");
      kaydedildi({ ...girdi, id, ad: ad.trim(), klasor: klasor.trim() || null, aciklama: aciklama.trim() || null, guncelleme: "" });
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader><DialogTitle>{acik ? `"${acik.ad}" sorgusunu güncelle` : "Sorguyu kaydet"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="space-y-1"><Label>Ad</Label><Input value={ad} onChange={(e) => setAd(e.target.value)} placeholder="ör. Departmana göre aylık maliyet" autoFocus /></div>
          <div className="space-y-1"><Label>Klasör</Label><Input value={klasor} onChange={(e) => setKlasor(e.target.value)} placeholder="İsteğe bağlı (ör. Maliyet)" /></div>
          <div className="space-y-1"><Label>Açıklama</Label><Input value={aciklama} onChange={(e) => setAciklama(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={genel} disabled={firmaId === null} onCheckedChange={(v) => setGenel(v === true)} /> Tüm firmalarda kullanılsın
          </label>
          <KonumSecimi deger={konum} degisti={setKonum} />
          <p className="text-xs text-muted-foreground">Görünüm ({gorunum}) de saklanır; kaydedilen sorgu Panolar'a eklenebilir.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={!ad.trim()} onClick={() => void kaydet()}><Save /> Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SorguListesi({ firmaId, kapat, ac }: { firmaId: number | null; kapat: () => void; ac: (q: KayitliSorgu) => void }) {
  const salt = useSaltOkunur();
  const [liste, setListe] = useState<KayitliSorgu[] | null>(null);
  const [ara, setAra] = useState("");
  const [silinecek, setSilinecek] = useState<KayitliSorgu | null>(null);
  const yukle = useCallback(() => { window.api["model:sorgular"](firmaId).then(setListe, (e) => toast.error(hataMesaji(e))); }, [firmaId]);
  useEffect(yukle, [yukle]);
  const q = ara.trim().toLocaleLowerCase("tr");
  const suzulen = (liste ?? []).filter((x) => !q || `${x.ad} ${x.klasor ?? ""} ${x.aciklama ?? ""}`.toLocaleLowerCase("tr").includes(q));
  const klasorler = [...new Set(suzulen.map((x) => x.klasor ?? ""))];
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Kayıtlı sorgular</DialogTitle></DialogHeader>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 size-3.5 text-muted-foreground" />
          <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Ara" className="pl-7" />
        </div>
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {liste && !suzulen.length && <p className="py-4 text-center text-sm text-muted-foreground">Kayıtlı sorgu yok. Keşfet'te bir sorgu kurup Kaydet'e basın.</p>}
          {klasorler.map((k) => (
            <div key={k}>
              <div className="px-1 text-[11px] font-semibold text-muted-foreground">{k || "Klasörsüz"}</div>
              {suzulen.filter((x) => (x.klasor ?? "") === k).map((x) => (
                <div key={x.id} className="group flex items-center gap-2 rounded px-1.5 py-1 hover:bg-accent">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => ac(x)}>
                    <div className="truncate text-sm">{x.ad}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {MODEL_TABLOLARI.find((t) => t.id === x.sorgu.kaynak)?.ad} · {x.gorunum}{x.firmaId === null ? " · tüm firmalar" : ""}{x.aciklama ? ` · ${x.aciklama}` : ""}
                    </div>
                  </button>
                  <Button size="icon" variant="ghost" className="size-7 opacity-0 group-hover:opacity-100" disabled={salt} aria-label="Sil"
                    onClick={() => setSilinecek(x)}><Trash2 className="size-3.5" /></Button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`"${silinecek?.ad}" silinsin mi?`}
          aciklama="Bu sorguyu kullanan pano öğeleri 'sorgu bulunamadı' gösterir. Silme denetim izine yazılır."
          onayla={async () => { try { await window.api["model:sorguSil"](silinecek!.id); yukle(); } catch (e) { toast.error(hataMesaji(e)); } }} />
      </DialogContent>
    </Dialog>
  );
}
