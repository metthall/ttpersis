/**
 * Finans modülü (Faz 10e): tüm bordro, tazminat, arabuluculuk, icra, BES, SGK ve muhtasar ödemelerinin
 * konsolide nakit akışı, vade takibi, onay/ödeme hareketleri ve Excel çıktısı.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef, RowSelectionOptions } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, Ban, Building2, Calendar, Check, CheckCheck, ChevronLeft, ChevronRight,
  Banknote, CreditCard, FileSpreadsheet, Pencil, Plus, RefreshCw, Trash2,
} from "lucide-react";
import {
  FINANS_DURUMLARI, FINANS_TURLERI,
  type FinansFiltre, type FinansHareketSatiri, type FinansOdemeDurumu, type FinansOdemeSatiri,
  type FinansOdemeTuru, type FinansOzeti,
} from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { ISLEM_KOLONU, ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma, useTumFirmalarSecimi } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { finansPanelSekmeleri } from "./finans/FinansPanel";
import { FinansHareketModal, FinansOdemeModal, FinansTopluOdeModal } from "./finans/Formlar";
import { useVeriTazele } from "@/lib/tazele";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const TUR_ADI = Object.fromEntries(FINANS_TURLERI.map((t) => [t.kod, t.ad])) as Record<FinansOdemeTuru, string>;
const DURUM_ADI: Record<FinansOdemeDurumu, string> = {
  PLANLANDI: "Planlandı",
  ONAYLANDI: "Onaylandı",
  KISMI: "Kısmi",
  ODENDI: "Ödendi",
  IPTAL: "İptal",
};

const iki = (n: number) => String(n).padStart(2, "0");
const ayinSonu = (y: number, a: number) => `${y}-${iki(a)}-${iki(new Date(Date.UTC(y, a, 0)).getUTCDate())}`;
const trTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");
const kurusTl = (k: number | null | undefined) => (k == null ? "" : tl((k / 100).toFixed(2)));

function ilkDonem(): { yil: number; ay: number } {
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

function DurumRozeti({ durum }: { durum: FinansOdemeDurumu }) {
  const sinif = durum === "ODENDI"
    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
    : durum === "ONAYLANDI"
      ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
      : durum === "KISMI"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
        : durum === "IPTAL"
          ? "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
          : "bg-muted text-muted-foreground";
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", sinif)}>{DURUM_ADI[durum]}</span>;
}

function VadeRozeti({ satir }: { satir: FinansOdemeSatiri }) {
  if (satir.durum === "ODENDI" || satir.durum === "IPTAL" || satir.kalanKurus <= 0) return null;
  const g = satir.kalanGun;
  const sinif = g < 0
    ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
    : g <= 7
      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      : "bg-muted text-muted-foreground";
  const metin = g < 0 ? `${Math.abs(g)}g gecikti` : g === 0 ? "Bugün" : `${g}g`;
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", sinif)}>{metin}</span>;
}

type KapsamModu = "TUMU" | "VADE_AY" | "DONEM";

export default function Finans() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git } = useCalisma();
  const [tumFirmalar, setTumFirmalar] = useTumFirmalarSecimi();
  const [donem, setDonem] = useState(ilkDonem);
  const [kapsam, setKapsam] = useState<KapsamModu>("TUMU");
  const [sadeceAcik, setSadeceAcik] = useState(false);
  const [turFiltre, setTurFiltre] = useState<FinansOdemeTuru | null>(null);
  const [durumFiltre, setDurumFiltre] = useState<FinansOdemeDurumu | null>(null);
  const [ara, setAra] = useState("");
  const [sekme, setSekme] = useState("liste");
  const panel = useSagPanel("finans", "odeme");
  const [odakId, setOdakId] = useState<number | null>(null);

  const [veri, setVeri] = useState<FinansOzeti | null>(null);
  const [farkUyarilari, setFarkUyarilari] = useState<string[]>([]);
  const [senkronMesgul, setSenkronMesgul] = useState(false);
  const [seciliIdler, setSeciliIdler] = useState<number[]>([]);

  const [odemeModal, setOdemeModal] = useState<{ acik: boolean; kayit: FinansOdemeSatiri | null }>({ acik: false, kayit: null });
  const [hareketModal, setHareketModal] = useState<FinansOdemeSatiri | null>(null);
  const [topluOdeModal, setTopluOdeModal] = useState(false);
  const [silinecek, setSilinecek] = useState<{ tur: "odeme" | "hareket"; id: number; ad: string } | null>(null);

  const etkinFirmaId = tumFirmalar || !firma ? null : firma.id;

  const filtre = useMemo<FinansFiltre>(() => {
    const dStr = `${donem.yil}-${iki(donem.ay)}`;
    return {
      firmaId: etkinFirmaId,
      baslangic: kapsam === "VADE_AY" ? `${dStr}-01` : null,
      bitis: kapsam === "VADE_AY" ? ayinSonu(donem.yil, donem.ay) : null,
      donem: kapsam === "DONEM" ? dStr : null,
      tur: turFiltre,
      durum: durumFiltre,
      sadeceAcik,
    };
  }, [etkinFirmaId, donem, kapsam, turFiltre, durumFiltre, sadeceAcik]);

  const yukle = useCallback(async () => {
    if (!firmalar.length) return;
    const o = await window.api["finans:ozet"](filtre);
    setVeri(o);
    const var_ = new Set(o.satirlar.map((s) => s.id));
    setSeciliIdler((onceki) => (onceki.every((id) => var_.has(id)) ? onceki : onceki.filter((id) => var_.has(id))));
  }, [filtre, firmalar.length]);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  const ayDegistir = (delta: number) => {
    setDonem((d) => {
      const m = d.yil * 12 + d.ay - 1 + delta;
      return { yil: Math.floor(m / 12), ay: (m % 12) + 1 };
    });
  };

  const senkronizeEt = async () => {
    setSenkronMesgul(true);
    try {
      const s = await window.api["finans:senkronize"](etkinFirmaId, donem.yil, donem.ay);
      setFarkUyarilari(s.farkUyarilari);
      toast.success(`Senkronize edildi: ${s.eklenen} yeni, ${s.guncellenen} güncellendi, ${s.atlanan} aynı`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSenkronMesgul(false);
    }
  };

  const excelIndir = async () => {
    try {
      const yol = await window.api["finans:excel"](filtre);
      if (yol) toast.success("Finans planı Excel olarak kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const topluDurumDegistir = useCallback(async (idler: number[], durum: "PLANLANDI" | "ONAYLANDI" | "IPTAL") => {
    try {
      const n = await window.api["finans:durum"](idler, durum);
      toast.success(`${n} ödeme "${DURUM_ADI[durum]}" olarak güncellendi`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yukle]);

  const silOnayla = async () => {
    if (!silinecek) return;
    try {
      if (silinecek.tur === "odeme") await window.api["finans:sil"](silinecek.id);
      else await window.api["finans:hareketSil"](silinecek.id);
      toast.success("Kayıt silindi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const odemeKolonlari = useMemo<ColDef<FinansOdemeSatiri>[]>(() => [
    ...(etkinFirmaId === null ? [{ headerName: "Firma", field: "firmaKod" as const, width: 92, ...LISTE_SUZGEC }] : []),
    {
      headerName: "Vade", field: "vadeTarihi", width: 155,
      cellRenderer: (p: { data: FinansOdemeSatiri }) => (
        <div className="flex items-center gap-1.5">
          <span className="tabular text-xs">{trTarih(p.data.vadeTarihi)}</span>
          <VadeRozeti satir={p.data} />
        </div>
      ),
    },
    { headerName: "Kategori", field: "tur", width: 155, ...LISTE_SUZGEC, valueFormatter: (p) => TUR_ADI[p.value as FinansOdemeTuru] ?? String(p.value) },
    { headerName: "Dönem", field: "donem", width: 92, ...ORTA_KOLON, ...LISTE_SUZGEC, cellClass: "tabular" },
    {
      headerName: "Başlık", field: "baslik", minWidth: 210, flex: 1,
      cellRenderer: (p: { data: FinansOdemeSatiri }) => (
        <div className="flex items-center gap-1.5">
          {p.data.odemeKodu && (
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
              {p.data.odemeKodu}
            </span>
          )}
          <span className="truncate">{p.data.baslik}</span>
        </div>
      ),
    },
    { headerName: "Alıcı", field: "alici", width: 165 },
    { headerName: "Planlanan", field: "tutarKurus", width: 122, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Ödenen", field: "odenenKurus", width: 114, ...SAYI_KOLONU, cellClass: "text-emerald-700 dark:text-emerald-400", valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Kalan", field: "kalanKurus", width: 118, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusTl(p.value as number) },
    {
      headerName: "Durum", field: "durum", width: 112, ...ORTA_KOLON, ...LISTE_SUZGEC,
      valueFormatter: (p) => DURUM_ADI[p.value as FinansOdemeDurumu] ?? String(p.value),
      cellRenderer: (p: { data: FinansOdemeSatiri }) => <DurumRozeti durum={p.data.durum} />,
    },
    {
      headerName: "", width: saltOkunur ? 46 : 138, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: FinansOdemeSatiri }) => {
        const s = p.data;
        return (
          <div className="flex items-center gap-0.5">
            <Button size="icon" variant="ghost" className="size-7" title="Ödeme kaydet / hareketler" onClick={() => setHareketModal(s)}>
              <CreditCard className="size-3.5" />
            </Button>
            {!saltOkunur && s.durum === "PLANLANDI" && (
              <Button size="icon" variant="ghost" className="size-7 text-blue-700 dark:text-blue-400" title="Onayla" onClick={() => void topluDurumDegistir([s.id], "ONAYLANDI")}>
                <Check className="size-3.5" />
              </Button>
            )}
            {!saltOkunur && (
              <>
                <Button size="icon" variant="ghost" className="size-7" title="Düzenle" onClick={() => setOdemeModal({ acik: true, kayit: s })}>
                  <Pencil className="size-3.5" />
                </Button>
                <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Sil" onClick={() => setSilinecek({ tur: "odeme", id: s.id, ad: s.baslik })}>
                  <Trash2 className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ], [etkinFirmaId, saltOkunur, topluDurumDegistir]);

  const hareketKolonlari = useMemo<ColDef<FinansHareketSatiri>[]>(() => [
    { headerName: "Ödeme Tarihi", field: "tarih", width: 115, ...ORTA_KOLON, valueFormatter: (p) => trTarih(p.value as string) },
    { headerName: "Firma", field: "firmaAd", width: 100, ...LISTE_SUZGEC },
    { headerName: "Kategori", field: "odemeTur", width: 155, ...LISTE_SUZGEC, valueFormatter: (p) => TUR_ADI[p.value as FinansOdemeTuru] ?? String(p.value) },
    { headerName: "Ödeme Başlığı", field: "odemeBaslik", minWidth: 210, flex: 1 },
    { headerName: "Tutar", field: "tutarKurus", width: 124, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Banka / Hesap", field: "banka", width: 145, ...LISTE_SUZGEC },
    { headerName: "Dekont No", field: "dekontNo", width: 140 },
    { headerName: "Açıklama", field: "aciklama", width: 180 },
    { headerName: "Kullanıcı", field: "kullanici", width: 105, ...LISTE_SUZGEC },
    ...(!saltOkunur ? [{
      headerName: "", width: 52, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: FinansHareketSatiri }) => (
        <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Hareketi sil"
          onClick={() => setSilinecek({ tur: "hareket", id: p.data.id, ad: `${p.data.odemeBaslik} (${kurusTl(p.data.tutarKurus)} TL)` })}>
          <Trash2 className="size-3.5" />
        </Button>
      ),
    }] : []),
  ], [saltOkunur]);

  const secimAyari = useMemo<RowSelectionOptions<FinansOdemeSatiri>>(() => ({
    mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false,
  }), []);

  if (!firmalar.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <Building2 className="size-8" />
        <p>Finans takibi için önce bir firma tanımlayın.</p>
        <Button variant="outline" size="sm" onClick={() => git("firmalar")}>Firmalara git</Button>
      </div>
    );
  }

  const seciliSatirlar = (veri?.satirlar ?? []).filter((s) => seciliIdler.includes(s.id));
  const seciliKalanToplam = seciliSatirlar
    .filter((s) => s.durum !== "IPTAL" && s.durum !== "ODENDI")
    .reduce((t, s) => t + s.kalanKurus, 0);

  const vadeGruplari = (() => {
    const liste = (veri?.satirlar ?? []).filter((s) => s.durum !== "IPTAL" && s.durum !== "ODENDI" && s.kalanKurus > 0);
    return [
      { baslik: "Vadesi Geçmiş", sinif: "border-red-300 bg-red-50/40 dark:border-red-900 dark:bg-red-950/20", ogeler: liste.filter((s) => s.kalanGun < 0) },
      { baslik: "Önümüzdeki 7 Gün", sinif: "border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20", ogeler: liste.filter((s) => s.kalanGun >= 0 && s.kalanGun <= 7) },
      { baslik: "8 – 30 Gün", sinif: "border-border", ogeler: liste.filter((s) => s.kalanGun > 7 && s.kalanGun <= 30) },
      { baslik: "30+ Gün Sonra", sinif: "border-border", ogeler: liste.filter((s) => s.kalanGun > 30) },
    ];
  })();

  const tumUyarilar = [...(veri?.uyarilar ?? []), ...farkUyarilari];

  const odak = veri?.satirlar.find((x) => x.id === odakId);
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      { ad: "Firma", ogeler: [{ id: "firma", ad: "Firma", ozel: (
        <div className="flex items-center rounded-md border p-0.5 text-xs">
          <button
            type="button"
            disabled={!firma}
            className={cn("rounded px-2.5 py-1 transition-colors", etkinFirmaId !== null ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            onClick={() => setTumFirmalar(false)}
          >
            Seçili Firma
          </button>
          <button
            type="button"
            className={cn("rounded px-2.5 py-1 transition-colors", etkinFirmaId === null ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            onClick={() => setTumFirmalar(true)}
          >
            Tüm Firmalar
          </button>
        </div>

      ) }] },
      ...(!saltOkunur ? [{ ad: "Ödeme", ogeler: [
        { id: "cek", ad: "Bordro & Hukuktan çek", ikon: RefreshCw, devreDisi: senkronMesgul, onClick: () => void senkronizeEt() },
        { id: "yeni", ad: "Yeni ödeme", ikon: Plus, onClick: () => setOdemeModal({ acik: true, kayit: null }) },
      ] }] : []),
      { ad: "Çıktı", ogeler: [{ id: "excel", ad: "Excel", ikon: FileSpreadsheet, onClick: () => void excelIndir() }] },
    ] },
    { id: "suz", ad: "Süz", gruplar: [
      { ad: "Süzgeç", ogeler: [
        { id: "s0", ad: "Süz", ozel: (
        <div className="w-40">
          <Secim
            deger={kapsam}
            degisti={(v) => setKapsam((v ?? "TUMU") as KapsamModu)}
            secenekler={[
              { deger: "TUMU", etiket: "Tüm vadeler" },
              { deger: "VADE_AY", etiket: `${AYLAR[donem.ay - 1]} vadeleri` },
              { deger: "DONEM", etiket: `${AYLAR[donem.ay - 1]} dönemi` },
            ]}
          />
        </div>
        ) },
        { id: "s1", ad: "Süz", ozel: (
        <div className="w-48">
          <Secim
            deger={turFiltre}
            degisti={(v) => setTurFiltre((v as FinansOdemeTuru | null) ?? null)}
            bos="Tüm kategoriler"
            secenekler={FINANS_TURLERI.map((t) => ({ deger: t.kod, etiket: t.ad }))}
          />
        </div>
        ) },
        { id: "s2", ad: "Süz", ozel: (
        <div className="w-36">
          <Secim
            deger={durumFiltre}
            degisti={(v) => setDurumFiltre((v as FinansOdemeDurumu | null) ?? null)}
            bos="Tüm durumlar"
            secenekler={FINANS_DURUMLARI.map((d) => ({ deger: d, etiket: DURUM_ADI[d] }))}
          />
        </div>
        ) },
        { id: "acik", ad: "Yalnız açık", ozel: (
        <label className="flex items-center gap-1.5 text-xs">
          <Checkbox checked={sadeceAcik} onCheckedChange={(v) => setSadeceAcik(v === true)} />
          Yalnız açık ödemeler
        </label>
        ) },
      ] },
      { ad: "Ara", ogeler: [{ id: "ara", ad: "Ara", ozel: <AramaIkonu yerTutucu="Başlık, alıcı, IBAN, firma ara…" deger={ara} degisti={setAra} /> }] },
    ] },
  ];
  return (
    <PanelKabuk panel={panel} sekmeler={finansPanelSekmeleri(veri, odak, TUR_ADI, DURUM_ADI)} baglam={odak ? <b>{odak.baslik}</b> : <span className="text-muted-foreground">{AYLAR[donem.ay - 1]} {donem.yil}</span>}
      eylemler={saltOkunur || !odak || odak.durum === "ODENDI" || odak.durum === "IPTAL" ? undefined : [{ ad: "Düzenle", onClick: () => setOdemeModal({ acik: true, kayit: odak }) }, { ad: "Ödeme yap", birincil: true, onClick: () => setHareketModal(odak) }]} className="h-full">
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 py-2">
      <Serit anahtar="finans" sekmeler={seritSekmeleri}
        sol={<div className="mr-2 flex items-center gap-1.5"><Banknote className="size-4 text-primary" /><b className="text-sm">Finans</b>
          <div className="flex items-center gap-0.5 rounded-md border px-0.5">
            <Button size="icon" variant="ghost" className="size-6" onClick={() => ayDegistir(-1)}><ChevronLeft className="size-4" /></Button>
            <span className="min-w-24 text-center text-xs font-medium">{AYLAR[donem.ay - 1]} {donem.yil}</span>
            <Button size="icon" variant="ghost" className="size-6" onClick={() => ayDegistir(1)}><ChevronRight className="size-4" /></Button>
          </div></div>}
        sag={<div className="mr-1 flex items-center gap-2"><span className="text-xs text-muted-foreground">{etkinFirmaId === null ? "Tüm firmalar" : `${firma?.kod}`} · {veri ? `${veri.satirlar.length} kalem` : "Yükleniyor…"}</span><PanelDugmesi panel={panel} /></div>} />

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Toplam Planlanan</div>
          <div className="mt-1 text-base font-semibold tabular">{kurusTl(veri?.toplamPlanlananKurus ?? 0)} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Kalan Ödenecek</div>
          <div className="mt-1 text-base font-semibold tabular">{kurusTl(veri?.toplamKalanKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">Onaylı: {kurusTl(veri?.onayliKurus ?? 0)} TL</div>
        </div>
        <div className={cn("rounded-lg border p-3", (veri?.gecikenAdet ?? 0) > 0 ? "border-red-300 bg-red-50/50 dark:border-red-900 dark:bg-red-950/30" : "bg-card")}>
          <div className="text-[11px] text-red-700 dark:text-red-400">Vadesi Geçmiş</div>
          <div className="mt-1 text-base font-semibold tabular text-red-700 dark:text-red-400">{kurusTl(veri?.gecikenKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.gecikenAdet ?? 0} kalem</div>
        </div>
        <div className={cn("rounded-lg border p-3", (veri?.buHaftaAdet ?? 0) > 0 ? "border-amber-300 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/30" : "bg-card")}>
          <div className="text-[11px] text-amber-700 dark:text-amber-400">Önümüzdeki 7 Gün</div>
          <div className="mt-1 text-base font-semibold tabular text-amber-700 dark:text-amber-400">{kurusTl(veri?.buHaftaKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.buHaftaAdet ?? 0} kalem</div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Ödenen</div>
          <div className="mt-1 text-base font-semibold tabular text-emerald-700 dark:text-emerald-400">{kurusTl(veri?.toplamOdenenKurus ?? 0)} TL</div>
        </div>
      </div>

      {/* Uyarı Şeridi */}
      {tumUyarilar.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>{tumUyarilar.join(" · ")}</span>
        </div>
      )}

      {/* Sekmeler */}
      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList className="w-fit">
            <TabsTrigger value="liste">Ödeme Listesi ({veri?.satirlar.length ?? 0})</TabsTrigger>
            <TabsTrigger value="akis">Nakit Akışı &amp; Vade Takvimi</TabsTrigger>
            <TabsTrigger value="kategori">Kategori Özeti</TabsTrigger>
            <TabsTrigger value="hareketler">Ödeme Hareketleri ({veri?.hareketler.length ?? 0})</TabsTrigger>
          </TabsList>

          {sekme === "liste" && !saltOkunur && seciliIdler.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs">
              <span className="font-medium">{seciliIdler.length} seçili</span>
              <Button size="xs" variant="outline" onClick={() => void topluDurumDegistir(seciliIdler, "ONAYLANDI")}>
                <Check className="size-3" /> Onayla
              </Button>
              {seciliKalanToplam > 0 && (
                <Button size="xs" onClick={() => setTopluOdeModal(true)}>
                  <CheckCheck className="size-3" /> Tamamını Öde ({kurusTl(seciliKalanToplam)} TL)
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={() => void topluDurumDegistir(seciliIdler, "IPTAL")}>
                <Ban className="size-3" /> İptal Et
              </Button>
            </div>
          )}
        </div>

        {/* 1. Ödeme Listesi */}
        <TabsContent value="liste" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<FinansOdemeSatiri>
            onCellFocused={(e) => { const r = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex)?.data; if (r?.id) setOdakId(r.id); }}
            baslik="Finans Ödeme Listesi"
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Başlık, alıcı, IBAN, firma ara…"
            rowData={veri?.satirlar ?? []}
            columnDefs={odemeKolonlari}
            rowSelection={secimAyari}
            onSelectionChanged={(e) => setSeciliIdler(e.api.getSelectedRows().map((r) => r.id))}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => String(p.data.id)}
            overlayNoRowsTemplate="Henüz finans kaydı yok — Bordro & Hukuktan Çek veya Yeni Ödeme kullanın."
            satirMenusu={({ satir, seciliSatirlar }) => {
              if (!saltOkunur && seciliSatirlar.length > 1) {
                const idler = seciliSatirlar.map((r) => r.id);
                return [
                  { etiket: "Ödeme kaydet / hareketler", ikon: CreditCard, onClick: () => setHareketModal(satir) },
                  { tur: "ayrac" },
                  { etiket: `Seçili ${idler.length} ödemeyi onayla`, ikon: Check, onClick: () => void topluDurumDegistir(idler, "ONAYLANDI") },
                  { etiket: `Seçili ${idler.length} ödemeyi iptal et`, ikon: Ban, tehlikeli: true, onClick: () => void topluDurumDegistir(idler, "IPTAL") },
                ];
              }
              return [
                { etiket: "Ödeme kaydet / hareketler", ikon: CreditCard, onClick: () => setHareketModal(satir) },
                ...(!saltOkunur ? [
                  ...(satir.durum === "PLANLANDI" ? [{ etiket: "Onayla", ikon: Check, onClick: () => void topluDurumDegistir([satir.id], "ONAYLANDI") }] : []),
                  { etiket: "Düzenle", ikon: Pencil, onClick: () => setOdemeModal({ acik: true, kayit: satir }) },
                  ...(satir.durum !== "IPTAL" && satir.durum !== "ODENDI" ? [{ etiket: "İptal et", ikon: Ban, onClick: () => void topluDurumDegistir([satir.id], "IPTAL") }] : []),
                  { tur: "ayrac" as const },
                  { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek({ tur: "odeme", id: satir.id, ad: satir.baslik }) },
                ] : []),
              ];
            }}
          />
        </TabsContent>

        {/* 2. Nakit Akışı & Vade Takvimi */}
        <TabsContent value="akis" className="min-h-0 flex-1 overflow-auto">
          <div className="space-y-5 pr-1">
            <TabloKapsayici baslik="Aylık Nakit Akışı (Vade Ayına Göre)" satirSayisi={(veri?.ayAkisi ?? []).length}>
              <table className="tablo">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Vade Ayı</th>
                    <th className="sag">1. Maaş</th>
                    <th className="sag">2. Maaş</th>
                    <th className="sag">Tazminat</th>
                    <th className="sag">Arabuluculuk</th>
                    <th className="sag">İcra / BES</th>
                    <th className="sag">SGK / Muhtasar</th>
                    <th className="sag">Toplam Plan</th>
                    <th className="sag">Ödenen</th>
                    <th className="sag">Kalan</th>
                  </tr>
                </thead>
                <tbody>
                  {(veri?.ayAkisi ?? []).length === 0 ? (
                    <tr><td colSpan={10} className="orta text-muted-foreground">Kayıt yok</td></tr>
                  ) : (
                    (veri?.ayAkisi ?? []).map((a) => (
                      <tr key={a.ay}>
                        <td className="font-medium tabular">{a.ay}</td>
                        <td className="sag">{kurusTl(a.dagilim.MAAS_1)}</td>
                        <td className="sag">{kurusTl(a.dagilim.MAAS_2)}</td>
                        <td className="sag">{kurusTl(a.dagilim.TAZMINAT)}</td>
                        <td className="sag">{kurusTl(a.dagilim.ARABULUCULUK + a.dagilim.ARABULUCU_UCRET)}</td>
                        <td className="sag">{kurusTl(a.dagilim.ICRA + a.dagilim.BES)}</td>
                        <td className="sag">{kurusTl(a.dagilim.SGK + a.dagilim.MUHTASAR)}</td>
                        <td className="sag font-medium">{kurusTl(a.planlananKurus)}</td>
                        <td className="sag text-emerald-700 dark:text-emerald-400">{kurusTl(a.odenenKurus)}</td>
                        <td className="sag font-semibold">{kurusTl(a.kalanKurus)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </TabloKapsayici>

            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <Calendar className="size-4" /> Açık Ödemeler Vade Takvimi
              </h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {vadeGruplari.map((g) => (
                  <div key={g.baslik} className={cn("rounded-lg border p-3", g.sinif)}>
                    <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                      <span>{g.baslik} ({g.ogeler.length})</span>
                      <span className="tabular">{kurusTl(g.ogeler.reduce((t, x) => t + x.kalanKurus, 0))} TL</span>
                    </div>
                    {g.ogeler.length === 0 ? (
                      <div className="text-xs text-muted-foreground">Bu grupta açık ödeme yok.</div>
                    ) : (
                      <div className="space-y-1.5">
                        {g.ogeler.slice(0, 12).map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setHareketModal(s)}
                            className="flex w-full items-center justify-between rounded border bg-background/80 px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="truncate font-medium">{s.baslik}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {s.firmaKod} · {trTarih(s.vadeTarihi)} · {TUR_ADI[s.tur]}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-semibold tabular">{kurusTl(s.kalanKurus)} TL</div>
                          </button>
                        ))}
                        {g.ogeler.length > 12 && (
                          <div className="text-right text-[11px] text-muted-foreground">+{g.ogeler.length - 12} kalem daha…</div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* 3. Kategori Özeti */}
        <TabsContent value="kategori" className="flex min-h-0 flex-1 flex-col">
          <TabloKapsayici baslik="Kategori Özeti" satirSayisi={(veri?.kategoriler ?? []).length} sinif="min-h-0 flex-1">
            <table className="tablo">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Ödeme Kategorisi</th>
                  <th className="sag">Adet</th>
                  <th className="sag">Planlanan</th>
                  <th className="sag">Ödenen</th>
                  <th className="sag">Kalan</th>
                  <th className="w-48">Ödeme Oranı</th>
                </tr>
              </thead>
              <tbody>
                {(veri?.kategoriler ?? []).map((k) => {
                  const oran = k.planlananKurus > 0 ? Math.min(100, Math.round((k.odenenKurus / k.planlananKurus) * 100)) : 0;
                  return (
                    <tr
                      key={k.tur}
                      className="cursor-pointer"
                      onClick={() => { setTurFiltre(k.tur); setSekme("liste"); }}
                    >
                      <td className="font-medium">{TUR_ADI[k.tur]}</td>
                      <td className="sag">{k.adet}</td>
                      <td className="sag">{kurusTl(k.planlananKurus)} TL</td>
                      <td className="sag text-emerald-700 dark:text-emerald-400">{kurusTl(k.odenenKurus)} TL</td>
                      <td className="sag font-semibold">{kurusTl(k.kalanKurus)} TL</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className="h-full bg-emerald-600 transition-all" style={{ width: `${oran}%` }} />
                          </div>
                          <span className="w-8 text-right tabular text-[11px] text-muted-foreground">%{oran}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TabloKapsayici>
        </TabsContent>

        {/* 4. Ödeme Hareketleri */}
        <TabsContent value="hareketler" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<FinansHareketSatiri>
            baslik="Finans Ödeme Hareketleri"
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Başlık, banka, dekont, kullanıcı ara…"
            rowData={veri?.hareketler ?? []}
            columnDefs={hareketKolonlari}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => String(p.data.id)}
            overlayNoRowsTemplate="Henüz ödeme hareketi kaydedilmedi"
            satirMenusu={({ satir }) => (!saltOkunur ? [{
              etiket: "Hareketi sil",
              ikon: Trash2,
              tehlikeli: true,
              onClick: () => setSilinecek({ tur: "hareket", id: satir.id, ad: `${satir.odemeBaslik} (${kurusTl(satir.tutarKurus)} TL)` }),
            }] : [])}
          />
        </TabsContent>
      </Tabs>

      {odemeModal.acik && (
        <FinansOdemeModal
          kayit={odemeModal.kayit}
          firmalar={firmalar}
          varsayilanFirmaId={etkinFirmaId ?? firmalar[0]?.id ?? null}
          kapat={() => setOdemeModal({ acik: false, kayit: null })}
          kaydedildi={yukle}
        />
      )}
      {hareketModal && (
        <FinansHareketModal
          odeme={hareketModal}
          hareketler={veri?.hareketler ?? []}
          saltOkunur={saltOkunur}
          kapat={() => setHareketModal(null)}
          kaydedildi={yukle}
        />
      )}
      {topluOdeModal && (
        <FinansTopluOdeModal
          idler={seciliIdler}
          toplamKalanKurus={seciliKalanToplam}
          kapat={() => setTopluOdeModal(false)}
          kaydedildi={yukle}
        />
      )}
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik="Kayıt silinsin mi?"
        aciklama={`${silinecek?.ad ?? ""} silinecek.`}
        onayMetni="Sil"
        onayla={silOnayla}
      />
    </div>
    </PanelKabuk>
  );
}
