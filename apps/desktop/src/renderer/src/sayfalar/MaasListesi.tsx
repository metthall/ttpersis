/**
 * Finans > Maaş Listesi: aylık 1. ödeme, 2. ödeme ve toplam net banka ödeme listesi,
 * IBAN doğrulama & hızlı düzeltme, banka/şube dağılımı ve Finans Ödeme Planı bağlantısı.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowRight, Building2, ChevronLeft, ChevronRight,
  Banknote, Copy, FileSpreadsheet, Pencil, RefreshCw, User,
} from "lucide-react";
import type {
  BankaOdemeTuru, FinansOdemeDurumu, Firma, MaasListesiDurumu, MaasListesiGrupOzeti, MaasListesiSatiri, MaasListesiVerisi,
} from "../../../shared/api";
import { Secim } from "@/components/Secim";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { ibanBicimle, ibanGecerli, ibanTemizle } from "@/lib/dogrulama";
import { ISLEM_KOLONU, ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { firmalardan, firmayla, topla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";
import { PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { PBaslik, PBos, PSatir, PUyari } from "@/components/PanelOge";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";
const kurusTl = (k: number | null | undefined) => (k == null ? "" : tl((k / 100).toFixed(2)));
const trTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

const DURUM_BILGI: Record<MaasListesiDurumu, { etiket: string; sinif: string }> = {
  HAZIR: { etiket: "Hazır", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  IBAN_EKSIK: { etiket: "IBAN yok", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  IBAN_HATALI: { etiket: "IBAN hatalı", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  ARABULUCULUK: { etiket: "Arabuluculukta", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  EKSI_FARK: { etiket: "Eksi fark", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  SIFIR: { etiket: "Ödeme yok", sinif: "bg-muted text-muted-foreground" },
};

const FINANS_DURUM_ADI: Record<FinansOdemeDurumu, string> = {
  PLANLANDI: "Planlandı",
  ONAYLANDI: "Onaylandı",
  KISMI: "Kısmi Ödendi",
  ODENDI: "Ödendi",
  IPTAL: "İptal",
};

function IbanDuzeltModal({
  satir, kapat, kaydedildi,
}: {
  satir: MaasListesiSatiri;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const [banka, setBanka] = useState(satir.bankaAdi ?? "");
  const [iban, setIban] = useState(satir.iban ? ibanBicimle(satir.iban) : "");
  const [mesgul, setMesgul] = useState(false);

  const temiz = ibanTemizle(iban);
  const gecerli = !temiz || ibanGecerli(temiz);

  const kaydet = async () => {
    if (temiz && !gecerli) return void toast.error("Geçersiz IBAN (TR ile başlayan 26 hane kontrol hanesi tutmuyor)");
    setMesgul(true);
    try {
      await window.api["kayit:guncelle"]("personel", satir.personelId, {
        banka_adi: banka.trim() || null,
        iban: temiz || null,
      });
      toast.success("Banka / IBAN bilgisi güncellendi");
      await kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Banka &amp; IBAN Düzelt</DialogTitle>
          <DialogDescription>{satir.adSoyad} ({satir.subeAdi})</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Banka adı</Label>
            <Input className="h-8" placeholder="Örn. Garanti BBVA, İş Bankası…" value={banka} onChange={(e) => setBanka(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">IBAN</Label>
            <Input className="h-8 font-mono text-xs" placeholder="TR00 0000 0000 0000 0000 0000 00" value={iban} onChange={(e) => setIban(e.target.value)} />
            {temiz && (
              <span className={cn("text-[11px]", gecerli ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
                {gecerli ? "IBAN doğrulaması geçerli" : "IBAN formatı veya kontrol hanesi hatalı"}
              </span>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          <Button size="sm" disabled={mesgul || !gecerli} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ListeDurumFiltresi = "TUMU" | "ODENECEKLER" | MaasListesiDurumu;

type Satir = MaasListesiSatiri & FirmaBilgisi;
type Veri = Omit<MaasListesiVerisi, "satirlar" | "bordroDurum" | "firmaId"> & { satirlar: Satir[]; bordroDurum: string };

const TOPLANAN = ["odenecekKisi", "odenecekToplamKurus", "hazirKisi", "hazirToplamKurus", "ibanSorunluKisi", "ibanSorunluKurus",
  "arabuluculukHaricKisi", "arabuluculukHaricKurus", "eksiFarkKisi", "sabitlenmemisKisi"] as const;

function grupBirlestir(l: readonly MaasListesiGrupOzeti[]): MaasListesiGrupOzeti[] {
  const m = new Map<string, MaasListesiGrupOzeti>();
  for (const g of l) {
    const o = m.get(g.ad);
    if (!o) { m.set(g.ad, { ...g }); continue; }
    for (const a of ["kisiSayisi", "hazirSayisi", "sorunluSayisi", "birinciKurus", "ikinciKurus", "odenecekKurus"] as const) o[a] += g[a];
  }
  return [...m.values()].sort((a, b) => b.odenecekKurus - a.odenecekKurus);
}

/** Firmaların listelerini tek tabloda birleştirir; Finans bağı firma bazlı olduğundan yalnız tek firmada gösterilir. */
function birlestir(l: ReadonlyArray<{ firma: Firma; veri: MaasListesiVerisi }>): Veri {
  const tek = l.length === 1;
  const kilitli = l.filter((x) => x.veri.bordroDurum === "KİLİTLİ").length;
  return {
    ...l[0]!.veri,
    ...Object.fromEntries(TOPLANAN.map((a) => [a, topla(l, (x) => x.veri[a])])),
    bordroDurum: tek ? l[0]!.veri.bordroDurum : `${l.length} firmanın ${kilitli} tanesi kilitli`,
    finansBag: tek ? l[0]!.veri.finansBag : null,
    satirlar: l.flatMap((x) => firmayla(x.firma, x.veri.satirlar)),
    ...(tek ? {} : { bankaOzeti: grupBirlestir(l.flatMap((x) => x.veri.bankaOzeti)), subeOzeti: grupBirlestir(l.flatMap((x) => x.veri.subeOzeti)) }),
    uyarilar: l.flatMap((x) => x.veri.uyarilar.map((u) => (tek ? u : `${x.firma.kod}: ${u}`))),
  };
}

