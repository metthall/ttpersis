/**
 * PDKS İçe Aktar: Aylık Puantaj ve Passgage Dökümü olarak ayrılmış şablon indirme, sütun eşleştirme kontrolü,
 * önizleme ve kişi eşleştirme ekranı (yazmadan önce otomatik yedek).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowRight, CalendarClock, CalendarRange, Download, ListOrdered, Loader2, Undo2, Upload,
} from "lucide-react";
import { pdksAlanlari, pdksOtomatikEslestir, pdksZorunluEksikler } from "@bordro/db/pdks-alanlar";
import type {
  Lokasyon, LokasyonKaynak, PdksAktarim, PdksAlanEslesme, PdksBicim, PdksDosyaOzeti, PdksEslesme,
  PdksExcelDosyaOzeti, PdksOnizleme, PdksSablon, Personel,
} from "../../../shared/api";
import { LokasyonEslesmeSecici } from "@/components/LokasyonEslesmeSecici";
import { Onay } from "@/components/Onay";
import { PdksEslesmeTablosu, PdksSablonCubugu, pdksSablonCikar, pdksSablonUygula } from "@/components/PdksEslesmeTablosu";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim, type Secenek } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

type Kisi = PdksOnizleme["kisiler"][number];
/** Satır anahtarı: "Tüm firmalar" aktarımında aynı sicil iki firmada olabilir. */
const anahtari = (k: Kisi) => k.anahtar ?? k.sicil;
const NEDEN: Record<"YOK" | "BELİRSİZ", string> = { YOK: "Kartı bulunamadı", BELİRSİZ: "Birden çok aday" };
/** Tek dosyadan yapılan aktarım firma başına bir kayıttır; listede birlikte gösterilir ve birlikte geri alınır. */
interface AktarimGrubu extends PdksAktarim { idler: number[]; firmaIdler: number[] }
function aktarimGrupla(l: PdksAktarim[]): AktarimGrubu[] {
  const m = new Map<string, AktarimGrubu>();
  for (const a of l) {
    const k = [a.zaman, a.dosya, a.sayfa, a.kullanici].join("|"), g = m.get(k);
    if (!g) { m.set(k, { ...a, idler: [a.id], firmaIdler: [a.firma_id] }); continue; }
    g.idler.push(a.id); g.firmaIdler.push(a.firma_id);
    g.yeni += a.yeni; g.degisen += a.degisen; g.ayni += a.ayni;
    if (a.ilk_tarih < g.ilk_tarih) g.ilk_tarih = a.ilk_tarih;
    if (a.son_tarih > g.son_tarih) g.son_tarih = a.son_tarih;
  }
  return [...m.values()];
}
const BICIM_ADI: Record<PdksBicim, string> = { AYLIK: "Aylık Puantaj", LISTE: "Passgage Dökümü" };
const adAnahtari = (s: string) => s.toLocaleLowerCase("tr-TR").split(/\s+/).filter(Boolean).join(" ");
const ayniAd = (a: string, b = "") => adAnahtari(a) === adAnahtari(b);

