/** Aylık bordro iki bloklu kart görünümü: sağ tık menülü, daralt/genişletli SGK-gruplu liste + kompakt, @container responsive bordro kartı. */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  AlertOctagon,
  ArrowUpDown,
  Building2,
  CalendarOff,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsLeftRight,
  CircleMinus,
  CirclePlus,
  Clock,
  Coins,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Layers,
  List,
  Lock,
  MapPin,
  MinusCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Scale,
  Search,
  Shield,
  TrendingUp,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { BordroDonemi, BordroSatiri } from "../../../../shared/api";
import { sagTikIslendi, useSagTik, type SagTikOgesi } from "@/components/SagTikMenusu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tl } from "@/lib/bicim";
import { grupRozet, kanunRozet } from "@/lib/bordroEtiket";
import { kurustanSayi, metindenKurus } from "@/lib/dogrulama";
import { trAramaMetni, trYazimDuzeni } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useGosterim } from "../../calisma";

type SolMod = "dar" | "normal" | "genis";
type SiralamaTuru = "ad_asc" | "ad_desc" | "sicil_asc" | "net_desc" | "net_asc" | "brut_desc" | "maliyet_desc";
type GrupTuru = "sube" | "lokasyon" | "yok";

const SOL_MOD_ANAHTARI = "bordro.kart.solPanel";
const AVANS = "AVANS KESİNTİSİ";
const BES = "BES KESİNTİSİ";
const ICRA = new Set(["HACİZ KESİNTİSİ", "NAFAKA KESİNTİSİ"]);

const SIRALAMA_SECENEKLERI: Array<[SiralamaTuru, string]> = [
  ["ad_asc", "Ad Soyad (A–Z)"],
  ["ad_desc", "Ad Soyad (Z–A)"],
  ["sicil_asc", "Sicil (Artan)"],
  ["net_desc", "Net (Yüksek → Düşük)"],
  ["net_asc", "Net (Düşük → Yüksek)"],
  ["brut_desc", "Brüt (Yüksek → Düşük)"],
  ["maliyet_desc", "Maliyet (Yüksek → Düşük)"],
];

function solModOku(): SolMod {
  try {
    const v = localStorage.getItem(SOL_MOD_ANAHTARI);
    if (v === "dar" || v === "normal" || v === "genis") return v;
  } catch { /* yok */ }
  return "normal";
}

const kurus = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  try {
    return metindenKurus(String(v));
  } catch {
    return 0;
  }
};

const sonucAlani = (s: BordroSatiri, ...alanlar: string[]) =>
  alanlar.reduce((t, a) => t + kurus((s.sonuc as Record<string, string> | null)?.[a]), 0);

const para = (n: number) => tl(kurustanSayi(n));

function basHarfler(ad: string, soyad: string): string {
  return `${[...ad.trim()][0] ?? ""}${[...soyad.trim()][0] ?? ""}`.toLocaleUpperCase("tr-TR") || "?";
}

export interface BordroKartGorunumuProps {
  veri: BordroDonemi;
  donemEtiketi: string;
  duzenlenebilir: boolean;
  uretiliyor: boolean;
  odemeSutunlari: string[];
  kesintiSutunlari: string[];
  tekrar: Set<string>;
  kisaKalemAdi: (ad: string) => string;
  hucreYaz: (satir: BordroSatiri, colId: string, hamDeger: string) => void;
  personelAc: (personelId: number) => void;
  ciktiAc: (tur: "dokum" | "pusula" | "excel", kisiler: Array<{ id: number; ad: string }>) => void;
  hizliCikti: (tur: "pusula" | "excel", personelIdler: number[]) => Promise<void>;
  kalemEkle: (tur: "odeme" | "kesinti", ad: string) => void;
  seciliAnahtar: string | null;
  seciliAnahtarDegisti: (anahtar: string | null) => void;
  /** Kayıt reddedilince artar; giriş kutuları yazılan taslağı bırakıp kayıtlı değere döner */
  girisYenileme: number;
}

