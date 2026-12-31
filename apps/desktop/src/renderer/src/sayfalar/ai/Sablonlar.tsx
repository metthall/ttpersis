/**
 * Persis AI > Şablonlar: 6 çıktı biçimi (xlsx, pdf, docx, pptx, grafik, ui) için merkezi şablon kütüphanesi.
 * Tablo tipi ve tema ayarı, örnek dosyadan stil öğrenme, birebir iskelet yükleme, Firma Marka Kiti mirası ve canlı önizleme.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  FileType,
  LayoutTemplate,
  Loader2,
  Plus,
  Presentation,
  Save,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { kullaniciIzinleri } from "../../moduller";
import { csrfAl, csrfYenile, istek } from "../../web/api-istemci";
import { Bos } from "../prim/ortak";
import { Alan, ayni, ListeSatiri, useGecis } from "./ortak";

type SablonBicim = "xlsx" | "pdf" | "docx" | "pptx" | "grafik" | "ui";
type SablonYontem = "hazir" | "ogrenilen" | "iskelet";
type TabloTipi = "duz" | "kpi" | "gruplu" | "karsilastirma" | "pivot" | "karne" | "ikikat" | "coksekme";
type SablonTema = "marka" | "lacivert" | "antrasit" | "baski" | "yesil" | "ozel";
type Yogunluk = "compact" | "standard" | "wide";

interface SablonAyar {
  yogunluk?: Yogunluk;
  zebra?: boolean;
  kenarlik?: boolean;
  otofiltre?: boolean;
  sabitBaslik?: boolean;
  toplamSatiri?: boolean;
  paraBicimi?: boolean;
  yataySayfa?: boolean;
  fontAdi?: string;
  fontBoyut?: number;
  baslikRenk?: string;
  zebraRenk?: string;
  toplamRenk?: string;
  sekmeAdi?: string;
  baslangicHucresi?: string;
  yerTutucu?: string;
  altBilgi?: string;
  logoGoster?: boolean;
}

interface SablonKaydi {
  id: number;
  kod: string;
  ad: string;
  aciklama: string;
  bicim: SablonBicim;
  yontem: SablonYontem;
  tabloTipi: TabloTipi;
  tema: SablonTema;
  firmaId: number | null;
  markaKullan: boolean;
  ayar: SablonAyar;
  dosyaVar: boolean;
  dosyaBoyut: number | null;
  dosyaAdi: string | null;
  varsayilan: boolean;
  olusturan: string;
  guncelleme: string;
}

interface FormDurumu {
  id: number | null;
  kod: string;
  ad: string;
  aciklama: string;
  bicim: SablonBicim;
  yontem: SablonYontem;
  tabloTipi: TabloTipi;
  tema: SablonTema;
  firmaId: number | null;
  markaKullan: boolean;
  ayar: SablonAyar;
  varsayilan: boolean;
  dosyaVar: boolean;
  dosyaBoyut: number | null;
  dosyaAdi: string | null;
  dosyaBase64: string | null;
  dosyaSil: boolean;
}

interface CozumleSonucu {
  dosyaAdi: string;
  uzanti: string;
  bicim?: string;
  sekmeSayisi?: number;
  paragrafSayisi?: number;
  tabloSayisi?: number;
  fontAdi?: string;
  fontBoyut?: number;
  baslikRenk?: string;
  zebraRenk?: string;
  toplamRenk?: string;
  kenarlik?: boolean;
  zebra?: boolean;
  otofiltre?: boolean;
  sabitBaslik?: boolean;
  baslangicHucresi?: string;
  paraBicimi?: boolean;
  ornekSayiBicimi?: string;
  yataySayfa?: boolean;
  yogunluk?: Yogunluk;
}

const MAKS_DOSYA_BOYUT = 10 * 1024 * 1024;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const BICIMLER: ReadonlyArray<{ id: SablonBicim; ad: string; kisa: string; ikon: LucideIcon }> = [
  { id: "xlsx", ad: "Excel (.xlsx)", kisa: "Excel", ikon: FileSpreadsheet },
  { id: "pdf", ad: "PDF Rapor", kisa: "PDF", ikon: FileText },
  { id: "docx", ad: "Word (.docx)", kisa: "Word", ikon: FileType },
  { id: "pptx", ad: "PowerPoint (.pptx)", kisa: "Sunum", ikon: Presentation },
  { id: "grafik", ad: "Python Grafik", kisa: "Grafik", ikon: BarChart3 },
  { id: "ui", ad: "Etkileşimli UI", kisa: "HTML UI", ikon: Sparkles },
];

const TABLO_TIPLERI: ReadonlyArray<{ id: TabloTipi; ad: string; aciklama: string }> = [
  { id: "duz", ad: "Düz Liste", aciklama: "Standart başlık ve satır düzeni" },
  { id: "kpi", ad: "KPI Şeritli", aciklama: "Üstte özet kartlar, altta tablo" },
  { id: "gruplu", ad: "Gruplu Alt Toplam", aciklama: "Birim/bölüm bazlı kırılım ve ara toplam" },
  { id: "karsilastirma", ad: "Karşılaştırma", aciklama: "Dönem / önceki ay / fark sütunları" },
  { id: "pivot", ad: "Pivot Özet", aciklama: "Satır × sütun çapraz toplam matrisi" },
  { id: "karne", ad: "Yönetici Karnesi", aciklama: "Hedef, gerçekleşen ve durum göstergeli" },
  { id: "ikikat", ad: "Çift Başlıklı", aciklama: "Üst grup başlığı + alt detay sütunları" },
  { id: "coksekme", ad: "Çok Sekmeli Paket", aciklama: "Özet, detay ve not sayfaları bir arada" },
];

const TEMALAR: ReadonlyArray<{ id: SablonTema; ad: string; renk: string; zebra: string; toplam: string }> = [
  { id: "marka", ad: "Firma Markası", renk: "#1E5B84", zebra: "#F2F6FA", toplam: "#E1ECF4" },
  { id: "lacivert", ad: "Kurumsal Lacivert", renk: "#1B365D", zebra: "#F1F5F9", toplam: "#DCE6F2" },
  { id: "antrasit", ad: "Modern Antrasit", renk: "#1F1D1B", zebra: "#F5F4F2", toplam: "#E8E5E1" },
  { id: "baski", ad: "Baskı Siyah-Beyaz", renk: "#333333", zebra: "#F4F4F4", toplam: "#E5E5E5" },
  { id: "yesil", ad: "Zümrüt Yeşil", renk: "#1E5631", zebra: "#F0F7F2", toplam: "#DCECE1" },
  { id: "ozel", ad: "Özel Renk", renk: "#1E5B84", zebra: "#F2F6FA", toplam: "#E1ECF4" },
];

const YOGUNLUK_SECENEKLERI: ReadonlyArray<{ deger: Yogunluk; etiket: string }> = [
  { deger: "compact", etiket: "Sıkı (Daha çok satır)" },
  { deger: "standard", etiket: "Standart" },
  { deger: "wide", etiket: "Ferah (Sunum / baskı)" },
];

const VARSAYILAN_AYAR: SablonAyar = {
  yogunluk: "standard",
  zebra: true,
  kenarlik: true,
  otofiltre: true,
  sabitBaslik: true,
  toplamSatiri: true,
  paraBicimi: true,
  yataySayfa: false,
  logoGoster: true,
  fontAdi: "Calibri",
  fontBoyut: 10,
  baslikRenk: "#1E5B84",
  zebraRenk: "#F2F6FA",
  toplamRenk: "#E1ECF4",
  sekmeAdi: "",
  baslangicHucresi: "A4",
  yerTutucu: "{{VERI}}",
  altBilgi: "",
};

const yeniForm = (bicim: SablonBicim = "xlsx"): FormDurumu => ({
  id: null,
  kod: "",
  ad: "",
  aciklama: "",
  bicim,
  yontem: "hazir",
  tabloTipi: bicim === "xlsx" ? "kpi" : "duz",
  tema: "marka",
  firmaId: null,
  markaKullan: true,
  ayar: { ...VARSAYILAN_AYAR },
  varsayilan: false,
  dosyaVar: false,
  dosyaBoyut: null,
  dosyaAdi: null,
  dosyaBase64: null,
  dosyaSil: false,
});

const kayittanForm = (k: SablonKaydi): FormDurumu => ({
  id: k.id,
  kod: k.kod,
  ad: k.ad,
  aciklama: k.aciklama,
  bicim: k.bicim,
  yontem: k.yontem,
  tabloTipi: k.tabloTipi,
  tema: k.tema,
  firmaId: k.firmaId,
  markaKullan: k.markaKullan,
  ayar: { ...VARSAYILAN_AYAR, ...k.ayar },
  varsayilan: k.varsayilan,
  dosyaVar: k.dosyaVar,
  dosyaBoyut: k.dosyaBoyut,
  dosyaAdi: k.dosyaAdi,
  dosyaBase64: null,
  dosyaSil: false,
});

const kodUret = (metin: string): string =>
  metin
    .toLocaleLowerCase("tr-TR")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

const dosyaBoyutYaz = (b: number | null): string => {
  if (!b) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

const base64Oku = (dosya: File): Promise<string> =>
  new Promise((coz, red) => {
    const r = new FileReader();
    r.onload = () => {
      const sonuc = String(r.result ?? "");
      const idx = sonuc.indexOf(",");
      coz(idx >= 0 ? sonuc.slice(idx + 1) : sonuc);
    };
    r.onerror = () => red(new Error("Dosya okunamadı."));
    r.readAsDataURL(dosya);
  });

const renkSec = (f: FormDurumu): { ana: string; zebra: string; toplam: string } => {
  const t = TEMALAR.find((x) => x.id === f.tema) ?? TEMALAR[0]!;
  if (f.tema === "ozel") {
    return {
      ana: f.ayar.baslikRenk && HEX_RE.test(f.ayar.baslikRenk) ? f.ayar.baslikRenk : t.renk,
      zebra: f.ayar.zebraRenk && HEX_RE.test(f.ayar.zebraRenk) ? f.ayar.zebraRenk : t.zebra,
      toplam: f.ayar.toplamRenk && HEX_RE.test(f.ayar.toplamRenk) ? f.ayar.toplamRenk : t.toplam,
    };
  }
  return { ana: t.renk, zebra: t.zebra, toplam: t.toplam };
};

export default function Sablonlar() {
  if (kullaniciIzinleri() === null) {
    return <div className="p-8"><Bos>Şablonlar yalnız sunucu sürümünde çalışır.</Bos></div>;
  }
  return <Icerik />;
}

function Icerik() {
  const { firmalar } = useCalisma();
  const yonetebilir = Boolean(kullaniciIzinleri()?.includes("ai.yonet"));
  const [liste, setListe] = useState<SablonKaydi[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [bicimSuz, setBicimSuz] = useState<SablonBicim | "hepsi">("hepsi");
  const [seciliId, setSeciliId] = useState<number | null>(null);
  const [yeniMod, setYeniMod] = useState(false);
  const [form, setForm] = useState<FormDurumu | null>(null);
  const [sekme, setSekme] = useState<"stil" | "ogren" | "iskelet">("stil");
  const [kodElle, setKodElle] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [silAcik, setSilAcik] = useState(false);
  const [cozumleniyor, setCozumleniyor] = useState(false);
  const [cozumleHata, setCozumleHata] = useState<string | null>(null);
  const [cozumleSonuc, setCozumleSonuc] = useState<CozumleSonucu | null>(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  const ogrenRef = useRef<HTMLInputElement>(null);
  const iskeletRef = useRef<HTMLInputElement>(null);

  const yenile = useCallback(async (tercihId?: number | null) => {
    setYukleniyor(true);
    try {
      const r = await istek<{ liste: SablonKaydi[] }>("GET", "/api/ai/sablonlar");
      setListe(r.liste);
      setHata(null);
      if (tercihId !== undefined) {
        const hedef = r.liste.find((x) => x.id === tercihId) ?? r.liste[0] ?? null;
        if (hedef) {
          setYeniMod(false);
          setSeciliId(hedef.id);
          setForm(kayittanForm(hedef));
          setKodElle(true);
        } else {
          setSeciliId(null);
          setForm(null);
        }
      }
    } catch (e) {
      setHata(hataMesaji(e));
    } finally {
      setYukleniyor(false);
    }
  }, []);

  useEffect(() => {
    void yenile(null);
  }, [yenile]);

  const seciliKayit = useMemo(() => liste.find((x) => x.id === seciliId) ?? null, [liste, seciliId]);
  const baslangic = useMemo(() => (yeniMod ? yeniForm(bicimSuz === "hepsi" ? "xlsx" : bicimSuz) : seciliKayit ? kayittanForm(seciliKayit) : null), [yeniMod, seciliKayit, bicimSuz]);
  const kirli = Boolean(form && baslangic && !ayni(form, baslangic));
  const { gec, pencere } = useGecis(kirli);

  const suzulenListe = useMemo(
    () => (bicimSuz === "hepsi" ? liste : liste.filter((x) => x.bicim === bicimSuz)),
    [liste, bicimSuz],
  );

  const sablonSec = (k: SablonKaydi) => {
    gec(() => {
      setYeniMod(false);
      setSeciliId(k.id);
      setForm(kayittanForm(k));
      setKodElle(true);
      setCozumleSonuc(null);
      setCozumleHata(null);
      setSekme("stil");
    });
  };

  const yeniAc = () => {
    gec(() => {
      const f = yeniForm(bicimSuz === "hepsi" ? "xlsx" : bicimSuz);
      setYeniMod(true);
      setSeciliId(null);
      setForm(f);
      setKodElle(false);
      setCozumleSonuc(null);
      setCozumleHata(null);
      setSekme("stil");
    });
  };

  const ayarDegistir = <K extends keyof SablonAyar>(anahtar: K, deger: SablonAyar[K]) => {
    setForm((once) => (once ? { ...once, ayar: { ...once.ayar, [anahtar]: deger } } : once));
  };

  const kaydet = async () => {
    if (!form) return;
    if (form.ad.trim().length < 2) {
      toast.error("Şablon adı en az 2 karakter olmalıdır.");
      return;
    }
    const kod = form.kod.trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,60}$/.test(kod)) {
      toast.error("Şablon kodu 2–60 küçük harf, rakam, - veya _ olmalıdır.");
      return;
    }
    if (form.tema === "ozel" && form.ayar.baslikRenk && !HEX_RE.test(form.ayar.baslikRenk)) {
      toast.error("Başlık rengi #RRGGBB biçiminde olmalıdır.");
      return;
    }
    setKaydediliyor(true);
    try {
      const govde = {
        kod,
        ad: form.ad.trim(),
        aciklama: form.aciklama.trim(),
        bicim: form.bicim,
        yontem: form.yontem,
        tabloTipi: form.tabloTipi,
        tema: form.tema,
        firmaId: form.firmaId,
        markaKullan: form.markaKullan,
        ayar: form.ayar,
        varsayilan: form.varsayilan,
        ...(form.dosyaBase64 ? { dosyaBase64: form.dosyaBase64, dosyaAdi: form.dosyaAdi } : {}),
        ...(form.dosyaSil ? { dosyaSil: true } : {}),
      };
      if (form.id === null) {
        const r = await istek<{ id: number }>("POST", "/api/ai/sablonlar", govde);
        toast.success("Şablon kaydedildi");
        await yenile(r.id);
      } else {
        await istek("PUT", `/api/ai/sablonlar/${form.id}`, govde);
        toast.success("Şablon güncellendi");
        await yenile(form.id);
      }
      window.dispatchEvent(new Event("ai-modeller"));
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  const varsayilanYap = async () => {
    if (!form?.id) return;
    try {
      await istek("POST", `/api/ai/sablonlar/${form.id}/varsayilan`, { aktif: !form.varsayilan });
      toast.success(form.varsayilan ? "Varsayılanlık kaldırıldı" : `${form.bicim.toUpperCase()} için varsayılan yapıldı`);
      await yenile(form.id);
      window.dispatchEvent(new Event("ai-modeller"));
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sil = async () => {
    if (!form?.id) return;
    try {
      await istek("DELETE", `/api/ai/sablonlar/${form.id}`);
      toast.success("Şablon silindi");
      setSilAcik(false);
      await yenile(null);
      window.dispatchEvent(new Event("ai-modeller"));
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const stilCozumle = async (dosya: File) => {
    setCozumleHata(null);
    setCozumleSonuc(null);
    const ad = dosya.name.toLowerCase();
    if (!ad.endsWith(".xlsx") && !ad.endsWith(".docx")) {
      setCozumleHata("Stil öğrenme yalnız .xlsx ve .docx dosyalarını destekler.");
      return;
    }
    if (dosya.size > MAKS_DOSYA_BOYUT) {
      setCozumleHata("Örnek dosya 10 MB sınırını aşıyor.");
      return;
    }
    setCozumleniyor(true);
    try {
      const gonder = async (yinelendi = false): Promise<Response> => {
        const token = csrfAl();
        const r = await fetch("/api/ai/sablonlar/cozumle", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "x-dosya-adi": encodeURIComponent(dosya.name),
            ...(token ? { "x-csrf-token": token } : {}),
          },
          body: dosya,
        });
        if (r.status === 403 && !yinelendi) {
          const kopya = r.clone();
          let kod: string | undefined;
          try {
            const j = (await kopya.json()) as { hata?: string; kod?: string };
            kod = j?.hata ?? j?.kod;
          } catch { /* json değil */ }
          if (kod === "csrf-hatali" && (await csrfYenile()) === "ayni") return gonder(true);
        }
        return r;
      };
      const r = await gonder();
      const veri = (await r.json().catch(() => ({}))) as CozumleSonucu & { mesaj?: string };
      if (!r.ok) {
        if (r.status === 401) await csrfYenile();
        throw new Error(veri.mesaj ?? `Dosya çözümlenemedi (${r.status})`);
      }
      setCozumleSonuc(veri);
      toast.success("Dosyanın stil özellikleri çıkarıldı.");
    } catch (e) {
      setCozumleHata(hataMesaji(e));
    } finally {
      setCozumleniyor(false);
    }
  };

  const stiliUygula = () => {
    if (!cozumleSonuc) return;
    setForm((once) => {
      if (!once) return once;
      const yeniAyar: SablonAyar = {
        ...once.ayar,
        ...(cozumleSonuc.fontAdi ? { fontAdi: cozumleSonuc.fontAdi } : {}),
        ...(cozumleSonuc.fontBoyut ? { fontBoyut: cozumleSonuc.fontBoyut } : {}),
        ...(cozumleSonuc.baslikRenk ? { baslikRenk: cozumleSonuc.baslikRenk } : {}),
        ...(cozumleSonuc.zebraRenk ? { zebraRenk: cozumleSonuc.zebraRenk } : {}),
        ...(cozumleSonuc.toplamRenk ? { toplamRenk: cozumleSonuc.toplamRenk } : {}),
        ...(typeof cozumleSonuc.kenarlik === "boolean" ? { kenarlik: cozumleSonuc.kenarlik } : {}),
        ...(typeof cozumleSonuc.zebra === "boolean" ? { zebra: cozumleSonuc.zebra } : {}),
        ...(typeof cozumleSonuc.otofiltre === "boolean" ? { otofiltre: cozumleSonuc.otofiltre } : {}),
        ...(typeof cozumleSonuc.sabitBaslik === "boolean" ? { sabitBaslik: cozumleSonuc.sabitBaslik } : {}),
        ...(typeof cozumleSonuc.paraBicimi === "boolean" ? { paraBicimi: cozumleSonuc.paraBicimi } : {}),
        ...(typeof cozumleSonuc.yataySayfa === "boolean" ? { yataySayfa: cozumleSonuc.yataySayfa } : {}),
        ...(cozumleSonuc.baslangicHucresi ? { baslangicHucresi: cozumleSonuc.baslangicHucresi } : {}),
        ...(cozumleSonuc.yogunluk ? { yogunluk: cozumleSonuc.yogunluk } : {}),
      };
      const renkVar = Boolean(cozumleSonuc.baslikRenk && HEX_RE.test(cozumleSonuc.baslikRenk));
      return {
        ...once,
        yontem: "ogrenilen",
        ...(renkVar ? { tema: "ozel" as const } : {}),
        ayar: yeniAyar,
      };
    });
    toast.success("Çıkarılan stil şablona uygulandı; kaydetmeyi unutmayın.");
  };

  const iskeletYukle = async (dosya: File) => {
    if (!form) return;
    const alt = dosya.name.toLowerCase();
    const izinli = form.bicim === "xlsx" ? ".xlsx" : form.bicim === "docx" ? ".docx" : form.bicim === "pptx" ? ".pptx" : "";
    if (!izinli || !alt.endsWith(izinli)) {
      toast.error(`Bu biçim için yalnız ${izinli || "desteklenmeyen"} iskelet dosya yüklenebilir.`);
      return;
    }
    if (dosya.size > MAKS_DOSYA_BOYUT) {
      toast.error("İskelet dosya 10 MB sınırını aşıyor.");
      return;
    }
    try {
      const b64 = await base64Oku(dosya);
      setForm((once) =>
        once
          ? {
              ...once,
              yontem: "iskelet",
              dosyaBase64: b64,
              dosyaAdi: dosya.name,
              dosyaVar: true,
              dosyaBoyut: dosya.size,
              dosyaSil: false,
            }
          : once,
      );
      toast.success(`“${dosya.name}” hazırlandı; kaydettiğinizde sunucuya yüklenir.`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const skillKopyala = async () => {
    if (!form?.kod) return;
    const metin = `Çıktı üretirken \`sablon: "${form.kod}"\` (${form.bicim}, ${form.tabloTipi}) şablonunu kullan.`;
    try {
      await navigator.clipboard.writeText(metin);
      setKopyalandi(true);
      toast.success("Skill satırı kopyalandı");
      window.setTimeout(() => setKopyalandi(false), 1800);
    } catch {
      toast.error("Panoya kopyalanamadı");
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <LayoutTemplate className="size-5 text-primary" /> Şablonlar
          <Badge variant="secondary" className="ml-1 tabular-nums">{liste.length}</Badge>
        </h1>
        <p className="mr-auto text-sm text-muted-foreground">
          Excel, PDF, Word, Sunum, grafik ve etkileşimli UI çıktıları için tek merkez; Firma Marka Kiti kendiliğinden miras alınır.
        </p>
        {yonetebilir && (
          <Button size="sm" onClick={yeniAc}>
            <Plus /> Yeni şablon
          </Button>
        )}
      </div>

      {hata ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{hata}</div>
      ) : yukleniyor ? (
        <Bos>Yükleniyor…</Bos>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[16rem_minmax(0,1fr)_22rem]">
          {/* Sol: biçim süzgeci + liste */}
          <aside className="flex max-h-72 min-h-0 flex-col rounded-lg border bg-card lg:max-h-none">
            <div className="flex flex-wrap gap-1 border-b p-2">
              <button
                type="button"
                onClick={() => setBicimSuz("hepsi")}
                className={cn("rounded-md px-2 py-1 text-[11px] font-medium transition-colors", bicimSuz === "hepsi" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}
              >
                Hepsi ({liste.length})
              </button>
              {BICIMLER.map((b) => {
                const sayi = liste.filter((x) => x.bicim === b.id).length;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBicimSuz(b.id)}
                    className={cn("rounded-md px-2 py-1 text-[11px] font-medium transition-colors", bicimSuz === b.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}
                  >
                    {b.kisa} {sayi > 0 ? `(${sayi})` : ""}
                  </button>
                );
              })}
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-auto p-2">
              {yeniMod && form && (
                <ListeSatiri secili sec={() => {}} ad={form.ad || "Yeni şablon"} alt={`${form.bicim.toUpperCase()} · Kaydedilmedi`} />
              )}
              {suzulenListe.map((s) => (
                <ListeSatiri
                  key={s.id}
                  secili={!yeniMod && seciliId === s.id}
                  sec={() => sablonSec(s)}
                  ad={s.ad}
                  alt={`${s.bicim.toUpperCase()} · ${s.tabloTipi} · #${s.kod}`}
                  sag={s.varsayilan ? <Badge variant="secondary" className="text-[10px]">Varsayılan</Badge> : undefined}
                />
              ))}
              {!suzulenListe.length && !yeniMod && (
                <div className="px-2 py-6 text-center text-xs text-muted-foreground">
                  Henüz şablon yok.
                  {yonetebilir && " “Yeni şablon” ile ilk tasarımınızı kaydedin."}
                </div>
              )}
            </div>
          </aside>

          {/* Orta: düzenleyici */}
          <section className="flex min-h-0 flex-col rounded-lg border bg-card">
            {!form ? (
              <div className="flex flex-1 items-center justify-center p-8">
                <Bos>Soldan bir şablon seçin ya da yeni şablon oluşturun.</Bos>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
                  <div className="mr-auto flex min-w-0 items-center gap-2">
                    <h2 className="truncate text-sm font-semibold">{form.ad || "Yeni şablon"}</h2>
                    <Badge variant="outline" className="uppercase">{form.bicim}</Badge>
                    {form.varsayilan && <Badge className="text-[10px]">Varsayılan</Badge>}
                  </div>
                  {form.kod && (
                    <Button size="sm" variant="ghost" onClick={() => void skillKopyala()} title="Skill yönergesi için satırı kopyala">
                      {kopyalandi ? <Check /> : <Copy />} Skill kodu
                    </Button>
                  )}
                  {yonetebilir && form.id !== null && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => void varsayilanYap()}>
                        <Star className={cn(form.varsayilan && "fill-current")} /> {form.varsayilan ? "Varsayılandan çıkar" : "Varsayılan yap"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setSilAcik(true)}>
                        <Trash2 /> Sil
                      </Button>
                    </>
                  )}
                  {yonetebilir && (
                    <Button size="sm" disabled={kaydediliyor || (!kirli && form.id !== null)} onClick={() => void kaydet()}>
                      {kaydediliyor ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
                    </Button>
                  )}
                </div>

                {/* Sekme şeridi */}
                <div className="flex gap-1 border-b px-4 pt-2">
                  {[
                    { id: "stil" as const, ad: "Tablo Tipi & Stil" },
                    { id: "ogren" as const, ad: "Stil Öğren" },
                    { id: "iskelet" as const, ad: "İskelet Dosya" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSekme(t.id)}
                      className={cn(
                        "rounded-t-md border-b-2 px-3 py-1.5 text-xs font-medium transition-colors",
                        sekme === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t.ad}
                    </button>
                  ))}
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
                  {sekme === "stil" && (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Alan ad="Şablon adı" icin="sb-ad">
                          <Input
                            id="sb-ad"
                            disabled={!yonetebilir}
                            value={form.ad}
                            placeholder="Örn: Yönetim Aylık Bordro"
                            onChange={(e) => {
                              const ad = e.target.value;
                              setForm((once) => (once ? { ...once, ad, ...(!kodElle && once.id === null ? { kod: kodUret(ad) } : {}) } : once));
                            }}
                          />
                        </Alan>
                        <Alan ad="Kısa kod (# ile çağırma)" icin="sb-kod" ipucu="Küçük harf, rakam, - veya _">
                          <Input
                            id="sb-kod"
                            disabled={!yonetebilir}
                            value={form.kod}
                            placeholder="yonetim-bordro"
                            className="font-mono text-xs"
                            onChange={(e) => {
                              setKodElle(true);
                              setForm((once) => (once ? { ...once, kod: e.target.value.toLowerCase() } : once));
                            }}
                          />
                        </Alan>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Alan ad="Çıktı biçimi">
                          <Secim
                            etiket="Çıktı biçimi"
                            devreDisi={!yonetebilir}
                            deger={form.bicim}
                            degisti={(v) => {
                              const b = (v ?? "xlsx") as SablonBicim;
                              setForm((once) => (once ? { ...once, bicim: b } : once));
                            }}
                            secenekler={BICIMLER.map((b) => ({ deger: b.id, etiket: b.ad }))}
                          />
                        </Alan>
                        <Alan ad="Satır yoğunluğu">
                          <Secim
                            etiket="Satır yoğunluğu"
                            devreDisi={!yonetebilir}
                            deger={form.ayar.yogunluk ?? "standard"}
                            degisti={(v) => ayarDegistir("yogunluk", (v ?? "standard") as Yogunluk)}
                            secenekler={[...YOGUNLUK_SECENEKLERI]}
                          />
                        </Alan>
                      </div>

                      <Alan ad="Açıklama" icin="sb-aciklama">
                        <Textarea
                          id="sb-aciklama"
                          disabled={!yonetebilir}
                          rows={2}
                          value={form.aciklama}
                          placeholder="Hangi raporlarda ve hangi amaçla kullanılır?"
                          onChange={(e) => setForm((once) => (once ? { ...once, aciklama: e.target.value } : once))}
                        />
                      </Alan>

                      {(form.bicim === "xlsx" || form.bicim === "pdf") && (
                        <Alan ad="Tablo tipi">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {TABLO_TIPLERI.map((t) => {
                              const secili = form.tabloTipi === t.id;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  disabled={!yonetebilir}
                                  onClick={() => setForm((once) => (once ? { ...once, tabloTipi: t.id } : once))}
                                  className={cn(
                                    "rounded-lg border p-2 text-left transition-colors",
                                    secili ? "border-primary bg-primary/8 ring-1 ring-primary/30" : "hover:bg-accent/50",
                                  )}
                                >
                                  <div className="text-xs font-semibold">{t.ad}</div>
                                  <div className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">{t.aciklama}</div>
                                </button>
                              );
                            })}
                          </div>
                        </Alan>
                      )}

                      <Alan ad="Renk teması">
                        <div className="flex flex-wrap gap-2">
                          {TEMALAR.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              disabled={!yonetebilir}
                              onClick={() => setForm((once) => (once ? { ...once, tema: t.id } : once))}
                              className={cn(
                                "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                                form.tema === t.id ? "border-primary bg-primary/10 text-foreground" : "hover:bg-accent",
                              )}
                            >
                              <span className="size-3 rounded-full border border-black/15" style={{ backgroundColor: t.id === "ozel" ? form.ayar.baslikRenk || t.renk : t.renk }} />
                              {t.ad}
                            </button>
                          ))}
                        </div>
                        {form.tema === "ozel" && (
                          <div className="mt-2 grid grid-cols-3 gap-2">
                            <Alan ad="Başlık rengi" icin="sb-renk-ana">
                              <Input id="sb-renk-ana" disabled={!yonetebilir} value={form.ayar.baslikRenk ?? "#1E5B84"} placeholder="#1E5B84" className="h-8 font-mono text-xs" onChange={(e) => ayarDegistir("baslikRenk", e.target.value)} />
                            </Alan>
                            <Alan ad="Zebra rengi" icin="sb-renk-zebra">
                              <Input id="sb-renk-zebra" disabled={!yonetebilir} value={form.ayar.zebraRenk ?? "#F2F6FA"} placeholder="#F2F6FA" className="h-8 font-mono text-xs" onChange={(e) => ayarDegistir("zebraRenk", e.target.value)} />
                            </Alan>
                            <Alan ad="Toplam rengi" icin="sb-renk-top">
                              <Input id="sb-renk-top" disabled={!yonetebilir} value={form.ayar.toplamRenk ?? "#E1ECF4"} placeholder="#E1ECF4" className="h-8 font-mono text-xs" onChange={(e) => ayarDegistir("toplamRenk", e.target.value)} />
                            </Alan>
                          </div>
                        )}
                      </Alan>

                      <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/25 p-3 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-start gap-2 text-xs">
                          <Checkbox
                            className="mt-0.5"
                            disabled={!yonetebilir}
                            checked={form.markaKullan}
                            onCheckedChange={(v) => setForm((once) => (once ? { ...once, markaKullan: v === true } : once))}
                          />
                          <span>
                            Firma Marka Kitini miras al
                            <span className="block text-[11px] text-muted-foreground">Logo, marka rengi ve alt bilgi Firma ayarlarından gelir.</span>
                          </span>
                        </label>
                        <Alan ad="Sabit firma (isteğe bağlı)">
                          <Secim
                            etiket="Sabit firma"
                            devreDisi={!yonetebilir}
                            deger={form.firmaId === null ? "__aktif__" : String(form.firmaId)}
                            degisti={(v) => setForm((once) => (once ? { ...once, firmaId: !v || v === "__aktif__" ? null : Number(v) } : once))}
                            secenekler={[
                              { deger: "__aktif__", etiket: "Sohbetteki aktif firma" },
                              ...firmalar.map((f) => ({ deger: String(f.id), etiket: f.unvan })),
                            ]}
                          />
                        </Alan>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {[
                          { key: "zebra" as const, etiket: "Zebra satırlar" },
                          { key: "kenarlik" as const, etiket: "İnce kenarlık" },
                          { key: "otofiltre" as const, etiket: "Oto-filtre" },
                          { key: "sabitBaslik" as const, etiket: "Başlığı sabitle" },
                          { key: "toplamSatiri" as const, etiket: "Toplam satırı" },
                          { key: "paraBicimi" as const, etiket: "TL para biçimi" },
                          { key: "yataySayfa" as const, etiket: "Yatay baskı" },
                          { key: "logoGoster" as const, etiket: "Logoyu göster" },
                        ].map((opt) => (
                          <label key={opt.key} className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs hover:bg-accent/40">
                            <Checkbox
                              disabled={!yonetebilir}
                              checked={Boolean(form.ayar[opt.key])}
                              onCheckedChange={(v) => ayarDegistir(opt.key, v === true)}
                            />
                            {opt.etiket}
                          </label>
                        ))}
                      </div>

                      <Alan ad="Özel alt bilgi (isteğe bağlı)" icin="sb-alt">
                        <Input
                          id="sb-alt"
                          disabled={!yonetebilir}
                          value={form.ayar.altBilgi ?? ""}
                          placeholder="Boşsa Firma Marka Kitindeki alt bilgi kullanılır"
                          onChange={(e) => ayarDegistir("altBilgi", e.target.value)}
                        />
                      </Alan>
                    </>
                  )}

                  {sekme === "ogren" && (
                    <div className="space-y-4">
                      <div className="rounded-lg border border-dashed bg-muted/20 p-6 text-center">
                        <Wand2 className="mx-auto mb-2 size-7 text-primary" />
                        <p className="text-sm font-medium">Örnek dosyadan stil öğren</p>
                        <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                          Beğendiğiniz bir <code>.xlsx</code> veya <code>.docx</code> dosyasını yükleyin; yazı tipi, başlık rengi, zebra, kenarlık, sabitleme ve sayı biçimi okunup bu şablona aktarılır. Örnek dosya kaydedilmez.
                        </p>
                        <input
                          ref={ogrenRef}
                          type="file"
                          accept=".xlsx,.docx"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void stilCozumle(f);
                          }}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-4"
                          disabled={!yonetebilir || cozumleniyor}
                          onClick={() => ogrenRef.current?.click()}
                        >
                          {cozumleniyor ? <Loader2 className="animate-spin" /> : <Upload />} Örnek dosya seç (.xlsx / .docx)
                        </Button>
                      </div>

                      {cozumleHata && (
                        <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{cozumleHata}</div>
                      )}

                      {cozumleSonuc && (
                        <div className="space-y-3 rounded-lg border bg-card p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold">{cozumleSonuc.dosyaAdi}</div>
                              <div className="text-xs text-muted-foreground">
                                {cozumleSonuc.bicim === "docx"
                                  ? `${cozumleSonuc.paragrafSayisi ?? 0} paragraf, ${cozumleSonuc.tabloSayisi ?? 0} tablo çözümlendi.`
                                  : `${cozumleSonuc.sekmeSayisi ?? 1} sekme çözümlendi · Sayı biçimi: ${cozumleSonuc.ornekSayiBicimi || "standart"}`}
                              </div>
                            </div>
                            <Button size="sm" onClick={stiliUygula}>
                              <Check /> Şablona uygula
                            </Button>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                            {cozumleSonuc.fontAdi && <div className="rounded border p-2"><span className="text-muted-foreground">Yazı tipi</span><div className="font-medium">{cozumleSonuc.fontAdi} {cozumleSonuc.fontBoyut ?? ""}</div></div>}
                            {cozumleSonuc.baslikRenk && (
                              <div className="rounded border p-2">
                                <span className="text-muted-foreground">Başlık rengi</span>
                                <div className="flex items-center gap-1.5 font-mono font-medium">
                                  <span className="size-3 rounded-sm border" style={{ backgroundColor: cozumleSonuc.baslikRenk }} />
                                  {cozumleSonuc.baslikRenk}
                                </div>
                              </div>
                            )}
                            {cozumleSonuc.zebraRenk && (
                              <div className="rounded border p-2">
                                <span className="text-muted-foreground">Zebra rengi</span>
                                <div className="flex items-center gap-1.5 font-mono font-medium">
                                  <span className="size-3 rounded-sm border" style={{ backgroundColor: cozumleSonuc.zebraRenk }} />
                                  {cozumleSonuc.zebraRenk}
                                </div>
                              </div>
                            )}
                            <div className="rounded border p-2"><span className="text-muted-foreground">Kenarlık</span><div className="font-medium">{cozumleSonuc.kenarlik ? "Var" : "Yok"}</div></div>
                            <div className="rounded border p-2"><span className="text-muted-foreground">Sabit başlık</span><div className="font-medium">{cozumleSonuc.sabitBaslik ? "Var" : "Yok"}</div></div>
                            <div className="rounded border p-2"><span className="text-muted-foreground">Yönlendirme</span><div className="font-medium">{cozumleSonuc.yataySayfa ? "Yatay" : "Dikey"}</div></div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {sekme === "iskelet" && (
                    <div className="space-y-4">
                      {form.bicim !== "xlsx" && form.bicim !== "docx" && form.bicim !== "pptx" ? (
                        <div className="rounded-lg border bg-muted/20 p-4 text-xs text-muted-foreground">
                          İskelet dosya doldurma yalnız <strong>.xlsx</strong>, <strong>.docx</strong> ve <strong>.pptx</strong> biçimleri için desteklenir. PDF, grafik ve etkileşimli UI çıktıları stil ayarları ve Marka Kiti ile üretilir.
                        </div>
                      ) : (
                        <>
                          <div className="rounded-lg border border-dashed bg-muted/20 p-5 text-center">
                            <Upload className="mx-auto mb-2 size-6 text-primary" />
                            <p className="text-sm font-medium">Birebir iskelet dosya yükle (.{form.bicim})</p>
                            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                              Mevcut logo, formül, grafik ve sayfa düzeniniz korunur; Persis AI yalnız belirttiğiniz alana veriyi yazar (en çok 10 MB).
                            </p>
                            <input
                              ref={iskeletRef}
                              type="file"
                              accept={`.${form.bicim}`}
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) void iskeletYukle(f);
                              }}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3"
                              disabled={!yonetebilir}
                              onClick={() => iskeletRef.current?.click()}
                            >
                              <Upload /> .{form.bicim} dosyası seç
                            </Button>
                          </div>

                          {form.dosyaVar && !form.dosyaSil && (
                            <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
                              <div className="min-w-0">
                                <div className="truncate font-medium">{form.dosyaAdi || `iskelet.${form.bicim}`}</div>
                                <div className="text-muted-foreground">
                                  {dosyaBoyutYaz(form.dosyaBoyut)}
                                  {form.dosyaBase64 ? " · Kaydedilmeyi bekliyor" : " · Sunucuda kayıtlı"}
                                </div>
                              </div>
                              {yonetebilir && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    setForm((once) =>
                                      once
                                        ? { ...once, dosyaBase64: null, dosyaVar: false, dosyaAdi: null, dosyaBoyut: null, dosyaSil: true, yontem: "hazir" }
                                        : once,
                                    )
                                  }
                                >
                                  <Trash2 /> Kaldır
                                </Button>
                              )}
                            </div>
                          )}

                          {form.bicim === "xlsx" && (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <Alan ad="Hedef sekme adı" icin="sb-sekme" ipucu="Boş bırakılırsa ilk sekmeye yazılır">
                                <Input
                                  id="sb-sekme"
                                  disabled={!yonetebilir}
                                  value={form.ayar.sekmeAdi ?? ""}
                                  placeholder="Veri"
                                  maxLength={31}
                                  onChange={(e) => ayarDegistir("sekmeAdi", e.target.value)}
                                />
                              </Alan>
                              <Alan ad="Veri başlangıç hücresi" icin="sb-hucre" ipucu="Formülleriniz bu alanın dışında korunur">
                                <Input
                                  id="sb-hucre"
                                  disabled={!yonetebilir}
                                  value={form.ayar.baslangicHucresi ?? "A4"}
                                  placeholder="A4"
                                  className="font-mono text-xs uppercase"
                                  onChange={(e) => ayarDegistir("baslangicHucresi", e.target.value.toUpperCase())}
                                />
                              </Alan>
                            </div>
                          )}

                          {form.bicim === "docx" && (
                            <Alan ad="Yer tutucu etiketi" icin="sb-yer" ipucu="Word belgenizdeki docxtpl alanı">
                              <Input
                                id="sb-yer"
                                disabled={!yonetebilir}
                                value={form.ayar.yerTutucu ?? "{{VERI}}"}
                                placeholder="{{VERI}}"
                                className="font-mono text-xs"
                                onChange={(e) => ayarDegistir("yerTutucu", e.target.value)}
                              />
                            </Alan>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Sağ: canlı önizleme */}
          <aside className="flex min-h-0 flex-col rounded-lg border bg-card">
            <div className="border-b px-3 py-2.5 text-xs font-semibold">Canlı önizleme</div>
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {form ? <CanliOnizleme form={form} /> : <p className="text-xs text-muted-foreground">Şablon seçildiğinde örnek görünüm burada çizilir.</p>}
            </div>
            {form && (
              <div className="border-t bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                Sohbette <span className="font-mono font-medium text-foreground">#{form.kod || "kod"}</span> yazarak bu şablonu seçebilirsiniz.
              </div>
            )}
          </aside>
        </div>
      )}

      <Onay
        acik={silAcik}
        kapat={() => setSilAcik(false)}
        baslik={`“${form?.ad}” şablonu silinsin mi?`}
        aciklama="Bu şablon kütüphaneden kaldırılır; yeni üretimler varsayılan şablona döner."
        onayla={() => void sil()}
      />
      {pencere}
    </div>
  );
}

function CanliOnizleme({ form }: { form: FormDurumu }) {
  const { ana, zebra, toplam } = renkSec(form);
  const sik = form.ayar.yogunluk === "compact" ? "py-1 px-1.5" : form.ayar.yogunluk === "wide" ? "py-2.5 px-2.5" : "py-1.5 px-2";
  const kenar = form.ayar.kenarlik ? "border border-slate-300" : "";
  const satirlar = [
    ["Merkez Ofis", "24", "1.420.000 TL"],
    ["Anadolu Mağaza", "18", "890.500 TL"],
    ["Avrupa Mağaza", "21", "1.105.200 TL"],
  ];

  if (form.bicim === "pdf") {
    return (
      <div className="space-y-2 rounded-md border bg-white p-3 text-slate-900 shadow-xs">
        <div className="flex items-center justify-between border-b-2 pb-2" style={{ borderColor: ana }}>
          <div>
            <div className="text-[11px] font-bold" style={{ color: ana }}>Yönetici Özet Raporu</div>
            <div className="text-[9px] text-slate-500">Örnek Firma A.Ş. · Aralık 2026</div>
          </div>
          {form.ayar.logoGoster && <span className="rounded px-1.5 py-0.5 text-[8px] font-bold text-white" style={{ backgroundColor: ana }}>LOGO</span>}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[["Toplam", "3,41M"], ["Kişi", "63"], ["Fark", "+%4,2"]].map(([k, v]) => (
            <div key={k} className="rounded border bg-slate-50 p-1.5">
              <div className="text-[8px] text-slate-500">{k}</div>
              <div className="text-[11px] font-bold" style={{ color: ana }}>{v}</div>
            </div>
          ))}
        </div>
        <table className="w-full border-collapse text-[9px]">
          <thead>
            <tr style={{ backgroundColor: ana, color: "#fff" }}>
              <th className={cn("text-left", sik)}>Birim</th>
              <th className={cn("text-right", sik)}>Kişi</th>
              <th className={cn("text-right", sik)}>Tutar</th>
            </tr>
          </thead>
          <tbody>
            {satirlar.map((s, i) => (
              <tr key={s[0]} style={{ backgroundColor: form.ayar.zebra && i % 2 === 1 ? zebra : "#fff" }}>
                <td className={cn(sik, kenar)}>{s[0]}</td>
                <td className={cn("text-right tabular-nums", sik, kenar)}>{s[1]}</td>
                <td className={cn("text-right tabular-nums", sik, kenar)}>{s[2]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t pt-1 text-[8px] text-slate-500">{form.ayar.altBilgi || "Firma Marka Kiti alt bilgisi"}</div>
      </div>
    );
  }

  if (form.bicim === "docx") {
    return (
      <div className="space-y-2 rounded-md border bg-white p-3.5 text-slate-900 shadow-xs">
        <div className="h-1.5 w-full rounded-full" style={{ backgroundColor: ana }} />
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold" style={{ color: ana }}>Resmi Yazı / Rapor</div>
          {form.ayar.logoGoster && <span className="rounded border px-1.5 py-0.5 text-[8px] text-slate-600">ANTET</span>}
        </div>
        <div className="space-y-1 text-[9px] leading-relaxed text-slate-600">
          <div className="font-semibold text-slate-800">1. Genel Değerlendirme</div>
          <p>Bu alan <span className="font-mono">{form.ayar.yerTutucu || "{{VERI}}"}</span> düzeniyle veya otomatik bölüm yapısıyla doldurulur.</p>
        </div>
        <div className="rounded border p-1.5 text-[8.5px]" style={{ borderColor: ana, backgroundColor: zebra }}>
          Özet bilgi kutusu · Renk ve yazı tipi ({form.ayar.fontAdi || "Calibri"})
        </div>
        <div className="border-t pt-1 text-[8px] text-slate-500">{form.ayar.altBilgi || "Antet alt bilgisi"}</div>
      </div>
    );
  }

  if (form.bicim === "pptx") {
    return (
      <div className="aspect-video overflow-hidden rounded-md border bg-white text-slate-900 shadow-xs">
        <div className="h-2 w-full" style={{ backgroundColor: ana }} />
        <div className="flex h-[calc(100%-0.5rem)] flex-col justify-between p-3">
          <div>
            <div className="text-[11px] font-bold" style={{ color: ana }}>Yönetim Sunumu</div>
            <div className="mt-1.5 space-y-1 text-[9px] text-slate-700">
              <div>• Toplam personel maliyeti özeti</div>
              <div>• Şube bazlı norm/fiili sapma</div>
              <div>• Önümüzdeki dönem önerileri</div>
            </div>
          </div>
          <div className="flex items-center justify-between border-t pt-1 text-[8px] text-slate-500">
            <span>{form.ayar.altBilgi || "Firma Marka Kiti"}</span>
            <span>1 / 8</span>
          </div>
        </div>
      </div>
    );
  }

  if (form.bicim === "grafik") {
    return (
      <div className="space-y-2 rounded-md border bg-white p-3 text-slate-900 shadow-xs">
        <div className="text-[11px] font-bold" style={{ color: ana }}>Python Grafik Paleti</div>
        <div className="flex h-28 items-end gap-2 border-b px-2 pt-3">
          {[42, 78, 56, 95, 68].map((h, i) => (
            <div key={i} className="flex-1 rounded-t" style={{ height: `${h}%`, backgroundColor: ana, opacity: 0.45 + i * 0.13 }} />
          ))}
        </div>
        <div className="text-[8px] text-slate-500">{form.ayar.altBilgi || "Grafik alt bilgisi"}</div>
      </div>
    );
  }

  if (form.bicim === "ui") {
    return (
      <div className="space-y-2 rounded-md border bg-card p-3">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-semibold" style={{ color: ana }}>Etkileşimli HTML Kartı</div>
          <span className="rounded-full px-2 py-0.5 text-[9px] font-medium text-white" style={{ backgroundColor: ana }}>Canlı</span>
        </div>
        <div className="rounded-md border p-2 text-[10px]">
          <div className="text-muted-foreground">CSS değişkeni</div>
          <div className="font-mono font-medium">--primary: {ana}</div>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-2/3 rounded-full" style={{ backgroundColor: ana }} />
        </div>
      </div>
    );
  }

  // Excel önizleme (8 tablo tipi)
  return (
    <div className="space-y-2 rounded-md border bg-white p-2.5 text-slate-900 shadow-xs">
      <div className="flex items-center justify-between">
        <div className="text-[10.5px] font-bold" style={{ color: ana }}>
          {TABLO_TIPLERI.find((t) => t.id === form.tabloTipi)?.ad ?? "Excel Tablo"}
        </div>
        {form.ayar.otofiltre && <span className="rounded bg-slate-100 px-1 py-0.5 text-[8px] text-slate-600">▼ Filtre</span>}
      </div>

      {form.tabloTipi === "kpi" && (
        <div className="grid grid-cols-3 gap-1">
          {[["Toplam", "3,41M"], ["Kişi", "63"], ["Ort.", "54,2K"]].map(([k, v]) => (
            <div key={k} className="rounded border-l-2 bg-slate-50 px-1.5 py-1" style={{ borderLeftColor: ana }}>
              <div className="text-[7.5px] text-slate-500">{k}</div>
              <div className="text-[10px] font-bold">{v}</div>
            </div>
          ))}
        </div>
      )}

      {form.tabloTipi === "coksekme" && (
        <div className="flex gap-1 text-[8px]">
          <span className="rounded-t border border-b-0 px-1.5 py-0.5 font-semibold text-white" style={{ backgroundColor: ana }}>Özet</span>
          <span className="rounded-t border bg-slate-100 px-1.5 py-0.5 text-slate-600">Detay</span>
          <span className="rounded-t border bg-slate-100 px-1.5 py-0.5 text-slate-600">Notlar</span>
        </div>
      )}

      <table className="w-full border-collapse text-[9px]">
        <thead>
          {form.tabloTipi === "ikikat" && (
            <tr style={{ backgroundColor: ana, color: "#fff" }}>
              <th className="border border-white/25 px-1 py-0.5 text-left" rowSpan={2}>Birim</th>
              <th className="border border-white/25 px-1 py-0.5 text-center" colSpan={2}>Maliyet Özeti</th>
            </tr>
          )}
          <tr style={{ backgroundColor: ana, color: "#fff" }}>
            {form.tabloTipi !== "ikikat" && <th className={cn("text-left", sik)}>Birim</th>}
            <th className={cn("text-right", sik)}>{form.tabloTipi === "karsilastirma" ? "Önceki" : "Kişi"}</th>
            <th className={cn("text-right", sik)}>{form.tabloTipi === "karne" ? "Durum" : form.tabloTipi === "karsilastirma" ? "Fark" : "Tutar"}</th>
          </tr>
        </thead>
        <tbody>
          {satirlar.map((s, i) => (
            <tr key={s[0]} style={{ backgroundColor: form.ayar.zebra && i % 2 === 1 ? zebra : "#fff" }}>
              <td className={cn(sik, kenar)}>{s[0]}</td>
              <td className={cn("text-right tabular-nums", sik, kenar)}>{form.tabloTipi === "karsilastirma" ? "1.02M" : s[1]}</td>
              <td className={cn("text-right tabular-nums", sik, kenar)}>
                {form.tabloTipi === "karne" ? (i === 1 ? "⚠" : "✓") : form.tabloTipi === "karsilastirma" ? "+%4" : s[2]}
              </td>
            </tr>
          ))}
          {form.ayar.toplamSatiri && (
            <tr className="font-bold" style={{ backgroundColor: toplam }}>
              <td className={cn(sik, kenar)}>Toplam</td>
              <td className={cn("text-right tabular-nums", sik, kenar)}>63</td>
              <td className={cn("text-right tabular-nums", sik, kenar)}>3.415.700 TL</td>
            </tr>
          )}
        </tbody>
      </table>
      {form.ayar.sabitBaslik && <div className="text-[8px] text-slate-500">Başlık satırı sabitlenmiş · {form.ayar.yataySayfa ? "Yatay" : "Dikey"} baskı</div>}
      {form.yontem === "iskelet" && form.dosyaVar && (
        <div className="rounded bg-emerald-50 px-1.5 py-1 text-[8.5px] text-emerald-800">
          İskelet: {form.ayar.sekmeAdi || "İlk sekme"} · {form.ayar.baslangicHucresi || "A4"}
        </div>
      )}
    </div>
  );
}