export default function PdksAktarimSayfasi() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git } = useCalisma();
  const firmaId = firma?.id ?? null; // null = Tüm firmalar: kişiler kendi firmasına dağıtılır
  const hazir = !!firma || firmalar.length > 0;
  const [bicim, setBicim] = useState<PdksBicim>("AYLIK");
  const [yol, setYol] = useState<string | null>(null);
  const [dosya, setDosya] = useState<PdksExcelDosyaOzeti | null>(null);
  const [baslikSatiri, setBaslikSatiri] = useState("1");
  const [eslesme, setEslesme] = useState<PdksEslesme>({});
  const [oneri, setOneri] = useState<PdksEslesme>({});
  const [sekme, setSekme] = useState("eslestirme");
  const [okunan, setOkunan] = useState<PdksDosyaOzeti | null>(null);
  const [onizleme, setOnizleme] = useState<PdksOnizleme | null>(null);
  const [kisiEslesme, setKisiEslesme] = useState<Record<string, number | null>>({});
  const [secili, setSecili] = useState<string | null>(null);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [ortakLokasyonlar, setOrtakLokasyonlar] = useState<Lokasyon[]>([]);
  const [lokasyonListesi, setLokasyonListesi] = useState<Secenek[]>([]);
  const [lokasyonKaynaklari, setLokasyonKaynaklari] = useState<LokasyonKaynak[]>([]);
  const [lokasyonKaynakId, setLokasyonKaynakId] = useState<number | null>(null);
  const [hizliLokSecim, setHizliLokSecim] = useState<Record<string, string>>({});
  const [seciliOneriler, setSeciliOneriler] = useState<Set<string>>(new Set());
  const [gecmis, setGecmis] = useState<PdksAktarim[]>([]);
  const [sablonlar, setSablonlar] = useState<PdksSablon[]>([]);
  const [sablonAdi, setSablonAdi] = useState("");
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [onizleniyor, setOnizleniyor] = useState(false);
  const [geriAlinacak, setGeriAlinacak] = useState<AktarimGrubu | null>(null);
  const istekNo = useRef(0);

  const yukle = useCallback(async () => {
    if (!hazir) return;
    const [p, g, lok, sab, kaynaklar] = await Promise.all([
      window.api["kayit:liste"]("personel", firmaId ? { firma_id: firmaId } : {}, ["soyad", "ad"]),
      window.api["pdks:aktarimlar"](firmaId),
      window.api["kayit:liste"]("lokasyon", {}, ["kod"]),
      window.api["pdks:eslesmeler"](),
      window.api["lokasyon:kaynakListe"](),
    ]);
    setPersoneller(p);
    setGecmis(g);
    setOrtakLokasyonlar(lok);
    setLokasyonListesi(lok.map((l) => ({ deger: l.kod, etiket: `${l.kod} — ${l.ad}` })));
    setSablonlar(sab);
    setLokasyonKaynaklari(kaynaklar);
  }, [hazir, firmaId]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  useEffect(() => {
    setYol(null);
    setDosya(null);
    setOkunan(null);
    setOnizleme(null);
    setSecili(null);
    setEslesme({});
    setOneri({});
  }, [firma]);

  const alanlar = useMemo(() => pdksAlanlari(bicim), [bicim]);
  const bicimSablonlari = useMemo(() => sablonlar.filter((s) => s.bicim === bicim), [sablonlar, bicim]);
  const zorunluEksikler = useMemo(
    () => (dosya ? pdksZorunluEksikler(bicim, eslesme, lokasyonKaynakId !== null) : []),
    [dosya, bicim, eslesme, lokasyonKaynakId],
  );

  const calis = async (ad: string, is: () => Promise<void>) => {
    setMesgul(ad);
    try {
      await is();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(null);
    }
  };

  const oneriUygula = useCallback((hedefBicim: PdksBicim, d: PdksExcelDosyaOzeti) => {
    const o = pdksOtomatikEslestir(hedefBicim, d.basliklar, d.gunGruplari);
    setOneri(o);
    setEslesme(o);
  }, []);

  const dosyaOku = async (
    hedef: string,
    opts?: { sayfa?: string; baslikSatiri?: number; hedefBicim?: PdksBicim; esle?: (d: PdksExcelDosyaOzeti, b: PdksBicim) => PdksEslesme },
  ) => calis("Dosya okunuyor…", async () => {
    const istenenBicim = opts?.hedefBicim ?? bicim;
    const d = await window.api["pdks:dosyaOku"](hedef, opts?.sayfa, opts?.baslikSatiri, istenenBicim);
    let etkinBicim = istenenBicim;
    if (!opts?.sayfa && !opts?.hedefBicim) {
      const istenenVar = d.sayfalar.some((s) => s.bicim === istenenBicim);
      const diger: PdksBicim = istenenBicim === "AYLIK" ? "LISTE" : "AYLIK";
      const digerVar = d.sayfalar.some((s) => s.bicim === diger);
      if (!istenenVar && digerVar) {
        etkinBicim = diger;
        setBicim(diger);
        toast.info(`Dosyada ${BICIM_ADI[diger]} biçimi algılandı; aktarım türü otomatik değiştirildi.`);
      }
    }
    setYol(hedef);
    setDosya(d);
    setBaslikSatiri(String(d.baslikSatiri));
    setOkunan(null);
    setOnizleme(null);
    setSecili(null);
    const oto = pdksOtomatikEslestir(etkinBicim, d.basliklar, d.gunGruplari);
    setOneri(oto);
    setEslesme(opts?.esle ? opts.esle(d, etkinBicim) : oto);
    setSekme("eslestirme");
  });

  useBekleyenDosya("pdks", dosyaOku);
  const dosyaSec = async () => {
    const d = await window.api["dosya:excelSec"]();
    if (d) await dosyaOku(d);
  };

  const sablonIndir = async (hedefBicim: PdksBicim) => {
    try {
      const kayitYolu = await window.api["pdks:sablonBos"](hedefBicim);
      if (kayitYolu) toast.success(`${BICIM_ADI[hedefBicim]} şablonu kaydedildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const bicimDegistir = (yeni: PdksBicim) => {
    if (yeni === bicim) return;
    setBicim(yeni);
    setSablonAdi("");
    setOkunan(null);
    setOnizleme(null);
    setSecili(null);
    if (dosya) {
      oneriUygula(yeni, dosya);
      setSekme("eslestirme");
    }
  };

  const onizlemeGetir = useCallback(async () => {
    if (!hazir || !yol || !dosya || zorunluEksikler.length) return;
    const no = ++istekNo.current;
    setOnizleniyor(true);
    try {
      const d = await window.api["pdks:oku"](yol, dosya.sayfa, {
        bicim,
        baslikSatiri: dosya.baslikSatiri,
        eslesme,
        lokasyonKaynakId,
      });
      if (no !== istekNo.current) return;
      const o = await window.api["pdks:onizle"](firmaId, d.anahtar);
      if (no !== istekNo.current) return;
      setOkunan(d);
      setOnizleme(o);
      setKisiEslesme(Object.fromEntries(o.kisiler.map((k) => [anahtari(k), k.personelId])));
      setSeciliOneriler(new Set(o.kadroOnerileri.map((x) => `${x.personelId}|${x.donem}`)));
      setSecili(null);
    } catch (e) {
      if (no === istekNo.current) {
        setOkunan(null);
        setOnizleme(null);
        toast.error(hataMesaji(e));
      }
    } finally {
      if (no === istekNo.current) setOnizleniyor(false);
    }
  }, [hazir, firmaId, yol, dosya, bicim, eslesme, lokasyonKaynakId, zorunluEksikler.length]);

  useEffect(() => {
    istekNo.current++;
    setOkunan(null);
    setOnizleme(null);
    if (!hazir || !yol || !dosya || zorunluEksikler.length) return;
    const z = setTimeout(() => void onizlemeGetir(), 300);
    return () => clearTimeout(z);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hazir, firmaId, yol, dosya, bicim, eslesme, lokasyonKaynakId, zorunluEksikler.length]);

  const alanDegistir = (alan: string, deger: PdksAlanEslesme | null) => {
    setEslesme((onceki) => {
      const yeni = { ...onceki };
      if (deger === null) delete yeni[alan];
      else yeni[alan] = deger;
      return yeni;
    });
  };

  const sablonUygula = async (ad: string) => {
    const s = bicimSablonlari.find((x) => x.ad === ad);
    if (!s || !dosya) return;
    setSablonAdi(s.ad);
    const uygula = (d: PdksExcelDosyaOzeti) => {
      const { eslesme: e, eksik } = pdksSablonUygula(s, d.basliklar, d.gunGruplari);
      if (eksik.length) toast.warning(`Şablondaki bazı sütunlar dosyada yok: ${eksik.join(", ")}`);
      else toast.success(`"${s.ad}" şablonu uygulandı`);
      return e;
    };
    if (s.baslikSatiri && s.baslikSatiri !== dosya.baslikSatiri && yol) {
      await dosyaOku(yol, { sayfa: dosya.sayfa, baslikSatiri: s.baslikSatiri, hedefBicim: bicim, esle: (d) => uygula(d) });
    } else {
      setEslesme(uygula(dosya));
    }
  };

  const sablonKaydet = async () => {
    if (!dosya || !sablonAdi.trim()) return;
    const ad = sablonAdi.trim();
    try {
      await window.api["pdks:eslesmeKaydet"]({
        ad,
        bicim,
        baslikSatiri: dosya.baslikSatiri,
        eslesme: pdksSablonCikar(eslesme, dosya.basliklar),
      });
      setSablonlar(await window.api["pdks:eslesmeler"]());
      toast.success(`"${ad}" şablonu kaydedildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sablonSil = async () => {
    if (!sablonAdi.trim()) return;
    const ad = sablonAdi.trim();
    try {
      await window.api["pdks:eslesmeSil"](bicim, ad);
      setSablonlar(await window.api["pdks:eslesmeler"]());
      setSablonAdi("");
      toast.success(`"${ad}" şablonu silindi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const aktar = () => calis("Yazılıyor…", async () => {
    if (!okunan) return;
    const r = await window.api["pdks:uygula"](firmaId, okunan.anahtar, kisiEslesme);
    const uyariNot = r.eslesmeyenLokasyonSayisi ? `, ${r.eslesmeyenLokasyonSayisi} eşleşmeyen lokasyon kodu` : "";
    const oneriNot = r.kadroOnerileri?.length ? `, ${r.kadroOnerileri.length} kadro taşıma önerisi` : "";
    const kadroNot = r.lokasyonDegisen ? `, ${r.lokasyonDegisen} kadro güncellendi` : "";
    const firmaNot = r.firmaSayisi ? `${r.firmaSayisi} firmaya ` : "";
    toast.success(`${firmaNot}${r.yeni} yeni, ${r.degisen} değişen gün yazıldı (${r.kisi} kişi, ${r.eslesen} eşleşmiş${kadroNot}${uyariNot}${oneriNot})`);
    if (r.yazilmayanKisi) toast.warning(`${r.yazilmayanKisi} kişinin firması belli olmadığı için günleri yazılmadı.`);
    const [p, g, o] = await Promise.all([
      window.api["kayit:liste"]("personel", firmaId ? { firma_id: firmaId } : {}, ["soyad", "ad"]),
      window.api["pdks:aktarimlar"](firmaId),
      window.api["pdks:onizle"](firmaId, okunan.anahtar),
    ]);
    setPersoneller(p);
    setGecmis(g);
    setOnizleme(o);
    setKisiEslesme(Object.fromEntries(o.kisiler.map((k) => [anahtari(k), k.personelId])));
    setSeciliOneriler(new Set(o.kadroOnerileri.map((x) => `${x.personelId}|${x.donem}`)));
  });

  const eksikLokasyonlariOlustur = () => calis("Lokasyonlar oluşturuluyor…", async () => {
    if (!onizleme?.eslesmeyenLokasyonlar.length) return;
    let eklenen = 0;
    for (const e of onizleme.eslesmeyenLokasyonlar) {
      const hedef = firmaId ?? e.firmaId;
      if (e.kaynak === "AD" || !hedef) continue;
      await window.api["kayit:ekle"]("lokasyon", {
        firma_id: hedef,
        kod: e.kod.trim().toLocaleUpperCase("tr-TR"),
        ad: e.ad?.trim() || e.kod.trim(),
      });
      eklenen++;
    }
    toast.success(`${eklenen} eksik lokasyon kodu ortak kataloğa eklendi`);
    await yukle();
    if (okunan) {
      const o = await window.api["pdks:onizle"](firmaId, okunan.anahtar);
      setOnizleme(o);
      setSeciliOneriler(new Set(o.kadroOnerileri.map((x) => `${x.personelId}|${x.donem}`)));
    }
  });

  const hariciIsimEslestir = (hariciAd: string) => calis("Eşleştirme kaydediliyor…", async () => {
    if (!lokasyonKaynakId) return;
    const lokId = Number(hizliLokSecim[hariciAd] || 0);
    if (!lokId) return;
    await window.api["lokasyon:eslesmeHucreKaydet"](lokasyonKaynakId, lokId, hariciAd, true); // aynı lokasyona birden çok ad bağlanabilir
    toast.success(`"${hariciAd}" eşleştirme tablosuna kaydedildi`);
    if (okunan) {
      const o = await window.api["pdks:onizle"](firmaId, okunan.anahtar);
      setOnizleme(o);
      setSeciliOneriler(new Set(o.kadroOnerileri.map((x) => `${x.personelId}|${x.donem}`)));
    }
  });

  const seciliKadrolariTasi = () => calis("Kadrolar taşınıyor…", async () => {
    if (!onizleme) return;
    const hedefler = onizleme.kadroOnerileri.filter((x) => seciliOneriler.has(`${x.personelId}|${x.donem}`));
    if (!hedefler.length) return;
    let tasinan = 0;
    for (const f of new Set(hedefler.map((x) => x.firmaId ?? firmaId))) {
      if (!f) continue;
      tasinan += (await window.api["pdks:kadroTasi"](
        f,
        hedefler.filter((x) => (x.firmaId ?? firmaId) === f).map((x) => ({
          personelId: x.personelId,
          lokasyonId: x.onerilenLokasyonId,
          tarih: bicim === "AYLIK" && onizleme.sonTarih.startsWith(x.donem) ? onizleme.sonTarih : x.ilkTarih,
          aciklama: `${x.donem} döneminde ${x.calisilanGun} gün fiili çalışma`,
        })),
      )).tasinan;
    }
    toast.success(`${tasinan} personelin norm kadro lokasyonu güncellendi`);
    setOnizleme({ ...onizleme, kadroOnerileri: onizleme.kadroOnerileri.filter(x => !hedefler.includes(x)) });
    setSeciliOneriler(new Set());
    setPersoneller(await window.api["kayit:liste"]("personel", firmaId ? { firma_id: firmaId } : {}, ["soyad", "ad"]));
  });

  const personelAdi = useMemo(() => new Map(personeller.map((p) => [p.id, `${p.ad} ${p.soyad}`])), [personeller]);
  const firmaKodlari = useMemo(() => new Map(firmalar.map((f) => [f.id, f.kod])), [firmalar]);
  const personelFirmasi = useMemo(() => new Map(personeller.map((p) => [p.id, firmaKodlari.get(p.firma_id) ?? ""])), [personeller, firmaKodlari]);
  const kartKadrolari = useMemo(() => {
    const adlar = new Map(ortakLokasyonlar.map(l => [l.id, `${l.kod} — ${l.ad}`]));
    return new Map(personeller.map(p => [p.id, p.lokasyon_id ? adlar.get(p.lokasyon_id) : null]));
  }, [personeller, ortakLokasyonlar]);
  const kolonlar = useMemo<ColDef<Kisi>[]>(() => [
    { headerName: "Firma", hide: !!firma, width: 130, valueGetter: (p) => personelFirmasi.get(kisiEslesme[anahtari(p.data!)] ?? 0) ?? p.data!.firmaKod ?? "Belli değil",
      cellClass: (p) => (p.value === "Belli değil" ? "text-red-700 dark:text-red-300" : "") },
    { field: "sicil", headerName: "Sicil", width: 90 },
    { field: "ad", headerName: "Dosyadaki ad", width: 220 },
    { headerName: "Karttaki kadro", hide: bicim !== "AYLIK", width: 210,
      valueGetter: p => kartKadrolari.get(kisiEslesme[anahtari(p.data!)] ?? 0) ?? "—" },
    { field: "lokasyon", headerName: bicim === "AYLIK" ? "Dosyadaki kadro" : "Lokasyon", width: 230 },
    { field: "gun", headerName: "Gün", width: 80, ...SAYI_KOLONU },
    {
      headerName: "Personel kartı", flex: 1, minWidth: 200,
      valueGetter: (p) => { const id = kisiEslesme[anahtari(p.data!)]; return id ? (personelAdi.get(id) ?? "") : "—"; },
    },
    {
      headerName: "Eşleşme", width: 150,
      valueGetter: (p) => {
        const k = p.data!, id = kisiEslesme[anahtari(k)] ?? null;
        if (k.kaynak === "KAYITLI") return "Kayıtlı";
        if (!id) return k.neden ? NEDEN[k.neden] : "Yok";
        if (id !== k.personelId) return "Elle seçildi";
        if (k.kaynak === "AD") return "Adla öneri";
        return ayniAd(k.ad, personelAdi.get(id)) ? "Sicille" : "Sicille, ad farklı";
      },
    },
  ], [kisiEslesme, personelAdi, personelFirmasi, bicim, kartKadrolari, firma]);

  const kisi = onizleme?.kisiler.find((k) => anahtari(k) === secili);
  const eslesen = onizleme ? onizleme.kisiler.filter((k) => kisiEslesme[anahtari(k)]).length : 0;
  const firmasiz = onizleme && !firma ? onizleme.kisiler.filter((k) => !k.firmaId && !kisiEslesme[anahtari(k)]) : [];
  const elleBulunanGun = onizleme && !firma ? onizleme.kisiler.reduce((t, k) => t + (!k.firmaId && kisiEslesme[anahtari(k)] ? k.gun : 0), 0) : 0;
  const yazilacak = onizleme ? onizleme.yeni + onizleme.degisen + elleBulunanGun : 0;
  const kadroYazilacak = onizleme && (onizleme.kadroDegisen > 0 || onizleme.kadroKaydiGerekli);
  const yeniEslesme = onizleme ? onizleme.kisiler.filter((k) => k.kaynak !== "KAYITLI" && kisiEslesme[anahtari(k)]).length : 0;
  const seciliLokasyonKaynakAdi = lokasyonKaynaklari.find((k) => k.id === lokasyonKaynakId)?.ad ?? null;

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      {/* Tür seçici: Aylık Puantaj vs Passgage Dökümü */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          {(["AYLIK", "LISTE"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => bicimDegistir(t)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                bicim === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t === "AYLIK" ? <CalendarRange className="size-4" /> : <ListOrdered className="size-4" />}
              {BICIM_ADI[t]}
            </button>
          ))}
        </div>

        <Button size="sm" onClick={() => void dosyaSec()} disabled={!!mesgul}><Upload /> Excel seç</Button>
        <Button size="sm" variant="outline" onClick={() => void sablonIndir(bicim)} disabled={!!mesgul}>
          <Download /> {bicim === "AYLIK" ? "Aylık Puantaj şablonu" : "Passgage şablonu"}
        </Button>

        {dosya && (
          <span className="text-sm text-muted-foreground">
            {dosya.dosya} ({dosya.satirSayisi} satır)
          </span>
        )}
        {(mesgul || onizleniyor) && (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {mesgul ?? "Önizleniyor…"}
          </span>
        )}
        <div className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => git("puantaj")}><CalendarClock /> Puantaj tablosu</Button>
      </div>

      {/* Dosya yüklüyse sayfa ve başlık satırı seçimi */}
      {dosya && yol && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">Sayfa:</span>
            {dosya.sayfalar.map((s) => (
              <button
                key={s.ad}
                disabled={!!mesgul}
                onClick={() => void dosyaOku(yol, { sayfa: s.ad, hedefBicim: s.bicim ?? bicim })}
                title={s.bicim ? BICIM_ADI[s.bicim] : "Özel / tanınmayan düzen"}
                className={cn(
                  "rounded-md border px-2.5 py-1",
                  s.ad === dosya.sayfa ? "bg-accent font-semibold text-primary" : "bg-card hover:bg-accent/60",
                )}
              >
                {s.ad}
                {s.bicim ? ` · ${s.bicim === "AYLIK" ? "Puantaj" : "Passgage"}` : ""}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            Başlık satırı:
            <Input
              className="h-7 w-16 text-xs"
              type="number"
              min={1}
              value={baslikSatiri}
              onChange={(e) => setBaslikSatiri(e.target.value)}
              onBlur={() => {
                const n = Number(baslikSatiri);
                if (Number.isInteger(n) && n >= 1 && n !== dosya.baslikSatiri) {
                  void dosyaOku(yol, { sayfa: dosya.sayfa, baslikSatiri: n, hedefBicim: bicim });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const n = Number(baslikSatiri);
                  if (Number.isInteger(n) && n >= 1 && n !== dosya.baslikSatiri) {
                    void dosyaOku(yol, { sayfa: dosya.sayfa, baslikSatiri: n, hedefBicim: bicim });
                  }
                }
              }}
            />
          </label>
        </div>
      )}

      {dosya ? (
        <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col gap-2">
          <TabsList className="w-fit">
            <TabsTrigger value="eslestirme">
              1. Sütun Eşleştirme
              {zorunluEksikler.length > 0 && (
                <Badge variant="outline" className="ml-1.5 border-red-300 bg-red-50 px-1.5 py-0 text-[10px] text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
                  {zorunluEksikler.length} eksik
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="onizleme" disabled={zorunluEksikler.length > 0}>
              2. Önizleme ve Kişi Eşleştirme
              {onizleme && ` (${onizleme.kisiler.length})`}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="eslestirme" className="flex min-h-0 flex-1 flex-col gap-2.5 data-[state=inactive]:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <PdksSablonCubugu
                sablonlar={bicimSablonlari}
                sablonAdi={sablonAdi}
                setSablonAdi={setSablonAdi}
                sablonUygula={sablonUygula}
                sablonKaydet={sablonKaydet}
                sablonSil={sablonSil}
                oneriyeSifirla={() => oneriUygula(bicim, dosya)}
                eslesmeVar={Object.keys(eslesme).length > 0}
                saltOkunur={saltOkunur}
              />
              <LokasyonEslesmeSecici
                kaynaklar={lokasyonKaynaklari}
                seciliId={lokasyonKaynakId}
                degisti={setLokasyonKaynakId}
                varsayilanAd="Puantaj"
              />
            </div>

            {dosya.algilananBicim && dosya.algilananBicim !== bicim && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="size-4 shrink-0" />
                <span>Bu sayfa <b>{BICIM_ADI[dosya.algilananBicim]}</b> biçiminde algılandı.</span>
                <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => bicimDegistir(dosya.algilananBicim!)}>
                  {BICIM_ADI[dosya.algilananBicim]} türüne geç
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {zorunluEksikler.length > 0 ? (
                <div className="flex items-center gap-1.5 text-xs text-red-700 dark:text-red-300">
                  <AlertTriangle className="size-4 shrink-0" />
                  Eksik zorunlu alanlar: <b>{zorunluEksikler.join(", ")}</b>
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">
                  Tüm zorunlu alanlar eşleşti. İsterseniz sütunları değiştirip kaydedebilir ya da önizlemeye geçebilirsiniz.
                </div>
              )}
              <Button size="sm" disabled={zorunluEksikler.length > 0} onClick={() => setSekme("onizleme")}>
                Önizlemeye geç <ArrowRight className="size-3.5" />
              </Button>
            </div>

            <PdksEslesmeTablosu
              alanlar={alanlar}
              dosya={dosya}
              eslesme={eslesme}
              oneri={oneri}
              degisti={alanDegistir}
              sabitListeler={{ lokasyon_kod: lokasyonListesi }}
              isimleEsle={lokasyonKaynakId !== null}
              lokasyonKaynakAdi={seciliLokasyonKaynakAdi}
            />
          </TabsContent>

          <TabsContent value="onizleme" className="flex min-h-0 flex-1 flex-col gap-2.5 data-[state=inactive]:hidden">
            {onizleme && okunan ? (
              <>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border bg-card px-4 py-3 text-sm" data-pdks-ozet>
                  <Badge variant="outline">{BICIM_ADI[bicim]}</Badge>
                  <span><span className="text-muted-foreground">Dönem </span>{tarihGoster(onizleme.ilkTarih)} – {tarihGoster(onizleme.sonTarih)}</span>
                  <span><span className="text-muted-foreground">Kişi </span>{onizleme.kisiler.length} ({eslesen} eşleşmiş)</span>
                  <span><span className="text-muted-foreground">Yeni gün </span>{onizleme.yeni}</span>
                  <span><span className="text-muted-foreground">Değişen </span>{onizleme.degisen}</span>
                  <span><span className="text-muted-foreground">Aynı </span>{onizleme.ayni}</span>
                  <div className="flex-1" />
                  <Button size="sm" onClick={() => void aktar()} disabled={saltOkunur || !!mesgul || onizleniyor || (!yazilacak && !yeniEslesme && !kadroYazilacak)}>
                    {yazilacak ? `${firma ? `${firma.kod} firmasına` : "Firmalarına"} aktar (${yazilacak} gün)` : kadroYazilacak ? "Kadro bilgilerini aktar" : yeniEslesme ? `${yeniEslesme} eşleşmeyi kaydet` : "Yazılacak değişiklik yok"}
                  </Button>
                </div>
                {!firma && !!onizleme.firmalar?.length && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs" data-pdks-firmalar>
                    <span className="text-muted-foreground">Dağılım:</span>
                    {onizleme.firmalar.map((f) => <Badge key={f.firmaId} variant="outline" className="font-normal"><b className="mr-1">{f.kod}</b>{f.kisi} kişi, {f.gun} gün</Badge>)}
                  </div>
                )}
                {firmasiz.length > 0 && (
                  <div className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="size-4 shrink-0" />
                    <span>{firmasiz.length} kişinin firması bulunamadı; bu kişilerin {firmasiz.reduce((t, k) => t + k.gun, 0)} günü yazılmaz. Satıra tıklayıp kartını seçin ya da kartını açıp dosyayı yeniden yükleyin. Diğerleri aktarılabilir.</span>
                  </div>
                )}
                {bicim === "AYLIK" && (
                  <div className="text-xs text-muted-foreground">
                    Aktarımda eşleşen Lokasyon sütunu personel kartını günceller. Günlük mağazalar ayrı tutulur.
                    <b className="ml-1">Öngörülen kadro değişikliği {onizleme.kadroDegisen}</b>
                    {!!onizleme.kadroEslesmeyen.length && (
                      <div className="mt-1 text-amber-700 dark:text-amber-400">Eşleşmeyen kadrolar için kart korunur — {onizleme.kadroEslesmeyen.join(", ")}</div>
                    )}
                  </div>
                )}
                {okunan.uyarilar.length > 0 && <div className="text-xs text-amber-700 dark:text-amber-400">{okunan.uyarilar.join(" ")}</div>}
                {onizleme.eslesmeyenLokasyonlar.length > 0 && (
                  <div className="max-h-44 shrink-0 space-y-1.5 overflow-auto rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="size-4 shrink-0" />
                        Eşleşmeyen lokasyonlar ({onizleme.eslesmeyenLokasyonlar.length})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => git("parametreler")}>
                          Parametreler → Lokasyonlar
                        </Button>
                        {!saltOkunur && onizleme.eslesmeyenLokasyonlar.some((e) => e.kaynak !== "AD") && (
                          <Button size="sm" className="h-6 px-2 text-xs" disabled={!!mesgul} onClick={() => void eksikLokasyonlariOlustur()}>
                            Eksik kodları oluştur
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1">
                      {onizleme.eslesmeyenLokasyonlar.map((e) => (
                        <div key={`${e.kaynak ?? "KOD"}:${e.kod}`} className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="border-red-300 bg-background/80 text-[11px] font-normal">
                            <b className="mr-1 font-mono">{e.kod}</b>
                            {e.kaynak === "AD" ? "(isim) · " : (e.ad && e.ad !== e.kod ? `${e.ad} · ` : "")}
                            {e.gun ? `${e.gun} gün` : "Kadro"} / {e.kisi} kişi
                          </Badge>
                          {!saltOkunur && e.kaynak === "AD" && lokasyonKaynakId !== null && (
                            <>
                              <div className="w-60">
                                <Secim
                                  deger={hizliLokSecim[e.kod] ?? null}
                                  degisti={(v) => setHizliLokSecim((p) => ({ ...p, [e.kod]: v ?? "" }))}
                                  secenekler={ortakLokasyonlar.map((l) => ({ deger: String(l.id), etiket: `${l.kod} — ${l.ad}` }))}
                                  yerTutucu="Ortak lokasyon seçin"
                                />
                              </div>
                              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={!!mesgul || !hizliLokSecim[e.kod]} onClick={() => void hariciIsimEslestir(e.kod)}>
                                Eşleştir
                              </Button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {onizleme.kadroOnerileri.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Kadro önerileri — başka lokasyonda 15 günden fazla çalışma ({onizleme.kadroOnerileri.length})
                        {kadroYazilacak && " · Önce aktarımı tamamlayın."}
                      </span>
                      {!saltOkunur && (
                        <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={!!mesgul || !!kadroYazilacak || seciliOneriler.size === 0} onClick={() => void seciliKadrolariTasi()}>
                          Seçili kadroları taşı ({seciliOneriler.size})
                        </Button>
                      )}
                    </div>
                    <div className="max-h-28 space-y-1 overflow-auto">
                      {onizleme.kadroOnerileri.map((o) => {
                        const key = `${o.personelId}|${o.donem}`;
                        return (
                          <label key={key} className="flex cursor-pointer items-center gap-2">
                            <Checkbox
                              disabled={saltOkunur}
                              checked={seciliOneriler.has(key)}
                              onCheckedChange={(c) => {
                                setSeciliOneriler((onceki) => {
                                  const s = new Set(onceki);
                                  if (c === true) s.add(key);
                                  else s.delete(key);
                                  return s;
                                });
                              }}
                            />
                            <span className="font-medium">{o.personelAd}</span>
                            <span className="text-muted-foreground">({o.donem}: {o.calisilanGun}/{o.toplamGun} gün)</span>
                            <span>{o.mevcutLokasyon ?? "Yok"} → <b>{o.onerilenLokasyon}</b></span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="text-xs text-muted-foreground">
                  {firma
                    ? "Dosyadaki herkes seçili firmaya yazılır; kartla eşleşmeyenler de saklanır ve sonradan eşleştirilebilir."
                    : "Herkes kendi firmasına yazılır. Ay içinde firma değiştiren kişinin her günü o gün çalıştığı firmaya gider."} Eşleştirmeyi değiştirmek için satıra tıklayın.
                </div>
                <VeriTablosu<Kisi>
                  baslik="PDKS Aktarım Önizleme"
                  aramaYerTutucu="Sicil, ad, lokasyon ara…"
                  rowData={onizleme.kisiler}
                  columnDefs={kolonlar}
                  defaultColDef={{ sortable: true, filter: true, resizable: true }}
                  getRowId={(p) => anahtari(p.data)}
                  onRowClicked={(e) => setSecili(anahtari(e.data!))}
                />
                {kisi && (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
                    <span className="font-semibold">{kisi.sicil} · {kisi.ad}</span>
                    <div className="flex-1" />
                    {kisi.kaynak === "KAYITLI" ? (
                      <span className="text-muted-foreground">Kayıtlı eşleşme Puantaj tablosundan değiştirilir.</span>
                    ) : (
                      <>
                        <div className="w-72">
                          <PersonelSecici
                            personeller={personeller}
                            firmaKodlari={firma ? undefined : firmaKodlari}
                            deger={kisiEslesme[anahtari(kisi)] ?? null}
                            degisti={(id) => setKisiEslesme({ ...kisiEslesme, [anahtari(kisi)]: id })}
                          />
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => setKisiEslesme({ ...kisiEslesme, [anahtari(kisi)]: null })}>Eşleştirme yok</Button>
                      </>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center rounded-lg border text-sm text-muted-foreground">
                {onizleniyor ? "Dosya eşleştirmeye göre okunuyor…" : "Önizleme hazır değil. Sütun eşleştirmesini kontrol edin."}
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
          <div className="grid gap-3 md:grid-cols-2">
            <div className={cn("flex flex-col gap-2 rounded-xl border bg-card p-4", bicim === "AYLIK" && "border-primary/50")}>
              <div className="flex items-center gap-2 font-semibold">
                <CalendarRange className="size-4 text-primary" /> Aylık Puantaj
              </div>
              <p className="text-xs text-muted-foreground">
                Kişi başına tek satır; 1–31. günler için GİRİŞ, ÇIKIŞ, MAĞAZA ve TARİH sütun bloklarını içerir.
                Tarih sütunu yoksa eşleştirmede dönem (YYYY-AA) sabit girilebilir.
              </p>
              <div className="mt-1 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void sablonIndir("AYLIK")}>
                  <Download className="size-3.5" /> Boş şablon indir
                </Button>
                <Button size="sm" variant={bicim === "AYLIK" ? "default" : "ghost"} onClick={() => { setBicim("AYLIK"); void dosyaSec(); }}>
                  <Upload className="size-3.5" /> Aylık puantaj seç
                </Button>
              </div>
            </div>

            <div className={cn("flex flex-col gap-2 rounded-xl border bg-card p-4", bicim === "LISTE" && "border-primary/50")}>
              <div className="flex items-center gap-2 font-semibold">
                <ListOrdered className="size-4 text-primary" /> Passgage Dökümü
              </div>
              <p className="text-xs text-muted-foreground">
                Kişi-gün başına bir satır; Tarih, Sicil No, Giriş/Çıkış Saati ve İzin Türü / İzin Tipi sütunlarını içerir.
                Farklı sütun adları eşleştirme adımından ayarlanabilir.
              </p>
              <div className="mt-1 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void sablonIndir("LISTE")}>
                  <Download className="size-3.5" /> Boş şablon indir
                </Button>
                <Button size="sm" variant={bicim === "LISTE" ? "default" : "ghost"} onClick={() => { setBicim("LISTE"); void dosyaSec(); }}>
                  <Upload className="size-3.5" /> Passgage dökümü seç
                </Button>
              </div>
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold">Önceki aktarımlar</h2>
            {gecmis.length === 0 && <p className="text-sm text-muted-foreground">{firma ? "Bu firmaya henüz puantaj aktarılmadı." : "Henüz puantaj aktarılmadı."}</p>}
            <div className="flex flex-col gap-1.5">
              {aktarimGrupla(gecmis).map((a) => (
                <div key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card px-3 py-2 text-sm">
                  <Badge variant="outline" className="text-[10px] font-normal">
                    {BICIM_ADI[a.bicim] ?? a.bicim}
                  </Badge>
                  <span className="font-medium">{a.dosya} · {a.sayfa}</span>
                  {!firma && <span className="text-muted-foreground" title={a.firmaIdler.map((f) => firmaKodlari.get(f) ?? f).join(", ")}>{a.firmaIdler.length > 1 ? `${a.firmaIdler.length} firma` : firmaKodlari.get(a.firma_id)}</span>}
                  <span className="text-muted-foreground">{tarihGoster(a.ilk_tarih)} – {tarihGoster(a.son_tarih)}</span>
                  <span className="text-muted-foreground">{a.yeni} yeni, {a.degisen} değişen, {a.ayni} aynı</span>
                  <span className="text-muted-foreground">{a.zaman.slice(0, 16).replace("T", " ")} · {a.kullanici}</span>
                  <div className="flex-1" />
                  <Button size="sm" variant="ghost" disabled={saltOkunur} onClick={() => setGeriAlinacak(a)}><Undo2 /> Geri al</Button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Onay
        acik={!!geriAlinacak}
        kapat={() => setGeriAlinacak(null)}
        baslik="Aktarım geri alınsın mı?"
        aciklama={geriAlinacak ? `${geriAlinacak.dosya} · ${geriAlinacak.sayfa} için ${geriAlinacak.idler.length > 1 ? `${geriAlinacak.idler.length} firmadaki ` : ""}${geriAlinacak.yeni + geriAlinacak.degisen} günlük kayıt ve bu aktarımın hâlâ geçerli olan otomatik kadro değişiklikleri geri alınır.` : ""}
        onayMetni="Geri al"
        onayla={() => calis("Geri alınıyor…", async () => {
          for (const id of geriAlinacak!.idler) await window.api["pdks:aktarimSil"](id);
          await yukle();
        })}
      />
    </div>
  );
}
