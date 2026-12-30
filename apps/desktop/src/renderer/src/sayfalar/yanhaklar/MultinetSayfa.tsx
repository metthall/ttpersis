/**
 * Yan Haklar > Multinet / Yemek Kartı (Faz 6.1). Yükleme listesi, bakiye defteri ve tarife gerçek veriye bağlıdır
 * (`packages/db/src/yanhak.ts`, şema v37); Ayrılış Uzlaştırma henüz statik örnek önizlemedir (kesinti kalemi AÇIK).
 *
 * Planlama kaynağı: Multinet planlama taslağı (Faz 6.1), bölüm 10–12 (kullanıcı kararları, 19.12.2026).
 * İlkeler: izole modül (veri alır, veri verir); yükleme puantaj bazlı ve kişinin SGK'lı olduğu firmaya göre;
 * bordroya yansımaz (tek istisna: Merkez/Depo ayrılış uzlaştırmasının fazla harcaması çıkış ayı bordrosuna "MULTİNET KESİNTİSİ" olarak onayla yazılır, yalnız sunucu sürümü); istisna kontrolü yok; yemekhane yok; mahsup bakiyesi manuel tek kalem.
 * Kart numarası: masaüstü sürümünde saklanmaz; SUNUCU sürümünde kişiye bağlı, hassas veri (Kart Numaraları sekmesi + Yükleme Excel'i, `MultinetKart.tsx`).
 */
import { FirmaBolumleri } from "@/components/FirmaBolumleri";
import { islemIzni } from "../../lib/alan-izin";
import { AramaIkonu } from "@/components/AramaIkonu";
import { CokluSecim } from "@/components/CokluSecim";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { lokasyonGrupEtiketHaritasi, lokasyonGrupSecenekleri, seciliGrupLokasyonIdleri } from "@/lib/lokasyon-grup";
import { Secim } from "@/components/Secim";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, FileSpreadsheet, HelpCircle, Landmark, Plus, Undo2, Utensils } from "lucide-react";
import type { LokasyonGrupDetay, YanHakTarifeSatiri, YemekBakiyeSatiri, YemekYuklemeOzeti, YemekYuklemeSatiri } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { bekleyenVar } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { useCalisma, useGosterim } from "../../calisma";
import { kullaniciIzinleri } from "../../moduller";
import { useSaltOkunur } from "../../uygulama";
import { AyrilisUzlastirma } from "./MultinetAyrilis";
import { KartNumaralari, YuklemeExcelPenceresi } from "./MultinetKart";
import { BakiyeRaporu, EK_TUR_AD, EkYuklemeler, SiparisFatura, TarifePenceresi } from "./MultinetSiparis";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi, type RozetTon } from "./YanHaklarOrtak";
import { useVeriTazele } from "@/lib/tazele";

const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const ayAdi = (d: string) => `${AY_ADI[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}`;
const BOLGE_AD: Record<string, string> = { ISTANBUL: "İstanbul", ANKARA: "Ankara", IZMIR: "İzmir", BURSA: "Bursa" };
const KAYNAK_AD: Record<string, string> = { YUKLEME: "Yükleme", AYRILIS: "Ayrılış", ...EK_TUR_AD };
const GRUP_AD: Record<string, string> = { MAGAZA: "Mağaza", MERKEZ_DEPO: "Merkez / Depo" };
const tl = (kurus: number) => kurustanMetin(kurus) || "0,00";
const trTarih = (t: string) => t.split("-").reverse().join(".");

/* ------------------------------------------------------------------ */
/* Ayrılış uzlaştırma: statik örnek (veri bağlantısı yok)               */
/* ------------------------------------------------------------------ */

const MERKEZ_DEPO_SABIT = 1_000_000; // net 10.000,00 ₺
interface AyrilisGirdisi {
  sicil: string;
  ad: string;
  lokasyon: string;
  cikisGunu: number;
  aySayisi: number;
  kartKalan: number; // kartta kalan (harcanmamış) tutar — kullanıcı girişi
  maasHakedis: number; // çıkış ayı net maaş hak edişi
}
const AYRILISLAR: AyrilisGirdisi[] = [
  { sicil: "1010", ad: "Örnek Personel 10", lokasyon: "MRKZ Merkez Ofis", cikisGunu: 14, aySayisi: 30, kartKalan: 533_333, maasHakedis: 900_000 },
  { sicil: "1011", ad: "Örnek Personel 11", lokasyon: "DEPO Esenyurt", cikisGunu: 20, aySayisi: 30, kartKalan: 100_000, maasHakedis: 700_000 },
  { sicil: "1012", ad: "Örnek Personel 12", lokasyon: "DEPO Esenyurt", cikisGunu: 10, aySayisi: 30, kartKalan: 0, maasHakedis: 400_000 },
  { sicil: "1013", ad: "Örnek Personel 13", lokasyon: "MRKZ Merkez Ofis", cikisGunu: 5, aySayisi: 30, kartKalan: 0, maasHakedis: 200_000 },
];
/** kalan takvim günü / ayın takvim günü × 10.000 TL */
const AYRILIS_SONUC = AYRILISLAR.map((a) => {
  const kalanGun = a.aySayisi - a.cikisGunu;
  const hakEdilmeyen = Math.round((kalanGun / a.aySayisi) * MERKEZ_DEPO_SABIT);
  const geriCekim = Math.min(hakEdilmeyen, a.kartKalan);
  const fark = hakEdilmeyen - geriCekim;
  const kesinti = Math.min(fark, a.maasHakedis);
  const acik = fark - kesinti;
  return { ...a, kalanGun, hakEdilmeyen, geriCekim, fark, kesinti, acik };
});