export function BordroKartGorunumu({
  girisYenileme,
  veri,
  donemEtiketi,
  duzenlenebilir,
  uretiliyor,
  odemeSutunlari,
  kesintiSutunlari,
  tekrar,
  kisaKalemAdi,
  hucreYaz,
  personelAc,
  ciktiAc,
  hizliCikti,
  kalemEkle,
  seciliAnahtar,
  seciliAnahtarDegisti,
}: BordroKartGorunumuProps) {
  const { ac: sagTikAc } = useSagTik();
  const [gosterim] = useGosterim();
  const [solMod, setSolMod] = useState<SolMod>(solModOku);
  const [ara, setAra] = useState("");
  const [sira, setSira] = useState<SiralamaTuru>("ad_asc");
  const [grupTuru, setGrupTuru] = useState<GrupTuru>(gosterim === "sgk" ? "sube" : "lokasyon");
  useEffect(() => { setGrupTuru((g) => (g === "yok" ? g : gosterim === "sgk" ? "sube" : "lokasyon")); }, [gosterim]);
  const [kapaliGruplar, setKapaliGruplar] = useState<Set<string>>(new Set());
  const [acikOdemeler, setAcikOdemeler] = useState<string[]>([]);
  const [acikKesintiler, setAcikKesintiler] = useState<string[]>([]);

  const solModKaydet = (m: SolMod) => {
    setSolMod(m);
    try { localStorage.setItem(SOL_MOD_ANAHTARI, m); } catch { /* sessiz */ }
  };

  const bulunan = useMemo(() => {
    const parcalar = trAramaMetni(ara).split(/\s+/).filter(Boolean);
    const filtreli = veri.satirlar.filter((s) => {
      if (!parcalar.length) return true;
      const metin = trAramaMetni(`${s.personelId} ${s.ad} ${s.soyad} ${s.subeAdi} ${s.lokasyonAdi} ${s.grup} ${s.kanunNo ?? ""}`);
      return parcalar.every((p) => metin.includes(p));
    });

    const karsilastir = (a: BordroSatiri, b: BordroSatiri): number => {
      const adA = `${a.ad} ${a.soyad}`;
      const adB = `${b.ad} ${b.soyad}`;
      switch (sira) {
        case "ad_desc":
          return adB.localeCompare(adA, "tr-TR");
        case "sicil_asc":
          return a.personelId - b.personelId || adA.localeCompare(adB, "tr-TR");
        case "net_desc":
          return sonucAlani(b, "netOdenecek") - sonucAlani(a, "netOdenecek") || adA.localeCompare(adB, "tr-TR");
        case "net_asc":
          return sonucAlani(a, "netOdenecek") - sonucAlani(b, "netOdenecek") || adA.localeCompare(adB, "tr-TR");
        case "brut_desc":
          return sonucAlani(b, "brutToplam") - sonucAlani(a, "brutToplam") || adA.localeCompare(adB, "tr-TR");
        case "maliyet_desc":
          return sonucAlani(b, "toplamMaliyet") - sonucAlani(a, "toplamMaliyet") || adA.localeCompare(adB, "tr-TR");
        default:
          return adA.localeCompare(adB, "tr-TR");
      }
    };

    return [...filtreli].sort(karsilastir);
  }, [veri.satirlar, ara, sira]);

  const gruplar = useMemo(() => {
    if (grupTuru === "yok") {
      const toplamNet = bulunan.reduce((t, s) => t + sonucAlani(s, "netOdenecek"), 0);
      return [{ anahtar: "__tumu", baslik: "Tüm Personel", satirlar: bulunan, toplamNet }];
    }
    const harita = new Map<string, BordroSatiri[]>();
    for (const s of bulunan) {
      const ham = grupTuru === "sube" ? s.subeAdi : s.lokasyonAdi;
      const etiket = ham?.trim() ? trYazimDuzeni(ham) : (grupTuru === "sube" ? "Şube Tanımsız" : "Lokasyon Tanımsız");
      const mevcut = harita.get(etiket);
      if (mevcut) mevcut.push(s);
      else harita.set(etiket, [s]);
    }
    return [...harita.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "tr-TR"))
      .map(([baslik, satirlar]) => ({
        anahtar: `${grupTuru}:${baslik}`,
        baslik,
        satirlar,
        toplamNet: satirlar.reduce((t, s) => t + sonucAlani(s, "netOdenecek"), 0),
      }));
  }, [bulunan, grupTuru]);

  const siraliListe = useMemo(() => gruplar.flatMap((g) => g.satirlar), [gruplar]);
  const seciliIndex = Math.max(0, siraliListe.findIndex((s) => s.anahtar === seciliAnahtar));
  const secili = siraliListe.find((s) => s.anahtar === seciliAnahtar) ?? siraliListe[0] ?? null;
  const kartDuzenlenebilir = duzenlenebilir && !secili?.kilitli;

  // Ekranda açık olan kişi üst ekrana da bildirilir: araç çubuğundaki Bordro/Pusula düğmesi onu basar
  const acikAnahtar = secili?.anahtar ?? null;
  useEffect(() => {
    if (acikAnahtar && acikAnahtar !== seciliAnahtar) seciliAnahtarDegisti(acikAnahtar);
  }, [acikAnahtar, seciliAnahtar, seciliAnahtarDegisti]);

  // Kişi değişince manuel açılan boş giriş kutuları sıfırlanır
  useEffect(() => {
    setAcikOdemeler([]);
    setAcikKesintiler([]);
  }, [secili?.anahtar]);

  const grupDegistir = (anahtar: string) => {
    setKapaliGruplar((eski) => {
      const yeni = new Set(eski);
      if (yeni.has(anahtar)) yeni.delete(anahtar);
      else yeni.add(anahtar);
      return yeni;
    });
  };

  const tumGruplariAc = () => setKapaliGruplar(new Set());
  const tumGruplariDaralt = () => setKapaliGruplar(new Set(gruplar.map((g) => g.anahtar)));
  const hepsiKapali = grupTuru !== "yok" && gruplar.length > 0 && gruplar.every((g) => kapaliGruplar.has(g.anahtar));

  const listeMenuOgeleri = (ekGrup?: { anahtar: string; baslik: string }): SagTikOgesi[] => {
    const ogeler: SagTikOgesi[] = [];
    if (ekGrup && grupTuru !== "yok") {
      const kapali = kapaliGruplar.has(ekGrup.anahtar);
      ogeler.push(
        {
          etiket: kapali ? `"${ekGrup.baslik}" grubunu genişlet` : `"${ekGrup.baslik}" grubunu daralt`,
          ikon: kapali ? ChevronDown : ChevronRight,
          onClick: () => grupDegistir(ekGrup.anahtar),
        },
        { tur: "ayrac" },
      );
    }
    ogeler.push(
      {
        etiket: "Tüm grupları genişlet",
        ikon: ChevronDown,
        devreDisi: grupTuru === "yok" || kapaliGruplar.size === 0,
        onClick: tumGruplariAc,
      },
      {
        etiket: "Tüm grupları daralt",
        ikon: ChevronRight,
        devreDisi: grupTuru === "yok" || hepsiKapali,
        onClick: tumGruplariDaralt,
      },
      { tur: "ayrac" },
      {
        etiket: "Gruplama",
        ikon: FolderKanban,
        altOgeler: ([
          ["sube", "SGK Şube", Building2],
          ["lokasyon", "Lokasyon", MapPin],
          ["yok", "Düz Liste", List],
        ] as const).map(([kod, etiket, ikon]) => ({
          etiket,
          ikon,
          secili: grupTuru === kod,
          onClick: () => setGrupTuru(kod),
        })),
      },
      {
        etiket: "Sıralama",
        ikon: ArrowUpDown,
        altOgeler: SIRALAMA_SECENEKLERI.map(([kod, etiket]) => ({
          etiket,
          secili: sira === kod,
          onClick: () => setSira(kod),
        })),
      },
      { tur: "ayrac" },
      {
        etiket: "Listeyi daralt",
        ikon: PanelLeftClose,
        secili: solMod === "dar",
        onClick: () => solModKaydet("dar"),
      },
      {
        etiket: "Normal genişlik",
        ikon: Layers,
        secili: solMod === "normal",
        onClick: () => solModKaydet("normal"),
      },
      {
        etiket: "Listeyi genişlet",
        ikon: PanelLeftOpen,
        secili: solMod === "genis",
        onClick: () => solModKaydet("genis"),
      },
    );
    return ogeler;
  };

  const solPanelSagTik = (e: ReactMouseEvent<HTMLElement>) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [data-bordro-kisi]")) return;
    e.preventDefault();
    sagTikIslendi(e.nativeEvent);
    const grupEl = e.target instanceof Element ? e.target.closest("[data-bordro-grup]") : null;
    const ekGrup = grupEl
      ? {
          anahtar: grupEl.getAttribute("data-bordro-grup") ?? "",
          baslik: grupEl.getAttribute("data-bordro-grup-ad") ?? "Grup",
        }
      : undefined;
    sagTikAc({
      x: e.clientX,
      y: e.clientY,
      baslik: ekGrup?.baslik ?? "Personel Listesi",
      ogeler: listeMenuOgeleri(ekGrup),
    });
  };

  const kisiMenusuAc = (e: ReactMouseEvent, s: BordroSatiri, listeAltMenu = false) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
    e.preventDefault();
    e.stopPropagation();
    sagTikIslendi(e.nativeEvent);
    const kisiObj = { id: s.personelId, ad: `${s.ad} ${s.soyad}` };
    const ogeler: SagTikOgesi[] = [
      { etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(s.personelId) },
      {
        etiket: "Bordro çıktısı al…",
        ikon: Printer,
        devreDisi: uretiliyor,
        onClick: () => ciktiAc("dokum", [kisiObj]),
      },
      {
        etiket: "Ücret pusulası (PDF)",
        ikon: Receipt,
        devreDisi: uretiliyor,
        onClick: () => void hizliCikti("pusula", [s.personelId]),
      },
      {
        etiket: "Excel aktar (bu kişi)",
        ikon: FileSpreadsheet,
        devreDisi: uretiliyor,
        onClick: () => void hizliCikti("excel", [s.personelId]),
      },
    ];
    if (listeAltMenu) {
      ogeler.push(
        { tur: "ayrac" },
        { etiket: "Liste ve gruplar", ikon: FolderKanban, altOgeler: listeMenuOgeleri() },
      );
    }
    sagTikAc({ x: e.clientX, y: e.clientY, baslik: kisiObj.ad, ogeler });
  };

  const oncekiSonraki = (fark: number) => {
    if (!siraliListe.length) return;
    const hedef = siraliListe[(seciliIndex + fark + siraliListe.length) % siraliListe.length];
    if (hedef) seciliAnahtarDegisti(hedef.anahtar);
  };

  const GrupIkonu = grupTuru === "sube" ? Building2 : grupTuru === "lokasyon" ? MapPin : List;

  // Seçili kişide sadece sıfır olmayan veya manuel eklenmiş kalemler gösterilir
  const gorunenOdemeler = useMemo(() => {
    if (!secili) return [];
    const adaylar = [...new Set([...odemeSutunlari, ...acikOdemeler])];
    return adaylar.filter((a) => (secili.puantaj.odemeler[a] ?? 0) !== 0 || acikOdemeler.includes(a));
  }, [secili, odemeSutunlari, acikOdemeler]);

  const eklenebilirOdemeler = useMemo(
    () => (veri.odemeTanimlari ?? []).filter((a) => !gorunenOdemeler.includes(a)),
    [veri.odemeTanimlari, gorunenOdemeler],
  );

  const gorunenKesintiler = useMemo(() => {
    if (!secili) return [];
    const adaylar = [...new Set([...kesintiSutunlari, ...acikKesintiler])];
    return adaylar.filter((a) => (secili.puantaj.kesintiler[a] ?? 0) !== 0 || acikKesintiler.includes(a));
  }, [secili, kesintiSutunlari, acikKesintiler]);

  const eklenebilirKesintiler = useMemo(
    () => (veri.kesintiTanimlari ?? []).filter((a) => !gorunenKesintiler.includes(a)),
    [veri.kesintiTanimlari, gorunenKesintiler],
  );

  const seciliGrupRozet = secili ? grupRozet(secili.grup, secili.engelliDerece) : null;
  const seciliKanunRozet = secili ? kanunRozet(secili.kanunNo) : null;

  return (
    <div className="flex min-h-80 flex-1 gap-3 overflow-hidden">
      {/* Sol blok: her yerinde sağ tık menülü, daralt/genişletli SGK-gruplu liste */}
      {solMod === "dar" ? (
        <aside
          data-bordro-sol
          onContextMenu={solPanelSagTik}
          className="flex w-12 shrink-0 flex-col items-center gap-2 rounded-xl border bg-card py-2 shadow-xs"
        >
          <button
            type="button"
            data-bordro-sol-toggle
            onClick={() => solModKaydet("normal")}
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            title="İsim listesini genişlet"
          >
            <PanelLeftOpen className="size-4" />
          </button>
          <div className="h-px w-6 bg-border" />
          <GrupIkonu className="size-4 text-primary" />
          <span className="tabular rounded-full bg-primary/12 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
            {bulunan.length}
          </span>
          <span className="mt-2 [writing-mode:vertical-rl] rotate-180 text-[11px] font-medium tracking-wide text-muted-foreground">
            Personel Listesi
          </span>
        </aside>
      ) : (
        <aside
          data-bordro-sol
          onContextMenu={solPanelSagTik}
          className={cn(
            "flex shrink-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-[width] duration-150",
            solMod === "genis" ? "w-96" : "w-72 xl:w-80",
          )}
        >
          <div className="flex flex-col gap-2 border-b bg-muted/25 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <GrupIkonu className="size-3.5 shrink-0 text-primary" />
                <span className="truncate text-xs font-semibold">Personel Listesi</span>
                <span className="tabular rounded-full bg-primary/12 px-1.5 text-[10px] leading-4 font-semibold text-primary">
                  {bulunan.length}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {grupTuru !== "yok" && gruplar.length > 0 && (
                  <button
                    type="button"
                    data-bordro-sol-gruplar
                    onClick={hepsiKapali ? tumGruplariAc : tumGruplariDaralt}
                    className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                    title={hepsiKapali ? "Tüm grupları genişlet" : "Tüm grupları daralt"}
                  >
                    <ChevronsDownUp className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => solModKaydet(solMod === "genis" ? "normal" : "genis")}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                  title={solMod === "genis" ? "Normal genişlik" : "Listeyi genişlet"}
                >
                  <ChevronsLeftRight className="size-3.5" />
                </button>
                <button
                  type="button"
                  data-bordro-sol-toggle
                  onClick={() => solModKaydet("dar")}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                  title="Listeyi daralt"
                >
                  <PanelLeftClose className="size-3.5" />
                </button>
              </div>
            </div>

            <AramaIkonu yerTutucu="Ad, sicil, kanun, şube ara…" deger={ara} degisti={setAra} />

            <select
              data-bordro-sira
              value={sira}
              onChange={(e) => setSira(e.target.value as SiralamaTuru)}
              className="h-7 w-full rounded-md border border-input bg-card px-1.5 text-[11px] outline-none focus:border-ring"
              title="Liste sıralaması"
            >
              {SIRALAMA_SECENEKLERI.map(([kod, etiket]) => (
                <option key={kod} value={kod}>{etiket}</option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-0.5 rounded-md border bg-card p-0.5 text-[10px]">
              {([
                ["sube", "SGK Şube"],
                ["lokasyon", "Lokasyon"],
                ["yok", "Düz Liste"],
              ] as const).map(([kod, etiket]) => (
                <button
                  key={kod}
                  type="button"
                  onClick={() => setGrupTuru(kod)}
                  className={cn(
                    "rounded px-1.5 py-1 font-medium transition-colors",
                    grupTuru === kod ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {etiket}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {gruplar.map((g) => {
              const kapali = kapaliGruplar.has(g.anahtar);
              return (
                <div key={g.anahtar} className="mb-1.5 last:mb-0">
                  {grupTuru !== "yok" && (
                    <button
                      type="button"
                      data-bordro-grup={g.anahtar}
                      data-bordro-grup-ad={g.baslik}
                      onClick={() => grupDegistir(g.anahtar)}
                      className="sticky top-0 z-10 mb-1 flex w-full items-center gap-1.5 rounded-lg border border-primary/15 bg-primary/[0.06] px-2 py-1 text-left backdrop-blur-xs transition-colors hover:bg-primary/12"
                    >
                      {kapali ? <ChevronRight className="size-3 shrink-0 text-primary" /> : <ChevronDown className="size-3 shrink-0 text-primary" />}
                      <GrupIkonu className="size-3 shrink-0 text-primary/80" />
                      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground" title={g.baslik}>
                        {g.baslik}
                      </span>
                      <span className="tabular shrink-0 rounded-full bg-card px-1.5 text-[10px] font-semibold text-muted-foreground">
                        {g.satirlar.length}
                      </span>
                      <span className="tabular shrink-0 text-[10px] font-semibold text-primary">
                        {para(g.toplamNet)}
                      </span>
                    </button>
                  )}

                  {!kapali && (
                    <div className="flex flex-col gap-0.5 pl-0.5">
                      {g.satirlar.map((s) => {
                        const aktif = s.anahtar === secili?.anahtar;
                        const net = sonucAlani(s, "netOdenecek");
                        const ozelGrup = s.grup && s.grup.toLocaleUpperCase("tr-TR") !== "NORMAL"
                          ? grupRozet(s.grup, s.engelliDerece)
                          : null;
                        return (
                          <button
                            key={s.anahtar}
                            type="button"
                            data-bordro-kisi={s.anahtar}
                            onClick={() => seciliAnahtarDegisti(s.anahtar)}
                            onDoubleClick={() => personelAc(s.personelId)}
                            onContextMenu={(e) => kisiMenusuAc(e, s, true)}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors",
                              aktif
                                ? "border-primary/45 bg-primary/10 shadow-2xs"
                                : "border-transparent hover:bg-accent/60",
                            )}
                          >
                            <span
                              className={cn(
                                "flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                                s.hata
                                  ? "bg-destructive/15 text-destructive"
                                  : aktif
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted text-muted-foreground",
                              )}
                            >
                              {basHarfler(s.ad, s.soyad)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                {s.kilitli && <Lock aria-label="Kilitli bordro" className="size-3 shrink-0 text-amber-700" />}
                                <span className="truncate text-xs font-semibold text-foreground">{s.ad} {s.soyad}</span>
                                {ozelGrup && (
                                  <span className={cn("shrink-0 rounded-full border px-1 text-[9px] leading-3.5 font-semibold", ozelGrup.sinif)}>
                                    {ozelGrup.metin.split(" ")[0]}
                                  </span>
                                )}
                                {s.hata && <span className="size-1.5 shrink-0 rounded-full bg-destructive" title={s.hata} />}
                                {!s.hata && !s.kayitli && (
                                  <span className="size-1.5 shrink-0 rounded-full bg-amber-500" title="Varsayılan puantaj (girişsiz)" />
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                                <span className="tabular truncate">
                                  #{s.personelId} · {s.puantaj.primGunu} gün
                                  {grupTuru === "lokasyon" && s.subeAdi ? ` · ${s.subeAdi}` : ""}
                                </span>
                                <span className={cn("tabular shrink-0 font-semibold", aktif ? "text-primary" : "text-foreground/85")}>
                                  {para(net)}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {!bulunan.length && (
              <p className="p-4 text-center text-xs text-muted-foreground">Aramayla eşleşen personel yok.</p>
            )}
          </div>
        </aside>
      )}

      {/* Sağ blok: @container responsive, kompakt, yalnızca dolu kalemler + manuel ekleme */}
      <section className="@container flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
        {!secili ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Soldan bir personel seçin.
          </div>
        ) : (
          <div className="flex h-full flex-col overflow-hidden" onContextMenu={(e) => kisiMenusuAc(e, secili, false)}>
            {/* Üst kimlik ve renkli yasal etiket şeridi */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b bg-gradient-to-r from-primary/[0.08] via-card to-card px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-xs font-bold text-primary">
                  {basHarfler(secili.ad, secili.soyad)}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {secili.kilitli && <Lock aria-label="Kilitli bordro" className="size-4 shrink-0 text-amber-700" />}
                    <h2 className="truncate text-base font-semibold tracking-tight">{secili.ad} {secili.soyad}</h2>
                    <span className="tabular rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-medium">#{secili.personelId}</span>
                    <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10.5px] font-semibold text-primary">
                      {donemEtiketi}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 rounded-md border bg-card/90 px-1.5 py-px text-muted-foreground">
                      <Building2 className="size-3 text-primary/75" /> {secili.subeAdi || "Şube yok"}
                    </span>
                    {secili.lokasyonAdi && (
                      <span className="inline-flex items-center gap-1 rounded-md border bg-card/90 px-1.5 py-px text-muted-foreground">
                        <MapPin className="size-3 text-sky-600 dark:text-sky-400" /> {secili.lokasyonAdi}
                      </span>
                    )}
                    {seciliGrupRozet && (
                      <span className={cn("inline-flex items-center rounded-full border px-2 py-px font-semibold", seciliGrupRozet.sinif)}>
                        {seciliGrupRozet.metin}
                      </span>
                    )}
                    {seciliKanunRozet && (
                      <span
                        title={seciliKanunRozet.aciklama}
                        className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-px font-semibold", seciliKanunRozet.sinif)}
                      >
                        <Scale className="size-2.5" /> {seciliKanunRozet.metin}
                      </span>
                    )}
                    {secili.besUygula && (
                      <span className="inline-flex items-center rounded-full border border-sky-500/35 bg-sky-500/12 px-2 py-px font-semibold text-sky-700 dark:text-sky-400">
                        BES
                      </span>
                    )}
                    {secili.asgariIstisnaUygula === false && (
                      <span className="inline-flex items-center rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-px font-semibold text-amber-700 dark:text-amber-400">
                        A.Ü. İst. Yok
                      </span>
                    )}
                    {secili.istenCikis && (
                      <span className="inline-flex items-center rounded-full border border-destructive/35 bg-destructive/12 px-2 py-px font-semibold text-destructive">
                        Fesih
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-md border bg-card/90 px-1.5 py-px font-medium text-foreground">
                      <span className="tabular">{para(secili.ucretKurus)}</span>
                      <span className={cn(
                        "rounded px-1 text-[9.5px] font-semibold",
                        secili.tahakkukSekli === "BRÜT"
                          ? "bg-violet-500/15 text-violet-700 dark:text-violet-400"
                          : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
                      )}>
                        {secili.tahakkukSekli === "BRÜT" ? "Brüt" : "Net"}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="mr-0.5 flex items-center rounded-lg border bg-card p-0.5">
                  <button
                    type="button"
                    onClick={() => oncekiSonraki(-1)}
                    className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    title="Önceki personel"
                  >
                    <ChevronUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => oncekiSonraki(1)}
                    className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    title="Sonraki personel"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </div>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => personelAc(secili.personelId)}>
                  <User className="size-3.5" /> Kart
                </Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={uretiliyor} onClick={() => void hizliCikti("pusula", [secili.personelId])}>
                  <Receipt className="size-3.5" /> Pusula
                </Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={uretiliyor} onClick={() => ciktiAc("dokum", [{ id: secili.personelId, ad: `${secili.ad} ${secili.soyad}` }])}>
                  <FileText className="size-3.5" /> Bordro
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
              {secili.hata && (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/[0.08] px-3 py-2 text-xs text-destructive">
                  <AlertOctagon className="mt-0.5 size-4 shrink-0" />
                  <span>{secili.hata}</span>
                </div>
              )}

              {/* 4 Tema Renkli Özet KPI Kartı (@container responsive) */}
              <div className="grid grid-cols-1 gap-2 @sm:grid-cols-2 @2xl:grid-cols-4">
                <KpiKarti
                  baslik="Brüt Toplam"
                  deger={`${para(sonucAlani(secili, "brutToplam"))} ₺`}
                  alt={`Maaş Brüt: ${para(sonucAlani(secili, "aylikBrut"))}`}
                  ikon={Coins}
                  ton="sky"
                />
                <KpiKarti
                  baslik="Kesintiler Toplamı"
                  deger={`${para(sonucAlani(secili, "isciSgk", "isciIssizlik", "odenecekGv", "damga", "sairKesinti"))} ₺`}
                  alt={`Sair Kesinti: ${para(sonucAlani(secili, "sairKesinti"))}`}
                  ikon={MinusCircle}
                  ton="rose"
                />
                <KpiKarti
                  baslik="Net Ödenecek"
                  deger={`${para(sonucAlani(secili, "netOdenecek"))} ₺`}
                  alt={`Prim Günü: ${secili.puantaj.primGunu}`}
                  ikon={Wallet}
                  ton="primary"
                />
                <KpiKarti
                  baslik="İşveren Maliyeti"
                  deger={`${para(sonucAlani(secili, "toplamMaliyet"))} ₺`}
                  alt={`İstisna: ${para(sonucAlani(secili, "isverenIstisna"))}`}
                  ikon={TrendingUp}
                  ton="amber"
                />
              </div>

              {/* Kompakt Puantaj + Sadece Dolu Ek Ödeme & Kesintiler + Manuel Ekleme */}
              <div className="rounded-xl border bg-background/60 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Clock className="size-3.5 text-primary" />
                    <span>Puantaj ve Dönem Girişleri</span>
                    {!kartDuzenlenebilir && <span className="rounded bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">{secili.kilitli ? "Kilitli bordro" : "Salt Okunur"}</span>}
                  </div>
                  {secili.izin && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      <CalendarOff className="size-3" />
                      {secili.izin.ozet}{secili.izin.neden ? ` · Kod ${secili.izin.neden}` : ""}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <GirisKutusu
                  yenileme={girisYenileme}
                    satirAnahtar={secili.anahtar}
                    etiket="Prim Günü"
                    deger={String(secili.puantaj.primGunu)}
                    duzenlenebilir={kartDuzenlenebilir}
                    otomatik={!secili.puantaj.primGunuElle}
                    ipucu={secili.puantaj.primGunuElle ? `Elle girildi (oto: ${secili.otomatikGun})` : "İzinden otomatik"}
                    genislik="w-24 @sm:w-28"
                    onKaydet={(v) => hucreYaz(secili, "gun", v)}
                    onSifirla={secili.puantaj.primGunuElle ? () => hucreYaz(secili, "gun", "") : undefined}
                  />
                  <GirisKutusu
                  yenileme={girisYenileme}
                    satirAnahtar={secili.anahtar}
                    etiket="FM 1 (saat)"
                    deger={secili.puantaj.fm1Saat && Number(secili.puantaj.fm1Saat) ? secili.puantaj.fm1Saat.replace(".", ",") : ""}
                    duzenlenebilir={kartDuzenlenebilir}
                    genislik="w-24 @sm:w-28"
                    onKaydet={(v) => hucreYaz(secili, "fm1", v)}
                  />
                  <GirisKutusu
                  yenileme={girisYenileme}
                    satirAnahtar={secili.anahtar}
                    etiket="FM 2 (saat)"
                    deger={secili.puantaj.fm2Saat && Number(secili.puantaj.fm2Saat) ? secili.puantaj.fm2Saat.replace(".", ",") : ""}
                    duzenlenebilir={kartDuzenlenebilir}
                    genislik="w-24 @sm:w-28"
                    onKaydet={(v) => hucreYaz(secili, "fm2", v)}
                  />
                </div>

                {/* Ek Ödemeler & Kesintiler — yalnız tutarı olanlar + manuel ekleme */}
                <div className="mt-3 grid grid-cols-1 gap-3 border-t pt-2.5 @xl:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CirclePlus className="size-3" /> Ek Ödemeler
                      </span>
                      {kartDuzenlenebilir && eklenebilirOdemeler.length > 0 && (
                        <KalemEkleSecici
                          dataAttr="data-kart-odeme-ekle"
                          etiket="+ Ek Ödeme Ekle"
                          secenekler={eklenebilirOdemeler}
                          kisaKalemAdi={kisaKalemAdi}
                          ton="yesil"
                          secildi={(ad) => {
                            setAcikOdemeler((e) => (e.includes(ad) ? e : [...e, ad]));
                            kalemEkle("odeme", ad);
                          }}
                        />
                      )}
                    </div>
                    {gorunenOdemeler.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {gorunenOdemeler.map((a) => {
                          const colId = `o:${a}`;
                          const val = secili.puantaj.odemeler[a] ?? 0;
                          const oto = tekrar.has(colId) && !(secili.puantaj.elleTekrar ?? []).includes(colId);
                          return (
                            <GirisKutusu
                  yenileme={girisYenileme}
                              key={colId}
                              satirAnahtar={secili.anahtar}
                              etiket={kisaKalemAdi(a)}
                              etiketIpucu={trYazimDuzeni(a)}
                              deger={val ? para(val) : ""}
                              duzenlenebilir={kartDuzenlenebilir}
                              otomatik={oto}
                              ton="yesil"
                              genislik="w-36 @sm:w-40"
                              onKaydet={(v) => hucreYaz(secili, colId, v)}
                              onSifirla={tekrar.has(colId) && (secili.puantaj.elleTekrar ?? []).includes(colId) ? () => hucreYaz(secili, colId, "") : undefined}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Ek ödeme yok</p>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                        <CircleMinus className="size-3" /> Kesintiler
                      </span>
                      {kartDuzenlenebilir && eklenebilirKesintiler.length > 0 && (
                        <KalemEkleSecici
                          dataAttr="data-kart-kesinti-ekle"
                          etiket="+ Kesinti Ekle"
                          secenekler={eklenebilirKesintiler}
                          kisaKalemAdi={kisaKalemAdi}
                          ton="kirmizi"
                          secildi={(ad) => {
                            setAcikKesintiler((e) => (e.includes(ad) ? e : [...e, ad]));
                            kalemEkle("kesinti", ad);
                          }}
                        />
                      )}
                    </div>
                    {gorunenKesintiler.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {gorunenKesintiler.map((a) => {
                          const colId = `k:${a}`;
                          const val = secili.puantaj.kesintiler[a] ?? 0;
                          const oto = (
                            (colId === `k:${AVANS}` && !secili.puantaj.avansElle) ||
                            (colId === `k:${BES}` && !secili.puantaj.besElle) ||
                            (ICRA.has(a) && !secili.puantaj.icraElle && Object.keys(secili.icra ?? {}).length > 0) ||
                            (tekrar.has(colId) && !(secili.puantaj.elleTekrar ?? []).includes(colId))
                          );
                          const elleDegistirilmis =
                            (colId === `k:${AVANS}` && secili.puantaj.avansElle) ||
                            (colId === `k:${BES}` && secili.puantaj.besElle) ||
                            (ICRA.has(a) && secili.puantaj.icraElle) ||
                            (tekrar.has(colId) && (secili.puantaj.elleTekrar ?? []).includes(colId));
                          return (
                            <GirisKutusu
                  yenileme={girisYenileme}
                              key={colId}
                              satirAnahtar={secili.anahtar}
                              etiket={kisaKalemAdi(a)}
                              etiketIpucu={trYazimDuzeni(a)}
                              deger={val ? para(val) : ""}
                              duzenlenebilir={kartDuzenlenebilir}
                              otomatik={oto}
                              ton="kirmizi"
                              genislik="w-36 @sm:w-40"
                              onKaydet={(v) => hucreYaz(secili, colId, v)}
                              onSifirla={elleDegistirilmis ? () => hucreYaz(secili, colId, "") : undefined}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Kesinti yok</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Ayrıntılı Bordro Hesap Dökümü (@container responsive) */}
              <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
                <DokumKarti baslik="Kazançlar ve Matrahlar" ikon={Coins} ton="yesil">
                  <DokumSatiri ad="Maaş Brüt" deger={para(sonucAlani(secili, "aylikBrut"))} />
                  {Object.entries(secili.puantaj.odemeler)
                    .filter(([, v]) => v !== 0)
                    .map(([a, v]) => (
                      <DokumSatiri key={a} ad={trYazimDuzeni(a)} deger={para(v)} alt />
                    ))}
                  <DokumSatiri ad="Brüt Toplam" deger={para(sonucAlani(secili, "brutToplam"))} vurgulu />
                  <DokumSatiri ad="SGK Matrahı" deger={para(sonucAlani(secili, "sgkMatrahi"))} />
                  {secili.sgkDevir && (
                    <>
                      <DokumSatiri ad="Kullanılan SGK Devri" deger={para(sonucAlani(secili, "sgkDevirKullanilan"))} />
                      <DokumSatiri ad="Yeni SGK Devri" deger={para(sonucAlani(secili, "sgkDevirYeni"))} />
                    </>
                  )}
                  <DokumSatiri ad="GV Matrahı" deger={para(sonucAlani(secili, "gvMatrahi"))} />
                  <DokumSatiri ad="Kümülatif GV Devri" deger={tl(secili.devirMatrah)} aciklama={secili.devirKaynagi} />
                  <DokumSatiri ad="A.Ü. Devir Matrahı" deger={tl(secili.auDevirMatrah)} />
                </DokumKarti>

                <DokumKarti baslik="Kesintiler ve İşveren Payı" ikon={Shield} ton="mor">
                  <DokumSatiri ad="İşçi SGK + İşsizlik" deger={para(sonucAlani(secili, "isciSgk", "isciIssizlik"))} />
                  <DokumSatiri ad="Gelir Vergisi" deger={para(sonucAlani(secili, "gelirVergisi"))} />
                  <DokumSatiri ad="A.Ü. GV İstisnası" deger={para(sonucAlani(secili, "asgariIstisna"))} />
                  <DokumSatiri ad="Ödenecek GV" deger={para(sonucAlani(secili, "odenecekGv"))} />
                  <DokumSatiri ad="Damga Vergisi" deger={para(sonucAlani(secili, "damga"))} />
                  {Object.entries(secili.puantaj.kesintiler)
                    .filter(([, v]) => v !== 0)
                    .map(([a, v]) => (
                      <DokumSatiri key={a} ad={trYazimDuzeni(a)} deger={para(v)} alt />
                    ))}
                  <DokumSatiri ad="Sair Kesintiler" deger={para(sonucAlani(secili, "sairKesinti"))} />
                  <DokumSatiri ad="Net Ödenecek" deger={`${para(sonucAlani(secili, "netOdenecek"))} ₺`} vurgulu primary />
                  <DokumSatiri ad="İşveren SGK + İşsizlik" deger={para(sonucAlani(secili, "isverenSgk", "isverenIssizlik"))} />
                  <DokumSatiri ad="İşveren İstisnası" deger={para(sonucAlani(secili, "isverenIstisna"))} />
                  <DokumSatiri ad="Toplam İşveren Maliyeti" deger={`${para(sonucAlani(secili, "toplamMaliyet"))} ₺`} vurgulu />
                </DokumKarti>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function KalemEkleSecici({
  dataAttr,
  etiket,
  secenekler,
  kisaKalemAdi,
  ton,
  secildi,
}: {
  dataAttr: string;
  etiket: string;
  secenekler: string[];
  kisaKalemAdi: (ad: string) => string;
  ton: "yesil" | "kirmizi";
  secildi: (ad: string) => void;
}) {
  const sinif = ton === "yesil"
    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400"
    : "border-rose-500/35 bg-rose-500/10 text-rose-700 hover:bg-rose-500/15 dark:text-rose-400";
  const attrProp = { [dataAttr]: "" };
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors", sinif)}>
      <Plus className="size-3 shrink-0" />
      <select
        {...attrProp}
        value=""
        onChange={(e) => {
          const val = e.target.value;
          if (val) secildi(val);
        }}
        className="max-w-36 cursor-pointer bg-transparent text-[10.5px] font-medium outline-none"
        title={etiket}
      >
        <option value="" className="bg-popover text-popover-foreground">{etiket.replace(/^\+\s*/, "")}</option>
        {secenekler.map((a) => (
          <option key={a} value={a} className="bg-popover text-popover-foreground">
            {kisaKalemAdi(a)} ({trYazimDuzeni(a)})
          </option>
        ))}
      </select>
    </label>
  );
}

function KpiKarti({
  baslik,
  deger,
  alt,
  ikon: Ikon,
  ton,
}: {
  baslik: string;
  deger: string;
  alt: string;
  ikon: LucideIcon;
  ton: "primary" | "sky" | "rose" | "amber";
}) {
  const renk = {
    primary: "border-primary/30 bg-primary/[0.06] text-primary",
    sky: "border-sky-500/30 bg-sky-500/[0.06] text-sky-700 dark:text-sky-400",
    rose: "border-rose-500/30 bg-rose-500/[0.06] text-rose-700 dark:text-rose-400",
    amber: "border-amber-500/30 bg-amber-500/[0.06] text-amber-700 dark:text-amber-400",
  }[ton];
  return (
    <div className={cn("rounded-xl border px-3 py-2", renk)}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium opacity-85">
        <span className="truncate">{baslik}</span>
        <Ikon className="size-3.5 shrink-0" />
      </div>
      <div className="tabular mt-0.5 truncate text-base font-bold text-foreground">{deger}</div>
      <div className="tabular truncate text-[10.5px] text-muted-foreground">{alt}</div>
    </div>
  );
}

function GirisKutusu({
  yenileme = 0,
  satirAnahtar,
  etiket,
  etiketIpucu,
  deger,
  duzenlenebilir,
  otomatik,
  ipucu,
  ton = "varsayilan",
  genislik = "w-32",
  onKaydet,
  onSifirla,
}: {
  yenileme?: number;
  satirAnahtar: string;
  etiket: string;
  etiketIpucu?: string;
  deger: string;
  duzenlenebilir: boolean;
  otomatik?: boolean;
  ipucu?: string;
  ton?: "varsayilan" | "yesil" | "kirmizi";
  genislik?: string;
  onKaydet: (yeni: string) => void;
  onSifirla?: () => void;
}) {
  const [taslak, setTaslak] = useState(deger);
  useEffect(() => {
    setTaslak(deger);
  }, [satirAnahtar, deger, yenileme]);

  const gonder = () => {
    if (taslak.trim() !== deger.trim()) onKaydet(taslak.trim());
  };

  const borderTon =
    ton === "yesil"
      ? "focus-within:border-emerald-500/60"
      : ton === "kirmizi"
        ? "focus-within:border-rose-500/60"
        : "focus-within:border-ring";

  return (
    <div className={cn("flex shrink-0 flex-col gap-0.5", genislik)} title={etiketIpucu ?? ipucu}>
      <div className="flex items-center justify-between gap-1 text-[10.5px] text-muted-foreground">
        <span className="truncate font-medium">{etiket}</span>
        {duzenlenebilir && onSifirla && (
          <button
            type="button"
            onClick={onSifirla}
            className="text-muted-foreground hover:text-primary"
            title="Otomatiğe döndür / temizle"
          >
            <RotateCcw className="size-2.5" />
          </button>
        )}
      </div>
      {duzenlenebilir ? (
        <div className={cn("flex h-7 items-center rounded-md border border-input bg-card px-2 transition-colors bordro-giris-hucre", borderTon)}>
          <input
            type="text"
            value={taslak}
            placeholder="0"
            onChange={(e) => setTaslak(e.target.value)}
            onBlur={gonder}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setTaslak(deger);
              }
            }}
            className={cn(
              "tabular w-full bg-transparent text-right text-xs outline-none",
              otomatik && "italic text-sky-700 dark:text-sky-400",
            )}
          />
        </div>
      ) : (
        <div className={cn("tabular flex h-7 items-center justify-end rounded-md border bg-muted/35 px-2 text-xs", otomatik && "italic text-sky-700 dark:text-sky-400")}>
          {deger || "—"}
        </div>
      )}
    </div>
  );
}

function DokumKarti({
  baslik,
  ikon: Ikon,
  ton,
  children,
}: {
  baslik: string;
  ikon: LucideIcon;
  ton: "yesil" | "mor";
  children: ReactNode;
}) {
  const ust = ton === "yesil"
    ? "border-t-emerald-500/75 text-emerald-700 dark:text-emerald-400"
    : "border-t-violet-500/75 text-violet-700 dark:text-violet-400";
  return (
    <div className={cn("overflow-hidden rounded-xl border border-t-2 bg-card", ust.split(" ")[0])}>
      <div className="flex items-center gap-1.5 border-b bg-muted/25 px-3 py-1.5 text-xs font-semibold">
        <Ikon className={cn("size-3.5", ust.split(" ").slice(1).join(" "))} />
        <span className="text-foreground">{baslik}</span>
      </div>
      <div className="divide-y divide-border/55 px-3 py-1">{children}</div>
    </div>
  );
}

function DokumSatiri({
  ad,
  deger,
  aciklama,
  alt,
  vurgulu,
  primary,
}: {
  ad: string;
  deger: string;
  aciklama?: string;
  alt?: boolean;
  vurgulu?: boolean;
  primary?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 py-1 text-xs",
        vurgulu && "font-semibold",
        primary && "text-primary",
        alt && "pl-3 text-[11px] text-muted-foreground",
      )}
      title={aciklama}
    >
      <span className="min-w-0 truncate">{ad}</span>
      <span className="tabular shrink-0">{deger}</span>
    </div>
  );
}
