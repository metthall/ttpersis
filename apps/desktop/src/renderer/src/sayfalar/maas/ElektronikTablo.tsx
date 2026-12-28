/**
 * Maaş Çalışmaları tasarım önizlemesi: elektronik tablo gibi çalışan, sürümlenen, görünümlerle yönetime farklı
 * gösterilebilen maaş çalışma alanı. Veritabanı/IPC yok: veri uydurmadır (Personel A…, Örnek Firma A.Ş.), değişiklikler
 * yalnız bellekte tutulur (sayfa kapanınca kaybolur). Bordro / Finans > Maaş Listesi ile bağlantı henüz yok.
 * AÇIK: gizli satır yetkisi (rol modülü), sürüm saklama süresi, bordrodan canlı bağlantı, Maaş Listesi'ne aktarım akışı.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { AlanIciBaglami, useKalici } from "./kalici";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { toast } from "sonner";
import {
  Banknote, BarChart3, ClipboardPaste, Bold, Building2, Calculator, ClipboardList, Columns3, Eye, EyeOff, FileSpreadsheet, Flag, GitCompareArrows, History, ImageDown, Landmark,
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpZA, Download, Replace, Palette,
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Eraser, Italic, Merge, Scissors, Split,
  Layers, Lock, Maximize2, Minimize2, PieChart, Plus, Redo2, Rows3, Share2, Sigma, Star, Table2, Tag, Trash2, Undo2, Users, Wallet, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, onizlemeUyarisi } from "../yanhaklar/YanHaklarOrtak";
import { Hesaplayici, adres, basvurulariDonustur, bicimle, isHata, sutunAdi, type Bicim, type Birlesik, type Calisma, type Deger, type PivotIslem, type PivotTanim, type Stil } from "./formul";
import type { SiraDuzeyi } from "./duzen";
import { AD_SUTUN, BASLIKLAR, GIZLI_SUTUN, GORUNUMLER, type Gorunum, type Surum } from "./veri";
import { asagiDoldur as asagiDoldurYaz, blokYaz, bosSayfaEkle, bulDegistir as bulDegistirYaz, farklar, pivotOner, satirEkle as satirEkleYaz, satirSil as satirSilYaz, satirlariCokluSirala, satirlariSirala, sonrakiAd, stilYaz, sutunEkle as sutunEkleYaz, sutunSil as sutunSilYaz, veriSayfasi } from "./duzen";
import { FormulGirdisi } from "./FormulGirdisi";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { maasPanelSekmeleri, type MaasPanelProp } from "./MaasPanel";
import { ISLEVLER } from "./yardim";
import type { Kaynak } from "./yapit/tipler";
import { baslangicSurumleri, tabloKaynaklari } from "./yapit/hesap";
import { csvMetni, indir, tabloDosyasiAl, yapistirCoz } from "./yapit/ice";
import { ISLEM_ADI, adHatasi, basvuruCoz, basvuruYaz, pivotHesapla } from "./pivot";

interface Nokta { r: number; c: number }
type SatirOgesi = { tur: "satir"; r: number } | { tur: "diger"; rs: number[] };

/** Sekme renkleri (Claude Editorial grafik paleti) ve seçilebilir simgeler. */
const RENK_PALETI: Record<string, { ad: string; hex: string }> = {
  mercan: { ad: "Mercan", hex: "#f47d5c" }, kehribar: { ad: "Kehribar", hex: "#d9b477" }, adacayi: { ad: "Adaçayı", hex: "#91aa86" }, mavi: { ad: "Mavi", hex: "#8fa4b7" },
  toprak: { ad: "Toprak", hex: "#b98b70" }, kiremit: { ad: "Kiremit", hex: "#d76c64" }, gri: { ad: "Gri", hex: "#a5a3a0" }, bordo: { ad: "Bordo", hex: "#863f3c" },
};
const SIMGELER: Record<string, { ad: string; ikon: LucideIcon }> = {
  tablo: { ad: "Tablo", ikon: FileSpreadsheet }, pivot: { ad: "Pivot", ikon: Table2 }, para: { ad: "Para", ikon: Banknote }, cuzdan: { ad: "Cüzdan", ikon: Wallet },
  kisi: { ad: "Kişiler", ikon: Users }, firma: { ad: "Firma", ikon: Building2 }, grafik: { ad: "Grafik", ikon: BarChart3 }, pasta: { ad: "Pasta", ikon: PieChart },
  hesap: { ad: "Hesap", ikon: Calculator }, toplam: { ad: "Toplam", ikon: Sigma }, liste: { ad: "Liste", ikon: ClipboardList }, banka: { ad: "Banka", ikon: Landmark },
  kilit: { ad: "Kilit", ikon: Lock }, yildiz: { ad: "Yıldız", ikon: Star }, bayrak: { ad: "Bayrak", ikon: Flag }, gizli: { ad: "Gizli", ikon: EyeOff },
};
const ISLEM_LISTESI: PivotIslem[] = ["toplam", "say", "ortalama", "min", "max"];
const DOLGULAR = ["", "#fef3c7", "#dcfce7", "#fee2e2", "#dbeafe", "#e2e8f0"];
const kutu = (a: Nokta, b: Nokta) => ({ r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) });
const komsu = (liste: number[], deger: number, d: number) => {
  if (!liste.length) return deger;
  let i = liste.indexOf(deger);
  if (i < 0) { i = liste.findIndex((x) => x > deger); if (i < 0) i = liste.length - 1; }
  return liste[Math.max(0, Math.min(liste.length - 1, i + d))]!;
};

const YAZI_TIPLERI: Array<{ ad: string; css: string }> = [
  { ad: "Varsayılan", css: "" }, { ad: "Arial", css: "Arial, Helvetica, sans-serif" }, { ad: "Calibri", css: "Calibri, Carlito, sans-serif" },
  { ad: "Times New Roman", css: "'Times New Roman', Times, serif" }, { ad: "Georgia", css: "Georgia, serif" }, { ad: "Courier New", css: "'Courier New', monospace" }, { ad: "IBM Plex Mono", css: "'IBM Plex Mono', monospace" },
];
const PUNTOLAR = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28];
const VARSAYILAN_YUKSEKLIK = 20;
/** Excel'e yakın varsayılan sütun genişliği; eski boş sayfalarda kayıtlı 110 "varsayılan" sayılır. */
const VARSAYILAN_GENISLIK = 64;
const genislikOku = (g: number | undefined) => (g === undefined || g === 110 ? VARSAYILAN_GENISLIK : g);
const SATIR_NO_GENISLIK = 36;



export interface ElektronikTabloProps {
  yapitAd: string;
  /** Hazır maaş çalışması örneği (görünüm, gizli satır, KPI özellikleri yalnız bunda). */
  ornek: boolean;
  baslangic: () => Calisma;
  maasTablosu: boolean;
  onMaasToggle: (v: boolean) => void;
  onKaynaklar: (k: Kaynak[]) => void;
  aktif: boolean;
  /** Başka yapıttan (Python vb.) gelen tablolar: yeni sayfa olarak eklenir. */
  gelen: Kaynak[] | null;
  onGelenTuket: () => void;
}