function ayrilisDurum(r: (typeof AYRILIS_SONUC)[number]): { ad: string; ton: RozetTon } {
  if (r.fark === 0) return { ad: "Geri çekim", ton: "yesil" };
  if (r.acik === 0) return { ad: "Maaştan kesinti", ton: "bilgi" };
  return { ad: "Açık — 196 Avans", ton: "tehlike" };
}

/* ------------------------------------------------------------------ */

function MahsupPenceresi({ satir, kapat, kaydet }: { satir: YemekYuklemeSatiri; kapat: () => void; kaydet: (kurus: number) => Promise<void> }) {
  const [metin, setMetin] = useState(satir.mahsupKurus ? kurustanMetin(satir.mahsupKurus) : "");
  const [mesgul, setMesgul] = useState(false);
  const gonder = async () => {
    let kurus: number;
    try {
      kurus = metin.trim() ? metindenKurus(metin) : 0;
      if (kurus < 0) throw new Error("Bakiye negatif olamaz");
    } catch (e) {
      toast.error(hataMesaji(e));
      return;
    }
    setMesgul(true);
    try {
      await kaydet(kurus);
    } finally {
      setMesgul(false);
    }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mahsup bakiyesi — {satir.ad}</DialogTitle>
          <DialogDescription>
            Kartın içinde şirketin yüklediği ve harcanmamış kalan tutar (manuel tek kalem). Yalnız bu tutar toplam yüklemeden düşülür.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label className="text-xs font-medium">İçerdeki bakiye (₺)</label>
          <Input value={metin} onChange={(e) => setMetin(e.target.value)} placeholder="0,00" className="text-right tabular" autoFocus />
          <p className="text-[11px] text-muted-foreground">Hesaplanan yükleme toplamı: {tl(satir.toplamKurus)} ₺</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul} onClick={() => void gonder()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const MULTINET_HARIC = ["yemek:onayla", "yemek:onayGeriAl", "yemek:mahsup", "yemek:kartKaydet", "yemek:kartExcelUygula", "yemek:siparisKaydet", "yemek:siparisSil"] as const;

const satirYeri = (s: { subeKod?: string | null; lokasyonKod?: string | null; lokasyonAd?: string | null }) => ({ sgk: s.subeKod, kadro: `${s.lokasyonKod ?? ""} ${s.lokasyonAd ?? ""}` });

export default function MultinetSayfa() {
  const saltOkunur = useSaltOkunur();
  const { firma } = useCalisma();
  const [gosterim] = useGosterim();
  const firmaId = firma?.id;
  const [liste, setListe] = useState<{ firmaId: number; aylar: string[] } | null>(null);
  const [secim, setSecim] = useState("");
  const aylar = liste && liste.firmaId === firmaId ? liste.aylar : undefined;
  const donem = aylar?.includes(secim) ? secim : aylar?.[0] ?? "";
  const yil = Number(donem.slice(0, 4));
  const ay = Number(donem.slice(5));
  const [ozet, setOzet] = useState<YemekYuklemeOzeti | null>(null);
  const veri = ozet && ozet.firmaId === firma?.id && ozet.yil === yil && ozet.ay === ay ? ozet : null;
  const [surum, setSurum] = useState(0);
  const yenile = () => setSurum((s) => s + 1);
  const [defter, setDefter] = useState<YemekBakiyeSatiri[]>([]);
  const [tarife, setTarife] = useState<YanHakTarifeSatiri[]>([]);
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [mahsup, setMahsup] = useState<YemekYuklemeSatiri | null>(null);
  const [ara, setAra] = useState("");
  const [lokasyonGruplari, setLokasyonGruplari] = useState<LokasyonGrupDetay[]>([]);
  const [grupFiltre, setGrupFiltre] = useState<string[]>([]);
  const web = kullaniciIzinleri() !== null;       // kart numarası ve yükleme Excel'i yalnız sunucu sürümünde
  const [excelAcik, setExcelAcik] = useState(false);
  const [tarifeAcik, setTarifeAcik] = useState(false);
  const [tarifeSurum, setTarifeSurum] = useState(0);

  useEffect(() => {
    let iptal = false;
    void window.api["yemek:tarife"]().then((t) => {
      if (!iptal) setTarife(t);
    }).catch((e) => {
      if (!iptal) toast.error(hataMesaji(e));
    });
    return () => { iptal = true; };
  }, [tarifeSurum]);

  useEffect(() => {
    let iptal = false;
    setListe(null);
    setSecim("");
    if (firmaId == null) return;
    void window.api["yemek:donemler"](firmaId).then((aylar) => {
      if (!iptal) setListe({ firmaId, aylar });
    }).catch((e) => {
      if (!iptal) {
        setListe({ firmaId, aylar: [] });
        toast.error(hataMesaji(e));
      }
    });
    return () => { iptal = true; };
  }, [firmaId]);

  // Ay/firma değişince temizlenir; kayıttan sonra (surum) ekran boşaltılmadan tazelenir
  useEffect(() => { setOzet(null); setSecili(new Set()); setMahsup(null); setDefter([]); }, [firmaId, yil, ay]);
  useEffect(() => {
    let iptal = false;
    if (!firma || !donem) return;
    void Promise.all([
      window.api["yemek:yukleme"](firma.id, yil, ay),
      window.api["yemek:defter"](firma.id, yil),
    ]).then(([v, d]) => {
      if (iptal) return;
      setOzet(v);
      setDefter(d);
      if (!v.onayEngeli) setSecili(new Set(v.satirlar.filter((s) => s.durum === "ONERI" && !s.ayIcindeAyrildi).map((s) => s.personelId)));
    }).catch((e) => {
      if (!iptal) toast.error(hataMesaji(e));
    });
    return () => { iptal = true; };
  }, [firma, donem, yil, ay, surum]);

  useEffect(() => {
    if (!veri?.onayEngeli) return;
    const yarin = new Date();
    yarin.setHours(24, 0, 0, 0);
    const zamanlayici = window.setTimeout(yenile, yarin.getTime() - Date.now());
    return () => window.clearTimeout(zamanlayici);
  }, [veri]);

  const gruplariYukle = useCallback(() => {
    void window.api["lokasyon:grupListe"]().then(setLokasyonGruplari).catch(() => setLokasyonGruplari([]));
  }, []);
  useEffect(() => { gruplariYukle(); }, [gruplariYukle]);
  useEffect(() => { setGrupFiltre([]); }, [firmaId]);

  // Bu sayfanın kendi işlemleri zaten `yenile` der; burada kart ve sipariş dışındaki yazmalar (tarife, ayrılış, ek yükleme) yakalanır
  useVeriTazele(() => { setTarifeSurum((n) => n + 1); gruplariYukle(); yenile(); }, { uzak: false, haric: MULTINET_HARIC });

  const aktifGruplar = useMemo(() => lokasyonGruplari.filter((g) => g.aktif === 1), [lokasyonGruplari]);
  const etkinGrupFiltre = useMemo(
    () => grupFiltre.filter((id) => aktifGruplar.some((g) => String(g.id) === id)),
    [grupFiltre, aktifGruplar],
  );
  const grupSecenekleri = useMemo(() => lokasyonGrupSecenekleri(aktifGruplar), [aktifGruplar]);
  const seciliGrupLokasyonIds = useMemo(
    () => seciliGrupLokasyonIdleri(aktifGruplar, etkinGrupFiltre),
    [aktifGruplar, etkinGrupFiltre],
  );
  const lokasyonGrupAdi = useMemo(() => lokasyonGrupEtiketHaritasi(aktifGruplar), [aktifGruplar]);

  const { gecer, secili: seciliYerler, secici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]), "h-7 w-56 text-xs");
  const satirGecer = useCallback(
    (s: YemekYuklemeSatiri) => gecer(satirYeri(s)) && (!seciliGrupLokasyonIds || (s.lokasyonId != null && seciliGrupLokasyonIds.has(s.lokasyonId))),
    [gecer, seciliGrupLokasyonIds],
  );
  const suzgecAktif = seciliYerler.length > 0 || etkinGrupFiltre.length > 0 || ara.trim() !== "";
  const satirlar = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!veri) return [];
    const yerdekiler = veri.satirlar.filter((s) => satirGecer(s));
    const liste = !q ? yerdekiler : yerdekiler.filter((s) => {
      const grupMetin = s.lokasyonId != null ? (lokasyonGrupAdi.get(s.lokasyonId) ?? "") : "";
      return `${s.ad} ${s.sicilNo ?? ""} ${s.subeKod ?? ""} ${s.lokasyonKod ?? ""} ${s.lokasyonAd ?? ""} ${grupMetin}`.toLocaleLowerCase("tr-TR").includes(q);
    });
    // Genel Gösterim: SGK şubeye ya da kadro lokasyonuna göre gruplu sıra (boş olanlar sonda)
    const anahtar = (s: (typeof liste)[number]) => (gosterim === "sgk" ? [s.subeKod ?? "￿", s.lokasyonKod ?? "￿"] : [s.lokasyonKod ?? "￿", s.subeKod ?? "￿"]);
    return [...liste].sort((a, b) => {
      const x = anahtar(a), y = anahtar(b);
      return x[0]!.localeCompare(y[0]!, "tr") || x[1]!.localeCompare(y[1]!, "tr") || a.ad.localeCompare(b.ad, "tr");
    });
  }, [veri, ara, gosterim, satirGecer, lokasyonGrupAdi]);

  const lokasyonlar = useMemo(() => new Map(veri?.satirlar.map((s) => [s.personelId, `${s.lokasyonKod ?? ""} ${s.lokasyonAd ?? ""}`.trim()])), [veri]);
  const gecerliTarife = (kalem: string, kod: string) => tarife.find((t) => t.kalem === kalem && (t.grup || t.bolge) === kod && t.gecerlilikBas <= `${donem || "9999-12"}-01`);

  const onerilen = veri?.satirlar.filter((s) => s.durum === "ONERI") ?? [];
  const seciliTutar = onerilen.reduce((t, s) => t + (secili.has(s.personelId) && satirGecer(s) ? s.yuklenecekKurus : 0), 0);
  const onayli = veri?.satirlar.filter((s) => s.durum === "ONAYLI") ?? [];
  const kpiKaynak = suzgecAktif ? satirlar : (veri?.satirlar ?? []);
  const kpiOnayli = kpiKaynak.filter((s) => s.durum === "ONAYLI").length;
  const kpiOneri = kpiKaynak.filter((s) => s.durum === "ONERI").length;
  const kpiYemek = suzgecAktif ? satirlar.reduce((t, s) => t + s.yemekKurus, 0) : (veri?.toplamYemekKurus ?? 0);
  const kpiYol = suzgecAktif ? satirlar.reduce((t, s) => t + s.yolKurus, 0) : (veri?.toplamYolKurus ?? 0);
  const kpiMahsup = suzgecAktif ? satirlar.reduce((t, s) => t + s.mahsupKurus, 0) : (veri?.toplamMahsupKurus ?? 0);
  const kpiYuklenecek = suzgecAktif ? satirlar.reduce((t, s) => t + s.yuklenecekKurus, 0) : (veri?.toplamYuklenecekKurus ?? 0);

  const islem = async (ad: string, f: () => Promise<string | void>) => {
    try {
      const m = await f();
      yenile();
      if (m) toast.success(m);
    } catch (e) {
      toast.error(`${ad}: ${hataMesaji(e)}`);
    }
  };

  const onayla = () => {
    if (!firma || !veri || veri.onayEngeli) return;
    const idler = onerilen.filter((s) => secili.has(s.personelId) && satirGecer(s)).map((s) => s.personelId);
    if (!idler.length) return toast.info("Onaylanacak satır seçili değil");
    return islem("Onay", async () => {
      const r = await window.api["yemek:onayla"](firma.id, yil, ay, idler);
      return `${r.onaylanan} kişinin yüklemesi onaylandı (${tl(r.toplamKurus)} ₺). Bordroya yansımaz.`;
    });
  };
  const geriAl = () => {
    if (!firma) return;
    const idler = onayli.filter((s) => secili.has(s.personelId) && satirGecer(s)).map((s) => s.personelId);
    if (!idler.length) return toast.info("Geri alınacak onaylı satır seçili değil");
    return islem("Geri alma", async () => `${await window.api["yemek:onayGeriAl"](firma.id, yil, ay, idler)} satırın onayı geri alındı`);
  };
  const maliyeteAktar = () => {
    if (!firma) return;
    return islem("Maliyete aktarım", async () => {
      const r = await window.api["yemek:maliyeteAktar"](firma.id, yil, ay);
      return r.yazilan ? `${r.yazilan} birim Konsolide Maliyet > Dış Veriler'e (MULTİNET) yazıldı` : "Aktarılacak onaylı yükleme yok";
    });
  };

  const secimDegis = (id: number) => setSecili((o) => {
    const y = new Set(o);
    if (y.has(id)) y.delete(id);
    else y.add(id);
    return y;
  });

  if (!firma) return <FirmaBolumleri Sayfa={MultinetSayfa} />;

  const yemekTarifeleri = tarife.filter((t) => t.kalem === "YEMEK");
  const yolTarifeleri = tarife.filter((t) => t.kalem === "YOL");

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={Utensils}
        baslik="Multinet / Yemek Kartı"
        aciklama="Puantaj bazlı yükleme listesi, kişi bazlı bakiye defteri ve tarife. İzole modül: bordroya yansımaz (tek istisna: ayrılış uzlaştırma kesintisi, onayla)."
        donem={donem ? ayAdi(donem) : aylar ? "Puantaj yok" : "Yükleniyor…"}
        onizleme={false}
        aksiyonlar={
          web ? (
            <Button size="sm" variant="outline" disabled={!donem || !islemIzni("multinet.yukle")} onClick={() => setExcelAcik(true)}
              title={islemIzni("multinet.yukle") ? "Onaylı listeden Multinet kart yükleme dosyası" : "Bu işlem için izniniz yok"}>
              <FileSpreadsheet className="size-3.5" /> Yükleme Excel'i
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => onizlemeUyarisi("Multinet Yükleme Excel'i yalnız sunucu sürümünde")}>
              <FileSpreadsheet className="size-3.5" /> Yükleme Excel'i (sunucu sürümü)
            </Button>
          )
        }
      />

      {donem && aylar ? (
        <FiltreCubugu>
          <label htmlFor="multinet-puantaj" className="font-medium">Puantaj</label>
          <Secim id="multinet-puantaj" className="w-40" deger={donem} degisti={(d) => d && setSecim(d)}
            secenekler={aylar.map((d) => ({ deger: d, etiket: ayAdi(d) }))} />
          <span className="text-muted-foreground">Yükleme / ödeme dönemi · <b className="text-foreground">{ayAdi(donem)}</b></span>
          {veri && <DurumRozeti ton={veri.puantajVar ? "bilgi" : "tehlike"}>
            {veri.puantajSonTarih ? `Son puantaj kaydı · ${trTarih(veri.puantajSonTarih)}` : "Puantaj yok"}
          </DurumRozeti>}
        </FiltreCubugu>
      ) : <BilgiSeridi>{aylar ? "Bu firmada 2026 veya sonrasına ait puantaj bulunamadı." : "Puantaj dönemleri yükleniyor…"}</BilgiSeridi>}

      {web && donem && <YuklemeExcelPenceresi firmaId={firma.id} yil={yil} ay={ay} acik={excelAcik} kapat={() => setExcelAcik(false)} />}

      <Tabs defaultValue={web && bekleyenVar("yhMultinet") ? "kart" : "yukleme"} className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="yukleme">Yükleme Listesi</TabsTrigger>
          {web && <TabsTrigger value="ek">Ek Yüklemeler</TabsTrigger>}
          {web && <TabsTrigger value="siparis">Sipariş & Fatura</TabsTrigger>}
          <TabsTrigger value="defter">Bakiye Defteri ({defter.length})</TabsTrigger>
          {web && <TabsTrigger value="bakiye">Bakiye Raporu</TabsTrigger>}
          {web && <TabsTrigger value="kart">Kartlar</TabsTrigger>}
          <TabsTrigger value="ayrilis">{web ? "Ayrılış" : "Ayrılış (önizleme)"}</TabsTrigger>
          <TabsTrigger value="tarife">Tarife</TabsTrigger>
        </TabsList>

        {web && (
          <TabsContent value="kart" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
            <KartNumaralari firmaId={firma.id} saltOkunur={saltOkunur} />
          </TabsContent>
        )}

        {web && donem && (
          <>
            <TabsContent value="ek" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
              <EkYuklemeler firmaId={firma.id} yil={yil} ay={ay} saltOkunur={saltOkunur} magazaGunlukKurus={gecerliTarife("YEMEK", "MAGAZA")?.gunlukKurus ?? 0} lokasyonlar={lokasyonlar} degisti={yenile} />
            </TabsContent>
            <TabsContent value="siparis" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
              <SiparisFatura firmaId={firma.id} yil={yil} ay={ay} saltOkunur={saltOkunur} />
            </TabsContent>
            <TabsContent value="bakiye" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
              <BakiyeRaporu firmaId={firma.id} yil={yil} />
            </TabsContent>
          </>
        )}

        {/* ---------------- Aylık Yükleme Listesi ---------------- */}
        <TabsContent value="yukleme" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiKart etiket="Hak sahibi kişi" deger={String(kpiKaynak.length)} alt={veri?.onayEngeli ? "Önizleme" : `${kpiOnayli} onaylı · ${kpiOneri} öneri`} />
            <KpiKart etiket="Yemek" deger={`${tl(kpiYemek)} ₺`} alt="Mağaza günlük × fiili gün; M/D sabit" />
            <KpiKart etiket="Yol" deger={`${tl(kpiYol)} ₺`} alt="min(günlük × gün, üst sınır)" />
            <KpiKart etiket="Mahsup edilen bakiye" deger={`−${tl(kpiMahsup)} ₺`} alt="Manuel girilen tek kalem" ton="yesil" />
            <KpiKart etiket="Yüklenecek tutar" deger={`${tl(kpiYuklenecek)} ₺`} alt="Toplam − mahsup" ton="uyari" />
          </div>

          <FiltreCubugu>
            {secici}
            {aktifGruplar.length > 0 && (
              <CokluSecim className="h-7 w-56 text-xs" deger={etkinGrupFiltre} degisti={setGrupFiltre}
                bos="Tüm lokasyon grupları" secenekler={grupSecenekleri} />
            )}
            <AramaIkonu yerTutucu="Ad, sicil, lokasyon ara..." deger={ara} degisti={setAra} />
            <div className="flex-1" />
            <Button size="sm" className="h-7 text-xs" disabled={saltOkunur || !islemIzni("multinet.onayla") || !veri || !!veri.onayEngeli || !onerilen.length} onClick={() => void onayla()}>
              <Check className="size-3.5" /> {veri?.onayEngeli ? "Onay verilemez" : "Seçilileri onayla"}
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={saltOkunur || !islemIzni("multinet.onayla") || !onayli.length} onClick={() => void geriAl()}>
              <Undo2 className="size-3.5" /> Onayı geri al
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={saltOkunur || !islemIzni("multinet.onayla") || !!veri?.onayEngeli || !onayli.length} onClick={() => void maliyeteAktar()}>
              <Landmark className="size-3.5" /> Maliyete aktar
            </Button>
          </FiltreCubugu>

          <BilgiSeridi>
            {veri?.onayEngeli ? (
              <div role="status" className="font-semibold text-amber-800 dark:text-amber-300">
                Önizleme · {veri.onayEngeli} Mağaza hesabına yalnızca bugüne kadarki fiili günler dahildir.
              </div>
            ) : veri && "Onaylanan tutarlar sabitlenir ve seçilen ayın bakiye defterine yazılır."}
            {onerilen.some((s) => s.ayIcindeAyrildi) && (
              <div>Ay içinde ayrılanlar hesap toplamına dahildir. Bu kişileri onay için ayrıca seçin.</div>
            )}
            {veri?.uyarilar.map((u) => <div key={u} className="mt-1 font-medium text-red-700 dark:text-red-400">{u}</div>)}
          </BilgiSeridi>

          <OrnekTablo
            baslik="Yükleme Listesi"
            basliklar={[
              { ad: "" },
              { ad: "Sicil" },
              { ad: "Personel" },
              ...(gosterim === "sgk" ? [{ ad: "SGK Şube" }, { ad: "Kadro Lokasyon" }] : [{ ad: "Kadro Lokasyon" }, { ad: "SGK Şube" }]),
              ...(aktifGruplar.length > 0 ? [{ ad: "Lokasyon Grubu" }] : []),
              { ad: "Grup" },
              { ad: "Fiili Gün", sag: true },
              { ad: "Yemek (₺)", sag: true },
              { ad: "Yol (₺)", sag: true },
              { ad: "Toplam (₺)", sag: true },
              { ad: "Mahsup (₺)", sag: true },
              { ad: "Yüklenecek (₺)", sag: true },
              { ad: "Durum" },
            ]}
            altBilgi={
              <>
                <span>{satirlar.length} kişi{veri && !veri.onayEngeli && ` · ${secili.size} seçili · Onaylanacak ${tl(seciliTutar)} ₺`}</span>
                <span>Toplam yüklenecek: <b className="tabular text-foreground">{tl(kpiYuklenecek)} ₺</b></span>
              </>
            }
          >
            {satirlar.map((r) => (
              <tr key={r.personelId} className="hover:bg-accent/40">
                <td className="px-3 py-2">
                  <input type="checkbox" disabled={!!veri?.onayEngeli && r.durum === "ONERI"} checked={secili.has(r.personelId)} onChange={() => secimDegis(r.personelId)} aria-label={`${r.ad} seç`} />
                </td>
                <td className="px-3 py-2 tabular text-muted-foreground">{r.sicilNo ?? "—"}</td>
                <td className="px-3 py-2">
                  <div className="font-medium">{r.ad}</div>
                  {r.uyarilar.map((u) => <div key={u} className="text-[11px] text-red-700 dark:text-red-400">{u}</div>)}
                </td>
                {(gosterim === "sgk" ? ["sube", "lok"] : ["lok", "sube"]).map((k) => (
                  <td key={k} className="px-3 py-2 whitespace-nowrap">
                    {k === "sube"
                      ? (r.subeKod ?? <span className="text-muted-foreground">—</span>)
                      : (r.lokasyonKod ? `${r.lokasyonKod} ${r.lokasyonAd ?? ""}` : <span className="text-muted-foreground">—</span>)}
                  </td>
                ))}
                {aktifGruplar.length > 0 && (
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                    {(r.lokasyonId != null && lokasyonGrupAdi.get(r.lokasyonId)) || "—"}
                  </td>
                )}
                <td className="px-3 py-2 text-muted-foreground">{GRUP_AD[r.grup]}</td>
                <td className="px-3 py-2 text-right tabular">{r.grup === "MAGAZA" ? (r.fiiliGun ?? "—") : "Takvim"}</td>
                <td className="px-3 py-2 text-right tabular">{tl(r.yemekKurus)}</td>
                <td className="px-3 py-2 text-right tabular">
                  {r.yolKurus ? (
                    <>
                      {tl(r.yolKurus)}
                      <div className="text-[10px] text-muted-foreground">{BOLGE_AD[r.yolBolge] ?? r.yolBolge} · {r.yolGun} gün</div>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular">{tl(r.toplamKurus)}</td>
                <td className={cn("px-3 py-2 text-right tabular", r.mahsupKurus ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                  <button
                    type="button"
                    disabled={saltOkunur || !islemIzni("multinet.yaz") || !!veri?.onayEngeli || r.durum === "ONAYLI"}
                    onClick={() => setMahsup(r)}
                    className="rounded px-1 hover:bg-accent disabled:pointer-events-none"
                    title={r.durum === "ONAYLI" ? "Onaylı yüklemenin mahsubu değişmez" : veri?.onayEngeli ?? "Mahsup bakiyesini düzenle"}
                  >
                    {r.mahsupKurus ? `−${tl(r.mahsupKurus)}` : "—"}
                  </button>
                </td>
                <td className="px-3 py-2 text-right tabular font-semibold">{tl(r.yuklenecekKurus)}</td>
                <td className="px-3 py-2">
                  <DurumRozeti ton={r.durum === "ONAYLI" ? "yesil" : "uyari"}>{r.durum === "ONAYLI" ? "Onaylı" : veri?.onayEngeli ? "Önizleme" : "Öneri"}</DurumRozeti>
                </td>
              </tr>
            ))}
          </OrnekTablo>
          {mahsup && firma && (
            <MahsupPenceresi
              satir={mahsup}
              kapat={() => setMahsup(null)}
              kaydet={async (kurus) => {
                try {
                  await window.api["yemek:mahsup"](firma.id, mahsup.personelId, yil, ay, kurus);
                  setMahsup(null);
                  yenile();
                } catch (e) {
                  toast.error(hataMesaji(e));
                }
              }}
            />
          )}
        </TabsContent>

        {/* ---------------- Bakiye Defteri ---------------- */}
        <TabsContent value="defter" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>
            Kartta muhasebeden yüklenen benzin tutarları da durduğu için kartın toplam bakiyesi izlenemez. Yalnız şirketin kendi yüklediği yemek/yol bakiyesi
            kişi bazlı defterde tutulur; harcama sırası bilinmediğinden kalan tutar tahminidir.{web ? "" : " Kart numarası saklanmaz."} Defter, onaylanan yüklemeden oluşur.
          </BilgiSeridi>
          <OrnekTablo
            baslik={donem ? `Bakiye Defteri ${yil}` : "Bakiye Defteri"}
            basliklar={[
              { ad: "Sicil" },
              { ad: "Personel" },
              { ad: "Dönem" },
              { ad: "Yüklenen (₺)", sag: true },
              { ad: "Mahsup (₺)", sag: true },
              { ad: "Geri Çekim (₺)", sag: true },
              { ad: "Kaynak" },
            ]}
            altBilgi={<span>{defter.length} hareket · defter yükleme esaslıdır</span>}
          >
            {defter.map((d) => (
              <tr key={`${d.personelId}-${d.ay}-${d.kaynak}`} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{d.sicilNo ?? "—"}</td>
                <td className="px-3 py-2 font-medium">{d.ad}</td>
                <td className="px-3 py-2">{AY_ADI[d.ay - 1]} {d.yil}</td>
                <td className="px-3 py-2 text-right tabular">{tl(d.yuklenenKurus)}</td>
                <td className="px-3 py-2 text-right tabular text-muted-foreground">{d.mahsupKurus ? `−${tl(d.mahsupKurus)}` : "—"}</td>
                <td className="px-3 py-2 text-right tabular text-muted-foreground">{d.geriCekimKurus ? `+${tl(d.geriCekimKurus)}` : "—"}</td>
                <td className="px-3 py-2"><DurumRozeti ton={d.kaynak === "YUKLEME" ? "yesil" : "uyari"}>{KAYNAK_AD[d.kaynak] ?? d.kaynak}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        {/* ---------------- Ayrılış Uzlaştırma (statik önizleme) ---------------- */}
        <TabsContent value="ayrilis" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          {web && donem ? <AyrilisUzlastirma firmaId={firma.id} yil={yil} ay={ay} saltOkunur={saltOkunur} /> : (<>
          <BilgiSeridi>
            <b>Önizleme (örnek veri; veritabanı bağlantısı yok).</b> Merkez/Depo'dan erken ayrılışta hak edilmeyen tutar = kalan takvim günü / ayın takvim günü × 10.000 ₺.
            Önce kartta harcanmamış kısım geri çekilir (şirketin Multinet bakiyesine eklenir). Fazla harcama varsa maaş hak edişi yeterliyse maaştan kesilir; yetmezse açık
            kalır, 196 Avans'a personel adına muhasebede işlenir ve kesinti yapılınca kapanır. Modül muhasebe kaydı üretmez, durumu gösterir; personelle dava yoktur.
            Bu sekme gerçek veriye yalnız sunucu sürümünde bağlıdır (kesinti bordroya "MULTİNET KESİNTİSİ" adıyla yazılır).
          </BilgiSeridi>
          <OrnekTablo
            basliklar={[
              { ad: "Sicil" },
              { ad: "Personel" },
              { ad: "Lokasyon" },
              { ad: "Çıkış / Ay günü", sag: true },
              { ad: "Hak Edilmeyen (₺)", sag: true },
              { ad: "Kartta Kalan (₺)", sag: true },
              { ad: "Geri Çekim (₺)", sag: true },
              { ad: "Fazla Harcama (₺)", sag: true },
              { ad: "Maaştan Kesinti (₺)", sag: true },
              { ad: "Açık / 196 (₺)", sag: true },
              { ad: "Durum" },
            ]}
            altBilgi={<span>Kartta kalan tutar kullanıcı girişidir; örnek veriler sentetiktir</span>}
          >
            {AYRILIS_SONUC.map((r) => {
              const d = ayrilisDurum(r);
              return (
                <tr key={r.sicil} className="hover:bg-accent/40">
                  <td className="px-3 py-2 tabular text-muted-foreground">{r.sicil}</td>
                  <td className="px-3 py-2 font-medium">{r.ad}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{r.lokasyon}</td>
                  <td className="px-3 py-2 text-right tabular">
                    {r.cikisGunu} / {r.aySayisi} <span className="text-[10px] text-muted-foreground">({r.kalanGun} gün kalan)</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular">{tl(r.hakEdilmeyen)}</td>
                  <td className="px-3 py-2 text-right tabular text-muted-foreground">{tl(r.kartKalan)}</td>
                  <td className="px-3 py-2 text-right tabular text-emerald-700 dark:text-emerald-400">{r.geriCekim ? `+${tl(r.geriCekim)}` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular">{r.fark ? tl(r.fark) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular">{r.kesinti ? tl(r.kesinti) : "—"}</td>
                  <td className={cn("px-3 py-2 text-right tabular", r.acik ? "font-semibold text-red-700 dark:text-red-400" : "text-muted-foreground")}>{r.acik ? tl(r.acik) : "—"}</td>
                  <td className="px-3 py-2"><DurumRozeti ton={d.ton}>{d.ad}</DurumRozeti></td>
                </tr>
              );
            })}
          </OrnekTablo>
          </>)}
        </TabsContent>

        {/* ---------------- Tarife & Yol ---------------- */}
        <TabsContent value="tarife" className="grid gap-3 overflow-auto md:grid-cols-2 data-[state=inactive]:hidden">
          <Card className="py-4">
            <CardHeader className="px-4 pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                Yemek Tarifesi (tarihli)
                {web && <Button size="sm" variant="outline" className="h-7 text-xs" disabled={saltOkunur || !islemIzni("multinet.onayla")} onClick={() => setTarifeAcik(true)}><Plus className="size-3.5" /> Yeni tarife</Button>}
              </CardTitle>
              <CardDescription className="text-xs">Yemek ve yol ayrı kalemlerdir. Yeni tarife yalnız geçerlilik tarihinden sonraki dönemlere uygulanır.</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <table className="w-full text-xs">
                <thead className="border-b text-left text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2">Grup</th>
                    <th className="py-2">Geçerlilik</th>
                    <th className="py-2 text-right">Tutar</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {yemekTarifeleri.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2">
                        <div className="font-medium">{GRUP_AD[t.grup] ?? t.grup}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {t.aciklama === "Mağaza: önceki ayın fiili günü × günlük" ? "Seçilen ayın fiili günleri × günlük tarife" : t.aciklama}
                        </div>
                      </td>
                      <td className="py-2 tabular">{trTarih(t.gecerlilikBas)} – ∞</td>
                      <td className="py-2 text-right tabular">{t.sabitKurus != null ? `Net ${tl(t.sabitKurus)} ₺ sabit` : `${tl(t.gunlukKurus)} ₺ × gün`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Merkez/Depo'da yıllık izin kullanımında ödeme yine 10.000 ₺; raporda kesinti yapılmaz. Kesinti yalnız erken ayrılışta oluşur.
              </p>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardHeader className="px-4 pb-2">
              <CardTitle className="text-sm">Yol Ücreti Tarifesi (bölgeye göre)</CardTitle>
              <CardDescription className="text-xs">Parametrik ve dönemsel; yol = min(günlük × gün, aylık üst sınır). Bölge, lokasyonun ilinden bulunur.</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <table className="w-full text-xs">
                <thead className="border-b text-left text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2">Bölge</th>
                    <th className="py-2 text-right">Günlük (₺)</th>
                    <th className="py-2 text-right">Üst sınır (₺/ay)</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {yolTarifeleri.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2">
                        <div className="font-medium">{BOLGE_AD[t.bolge] ?? t.bolge}</div>
                        <div className="text-[10px] text-muted-foreground">{trTarih(t.gecerlilikBas)} – ∞{t.aciklama ? ` · ${t.aciklama}` : ""}</div>
                        {t.tamAyGun && <div className="text-[10px] text-muted-foreground">{t.tamAyGun} gün ve üstünde üst sınırın tamamı</div>}
                        {t.kapsam && <div className="text-[10px] text-muted-foreground">Yalnız: {t.kapsam}</div>}
                      </td>
                      <td className="py-2 text-right tabular">{tl(t.gunlukKurus)}</td>
                      <td className="py-2 text-right tabular">{t.ustSinirKurus != null ? tl(t.ustSinirKurus) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-muted-foreground">Merkez/Depo'da yol, yemeğe ek kalem olarak bazı personele verilebilir (şimdilik Ek Yüklemeler'den girilir).</p>
            </CardContent>
          </Card>

          <Card className="py-4 md:col-span-2">
            <CardHeader className="px-4 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <HelpCircle className="size-4 text-amber-600" /> Kalan AÇIK
              </CardTitle>
              <CardDescription className="text-xs">Planlama taslağı bölüm 12; kullanıcı yanıtlayınca ekran buna göre kesinleşir.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 px-4 text-xs">
              {[
                "Hafta sonu yüklemesi: günlük 454 ₺ kesin mi, kaç saat çalışana verilir?",
                "Raporlu günlerin tamamlanması hangi kurala göre yapılır?",
                "Merkez/Depo'da yol kime ve ne zaman verilir? Şimdilik Ek Yüklemeler'den girilir.",
                "Fatura iskonto oranı nereden alınır? Örnek bir fatura Excel'i gerekiyor.",
                "Mayıs'taki iki ayrı ödeme (31.05 ve 05.06) neden iki siparişti?",
              ].map((m) => (
                <div key={m} className="rounded-lg border px-3 py-2">{m}</div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      {tarifeAcik && <TarifePenceresi bul={gecerliTarife} kapat={() => setTarifeAcik(false)} kaydedildi={() => { setTarifeAcik(false); setTarifeSurum((n) => n + 1); yenile(); }} />}
    </div>
  );
}
