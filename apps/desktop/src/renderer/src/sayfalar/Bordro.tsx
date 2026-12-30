/**
 * Aylık bordro: firma + ay için puantaj girişi (gün, fazla mesai, ek ödeme, kesinti) ve anlık hesap.
 * Tablo ve iki bloklu Kart görünümü (SGK lokasyonuna göre gruplu/sıralı liste + etkileşimli özet).
 * Her hücre değişikliği ana süreçte hesaplanıp kaydedilir. Excel'den kopyalanan blok Ctrl+V ile yapıştırılabilir.
 */
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { SutunGrupDugmesi } from "@/components/SutunGrupDugmesi";
import { Serit, type SeritOge, type SeritSekme } from "@/components/Serit";
import { bordroPanelSekmeleri } from "./bordro/BordroPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import type { CellEditRequestEvent, ColDef, ColGroupDef, GridApi, ValueGetterParams } from "ag-grid-community";
import { toast } from "sonner";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgePercent,
  Banknote,
  Building,
  Building2,
  Calculator,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  CircleMinus,
  CirclePlus,
  Clock,
  Coins,
  FileSpreadsheet,
  FileText,
  Landmark,
  LayoutList,
  Loader2,
  Lock,
  MinusCircle,
  Printer,
  Receipt,
  RotateCcw,
  Scale,
  Shield,
  ShieldCheck,
  Sparkles,
  Table2,
  TrendingUp,
  User,
  Wallet,
  PanelRight,
  type LucideIcon,
} from "lucide-react";
import type { BordroCiktiTasarimi, BordroDonemi, BordroSatiri, Firma, PuantajGirdi, PuantajKaydi } from "../../../shared/api";
import { KilitMenusu, type KilitIsi } from "@/components/KilitMenusu";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { IkonluBaslik, KatlanirGrupBaslik } from "@/components/TabloBaslik";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { hataMesaji, sayiMetni, tl } from "@/lib/bicim";
import { kurustanSayi, metindenKurus } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU, trYazimDuzeni } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { FIRMA_GEREK, firmalardan, firmayla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { kullaniciIzinleri } from "../moduller";
/** Web sürümünde kullanıcının izni yoksa düğme gizlenir (asıl denetim sunucuda); masaüstünde izin listesi yoktur, hep görünür. */
const izinli = (kod: string) => { const l = kullaniciIzinleri(); return !l || l.includes(kod); };
import { BordroBildirimleri } from "./bordro/BordroBildirimleri";
import { BordroCiktiModal } from "./bordro/BordroCiktiModal";
import { BordroKartGorunumu } from "./bordro/BordroKartGorunumu";
import { OdemeTakibi } from "./bordro/OdemeTakibi";
import { ModulOnerileri } from "./ModulOnerileri";
import { SgkDevri } from "./bordro/SgkDevri";
import { useVeriTazele } from "@/lib/tazele";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";
const BORDRO_GORUNUM_ANAHTARI = "bordro.aylik.gorunum";
const AVANS = "AVANS KESİNTİSİ";
const BES = "BES KESİNTİSİ";
const ICRA = new Set(["HACİZ KESİNTİSİ", "NAFAKA KESİNTİSİ"]);
/** Çıkış kaydından gelen ödemeler: yazmak da boşaltmak da elle değişikliktir (boşaltınca silinir); kayıttaki tutar İşten çıkış penceresinden yeniden yazılır. */
const CIKIS = new Set(["İHBAR TAZMİNATI", "YILLIK İZİN ÜCRETİ", "YILLIK İZİN ÜCRETİ (BRÜT)"]);

const KISA_KALEM_SOZLUGU: Record<string, string> = {
  "ALACAK İZİN": "Alacak İzin",
  "DİĞER ÖDEMELER": "Diğer Öd.",
  "EK ÖDEME": "Ek Ödeme",
  "FAZLA MESAİ": "F. Mesai",
  "GEÇMİŞ DÖNEM TEŞVİK PRİMİ": "G.D. Teşvik",
  "HUZUR HAKKI": "Huzur Hk.",
  "KASA TAZMİNATI": "Kasa Tazm.",
  "TEŞVİK PRİMİ": "Teşvik Pr.",
  "AVANS KESİNTİSİ": "Avans",
  "BES KESİNTİSİ": "BES",
  "HACİZ KESİNTİSİ": "Haciz",
  "NAFAKA KESİNTİSİ": "Nafaka",
  "İHBAR TAZMİNATI": "İhbar Tazm.",
  "YILLIK İZİN ÜCRETİ": "Yıllık İzin",
  "YILLIK İZİN ÜCRETİ (BRÜT)": "Yıllık İz. (B)",
};

function kisaKalemAdi(ad: string): string {
  const anahtar = ad.trim().toLocaleUpperCase("tr-TR");
  const bilinen = KISA_KALEM_SOZLUGU[anahtar];
  if (bilinen) return bilinen;
  const kisaltilmis = anahtar
    .replace(/\bKESİNTİSİ\b/g, "")
    .replace(/\bTAZMİNATI\b/g, "Tazm.")
    .replace(/\bÖDEMELERİ?\b/g, "Öd.")
    .replace(/\bYARDIMI\b/g, "Yard.")
    .replace(/\bPRİMİ\b/g, "Pr.")
    .replace(/\bGEÇMİŞ DÖNEM\b/g, "G.D.")
    .replace(/\bÜCRETİ\b/g, "Ücr.")
    .replace(/\s+/g, " ")
    .trim();
  return trYazimDuzeni(kisaltilmis || ad);
}

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

function ilkBordroGorunumu(): "tablo" | "kart" {
  try {
    return localStorage.getItem(BORDRO_GORUNUM_ANAHTARI) === "kart" ? "kart" : "tablo";
  } catch {
    return "tablo";
  }
}

/** "123.45" -> 12345 (yalnız toplam satırı için; hesap ana süreçte Decimal ile). */
const kurus = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  try {
    return metindenKurus(String(v));
  } catch {
    return 0;
  }
};

type Sonuc = Record<string, string>;
const sonucAlani = (s: BordroSatiri, ...alanlar: string[]) =>
  alanlar.reduce((t, a) => t + kurus((s.sonuc as Sonuc | null)?.[a]), 0);

/** Sonuç sütunları: kısa başlık, tam açıklama, kuruş motor alanları, ikon, ek sınıf, katlıyken görünürlük. */
const SONUC_SUTUNLARI: Array<{
  kisa: string;
  tam: string;
  alanlar: string[];
  ikon: LucideIcon;
  ikonSinif?: string;
  sinif?: string;
  herZaman?: boolean;
}> = [
  { kisa: "Maaş Brüt", tam: "Maaş Brüt", alanlar: ["aylikBrut"], ikon: Banknote, ikonSinif: "text-emerald-600/85 dark:text-emerald-400/85" },
  { kisa: "Brüt Top.", tam: "Brüt Toplam", alanlar: ["brutToplam"], ikon: Coins, ikonSinif: "text-sky-600/85 dark:text-sky-400/85", herZaman: true },
  { kisa: "SGK Mat.", tam: "SGK Matrahı", alanlar: ["sgkMatrahi"], ikon: Shield, ikonSinif: "text-indigo-600/80 dark:text-indigo-400/80" },
  { kisa: "SGK Dev. (−)", tam: "Kullanılan SGK Devri", alanlar: ["sgkDevirKullanilan"], ikon: ArrowDownLeft, ikonSinif: "text-indigo-600/80 dark:text-indigo-400/80" },
  { kisa: "SGK Dev. (+)", tam: "Yeni SGK Devri", alanlar: ["sgkDevirYeni"], ikon: ArrowUpRight, ikonSinif: "text-indigo-600/80 dark:text-indigo-400/80" },
  { kisa: "İşçi SGK", tam: "İşçi SGK + İşsizlik", alanlar: ["isciSgk", "isciIssizlik"], ikon: ShieldCheck, ikonSinif: "text-rose-600/80 dark:text-rose-400/80" },
  { kisa: "GV Mat.", tam: "GV Matrahı", alanlar: ["gvMatrahi"], ikon: Landmark, ikonSinif: "text-indigo-600/80 dark:text-indigo-400/80" },
  { kisa: "Gelir V.", tam: "Gelir Vergisi", alanlar: ["gelirVergisi"], ikon: Receipt, ikonSinif: "text-rose-600/80 dark:text-rose-400/80" },
  { kisa: "A.Ü. İst.", tam: "A.Ü. GV İstisnası", alanlar: ["asgariIstisna"], ikon: BadgePercent, ikonSinif: "text-emerald-600/80 dark:text-emerald-400/80" },
  { kisa: "Öd. GV", tam: "Ödenecek GV", alanlar: ["odenecekGv"], ikon: Scale, ikonSinif: "text-rose-600/80 dark:text-rose-400/80" },
  { kisa: "Damga", tam: "Damga Vergisi", alanlar: ["damga"], ikon: FileText, ikonSinif: "text-rose-600/80 dark:text-rose-400/80" },
  { kisa: "Kesinti", tam: "Sair Kesintiler", alanlar: ["sairKesinti"], ikon: MinusCircle, ikonSinif: "text-rose-600/85 dark:text-rose-400/85", sinif: "text-rose-600 dark:text-rose-400" },
  { kisa: "Net Öd.", tam: "Net Ödenecek", alanlar: ["netOdenecek"], ikon: Wallet, ikonSinif: "text-primary", sinif: "bordro-net-hucre", herZaman: true },
  { kisa: "İşv. SGK", tam: "İşveren SGK + İşsizlik", alanlar: ["isverenSgk", "isverenIssizlik"], ikon: Building, ikonSinif: "text-violet-600/80 dark:text-violet-400/80" },
  { kisa: "İşv. İst.", tam: "İşveren İstisnası", alanlar: ["isverenIstisna"], ikon: Sparkles, ikonSinif: "text-emerald-600/80 dark:text-emerald-400/80" },
  { kisa: "Maliyet", tam: "İşveren Maliyeti", alanlar: ["toplamMaliyet"], ikon: TrendingUp, ikonSinif: "text-amber-600/85 dark:text-amber-400/85", sinif: "bordro-maliyet-hucre", herZaman: true },
];