export function ElektronikTablo({ yapitAd, ornek, baslangic, maasTablosu, onMaasToggle, onKaynaklar, aktif, gelen, onGelenTuket }: ElektronikTabloProps) {
  const [calisma, setCalisma] = useKalici<Calisma>("calisma", baslangic);
  const [gecmis, setGecmis] = useState<Calisma[]>([]);
  const [ileri, setIleri] = useState<Calisma[]>([]);
  const [sy, setSy] = useState(0);
  const [anchor, setAnchor] = useState<Nokta>({ r: 1, c: 4 });
  const [odak, setOdak] = useState<Nokta>({ r: 1, c: 4 });
  const [duzenle, setDuzenle] = useState<{ r: number; c: number; metin: string; kaynak: "hucre" | "bar" } | null>(null);
  const [gorunumler, setGorunumler] = useKalici<Gorunum[]>("gorunumler", GORUNUMLER);
  const [gorunumId, setGorunumId] = useState("tam");
  const [ara, setAra] = useState("");
  const [sutunMenu, setSutunMenu] = useState(false);
  const [surumler, setSurumler] = useKalici<Surum[]>("surumler", () => baslangicSurumleri(ornek));
  const [aktifSurum, setAktifSurum] = useKalici("aktifSurum", ornek ? "s3" : "s1");
  const [kirli, setKirli] = useState(false);
  const [sekme, setSekme] = useState("calisma");
  const [surumDialog, setSurumDialog] = useState(false);
  const [yeniAd, setYeniAd] = useState("");
  const [yeniNot, setYeniNot] = useState("");
  const [karsilastir, setKarsilastir] = useState<Surum | null>(null);
  const kap = useRef<HTMLDivElement>(null);
  const [alan, setAlan] = useState({ g: 0, y: 0 });
  useEffect(() => {
    const el = kap.current; if (!el) return;
    const ro = new ResizeObserver(() => setAlan({ g: el.clientWidth, y: el.clientHeight }));
    ro.observe(el); setAlan({ g: el.clientWidth, y: el.clientHeight });
    return () => ro.disconnect();
  });
  const suruk = useRef(false);
  const [tam, setTam] = useState(false);
  const [adKutusu, setAdKutusu] = useState<string | null>(null);
  const [adDialog, setAdDialog] = useState(false);
  const [yeniAdAd, setYeniAdAd] = useState("");
  const [yeniAdBasvuru, setYeniAdBasvuru] = useState("");
  const [menuSayfa, setMenuSayfa] = useState<number | null>(null);
  const [silOnay, setSilOnay] = useState(false);
  const [bulAc, setBulAc] = useState(false);
  const [bulMetin, setBulMetin] = useState("");
  const [degMetin, setDegMetin] = useState("");
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const [boyut, setBoyut] = useState<{ k: "c" | "r"; i: number; v: number } | null>(null);
  const surukBaslik = useRef<"c" | "r" | null>(null);

  const sayfa = calisma.sayfalar[sy]!;
  const nSatir = sayfa.ham.length;
  const nSutun = sayfa.ham[0]?.length ?? 0;
  const hesap = useMemo(() => new Hesaplayici(calisma), [calisma]);
  const gorunum = gorunumler.find((g) => g.id === gorunumId) ?? gorunumler[0]!;
  const maasSayfasi = sayfa.ad === "Maaslar";
  const A: Nokta = { r: Math.min(anchor.r, nSatir - 1), c: Math.min(anchor.c, nSutun - 1) };
  const O: Nokta = { r: Math.min(odak.r, nSatir - 1), c: Math.min(odak.c, nSutun - 1) };
  const secim = kutu(A, O);
  const cokluSecim = secim.r1 !== secim.r2 || secim.c1 !== secim.c2;
  const { birlesikHarita, birlesikKapali } = useMemo(() => {
    const h = new Map<string, Birlesik>(), k = new Set<string>();
    for (const b of sayfa.birlesik ?? []) {
      h.set(`${b.r}:${b.c}`, b);
      for (let r = b.r; r < b.r + b.rs; r++) for (let c = b.c; c < b.c + b.cs; c++) if (r !== b.r || c !== b.c) k.add(`${r}:${c}`);
    }
    return { birlesikHarita: h, birlesikKapali: k };
  }, [sayfa.birlesik]);

  const gizliSutunlar = maasSayfasi ? gorunum.gizliSutunlar : [];
  const sutunlar = useMemo(
    () => Array.from({ length: nSutun }, (_, c) => c).filter((c) => !gizliSutunlar.includes(c)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nSutun, gorunum, maasSayfasi],
  );
  const gizliSatirMi = (r: number) => maasSayfasi && r > 0 && String(sayfa.ham[r]?.[GIZLI_SUTUN] ?? "").trim().toLowerCase() === "evet";
  const toplamSatiri = (r: number) => String(sayfa.ham[r]?.[AD_SUTUN] ?? "").trim().toUpperCase() === "TOPLAM";

  const ogeler = useMemo<SatirOgesi[]>(() => {
    const out: SatirOgesi[] = [];
    let diger: { tur: "diger"; rs: number[] } | null = null;
    const q = ara.trim().toLocaleLowerCase("tr");
    for (let r = 0; r < nSatir; r++) {
      if (maasSayfasi && gorunum.gizliSatirlariSakla && gizliSatirMi(r)) {
        if (!diger) { diger = { tur: "diger", rs: [] }; out.push(diger); }
        diger.rs.push(r);
        continue;
      }
      if (q && r > 0 && !toplamSatiri(r)) {
        const eslesir = sayfa.ham[r]!.some((_, c) => bicimle(hesap.deger(sy, r, c), sayfa.stil[r]?.[c]?.bicim).toLocaleLowerCase("tr").includes(q));
        if (!eslesir) continue;
      }
      out.push({ tur: "satir", r });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calisma, sy, gorunum, ara, hesap]);
  const gorunenSatirlar = ogeler.flatMap((o) => (o.tur === "satir" ? [o.r] : []));

  const degistir = (fn: (c: Calisma) => void) => {
    setGecmis((g) => [...g.slice(-49), calisma]);
    setIleri([]);
    const y = structuredClone(calisma);
    fn(y);
    setCalisma(y);
    setKirli(true);
  };
  const geriAl = () => { const p = gecmis[gecmis.length - 1]; if (!p) return; setGecmis(gecmis.slice(0, -1)); setIleri((i) => [...i, calisma]); setCalisma(p); };
  const ileriAl = () => { const n = ileri[ileri.length - 1]; if (!n) return; setIleri(ileri.slice(0, -1)); setGecmis((g) => [...g, calisma]); setCalisma(n); };

  const aktifHam = sayfa.ham[A.r]?.[A.c] ?? "";
  const aktifStil = sayfa.stil[A.r]?.[A.c];
  const hucreYaz = (r: number, c: number, metin: string) => {
    if ((sayfa.ham[r]?.[c] ?? "") !== metin) degistir((y) => { y.sayfalar[sy]!.ham[r]![c] = metin; });
  };
  const tasi = (dr: number, dc: number, genislet: boolean, r0?: number, c0?: number) => {
    const taban = r0 !== undefined && c0 !== undefined ? { r: r0, c: c0 } : genislet ? O : A;
    const yeni = { r: komsu(gorunenSatirlar, taban.r, dr), c: komsu(sutunlar, taban.c, dc) };
    setOdak(yeni);
    if (!genislet) setAnchor(yeni);
  };
  const bitir = (sonraki?: "asagi" | "sag") => {
    if (!duzenle) return;
    const d = duzenle;
    hucreYaz(d.r, d.c, d.metin);
    setDuzenle(null);
    kap.current?.focus();
    if (sonraki === "asagi") tasi(1, 0, false, d.r, d.c);
    if (sonraki === "sag") tasi(0, 1, false, d.r, d.c);
  };
  const temizle = () => {
    degistir((y) => {
      for (let r = secim.r1; r <= secim.r2; r++) for (let c = secim.c1; c <= secim.c2; c++) {
        if (gorunenSatirlar.includes(r) && sutunlar.includes(c)) y.sayfalar[sy]!.ham[r]![c] = "";
      }
    });
  };
  const stilUygula = (p: Partial<Stil>) => {
    degistir((y) => { for (let r = secim.r1; r <= secim.r2; r++) for (let c = secim.c1; c <= secim.c2; c++) stilYaz(y, sy, r, c, p); });
  };
  const kopya = (): string => {
    const satirlar: string[] = [];
    for (let r = secim.r1; r <= secim.r2; r++) {
      if (!gorunenSatirlar.includes(r)) continue;
      const h: string[] = [];
      for (let c = secim.c1; c <= secim.c2; c++) if (sutunlar.includes(c)) h.push(bicimle(hesap.deger(sy, r, c), sayfa.stil[r]?.[c]?.bicim));
      satirlar.push(h.join("\t"));
    }
    return satirlar.join("\n");
  };
  const yapistir = async () => {
    let metin = "";
    try { metin = await navigator.clipboard.readText(); } catch { toast.error("Panoya erişilemedi"); return; }
    const satirlar = yapistirCoz(metin);
    if (!satirlar.length) return;
    degistir((y) => {
      blokYaz(y, sy, A.r, A.c, satirlar);
    });
    toast.success(`${satirlar.length} satır yapıştırıldı`);
  };
  const dosyaIceAktar = async () => {
    const d = await tabloDosyasiAl();
    if (!d) return;
    const bas = calisma.sayfalar.length;
    degistir((y) => d.sayfalar.forEach((x) => veriSayfasi(y, { ...x, ad: d.sayfalar.length > 1 ? x.ad : d.dosya.replace(/\.[^.]+$/, "") })));
    setSy(bas); setAnchor({ r: 0, c: 0 }); setOdak({ r: 0, c: 0 });
    toast.success(`${d.dosya}: ${d.sayfalar.length} sayfa eklendi.`);
  };
  useEffect(() => {
    if (!gelen?.length) return;
    const bas = calisma.sayfalar.length;
    degistir((y) => gelen.forEach((k) => {
      const mevcut = y.sayfalar.findIndex((x) => x.etiket === k.ad.slice(0, 24));
      if (mevcut >= 0) y.sayfalar.splice(mevcut, 1);
      veriSayfasi(y, k);
    }));
    setSy(Math.min(bas, calisma.sayfalar.length)); toast.success(`${gelen.length} tablo sayfa olarak eklendi.`);
    onGelenTuket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gelen]);
  const asagiDoldur = () => {
    if (secim.r1 === secim.r2) { toast.info("Aşağı doldurmak için birden fazla satır seçin (üst satır kaynak olur)."); return; }
    degistir((y) => asagiDoldurYaz(y, sy, secim.r1, secim.r2, secim.c1, secim.c2));
  };
  const satirEkleAt = (k: number) => {
    degistir((y) => satirEkleYaz(y, sy, k));
    setAnchor({ r: k, c: A.c }); setOdak({ r: k, c: A.c });
  };
  const satirEkle = () => satirEkleAt(secim.r2 + 1);
  const satirSil = () => {
    if (secim.r1 === 0) { toast.info("Başlık satırı silinemez."); return; }
    degistir((y) => { for (let r = secim.r2; r >= secim.r1; r--) satirSilYaz(y, sy, r); });
    const k = Math.max(1, secim.r1 - 1);
    setAnchor({ r: k, c: A.c }); setOdak({ r: k, c: A.c });
  };
  const sutunEkle = () => {
    degistir((y) => {
      const sh = y.sayfalar[sy]!;
      sh.ham.forEach((h, i) => h.push(i === 0 ? "Yeni sütun" : ""));
      sh.genislik.push(VARSAYILAN_GENISLIK);
      stilYaz(y, sy, 0, nSutun, { b: true, bg: "#e2e8f0" });
    });
  };
  const sutunKilit = () => { if (maasSayfasi) { toast.info("Örnek maaş sayfasında sütun düzeni sabit; yalnız sona sütun eklenebilir."); return true; } return false; };
  const sutunEkleAt = (k: number) => {
    if (sutunKilit()) return;
    degistir((y) => sutunEkleYaz(y, sy, k));
    setAnchor({ r: A.r, c: k }); setOdak({ r: A.r, c: k });
  };
  const sutunSil = () => {
    if (sutunKilit()) return;
    if (secim.c2 - secim.c1 + 1 >= nSutun) { toast.info("Tüm sütunlar silinemez."); return; }
    degistir((y) => { for (let k = secim.c2; k >= secim.c1; k--) sutunSilYaz(y, sy, k); });
    const k = Math.max(0, secim.c1 - 1);
    setAnchor({ r: A.r, c: k }); setOdak({ r: A.r, c: k });
  };
  /** Seçili satır bloğunu d (±1) satır kaydırır; formül başvuruları izler. */
  const satirTasi = (d: -1 | 1) => {
    const sh = sayfa;
    if (sh.birlesik?.length) { toast.info("Birleştirilmiş hücre varken satır taşınamaz; önce birleştirmeyi kaldırın."); return; }
    const o = d < 0 ? secim.r1 - 1 : secim.r2 + 1;
    if (o < 0 || o >= nSatir) { toast.info("Daha öteye taşınamaz."); return; }
    if (secim.r1 === 0 || o === 0) { toast.info("Başlık satırı taşınamaz."); return; }
    degistir((y) => {
      const t = y.sayfalar[sy]!;
      basvurulariDonustur(y, t.ad, (r) => (r >= secim.r1 && r <= secim.r2 ? r + d : r === o ? (d < 0 ? secim.r2 : secim.r1) : r), (c) => c);
      const [h] = t.ham.splice(o, 1); t.ham.splice(d < 0 ? secim.r2 : secim.r1, 0, h!);
      while (t.stil.length < nSatir) t.stil.push([]);
      const [st] = t.stil.splice(o, 1); t.stil.splice(d < 0 ? secim.r2 : secim.r1, 0, st ?? []);
      if (t.yukseklik) {
        const yk: Record<number, number> = {};
        for (const [a, v] of Object.entries(t.yukseklik)) { const r = Number(a); yk[r >= secim.r1 && r <= secim.r2 ? r + d : r === o ? (d < 0 ? secim.r2 : secim.r1) : r] = v; }
        t.yukseklik = yk;
      }
    });
    setAnchor({ r: A.r + d, c: A.c }); setOdak({ r: O.r + d, c: O.c });
  };
  const sutunTasi = (d: -1 | 1) => {
    if (sutunKilit()) return;
    if (sayfa.birlesik?.length) { toast.info("Birleştirilmiş hücre varken sütun taşınamaz; önce birleştirmeyi kaldırın."); return; }
    const o = d < 0 ? secim.c1 - 1 : secim.c2 + 1;
    if (o < 0 || o >= nSutun) { toast.info("Daha öteye taşınamaz."); return; }
    const hedef = d < 0 ? secim.c2 : secim.c1;
    degistir((y) => {
      const t = y.sayfalar[sy]!;
      basvurulariDonustur(y, t.ad, (r) => r, (c) => (c >= secim.c1 && c <= secim.c2 ? c + d : c === o ? hedef : c));
      t.ham.forEach((h) => { const [v] = h.splice(o, 1); h.splice(hedef, 0, v!); });
      t.stil.forEach((row) => { if (!row) return; while (row.length < nSutun) row.push(undefined); const [v] = row.splice(o, 1); row.splice(hedef, 0, v); });
      const [g] = t.genislik.splice(o, 1); t.genislik.splice(hedef, 0, g!);
    });
    setAnchor({ r: A.r, c: A.c + d }); setOdak({ r: O.r, c: O.c + d });
  };
  const birlestir = () => {
    if (!cokluSecim) { toast.info("Birleştirmek için birden çok hücre seçin."); return; }
    const dolu = (() => { let n = 0; for (let r = secim.r1; r <= secim.r2; r++) for (let c = secim.c1; c <= secim.c2; c++) if ((r !== secim.r1 || c !== secim.c1) && (sayfa.ham[r]?.[c] ?? "") !== "") n++; return n; })();
    degistir((y) => {
      const t = y.sayfalar[sy]!;
      const yeni: Birlesik = { r: secim.r1, c: secim.c1, rs: secim.r2 - secim.r1 + 1, cs: secim.c2 - secim.c1 + 1 };
      t.birlesik = (t.birlesik ?? []).filter((b) => b.r + b.rs - 1 < yeni.r || b.r > secim.r2 || b.c + b.cs - 1 < yeni.c || b.c > secim.c2);
      t.birlesik.push(yeni);
      for (let r = secim.r1; r <= secim.r2; r++) for (let c = secim.c1; c <= secim.c2; c++) if (r !== secim.r1 || c !== secim.c1) t.ham[r]![c] = "";
    });
    setOdak({ r: secim.r1, c: secim.c1 }); setAnchor({ r: secim.r1, c: secim.c1 });
    if (dolu) toast.info(`Sol üst hücre dışındaki ${dolu} dolu hücre temizlendi.`);
  };
  const birlesmeyiKaldir = () => {
    degistir((y) => {
      const t = y.sayfalar[sy]!;
      t.birlesik = (t.birlesik ?? []).filter((b) => !(b.r + b.rs - 1 >= secim.r1 && b.r <= secim.r2 && b.c + b.cs - 1 >= secim.c1 && b.c <= secim.c2));
    });
  };
  const biciminiTemizle = () => degistir((y) => { const t = y.sayfalar[sy]!; for (let r = secim.r1; r <= secim.r2; r++) for (let c = secim.c1; c <= secim.c2; c++) if (t.stil[r]) t.stil[r]![c] = undefined; });
  const boyutuSifirla = () => degistir((y) => {
    const t = y.sayfalar[sy]!;
    for (let c = secim.c1; c <= secim.c2; c++) t.genislik[c] = VARSAYILAN_GENISLIK;
    if (t.yukseklik) for (let r = secim.r1; r <= secim.r2; r++) delete t.yukseklik[r];
  });
  /** Sıralamada başlık satırı (0) dışında, aralığın kenarındaki TOPLAM / =TOPLA() satırları sabit kalır. */
  const siraSabitSatir = (r: number) => (sayfa.ham[r] ?? []).some((h) => { const t = String(h ?? "").trim(); return /^toplam$/i.test(t) || /^=\s*TOPLA\(/i.test(t); });
  const siraAraligi = (): [number, number] => {
    let lo = cokluSecim && secim.r2 > secim.r1 ? Math.max(1, secim.r1) : 1;
    let hi = cokluSecim && secim.r2 > secim.r1 ? secim.r2 : nSatir - 1;
    while (lo <= hi && siraSabitSatir(lo)) lo++;
    while (hi >= lo && siraSabitSatir(hi)) hi--;
    return [lo, hi];
  };
  const sirala = (artan: boolean) => {
    if (sayfa.birlesik?.length) { toast.info("Birleştirilmiş hücre varken sıralanamaz."); return; }
    const [lo, hi] = siraAraligi();
    if (hi <= lo) { toast.info("Sıralanacak satır yok."); return; }
    degistir((y) => satirlariSirala(y, sy, A.c, lo, hi, artan));
    toast.success(`${sutunAdi(A.c)} sütununa göre ${artan ? "A→Z" : "Z→A"} sıralandı (${hi - lo + 1} satır).`);
  };
  const otomatikToplam = () => {
    if (secim.r1 === secim.r2 && secim.c1 === secim.c2) { toast.info("Toplanacak aralığı seçin (örn. bir sütundaki sayılar)."); return; }
    degistir((y) => {
      const t = y.sayfalar[sy]!;
      const hedef = secim.r2 + 1;
      while (t.ham.length <= hedef) t.ham.push(Array.from({ length: nSutun }, () => ""));
      for (let c = secim.c1; c <= secim.c2; c++) t.ham[hedef]![c] = `=TOPLA(${adres(secim.r1, c)}:${adres(secim.r2, c)})`;
      for (let c = secim.c1; c <= secim.c2; c++) stilYaz(y, sy, hedef, c, { b: true });
    });
    toast.success("Toplam formülü seçimin altına yazıldı.");
  };
  const bulDegistir = () => {
    if (!bulMetin) return;
    let n = 0;
    degistir((y) => { n = bulDegistirYaz(y, sy, bulMetin, degMetin); });
    toast.success(`${n} hücrede değiştirildi.`);
    setBulAc(false);
  };
  const csvIndir = () => {
    const satirlar = sayfa.ham.map((_, r) => sayfa.ham[r]!.map((__, c) => { const v = hesap.deger(sy, r, c); return typeof v === "number" ? v : bicimle(v, sayfa.stil[r]?.[c]?.bicim); }));
    indir(`${yapitAd}-${sayfa.etiket}.csv`, csvMetni({ basliklar: satirlar[0]!.map(String), satirlar: satirlar.slice(1) }));
  };
  const birlesikMi = (sayfa.birlesik ?? []).some((b) => b.r + b.rs - 1 >= secim.r1 && b.r <= secim.r2 && b.c + b.cs - 1 >= secim.c1 && b.c <= secim.c2);
  const genislikC = (c: number) => (boyut?.k === "c" && boyut.i === c ? boyut.v : genislikOku(sayfa.genislik[c]));
  const yukseklikR = (r: number) => (boyut?.k === "r" && boyut.i === r ? boyut.v : sayfa.yukseklik?.[r] ?? VARSAYILAN_YUKSEKLIK);
  const boyutBasla = (e: MouseEvent, k: "c" | "r", i: number) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = k === "c" ? e.clientX : e.clientY;
    const v0 = k === "c" ? genislikOku(sayfa.genislik[i]) : (sayfa.yukseklik?.[i] ?? VARSAYILAN_YUKSEKLIK);
    let son = v0;
    const mv = (ev: globalThis.MouseEvent) => { son = Math.max(k === "c" ? 40 : 20, Math.round(v0 + (k === "c" ? ev.clientX : ev.clientY) - x0)); setBoyut({ k, i, v: son }); };
    const up = () => {
      window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up);
      setBoyut(null);
      if (son !== v0) degistir((y) => { const t = y.sayfalar[sy]!; if (k === "c") t.genislik[i] = son; else (t.yukseklik ??= {})[i] = son; });
    };
    window.addEventListener("mousemove", mv); window.addEventListener("mouseup", up);
  };
  const boyutSifirlaTek = (k: "c" | "r", i: number) => degistir((y) => { const t = y.sayfalar[sy]!; if (k === "c") t.genislik[i] = VARSAYILAN_GENISLIK; else if (t.yukseklik) delete t.yukseklik[i]; });
  const menuAc = (e: MouseEvent, tur: "hucre" | "satir" | "sutun", r: number, c: number) => {
    e.preventDefault(); e.stopPropagation();
    const iceride = r >= secim.r1 && r <= secim.r2 && c >= secim.c1 && c <= secim.c2;
    if (tur === "satir" && !(secim.c1 === 0 && secim.c2 === nSutun - 1 && r >= secim.r1 && r <= secim.r2)) { setAnchor({ r, c: 0 }); setOdak({ r, c: nSutun - 1 }); }
    else if (tur === "sutun" && !(secim.r1 === 0 && secim.r2 === nSatir - 1 && c >= secim.c1 && c <= secim.c2)) { setAnchor({ r: 0, c }); setOdak({ r: nSatir - 1, c }); }
    else if (tur === "hucre" && !iceride) { setAnchor({ r, c }); setOdak({ r, c }); }
    setCtx({ x: e.clientX, y: e.clientY });
    kap.current?.focus();
  };
  const gizleDegistir = () => {
    if (!maasSayfasi) return;
    const satirlar = gorunenSatirlar.filter((r) => r >= secim.r1 && r <= secim.r2 && r > 0 && !toplamSatiri(r));
    if (!satirlar.length) return;
    const hepsiGizli = satirlar.every((r) => gizliSatirMi(r));
    degistir((y) => { satirlar.forEach((r) => { y.sayfalar[sy]!.ham[r]![GIZLI_SUTUN] = hepsiGizli ? "" : "Evet"; }); });
    toast.success(hepsiGizli ? "Satırlar yönetim görünümünde tekrar görünür." : "Satırlar yönetim görünümünde gizlendi; ödeme ve toplamlara dahil kalır.");
  };
  const sayfayaGit = (i: number) => { setSy(i); setAnchor({ r: 0, c: 0 }); setOdak({ r: 0, c: 0 }); setDuzenle(null); setMenuSayfa(null); setSilOnay(false); };
  const sayfaEkle = () => {
    const yeniIndeks = calisma.sayfalar.length;
    degistir((y) => { bosSayfaEkle(y); });
    sayfayaGit(yeniIndeks);
  };
  const sayfaGuncelle = (i: number, p: { etiket?: string; renk?: string | null; ikon?: string | null }) => {
    degistir((y) => {
      const x = y.sayfalar[i]!;
      if (p.etiket !== undefined && p.etiket.trim()) x.etiket = p.etiket.trim();
      if (p.renk !== undefined) { if (p.renk) x.renk = p.renk; else delete x.renk; }
      if (p.ikon !== undefined) { if (p.ikon) x.ikon = p.ikon; else delete x.ikon; }
    });
  };
  const sayfaSil = (i: number) => {
    if (calisma.sayfalar.length <= 1) { toast.info("Son sayfa silinemez."); return; }
    const ad = calisma.sayfalar[i]!.etiket;
    degistir((y) => { y.sayfalar.splice(i, 1); });
    setSy(Math.max(0, i === sy ? i - 1 : i < sy ? sy - 1 : sy));
    setAnchor({ r: 0, c: 0 }); setOdak({ r: 0, c: 0 }); setDuzenle(null); setMenuSayfa(null); setSilOnay(false);
    toast.success(`"${ad}" sayfası silindi. Ona başvuran formüller #REF! verir; geri almak için Ctrl+Z.`);
  };

  const adEkle = (ad: string, basvuru: string) => {
    const h = adHatasi(calisma, ad);
    if (h) { toast.error(h); return false; }
    if (!basvuruCoz(calisma, basvuru)) { toast.error("Başvuru çözülemedi. Örn. Maaslar!E2:E25"); return false; }
    degistir((y) => { (y.adlar ??= []).push({ ad: ad.trim(), basvuru: basvuru.trim() }); });
    toast.success(`"${ad.trim()}" adı tanımlandı. Formüllerde =TOPLA(${ad.trim()}) gibi kullanın.`);
    return true;
  };
  const adSil = (ad: string) => degistir((y) => { y.adlar = (y.adlar ?? []).filter((x) => x.ad !== ad); });
  const kutuyaGit = (k: { sy: number; r1: number; c1: number; r2: number; c2: number }) => {
    if (k.sy !== sy) { setSy(k.sy); setDuzenle(null); }
    setAnchor({ r: k.r1, c: k.c1 });
    setOdak({ r: k.r2, c: k.c2 });
    kap.current?.focus();
  };
  const adKutusuOnay = (metin: string) => {
    const t = metin.trim();
    setAdKutusu(null);
    if (!t) return;
    const adli = (calisma.adlar ?? []).find((x) => x.ad.toLowerCase() === t.toLowerCase());
    const k = basvuruCoz(calisma, adli ? adli.basvuru : t, sy);
    if (k) { kutuyaGit(k); return; }
    if (!adHatasi(calisma, t)) { adEkle(t, basvuruYaz(calisma, { sy, ...secim })); return; }
    toast.error(adHatasi(calisma, t) ?? "Anlaşılmayan adres.");
  };

  const pivotEkle = () => {
    const kaynakSy = sayfa.pivot ? 0 : sy;
    const tanim = pivotOner(calisma, kaynakSy, !sayfa.pivot && cokluSecim && secim.r2 > secim.r1 ? basvuruYaz(calisma, { sy, ...secim }) : undefined);
    const ad = sonrakiAd(calisma, "Pivot");
    const yeniIndeks = calisma.sayfalar.length;
    degistir((y) => { y.sayfalar.push({ ad, etiket: ad, ham: [[""]], stil: [], genislik: [160], pivot: tanim, ikon: "pivot", renk: "mavi" }); });
    sayfayaGit(yeniIndeks);
    toast.success("Pivot sayfası eklendi. Alanları üstteki çubuktan değiştirin; kaynak değişince kendiliğinden güncellenir.");
  };
  const pivotGuncelle = (p: Partial<PivotTanim>) => degistir((y) => { const x = y.sayfalar[sy]!; if (x.pivot) x.pivot = { ...x.pivot, ...p }; });

  useEffect(() => {
    const bit = () => { suruk.current = false; surukBaslik.current = null; };
    window.addEventListener("mouseup", bit);
    return () => window.removeEventListener("mouseup", bit);
  }, []);
  useEffect(() => {
    if (!tam) return;
    const k = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]') && !(e.target instanceof HTMLInputElement) && !duzenle) setTam(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [tam, duzenle]);
  useEffect(() => {
    kap.current?.querySelector(`[data-hc="${odak.r}:${odak.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [odak]);

  const tus = (e: KeyboardEvent) => {
    if (duzenle) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;
    const kl = k.toLowerCase();
    if (k.startsWith("Arrow")) {
      e.preventDefault();
      tasi(k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0, k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0, e.shiftKey);
    } else if (k === "Tab") { e.preventDefault(); tasi(0, e.shiftKey ? -1 : 1, false); }
    else if (k === "Enter" || k === "F2") { e.preventDefault(); setDuzenle({ r: A.r, c: A.c, metin: aktifHam, kaynak: "hucre" }); }
    else if (k === "Delete" || k === "Backspace") { e.preventDefault(); temizle(); }
    else if (ctrl && kl === "c") { e.preventDefault(); void navigator.clipboard.writeText(kopya()); }
    else if (ctrl && kl === "x") { e.preventDefault(); void navigator.clipboard.writeText(kopya()); temizle(); }
    else if (ctrl && kl === "v") { e.preventDefault(); void yapistir(); }
    else if (ctrl && kl === "z") { e.preventDefault(); if (e.shiftKey) ileriAl(); else geriAl(); }
    else if (ctrl && kl === "y") { e.preventDefault(); ileriAl(); }
    else if (ctrl && kl === "b") { e.preventDefault(); stilUygula({ b: !aktifStil?.b }); }
    else if (ctrl && kl === "d") { e.preventDefault(); asagiDoldur(); }
    else if (ctrl && kl === "a") { e.preventDefault(); setAnchor({ r: 0, c: 0 }); setOdak({ r: nSatir - 1, c: nSutun - 1 }); }
    else if (k === "Escape") { setOdak(A); }
    else if (k.length === 1 && !ctrl && !e.altKey) { e.preventDefault(); setDuzenle({ r: A.r, c: A.c, metin: k, kaynak: "hucre" }); }
  };

  const hucreBas = (e: MouseEvent, r: number, c: number) => {
    if (duzenle?.metin.startsWith("=") && /[=+\-*/(;,^&<>:]\s*$/.test(duzenle.metin)) {
      e.preventDefault();
      setDuzenle({ ...duzenle, metin: duzenle.metin + adres(r, c) });
      return;
    }
    if (e.shiftKey) setOdak({ r, c });
    else { setAnchor({ r, c }); setOdak({ r, c }); }
    suruk.current = true;
  };

  const ozet = useMemo(() => {
    if (!cokluSecim) return null;
    let toplam = 0, say = 0, dolu = 0;
    for (let r = secim.r1; r <= secim.r2; r++) {
      if (!gorunenSatirlar.includes(r)) continue;
      for (let c = secim.c1; c <= secim.c2; c++) {
        if (!sutunlar.includes(c)) continue;
        const v = hesap.deger(sy, r, c);
        if (v !== null && v !== "") dolu++;
        if (typeof v === "number") { toplam += v; say++; }
      }
    }
    return { toplam, say, dolu, ort: say ? toplam / say : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cokluSecim, secim.r1, secim.r2, secim.c1, secim.c2, hesap, sy, ara, gorunum]);

  const surumKaydet = () => {
    const id = `s${Date.now()}`;
    const n = surumler.length + 1;
    setSurumler((l) => [
      { id, ad: yeniAd.trim() || `v${n} · Yeni sürüm`, tarih: `20.12.2026 ${new Date().toTimeString().slice(0, 5)}`, yazar: "Kullanıcı A", not: yeniNot.trim() || "—", etiket: "Aktif", anlik: structuredClone(calisma) },
      ...l.map((s) => (s.etiket === "Aktif" ? { ...s, etiket: "Arşiv" as const } : s)),
    ]);
    setAktifSurum(id);
    setKirli(false);
    setSurumDialog(false);
    setYeniAd("");
    setYeniNot("");
    toast.success("Sürüm kaydedildi (yalnız bellekte; önizleme).");
  };
  const geriYukle = (s: Surum) => {
    setGecmis((g) => [...g.slice(-49), calisma]);
    setIleri([]);
    setCalisma(structuredClone(s.anlik));
    setAktifSurum(s.id);
    setKirli(false);
    toast.success(`"${s.ad}" çalışma kopyasına yüklendi.`);
  };

  const baglam = useMemo(
    () => ({ adlar: calisma.adlar ?? [], sayfalar: calisma.sayfalar.map((x) => ({ ad: x.ad, etiket: x.etiket })) }),
    [calisma],
  );
  const onizleme = useMemo(() => {
    if (!duzenle || !duzenle.metin.startsWith("=")) return null;
    const y = structuredClone(calisma);
    const h = y.sayfalar[sy]?.ham[duzenle.r];
    if (!h) return null;
    h[duzenle.c] = duzenle.metin;
    return bicimle(new Hesaplayici(y).deger(sy, duzenle.r, duzenle.c), sayfa.stil[duzenle.r]?.[duzenle.c]?.bicim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duzenle, calisma, sy]);
  const secimBasvuru = basvuruYaz(calisma, { sy, ...secim });
  const adliAralikAdi = (calisma.adlar ?? []).find((a) => a.basvuru.replace(/\$/g, "") === secimBasvuru)?.ad;
  const pivotSonuc = useMemo(
    () => (sayfa.pivot ? pivotHesapla(calisma, hesap, sayfa.pivot, GIZLI_SUTUN) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calisma, hesap, sy],
  );

  const gizliSayisi = sayfa.ham.filter((_, r) => gizliSatirMi(r)).length;
  const maaslar = calisma.sayfalar[0]!;
  const toplamOdenecek = ornek ? hesap.deger(0, maaslar.ham.length - 1, 8) : null;
  const gizliToplam = ornek && calisma.sayfalar[1] ? hesap.deger(1, 8, 1) : null;
  useEffect(() => {
    onKaynaklar(tabloKaynaklari(yapitAd, calisma, hesap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hesap, yapitAd]);
  const para = (v: Deger) => bicimle(v, "tl");
  const aktifSurumAd = surumler.find((s) => s.id === aktifSurum)?.ad ?? "—";
  const arac = "flex h-8 items-center gap-1.5 rounded-md border bg-card px-2 text-xs transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40";
  const nd = (e: MouseEvent) => e.preventDefault();
  const siralaCoklu = (d: SiraDuzeyi[]) => {
    if (sayfa.birlesik?.length) { toast.info("Birleştirilmiş hücre varken sıralanamaz."); return; }
    const [lo, hi] = siraAraligi();
    if (hi <= lo) { toast.info("Sıralanacak satır yok."); return; }
    degistir((y) => satirlariCokluSirala(y, sy, lo, hi, d));
    toast.success(`${d.length} düzeyli sıralama uygulandı (${hi - lo + 1} satır).`);
  };
  const alanIci = useContext(AlanIciBaglami);
  const panel = useSagPanel(alanIci ? "maas-tablo-alan" : "maas-tablo", "bicim", alanIci);
  const [kpiAcik, setKpiAcik] = useState(() => { try { return localStorage.getItem("kpi:maas-tablo") !== "0"; } catch { return true; } });
  const seritDugme = "flex h-6 min-w-6 items-center justify-center rounded border border-transparent text-xs hover:bg-accent";
  const sutunMenuOge = maasSayfasi ? (
              <div className="relative">
                <button type="button" className={arac} onClick={() => setSutunMenu((a) => !a)} title="Görünümde gösterilecek sütunlar"><Columns3 className="size-3.5" /></button>
                {sutunMenu && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setSutunMenu(false)} />
                    <div className="absolute top-9 left-0 z-40 w-64 rounded-lg border bg-popover p-2 text-xs shadow-lg">
                      <div className="mb-1 px-1 font-medium">“{gorunum.ad}” görünümünde göster</div>
                      <div className="max-h-64 overflow-auto">
                        {BASLIKLAR.map((b, c) => (
                          <label key={c} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-accent">
                            <input
                              type="checkbox"
                              checked={!gorunum.gizliSutunlar.includes(c)}
                              onChange={(e) => setGorunumler((l) => l.map((g) => (g.id === gorunum.id ? { ...g, gizliSutunlar: e.target.checked ? g.gizliSutunlar.filter((x) => x !== c) : [...g.gizliSutunlar, c] } : g)))}
                            />
                            <span className="truncate">{sutunAdi(c)} · {b}</span>
                          </label>
                        ))}
                      </div>
                      <label className="mt-1 flex items-center gap-2 border-t px-1 pt-2">
                        <input
                          type="checkbox"
                          checked={gorunum.gizliSatirlariSakla}
                          onChange={(e) => setGorunumler((l) => l.map((g) => (g.id === gorunum.id ? { ...g, gizliSatirlariSakla: e.target.checked } : g)))}
                        />
                        Gizli işaretli satırları “Diğer” satırında birleştir
                      </label>
                    </div>
                  </>
                )}
              </div>
  ) : null;
  const panelProp: MaasPanelProp = {
    stil: aktifStil, stilUygula, sutunlar: Array.from({ length: nSutun }, (_, c) => { const b = hesap.deger(sy, 0, c); return `${sutunAdi(c)}${b ? ` · ${String(b)}` : ""}`; }), seciliSutun: A.c, siralaCoklu,
    hucre: { adres: cokluSecim ? `${adres(secim.r1, secim.c1)}:${adres(secim.r2, secim.c2)}` : adres(A.r, A.c), deger: String(aktifHam ?? ""), adet: (secim.r2 - secim.r1 + 1) * (secim.c2 - secim.c1 + 1), toplam: ozet && ozet.say > 0 ? bicimle(ozet.toplam, "sayi") : null },
    surum: { sayi: surumler.length, ad: aktifSurumAd, kirli, kaydet: () => setSurumDialog(true), ac: () => setSekme("surumler") },
    aktar: { ice: () => void dosyaIceAktar(), yapistir: () => void yapistir(), disa: csvIndir },
  };
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      { ad: "Geri al", ogeler: [{ id: "gal", ad: "Geri al (Ctrl+Z)", ikon: Undo2, onClick: geriAl, devreDisi: !gecmis.length }, { id: "ial", ad: "İleri al (Ctrl+Y)", ikon: Redo2, onClick: ileriAl, devreDisi: !ileri.length }, { id: "yap", ad: "Yapıştır (Ctrl+V)", ikon: ClipboardPaste, onClick: () => void yapistir() }] },
      { ad: "Yazı tipi", ogeler: [{ id: "b", ad: "Kalın (Ctrl+B)", ikon: Bold, secili: !!aktifStil?.b, onClick: () => stilUygula({ b: !aktifStil?.b }) }, { id: "i", ad: "İtalik", ikon: Italic, secili: !!aktifStil?.i, onClick: () => stilUygula({ i: !aktifStil?.i }) }, { id: "renk", ad: "Renk ve dolgu (sağ panel)", ikon: Palette, onClick: () => panel.ac("bicim") }] },
      { ad: "Hizalama", ogeler: [{ id: "hs", ad: "Sola yasla", ikon: AlignLeft, secili: aktifStil?.h === "sol", onClick: () => stilUygula({ h: aktifStil?.h === "sol" ? undefined : "sol" }) }, { id: "ho", ad: "Ortala", ikon: AlignCenter, secili: aktifStil?.h === "orta", onClick: () => stilUygula({ h: aktifStil?.h === "orta" ? undefined : "orta" }) }, { id: "hg", ad: "Sağa yasla", ikon: AlignRight, secili: aktifStil?.h === "sag", onClick: () => stilUygula({ h: aktifStil?.h === "sag" ? undefined : "sag" }) }, { id: "bir", ad: birlesikMi ? "Birleştirmeyi kaldır" : "Hücreleri birleştir", ikon: birlesikMi ? Split : Merge, secili: birlesikMi, onClick: birlesikMi ? birlesmeyiKaldir : birlestir }] },
      { ad: "Sayı", ogeler: [{ id: "say", ad: "Sayı biçimi", ozel: <select value={aktifStil?.bicim ?? "genel"} onChange={(e) => stilUygula({ bicim: e.target.value as Bicim })} className="h-6 rounded border bg-card px-1 text-xs" title="Sayı biçimi"><option value="genel">Genel</option><option value="tl">₺ Para</option><option value="sayi">Sayı (0,00)</option><option value="yuzde">Yüzde</option></select> }] },
      { ad: "Hücreler", ogeler: [{ id: "se", ad: "Satır ekle", ikon: Rows3, onClick: satirEkle }, { id: "ss", ad: "Satır sil", ikon: Trash2, onClick: satirSil }, { id: "ce", ad: "Sütun ekle (sona)", ikon: Columns3, onClick: sutunEkle }, { id: "cs", ad: "Sütun sil", ikon: X, onClick: sutunSil }] },
      { ad: "Düzenleme", ogeler: [{ id: "top", ad: "Otomatik toplam", ikon: Sigma, onClick: otomatikToplam }, { id: "dol", ad: "Aşağı doldur (Ctrl+D)", ikon: Layers, onClick: asagiDoldur }, { id: "az", ad: "A→Z sırala", ikon: ArrowDownAZ, onClick: () => sirala(true) }, { id: "za", ad: "Z→A sırala", ikon: ArrowUpZA, onClick: () => sirala(false) }, { id: "bul", ad: "Bul ve değiştir", ikon: Replace, onClick: () => setBulAc(true) }] },
    ] },
    { id: "veri", ad: "Veri", gruplar: [
      { ad: "Aktar", ogeler: [{ id: "ice", ad: "xlsx / csv içe aktar", ikon: FileSpreadsheet, onClick: () => void dosyaIceAktar() }, { id: "yap2", ad: "Excel'den yapıştır", ikon: ClipboardPaste, onClick: () => void yapistir() }, { id: "disa", ad: "CSV / Excel'e aktar", ikon: Download, onClick: csvIndir }] },
      { ad: "Sırala", ogeler: [{ id: "az2", ad: "A→Z", ikon: ArrowDownAZ, onClick: () => sirala(true) }, { id: "za2", ad: "Z→A", ikon: ArrowUpZA, onClick: () => sirala(false) }, { id: "ozs", ad: "Özel sırala (çok düzey, özel liste)", ikon: ArrowDownAZ, onClick: () => panel.ac("sirala") }] },
      { ad: "Araçlar", ogeler: [{ id: "ad", ad: "Adlandırılmış aralıklar", ikon: Tag, onClick: () => { setYeniAdBasvuru(secimBasvuru); setAdDialog(true); } }, { id: "piv", ad: "Pivot tablo ekle", ikon: Table2, onClick: pivotEkle }] },
    ] },
    { id: "gorunum", ad: "Görünüm", gruplar: [
      { ad: "Görünüm", ogeler: [{ id: "gor", ad: "Görünüm", ozel: <select value={gorunumId} onChange={(e) => setGorunumId(e.target.value)} className="h-6 rounded border bg-card px-1 text-xs" title="Görünüm">{gorunumler.map((g) => <option key={g.id} value={g.id}>Görünüm: {g.ad}</option>)}</select> }, ...(sutunMenuOge ? [{ id: "sut", ad: "Sütunlar", ozel: sutunMenuOge }] : []), ...(maasSayfasi ? [{ id: "giz", ad: "Yönetimde gizle / göster", ikon: gizliSatirMi(A.r) ? Eye : EyeOff, onClick: gizleDegistir }] : [])] },
      { ad: "Ara", ogeler: [{ id: "ara", ad: "Satırlarda ara", ozel: <AramaIkonu yerTutucu="Satırlarda ara" deger={ara} degisti={setAra} /> }] },
      { ad: "Pencere", ogeler: [{ id: "pan", ad: "Sağ panel (Ctrl+J)", ikon: Columns3, secili: panel.acik, onClick: panel.degistir }, { id: "tam", ad: "Tam sayfa", ikon: Maximize2, onClick: () => setTam(true) }] },
    ] },
    { id: "maas", ad: "Maaş", gruplar: [
      { ad: "Maaş tablosu", ogeler: [{ id: "mt", ad: "Maaş tablosu olarak işaretle", ikon: Wallet, secili: maasTablosu, onClick: () => onMaasToggle(!maasTablosu) }, ...(ornek ? [{ id: "bg", ad: "Bordrodan getir", ikon: Banknote, onClick: () => onizlemeUyarisi("Bordrodan getir") }, { id: "ml", ad: "Maaş Listesi'ne aktar", ikon: Share2, onClick: () => onizlemeUyarisi("Maaş Listesi'ne aktar") }] : [])] },
      { ad: "Sürümler", ogeler: [{ id: "sk", ad: "Sürüm kaydet", ikon: History, onClick: () => setSurumDialog(true) }, { id: "sl", ad: `Sürümler (${surumler.length})`, ikon: Layers, secili: sekme === "surumler", onClick: () => setSekme(sekme === "surumler" ? "calisma" : "surumler") }] },
    ] },
  ];

  // Ekranı dolduran boş (yalnız görünüm) sütun/satırlar: kayıtlı veriye dokunmaz.
  const dolguC = Math.max(0, Math.ceil((alan.g - SATIR_NO_GENISLIK - sutunlar.reduce((t, c) => t + genislikC(c), 0)) / VARSAYILAN_GENISLIK));
  const dolguR = Math.max(0, Math.ceil((alan.y - 24 - ogeler.reduce((t, o) => t + (o.tur === "satir" ? yukseklikR(o.r) : VARSAYILAN_YUKSEKLIK), 0)) / VARSAYILAN_YUKSEKLIK));
  const hucre = (r: number, c: number) => {
    const ham = sayfa.ham[r]?.[c] ?? "";
    const v = hesap.deger(sy, r, c);
    const st = sayfa.stil[r]?.[c];
    const secili = r >= secim.r1 && r <= secim.r2 && c >= secim.c1 && c <= secim.c2;
    const aktif = r === A.r && c === A.c;
    const duzenleniyor = duzenle?.kaynak === "hucre" && duzenle.r === r && duzenle.c === c;
    const sagaYasla = typeof v === "number";
    const hiza = st?.h === "orta" ? "center" : st?.h === "sag" ? "right" : st?.h === "sol" ? "left" : sagaYasla ? "right" : typeof v === "boolean" || isHata(v) ? "center" : undefined;
    const bl = birlesikHarita.get(`${r}:${c}`);
    if (birlesikKapali.has(`${r}:${c}`)) return null;
    const rowSpan = bl ? gorunenSatirlar.filter((x) => x >= bl.r && x < bl.r + bl.rs).length || 1 : undefined;
    const colSpan = bl ? sutunlar.filter((x) => x >= bl.c && x < bl.c + bl.cs).length || 1 : undefined;
    return (
      <td
        key={c}
        data-hc={`${r}:${c}`}
        rowSpan={rowSpan}
        colSpan={colSpan}
        onContextMenu={(e) => menuAc(e, "hucre", r, c)}
        onMouseDown={(e) => hucreBas(e, r, c)}
        onMouseEnter={() => { if (suruk.current) setOdak({ r, c }); }}
        onDoubleClick={() => setDuzenle({ r, c, metin: ham, kaynak: "hucre" })}
        title={isHata(v) ? v : ham.startsWith("=") ? ham : undefined}
        style={{ background: st?.bg, color: st?.fg ?? (st?.bg ? "#0f172a" : undefined), fontWeight: st?.b ? 700 : undefined, fontStyle: st?.i ? "italic" : undefined, fontFamily: st?.f || undefined, fontSize: st?.pt ? `${st.pt}px` : undefined, textAlign: hiza, height: yukseklikR(r) }}
        className={cn("relative scroll-mt-8 scroll-ml-12 overflow-hidden border-r border-b px-1 text-ellipsis whitespace-nowrap tabular", aktif && "outline-2 -outline-offset-2 outline-primary", isHata(v) && "text-destructive")}
      >
        {secili && !aktif && cokluSecim && <span className="pointer-events-none absolute inset-0 bg-primary/15" />}
        {duzenleniyor && duzenle ? (
          <FormulGirdisi
            autoFocus
            deger={duzenle.metin}
            onChange={(v) => setDuzenle({ ...duzenle, metin: v })}
            baglam={baglam}
            onizleme={onizleme}
            onBlur={() => bitir()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") { e.preventDefault(); bitir("asagi"); }
              else if (e.key === "Tab") { e.preventDefault(); bitir("sag"); }
              else if (e.key === "Escape") { setDuzenle(null); kap.current?.focus(); }
            }}
            className="absolute inset-0 z-20 w-full bg-background px-1 text-xs text-foreground outline-2 outline-primary"
          />
        ) : bicimle(v, st?.bicim)}
      </td>
    );
  };

  return (
    <div className={cn("flex-col", aktif ? "flex" : "hidden", tam ? "fixed inset-0 z-40 gap-2 bg-background p-3" : "h-full gap-2")}>
      {tam ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <FileSpreadsheet className="size-4 text-primary" />
          <span className="font-mono text-sm font-medium">{yapitAd}</span>
          <span className="mx-1 h-4 w-px bg-border" />
          {ornek && <span className="rounded-md border bg-card px-2 py-0.5 tabular">Ödenecek <b>{para(toplamOdenecek)}</b></span>}
          {ornek && <span className="rounded-md border bg-card px-2 py-0.5 tabular">Gizli <b>{para(gizliToplam)}</b> · {gizliSayisi}</span>}
          <span className="rounded-md border bg-card px-2 py-0.5">{aktifSurumAd.split(" · ")[0]}{kirli ? " · kaydedilmedi" : ""}</span>
          <span className="rounded-md border bg-card px-2 py-0.5">{gorunum.ad}</span>
          <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => setTam(false)} title="Tam sayfadan çık (Esc)"><Minimize2 className="size-3.5" /> Tam sayfadan çık</Button>
        </div>
      ) : (
        <Serit anahtar={alanIci ? "maas-tablo-alan" : "maas-tablo"} sekmeler={seritSekmeleri} sag={<><button type="button" className={cn(seritDugme, "gap-1 px-1.5")} onClick={() => setTam(true)} title="Tam sayfa (Esc ile çık)"><Maximize2 className="size-3.5" /></button><PanelDugmesi panel={panel} /></>} />
      )}

      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className={cn("w-fit", !ornek && "hidden")}>
          <TabsTrigger value="calisma">Çalışma Alanı</TabsTrigger>
          <TabsTrigger value="surumler">Sürümler ({surumler.length})</TabsTrigger>
          {ornek && <TabsTrigger value="gorunumler">Görünümler & Paylaşım</TabsTrigger>}
          {ornek && <TabsTrigger value="kurallar">Kurallar & Açık Noktalar</TabsTrigger>}
        </TabsList>

        {/* ---------- ÇALIŞMA ALANI ---------- */}
        <TabsContent value="calisma" className="flex min-h-0 flex-1 flex-col gap-2 data-[state=inactive]:hidden">
          {!(tam || !ornek) && (
            <div className="flex items-center gap-4 rounded-lg border bg-card px-3 py-1 text-xs">
              {kpiAcik ? (
                <>
                  <span><span className="text-muted-foreground">Ödenecek </span><b className="tabular">{para(toplamOdenecek)}</b></span>
                  <span title="Yönetime gizli satırlar yine ödenir"><span className="text-muted-foreground">Gizli </span><b className="tabular text-amber-700">{para(gizliToplam)}</b> <span className="text-muted-foreground">({gizliSayisi} satır)</span></span>
                  <span><span className="text-muted-foreground">Sürüm </span><b className={kirli ? "text-amber-700" : ""}>{aktifSurumAd.split(" · ")[0] ?? "—"}</b>{kirli && <span className="text-muted-foreground"> · kaydedilmemiş</span>}</span>
                  <span className="truncate"><span className="text-muted-foreground">Görünüm </span><b>{gorunum.ad}</b></span>
                </>
              ) : <span className="text-muted-foreground">Özet gizli</span>}
              <span className="flex-1" />
              <button type="button" onClick={() => setKpiAcik((x) => { try { localStorage.setItem("kpi:maas-tablo", x ? "0" : "1"); } catch { /* yok say */ } return !x; })} className="rounded px-1 text-muted-foreground hover:bg-accent" title={kpiAcik ? "Özeti gizle" : "Özeti göster"} aria-label="Özeti aç/kapat">{kpiAcik ? "▴" : "▾"}</button>
            </div>
          )}

          <PanelKabuk panel={panel} sekmeler={maasPanelSekmeleri(panelProp)} baglam={<span className="font-mono">{adres(A.r, A.c)}</span>} className={sayfa.pivot ? "hidden" : undefined}>
          {/* formül çubuğu */}
          {!sayfa.pivot && (
            <div className="flex items-center gap-2 rounded-lg border bg-card px-2 py-1">
              <input
                value={adKutusu ?? adliAralikAdi ?? (cokluSecim ? `${adres(secim.r1, secim.c1)}:${adres(secim.r2, secim.c2)}` : adres(A.r, A.c))}
                onFocus={(e) => { setAdKutusu(e.currentTarget.value); e.currentTarget.select(); }}
                onChange={(e) => setAdKutusu(e.target.value)}
                onBlur={() => setAdKutusu(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); adKutusuOnay(adKutusu ?? ""); }
                  else if (e.key === "Escape") { setAdKutusu(null); kap.current?.focus(); }
                }}
                title="Ad kutusu: adres (B2:C9), adlandırılmış aralık adı yazıp Enter ile git; seçili aralık için yeni ad yazıp Enter ile tanımla"
                className="h-8 w-28 shrink-0 rounded-md border bg-muted/50 px-2 text-center font-mono text-xs font-medium tabular"
                aria-label="Ad kutusu"
              />
              <span className="text-xs font-semibold text-muted-foreground italic">fx</span>
              <FormulGirdisi
                deger={duzenle ? duzenle.metin : aktifHam}
                onChange={(v) => setDuzenle({ r: A.r, c: A.c, metin: v, kaynak: "bar" })}
                baglam={baglam}
                onizleme={duzenle?.kaynak === "bar" ? onizleme : null}
                ipucuYonu="alt"
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); bitir("asagi"); }
                  else if (e.key === "Escape") { setDuzenle(null); kap.current?.focus(); }
                }}
                onBlur={() => { if (duzenle?.kaynak === "bar") bitir(); }}
                placeholder='Değer ya da formül: =TOPLA(E2:E25)  ·  =EĞER(I2>50000;"Yüksek";"Normal")  ·  yazarken işlev önerisi çıkar'
                className="h-8 min-w-0 flex-1 rounded-md border bg-[var(--ed-inset)] px-2 font-mono text-xs"
                aria-label="Formül çubuğu"
              />
            </div>
          )}

          {/* ızgara */}
          {!sayfa.pivot && <div ref={kap} tabIndex={0} onKeyDown={tus} className="min-h-0 flex-1 overflow-auto rounded-md border bg-card outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            <table className="border-separate border-spacing-0 text-xs" style={{ tableLayout: "fixed", width: SATIR_NO_GENISLIK + sutunlar.reduce((t, c) => t + genislikC(c), 0) + dolguC * VARSAYILAN_GENISLIK }}>
              <colgroup>
                <col style={{ width: SATIR_NO_GENISLIK }} />
                {sutunlar.map((c) => <col key={c} style={{ width: genislikC(c) }} />)}
                {Array.from({ length: dolguC }, (_, i) => <col key={`d${i}`} style={{ width: VARSAYILAN_GENISLIK }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-30 h-6 border-r border-b bg-muted" onClick={() => { setAnchor({ r: 0, c: 0 }); setOdak({ r: nSatir - 1, c: nSutun - 1 }); }} />
                  {sutunlar.map((c) => (
                    <th
                      key={c}
                      onMouseDown={(e) => { if (e.button !== 0) return; if (e.shiftKey) setOdak({ r: nSatir - 1, c }); else { setAnchor({ r: 0, c }); setOdak({ r: nSatir - 1, c }); } surukBaslik.current = "c"; }}
                      onMouseEnter={() => { if (surukBaslik.current === "c") setOdak({ r: nSatir - 1, c }); }}
                      onContextMenu={(e) => menuAc(e, "sutun", 0, c)}
                      className={cn("sticky top-0 z-20 h-6 cursor-pointer border-r border-b bg-muted px-1 text-[11px] font-medium text-muted-foreground select-none", c >= secim.c1 && c <= secim.c2 && "bg-primary/15 text-foreground")}
                    >
                      {sutunAdi(c)}
                      <span onMouseDown={(e) => boyutBasla(e, "c", c)} onDoubleClick={() => boyutSifirlaTek("c", c)} title="Sürükle: genişlik · çift tık: sıfırla" className="absolute top-0 right-0 z-30 h-full w-1.5 cursor-col-resize hover:bg-primary/60" />
                    </th>
                  ))}
                  {Array.from({ length: dolguC }, (_, i) => <th key={`d${i}`} className="sticky top-0 z-20 h-6 border-r border-b bg-muted px-1 text-[11px] font-medium text-muted-foreground select-none">{sutunAdi(nSutun + i)}</th>)}
                </tr>
              </thead>
              <tbody>
                {ogeler.map((o) => {
                  if (o.tur === "satir") {
                    const r = o.r;
                    return (
                      <tr key={r} style={{ height: yukseklikR(r) }}>
                        <th
                          onMouseDown={(e) => { if (e.button !== 0) return; if (e.shiftKey) setOdak({ r, c: nSutun - 1 }); else { setAnchor({ r, c: 0 }); setOdak({ r, c: nSutun - 1 }); } surukBaslik.current = "r"; }}
                          onMouseEnter={() => { if (surukBaslik.current === "r") setOdak({ r, c: nSutun - 1 }); }}
                          onContextMenu={(e) => menuAc(e, "satir", r, 0)}
                          className={cn("sticky left-0 z-10 cursor-pointer border-r border-b bg-muted px-1 text-center text-[11px] font-medium text-muted-foreground select-none", r >= secim.r1 && r <= secim.r2 && "bg-primary/15 text-foreground")}
                        >
                          {gizliSatirMi(r) && <EyeOff className="mr-0.5 inline size-2.5 text-amber-600" />}{r + 1}
                          <span onMouseDown={(e) => boyutBasla(e, "r", r)} onDoubleClick={() => boyutSifirlaTek("r", r)} title="Sürükle: yükseklik · çift tık: sıfırla" className="absolute bottom-0 left-0 z-30 h-1.5 w-full cursor-row-resize hover:bg-primary/60" />
                        </th>
                        {sutunlar.map((c) => hucre(r, c))}
                        {Array.from({ length: dolguC }, (_, i) => <td key={`d${i}`} className="border-r border-b" />)}
                      </tr>
                    );
                  }
                  const ilk = o.rs[0]!;
                  return (
                    <tr key={`diger-${ilk}`} className="bg-muted/40 italic">
                      <th className="sticky left-0 z-10 border-r border-b bg-muted px-1 text-center text-[11px] text-muted-foreground"><EyeOff className="inline size-3" /></th>
                      {sutunlar.map((c) => {
                        const st = sayfa.stil[ilk]?.[c];
                        const sayisal = o.rs.map((r) => hesap.deger(sy, r, c)).filter((v): v is number => typeof v === "number");
                        const topla = sayisal.length === o.rs.length && (st?.bicim === "tl" || st?.bicim === "sayi");
                        return (
                          <td key={c} className={cn("h-5 overflow-hidden border-r border-b px-1 text-ellipsis whitespace-nowrap tabular", topla && "text-right font-medium")}>
                            {c === AD_SUTUN ? `Diğer personel (${o.rs.length} kişi)` : topla ? bicimle(sayisal.reduce((t, x) => t + x, 0), st?.bicim) : ""}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {Array.from({ length: dolguR }, (_, j) => (
                  <tr key={`dr${j}`} style={{ height: VARSAYILAN_YUKSEKLIK }}>
                    <th className="sticky left-0 z-10 border-r border-b bg-muted px-1 text-center text-[11px] font-medium text-muted-foreground select-none">{nSatir + j + 1}</th>
                    {Array.from({ length: sutunlar.length + dolguC }, (_, i) => <td key={i} className="border-r border-b" />)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
          </PanelKabuk>
          {ctx && !sayfa.pivot && (() => {
            const oge = (ad: string, I: LucideIcon, fn: () => void, devre = false, ek?: string) => (
              <button key={ad} type="button" disabled={devre} onClick={() => { setCtx(null); fn(); }} className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-accent disabled:pointer-events-none disabled:opacity-40"><I className="size-3.5 text-muted-foreground" />{ad}{ek && <span className="ml-auto text-[10px] text-muted-foreground">{ek}</span>}</button>
            );
            const ayrac = (k: string) => <div key={k} className="my-1 h-px bg-border" />;
            const nS = secim.r2 - secim.r1 + 1, nC = secim.c2 - secim.c1 + 1;
            return (
              <>
                <div className="fixed inset-0 z-[60]" onMouseDown={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null); }} />
                <div className="fixed z-[61] w-60 rounded-md border bg-popover p-1 text-xs shadow-lg" style={{ left: Math.min(ctx.x, window.innerWidth - 250), top: Math.max(8, Math.min(ctx.y, window.innerHeight - 500)) }}>
                  {oge("Kes", Scissors, () => { void navigator.clipboard.writeText(kopya()); temizle(); }, false, "Ctrl+X")}
                  {oge("Kopyala", Copy, () => void navigator.clipboard.writeText(kopya()), false, "Ctrl+C")}
                  {oge("Yapıştır", ClipboardPaste, () => void yapistir(), false, "Ctrl+V")}
                  {ayrac("a")}
                  {oge("Üste satır ekle", ArrowUp, () => satirEkleAt(secim.r1))}
                  {oge("Alta satır ekle", ArrowDown, () => satirEkleAt(secim.r2 + 1))}
                  {oge("Sola sütun ekle", ArrowLeft, () => sutunEkleAt(secim.c1))}
                  {oge("Sağa sütun ekle", ArrowRight, () => sutunEkleAt(secim.c2 + 1))}
                  {ayrac("b")}
                  {oge(nS > 1 ? `${nS} satırı sil` : "Satırı sil", Trash2, satirSil)}
                  {oge(nC > 1 ? `${nC} sütunu sil` : "Sütunu sil", Trash2, sutunSil)}
                  {ayrac("c")}
                  {oge("Satırı yukarı taşı", ArrowUp, () => satirTasi(-1), secim.r1 <= 1)}
                  {oge("Satırı aşağı taşı", ArrowDown, () => satirTasi(1), secim.r2 >= nSatir - 1)}
                  {oge("Sütunu sola taşı", ArrowLeft, () => sutunTasi(-1), secim.c1 === 0)}
                  {oge("Sütunu sağa taşı", ArrowRight, () => sutunTasi(1), secim.c2 >= nSutun - 1)}
                  {ayrac("d")}
                  {birlesikMi ? oge("Birleştirmeyi kaldır", Split, birlesmeyiKaldir) : oge("Hücreleri birleştir", Merge, birlestir, !cokluSecim)}
                  {oge("İçeriği temizle", Eraser, temizle, false, "Del")}
                  {oge("Biçimi temizle", Eraser, biciminiTemizle)}
                  {oge("Boyutu sıfırla (genişlik/yükseklik)", Rows3, boyutuSifirla)}
                </div>
              </>
            );
          })()}

          {sayfa.pivot && pivotSonuc && (
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
              <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3 text-xs">
                <label className="flex flex-col gap-1">Kaynak aralık (ilk satır başlık)
                  <input
                    key={`${sy}:${sayfa.pivot.kaynak}`}
                    defaultValue={sayfa.pivot.kaynak}
                    onBlur={(e) => { if (e.target.value.trim() !== sayfa.pivot!.kaynak) pivotGuncelle({ kaynak: e.target.value.trim() }); }}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    className="h-8 w-44 rounded-md border bg-[var(--ed-inset)] px-2 font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1">Satır alanı
                  <select value={sayfa.pivot.satir} onChange={(e) => pivotGuncelle({ satir: Number(e.target.value) })} className="h-8 rounded-md border bg-card px-1.5">{pivotSonuc.alanlar.map((a, i) => <option key={i} value={i}>{a}</option>)}</select>
                </label>
                <label className="flex flex-col gap-1">Sütun alanı
                  <select value={sayfa.pivot.sutun ?? -1} onChange={(e) => pivotGuncelle({ sutun: Number(e.target.value) < 0 ? null : Number(e.target.value) })} className="h-8 rounded-md border bg-card px-1.5"><option value={-1}>(yok)</option>{pivotSonuc.alanlar.map((a, i) => <option key={i} value={i}>{a}</option>)}</select>
                </label>
                <label className="flex flex-col gap-1">Değer alanı
                  <select value={sayfa.pivot.deger} onChange={(e) => pivotGuncelle({ deger: Number(e.target.value) })} className="h-8 rounded-md border bg-card px-1.5">{pivotSonuc.alanlar.map((a, i) => <option key={i} value={i}>{a}</option>)}</select>
                </label>
                <label className="flex flex-col gap-1">İşlem
                  <select value={sayfa.pivot.islem} onChange={(e) => pivotGuncelle({ islem: e.target.value as PivotIslem })} className="h-8 rounded-md border bg-card px-1.5">{ISLEM_LISTESI.map((x) => <option key={x} value={x}>{ISLEM_ADI[x]}</option>)}</select>
                </label>
                <label className="flex items-center gap-2 pb-1.5"><input type="checkbox" checked={sayfa.pivot.gizliDahil} onChange={(e) => pivotGuncelle({ gizliDahil: e.target.checked })} /> Yönetime gizli satırları da kat</label>
              </div>
              {sayfa.pivot.gizliDahil && gorunum.gizliSatirlariSakla && <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-warning">Bu pivot yönetime gizli satırların tutarını da içeriyor; yönetime sunmadan önce işareti kaldırın.</div>}
              {pivotSonuc.hata ? <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{pivotSonuc.hata}</div> : (
                <div className="tablo-kutu min-h-0">
                  <table className="tablo">
                    <thead><tr>{pivotSonuc.basliklar.map((b, i) => <th key={i} className={i > 0 ? "sag" : undefined}>{b}</th>)}</tr></thead>
                    <tbody>
                      {pivotSonuc.satirlar.map((r) => (
                        <tr key={r.etiket}>
                          <td>{r.etiket}</td>
                          {sayfa.pivot!.sutun !== null && r.hucreler.map((v, i) => <td key={i} className="sag">{bicimle(v, pivotSonuc.bicim)}</td>)}
                          <td className="sag font-semibold">{bicimle(r.toplam, pivotSonuc.bicim)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Genel</td>
                        {sayfa.pivot.sutun !== null && pivotSonuc.altToplam.hucreler.map((v, i) => <td key={i} className="sag">{bicimle(v, pivotSonuc.bicim)}</td>)}
                        <td className="sag">{bicimle(pivotSonuc.altToplam.toplam, pivotSonuc.bicim)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">Pivot, kaynak aralıktaki güncel hücre değerlerinden hesaplanır; formülle başvurulamaz (AÇIK). Boş ya da “TOPLAM” satırları sayılmaz.</p>
            </div>
          )}

          {/* alt çubuk: sayfa sekmeleri + seçim özeti */}
          <div className="flex items-center gap-2 text-xs">
            <div className="relative flex flex-wrap items-center gap-1">
              {calisma.sayfalar.map((x, i) => {
                const renk = x.renk ? RENK_PALETI[x.renk]?.hex : undefined;
                const Ikon = x.ikon ? SIMGELER[x.ikon]?.ikon : undefined;
                return (
                  <button
                    key={x.ad}
                    type="button"
                    onClick={() => sayfayaGit(i)}
                    onDoubleClick={() => { setMenuSayfa(i); setSilOnay(false); }}
                    onContextMenu={(e) => { e.preventDefault(); sayfayaGit(i); setMenuSayfa(i); setSilOnay(false); }}
                    style={{ borderBottomColor: renk ?? "transparent", background: i === sy && renk ? `color-mix(in srgb, ${renk} 16%, var(--card))` : undefined }}
                    className={cn("flex items-center gap-1.5 rounded-md border border-b-[3px] px-2.5 py-1", i === sy ? "font-medium text-foreground" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground", i === sy && !renk && "border-primary bg-primary/10 text-primary")}
                    title="Çift tık ya da sağ tık: sayfa ayarları (ad, renk, simge, sil)"
                  >
                    {Ikon && <Ikon className="size-3.5" style={{ color: renk }} />}
                    {x.etiket}
                  </button>
                );
              })}
              <button type="button" onClick={sayfaEkle} className="rounded-md border bg-card p-1.5 hover:bg-accent" title="Yeni sayfa"><Plus className="size-3.5" /></button>
              {menuSayfa !== null && calisma.sayfalar[menuSayfa] && (() => {
                const x = calisma.sayfalar[menuSayfa]!;
                return (
                  <>
                    <div className="fixed inset-0 z-[45]" onClick={() => { setMenuSayfa(null); setSilOnay(false); }} />
                    <div className="absolute bottom-full left-0 z-[46] mb-2 w-72 rounded-md border bg-popover p-3 text-xs shadow-lg">
                      <div className="mb-2 flex items-center justify-between"><b className="font-mono">Sayfa ayarları</b><button type="button" onClick={() => { setMenuSayfa(null); setSilOnay(false); }} aria-label="Kapat"><X className="size-3.5" /></button></div>
                      <label className="flex flex-col gap-1">Görünen ad
                        <input
                          key={x.ad}
                          defaultValue={x.etiket}
                          onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== x.etiket) sayfaGuncelle(menuSayfa, { etiket: e.target.value }); }}
                          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                          className="h-8 rounded-md border bg-[var(--ed-inset)] px-2"
                        />
                      </label>
                      <div className="mt-1 text-[11px] text-muted-foreground">Formüllerde adı: <code>{x.ad}</code>!A1</div>
                      <div className="mt-3 mb-1">Renk</div>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => sayfaGuncelle(menuSayfa, { renk: null })} className={cn("flex size-6 items-center justify-center rounded-full border text-[10px]", !x.renk && "ring-2 ring-primary")} title="Renksiz">×</button>
                        {Object.entries(RENK_PALETI).map(([k, v]) => (
                          <button key={k} type="button" onClick={() => sayfaGuncelle(menuSayfa, { renk: k })} className={cn("size-6 rounded-full border", x.renk === k && "ring-2 ring-primary ring-offset-1 ring-offset-popover")} style={{ background: v.hex }} title={v.ad} />
                        ))}
                      </div>
                      <div className="mt-3 mb-1">Simge</div>
                      <div className="grid grid-cols-8 gap-1">
                        <button type="button" onClick={() => sayfaGuncelle(menuSayfa, { ikon: null })} className={cn("flex size-7 items-center justify-center rounded-md border text-[10px]", !x.ikon && "border-primary bg-primary/10")} title="Simgesiz">×</button>
                        {Object.entries(SIMGELER).map(([k, v]) => (
                          <button key={k} type="button" onClick={() => sayfaGuncelle(menuSayfa, { ikon: k })} className={cn("flex size-7 items-center justify-center rounded-md border", x.ikon === k ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")} title={v.ad}><v.ikon className="size-3.5" /></button>
                        ))}
                      </div>
                      <div className="mt-3 border-t pt-2">
                        {silOnay ? (
                          <div className="flex items-center gap-2">
                            <span className="text-destructive">Silinsin mi? Başvuran formüller #REF! olur.</span>
                            <Button size="xs" variant="outline" onClick={() => setSilOnay(false)}>Vazgeç</Button>
                            <Button size="xs" className="bg-destructive text-white hover:bg-destructive/90" onClick={() => sayfaSil(menuSayfa)}>Sil</Button>
                          </div>
                        ) : (
                          <Button size="xs" variant="outline" className="text-destructive" disabled={calisma.sayfalar.length <= 1} onClick={() => setSilOnay(true)}><Trash2 className="size-3" /> Sayfayı sil</Button>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
            <div className={cn("ml-auto flex items-center gap-3 rounded-md border bg-card px-3 py-1 text-muted-foreground tabular", sayfa.pivot && "hidden")}>
              {ozet ? (
                <>
                  <span>Say: <b className="text-foreground">{ozet.dolu}</b></span>
                  {ozet.say > 0 && (<><span>Toplam: <b className="text-foreground">{bicimle(ozet.toplam, "sayi")}</b></span><span>Ortalama: <b className="text-foreground">{bicimle(ozet.ort, "sayi")}</b></span></>)}
                </>
              ) : <span>Hücre seçin ya da sürükleyin · Çift tık / F2 düzenle · Ctrl+C/V/Z/D</span>}
            </div>
          </div>
        </TabsContent>

        {/* ---------- SÜRÜMLER ---------- */}
        <TabsContent value="surumler" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>Her sürüm çalışmanın değişmez bir anlık kopyasıdır. Geri yüklemek çalışma kopyasını değiştirir (geri alınabilir). Karşılaştır, seçilen sürüm ile şu anki çalışma kopyası arasındaki hücre farklarını listeler.</BilgiSeridi>
          <OrnekTablo
            baslik="Sürüm Geçmişi"
            basliklar={[{ ad: "Sürüm" }, { ad: "Tarih" }, { ad: "Yazar" }, { ad: "Not" }, { ad: "Durum" }, { ad: "" }]}
            altBilgi={<span>Veriler uydurmadır · yalnız bellekte</span>}
          >
            {surumler.map((s) => (
              <tr key={s.id} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{s.ad}{s.id === aktifSurum && <span className="ml-2 text-[10px] text-primary">● çalışma kopyası bunun üzerinde</span>}</td>
                <td className="px-3 py-2 tabular">{s.tarih}</td>
                <td className="px-3 py-2">{s.yazar}</td>
                <td className="px-3 py-2 text-muted-foreground">{s.not}</td>
                <td className="px-3 py-2"><DurumRozeti ton={s.etiket === "Aktif" ? "yesil" : s.etiket === "Yönetime sunuldu" ? "bilgi" : "notr"}>{s.etiket}</DurumRozeti></td>
                <td className="px-3 py-2 text-right">
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setKarsilastir(s)}><GitCompareArrows className="size-3.5" /> Karşılaştır</Button>
                    <Button size="sm" variant="outline" onClick={() => geriYukle(s)}><History className="size-3.5" /> Geri yükle</Button>
                    <Button size="sm" variant="ghost" onClick={() => setSurumler((l) => l.map((x) => (x.id === s.id ? { ...x, etiket: x.etiket === "Yönetime sunuldu" ? "Arşiv" : "Yönetime sunuldu" } : x)))}>{s.etiket === "Yönetime sunuldu" ? "Sunumdan kaldır" : "Yönetime sun"}</Button>
                  </div>
                </td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        {/* ---------- GÖRÜNÜMLER & PAYLAŞIM ---------- */}
        <TabsContent value="gorunumler" className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto data-[state=inactive]:hidden">
          <BilgiSeridi>Görünüm yalnız neyin gösterileceğini belirler. Gizli işaretli satırların tutarı toplamlardan düşmez, ödeme listesine ve banka dosyasına tam tutarla girer; yönetim görünümünde tek “Diğer personel” satırında birleşir.</BilgiSeridi>
          <div className="grid gap-3 lg:grid-cols-3">
            {gorunumler.map((g) => (
              <div key={g.id} className={cn("flex flex-col gap-2 rounded-xl border bg-card p-4 shadow-xs", g.id === gorunumId && "border-primary")}>
                <div className="flex items-center justify-between"><div className="font-semibold">{g.ad}</div>{g.id === gorunumId && <DurumRozeti ton="yesil">Açık</DurumRozeti>}</div>
                <p className="text-xs text-muted-foreground">{g.aciklama}</p>
                <div className="text-[11px] text-muted-foreground">Gizli sütunlar: {g.gizliSutunlar.length ? g.gizliSutunlar.map((c) => BASLIKLAR[c]).join(", ") : "yok"}</div>
                <div className="text-[11px] text-muted-foreground">Gizli satırlar: {g.gizliSatirlariSakla ? "“Diğer” satırında birleşir" : "görünür"}</div>
                <Button size="sm" variant="outline" className="mt-auto w-fit" onClick={() => { setGorunumId(g.id); setSekme("calisma"); }}>Bu görünümü aç</Button>
              </div>
            ))}
          </div>
          <OrnekTablo
            baslik="Paylaşım (önizleme)"
            basliklar={[{ ad: "Kime" }, { ad: "Görünüm" }, { ad: "Biçim" }, { ad: "Yetki" }, { ad: "" }]}
            altBilgi={<span>Yetkiler Ekip Erişimi modülüne (8.1) bağlanacak · AÇIK</span>}
          >
            {[
              ["Yönetim kurulu", "Yönetim", "PDF (antetli)", "Salt okunur"],
              ["Genel müdür", "Yönetim", "Salt okunur bağlantı", "Salt okunur"],
              ["Muhasebe", "Muhasebe (tam)", "Çalışma alanı", "Düzenleyici"],
              ["Banka işlemleri", "Banka ödemesi", "Excel (.xlsx)", "Salt okunur"],
            ].map((s) => (
              <tr key={s[0]} className="hover:bg-accent/40">
                {s.map((h) => <td key={h} className="px-3 py-2">{h}</td>)}
                <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" onClick={() => onizlemeUyarisi(`Paylaş: ${s[0]}`)}><ImageDown className="size-3.5" /> Hazırla</Button></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        {/* ---------- KURALLAR ---------- */}
        <TabsContent value="kurallar" className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto data-[state=inactive]:hidden">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border bg-card p-4">
              <div className="mb-2 font-semibold">Kararlar (öneri, onay bekler)</div>
              <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
                <li>Maaş Çalışmaları bir çalışma kopyasıdır; son ve bağlayıcı liste Finans &gt; Maaş Listesi'dir. Çalışmadan Maaş Listesi'ne aktarım onaylıdır.</li>
                <li>Brüt/net hesabı yalnız bordro motorunda yapılır; çalışmadaki formüller ek hesap ve öneri içindir, bordroya kendiliğinden işlenmez.</li>
                <li>Gizleme yalnız görünümü etkiler. Gizli satır tutarı toplamda, ödeme planında ve banka dosyasında tam yer alır.</li>
                <li>Sürümler değişmezdir; geri yükleme yeni bir çalışma kopyası üretir, eski sürüm silinmez.</li>
                <li>Formül dili: Türkçe/İngilizce işlev adları, bağımsız değişken ayracı “;”. Yazarken işlev, ad ve sayfa önerisi çıkar; parametre ipucu etkin bağımsız değişkeni vurgular.</li>
                <li>Adlandırılmış aralıklar çalışmaya aittir ve sürümle birlikte saklanır; satır ekleme/silme adın aralığını da kaydırır.</li>
                <li>Pivot, kaynak aralıktan anlık hesaplanan salt okunur bir sayfadır; kaynak değişince güncellenir.</li>
              </ul>
            </div>
            <div className="rounded-xl border bg-card p-4">
              <div className="mb-2 font-semibold">AÇIK</div>
              <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
                <li>Gerçek veri kaynağı: bordro mu, Finans &gt; Maaş Listesi mi? (kullanıcı sonra söyleyecek)</li>
                <li>Gizli satırı kim görebilir? (rol/yetki modülü 8.1 gelince belirlenecek)</li>
                <li>Çalışma bordrodan canlı mı beslenir, yoksa “getir” anındaki kopya mı? (öneri: kopya + “yeniden getir” farkı)</li>
                <li>Küçük gruplarda “Diğer” satırının kişisel veri riski (1–2 kişilik grup tek tutarla tanınır); asgari kişi eşiği?</li>
                <li>Sürüm saklama süresi ve KVKK uyarınca silme.</li>
                <li>Excel (.xlsx) dışa aktarımda formüllerin korunması ve gizli satırların dosyada fiilen bulunmaması.</li>
                <li>Grafikler sekmesi (Recharts) ve Python analizi (pandas + matplotlib) çalışma alanındaki güncel değerlerden üretilir; grafik şablonları ve grafiğin çalışmaya kaydedilmesi ilk sürümde yok (AÇIK).</li>
                <li>Pivot sayfasına formülden başvuru, pivotta gruplama (tarih/aralık) ve pivottan grafik: ilk sürümde yok.</li>
                <li>Adlandırılmış aralık kapsamı (çalışma geneli mi, sayfa bazlı mı) ve ad çakışması kuralları.</li>
                <li>Aynı anda iki kişinin düzenlemesi (şu an tek düzenleyici kuralı geçerli).</li>
              </ul>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* adlandırılmış aralıklar */}
      <Dialog open={bulAc} onOpenChange={setBulAc}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Bul ve değiştir</DialogTitle><DialogDescription>Bu sayfadaki tüm hücre içeriklerinde (formüller dahil) arar; büyük/küçük harf ayırmaz.</DialogDescription></DialogHeader>
          <label className="flex flex-col gap-1 text-xs">Bul<Input autoFocus value={bulMetin} onChange={(e) => setBulMetin(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-xs">Değiştir<Input value={degMetin} onChange={(e) => setDegMetin(e.target.value)} /></label>
          <DialogFooter><Button variant="outline" onClick={() => setBulAc(false)}>Vazgeç</Button><Button onClick={bulDegistir} disabled={!bulMetin}>Tümünü değiştir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={adDialog} onOpenChange={setAdDialog}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-auto">
          <DialogHeader><DialogTitle>Adlandırılmış aralıklar</DialogTitle><DialogDescription>Bir aralığa ad verin, formüllerde adres yerine kullanın: <code>=TOPLA(NetMaas)</code>. Satır eklenince/silinince adın aralığı da kayar.</DialogDescription></DialogHeader>
          <div className="overflow-hidden rounded-md border">
            <table className="w-full text-xs">
              <thead className="bg-card"><tr><th className="px-3 py-2 text-left">Ad</th><th className="px-3 py-2 text-left">Başvuru</th><th className="px-3 py-2 text-left">Değer</th><th /></tr></thead>
              <tbody>
                {(calisma.adlar ?? []).length === 0 && <tr><td colSpan={4} className="px-3 py-4 text-center text-muted-foreground">Henüz ad yok.</td></tr>}
                {(calisma.adlar ?? []).map((a) => {
                  const k = basvuruCoz(calisma, a.basvuru);
                  const v = k && k.r1 === k.r2 && k.c1 === k.c2 ? bicimle(hesap.deger(k.sy, k.r1, k.c1), calisma.sayfalar[k.sy]?.stil[k.r1]?.[k.c1]?.bicim) : k ? `${(k.r2 - k.r1 + 1) * (k.c2 - k.c1 + 1)} hücre` : "#REF!";
                  return (
                    <tr key={a.ad} className="border-t border-dotted">
                      <td className="px-3 py-1.5 font-mono font-medium">{a.ad}</td>
                      <td className="px-3 py-1.5 font-mono">{a.basvuru}</td>
                      <td className="px-3 py-1.5 text-muted-foreground tabular">{v}</td>
                      <td className="px-3 py-1.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="xs" variant="outline" disabled={!k} onClick={() => { if (k) { kutuyaGit(k); setAdDialog(false); } }}>Git</Button>
                          <Button size="xs" variant="outline" className="text-destructive" onClick={() => adSil(a.ad)}><Trash2 className="size-3" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label className="flex flex-col gap-1">Yeni ad<Input className="h-8 w-40 font-mono" placeholder="NetMaas" value={yeniAdAd} onChange={(e) => setYeniAdAd(e.target.value)} /></label>
            <label className="flex min-w-0 flex-1 flex-col gap-1">Başvuru<Input className="h-8 font-mono" placeholder="Maaslar!E2:E25" value={yeniAdBasvuru} onChange={(e) => setYeniAdBasvuru(e.target.value)} /></label>
            <Button size="sm" variant="outline" onClick={() => setYeniAdBasvuru(secimBasvuru)} title="Hücre seçimini başvuru olarak al">Seçimi al</Button>
            <Button size="sm" onClick={() => { if (adEkle(yeniAdAd, yeniAdBasvuru)) setYeniAdAd(""); }}>Ekle</Button>
          </div>
          <p className="text-[11px] text-muted-foreground">İpucu: seçili aralıkla Ad kutusuna (formül çubuğunun solu) bir ad yazıp Enter'a basmak da ad tanımlar; var olan bir adı yazmak oraya götürür. Kullanılabilir işlev sayısı: {ISLEVLER.length} (yazarken öneri çıkar).</p>
          <DialogFooter><Button variant="outline" onClick={() => setAdDialog(false)}>Kapat</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* sürüm kaydet */}
      <Dialog open={surumDialog} onOpenChange={setSurumDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Sürüm kaydet</DialogTitle><DialogDescription>Çalışmanın şu anki hâli değişmez bir sürüm olarak saklanır.</DialogDescription></DialogHeader>
          <div className="flex flex-col gap-2">
            <Input placeholder={`Ad (örn. v${surumler.length + 1} · Zamlı liste)`} value={yeniAd} onChange={(e) => setYeniAd(e.target.value)} />
            <Input placeholder="Not (isteğe bağlı)" value={yeniNot} onChange={(e) => setYeniNot(e.target.value)} />
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setSurumDialog(false)}>Vazgeç</Button><Button onClick={surumKaydet}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* karşılaştır */}
      <Dialog open={!!karsilastir} onOpenChange={(a) => !a && setKarsilastir(null)}>
        <DialogContent className="max-h-[80vh] max-w-2xl">
          <DialogHeader><DialogTitle>Karşılaştır: {karsilastir?.ad} → çalışma kopyası</DialogTitle><DialogDescription>Sürümde ve şu anki çalışmada farklı olan hücreler.</DialogDescription></DialogHeader>
          {karsilastir && (() => {
            const f = farklar(karsilastir.anlik, calisma);
            return (
              <div className="min-h-0 overflow-auto rounded-lg border">
                {f.length === 0 ? <div className="p-4 text-sm text-muted-foreground">Fark yok.</div> : (
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50"><tr><th className="px-3 py-2 text-left">Hücre</th><th className="px-3 py-2 text-left">Kişi</th><th className="px-3 py-2 text-left">Sürümde</th><th className="px-3 py-2 text-left">Şimdi</th></tr></thead>
                    <tbody>{f.slice(0, 200).map((x, i) => <tr key={i} className="border-t"><td className="px-3 py-1.5 tabular">{x.yer}</td><td className="px-3 py-1.5">{x.kisi}</td><td className="px-3 py-1.5 tabular text-muted-foreground">{x.eski}</td><td className="px-3 py-1.5 font-medium tabular">{x.yeni}</td></tr>)}</tbody>
                  </table>
                )}
              </div>
            );
          })()}
          <DialogFooter><Button variant="outline" onClick={() => setKarsilastir(null)}>Kapat</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
