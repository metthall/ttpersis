/**
 * Puantaj Tablosu: kişi × gün. Üç görünüm (giriş-çıkış, shift = günlük süre ve mesai, gün kodu), ay ya da hafta.
 * Hesap `@bordro/db/puantaj-hesap` ile burada yapılır ve yalnız gösterimdir; bordroya hiçbir şey yazılmaz.
 * İstisna listesi / düzeltme ve kırpma onayı `./puantaj/` altında.
 */
import { islemIzni } from "../lib/alan-izin";
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, ColGroupDef } from "ag-grid-community";
import { toast } from "sonner";
import { Building2, ChevronLeft, ChevronRight, FileClock, Pencil, SlidersHorizontal, User, X } from "lucide-react";
import {
  GUN_KODLARI, ISTISNA_ADI, ayHesapla, dkMetni, gunHesapla, type AySonucu, type PuantajKurallari,
} from "@bordro/db/puantaj-hesap";
import type { Personel, PuantajAyKisi, PuantajAyi, PuantajGun } from "../../../shared/api";
import { PersonelSecici } from "@/components/PersonelSecici";
import { useYerSuzgeci, type Yer } from "@/components/YerSuzgeci";
import { Secim } from "@/components/Secim";
import { DOSYADAN_AL, useDosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { hataMesaji } from "@/lib/bicim";
import { ORTA_KOLON } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { KadroOneriUyarisi } from "@/components/KadroOneri";
import { useCalisma } from "../calisma";
import { firmalardan, firmayla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { puantajPanelSekmeleri } from "./puantaj/PuantajPanel";
import { PuantajIzinleri } from "./puantaj/Izinler";
import { DuzeltmePenceresi, trTarih, type DuzeltilecekGun } from "./puantaj/Duzeltme";
import { IstisnaListesi, KirpmaListesi, gunSatirlari, type GunSatiri } from "./puantaj/Listeler";
import { useVeriTazele } from "@/lib/tazele";

type Gorunum = "giriscikis" | "shift" | "kod";
type Bolum = "tablo" | "istisna" | "kirpma";
const GORUNUMLER: Array<[Gorunum, string]> = [["giriscikis", "Giriş-çıkış"], ["shift", "Shift"], ["kod", "Gün kodu"]];
const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const GUN_ADI = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];
const ANAHTAR = "bordro.puantaj";

const RENK = {
  tatil: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  izin: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  kayip: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  uyari: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  diger: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
};
const KOD_RENGI: Record<string, string> = { "Hİ": RENK.tatil, "Yİ": RENK.izin, "Aİ": RENK.izin, "Bİ": RENK.izin, "Mİ": RENK.izin, "Dİ": RENK.izin, "Cİ": RENK.izin, "Eİ": RENK.izin, R: RENK.kayip, DZ: RENK.kayip, "Üİ": RENK.kayip };

type Kisi = PuantajAyKisi & FirmaBilgisi;
type Ay = Omit<PuantajAyi, "kisiler"> & { kisiler: Kisi[] };
interface Satir { k: Kisi; s: AySonucu }

function hucreMetni(g: PuantajGun | null, gorunum: Gorunum, kurallar: PuantajKurallari, kirpma: boolean): string {
  if (!g) return "";
  const r = gunHesapla(g, kurallar, kirpma);
  if (!g.giris && !g.cikis) return g.kod ?? "?";
  if (gorunum === "giriscikis") return `${g.giris ?? "?"}–${g.cikis ?? "?"}`;
  if (r.sureDk === null) return "?";
  if (gorunum === "shift") return dkMetni(r.sureDk);
  return g.kod ?? (r.calisilan ? "Ç" : "?");
}

function hucreRengi(g: PuantajGun | null, kurallar: PuantajKurallari): string {
  if (!g) return "";
  const r = gunHesapla(g, kurallar);
  if (r.istisna) return RENK.uyari;
  return g.kod ? (KOD_RENGI[g.kod] ?? RENK.diger) : "";
}

const isaretli = (dk: number) => (dk > 0 ? `+${dkMetni(dk)}` : dkMetni(dk));
const saatAlani = (dk: number) => dkMetni(dk);
const saatCoz = (s: string): number => {
  const m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : -1;
};

const KURAL_ALANLARI: Array<[keyof PuantajKurallari, string]> = [
  ["normDk", "Günlük norm"], ["calismaEsigiDk", "Çalışılan gün eşiği"], ["uzunMolaEsigiDk", "Uzun mola eşiği"], ["uzunMolaDk", "Uzun mola"],
  ["kisaMolaEsigiDk", "Kısa mola eşiği"], ["kisaMolaDk", "Kısa mola"], ["kisaGunDk", "Kısa gün uyarısı (altı)"], ["yuvarlamaDk", "Ay toplamı yuvarlama"],
  ["kirpmaUyariEsigiDk", "Kırpma uyarısı (ve üzeri)"],
];

function Kurallar({ kurallar, kapat, kaydet }: { kurallar: PuantajKurallari; kapat: () => void; kaydet: (k: PuantajKurallari) => Promise<void> }) {
  const [m, setM] = useState(() => Object.fromEntries(KURAL_ALANLARI.map(([a]) => [a, saatAlani(kurallar[a])])));
  const gonder = async () => {
    const k = Object.fromEntries(KURAL_ALANLARI.map(([a]) => [a, saatCoz(m[a] ?? "")])) as unknown as PuantajKurallari;
    if (Object.values(k).some((v) => v < 0)) return void toast.error("Süreleri saat:dakika olarak girin (ör. 7:30)");
    await kaydet(k);
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Puantaj kuralları</DialogTitle>
          <DialogDescription>Tüm firmalar için geçerli. Süreler saat:dakika. Ham basım değişmez; yalnız hesap değişir.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {KURAL_ALANLARI.map(([a, ad]) => (
            <div key={a} className="grid gap-1">
              <Label htmlFor={a} className="text-xs">{ad}</Label>
              <Input id={a} className="h-8" value={m[a]} onChange={(e) => setM({ ...m, [a]: e.target.value })} />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => void gonder()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function kayitliAyar(): { gorunum: Gorunum; donem: string | null } {
  try {
    return { gorunum: "shift", donem: null, ...JSON.parse(localStorage.getItem(ANAHTAR) ?? "{}") };
  } catch {
    return { gorunum: "shift", donem: null };
  }
}

export default function Puantaj() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git, personelAc } = useCalisma();
  const dosyadanAl = useDosyadanAl(["pdks", "puantaj"]);
  const hedefler = useHedefFirmalar();
  const istekNo = useRef(0);
  const [gorunum, setGorunum] = useState<Gorunum>(() => kayitliAyar().gorunum);
  const [donem, setDonem] = useState<string | null>(() => kayitliAyar().donem);
  const [veri, setVeri] = useState<Ay | null>(null);
  const [bos, setBos] = useState(false);
  const [hafta, setHafta] = useState<number | null>(null);
  const [ara, setAra] = useState("");
  const [yalnizIstisna, setYalnizIstisna] = useState(false);
  const [kirpmaSecili, setKirpma] = useState(false);
  const kirpma = kirpmaSecili && gorunum === "shift";
  const [secili, setSecili] = useState<{ kisiId: number; gun: number | null } | null>(null);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [kuralAcik, setKuralAcik] = useState(false);
  const [bolum, setBolum] = useState<Bolum>("tablo");
  const panel = useSagPanel("puantaj", "gun", false, true);
  const [duzeltilen, setDuzeltilen] = useState<DuzeltilecekGun | null>(null);

  useEffect(() => {
    try { localStorage.setItem(ANAHTAR, JSON.stringify({ gorunum, donem })); } catch { /* yok */ }
  }, [gorunum, donem]);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    const aylar = await firmalardan(hedefler, (f) => window.api["puantaj:donemler"](f));
    const donemler = [...new Set(aylar.flatMap((x) => x.veri))].sort();
    if (no !== istekNo.current) return;
    setBos(donemler.length === 0);
    if (!donemler.length) return setVeri(null);
    const d = donem && donemler.includes(donem) ? donem : donemler.at(-1)!;
    if (d !== donem) return setDonem(d);
    const [l, p] = await Promise.all([
      firmalardan(aylar.filter((x) => x.veri.includes(d)).map((x) => x.firma), (f) => window.api["puantaj:ay"](f, Number(d.slice(0, 4)), Number(d.slice(5)))),
      window.api["kayit:liste"]("personel", firma ? { firma_id: firma.id } : {}, ["soyad", "ad"]),
    ]);
    if (no !== istekNo.current) return;
    setVeri({ ...l[0]!.veri, donemler, kisiler: l.flatMap((x) => firmayla(x.firma, x.veri.kisiler)) });
    setPersoneller(p);
  }, [hedefler, firma, donem]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  useEffect(() => { setSecili(null); setDuzeltilen(null); }, [firma]);
  useEffect(() => { setHafta(null); setSecili(null); }, [donem]);

  /** Pazartesi başlayan haftalar: [ilk gün, son gün] */
  const haftalar = useMemo(() => {
    if (!veri) return [];
    const l: Array<[number, number]> = [];
    let bas = 1;
    for (let g = 1; g <= veri.gunSayisi; g++) {
      if (new Date(Date.UTC(veri.yil, veri.ay - 1, g)).getUTCDay() === 0 || g === veri.gunSayisi) {
        l.push([bas, g]);
        bas = g + 1;
      }
    }
    return l;
  }, [veri]);

  const tumSatirlar = useMemo<Satir[]>(() => (veri?.kisiler ?? []).map((k) => ({ k, s: ayHesapla(k.gunler, veri!.kurallar, kirpma) })), [veri, kirpma]);
  const gunListesi = useMemo(() => (veri ? gunSatirlari(veri) : []), [veri]);
  /** Kişinin SGK şubesi karttan; kadro lokasyonu ayın puantajından, orada yoksa karttan */
  const kisiYeri = useMemo(() => new Map<number, Yer>((veri?.kisiler ?? []).map((k) => [k.kisiId, { sgk: k.subeAd, kadro: k.lokasyon ?? k.kartLokasyonAd }])), [veri]);
  const kisiFirma = useMemo(() => new Map((veri?.kisiler ?? []).map((k) => [k.kisiId, k.firmaId])), [veri]);
  const firmaBul = useCallback((kisiId: number) => kisiFirma.get(kisiId)!, [kisiFirma]);
  const gunYeri = useCallback((g: GunSatiri): Yer => ({ sgk: kisiYeri.get(g.kisiId)?.sgk, kadro: g.lokasyon || kisiYeri.get(g.kisiId)?.kadro }), [kisiYeri]);
  const yerler = useMemo(() => [...kisiYeri.values(), ...gunListesi.map(gunYeri)], [kisiYeri, gunListesi, gunYeri]);
  const { gecer, ozet: yerOzeti, secici: yerSecici } = useYerSuzgeci(yerler);
  /** Listeler günün yapıldığı yere göre süzülür (tablo, kişinin ay sonundaki yerine göre) */
  const lokasyonGunleri = useMemo(() => gunListesi.filter((g) => gecer(gunYeri(g))), [gunListesi, gecer, gunYeri]);
  const satirlar = useMemo(
    () => tumSatirlar.filter((x) => gecer(kisiYeri.get(x.k.kisiId) ?? {}) && (!yalnizIstisna || x.s.istisna > 0)),
    [tumSatirlar, gecer, kisiYeri, yalnizIstisna]);

  const etkinHafta = hafta !== null && hafta < haftalar.length ? hafta : null;

  const kolonlar = useMemo<Array<ColDef<Satir> | ColGroupDef<Satir>>>(() => {
    if (!veri) return [];
    const kurallar = veri.kurallar;
    const [ilk, son] = etkinHafta === null ? [1, veri.gunSayisi] : haftalar[etkinHafta]!;
    const genislik = gorunum === "giriscikis" ? 104 : etkinHafta === null ? 54 : 90;
    const gunler: ColDef<Satir>[] = [];
    for (let g = ilk; g <= son; g++) {
      const haftaGunu = new Date(Date.UTC(veri.yil, veri.ay - 1, g)).getUTCDay();
      gunler.push({
        colId: `g${g}`, headerName: `${g} ${GUN_ADI[haftaGunu]}`, width: genislik, sortable: false, filter: false, floatingFilter: false, ...ORTA_KOLON,
        headerClass: haftaGunu === 0 || haftaGunu === 6 ? "!text-primary" : undefined,
        valueGetter: (p) => hucreMetni(p.data!.k.gunler[g - 1] ?? null, gorunum, kurallar, kirpma),
        cellClass: (p) => cn("tabular !px-1 text-center", hucreRengi(p.data!.k.gunler[g - 1] ?? null, kurallar),
          p.data!.k.gunler[g - 1]?.duzeltme && "underline decoration-primary decoration-2 underline-offset-4"),
      });
    }
    const sayi = (colId: string, headerName: string, al: (s: AySonucu) => number, ek: ColDef<Satir> = {}, metin?: (v: number) => string): ColDef<Satir> => ({
      colId, headerName, width: 76, filter: false, type: "rightAligned", valueGetter: (p) => al(p.data!.s),
      valueFormatter: (p) => (metin ? metin(p.value as number) : p.value ? String(p.value) : ""), cellClass: "tabular ag-right-aligned-cell", ...ek,
    });
    const sag: ColDef<Satir> = { pinned: "right" };
    // AG Grid v36.3.0'da aynı ColGroupDef içinde pinned ve unpinned sütun karışınca dinamik columnDefs
    // güncellemesinde ColumnGroupService.prune çöküyor; bu yüzden grupları sabitlenme durumuna göre ayırıyoruz.
    const toplamGruplari: ColGroupDef<Satir>[] = gorunum === "shift" ? [
      {
        groupId: "ay_detay",
        headerName: "Ay toplamı",
        children: [
          sayi("t_full", "Full", (s) => s.uzunMolaGun, { width: 68 }),
          sayi("t_shift", "Shift", (s) => s.kisaMolaGun, { width: 68 }),
          sayi("t_mola", "Mola", (s) => s.molaDk, {}, dkMetni),
          sayi("t_norm", "Norm", (s) => s.normDk, {}, dkMetni),
        ],
      },
      {
        groupId: "ay_ozet",
        headerName: "Ay özeti",
        children: [
          sayi("t_cg", "ÇG", (s) => s.cg, { ...sag, width: 60 }),
          sayi("t_cs", "ÇS", (s) => s.csDk, { ...sag, width: 78 }, dkMetni),
          sayi("t_mesai", "Mesai", (s) => s.mesaiDk, {
            ...sag, width: 86,
            cellClass: (p) => cn("tabular ag-right-aligned-cell font-semibold", (p.value as number) > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"),
          }, isaretli),
        ],
      },
    ] : gorunum === "kod" ? [
      {
        groupId: "ay_kodlar",
        headerName: "Ay toplamı",
        children: [
          sayi("t_calisma", "Çalışma", (s) => s.cg),
          ...["Hİ", "Yİ", "Aİ", "Bİ", "Mİ", "Dİ", "Cİ", "Eİ", "R", "Üİ", "DZ", "Kİ", "Gİ"].map((kod) =>
            sayi(`t_kod_${kod}`, kod, (s) => s.kodlar[kod] ?? 0, { width: 56, headerTooltip: GUN_KODLARI[kod] })),
        ],
      },
      {
        groupId: "ay_ozet",
        headerName: "Ay özeti",
        children: [
          sayi("t_istisna", "İstisna", (s) => s.istisna, { ...sag }),
        ],
      },
    ] : [
      {
        groupId: "ay_ozet",
        headerName: "Ay toplamı",
        children: [
          sayi("t_cg", "ÇG", (s) => s.cg, { ...sag, width: 60 }),
          sayi("t_cs", "ÇS", (s) => s.csDk, { ...sag, width: 78 }, dkMetni),
          sayi("t_eksik", "Eksik", (s) => s.eksikBasim, { ...sag, width: 70 }),
        ],
      },
    ];
    return [
      ...(firma ? [] : [{ colId: "firma", headerName: "Firma", width: 84, pinned: "left", ...LISTE_SUZGEC, valueGetter: (p) => p.data!.k.firmaKod } satisfies ColDef<Satir>]),
      { colId: "sicil", headerName: "Sicil", width: 70, pinned: "left", ...ORTA_KOLON, valueGetter: (p) => p.data!.k.sicil },
      {
        colId: "ad", headerName: "Ad soyad", width: 165, pinned: "left", valueGetter: (p) => p.data!.k.personelAd ?? p.data!.k.ad,
        cellClass: (p) => (p.data!.k.personelId ? "" : "text-muted-foreground italic"),
        tooltipValueGetter: (p) => (p.data!.k.personelId ? "Personel kartıyla eşleşmiş" : "Personel kartıyla eşleşmemiş"),
      },
      { colId: "lokasyon", headerName: "Lokasyon", width: 135, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.k.lokasyon ?? p.data!.k.kartLokasyonAd ?? "" },
      { colId: "sube", headerName: "SGK şube", width: 125, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.k.subeAd ?? "" },
      ...gunler,
      { colId: "gorev", headerName: "Görev", width: 125, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.k.gorev ?? "" },
      ...toplamGruplari,
    ];
  }, [veri, firma, gorunum, etkinHafta, haftalar, kirpma]);

  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, filter: true, resizable: true, suppressMovable: true }), []);

  if (!firmalar.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        <Building2 className="mr-2 inline size-4" />Önce bir firma ekleyin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button>
      </div>
    );
  }
  if (bos) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <FileClock className="size-8 text-muted-foreground" />
        <div className="text-sm font-semibold">Puantaj verisi yok</div>
        <p className="max-w-md text-sm text-muted-foreground">PDKS dökümünü ya da aylık puantaj Excel'ini aktarınca tablo burada görünür.</p>
        {islemIzni("puantaj.yaz") && <Button size="sm" onClick={() => git("pdks")}>PDKS İçe Aktar</Button>}
      </div>
    );
  }

  const donemler = veri?.donemler ?? [];
  const donemSirasi = donem ? donemler.indexOf(donem) : -1;
  const seciliSatir = tumSatirlar.find((x) => x.k.kisiId === secili?.kisiId);
  const seciliGun = seciliSatir && secili?.gun ? seciliSatir.k.gunler[secili.gun - 1] : null;
  const gunSonucu = seciliGun && veri ? gunHesapla(seciliGun, veri.kurallar, kirpma) : null;
  const eslesmemis = tumSatirlar.filter((x) => !x.k.personelId).length;
  const istisnali = satirlar.reduce((t, x) => t + x.s.istisna, 0);
  const istisnaSayisi = lokasyonGunleri.filter((g) => g.sonuc.istisna).length;
  const kirpmaBekleyen = lokasyonGunleri.filter((g) => g.sonuc.kirpFarkDk > 0 && !g.gun.kirpma).length;
  const BOLUMLER: Array<[Bolum, string]> = [["tablo", "Tablo"], ["istisna", `İstisnalar (${istisnaSayisi})`],
    ...(islemIzni("puantaj.kirpmaOnayla") ? [["kirpma", `Kırpma onayı (${kirpmaBekleyen})`] as [Bolum, string]] : [])];
  const tarihi = (g: number) => `${donem}-${String(g).padStart(2, "0")}`;

  const eslestir = async (kisiId: number, personelId: number | null) => {
    try {
      await window.api["pdks:eslestir"](kisiId, personelId);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const panelVeri = {
    kisiAd: seciliSatir ? (seciliSatir.k.personelAd ?? seciliSatir.k.ad) : null, gun: secili?.gun ?? null, ayAdi: veri ? AY_ADI[veri.ay - 1]! : "", gunKaydi: seciliGun ?? null, gunSonucu, kirpma,
    ay: seciliSatir?.s ?? null, kurallar: veri?.kurallar ?? null, istisnaGunleri: seciliSatir ? gunListesi.filter((g) => g.kisiId === seciliSatir.k.kisiId && g.sonuc.istisna) : [],
    kuralDuzenle: saltOkunur ? undefined : () => setKuralAcik(true),
  };
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      { ad: "Bölüm", ogeler: [{ id: "bolum", ad: "Bölüm", ozel: (
        <div className="flex rounded-lg border bg-card p-0.5">
          {BOLUMLER.map(([b, ad]) => (
            <button key={b} onClick={() => setBolum(b)} aria-pressed={b === bolum}
              className={cn("rounded-md px-3 py-1 text-sm", b === bolum ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {ad}
            </button>
          ))}
        </div>
      ) }] },
      ...(bolum === "tablo" ? [{ ad: "Görünüm", ogeler: [{ id: "gorunum", ad: "Görünüm", ozel: (
        <div className="flex rounded-lg border bg-card p-0.5">
          {GORUNUMLER.map(([g, ad]) => (
            <button key={g} onClick={() => setGorunum(g)} aria-pressed={g === gorunum}
              className={cn("rounded-md px-3 py-1 text-sm", g === gorunum ? "bg-accent font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>
              {ad}
            </button>
          ))}
        </div>
      ) }] }] : []),
      { ad: "Araçlar", ogeler: [
        { id: "kural", ad: "Kurallar", ikon: SlidersHorizontal, devreDisi: saltOkunur || !veri, onClick: () => setKuralAcik(true) },
        ...(islemIzni("puantaj.yaz") ? [{ id: "ice", ad: "İçe aktar", ikon: FileClock, onClick: () => git("pdks") }] : []),
        ...(dosyadanAl ? [{ id: "belge", ad: DOSYADAN_AL.ad, ikon: DOSYADAN_AL.ikon, onClick: dosyadanAl }] : []),
      ] },
    ] },
    { id: "suz", ad: "Süz", gruplar: [
      { ad: "Ara", ogeler: [{ id: "yer", ad: "Yer", ozel: <>{yerSecici}</> }, { id: "ara", ad: "Ara", ozel: <AramaIkonu yerTutucu="Ad, sicil, lokasyon ara…" deger={ara} degisti={setAra} /> }] },
      ...(bolum === "tablo" ? [{ ad: "Tablo", ogeler: [
        { id: "hafta", ad: "Hafta", ozel: (
        <Secim
          className="w-36" deger={etkinHafta === null ? "ay" : String(etkinHafta)} degisti={(v) => setHafta(v === null || v === "ay" ? null : Number(v))}
          secenekler={[{ deger: "ay", etiket: "Tüm ay" }, ...haftalar.map(([a, b], i) => ({ deger: String(i), etiket: `Hafta ${a}–${b}` }))]}
        />
        ) },
        { id: "istisna", ad: "Yalnız istisnalı", ozel: (
        <label className="flex items-center gap-1.5 text-sm">
          <Checkbox checked={yalnizIstisna} onCheckedChange={(v) => setYalnizIstisna(v === true)} /> Yalnız istisnalı
        </label>
        ) },
        ...(gorunum === "shift" ? [{ id: "kirpma", ad: "Kırpma", ozel: (
        
          <label className="flex items-center gap-1.5 text-sm" title="Bekleyen günler de onaylanmış gibi gösterilir (8:00–8:59 → 8:00, 12:00–13:59 → 12:00). Kayda geçmez.">
            <Checkbox checked={kirpmaSecili} onCheckedChange={(v) => setKirpma(v === true)} /> Kırpma önizlemesi
          </label>
                ) }] : []),
      ] }] : []),
    ] },
  ];

  return (
    <PanelKabuk panel={panel} sekmeler={puantajPanelSekmeleri(panelVeri)} baglam={panelVeri.kisiAd ? <b>{panelVeri.kisiAd}{panelVeri.gun ? ` · ${panelVeri.gun} ${panelVeri.ayAdi}` : ""}</b> : <span className="text-muted-foreground">{panelVeri.ayAdi}</span>}
      eylemler={!saltOkunur && seciliSatir && secili?.gun ? [{ ad: "Günü düzelt", birincil: true, onClick: () => setDuzeltilen({ kisiId: seciliSatir.k.kisiId, tarih: tarihi(secili.gun!), ad: seciliSatir.k.personelAd ?? seciliSatir.k.ad, gun: seciliGun ?? null }) }] : undefined} className="h-full">
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 py-2">
      <div className="flex flex-wrap gap-2 empty:hidden"><PuantajIzinleri /><KadroOneriUyarisi /></div>
      <Serit anahtar="puantaj" sekmeler={seritSekmeleri}
        sol={<div className="mr-2 flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-6" title="Önceki ay" disabled={donemSirasi <= 0} onClick={() => setDonem(donemler[donemSirasi - 1]!)}><ChevronLeft /></Button>
          <Secim className="h-6 w-40" deger={donem} degisti={(v) => v && setDonem(v)} secenekler={donemler.map((d) => ({ deger: d, etiket: `${AY_ADI[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}` }))} />
          <Button size="icon" variant="outline" className="size-6" title="Sonraki ay" disabled={donemSirasi < 0 || donemSirasi >= donemler.length - 1} onClick={() => setDonem(donemler[donemSirasi + 1]!)}><ChevronRight /></Button>
        </div>}
        sag={<PanelDugmesi panel={panel} />} />

      {bolum === "istisna" && <IstisnaListesi satirlar={lokasyonGunleri} ara={ara} duzelt={(g) => !saltOkunur && setDuzeltilen(g)} />}
      {bolum === "kirpma" && veri && (
        <KirpmaListesi firmaBul={firmaBul} kapsam={String(firma?.id ?? "")} satirlar={lokasyonGunleri} ara={ara} lokasyon={yerOzeti} esikDk={veri.kurallar.kirpmaUyariEsigiDk} saltOkunur={saltOkunur} bitti={yukle} />
      )}

      {bolum === "tablo" && <div className="text-xs text-muted-foreground">
        {satirlar.length} kişi · {istisnali} istisnalı gün · {eslesmemis} kişi personel kartıyla eşleşmemiş (italik).
        {gorunum === "shift" && ` Mesai = ay toplam süre (yuvarlanmış) − (norm + mola); ${kirpma ? "bekleyen günler de kırpılmış (önizleme)" : "kırpma yalnız onaylanan günlerde"}. Bordroya yazılmaz.`} Altı çizili gün elle düzeltilmiş.
      </div>}

      {bolum === "tablo" && (
        <VeriTablosu<Satir>
          baslik={`Puantaj — ${donem ?? ""}`}
          altBaslik={firma?.kod ?? "Tüm firmalar"}
          arama={ara}
          aramaDegisti={setAra}
          aramaGizle
          aramaYerTutucu="Ad, sicil, lokasyon ara…"
          rowData={satirlar}
          columnDefs={kolonlar}
          defaultColDef={varsayilan}
          getRowId={(p) => String(p.data.k.kisiId)}
          onCellClicked={(e) => {
            const id = e.column.getColId();
            setSecili({ kisiId: e.data!.k.kisiId, gun: /^g\d+$/.test(id) ? Number(id.slice(1)) : null });
            panel.satirdan();
          }}
          tooltipShowDelay={400}
          overlayNoRowsTemplate="Süzgece uyan kişi yok"
          satirMenusu={({ satir, colId }) => {
            const m = /^g(\d+)$/.exec(colId);
            const gun = m ? Number(m[1]) : null;
            return [
              ...(gun && !saltOkunur && veri ? [{
                etiket: `${gun} ${AY_ADI[veri.ay - 1]} gününü düzelt`,
                ikon: Pencil,
                onClick: () => setDuzeltilen({
                  kisiId: satir.k.kisiId,
                  tarih: tarihi(gun),
                  ad: satir.k.personelAd ?? satir.k.ad,
                  gun: satir.k.gunler[gun - 1] ?? null,
                }),
              }] : []),
              ...(satir.k.personelId ? [{
                etiket: "Personel kartını aç",
                ikon: User,
                onClick: () => personelAc(satir.k.personelId!),
              }] : []),
            ];
          }}
        />
      )}

      {bolum === "tablo" && seciliSatir && veri && !panel.acik && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm" data-puantaj-ayrinti>
          <span className="font-semibold">
            {seciliSatir.k.personelAd ?? seciliSatir.k.ad}
            {secili?.gun ? ` · ${secili.gun} ${AY_ADI[veri.ay - 1]}` : ""}
          </span>
          {secili?.gun && (seciliGun ? (
            <>
              <span><span className="text-muted-foreground">Basım </span>{seciliGun.giris ?? "?"} – {seciliGun.cikis ?? "?"}</span>
              {seciliGun.kod && <span><span className="text-muted-foreground">Kod </span>{seciliGun.kod} · {GUN_KODLARI[seciliGun.kod] ?? "anlamı tanımlanmamış"}</span>}
              {gunSonucu?.sureDk != null && (
                <>
                  <span><span className="text-muted-foreground">{kirpma ? "Süre (kırpılmış) " : "Süre "}</span>{dkMetni(gunSonucu.sureDk)}</span>
                  <span><span className="text-muted-foreground">Mola </span>{dkMetni(gunSonucu.molaDk)}</span>
                  <span><span className="text-muted-foreground">Norm </span>{dkMetni(gunSonucu.normDk)}</span>
                  <span><span className="text-muted-foreground">Güne etkisi </span>{isaretli(gunSonucu.sureDk - gunSonucu.molaDk - gunSonucu.normDk)}</span>
                </>
              )}
              {seciliGun.lokasyon && <span><span className="text-muted-foreground">Yer </span>{seciliGun.lokasyon}</span>}
              {seciliGun.duzeltme && <span><span className="text-muted-foreground">Düzeltme </span>{seciliGun.duzeltme.kaynak} · {seciliGun.duzeltme.aciklama}</span>}
              {seciliGun.kirpma && <span className="text-muted-foreground">Kırpma {seciliGun.kirpma === "ONAY" ? "onaylı" : "reddedildi"}</span>}
              {gunSonucu?.istisna && <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", RENK.uyari)}>{ISTISNA_ADI[gunSonucu.istisna]}</span>}
            </>
          ) : <span className="text-muted-foreground">Bu gün için kayıt yok</span>)}
          {secili?.gun && !saltOkunur && (
            <Button size="sm" variant="outline" title={trTarih(tarihi(secili.gun))} onClick={() => setDuzeltilen({
              kisiId: seciliSatir.k.kisiId, tarih: tarihi(secili.gun!), ad: seciliSatir.k.personelAd ?? seciliSatir.k.ad, gun: seciliGun ?? null,
            })}>Düzelt</Button>
          )}
          <div className="flex-1" />
          <span className="text-muted-foreground">Personel kartı</span>
          <div className="w-72">
            <PersonelSecici personeller={personeller.filter((p) => p.firma_id === seciliSatir.k.firmaId)} deger={seciliSatir.k.personelId} devreDisi={saltOkunur} degisti={(id) => void eslestir(seciliSatir.k.kisiId, id)} />
          </div>
          {seciliSatir.k.personelId && !saltOkunur && (
            <Button size="sm" variant="ghost" onClick={() => void eslestir(seciliSatir.k.kisiId, null)}>Eşleşmeyi kaldır</Button>
          )}
          <Button size="icon" variant="ghost" className="size-7" title="Kapat" onClick={() => setSecili(null)}><X /></Button>
        </div>
      )}

      {duzeltilen && <DuzeltmePenceresi firmaId={firmaBul(duzeltilen.kisiId)} hedef={duzeltilen} kapat={() => setDuzeltilen(null)} bitti={yukle} />}

      {kuralAcik && veri && (
        <Kurallar
          kurallar={veri.kurallar}
          kapat={() => setKuralAcik(false)}
          kaydet={async (k) => {
            try {
              await window.api["puantaj:kurallarKaydet"](k);
              setKuralAcik(false);
              await yukle();
            } catch (e) {
              toast.error(hataMesaji(e));
            }
          }}
        />
      )}
    </div>
    </PanelKabuk>
  );
}