type Yazici = (p: PuantajGirdi, metin: string) => void;

/** Tüm firmalar görünümü: salt okunur birleşik tablo (kayıt, kilit ve çıktı firma bazlıdır). */
const TUM_FIRMALAR = 0;
function birlestir(l: ReadonlyArray<{ firma: Firma; veri: BordroDonemi }>): BordroDonemi {
  const kume = (al: (v: BordroDonemi) => string[]) => [...new Set(l.flatMap((x) => al(x.veri)))];
  return {
    ...l[0]!.veri, firmaId: TUM_FIRMALAR, kilitZamani: null,
    durum: l.every((x) => x.veri.durum === "KİLİTLİ") ? "KİLİTLİ" : "TASLAK",
    odemeTanimlari: kume((v) => v.odemeTanimlari), kesintiTanimlari: kume((v) => v.kesintiTanimlari), tekrarKalemleri: kume((v) => v.tekrarKalemleri),
    kullanilanOdemeler: kume((v) => v.kullanilanOdemeler), kullanilanKesintiler: kume((v) => v.kullanilanKesintiler),
    satirlar: l.flatMap((x) => firmayla(x.firma, x.veri.satirlar)),
    uyarilar: l.flatMap((x) => x.veri.uyarilar.map((u) => `${x.firma.kod}: ${u}`)),
  };
}

const satirYeri = (s: BordroSatiri) => ({ sgk: s.subeAdi, kadro: s.lokasyonAdi });

