/**
 * Rapor Merkezi (Faz 9 / 9b):
 * - Kategorili sol menü (16 rapor: Bordro & Maliyet, İK & Kadro, İzin & Mesai, Yasal & Karşılık)
 * - Seçili Firma / Tüm Firmalar geçişi, KPI kartları, etkileşimli grafikler
 * - Özel sütun seçimi + kayıtlı şablonlar, Excel ve antetli PDF çıktısı
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { raporPanelSekmeleri } from "./rapor/RaporPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  BarChart2, Building2, Columns3, FileSpreadsheet, FileText, Plus, RefreshCw, Search, Sheet, Trash2, TriangleAlert,
} from "lucide-react";
import type { BankaOdemeTuru, LokasyonGrupDetay, LokasyonTipi, Personel, RaporIstegi, RaporSablonu, RaporTablosu } from "../../../shared/api";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { tazminatDosyalari } from "@/lib/tazminat-cikti";
import { useCalisma, useGosterim, useTumFirmalarSecimi } from "../calisma";
import { lokasyonGrupSecenekleri as grupSecenekListesi, seciliGrupLokasyonIdleri } from "@/lib/lokasyon-grup";
import { useSaltOkunur } from "../uygulama";
import { islemIzni } from "../lib/alan-izin";
import { kullaniciIzinleri } from "../moduller";
import { GrafikKarti } from "./rapor/Grafik";
import { useVeriTazele } from "@/lib/tazele";

type Tur = RaporIstegi["tur"];

interface RaporKatalog {
  kategori: string;
  ogeler: Array<{ tur: Tur; etiket: string }>;
}

const KATALOG: readonly RaporKatalog[] = [
  {
    kategori: "Bordro & Maliyet",
    ogeler: [
      { tur: "maliyet", etiket: "Maliyet Raporu" },
      { tur: "karsilastirma", etiket: "Aydan Aya Karşılaştırma" },
      { tur: "kalem", etiket: "Ek Ödeme & Kesinti" },
      { tur: "karne", etiket: "Kişi 12 Ay Karnesi" },
      { tur: "banka", etiket: "Banka Ödeme Listesi" },
      { tur: "fis", etiket: "Muhasebe Fişi Taslağı" },
    ],
  },
  {
    kategori: "İK & Kadro",
    ogeler: [
      { tur: "personel", etiket: "Personel Listesi" },
      { tur: "turnover", etiket: "Giriş/Çıkış & Turnover" },
      { tur: "demografi", etiket: "Kadro & Demografi (%3)" },
      { tur: "ucret", etiket: "Ücret Değişim Geçmişi" },
    ],
  },
  {
    kategori: "İzin & Mesai",
    ogeler: [
      { tur: "izin", etiket: "İzin Dökümü" },
      { tur: "mesaiDevamsizlik", etiket: "Fazla Mesai (270s) & Devam" },
      { tur: "avans", etiket: "Avans Dökümü" },
    ],
  },
  {
    kategori: "Yasal & Karşılık",
    ogeler: [
      { tur: "tazminat", etiket: "Tazminat Bordrosu" },
      { tur: "karsilik", etiket: "Tazminat ve İzin Yükü" },
      { tur: "tesvik", etiket: "SGK Teşvik Kazancı" },
    ],
  },
];

const GRUPLAR = [
  { deger: "AY", etiket: "Ay bazında" },
  { deger: "SUBE", etiket: "Şube bazında" },
  { deger: "LOKASYON", etiket: "Lokasyon bazında" },
  { deger: "PERSONEL", etiket: "Personel bazında" },
] as const;

const TURNOVER_GRUPLAR = [
  { deger: "AY", etiket: "Ay bazında" },
  { deger: "SUBE", etiket: "Şube bazında" },
  { deger: "LOKASYON", etiket: "Lokasyon bazında" },
  { deger: "NEDEN", etiket: "Çıkış nedenleri" },
  { deger: "DETAY", etiket: "Giren / çıkan listesi" },
] as const;

const TESVIK_GRUPLAR = [
  { deger: "KANUN", etiket: "Kanun bazında" },
  { deger: "SUBE", etiket: "Şube bazında" },
  { deger: "LOKASYON", etiket: "Lokasyon bazında" },
  { deger: "AY", etiket: "Ay bazında" },
] as const;

const AYAR = "bordro.rapor.v2";
const bugun = new Date();
const buYil = bugun.getFullYear();
const buAyNo = bugun.getMonth() + 1;
const oncekiAyNo = buAyNo === 1 ? 12 : buAyNo - 1;
const oncekiAyYil = buAyNo === 1 ? buYil - 1 : buYil;
const iki = (n: number) => String(n).padStart(2, "0");
const buAy = `${buYil}-${iki(buAyNo)}`;
const oncekiAy = `${oncekiAyYil}-${iki(oncekiAyNo)}`;
const bugunTarih = bugun.toISOString().slice(0, 10);

interface Ayar {
  tur: Tur;
  bas: string;
  son: string;
  ay: string;
  ayOnceki: string;
  tarih: string;
  personelTarih: string;
  grup: (typeof GRUPLAR)[number]["deger"] | "LOKASYON_GRUP";
  lokasyonTipId: number | null;
  lokasyonGrupId: number | null;
  turnoverGrup: (typeof TURNOVER_GRUPLAR)[number]["deger"] | "LOKASYON_GRUP";
  tesvikGrup: (typeof TESVIK_GRUPLAR)[number]["deger"] | "LOKASYON_GRUP";
  kalemTur: "ODEME" | "KESINTI";
  odeme: BankaOdemeTuru;
  yil: number;
  basAy: number;
  sonAy: number;
  personelId: number;
}

function ilkAyar(): Ayar {
  const v: Ayar = {
    tur: "maliyet", bas: `${buYil}-01`, son: buAy, ay: buAy, ayOnceki: oncekiAy,
    tarih: bugunTarih, personelTarih: "", grup: "AY", lokasyonTipId: null, lokasyonGrupId: null, turnoverGrup: "AY", tesvikGrup: "KANUN",
    kalemTur: "ODEME", odeme: "TUMU", yil: buYil, basAy: 1, sonAy: 12, personelId: 0,
  };
  try {
    return { ...v, ...(JSON.parse(localStorage.getItem(AYAR) ?? "{}") as Partial<Ayar>) };
  } catch {
    return v;
  }
}

const ayinSonu = (ay: string) => {
  const [y, a] = ay.split("-").map(Number) as [number, number];
  return `${ay}-${iki(new Date(y, a, 0).getDate())}`;
};

function istek(a: Ayar): RaporIstegi {
  const [y, m] = a.ay.split("-").map(Number) as [number, number];
  const [y1, m1] = a.ayOnceki.split("-").map(Number) as [number, number];
  const lg = a.lokasyonGrupId ? { lokasyonGrupId: a.lokasyonGrupId } : {};
  switch (a.tur) {
    case "maliyet": return {
      tur: "maliyet", bas: a.bas, son: a.son, grup: a.grup,
      ...(a.grup === "LOKASYON_GRUP" && a.lokasyonTipId ? { lokasyonTipId: a.lokasyonTipId } : {}),
      ...lg,
    };
    case "personel": return { tur: "personel", tarih: a.personelTarih || null, ...lg };
    case "ucret": return { tur: "ucret", bas: a.bas ? `${a.bas}-01` : null, son: a.son ? ayinSonu(a.son) : null, ...lg };
    case "izin": return { tur: "izin", bas: `${a.bas}-01`, son: ayinSonu(a.son), ...lg };
    case "avans": return { tur: "avans", bas: `${a.bas}-01`, son: ayinSonu(a.son), ...lg };
    case "banka": return { tur: "banka", yil: y, ay: m, odeme: a.odeme ?? "TUMU", ...lg };
    case "fis": return { tur: "fis", yil: y, ay: m, ...lg };
    case "karsilastirma": return { tur: "karsilastirma", yil1: y1, ay1: m1, yil2: y, ay2: m, ...lg };
    case "turnover": return {
      tur: "turnover", bas: a.bas, son: a.son, grup: a.turnoverGrup,
      ...(a.turnoverGrup === "LOKASYON_GRUP" && a.lokasyonTipId ? { lokasyonTipId: a.lokasyonTipId } : {}),
      ...lg,
    };
    case "tazminat": return { tur: "tazminat", yil: y, ay: m, ...lg };
    case "karsilik": return { tur: "karsilik", tarih: a.tarih || bugunTarih, ...lg };
    case "demografi": return { tur: "demografi", tarih: a.tarih || bugunTarih, ...lg };
    case "tesvik": return {
      tur: "tesvik", bas: a.bas, son: a.son, grup: a.tesvikGrup,
      ...(a.tesvikGrup === "LOKASYON_GRUP" && a.lokasyonTipId ? { lokasyonTipId: a.lokasyonTipId } : {}),
      ...lg,
    };
    case "kalem": return { tur: "kalem", bas: a.bas, son: a.son, altTur: a.kalemTur, ...lg };
    case "mesaiDevamsizlik": return { tur: "mesaiDevamsizlik", yil: a.yil, basAy: a.basAy, sonAy: a.sonAy, ...lg };
    case "karne": return { tur: "karne", personelId: a.personelId, yil: a.yil };
  }
}

export default function Raporlar() {
  const saltOkunur = useSaltOkunur();
  const sablonYazar = !saltOkunur && islemIzni("rapor.sablon");
  const sheetsYazar = !saltOkunur && Boolean(kullaniciIzinleri()) && islemIzni("google.sheets");
  const { firma, firmalar, git } = useCalisma();
  const [gosterim] = useGosterim();
  const [tumFirmalar, setTumFirmalar] = useTumFirmalarSecimi();
  const [ayar, setAyar] = useState(ilkAyar);
  const [rapor, setRapor] = useState<RaporTablosu | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const istekNo = useRef(0);
  const [ara, setAra] = useState("");
  const [grafikAcik, setGrafikAcik] = useState(true);

  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [lokasyonTipleri, setLokasyonTipleri] = useState<LokasyonTipi[]>([]);
  const [lokasyonGruplari, setLokasyonGruplari] = useState<LokasyonGrupDetay[]>([]);
  const [lokasyonYuklendi, setLokasyonYuklendi] = useState(false);
  const [sablonlar, setSablonlar] = useState<RaporSablonu[]>([]);
  const [seciliKolonlar, setSeciliKolonlar] = useState<string[] | null>(null);
  const [kolonModal, setKolonModal] = useState(false);
  const panel = useSagPanel("rapor", "kolon");
  const [odakSatir, setOdakSatir] = useState<Record<string, string | number | null> | null>(null);
  const [sablonAdi, setSablonAdi] = useState("");

  const degis = (d: Partial<Ayar>) => setAyar((x) => ({ ...x, ...d }));
  // Genel Gösterim değişince şube/lokasyon gruplaması ona uyar (Ay/Personel gibi gruplamalara dokunulmaz)
  const gosterimIlk = useRef(true);
  useEffect(() => {
    if (gosterimIlk.current) { gosterimIlk.current = false; return; }
    setAyar((x) => (x.tur === "maliyet" && (x.grup === "SUBE" || x.grup === "LOKASYON") ? { ...x, grup: gosterim === "sgk" ? "SUBE" : "LOKASYON" } : x));
  }, [gosterim]);
  const etkinFirmaId = ayar.tur === "karne" ? (firma?.id ?? null) : (tumFirmalar || !firma ? null : firma.id);

  // Karne için personel listesini yükle
  useEffect(() => {
    if (!firmalar.length || ayar.tur !== "karne") return;
    void window.api["kayit:liste"]("personel", firma ? { firma_id: firma.id } : {}, ["soyad", "ad"]).then((liste) => {
      setPersoneller(liste);
      if (liste.length && !liste.some((p) => p.id === ayar.personelId)) {
        degis({ personelId: liste[0]!.id });
      }
    }).catch(() => { /* yok */ });
  }, [firma, firmalar.length, ayar.tur, ayar.personelId]);

  const lokasyonlariYukle = useCallback(async () => {
    const [t, g] = await Promise.all([
      window.api["lokasyon:tipListe"]().catch(() => [] as LokasyonTipi[]),
      window.api["lokasyon:grupListe"]().catch(() => [] as LokasyonGrupDetay[]),
    ]);
    setLokasyonTipleri(t);
    setLokasyonGruplari(g);
    setLokasyonYuklendi(true);
  }, []);

  useEffect(() => {
    void window.api["rapor:sablonlar"]().then(setSablonlar).catch(() => { /* yok */ });
    void lokasyonlariYukle();
  }, [lokasyonlariYukle]);

  const gruplamaliTipler = useMemo(
    () => lokasyonTipleri.filter((t) => t.aktif === 1 && t.gruplamali === 1),
    [lokasyonTipleri],
  );
  const aktifGruplar = useMemo(
    () => lokasyonGruplari.filter((g) => g.aktif === 1),
    [lokasyonGruplari],
  );

  // localStorage'dan gelen silinmiş/pasif grup veya tip seçimini temizle
  useEffect(() => {
    if (!lokasyonYuklendi) return;
    setAyar((x) => {
      let degisti = false;
      let sonraki = x;
      const tipGecerli = gruplamaliTipler.some((t) => t.id === x.lokasyonTipId);
      if (x.grup === "LOKASYON_GRUP" && !tipGecerli) {
        sonraki = { ...sonraki, grup: "LOKASYON", lokasyonTipId: null };
        degisti = true;
      }
      if (x.turnoverGrup === "LOKASYON_GRUP" && !tipGecerli) {
        sonraki = { ...sonraki, turnoverGrup: "LOKASYON", lokasyonTipId: null };
        degisti = true;
      }
      if (x.tesvikGrup === "LOKASYON_GRUP" && !tipGecerli) {
        sonraki = { ...sonraki, tesvikGrup: "LOKASYON", lokasyonTipId: null };
        degisti = true;
      }
      if (x.lokasyonGrupId != null && !aktifGruplar.some((g) => g.id === x.lokasyonGrupId)) {
        sonraki = { ...sonraki, lokasyonGrupId: null };
        degisti = true;
      }
      return degisti ? sonraki : x;
    });
  }, [lokasyonYuklendi, gruplamaliTipler, aktifGruplar]);

  const maliyetGrupSecenekleri = useMemo(
    () => [
      ...GRUPLAR,
      ...gruplamaliTipler.map((t) => ({ deger: `TIP:${t.id}`, etiket: `${t.ad} bazında` })),
    ],
    [gruplamaliTipler],
  );
  const maliyetGrupDegeri = ayar.grup === "LOKASYON_GRUP" && ayar.lokasyonTipId ? `TIP:${ayar.lokasyonTipId}` : ayar.grup;
  const turnoverGrupSecenekleri = useMemo(
    () => [
      ...TURNOVER_GRUPLAR,
      ...gruplamaliTipler.map((t) => ({ deger: `TIP:${t.id}`, etiket: `${t.ad} bazında` })),
    ],
    [gruplamaliTipler],
  );
  const turnoverGrupDegeri = ayar.turnoverGrup === "LOKASYON_GRUP" && ayar.lokasyonTipId ? `TIP:${ayar.lokasyonTipId}` : ayar.turnoverGrup;
  const tesvikGrupSecenekleri = useMemo(
    () => [
      ...TESVIK_GRUPLAR,
      ...gruplamaliTipler.map((t) => ({ deger: `TIP:${t.id}`, etiket: `${t.ad} bazında` })),
    ],
    [gruplamaliTipler],
  );
  const tesvikGrupDegeri = ayar.tesvikGrup === "LOKASYON_GRUP" && ayar.lokasyonTipId ? `TIP:${ayar.lokasyonTipId}` : ayar.tesvikGrup;
  const lokasyonGrupSecenekleri = useMemo(
    () => [
      { deger: "TUMU", etiket: "Tüm lokasyon grupları" },
      ...grupSecenekListesi(aktifGruplar),
    ],
    [aktifGruplar],
  );
  const karneLokasyonIds = useMemo(
    () => seciliGrupLokasyonIdleri(aktifGruplar, ayar.lokasyonGrupId ? [ayar.lokasyonGrupId] : []),
    [aktifGruplar, ayar.lokasyonGrupId],
  );
  const karnePersoneller = useMemo(
    () => (karneLokasyonIds ? personeller.filter((p) => p.lokasyon_id != null && karneLokasyonIds.has(p.lokasyon_id)) : personeller),
    [personeller, karneLokasyonIds],
  );
  useEffect(() => {
    if (ayar.tur !== "karne") return;
    if (karnePersoneller.length && !karnePersoneller.some((p) => p.id === ayar.personelId)) {
      degis({ personelId: karnePersoneller[0]!.id });
    }
  }, [ayar.tur, ayar.personelId, karnePersoneller]);

  // Rapor türü değişince sütun filtresini sıfırla
  useEffect(() => {
    setSeciliKolonlar(null);
  }, [ayar.tur, etkinFirmaId]);

  const yukle = useCallback(async () => {
    if (!firmalar.length) return;
    if (ayar.tur === "karne" && !ayar.personelId) {
      setRapor(null);
      return;
    }
    if (ayar.tur === "maliyet" && ayar.grup === "LOKASYON_GRUP" && !ayar.lokasyonTipId) return;
    if (ayar.tur === "turnover" && ayar.turnoverGrup === "LOKASYON_GRUP" && !ayar.lokasyonTipId) return;
    if (ayar.tur === "tesvik" && ayar.tesvikGrup === "LOKASYON_GRUP" && !ayar.lokasyonTipId) return;
    // Seçim hızlı değişirse geç gelen eski yanıt yenisinin üzerine yazmasın
    const no = ++istekNo.current;
    setYukleniyor(true);
    try {
      const r = await window.api["rapor:getir"](etkinFirmaId, istek(ayar));
      if (no === istekNo.current) setRapor(r);
    } catch (e) {
      if (no !== istekNo.current) return;
      setRapor(null);
      toast.error(hataMesaji(e));
    } finally {
      if (no === istekNo.current) setYukleniyor(false);
    }
  }, [etkinFirmaId, ayar, firmalar.length]);

  useEffect(() => {
    try { localStorage.setItem(AYAR, JSON.stringify(ayar)); } catch { /* yok */ }
    void yukle();
  }, [yukle, ayar]);
  useVeriTazele(yukle);
  useVeriTazele(() => window.api["rapor:sablonlar"]().then(setSablonlar));
  useVeriTazele(lokasyonlariYukle);

  const etkinKolonAdlari = useMemo(() => {
    if (!rapor) return undefined;
    if (!seciliKolonlar?.length) return undefined;
    const set = new Set(seciliKolonlar);
    const liste = rapor.kolonlar.filter((k) => set.has(k.alan)).map((k) => k.alan);
    return liste.length ? liste : undefined;
  }, [rapor, seciliKolonlar]);

  const kolonlar = useMemo<ColDef[]>(() => {
    const tum = rapor?.kolonlar ?? [];
    const suzulen = etkinKolonAdlari ? tum.filter((k) => etkinKolonAdlari.includes(k.alan)) : tum;
    return suzulen.map((k, i) => ({
      field: k.alan,
      headerName: k.baslik,
      pinned: i === 0 && suzulen.length > 8 ? "left" : undefined,
      ...(k.tur === "para"
        ? {
          ...SAYI_KOLONU, width: 132,
          valueFormatter: (p: { value: unknown }) => (p.value == null ? "" : tl(p.value as string)),
          filterValueGetter: (p) => (p.data?.[k.alan] == null ? null : Number(p.data[k.alan])),
          comparator: (a: unknown, b: unknown) => Number(a ?? 0) - Number(b ?? 0),
        }
        : k.tur === "sayi" ? { ...SAYI_KOLONU, width: 96 }
        : k.tur === "tarih" ? { ...ORTA_KOLON, width: 112 }
        : { flex: 1, minWidth: 130 }),
    }));
  }, [rapor, etkinKolonAdlari]);

  if (!firmalar.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Önce bir firma ekleyin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button>
      </div>
    );
  }

  /** Muhasebeye giden belge: her firma ayrı dosya. */
  const tazminatCikti = async (bicim: "excel" | "pdf") => {
    const yollar = await tazminatDosyalari({ bicim, firmaId: etkinFirmaId, firmalar, kolonlar: etkinKolonAdlari, getir: (f) => window.api["rapor:getir"](f, istek(ayar)) });
    if (yollar.length) toast.success(yollar.length === 1 ? "Dosya kaydedildi" : `${yollar.length} firma için ayrı dosya kaydedildi`);
  };

  const excel = async () => {
    if (!rapor) return;
    try {
      if (ayar.tur === "tazminat") { await tazminatCikti("excel"); return; }
      const yol = await window.api["rapor:excel"](etkinFirmaId, rapor, etkinKolonAdlari);
      if (yol) toast.success("Excel dosyası kaydedildi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const pdf = async () => {
    if (!rapor) return;
    try {
      if (ayar.tur === "tazminat") { await tazminatCikti("pdf"); return; }
      const yol = await window.api["rapor:pdf"](etkinFirmaId, rapor, etkinKolonAdlari);
      if (yol) toast.success("PDF dosyası kaydedildi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const googleSheetsAktar = async () => {
    if (!rapor) return;
    if (ayar.tur === "tazminat" && etkinFirmaId === null) { toast.error("Tazminat Bordrosu firma başına ayrı dosyadır; Google Sheets için önce firma seçin."); return; }
    const secili = etkinKolonAdlari
      ? rapor.kolonlar.filter((k) => etkinKolonAdlari.includes(k.alan))
      : rapor.kolonlar;
    const sutunlar = secili.map((k) => k.baslik);
    const satirlar = [
      ...rapor.satirlar.map((r) => secili.map((k) => r[k.alan] ?? null)),
      ...(rapor.toplam ? [secili.map((k) => rapor.toplam![k.alan] ?? null)] : []),
    ];
    try {
      const s = await window.api["google:sheetsAktar"]({ baslik: rapor.baslik, sutunlar, satirlar });
      toast.success(`Google Sheets oluşturuldu: ${s.ad}`, {
        action: { label: "Aç", onClick: () => window.open(s.url, "_blank", "noopener,noreferrer") },
      });
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const sablonKaydetAd = async (adi: string) => {
    if (!rapor || !adi.trim()) return;
    const secilen = etkinKolonAdlari ?? rapor.kolonlar.map((k) => k.alan);
    try {
      const guncel = await window.api["rapor:sablonKaydet"]({
        id: `${ayar.tur}-${Date.now()}`, ad: adi.trim(), tur: ayar.tur, kolonlar: secilen,
      });
      setSablonlar(guncel);
      setSablonAdi("");
      toast.success("Sütun şablonu kaydedildi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const sablonKaydet = () => sablonKaydetAd(sablonAdi);

  const sablonSil = async (id: string) => {
    try {
      setSablonlar(await window.api["rapor:sablonSil"](id));
      toast.success("Şablon silindi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const aralik = ["maliyet", "ucret", "izin", "avans", "turnover", "tesvik", "kalem"].includes(ayar.tur);
  const tekAy = ["banka", "fis", "tazminat"].includes(ayar.tur);
  const tekTarih = ["karsilik", "demografi"].includes(ayar.tur);
  const turSablonlari = sablonlar.filter((s) => s.tur === ayar.tur);

  const panelVeri = {
    rapor, seciliKolonlar, kolonSec: setSeciliKolonlar, sablonlar: turSablonlari, sablonKaydet: (ad: string) => { setSablonAdi(ad); void sablonKaydetAd(ad); }, sablonSil: (id: string) => void sablonSil(id),
    odak: odakSatir, excel: () => void excel(), pdf: () => void pdf(), grafikAcik, grafikDegis: () => setGrafikAcik((x) => !x),
  };
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Rapor", gruplar: [
      { ad: "Kapsam", ogeler: [{ id: "firma", ad: "Firma", ozel: <>
          {ayar.tur !== "karne" && (
            <Button
              size="sm"
              variant={etkinFirmaId === null ? "default" : "outline"}
              onClick={() => setTumFirmalar((v) => !v)}
              disabled={!firma}
            >
              <Building2 className="size-4" />
              {etkinFirmaId === null ? "Tüm Firmalar" : firma?.kod}
            </Button>
          )}

      </> }] },
      { ad: "Parametreler", ogeler: [{ id: "param", ad: "Parametreler", ozel: <div className="flex flex-wrap items-center gap-1.5">
          {ayar.tur === "maliyet" && (
            <Secim
              className="w-44"
              deger={maliyetGrupDegeri}
              degisti={(v) => {
                if (!v) return;
                if (v.startsWith("TIP:")) degis({ grup: "LOKASYON_GRUP", lokasyonTipId: Number(v.slice(4)) });
                else degis({ grup: v as (typeof GRUPLAR)[number]["deger"], lokasyonTipId: null });
              }}
              secenekler={maliyetGrupSecenekleri}
            />
          )}
          {ayar.tur === "turnover" && (
            <Secim
              className="w-44"
              deger={turnoverGrupDegeri}
              degisti={(v) => {
                if (!v) return;
                if (v.startsWith("TIP:")) degis({ turnoverGrup: "LOKASYON_GRUP", lokasyonTipId: Number(v.slice(4)) });
                else degis({ turnoverGrup: v as (typeof TURNOVER_GRUPLAR)[number]["deger"], lokasyonTipId: null });
              }}
              secenekler={turnoverGrupSecenekleri}
            />
          )}
          {ayar.tur === "tesvik" && (
            <Secim
              className="w-44"
              deger={tesvikGrupDegeri}
              degisti={(v) => {
                if (!v) return;
                if (v.startsWith("TIP:")) degis({ tesvikGrup: "LOKASYON_GRUP", lokasyonTipId: Number(v.slice(4)) });
                else degis({ tesvikGrup: v as (typeof TESVIK_GRUPLAR)[number]["deger"], lokasyonTipId: null });
              }}
              secenekler={tesvikGrupSecenekleri}
            />
          )}
          {aktifGruplar.length > 0 && (
            <Secim
              className="w-56"
              deger={ayar.lokasyonGrupId ? String(ayar.lokasyonGrupId) : "TUMU"}
              degisti={(v) => degis({ lokasyonGrupId: !v || v === "TUMU" ? null : Number(v) })}
              secenekler={lokasyonGrupSecenekleri}
            />
          )}
          {ayar.tur === "kalem" && (
            <Secim
              className="w-36"
              deger={ayar.kalemTur}
              degisti={(v) => v && degis({ kalemTur: v as "ODEME" | "KESINTI" })}
              secenekler={[{ deger: "ODEME", etiket: "Ek Ödemeler" }, { deger: "KESINTI", etiket: "Kesintiler" }]}
            />
          )}

          {aralik && (
            <>
              <Input type="month" className="h-8 w-44" value={ayar.bas} onChange={(e) => degis({ bas: e.target.value })} title="Başlangıç ayı" />
              <span className="text-muted-foreground">–</span>
              <Input type="month" className="h-8 w-44" value={ayar.son} onChange={(e) => degis({ son: e.target.value })} title="Bitiş ayı" />
            </>
          )}
          {ayar.tur === "karsilastirma" && (
            <>
              <Input type="month" className="h-8 w-44" value={ayar.ayOnceki} onChange={(e) => degis({ ayOnceki: e.target.value })} title="Önceki ay" />
              <span className="text-xs text-muted-foreground">→</span>
              <Input type="month" className="h-8 w-44" value={ayar.ay} onChange={(e) => degis({ ay: e.target.value })} title="Karşılaştırılan ay" />
            </>
          )}
          {tekAy && <Input type="month" className="h-8 w-44" value={ayar.ay} onChange={(e) => degis({ ay: e.target.value })} title="Bordro ayı" />}
          {ayar.tur === "banka" && (
            <Secim
              className="w-32"
              deger={ayar.odeme ?? "TUMU"}
              degisti={(v) => v && degis({ odeme: v as BankaOdemeTuru })}
              secenekler={[
                { deger: "TUMU", etiket: "Tüm net" },
                { deger: "BIRINCI", etiket: "1. Ödeme" },
                { deger: "IKINCI", etiket: "2. Ödeme" },
              ]}
            />
          )}
          {ayar.tur === "personel" && (
            <>
              <Input type="date" className="h-8 w-36" value={ayar.personelTarih} onChange={(e) => degis({ personelTarih: e.target.value })} title="Bu tarihte çalışanlar (boş: tümü)" />
              {ayar.personelTarih && <Button size="sm" variant="ghost" onClick={() => degis({ personelTarih: "" })}>Tümü</Button>}
            </>
          )}
          {tekTarih && (
            <Input type="date" className="h-8 w-36" value={ayar.tarih} onChange={(e) => degis({ tarih: e.target.value })} title="Tarih itibarıyla" />
          )}
          {(ayar.tur === "mesaiDevamsizlik" || ayar.tur === "karne") && (
            <Input
              type="number"
              className="h-8 w-20 tabular"
              value={ayar.yil}
              onChange={(e) => degis({ yil: Math.max(2020, Math.min(2035, Number(e.target.value) || buYil)) })}
              title="Yıl"
            />
          )}
          {ayar.tur === "karne" && (
            <Secim
              className="w-56"
              deger={String(ayar.personelId)}
              degisti={(v) => v && degis({ personelId: Number(v) })}
              secenekler={karnePersoneller.map((p) => ({ deger: String(p.id), etiket: `${p.ad} ${p.soyad}` }))}
            />
          )}

      </div> }] },
      { ad: "Çıktı", ogeler: [
        { id: "yenile", ad: "Yenile", ikon: RefreshCw, onClick: () => void yukle() },
        { id: "pdf", ad: "PDF", ikon: FileText, devreDisi: !rapor?.satirlar.length, onClick: () => void pdf() },
        { id: "excel", ad: "Excel", ikon: FileSpreadsheet, devreDisi: !rapor?.satirlar.length, onClick: () => void excel() },
        ...(sheetsYazar ? [{ id: "gsheets", ad: "Google Sheets", ikon: Sheet, devreDisi: !rapor?.satirlar.length, onClick: () => void googleSheetsAktar() }] : []),
      ] },
      { ad: "Görünüm", ogeler: [
        ...(rapor?.grafikler?.length ? [{ id: "grafik", ad: "Grafik", ikon: BarChart2, secili: grafikAcik, onClick: () => setGrafikAcik((v) => !v) }] : []),
        { id: "kolon", ad: `Sütunlar${etkinKolonAdlari ? ` (${etkinKolonAdlari.length})` : ""}`, ikon: Columns3, devreDisi: !rapor, onClick: () => setKolonModal(true) },
        { id: "ara", ad: "Ara", ozel: <AramaIkonu yerTutucu="Tabloda ara…" deger={ara} degisti={setAra} /> },
      ] },
    ] },
  ];
  return (
    <PanelKabuk panel={panel} sekmeler={raporPanelSekmeleri(panelVeri)} baglam={<span className="font-medium">{rapor?.baslik ?? "Rapor"}</span>} className="h-full">
    <div className="flex h-full min-h-0">
      {/* Sol kategorili rapor listesi */}
      <aside className="w-56 shrink-0 overflow-y-auto border-r bg-muted/20 p-3">
        <div className="mb-2 px-2 text-sm font-semibold tracking-tight">Rapor Merkezi</div>
        <div className="flex flex-col gap-3">
          {KATALOG.map((kat) => (
            <div key={kat.kategori} className="flex flex-col gap-0.5">
              <div className="px-2 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                {kat.kategori}
              </div>
              {kat.ogeler.map((o) => (
                <button
                  key={o.tur}
                  onClick={() => degis({ tur: o.tur })}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                    ayar.tur === o.tur ? "bg-accent font-semibold text-primary" : "hover:bg-accent/60",
                  )}
                >
                  {o.etiket}
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      {/* Ana rapor alanı */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 px-3 py-2">
        <Serit anahtar="rapor" sekmeler={seritSekmeleri} sag={<div className="mr-1 flex items-center gap-2">{yukleniyor && <span className="text-xs text-muted-foreground">hesaplanıyor…</span>}<PanelDugmesi panel={panel} /></div>} />

        {/* Kayıtlı sütun şablonu hızlı seçim çubuğu */}
        {turSablonlari.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Şablonlar:</span>
            <Button size="xs" variant={!seciliKolonlar ? "secondary" : "ghost"} onClick={() => setSeciliKolonlar(null)}>
              Tümü
            </Button>
            {turSablonlari.map((s) => (
              <Button
                key={s.id}
                size="xs"
                variant={seciliKolonlar?.join(",") === s.kolonlar.join(",") ? "secondary" : "outline"}
                onClick={() => setSeciliKolonlar(s.kolonlar)}
              >
                {s.ad}
              </Button>
            ))}
          </div>
        )}

        {rapor && (
          <>
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">{rapor.baslik}</h2>
              <span className="text-xs text-muted-foreground">{rapor.satirlar.length} satır</span>
            </div>

            {!!rapor.kpiler?.length && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {rapor.kpiler.map((k) => (
                  <div
                    key={k.etiket}
                    className={cn(
                      "rounded-lg border bg-card p-2.5",
                      k.vurgu === "tehlike" && "border-red-300 dark:border-red-800",
                      k.vurgu === "uyari" && "border-amber-300 dark:border-amber-800",
                      k.vurgu === "iyi" && "border-emerald-300 dark:border-emerald-800",
                    )}
                  >
                    <div className="text-[11px] text-muted-foreground">{k.etiket}</div>
                    <div className="mt-0.5 text-base font-bold tabular">{k.deger}</div>
                    {k.alt && <div className="text-[11px] text-muted-foreground">{k.alt}</div>}
                  </div>
                ))}
              </div>
            )}

            {grafikAcik && !!rapor.grafikler?.length && (
              <div className={cn("grid gap-2.5", rapor.grafikler.length > 1 ? "lg:grid-cols-2" : "grid-cols-1")}>
                {rapor.grafikler.map((g) => <GrafikKarti key={g.baslik} grafik={g} />)}
              </div>
            )}

            {rapor.uyarilar.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                {rapor.uyarilar.map((u) => <div key={u} className="flex gap-1.5"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{u}</div>)}
              </div>
            )}
          </>
        )}

        <VeriTablosu
          gorunumAnahtari={`rapor-${ayar.tur}`}
          baslik={rapor?.baslik ?? "Rapor"}
          arama={ara}
          aramaDegisti={setAra}
          aramaGizle
          aramaYerTutucu="Tabloda ara…"
          rowData={rapor?.satirlar ?? []}
          columnDefs={kolonlar}
          defaultColDef={{ sortable: true, filter: true, resizable: true }}
          pinnedBottomRowData={rapor?.toplam ? [rapor.toplam] : []}
          getRowStyle={(p) => (p.node.rowPinned ? { fontWeight: 600 } : undefined)}
          overlayNoRowsTemplate="Kayıt yok"
        />
      </div>

      {/* Sütun Seçimi & Şablon Penceresi */}
      <Dialog open={kolonModal} onOpenChange={setKolonModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Sütunlar &amp; Şablonlar</DialogTitle>
            <DialogDescription>Tabloda, Excel ve PDF çıktısında görünecek sütunları seçin.</DialogDescription>
          </DialogHeader>
          {rapor && (
            <div className="grid gap-3">
              <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto rounded border p-2.5">
                {rapor.kolonlar.map((k) => {
                  const secili = !seciliKolonlar || seciliKolonlar.includes(k.alan);
                  return (
                    <label key={k.alan} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={secili}
                        onCheckedChange={(ok) => {
                          const tum = rapor.kolonlar.map((x) => x.alan);
                          const baz = seciliKolonlar ?? tum;
                          const yeni = ok ? [...new Set([...baz, k.alan])] : baz.filter((x) => x !== k.alan);
                          setSeciliKolonlar(yeni.length === tum.length ? null : yeni);
                        }}
                      />
                      <span>{k.baslik}</span>
                    </label>
                  );
                })}
              </div>

              {sablonYazar && (
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Label className="text-[11px]">Yeni şablon adı</Label>
                    <Input className="h-8 text-xs" placeholder="Örn. Yönetim Özeti" value={sablonAdi} onChange={(e) => setSablonAdi(e.target.value)} />
                  </div>
                  <Button size="sm" onClick={() => void sablonKaydet()} disabled={!sablonAdi.trim()}>
                    <Plus className="size-4" /> Şablon Kaydet
                  </Button>
                </div>
              )}

              {turSablonlari.length > 0 && (
                <div className="flex flex-col gap-1">
                  <div className="text-[11px] font-medium text-muted-foreground">Bu raporun kayıtlı şablonları</div>
                  {turSablonlari.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded border px-2.5 py-1 text-xs">
                      <button className="text-left font-medium hover:underline" onClick={() => { setSeciliKolonlar(s.kolonlar); setKolonModal(false); }}>
                        {s.ad} <span className="text-muted-foreground">({s.kolonlar.length} sütun)</span>
                      </button>
                      {sablonYazar && (
                        <button className="text-muted-foreground hover:text-destructive" onClick={() => void sablonSil(s.id)}>
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSeciliKolonlar(null)}>Tümünü Seç</Button>
            <Button size="sm" onClick={() => setKolonModal(false)}>Tamam</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </PanelKabuk>
  );
}