const satirYeri = (s: Satir) => ({ sgk: s.subeAdi, kadro: s.lokasyonAdi });

export default function MaasListesi() {
  const panel = useSagPanel("maas-listesi", "ozet", false, true);
  const [odak, setOdak] = useState<number | null>(null);
  const saltOkunur = useSaltOkunur();
  const { gosterim, firma, firmalar, git, personelAc } = useCalisma();
  const hedefler = useHedefFirmalar();
  const istekNo = useRef(0);
  const [donem, setDonem] = useState(ilkDonem);
  const [odeme, setOdeme] = useState<BankaOdemeTuru>("BIRINCI");
  const [veri, setVeri] = useState<Veri | null>(null);
  const [sekme, setSekme] = useState("liste");
  const [bankaFiltre, setBankaFiltre] = useState<string | null>(null);
  const [subeFiltre, setSubeFiltre] = useState<string | null>(null);
  const [durumFiltre, setDurumFiltre] = useState<ListeDurumFiltresi>("ODENECEKLER");
  const [sadeceHazirExcel, setSadeceHazirExcel] = useState(false);
  const [ara, setAra] = useState("");
  const [senkronMesgul, setSenkronMesgul] = useState(false);
  const [duzeltilecek, setDuzeltilecek] = useState<MaasListesiSatiri | null>(null);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    const l = await firmalardan(hedefler, (f) => window.api["finans:maasListesi"](f, donem.yil, donem.ay, odeme));
    if (no === istekNo.current) setVeri(birlestir(l));
  }, [hedefler, donem, odeme]);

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

  const finansaAktar = async () => {
    if (!hedefler.length) return;
    setSenkronMesgul(true);
    try {
      let eklenen = 0, guncellenen = 0;
      for (const f of hedefler) { const s = await window.api["finans:senkronize"](f.id, donem.yil, donem.ay); eklenen += s.eklenen; guncellenen += s.guncellenen; }
      toast.success(`Finans'a aktarıldı (${eklenen} yeni, ${guncellenen} güncellendi)`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSenkronMesgul(false);
    }
  };

  const excelIndir = async (ozel?: { banka?: string | null; sube?: string | null }) => {
    if (!hedefler.length) return;
    try {
      // Her firma için ayrı dosya (banka listeleri firmalar arasında karışmaz)
      let kayit = 0;
      for (const f of hedefler) {
        if (!firma && !(veri?.satirlar ?? []).some((s) => (s as { firmaId?: number }).firmaId === f.id)) continue;
        const yol = await window.api["finans:maasListesiExcel"](f.id, donem.yil, donem.ay, odeme, {
          banka: ozel?.banka !== undefined ? ozel.banka : bankaFiltre,
          sube: ozel?.sube !== undefined ? ozel.sube : subeFiltre,
          sadeceHazir: sadeceHazirExcel,
          personelIdler: !ozel && seciliYerler.length ? veri!.satirlar.filter((s) => gecer(satirYeri(s)) && (firma || (s as { firmaId?: number }).firmaId === f.id)).map((s) => s.personelId) : undefined,
        });
        if (yol) kayit++;
      }
      if (kayit) toast.success(kayit > 1 ? `${kayit} firma için maaş listesi Excel olarak kaydedildi` : "Maaş listesi Excel olarak kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const { gecer, secili: seciliYerler, secici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]), "w-52");

  const suzulenSatirlar = useMemo(() => {
    const liste = veri?.satirlar ?? [];
    return liste.filter((s) => {
      if (bankaFiltre && (s.bankaAdi ?? "(Banka Girilmemiş)") !== bankaFiltre) return false;
      if (subeFiltre && s.subeAdi !== subeFiltre) return false;
      if (!gecer(satirYeri(s))) return false;
      if (durumFiltre === "ODENECEKLER") return s.odenecekKurus > 0 || s.durum === "ARABULUCULUK" || s.durum === "EKSI_FARK";
      if (durumFiltre !== "TUMU" && s.durum !== durumFiltre) return false;
      return true;
    });
  }, [veri, bankaFiltre, subeFiltre, durumFiltre, gecer]);

  const kolonlar = useMemo<ColDef<Satir>[]>(() => [
    ...(firma ? [] : [{ headerName: "Firma", field: "firmaKod", width: 84, pinned: "left", ...LISTE_SUZGEC } satisfies ColDef<Satir>]),
    { headerName: "Sicil", field: "sicilNo", width: 88, ...ORTA_KOLON, valueFormatter: (p) => String(p.value || "—") },
    { headerName: "Ad Soyad", field: "adSoyad", width: 185, pinned: "left" },
    { headerName: "Şube", field: "subeAdi", width: 145, ...LISTE_SUZGEC },
    { headerName: "Kadro lokasyon", field: "lokasyonAdi", width: 150, ...LISTE_SUZGEC },
    { headerName: "Banka", field: "bankaAdi", width: 135, ...LISTE_SUZGEC, valueFormatter: (p) => String(p.value || "—") },
    {
      headerName: "IBAN", field: "iban", width: 225,
      cellRenderer: (p: { data: MaasListesiSatiri }) => {
        const s = p.data;
        if (!s.iban) return <span className="text-xs font-medium text-red-700 dark:text-red-400">IBAN yok</span>;
        return (
          <span className={cn("font-mono text-xs", s.ibanDurumu === "HATALI" && "font-semibold text-red-700 dark:text-red-400")}>
            {ibanBicimle(s.iban)}
          </span>
        );
      },
    },
    { headerName: "1. Ödeme", field: "birinciKurus", width: 116, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "2. Ödeme", field: "ikinciKurus", width: 116, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Ödenecek", field: "odenecekKurus", width: 122, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusTl(p.value as number) },
    {
      headerName: "Durum", field: "durum", width: 126, ...ORTA_KOLON, ...LISTE_SUZGEC,
      valueFormatter: (p) => DURUM_BILGI[p.value as MaasListesiDurumu]?.etiket ?? String(p.value),
      cellRenderer: (p: { data: MaasListesiSatiri }) => {
        const b = DURUM_BILGI[p.data.durum];
        return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", b.sinif)}>{b.etiket}</span>;
      },
    },
    { headerName: "Not / Açıklama", field: "durumNotu", minWidth: 200, flex: 1 },
    ...(!saltOkunur ? [{
      headerName: "", width: 52, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: MaasListesiSatiri }) => (
        <Button size="icon" variant="ghost" className="size-7" title="Banka / IBAN düzelt" onClick={() => setDuzeltilecek(p.data)}>
          <Pencil className="size-3.5" />
        </Button>
      ),
    }] : []),
  ], [saltOkunur, firma]);

  if (!firmalar.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <Building2 className="size-8" />
        <p>Maaş listesi için önce bir firma ekleyin.</p>
        <Button variant="outline" size="sm" onClick={() => git("firmalar")}>Firmalara git</Button>
      </div>
    );
  }

  const seciliToplamKurus = suzulenSatirlar.reduce((t, s) => t + s.odenecekKurus, 0);
  const bag = veri?.finansBag ?? null;

  const icerik = (
    <div className="flex h-full min-h-0 flex-col gap-3 p-6">
      {/* Üst Başlık ve Kontroller */}
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Maaş Listesi</h1>
          <p className="text-xs text-muted-foreground">
            {firma?.kod ?? "Tüm firmalar"} · {AYLAR[donem.ay - 1]} {donem.yil}
            {veri ? ` · Bordro: ${veri.bordroDurum}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-md border px-1 py-0.5">
          <Button size="icon" variant="ghost" className="size-7" onClick={() => ayDegistir(-1)}><ChevronLeft className="size-4" /></Button>
          <span className="min-w-28 text-center text-xs font-medium">{AYLAR[donem.ay - 1]} {donem.yil}</span>
          <Button size="icon" variant="ghost" className="size-7" onClick={() => ayDegistir(1)}><ChevronRight className="size-4" /></Button>
        </div>

        <div className="flex items-center rounded-md border p-0.5 text-xs">
          {([
            ["BIRINCI", "1. Ödeme"],
            ["IKINCI", "2. Ödeme"],
            ["TUMU", "Toplam Net"],
          ] as const).map(([kod, etiket]) => (
            <button
              key={kod}
              type="button"
              className={cn("rounded px-2.5 py-1 transition-colors", odeme === kod ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              onClick={() => setOdeme(kod)}
            >
              {etiket}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        {!saltOkunur && (
          <Button size="sm" variant="outline" disabled={senkronMesgul} onClick={() => void finansaAktar()}>
            <RefreshCw className={cn("size-3.5", senkronMesgul && "animate-spin")} /> Finans&apos;a Aktar
          </Button>
        )}
        <Button size="sm" onClick={() => void excelIndir()}>
          <FileSpreadsheet /> Banka Excel&apos;i
        </Button>
      </div>

      {/* Finans Ödeme Planı Bağlantı Şeridi */}
      {firma && odeme !== "TUMU" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
          {bag ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Finans Ödeme Planı:</span>
                <Badge variant={bag.durum === "ODENDI" ? "default" : "secondary"}>{FINANS_DURUM_ADI[bag.durum]}</Badge>
                <span>Vade: <strong className="tabular">{trTarih(bag.vadeTarihi)}</strong></span>
                <span>Plan: <strong className="tabular">{kurusTl(bag.tutarKurus)} TL</strong></span>
                <span>Ödenen: <strong className="tabular text-emerald-700 dark:text-emerald-400">{kurusTl(bag.odenenKurus)} TL</strong></span>
                {bag.odemeTarihi && <span>Ödeme: <strong className="tabular">{trTarih(bag.odemeTarihi)}</strong></span>}
                {bag.farkKurus !== 0 && (
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    Liste farkı: {kurusTl(bag.farkKurus)} TL
                  </span>
                )}
              </div>
              <Button size="xs" variant="outline" onClick={() => git("finans")}>
                Ödeme Planına Git <ArrowRight className="size-3" />
              </Button>
            </>
          ) : (
            <>
              <span className="text-muted-foreground">
                Bu dönemin {odeme === "BIRINCI" ? "1." : "2."} maaş ödemesi henüz Finans Ödeme Planı&apos;na aktarılmadı.
              </span>
              {!saltOkunur && (
                <Button size="xs" variant="outline" disabled={senkronMesgul} onClick={() => void finansaAktar()}>
                  Finans&apos;a Aktar
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Bankaya Çıkacak</div>
          <div className="mt-1 text-base font-semibold tabular">{kurusTl(veri?.odenecekToplamKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.odenecekKisi ?? 0} kişi</div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Ödemeye Hazır</div>
          <div className="mt-1 text-base font-semibold tabular text-emerald-700 dark:text-emerald-400">{kurusTl(veri?.hazirToplamKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.hazirKisi ?? 0} kişi</div>
        </div>
        <div className={cn("rounded-lg border p-3", (veri?.ibanSorunluKisi ?? 0) > 0 ? "border-red-300 bg-red-50/50 dark:border-red-900 dark:bg-red-950/30" : "bg-card")}>
          <div className="text-[11px] text-red-700 dark:text-red-400">IBAN Eksik / Hatalı</div>
          <div className="mt-1 text-base font-semibold tabular text-red-700 dark:text-red-400">{kurusTl(veri?.ibanSorunluKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.ibanSorunluKisi ?? 0} kişi</div>
        </div>
        <div className={cn("rounded-lg border p-3", (veri?.arabuluculukHaricKisi ?? 0) > 0 ? "border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20" : "bg-card")}>
          <div className="text-[11px] text-amber-700 dark:text-amber-400">Arabuluculuk Hariç</div>
          <div className="mt-1 text-base font-semibold tabular text-amber-700 dark:text-amber-400">{kurusTl(veri?.arabuluculukHaricKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.arabuluculukHaricKisi ?? 0} kişi (ödenmez)</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Kontrol Kalemleri</div>
          <div className="mt-1 text-xs font-medium">
            Sabitlenmemiş 1.: <span className="tabular font-semibold">{veri?.sabitlenmemisKisi ?? 0}</span>
          </div>
          <div className="text-xs font-medium">
            Eksi 2. fark: <span className="tabular font-semibold">{veri?.eksiFarkKisi ?? 0}</span>
          </div>
        </div>
      </div>

      {/* Filtre Çubuğu */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-44">
          <Secim
            deger={bankaFiltre}
            degisti={setBankaFiltre}
            bos="Tüm bankalar"
            secenekler={(veri?.bankaOzeti ?? []).map((b) => ({ deger: b.ad, etiket: `${b.ad} (${b.kisiSayisi})` }))}
          />
        </div>
        <div className="w-44">
          <Secim
            deger={subeFiltre}
            degisti={setSubeFiltre}
            bos="Tüm şubeler"
            secenekler={(veri?.subeOzeti ?? []).map((s) => ({ deger: s.ad, etiket: `${s.ad} (${s.kisiSayisi})` }))}
          />
        </div>
        {gosterim === "kadro" && secici}
        <div className="w-44">
          <Secim
            deger={durumFiltre}
            degisti={(v) => setDurumFiltre((v ?? "TUMU") as ListeDurumFiltresi)}
            secenekler={[
              { deger: "ODENECEKLER", etiket: "Ödeme kapsamı" },
              { deger: "TUMU", etiket: "Tüm personel" },
              { deger: "HAZIR", etiket: "Yalnız hazır" },
              { deger: "IBAN_EKSIK", etiket: "IBAN eksik" },
              { deger: "IBAN_HATALI", etiket: "IBAN hatalı" },
              { deger: "ARABULUCULUK", etiket: "Arabuluculuk hariç" },
              { deger: "EKSI_FARK", etiket: "Eksi fark" },
            ]}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs">
          <Checkbox checked={sadeceHazirExcel} onCheckedChange={(v) => setSadeceHazirExcel(v === true)} />
          Excel&apos;e yalnız IBAN&apos;ı hazır olanlar
        </label>
        <div className="flex-1" />
        <AramaIkonu yerTutucu="Ad, sicil, IBAN, şube ara…" deger={ara} degisti={setAra} />
      </div>

      {/* Uyarı Şeridi */}
      {(veri?.uyarilar.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>{veri!.uyarilar.join(" · ")}</span>
        </div>
      )}

      {/* Sekmeler */}
      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          <TabsList className="w-fit">
            <TabsTrigger value="liste">Personel Listesi ({suzulenSatirlar.length})</TabsTrigger>
            <TabsTrigger value="banka">Banka Dağılımı ({veri?.bankaOzeti.length ?? 0})</TabsTrigger>
            <TabsTrigger value="sube">Şube Dağılımı ({veri?.subeOzeti.length ?? 0})</TabsTrigger>
          </TabsList>
          <div className="text-xs text-muted-foreground">
            Süzülen toplam: <span className="font-semibold text-foreground tabular">{kurusTl(seciliToplamKurus)} TL</span>
          </div>
        </div>

        {/* 1. Personel Listesi */}
        <TabsContent value="liste" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<Satir>
            baslik={`Maaş Listesi — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
            altBaslik={firma?.kod ?? "Tüm firmalar"}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Ad, sicil, IBAN, şube ara…"
            rowData={suzulenSatirlar}
            columnDefs={kolonlar}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => String(p.data.personelId)}
            onCellClicked={(e) => { if (e.data && !e.node.rowPinned) { setOdak(e.data.personelId); panel.satirdan(); } }}
            overlayNoRowsTemplate="Bu ay için maaş listesi satırı yok"
            satirMenusu={({ satir }) => [
              ...(!saltOkunur ? [{ etiket: "Banka / IBAN düzelt", ikon: Pencil, onClick: () => setDuzeltilecek(satir) }] : []),
              ...(satir.iban ? [{
                etiket: "IBAN'ı kopyala",
                ikon: Copy,
                onClick: async () => {
                  await navigator.clipboard.writeText(ibanBicimle(satir.iban!)).catch(() => undefined);
                  toast.success("IBAN kopyalandı");
                },
              }] : []),
              { etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(satir.personelId) },
            ]}
          />
        </TabsContent>

        {/* 2. Banka Dağılımı */}
        <TabsContent value="banka" className="flex min-h-0 flex-1 flex-col">
          <TabloKapsayici baslik="Banka Dağılımı" satirSayisi={(veri?.bankaOzeti ?? []).length} sinif="min-h-0 flex-1">
            <table className="tablo">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Banka</th>
                  <th className="sag">Kişi</th>
                  <th className="sag">Hazır</th>
                  <th className="sag">Sorunlu IBAN</th>
                  <th className="sag">1. Ödeme</th>
                  <th className="sag">2. Ödeme</th>
                  <th className="sag">Ödenecek Toplam</th>
                  <th className="sag">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(veri?.bankaOzeti ?? []).length === 0 ? (
                  <tr><td colSpan={8} className="orta text-muted-foreground">Ödenecek kayıt yok</td></tr>
                ) : (
                  (veri?.bankaOzeti ?? []).map((b) => (
                    <tr key={b.ad}>
                      <td className="font-medium">{b.ad}</td>
                      <td className="sag">{b.kisiSayisi}</td>
                      <td className="sag text-emerald-700 dark:text-emerald-400">{b.hazirSayisi}</td>
                      <td className={cn("sag", b.sorunluSayisi > 0 && "font-semibold text-red-700 dark:text-red-400")}>{b.sorunluSayisi}</td>
                      <td className="sag">{kurusTl(b.birinciKurus)} TL</td>
                      <td className="sag">{kurusTl(b.ikinciKurus)} TL</td>
                      <td className="sag font-semibold">{kurusTl(b.odenecekKurus)} TL</td>
                      <td className="sag">
                        <div className="inline-flex items-center gap-1">
                          <Button size="xs" variant="outline" onClick={() => { setBankaFiltre(b.ad); setSekme("liste"); }}>Listede Süz</Button>
                          <Button size="xs" variant="ghost" onClick={() => void excelIndir({ banka: b.ad, sube: null })}><FileSpreadsheet className="size-3.5" /> Excel</Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TabloKapsayici>
        </TabsContent>

        {/* 3. Şube Dağılımı */}
        <TabsContent value="sube" className="flex min-h-0 flex-1 flex-col">
          <TabloKapsayici baslik="Şube Dağılımı" satirSayisi={(veri?.subeOzeti ?? []).length} sinif="min-h-0 flex-1">
            <table className="tablo">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Şube</th>
                  <th className="sag">Kişi</th>
                  <th className="sag">Hazır</th>
                  <th className="sag">Sorunlu IBAN</th>
                  <th className="sag">1. Ödeme</th>
                  <th className="sag">2. Ödeme</th>
                  <th className="sag">Ödenecek Toplam</th>
                  <th className="sag">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(veri?.subeOzeti ?? []).length === 0 ? (
                  <tr><td colSpan={8} className="orta text-muted-foreground">Ödenecek kayıt yok</td></tr>
                ) : (
                  (veri?.subeOzeti ?? []).map((s) => (
                    <tr key={s.ad}>
                      <td className="font-medium">{s.ad}</td>
                      <td className="sag">{s.kisiSayisi}</td>
                      <td className="sag text-emerald-700 dark:text-emerald-400">{s.hazirSayisi}</td>
                      <td className={cn("sag", s.sorunluSayisi > 0 && "font-semibold text-red-700 dark:text-red-400")}>{s.sorunluSayisi}</td>
                      <td className="sag">{kurusTl(s.birinciKurus)} TL</td>
                      <td className="sag">{kurusTl(s.ikinciKurus)} TL</td>
                      <td className="sag font-semibold">{kurusTl(s.odenecekKurus)} TL</td>
                      <td className="sag">
                        <div className="inline-flex items-center gap-1">
                          <Button size="xs" variant="outline" onClick={() => { setSubeFiltre(s.ad); setSekme("liste"); }}>Listede Süz</Button>
                          <Button size="xs" variant="ghost" onClick={() => void excelIndir({ sube: s.ad, banka: null })}><FileSpreadsheet className="size-3.5" /> Excel</Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TabloKapsayici>
        </TabsContent>
      </Tabs>

      {duzeltilecek && (
        <IbanDuzeltModal
          satir={duzeltilecek}
          kapat={() => setDuzeltilecek(null)}
          kaydedildi={yukle}
        />
      )}
    </div>
  );

  const odakSatir = odak !== null ? (veri?.satirlar ?? []).find((s) => s.personelId === odak) : undefined;
  return (
    <PanelKabuk panel={panel} className="h-full" genislik={340}
      baglam={odakSatir ? <b>{odakSatir.adSoyad}</b> : <span className="text-muted-foreground">{AYLAR[donem.ay - 1]} {donem.yil}</span>}
      sekmeler={[{ id: "ozet", ikon: Banknote, ad: "Ödeme özeti", icerik: odakSatir ? <MaasPanelIcerik s={odakSatir} /> : <PBos>Tablodan bir kişi seçin.</PBos> }]}>
      {icerik}
    </PanelKabuk>
  );
}

/** Sağ panel: seçili kişinin bu ayki maaş ödemesi (ekrandaki satır verisi; IBAN gösterilmez, yalnız durumu). */
function MaasPanelIcerik({ s }: { s: MaasListesiSatiri }) {
  const d = DURUM_BILGI[s.durum];
  const k = (x: number) => tl((x / 100).toFixed(2));
  return (
    <>
      <span className={cn("w-fit rounded-full px-2 py-0.5 text-[11px] font-medium", d.sinif)}>{d.etiket}</span>
      {s.durumNotu && <PUyari>{s.durumNotu}</PUyari>}
      <PSatir a="Şube" b={s.subeAdi || "—"} />
      <PSatir a="Lokasyon" b={s.lokasyonAdi || "—"} />
      <PSatir a="Departman" b={s.departman || "—"} />
      {s.istenCikis && <PSatir a="İşten çıkış" b={s.istenCikis} />}
      <PBaslik>Ödeme</PBaslik>
      <PSatir a="Toplam net" b={k(s.toplamNetKurus)} />
      <PSatir a={`1. ödeme${s.birinciSabit ? " (sabit)" : ""}`} b={k(s.birinciKurus)} />
      <PSatir a="2. ödeme" b={k(s.ikinciKurus)} ton={s.ikinciKurus < 0 ? "eksi" : undefined} />
      <PSatir a="Ödenecek" b={k(s.odenecekKurus)} kalin />
      <PBaslik>Banka</PBaslik>
      <PSatir a="Banka" b={s.bankaAdi || "—"} />
      <PSatir a="IBAN" b={s.ibanDurumu === "GECERLI" ? "Geçerli" : s.ibanDurumu === "YOK" ? "Yok" : "Hatalı"} ton={s.ibanDurumu === "GECERLI" ? undefined : "eksi"} />
      {s.aciklama && <><PBaslik>Açıklama</PBaslik><PBos>{s.aciklama}</PBos></>}
    </>
  );
}