export default function Bordro() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git, personelAc } = useCalisma();
  const hedefler = useHedefFirmalar();
  const [donem, setDonem] = useState(ilkDonem);
  const [veri, setVeri] = useState<BordroDonemi | null>(null);
  const [girisYenileme, setGirisYenileme] = useState(0);
  const [ekOdemeler, setEkOdemeler] = useState<string[]>([]);
  const [ekKesintiler, setEkKesintiler] = useState<string[]>([]);
  const [onay, setOnay] = useState<KilitIsi | null>(null);
  // Toplu kilitte işlenecek firmalar: varsayılan hepsi, onay penceresinde tek tek çıkarılabilir
  const [kilitFirmalari, setKilitFirmalari] = useState<Set<number>>(new Set());
  useEffect(() => { if (onay?.startsWith("tum")) setKilitFirmalari(new Set(firmalar.map((f) => f.id))); }, [onay, firmalar]);
  const [secili, setSecili] = useState<number[]>([]);
  const panel = useSagPanel("bordro", "hesap", false, true);
  const [odakAnahtar, setOdakAnahtar] = useState<string | null>(null);
  const [kisiKilitli, setKisiKilitli] = useState<number[]>([]);
  /** Firma bazlı dönem durumu: Tüm firmalar'da kilitli firmanın satırı düzenlenmez, açık firmanınki düzenlenir */
  const [firmaDurum, setFirmaDurum] = useState<Record<number, string>>({});
  const [uretiliyor, setUretiliyor] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [gorunum, setGorunum] = useState<"bordro" | "sgk" | "odeme">("bordro");
  const [bordroGorunumu, setBordroGorunumu] = useState<"tablo" | "kart">(ilkBordroGorunumu);
  const [kartSeciliAnahtar, setKartSeciliAnahtar] = useState<string | null>(null);
  const [gruplarAcik, setGruplarAcik] = useState(false);
  const [ciktiModal, setCiktiModal] = useState<{
    tur: "dokum" | "pusula" | "excel";
    kisiler: Array<{ id: number; ad: string }>;
  } | null>(null);
  const istekNo = useRef(0);
  const gridRef = useRef<AgGridReact<BordroSatiri>>(null);

  const bordroGorunumuSec = (g: "tablo" | "kart") => {
    setBordroGorunumu(g);
    try { localStorage.setItem(BORDRO_GORUNUM_ANAHTARI, g); } catch { /* sessiz */ }
  };

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    setYukleniyor(true);
    try {
      const l = await firmalardan(hedefler, (f) => window.api["bordro:getir"](f, donem.yil, donem.ay));
      const yeni = firma ? l[0]!.veri : birlestir(l);
      if (no === istekNo.current) setFirmaDurum(Object.fromEntries(l.map((x) => [x.firma.id, x.veri.durum])));
      if (no === istekNo.current) setVeri(yeni);
      // Kişi kilitleri firma bazlıdır; Tüm firmalar görünümünde listelenmez
      const kk = firma ? await window.api["bordro:kisiKilitleri"](firma.id, donem.yil, donem.ay).catch(() => [] as number[]) : [];
      if (no === istekNo.current) setKisiKilitli(kk);
    } catch (e) {
      if (no !== istekNo.current) return;
      setVeri(null);
      toast.error(hataMesaji(e));
    } finally {
      if (no === istekNo.current) setYukleniyor(false);
    }
  }, [hedefler, firma, donem]);

  useEffect(() => {
    setEkOdemeler([]);
    setEkKesintiler([]);
    try { localStorage.setItem(DONEM_ANAHTARI, JSON.stringify(donem)); } catch { /* yok */ }
    void yukle();
  }, [yukle, donem]);
  useVeriTazele(yukle, { haric: ["bordro:puantajKaydet"] });   // hücre kaydı dönen satırla kendisi güncellenir

  // Hesap sürerken ekran yanıt verir; eldeki tablo seçili firma/aya ait değilse düzenlenemez ve işlem yapılamaz
  const guncel = !!veri && veri.firmaId === (firma?.id ?? TUM_FIRMALAR) && veri.yil === donem.yil && veri.ay === donem.ay;
  const kilitli = veri?.durum === "KİLİTLİ";
  // Lokasyon süzgeci yalnız görünümü ve seçimsiz çıktıyı daraltır; kilitleme ve kayıt her zaman firmanın tamamıdır
  const { gecer, secili: seciliYerler, secici: yerSecici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]));
  const gorunen = useMemo(() => (veri && seciliYerler.length ? { ...veri, satirlar: veri.satirlar.filter((s) => gecer(satirYeri(s))) } : veri), [veri, gecer, seciliYerler]);
  useEffect(() => { setSecili([]); gridRef.current?.api?.deselectAll(); }, [gecer]);
  const satirFirmaId = useCallback((s: Pick<BordroSatiri, "anahtar">): number | null => firma?.id ?? (s as Partial<FirmaBilgisi>).firmaId ?? null, [firma]);
  const duzenlenebilir = !saltOkunur && guncel && (firma ? !kilitli : Object.values(firmaDurum).some((d) => d !== "KİLİTLİ"));
  /** Satır kendi firmasına yazılır; o firmanın dönemi kilitliyse satır düzenlenmez */
  const satirDuzenlenebilir = useCallback((s: BordroSatiri | undefined | null) => {
    if (!s || !duzenlenebilir) return false;
    const f = satirFirmaId(s);
    return f !== null && firmaDurum[f] !== "KİLİTLİ";
  }, [duzenlenebilir, satirFirmaId, firmaDurum]);
  const odemeSutunlari = useMemo(() => {
    const s = new Set([...(veri?.kullanilanOdemeler ?? []), ...ekOdemeler]);
    return (veri?.odemeTanimlari ?? []).filter((a) => s.has(a)).concat([...s].filter((a) => !veri?.odemeTanimlari.includes(a)));
  }, [veri, ekOdemeler]);
  const kesintiSutunlari = useMemo(() => {
    const s = new Set([...(veri?.kullanilanKesintiler ?? []), ...ekKesintiler]);
    return (veri?.kesintiTanimlari ?? []).filter((a) => s.has(a)).concat([...s].filter((a) => !veri?.kesintiTanimlari.includes(a)));
  }, [veri, ekKesintiler]);

  /** Sütun id -> puantaja yazan fonksiyon (hücre düzenleme, kart görünümü ve yapıştırma ortak kullanır). */
  const yazicilar = useMemo(() => {
    const m = new Map<string, Yazici>();
    m.set("gun", (p, t) => {
      p.primGunuElle = t !== "";
      if (t !== "") p.primGunu = Number(sayiMetni(t));
    });
    m.set("fm1", (p, t) => { p.fm1Saat = sayiMetni(t || "0"); });
    m.set("fm2", (p, t) => { p.fm2Saat = sayiMetni(t || "0"); });
    const tekrar = new Set(veri?.tekrarKalemleri ?? []);
    const tekrarYaz = (p: PuantajGirdi, k: string, t: string) => {
      if (!tekrar.has(k)) return;
      const e = new Set(p.elleTekrar ?? []);
      if (t === "") e.delete(k);
      else e.add(k);
      p.elleTekrar = [...e];
    };
    const tumOdemeler = new Set([...(veri?.odemeTanimlari ?? []), ...odemeSutunlari]);
    for (const a of tumOdemeler) {
      m.set(`o:${a}`, (p, t) => {
        if (CIKIS.has(a)) p.cikisElle = true;
        tekrarYaz(p, `o:${a}`, t);
        p.odemeler = { ...p.odemeler, [a]: metindenKurus(t || "0") };
      });
    }
    const tumKesintiler = new Set([...(veri?.kesintiTanimlari ?? []), ...kesintiSutunlari]);
    for (const a of tumKesintiler) {
      m.set(`k:${a}`, (p, t) => {
        if (a === AVANS) p.avansElle = t !== "";
        if (a === BES) p.besElle = t !== "";
        if (ICRA.has(a)) p.icraElle = t !== "";
        tekrarYaz(p, `k:${a}`, t);
        p.kesintiler = { ...p.kesintiler, [a]: metindenKurus(t || "0") };
      });
    }
    return m;
  }, [odemeSutunlari, kesintiSutunlari, veri?.odemeTanimlari, veri?.kesintiTanimlari, veri?.tekrarKalemleri]);

  const bekleyen = useMemo(() => new Map<string, PuantajGirdi>(), [firma?.id, donem]);
  const puantajKopyasi = useCallback((s: BordroSatiri) => structuredClone(bekleyen.get(s.anahtar) ?? s.puantaj), [bekleyen]);

  const kaydet = useCallback(async (kayitlar: Map<string, PuantajKaydi>) => {
    if (!kayitlar.size) return;
    // Her satır kendi firmasına yazılır (Tüm firmalar'da satırın firması, aksi halde seçili firma)
    const firmaBazli = new Map<number, PuantajKaydi[]>();
    for (const [anahtar, d] of kayitlar) {
      const f = firma?.id ?? (veri?.satirlar.find((x) => x.anahtar === anahtar) as Partial<FirmaBilgisi> | undefined)?.firmaId ?? null;
      if (f === null) continue;
      firmaBazli.set(f, [...(firmaBazli.get(f) ?? []), d]);
      bekleyen.set(anahtar, d.puantaj);
    }
    try {
      const guncellenen = new Map<string, BordroSatiri>();
      for (const [fid, degisen] of firmaBazli) {
        const yeni = await window.api["bordro:puantajKaydet"](fid, donem.yil, donem.ay, degisen);
        const f = hedefler.find((x) => x.id === fid);
        for (const r of yeni) if (bekleyen.get(r.anahtar) === kayitlar.get(r.anahtar)?.puantaj) guncellenen.set(r.anahtar, f && !firma ? ({ ...r, firmaId: f.id, firmaKod: f.kod } as BordroSatiri) : r);
      }
      const kisiler = new Set([...kayitlar.values()].map((d) => d.personelId));
      if (veri?.satirlar.some((s) => kisiler.has(s.personelId) && (s.istihdamId !== null || s.sgkDevir?.sonSatir === false))) {
        await yukle();
        return;
      }
      setVeri((v) => (v && v.firmaId === (firma?.id ?? TUM_FIRMALAR) && v.yil === donem.yil && v.ay === donem.ay
        ? { ...v, satirlar: v.satirlar.map((s) => guncellenen.get(s.anahtar) ?? s) } : v));
      if (kayitlar.size > 1) toast.success(`${kayitlar.size} personel güncellendi`);
    } catch (e) {
      // Hata kaybolmasın (kullanıcı kaydın reddedildiğini görsün) ve kutular kayıtlı değere dönsün
      toast.error(`Kayıt yapılmadı: ${hataMesaji(e)}`, { duration: Infinity });
      setGirisYenileme((n) => n + 1);
      await yukle();
    } finally {
      for (const [id, d] of kayitlar) if (bekleyen.get(id) === d.puantaj) bekleyen.delete(id);
    }
  }, [firma, hedefler, donem, yukle, veri, bekleyen]);

  const hucreYaz = useCallback((satir: BordroSatiri, colId: string, hamDeger: string) => {
    const yaz = yazicilar.get(colId);
    if (!satirDuzenlenebilir(satir) || !yaz) return;
    const p = puantajKopyasi(satir);
    try {
      yaz(p, hamDeger.trim());
    } catch (err) {
      toast.error(hataMesaji(err));
      void yukle();
      return;
    }
    void kaydet(new Map([[satir.anahtar, { personelId: satir.personelId, istihdamId: satir.istihdamId, puantaj: p }]]));
  }, [yazicilar, satirDuzenlenebilir, puantajKopyasi, yukle, kaydet]);

  const hucreDegisti = (e: CellEditRequestEvent<BordroSatiri>) => {
    if (!e.data || e.node.rowPinned) return;
    hucreYaz(e.data, e.column.getColId(), String(e.newValue ?? ""));
  };

  /** Excel'den kopyalanan sekmeli bloğu odaklı hücreden itibaren yapıştırır. */
  const yapistir = (e: React.ClipboardEvent) => {
    const api: GridApi<BordroSatiri> | undefined = gridRef.current?.api;
    const odak = api?.getFocusedCell();
    if (!api || !odak || !duzenlenebilir || api.getEditingCells().length) return;
    e.preventDefault();
    const satirlar = e.clipboardData.getData("text/plain").replace(/\r/g, "").replace(/\n$/, "").split("\n").map((s) => s.split("\t"));
    const kolonlar = api.getAllDisplayedColumns();
    const ilkKolon = kolonlar.indexOf(odak.column);
    const degisen = new Map<string, PuantajKaydi>();
    let atlanan = 0;
    try {
      satirlar.forEach((hucreler, i) => {
        const dugum = api.getDisplayedRowAtIndex(odak.rowIndex + i);
        if (!dugum?.data || dugum.rowPinned || !satirDuzenlenebilir(dugum.data)) return;
        const p = degisen.get(dugum.data.anahtar)?.puantaj ?? puantajKopyasi(dugum.data);
        hucreler.forEach((metin, j) => {
          const yaz = yazicilar.get(kolonlar[ilkKolon + j]?.getColId() ?? "");
          if (yaz) yaz(p, metin.trim());
          else atlanan++;
        });
        degisen.set(dugum.data.anahtar, { personelId: dugum.data.personelId, istihdamId: dugum.data.istihdamId, puantaj: p });
      });
    } catch (err) {
      toast.error(`Yapıştırılamadı: ${hataMesaji(err)}`);
      return;
    }
    if (atlanan) toast.info(`${atlanan} hücre giriş sütunu olmadığı için atlandı`);
    void kaydet(degisen);
  };

  const tekrar = useMemo(() => new Set(veri?.tekrarKalemleri ?? []), [veri?.tekrarKalemleri]);
  const kolonlar = useMemo<(ColDef<BordroSatiri> | ColGroupDef<BordroSatiri>)[]>(() => {
    const baslikGenisligi = (baslik: string, min = 84, maks = 128) =>
      Math.max(min, Math.min(maks, Math.ceil(baslik.length * 6.8) + 34));
    const girisSinifi = (p: { data?: BordroSatiri; node: { rowPinned?: string | null } }) =>
      !p.node.rowPinned && satirDuzenlenebilir(p.data) ? "tabular bordro-giris-hucre" : "tabular";
    const duzenle = (p: { data?: BordroSatiri; node: { rowPinned?: string | null } }) => !p.node.rowPinned && satirDuzenlenebilir(p.data);

    const tutarKolon = (
      colId: string,
      tamAd: string,
      al: (p: PuantajGirdi) => number,
      grupGosterim?: "open" | "closed",
    ): ColDef<BordroSatiri> => {
      const kisa = kisaKalemAdi(tamAd);
      return {
        colId,
        headerName: kisa,
        headerTooltip: trYazimDuzeni(tamAd),
        width: baslikGenisligi(kisa, 84, 128),
        columnGroupShow: grupGosterim,
        ...SAYI_KOLONU,
        editable: duzenle,
        cellClass: (p) => cn(girisSinifi(p), p.data && !p.node.rowPinned
          && ((colId === `k:${AVANS}` && !p.data.puantaj.avansElle) || (colId === `k:${BES}` && !p.data.puantaj.besElle)
            || (ICRA.has(colId.slice(2)) && !p.data.puantaj.icraElle && Object.keys(p.data.icra ?? {}).length > 0)
            || (tekrar.has(colId) && !(p.data.puantaj.elleTekrar ?? []).includes(colId)))
          && "italic text-sky-700 dark:text-sky-400"),
        tooltipValueGetter: ICRA.has(colId.slice(2))
          ? (p) => (p.data && !p.node?.rowPinned
            ? (p.data.puantaj.icraElle ? "Elle girildi; icra dosyaları bu ay uygulanmaz. Otomatiğe dönmek için hücreyi boşaltın."
              : Object.keys(p.data.icra ?? {}).length ? "Otomatik: personel kartındaki icra/nafaka dosyalarından (nafaka önce, haciz netin 1/4'ü)."
              : "Dosya yoksa elle girilir (personel kartı > İcra / nafaka).")
            : undefined)
          : CIKIS.has(colId.slice(2))
          ? (p) => {
            if (!p.data || p.node?.rowPinned) return undefined;
            const yeniden = colId === "o:İHBAR TAZMİNATI"
              ? "İhbar normalde Tazminat Bordrosu'ndadır; oraya almak için İşten çıkış penceresinde istisna kutusunu kaldırıp kaydedin."
              : "Çıkış hesabındaki tutarı yeniden yazmak için çıkışı geri alıp yeniden kaydedin.";
            if (!al(p.data.puantaj)) return p.data.puantaj.cikisElle && p.data.istenCikis ? `Çıkış ödemesi bu satırda yok; elle değiştirilmiş. ${yeniden}` : undefined;
            return `${p.data.puantaj.cikisElle ? "Bu satırın çıkış ödemeleri elle değiştirildi." : "İşten çıkış kaydından geldi."} Silmek için hücreyi boşaltın. ${yeniden}`;
          }
          : tekrar.has(colId)
          ? (p) => {
            if (!p.data || p.node?.rowPinned) return undefined;
            const k = p.data.tekrar?.[colId];
            const kaynak = k ? `${tl(kurustanSayi(k.kurus))} (${k.donem.split("-").reverse().join("/")})` : "yok";
            return (p.data.puantaj.elleTekrar ?? []).includes(colId)
              ? `Her ay tekrarlanır. Elle girildi; sonraki aylara bu tutar gelir (0 = durur). Boşaltınca önceki aydan gelir: ${kaynak}.`
              : `Her ay tekrarlanır: önceki aydan otomatik (${kaynak}). Değiştirmek için yazın, durdurmak için 0 yazın.`;
          }
          : colId === `k:${AVANS}`
          ? (p) => (p.data && !p.node?.rowPinned
            ? (p.data.puantaj.avansElle ? `Elle girildi (avans kayıtları: ${tl(kurustanSayi(p.data.avansKurus))}). Otomatiğe dönmek için hücreyi boşaltın.` : "Otomatik: avans kayıtlarından")
            : undefined)
          : colId === `k:${BES}`
            ? (p) => (p.data && !p.node?.rowPinned
              ? (p.data.puantaj.besElle ? "Elle girildi. Otomatiğe dönmek için hücreyi boşaltın." : "Otomatik: karttaki BES ayarından (SGK matrahı × oran, tam TL)")
              : undefined)
            : undefined,
        valueGetter: (p) => (p.data ? kurustanSayi(al(p.data.puantaj)) : ""),
        filterValueGetter: (p) => (p.data ? al(p.data.puantaj) / 100 : null),
        valueFormatter: (p) => (Number(p.value) ? tl(p.value as string) : ""),
      };
    };

    const sonucKolon = (s: (typeof SONUC_SUTUNLARI)[number]): ColDef<BordroSatiri> => ({
      colId: `s:${s.alanlar.join("+")}`,
      headerName: s.kisa,
      headerTooltip: s.tam,
      width: baslikGenisligi(s.kisa, 86, 120),
      columnGroupShow: s.herZaman ? undefined : "open",
      headerComponentParams: {
        innerHeaderComponent: IkonluBaslik,
        innerHeaderComponentParams: { ikon: s.ikon, ikonSinif: s.ikonSinif },
      },
      ...SAYI_KOLONU,
      cellClass: cn("tabular", s.sinif),
      valueGetter: (p: ValueGetterParams<BordroSatiri>) => {
        if (!p.data?.sonuc) return null;
        if (s.alanlar[0]?.startsWith("sgkDevir") && !p.node?.rowPinned && !p.data.sgkDevir) return null;
        return sonucAlani(p.data, ...s.alanlar);
      },
      filterValueGetter: (p) => {
        if (!p.data?.sonuc) return null;
        if (s.alanlar[0]?.startsWith("sgkDevir") && !p.node?.rowPinned && !p.data.sgkDevir) return null;
        return sonucAlani(p.data, ...s.alanlar) / 100;
      },
      valueFormatter: (p) => (p.value === null ? "" : tl(kurustanSayi(p.value as number))),
    });

    const odemeCocuklari: ColDef<BordroSatiri>[] = [
      ...(odemeSutunlari.length >= 2 ? [{
        colId: "o:__toplam",
        headerName: "Ek Öd. Top.",
        headerTooltip: "Toplam Ek Ödemeler (Net)",
        width: 102,
        columnGroupShow: "closed" as const,
        ...SAYI_KOLONU,
        cellClass: "tabular font-medium text-emerald-700 dark:text-emerald-400",
        valueGetter: (p: ValueGetterParams<BordroSatiri>) =>
          p.data ? Object.values(p.data.puantaj.odemeler).reduce((t, v) => t + v, 0) : 0,
        filterValueGetter: (p: ValueGetterParams<BordroSatiri>) =>
          p.data ? Object.values(p.data.puantaj.odemeler).reduce((t, v) => t + v, 0) / 100 : null,
        valueFormatter: (p: { value: unknown }) => (Number(p.value) ? tl(kurustanSayi(p.value as number)) : ""),
      } satisfies ColDef<BordroSatiri>] : []),
      ...odemeSutunlari.map((a) =>
        tutarKolon(`o:${a}`, a, (p) => p.odemeler[a] ?? 0, odemeSutunlari.length >= 2 ? "open" : undefined),
      ),
    ];

    const kesintiCocuklari: ColDef<BordroSatiri>[] = [
      ...(kesintiSutunlari.length >= 2 ? [{
        colId: "k:__toplam",
        headerName: "Kesinti Top.",
        headerTooltip: "Toplam Kesintiler",
        width: 102,
        columnGroupShow: "closed" as const,
        ...SAYI_KOLONU,
        cellClass: "tabular font-medium text-rose-700 dark:text-rose-400",
        valueGetter: (p: ValueGetterParams<BordroSatiri>) =>
          p.data ? Object.values(p.data.puantaj.kesintiler).reduce((t, v) => t + v, 0) : 0,
        filterValueGetter: (p: ValueGetterParams<BordroSatiri>) =>
          p.data ? Object.values(p.data.puantaj.kesintiler).reduce((t, v) => t + v, 0) / 100 : null,
        valueFormatter: (p: { value: unknown }) => (Number(p.value) ? tl(kurustanSayi(p.value as number)) : ""),
      } satisfies ColDef<BordroSatiri>] : []),
      ...kesintiSutunlari.map((a) =>
        tutarKolon(`k:${a}`, a, (p) => p.kesintiler[a] ?? 0, kesintiSutunlari.length >= 2 ? "open" : undefined),
      ),
    ];

    return [
      ...(firma ? [] : [{ colId: "firma", headerName: "Firma", width: 84, pinned: "left", ...LISTE_SUZGEC, valueGetter: (p) => (p.node?.rowPinned ? "" : (p.data as Partial<FirmaBilgisi> | undefined)?.firmaKod ?? "") } satisfies ColDef<BordroSatiri>]),
      { colId: "sicil", field: "sicilNo", headerName: "Sicil", width: 58, pinned: "left", ...ORTA_KOLON, valueFormatter: (p) => (p.value as string) || "—" },
      {
        colId: "adSoyad", headerName: "Ad Soyad", width: 155, pinned: "left",
        valueGetter: (p) => (p.data ? (p.node?.rowPinned ? "TOPLAM" : `${kisiKilitli.includes(p.data.personelId) ? "🔒 " : ""}${p.data.ad} ${p.data.soyad}`) : ""),
        cellClass: (p) => (p.data?.hata ? "text-destructive" : undefined),
        tooltipValueGetter: (p) => p.data?.hata ?? `Devir: ${p.data?.devirKaynagi ?? ""}`,
      },
      { colId: "brd", field: "brd", headerName: "BRD", width: 150, cellClass: "font-mono text-xs" },
      { colId: "sube", field: "subeAdi", headerName: "Şube", width: 112, ...LISTE_SUZGEC, hide: (new Set(veri?.satirlar.map((s) => s.subeId))).size < 2 },
      {
        colId: "ucret", headerName: "Ücret", width: 92, ...SAYI_KOLONU, cellClass: "tabular text-muted-foreground",
        valueGetter: (p) => (p.data && !p.node?.rowPinned ? kurustanSayi(p.data.ucretKurus) : ""),
        filterValueGetter: (p) => (p.data && !p.node?.rowPinned ? p.data.ucretKurus / 100 : null),
        tooltipValueGetter: (p) => (p.data && !p.node?.rowPinned ? (p.data.tahakkukSekli === "BRÜT" ? "Brüt ücret" : "Net ücret") : undefined),
        valueFormatter: (p) => (p.value ? tl(p.value as string) : ""),
      },
      {
        groupId: "puantaj",
        headerName: "Puantaj",
        openByDefault: true,
        headerGroupComponent: KatlanirGrupBaslik,
        headerGroupComponentParams: { ikon: Clock, ton: "birincil", aciklama: "Puantaj sütunlarını aç / daralt" },
        children: [
          {
            colId: "gun", headerName: "Gün", width: 56, ...SAYI_KOLONU, editable: duzenle,
            cellClass: (p) => cn(girisSinifi(p), p.data && !p.node.rowPinned && p.data.izin?.eksikGun && !p.data.puantaj.primGunuElle && "italic text-sky-700 dark:text-sky-400",
              p.data?.puantaj.primGunuElle && p.data.puantaj.primGunu !== p.data.otomatikGun && "font-semibold"),
            valueGetter: (p) => p.data?.puantaj.primGunu,
            tooltipValueGetter: (p) => {
              if (!p.data || p.node?.rowPinned) return undefined;
              return p.data.puantaj.primGunuElle
                ? `Elle girildi (otomatik: ${p.data.otomatikGun}). Otomatiğe dönmek için hücreyi boşaltın.`
                : `Otomatik${p.data.izin?.eksikGun ? ` (izinden ${p.data.izin.eksikGun} gün eksik)` : ""}`;
            },
          },
          {
            colId: "izin", headerName: "İzin", width: 90, columnGroupShow: "open",
            valueGetter: (p) => (p.data?.izin ? `${p.data.izin.ozet}${p.data.izin.neden ? ` · ${p.data.izin.neden}` : ""}` : ""),
            tooltipValueGetter: (p) => (p.data?.izin
              ? `${p.data.izin.ozet}${p.data.izin.neden ? `\nSGK eksik gün nedeni: ${p.data.izin.neden}` : ""}\nİzinler "İzin & Avans" ekranından girilir.` : undefined),
            cellClass: "text-xs text-muted-foreground",
          },
          {
            colId: "fm1", headerName: "FM 1", headerTooltip: "Fazla Mesai 1 (saat)", width: 72, columnGroupShow: "open",
            ...SAYI_KOLONU, editable: duzenle, cellClass: girisSinifi,
            valueGetter: (p) => p.data?.puantaj.fm1Saat, valueFormatter: (p) => (Number(p.value) ? String(p.value).replace(".", ",") : ""),
          },
          {
            colId: "fm2", headerName: "FM 2", headerTooltip: "Fazla Mesai 2 (saat)", width: 72, columnGroupShow: "open",
            ...SAYI_KOLONU, editable: duzenle, cellClass: girisSinifi,
            valueGetter: (p) => p.data?.puantaj.fm2Saat, valueFormatter: (p) => (Number(p.value) ? String(p.value).replace(".", ",") : ""),
          },
        ],
      },
      ...(odemeSutunlari.length ? [{
        groupId: "odemeler",
        headerName: "Ek Ödemeler",
        openByDefault: odemeSutunlari.length <= 4,
        headerGroupComponent: KatlanirGrupBaslik,
        headerGroupComponentParams: { ikon: CirclePlus, ton: "yesil", aciklama: "Ek ödemeler (net) — aç / daralt" },
        children: odemeCocuklari,
      }] : []),
      ...(kesintiSutunlari.length ? [{
        groupId: "kesintiler",
        headerName: "Kesintiler",
        openByDefault: kesintiSutunlari.length <= 4,
        headerGroupComponent: KatlanirGrupBaslik,
        headerGroupComponentParams: { ikon: CircleMinus, ton: "kirmizi", aciklama: "Kesintiler — aç / daralt" },
        children: kesintiCocuklari,
      }] : []),
      {
        groupId: "hesap",
        headerName: "Hesap",
        openByDefault: false,
        headerGroupComponent: KatlanirGrupBaslik,
        headerGroupComponentParams: { ikon: Calculator, ton: "mor", aciklama: "Hesap ayrıntıları — aç / daralt" },
        children: SONUC_SUTUNLARI.map(sonucKolon),
      },
    ];
  }, [satirDuzenlenebilir, odemeSutunlari, kesintiSutunlari, veri, tekrar, firma, kisiKilitli]);

  const toplam = useMemo<BordroSatiri[]>(() => {
    if (!gorunen?.satirlar.length) return [];
    const s = gorunen.satirlar;
    const topla = (al: (x: BordroSatiri) => Record<string, number>) => {
      const o: Record<string, number> = {};
      for (const x of s) for (const [k, v] of Object.entries(al(x))) o[k] = (o[k] ?? 0) + v;
      return o;
    };
    const alanlar = [...new Set(SONUC_SUTUNLARI.flatMap((x) => x.alanlar))];
    const sonuc = Object.fromEntries(alanlar.map((a) => [a, kurustanSayi(s.reduce((t, x) => t + sonucAlani(x, a), 0))]));
    return [{
      ...s[0]!, personelId: null as unknown as number, istihdamId: null, anahtar: "toplam", subeAdi: "", brd: "", hata: null, sonuc, izin: null, tekrar: {},
      puantaj: { primGunu: null as unknown as number, fm1Saat: "", fm2Saat: "", odemeler: topla((x) => x.puantaj.odemeler), kesintiler: topla((x) => x.puantaj.kesintiler) },
    }];
  }, [gorunen]);

  const cikti = useCallback(async (
    tur: "dokum" | "pusula" | "excel",
    ozelIdler?: number[],
    tasarim?: BordroCiktiTasarimi,
  ) => {
    if (!hedefler.length) return;
    setUretiliyor(true);
    try {
      const secimsiz = !(ozelIdler ?? secili).length;
      const kisiler = secimsiz && seciliYerler.length ? [...new Set(gorunen!.satirlar.map((s) => s.personelId))] : ozelIdler ?? secili;
      // Her firma için ayrı çıktı: firmaların bordrosu tek dosyada birleşmez
      const sonuc: string[] = [];
      for (const f of hedefler) {
        const firmaKisileri = new Set((veri?.satirlar ?? []).filter((s) => satirFirmaId(s) === f.id).map((s) => s.personelId));
        const idler = kisiler.filter((k) => firmaKisileri.has(k));
        if (kisiler.length && !idler.length) continue;          // seçimde bu firmadan kimse yok
        if (!kisiler.length && !firmaKisileri.size) continue;   // bu firmanın bu ay bordrosu yok
        const yol = await window.api["bordro:cikti"](f.id, donem.yil, donem.ay, tur, idler.length ? idler : undefined, tasarim);
        if (yol) sonuc.push(yol.split(/[\\/]/).pop()!);
      }
      if (sonuc.length) toast.success(sonuc.length === 1 ? `Kaydedildi: ${sonuc[0]}` : `${sonuc.length} firma için kaydedildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setUretiliyor(false);
    }
  }, [hedefler, veri, satirFirmaId, donem, secili, seciliYerler, gorunen]);

  const hizliCikti = useCallback(async (tur: "pusula" | "excel", personelIdler: number[]) => {
    await cikti(tur, personelIdler);
  }, [cikti]);

  const seciliKisiObjeleri = useMemo(() => {
    if (!veri || !secili.length) return [];
    const seen = new Set<number>();
    const sonuc: Array<{ id: number; ad: string }> = [];
    for (const s of veri.satirlar) {
      if (secili.includes(s.personelId) && !seen.has(s.personelId)) {
        seen.add(s.personelId);
        sonuc.push({ id: s.personelId, ad: `${s.ad} ${s.soyad}` });
      }
    }
    return sonuc;
  }, [veri, secili]);

  /** Araç çubuğundan çıktı: işaretli kişiler; işaret yoksa kart görünümünde açık kişi, tabloda üstünde durulan satır. Kapsam pencerede hep görünür. */
  const ciktiPenceresi = useCallback((tur: "dokum" | "pusula" | "excel") => {
    let kisiler = seciliKisiObjeleri;
    const api = gridRef.current?.api;
    const odak = bordroGorunumu === "tablo" ? api?.getFocusedCell() : null;
    const satir = bordroGorunumu === "kart"
      ? gorunen?.satirlar.find((s) => s.anahtar === kartSeciliAnahtar)
      : kisiler.length || !odak || odak.rowPinned ? undefined : api?.getDisplayedRowAtIndex(odak.rowIndex)?.data;
    if (satir) kisiler = [{ id: satir.personelId, ad: `${satir.ad} ${satir.soyad}` }];
    setCiktiModal({ tur, kisiler });
  }, [seciliKisiObjeleri, bordroGorunumu, gorunen, kartSeciliAnahtar]);

  const kalemEkle = useCallback((tur: "odeme" | "kesinti", ad: string) => {
    if (tur === "odeme") setEkOdemeler((e) => (e.includes(ad) ? e : [...e, ad]));
    else setEkKesintiler((e) => (e.includes(ad) ? e : [...e, ad]));
  }, []);

  const gruplariDegistir = () => {
    const api = gridRef.current?.api;
    if (!api) return;
    const hedef = !gruplarAcik;
    for (const id of ["puantaj", "odemeler", "kesintiler", "hesap"]) {
      try { api.setColumnGroupOpened(id, hedef); } catch { /* grup yoksa geç */ }
    }
    setGruplarAcik(hedef);
  };

  const ayDegistir = (fark: number) => {
    const t = donem.yil * 12 + (donem.ay - 1) + fark;
    setDonem({ yil: Math.floor(t / 12), ay: (t % 12) + 1 });
  };

  const kisiKilitIslemi = async (kilitle: boolean) => {
    if (!firma || !secili.length) return;
    try {
      await window.api["bordro:kisiKilidi"](firma.id, donem.yil, donem.ay, secili, kilitle);
      toast.success(`${secili.length} kişi ${kilitle ? "kilitlendi" : "kilidi açıldı"}.`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const kilitIslemi = async () => {
    try {
      if (onay === "tumKilitle" || onay === "tumAc" || onay === "tumYilKilitle" || onay === "tumYilAc") {
        // Her firma kendi başına işlenir; biri başarısız olursa diğerleri sürer, sonunda özet verilir
        const yilMi = onay === "tumYilKilitle" || onay === "tumYilAc";
        const kilitle = onay === "tumKilitle" || onay === "tumYilKilitle";
        let tamam = 0;
        const hatalar: string[] = [];
        for (const f of firmalar.filter((x) => kilitFirmalari.has(x.id))) {
          try {
            if (yilMi) await window.api["bordro:yilKilidi"](f.id, donem.yil, kilitle);
            else if (kilitle) await window.api["bordro:kilitle"](f.id, donem.yil, donem.ay);
            else await window.api["bordro:kilidiAc"](f.id, donem.yil, donem.ay);
            tamam++;
          } catch (e) { hatalar.push(`${f.kod}: ${hataMesaji(e)}`); }
        }
        if (tamam) toast.success(`${tamam} firmada ${yilMi ? `${donem.yil} yılı` : donemEtiketi} ${kilitle ? "kilitlendi" : "açıldı"}.`);
        if (hatalar.length) toast.error(`${hatalar.length} firmada işlem yapılamadı`, { description: hatalar.slice(0, 5).join("\n") });
        await yukle();
        return;
      }
      if (!firma) return;
      if (onay === "yilKilitle" || onay === "yilAc") {
        const aylar = await window.api["bordro:yilKilidi"](firma.id, donem.yil, onay === "yilKilitle");
        toast.success(`${donem.yil} yılında ${aylar.length} ay ${onay === "yilKilitle" ? "kilitlendi" : "açıldı"}.`);
        await yukle();
        return;
      }
      if (onay === "kilitle") await window.api["bordro:kilitle"](firma.id, donem.yil, donem.ay);
      else await window.api["bordro:kilidiAc"](firma.id, donem.yil, donem.ay);
      toast.success(onay === "kilitle" ? `${AYLAR[donem.ay - 1]} ${donem.yil} bordrosu kilitlendi` : "Kilit açıldı");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  if (!firmalar.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <Building2 className="size-8" />
        <p>Bordro için önce bir firma ekleyin.</p>
        <Button variant="outline" size="sm" onClick={() => git("firmalar")}>Firmalara git</Button>
      </div>
    );
  }

  const kayitsiz = veri?.satirlar.filter((s) => !s.kayitli).length ?? 0;
  const eklenebilirOdeme = (veri?.odemeTanimlari ?? []).filter((a) => !odemeSutunlari.includes(a));
  const eklenebilirKesinti = (veri?.kesintiTanimlari ?? []).filter((a) => !kesintiSutunlari.includes(a));
  const toplamNetKurus = guncel && gorunen ? gorunen.satirlar.reduce((t, s) => t + sonucAlani(s, "netOdenecek"), 0) : 0;
  const toplamMaliyetKurus = guncel && gorunen ? gorunen.satirlar.reduce((t, s) => t + sonucAlani(s, "toplamMaliyet"), 0) : 0;
  const donemEtiketi = `${AYLAR[donem.ay - 1]} ${donem.yil}`;

  const panelSatiri = (gorunen ?? veri)?.satirlar.find((x) => x.anahtar === (odakAnahtar ?? kartSeciliAnahtar)) ?? ((gorunen ?? veri)?.satirlar.find((x) => secili.includes(x.personelId)));
  const uyariSayisi = panelSatiri ? (panelSatiri.hata ? 1 : 0) + (panelSatiri.kayitli ? 0 : 1) + (panelSatiri.puantaj.primGunu !== panelSatiri.otomatikGun ? 1 : 0) : 0;
  const cikOge = (id: string, ad: string, ikon: LucideIcon, tur: "dokum" | "pusula" | "excel"): SeritOge => ({ id, ad: `${ad}${bordroGorunumu === "tablo" && secili.length ? ` (${secili.length})` : ""}`, ikon, devreDisi: uretiliyor, onClick: () => ciktiPenceresi(tur) });
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      { ad: "Görünüm", ogeler: [
        { id: "g-bordro", ad: "Bordro", ikon: FileText, secili: gorunum === "bordro", onClick: () => setGorunum("bordro") },
        { id: "g-sgk", ad: "SGK devri", ikon: Landmark, secili: gorunum === "sgk", onClick: () => setGorunum("sgk") },
        { id: "g-odeme", ad: "Ödeme takibi", ikon: Wallet, secili: gorunum === "odeme", onClick: () => setGorunum("odeme") },
        ...(gorunum === "bordro" ? [{ id: "g-tablo", ad: "Tablo", ikon: Table2, secili: bordroGorunumu === "tablo", onClick: () => bordroGorunumuSec("tablo") }, { id: "g-kart", ad: "Kart", ikon: LayoutList, secili: bordroGorunumu === "kart", onClick: () => bordroGorunumuSec("kart") }] : []),
      ] },
      ...(gorunum === "bordro" ? [{ ad: "Girdi", ogeler: [
        { id: "yer", ad: "Yer", ozel: <>{yerSecici}</> },
        ...(duzenlenebilir && eklenebilirOdeme.length > 0 ? [{ id: "ekodeme", ad: "Ek ödeme", ozel: <Secim className="h-6 w-36" deger={null} yerTutucu="+ Ek ödeme" degisti={(v) => { if (!v) return; setEkOdemeler((x) => [...x, v]); setTimeout(() => gridRef.current?.api?.setColumnGroupOpened("odemeler", true), 0); }} secenekler={eklenebilirOdeme} /> }] : []),
        ...(duzenlenebilir && eklenebilirKesinti.length > 0 ? [{ id: "ekkes", ad: "Kesinti", ozel: <Secim className="h-6 w-32" deger={null} yerTutucu="+ Kesinti" degisti={(v) => { if (!v) return; setEkKesintiler((x) => [...x, v]); setTimeout(() => gridRef.current?.api?.setColumnGroupOpened("kesintiler", true), 0); }} secenekler={eklenebilirKesinti} /> }] : []),
      ] }] : []),
      ...(gorunum !== "sgk" && veri && guncel && veri.satirlar.length > 0 ? [{ ad: "Çıktı", ogeler: [
        ...(izinli("cikti.dokum") ? [cikOge("c-dokum", "Bordro", FileText, "dokum")] : []),
        ...(izinli("cikti.pusula") ? [cikOge("c-pusula", "Pusula", Receipt, "pusula")] : []),
        cikOge("c-excel", "Excel", FileSpreadsheet, "excel"),
      ] }] : []),
      ...(!saltOkunur && izinli("bordro.kilitle") && veri && guncel ? [{ ad: "Kilit", ogeler: [{ id: "kilit", ad: "Kilit", ozel: <KilitMenusu donemEtiketi={donemEtiketi} yil={donem.yil} firmaVar={!!firma} kilitli={kilitli} aySatirVar={!!veri.satirlar.length} sec={setOnay}
        seciliKisi={firma ? secili.length : 0} kilitliKisi={kisiKilitli.length} kisiKilidi={(k) => void kisiKilitIslemi(k)} /> }] }] : []),
    ] },
    { id: "gorunum", ad: "Görünüm", gruplar: [
      { ad: "Tablo", ogeler: [{ id: "grup", ad: gruplarAcik ? "Grupları daralt" : "Grupları aç", ikon: ChevronsDownUp, devreDisi: gorunum !== "bordro" || bordroGorunumu !== "tablo", onClick: gruplariDegistir }] },
      { ad: "Pencere", ogeler: [{ id: "pan", ad: "Sağ panel (Ctrl+J)", ikon: PanelRight, secili: panel.acik, onClick: panel.degistir }] },
    ] },
  ];
  return (
    <PanelKabuk panel={panel} sekmeler={bordroPanelSekmeleri(panelSatiri, uyariSayisi)} baglam={panelSatiri ? <b>{panelSatiri.ad} {panelSatiri.soyad}</b> : <span className="text-muted-foreground">{donemEtiketi}</span>} className="h-full">
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 py-2">
      <Serit anahtar="bordro" sekmeler={seritSekmeleri}
        sol={<div className="mr-2 flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-6" onClick={() => ayDegistir(-1)} title="Önceki ay"><ChevronLeft /></Button>
          <Secim className="h-6 w-32" deger={String(donem.ay)} degisti={(v) => setDonem({ ...donem, ay: Number(v) })} secenekler={AYLAR.map((a, i) => ({ deger: String(i + 1), etiket: a }))} />
          <Secim className="h-6 w-24" deger={String(donem.yil)} degisti={(v) => setDonem({ ...donem, yil: Number(v) })} secenekler={[2025, 2026, 2027].map(String)} />
          <Button size="icon" variant="outline" className="size-6" onClick={() => ayDegistir(1)} title="Sonraki ay"><ChevronRight /></Button>
        </div>}
        sag={<div className="mr-1 flex items-center gap-1.5">
          {yukleniyor && !guncel && <Badge variant="secondary" className="gap-1" data-hesaplaniyor><Loader2 className="size-3 animate-spin" /> Hesaplanıyor…</Badge>}
          {veri && guncel && (kilitli
            ? <Badge className="gap-1"><Lock className="size-3" /> Kilitli {veri.kilitZamani?.slice(0, 16).replace("T", " ")}</Badge>
            : <Badge variant="secondary">Taslak{kayitsiz ? ` · ${kayitsiz} kişi girişsiz` : ""}</Badge>)}
          <PanelDugmesi panel={panel} />
        </div>} />

      {hedefler.map((f) => (
        <ModulOnerileri key={f.id} firmaId={f.id} firmaKod={firma ? undefined : f.kod} yil={donem.yil} ay={donem.ay} donemEtiketi={donemEtiketi}
          kilitli={firma ? kilitli : firmaDurum[f.id] === "KİLİTLİ"} saltOkunur={saltOkunur} degisti={yukle} />
      ))}

      {gorunum === "sgk" ? (
        guncel && veri && <SgkDevri veri={veri} />
      ) : gorunum === "odeme" ? (
        // Ödeme takibi firma bazlıdır: Tüm firmalar'da her firma kendi bölümünde, değerleri ayrı tutulur
        <div className="space-y-4">
          {hedefler.map((f) => (
            <div key={f.id} className="space-y-1">
              {!firma && <h3 className="text-sm font-semibold">{f.kod} — {f.unvan}</h3>}
              <OdemeTakibi firmaId={f.id} yil={donem.yil} ay={donem.ay} donemEtiketi={donemEtiketi} saltOkunur={saltOkunur} bordroYenile={yukle} />
            </div>
          ))}
        </div>
      ) : (
        <>
          {bordroGorunumu === "kart" ? (
            veri && guncel ? (
              <BordroKartGorunumu
                veri={gorunen!}
                donemEtiketi={donemEtiketi}
                duzenlenebilir={duzenlenebilir}
                uretiliyor={uretiliyor}
                odemeSutunlari={odemeSutunlari}
                kesintiSutunlari={kesintiSutunlari}
                tekrar={tekrar}
                kisaKalemAdi={kisaKalemAdi}
                hucreYaz={hucreYaz}
                girisYenileme={girisYenileme}
                personelAc={personelAc}
                ciktiAc={(tur, kisiler) => setCiktiModal({ tur, kisiler })}
                hizliCikti={hizliCikti}
                kalemEkle={kalemEkle}
                seciliAnahtar={kartSeciliAnahtar}
                seciliAnahtarDegisti={setKartSeciliAnahtar}
              />
            ) : (
              <div className="flex min-h-80 flex-1 items-center justify-center rounded-xl border bg-card text-sm text-muted-foreground">
                {yukleniyor ? "Hesaplanıyor…" : `${donemEtiketi} ayında çalışan personel yok`}
              </div>
            )
          ) : (
            <VeriTablosu<BordroSatiri>
              gridRef={gridRef}
              baslik={`Aylık Bordro — ${donemEtiketi}`}
              altBaslik={firma?.kod ?? "Tüm firmalar"}
              aramaYerTutucu="Sicil, ad soyad, şube ara…"
              araclar={<>
                <span className="ml-auto hidden text-[11px] text-muted-foreground lg:inline">Gruplar:</span>
                <SutunGrupDugmesi api={gridRef.current?.api} ad="Ek Ödemeler" ton="yesil" sutunlar={odemeSutunlari.map((a) => ({ colId: `o:${a}`, etiket: kisaKalemAdi(a) }))} />
                <SutunGrupDugmesi api={gridRef.current?.api} ad="Kesintiler" ton="kirmizi" sutunlar={kesintiSutunlari.map((a) => ({ colId: `k:${a}`, etiket: kisaKalemAdi(a) }))} />
                <button
                  type="button"
                  data-bordro-gruplar
                  onClick={gruplariDegistir}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
                  title="Tüm sütun gruplarını aç / daralt"
                >
                  <ChevronsDownUp className="size-3.5" />
                  <span className="hidden lg:inline">{gruplarAcik ? "Grupları Daralt" : "Grupları Aç"}</span>
                </button>
              </>}
              onPaste={yapistir}
              rowData={gorunen?.satirlar ?? []}
              loading={yukleniyor && !guncel}
              pinnedBottomRowData={toplam}
              columnDefs={kolonlar}
              defaultColDef={{ resizable: true, sortable: true }}
              getRowId={(p) => p.data.anahtar ?? "toplam"}
              getRowClass={(p) => (p.node.rowPinned ? "font-semibold bg-muted/60" : p.data?.hata ? "bg-red-50 dark:bg-red-950/40" : undefined)}
              readOnlyEdit
              onCellEditRequest={hucreDegisti}
              rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false }}
              selectionColumnDef={{ pinned: "left", width: 36 }}
              onCellFocused={(e) => { const r = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex)?.data; if (r?.anahtar) setOdakAnahtar(r.anahtar); }}
              onCellClicked={(e) => { if (e.data?.anahtar && !e.node.rowPinned) panel.satirdan(); }}
              onSelectionChanged={(e) => setSecili([...new Set(e.api.getSelectedRows().map((r) => r.personelId))])}
              singleClickEdit
              stopEditingWhenCellsLoseFocus
              enterNavigatesVertically
              enterNavigatesVerticallyAfterEdit
              tooltipShowDelay={400}
              overlayNoRowsTemplate={`${donemEtiketi} ayında çalışan personel yok`}
              satirMenusu={({ satir, seciliSatirlar, colId }) => {
                const gorunenKisiler: Array<{ id: number; ad: string }> = [];
                const seen = new Set<number>();
                for (const r of seciliSatirlar) {
                  if (!seen.has(r.personelId)) {
                    seen.add(r.personelId);
                    gorunenKisiler.push({ id: r.personelId, ad: `${r.ad} ${r.soyad}` });
                  }
                }
                const idler = gorunenKisiler.map((k) => k.id);
                const yaz = satirDuzenlenebilir(satir) ? yazicilar.get(colId) : undefined;
                return [
                  { etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(satir.personelId) },
                  {
                    etiket: idler.length > 1 ? `Bordro çıktısı al… (${idler.length} kişi)` : "Bordro çıktısı al…",
                    ikon: Printer,
                    devreDisi: uretiliyor,
                    onClick: () => setCiktiModal({ tur: "dokum", kisiler: gorunenKisiler }),
                  },
                  {
                    etiket: idler.length > 1 ? `Ücret pusulası PDF (${idler.length} kişi)` : "Ücret pusulası (PDF)",
                    ikon: Receipt,
                    devreDisi: uretiliyor,
                    onClick: () => void cikti("pusula", idler),
                  },
                  {
                    etiket: idler.length > 1 ? `Bordro Excel aktar (${idler.length} kişi)` : "Bordro Excel aktar",
                    ikon: FileSpreadsheet,
                    devreDisi: uretiliyor,
                    onClick: () => void cikti("excel", idler),
                  },
                  ...(yaz ? [
                    { tur: "ayrac" as const },
                    {
                      etiket: CIKIS.has(colId.slice(2)) ? "Tutarı sil" : "Hücreyi otomatiğe döndür / temizle",
                      ikon: RotateCcw,
                      onClick: () => hucreYaz(satir, colId, ""),
                    },
                  ] : []),
                ];
              }}
            />
          )}

          <BordroBildirimleri
            veri={veri}
            guncel={guncel}
            kayitsiz={kayitsiz}
            kilitli={kilitli}
            toplamNetKurus={toplamNetKurus}
            toplamMaliyetKurus={toplamMaliyetKurus}
            kisiSayisi={guncel && gorunen ? gorunen.satirlar.length : 0}
            personelSec={(s) => {
              setKartSeciliAnahtar(s.anahtar);
              bordroGorunumuSec("kart");
            }}
          />

          <BordroCiktiModal
            acik={!!ciktiModal}
            kapat={() => setCiktiModal(null)}
            donemEtiketi={donemEtiketi}
            firmaKod={firma?.kod ?? "Tüm firmalar"}
            varsayilanTur={ciktiModal?.tur ?? "dokum"}
            seciliKisiler={ciktiModal?.kisiler ?? []}
            toplamKisi={guncel && gorunen ? new Set(gorunen.satirlar.map((s) => s.personelId)).size : 0}
            uretiliyor={uretiliyor}
            olustur={async (tur, personelIdler, tasarim) => {
              await cikti(tur, personelIdler ?? [], tasarim);
            }}
          />
        </>
      )}

      <Onay
        acik={!!onay}
        kapat={() => setOnay(null)}
        baslik={onay?.startsWith("tum") ? (onay === "tumKilitle" ? `Tüm firmalarda ${donemEtiketi} kilitlensin mi?` : onay === "tumAc" ? `Tüm firmalarda ${donemEtiketi} kilidi açılsın mı?` : onay === "tumYilKilitle" ? `Tüm firmalarda ${donem.yil} yılı kilitlensin mi?` : `Tüm firmalarda ${donem.yil} yıl kilitleri açılsın mı?`)
          : onay === "yilKilitle" ? `${donem.yil} yılının kayıtlı ayları kilitlensin mi?`
          : onay === "yilAc" ? `${donem.yil} yılının tüm ay kilitleri açılsın mı?` : onay === "kilitle" ? `${donemEtiketi} bordrosu kilitlensin mi?` : "Kilit açılsın mı?"}
        aciklama={onay?.startsWith("tum") ? "İşlenecek firmaları aşağıdan işaretleyin. Kilitlenemeyen firma (ör. önceki ay açık) atlanır ve sonunda listelenir. Açma işleminde bordrolar güncel kartlarla yeniden hesaplanır."
          : onay === "yilKilitle"
          ? "Önce yedek alınır. Kayıtlı taslak bulunan her ay tüm çalışanlar için yeniden hesaplanıp sırayla kilitlenir. Eksik satırlar varsayılan puantajla tamamlanır. Kayıtsız aylar atlanır."
          : onay === "yilAc" ? "Önce yedek alınır. Bu firmanın seçili yıldaki tüm kilitli ayları son aydan başlayarak düzenlemeye açılır. Kart değişiklikleri bordrolara yansır."
          : onay === "kilitle"
          ? "Tüm personelin bordrosu güncel kart bilgileriyle son kez hesaplanıp dondurulur. Sonraki ayın devreden matrahları bu aydan alınır."
          : "Bordro yeniden düzenlenebilir hale gelir ve personel kartındaki değişiklikler yansır. İşlem denetim izine yazılır."}
        onayMetni={onay?.startsWith("tum") ? (onay === "tumKilitle" || onay === "tumYilKilitle" ? "Kilitle" : "Kilidi aç") : onay === "yilKilitle" ? "Yılı kilitle" : onay === "yilAc" ? "Yıl kilitlerini aç" : onay === "kilitle" ? "Kilitle" : "Kilidi aç"}
        onayla={kilitIslemi}
        onayDevreDisi={!!onay?.startsWith("tum") && kilitFirmalari.size === 0}
        govde={onay?.startsWith("tum") ? (
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2 text-sm" data-kilit-firmalari>
            {firmalar.map((f) => (
              <label key={f.id} className="flex items-center gap-2">
                <input type="checkbox" checked={kilitFirmalari.has(f.id)} onChange={(e) => setKilitFirmalari((o) => { const y = new Set(o); if (e.target.checked) y.add(f.id); else y.delete(f.id); return y; })} />
                <b>{f.kod}</b><span className="truncate text-muted-foreground">{f.unvan}</span>
                <span className="ml-auto text-xs text-muted-foreground">{firmaDurum[f.id] === "KİLİTLİ" ? "şu an kilitli" : "taslak"}</span>
              </label>
            ))}
          </div>
        ) : undefined}
      />
    </div>
    </PanelKabuk>
  );
}
