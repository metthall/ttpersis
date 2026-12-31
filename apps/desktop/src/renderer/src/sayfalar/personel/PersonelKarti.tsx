/**
 * Personel kartı: sekmeli form (React Hook Form + Zod). Para alanları Türkçe metin olarak girilir,
 * kaydederken kuruşa çevrilir. Görüntüleme modunda salt okunur açılır.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Save, Search } from "lucide-react";
import type { GecisBilgisi } from "@bordro/db/tipler";
import { BES_FIRMA_ESIK, firmaBesKapsamindaMi, type OtomatikBesKapsam } from "@bordro/db/bordro-saf";
import { akbankIbanUret } from "@bordro/db/maas-odeme-saf";
import { GRUPLAR, KANUNLAR, SOZLESME_TURLERI, type KisiTcSonucu, type Lokasyon, type OrgAgac, type Personel, type Sube } from "../../../../shared/api";
import { useCalisma } from "../../calisma";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji, tl } from "@/lib/bicim";
import { ibanBicimle, ibanGecerli, ibanTemizle, kurustanMetin, kurustanSayi, metindenKurus, tarihGoster, tcGecerli } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { IcraDosyalari } from "./IcraDosyalari";
import { IstihdamDonemleri } from "./IstihdamDonemleri";
import { NakilDialog } from "./NakilDialog";
import { OzlukDosyasi } from "./OzlukDosyasi";
import { PersonelGecmis } from "./PersonelGecmis";
import { kisiDurumEtiketi } from "../kisi/KisiOzeti";
import { alanDurumu, yazilabilir } from "../../lib/alan-izin";

const tutarGecerli = (s: string) => {
  try {
    return metindenKurus(s) >= 0;
  } catch {
    return false;
  }
};
const tutar = z.string().refine(tutarGecerli, "Geçerli bir tutar girin (ör. 28.076,50)");
const metin = z.string().trim();

const sema = z.object({
  ad: metin.min(1, "Ad zorunlu"),
  soyad: metin.min(1, "Soyad zorunlu"),
  bordro_no: metin,
  sube_id: z.string().min(1, "Şube seçin"),
  lokasyon_id: z.string(),
  ise_giris: z.string().min(1, "İşe giriş tarihi zorunlu"),
  isten_cikis: z.string(),
  cikis_nedeni: metin,
  sozlesme_turu: z.enum(SOZLESME_TURLERI),
  departman: metin,
  gorev: metin,
  org_gorev_id: metin,
  org_birim_id: metin,
  meslek_kodu: metin,
  sicil_no: metin,
  satici_kodu: metin,
  mesai_bicimi: z.enum(["ÜCRET", "İZİN", "ALMAZ", "ÖZEL"]),
  kidem_baslangic: z.string(),
  hizmet_tarihi: z.string(),
  izin_devir_gun: metin.refine((v) => v === "" || /^-?\d+([.,]\d+)?$/.test(v), "Gün sayısı girin (ör. 12 veya 7,5)"),
  izin_devir_tarihi: z.string(),

  ucret: tutar,
  ucret_tipi: z.enum(["ASGARİ", "DİĞER"]),
  ucret_sekli: z.enum(["AYLIK", "GÜNLÜK"]),
  tahakkuk_sekli: z.enum(["NET", "BRÜT"]),
  grup: z.enum(GRUPLAR),
  engelli_derece: z.enum(["", "1", "2", "3"]),
  kanun_no: metin.regex(/^\d{5}$/, "5 haneli kanun no (ör. 05510)"),
  asgari_istisna_uygula: z.boolean(),
  evli: z.boolean(),
  cocuk_sayisi: metin.regex(/^\d{0,2}$/, "Sayı girin"),
  cocuk_0_6_sayisi: metin.regex(/^\d{0,2}$/, "Sayı girin"),
  ise_giris_devir: tutar,
  ise_giris_au_devir: tutar,

  tc_kimlik_no: metin.refine((v) => v === "" || tcGecerli(v), "TC kimlik no geçersiz"),
  sgk_sicil_no: metin,
  cinsiyet: z.enum(["", "E", "K"]),
  dogum_tarihi: z.string(),
  dogum_yeri: metin,
  baba_adi: metin,
  ana_adi: metin,
  ogrenim: metin,
  telefon: metin,
  eposta: metin.refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-posta geçersiz"),
  adres: metin,

  bes_uygula: z.boolean(),
  norm_kadro_disi: z.boolean(),
  bes_cikis_tarihi: z.string(),
  bes_sekli: z.enum(["", "ORAN", "TUTAR"]),
  bes_orani: metin,
  bes_tutar: metin,

  banka_adi: metin,
  banka_sube_kodu: metin,
  banka_hesap_no: metin,
  iban: metin.refine((v) => v === "" || ibanGecerli(v), "IBAN geçersiz (kontrol basamağı tutmuyor)"),
  notlar: metin,
}).superRefine((v, ctx) => {
  if (v.grup === "ENGELLİ" && !v.engelli_derece) ctx.addIssue({ code: "custom", path: ["engelli_derece"], message: "Engelli derecesi seçin" });
  if (v.isten_cikis && v.isten_cikis < v.ise_giris) ctx.addIssue({ code: "custom", path: ["isten_cikis"], message: "Çıkış, girişten önce olamaz" });
  if (v.izin_devir_gun && !v.izin_devir_tarihi) ctx.addIssue({ code: "custom", path: ["izin_devir_tarihi"], message: "Bakiyenin tarihini girin" });
  if (v.bes_sekli === "ORAN") {
    const o = Number(v.bes_orani.replace(",", "."));
    if (!(o >= 3 && o <= 100)) ctx.addIssue({ code: "custom", path: ["bes_orani"], message: "Oran %3 ile %100 arası olmalı" });
  }
  if (v.bes_sekli === "TUTAR" && (!v.bes_tutar || !tutarGecerli(v.bes_tutar) || metindenKurus(v.bes_tutar) <= 0)) {
    ctx.addIssue({ code: "custom", path: ["bes_tutar"], message: "Kesinti tutarını girin" });
  }
  if (Number(v.cocuk_0_6_sayisi || 0) > Number(v.cocuk_sayisi || 0)) {
    ctx.addIssue({ code: "custom", path: ["cocuk_0_6_sayisi"], message: "Toplam çocuk sayısını aşamaz" });
  }
  if (v.cikis_nedeni && !v.isten_cikis) ctx.addIssue({ code: "custom", path: ["isten_cikis"], message: "Çıkış nedeni var, tarih girin" });
});

type Form = z.infer<typeof sema>;

const SEKMELER = {
  sicil: ["ad", "soyad", "sicil_no", "satici_kodu", "sube_id", "lokasyon_id", "norm_kadro_disi", "ise_giris", "isten_cikis", "cikis_nedeni", "sozlesme_turu", "departman", "gorev", "org_gorev_id", "org_birim_id", "meslek_kodu", "kidem_baslangic", "hizmet_tarihi", "izin_devir_gun", "izin_devir_tarihi"],
  ucret: ["ucret", "mesai_bicimi", "ucret_tipi", "ucret_sekli", "tahakkuk_sekli", "grup", "engelli_derece", "kanun_no", "asgari_istisna_uygula", "evli", "cocuk_sayisi", "cocuk_0_6_sayisi", "ise_giris_devir", "ise_giris_au_devir"],
  kimlik: ["tc_kimlik_no", "sgk_sicil_no", "cinsiyet", "dogum_tarihi", "dogum_yeri", "baba_adi", "ana_adi", "ogrenim", "telefon", "eposta", "adres"],
  bes: ["bes_uygula", "bes_cikis_tarihi", "bes_sekli", "bes_orani", "bes_tutar"],
  banka: ["banka_adi", "banka_sube_kodu", "banka_hesap_no", "iban", "notlar"],
} as const satisfies Record<string, readonly (keyof Form)[]>;

const s = (v: string | null | undefined) => v ?? "";

function formdan(p: Partial<Personel> | null, varsayilanSube: number | null, varsayilanBes = true): Form {
  return {
    ad: s(p?.ad), soyad: s(p?.soyad), bordro_no: s(p?.bordro_no), sube_id: p?.sube_id ? String(p.sube_id) : varsayilanSube ? String(varsayilanSube) : "",
    lokasyon_id: p?.lokasyon_id ? String(p.lokasyon_id) : "",
    ise_giris: s(p?.ise_giris), isten_cikis: s(p?.isten_cikis), cikis_nedeni: s(p?.cikis_nedeni),
    sozlesme_turu: p?.sozlesme_turu ?? "BELİRSİZ", departman: s(p?.departman), gorev: s(p?.gorev),
    org_gorev_id: p?.org_gorev_id ? String(p.org_gorev_id) : "", org_birim_id: p?.org_birim_id ? String(p.org_birim_id) : "",
    sicil_no: s(p?.sicil_no), satici_kodu: s(p?.satici_kodu), mesai_bicimi: p?.mesai_bicimi ?? "ÜCRET", meslek_kodu: s(p?.meslek_kodu), kidem_baslangic: s(p?.kidem_baslangic), hizmet_tarihi: s(p?.hizmet_tarihi),
    izin_devir_gun: p?.yillik_izin_devir_tarihi ? String(p.yillik_izin_devir_gun ?? 0).replace(".", ",") : "",
    izin_devir_tarihi: s(p?.yillik_izin_devir_tarihi),
    ucret: kurustanMetin(p?.ucret_kurus ?? 0), ucret_tipi: p?.ucret_tipi ?? "DİĞER", ucret_sekli: p?.ucret_sekli ?? "AYLIK",
    tahakkuk_sekli: p?.tahakkuk_sekli ?? "NET", grup: (p?.grup as Form["grup"]) ?? "NORMAL",
    engelli_derece: p?.engelli_derece ? (String(p.engelli_derece) as Form["engelli_derece"]) : "",
    kanun_no: p?.kanun_no ?? "05510", asgari_istisna_uygula: (p?.asgari_istisna_uygula ?? 1) === 1,
    evli: p?.evli === 1, cocuk_sayisi: String(p?.cocuk_sayisi ?? 0), cocuk_0_6_sayisi: String(p?.cocuk_0_6_sayisi ?? 0),
    ise_giris_devir: kurustanMetin(p?.ise_giris_devir_kurus ?? 0), ise_giris_au_devir: kurustanMetin(p?.ise_giris_au_devir_kurus ?? 0),
    tc_kimlik_no: s(p?.tc_kimlik_no), sgk_sicil_no: s(p?.sgk_sicil_no), cinsiyet: p?.cinsiyet ?? "",
    dogum_tarihi: s(p?.dogum_tarihi), dogum_yeri: s(p?.dogum_yeri), baba_adi: s(p?.baba_adi), ana_adi: s(p?.ana_adi),
    ogrenim: s(p?.ogrenim), telefon: s(p?.telefon), eposta: s(p?.eposta), adres: s(p?.adres),
    banka_adi: s(p?.banka_adi), banka_sube_kodu: s(p?.banka_sube_kodu), banka_hesap_no: s(p?.banka_hesap_no), iban: p?.iban ? ibanBicimle(p.iban) : "", notlar: s(p?.notlar),
    // Yeni personelde firma otomatik BES kapsamındaysa açık; 45 yaş üstü / emekli / muaf firmada kart uyarı gösterir
    norm_kadro_disi: p ? p.norm_kadro_disi === 1 : false, bes_uygula: p ? p.bes_uygula === 1 : varsayilanBes, bes_cikis_tarihi: s(p?.bes_cikis_tarihi), bes_sekli: p?.bes_sekli ?? "",
    bes_orani: s(p?.bes_orani).replace(".", ","), bes_tutar: p?.bes_tutar_kurus ? kurustanMetin(p.bes_tutar_kurus) : "",
  };
}

/** Form -> DB kaydı ("" -> null, para -> kuruş). */
function kayda(f: Form): Partial<Personel> {
  const n = (v: string) => (v === "" ? null : v);
  return {
    ad: f.ad, soyad: f.soyad, bordro_no: n(f.bordro_no), sube_id: Number(f.sube_id), lokasyon_id: f.lokasyon_id ? Number(f.lokasyon_id) : null, ise_giris: f.ise_giris, isten_cikis: n(f.isten_cikis),
    cikis_nedeni: n(f.cikis_nedeni), sozlesme_turu: f.sozlesme_turu, departman: n(f.departman), gorev: n(f.gorev),
    org_gorev_id: f.org_gorev_id ? Number(f.org_gorev_id) : null,
    org_birim_id: f.org_birim_id ? Number(f.org_birim_id) : null,
    sicil_no: n(f.sicil_no.trim()), satici_kodu: n(f.satici_kodu.trim()), mesai_bicimi: f.mesai_bicimi, meslek_kodu: n(f.meslek_kodu), kidem_baslangic: n(f.kidem_baslangic), hizmet_tarihi: n(f.hizmet_tarihi),
    yillik_izin_devir_gun: f.izin_devir_tarihi ? Number((f.izin_devir_gun || "0").replace(",", ".")) : 0,
    yillik_izin_devir_tarihi: n(f.izin_devir_tarihi),
    ucret_kurus: metindenKurus(f.ucret), ucret_tipi: f.ucret_tipi, ucret_sekli: f.ucret_sekli, tahakkuk_sekli: f.tahakkuk_sekli,
    grup: f.grup, engelli_derece: f.grup === "ENGELLİ" && f.engelli_derece ? (Number(f.engelli_derece) as 1 | 2 | 3) : null,
    kanun_no: f.kanun_no, asgari_istisna_uygula: f.asgari_istisna_uygula ? 1 : 0,
    evli: f.evli ? 1 : 0, cocuk_sayisi: Number(f.cocuk_sayisi || 0), cocuk_0_6_sayisi: Number(f.cocuk_0_6_sayisi || 0),
    ise_giris_devir_kurus: metindenKurus(f.ise_giris_devir), ise_giris_au_devir_kurus: metindenKurus(f.ise_giris_au_devir),
    tc_kimlik_no: n(f.tc_kimlik_no), sgk_sicil_no: n(f.sgk_sicil_no), cinsiyet: f.cinsiyet === "" ? null : f.cinsiyet,
    dogum_tarihi: n(f.dogum_tarihi), dogum_yeri: n(f.dogum_yeri), baba_adi: n(f.baba_adi), ana_adi: n(f.ana_adi),
    ogrenim: n(f.ogrenim), telefon: n(f.telefon), eposta: n(f.eposta), adres: n(f.adres),
    banka_adi: n(f.banka_adi), banka_sube_kodu: n(f.banka_sube_kodu), banka_hesap_no: n(f.banka_hesap_no), iban: f.iban ? ibanTemizle(f.iban) : null, notlar: n(f.notlar),
    norm_kadro_disi: f.norm_kadro_disi ? 1 : 0, bes_uygula: f.bes_uygula ? 1 : 0, bes_cikis_tarihi: n(f.bes_cikis_tarihi), bes_sekli: f.bes_sekli === "" ? null : f.bes_sekli,
    bes_orani: f.bes_sekli === "ORAN" ? f.bes_orani.replace(",", ".") : null,
    bes_tutar_kurus: f.bes_sekli === "TUTAR" ? metindenKurus(f.bes_tutar) : null,
  };
}

interface Props {
  acik: boolean;
  kapat: () => void;
  firmaId: number;
  /** Firmanın aktif sigortalı çalışan sayısı (SGK dışı YÖNETİM hariç); verilmezse kart içinden hesaplanır. */
  firmaSigortaliSayisi?: number;
  subeler: Sube[];
  /** null = yeni personel (işe giriş) */
  personel: Personel | null;
  baslangicTc?: string | null;
  /** Aday panosundan gelen ön doldurma (yalnız yeni personelde): ad, soyad, görev. */
  baslangicAday?: { ad: string; soyad: string; gorev: string } | null;
  saltOkunur: boolean;
  kaydedildi: () => void;
}

export function PersonelKarti({ acik, kapat, firmaId, firmaSigortaliSayisi, subeler, personel, baslangicTc, baslangicAday, saltOkunur, kaydedildi }: Props) {
  const { firmalar } = useCalisma();
  const firmaBesKapsam: OtomatikBesKapsam = firmalar.find((f) => f.id === firmaId)?.otomatik_bes ?? "OTOMATIK";
  const [hesapSigortali, setHesapSigortali] = useState<number>(firmaSigortaliSayisi ?? 0);
  const sigortaliSayisi = firmaSigortaliSayisi ?? hesapSigortali;
  const firmaBesAktif = firmaBesKapsamindaMi(firmaBesKapsam, sigortaliSayisi);
  const varsayilanSube = subeler.length === 1 ? subeler[0]!.id : null;
  const form = useForm<Form>({ resolver: zodResolver(sema), defaultValues: formdan(personel, varsayilanSube, firmaBesAktif), mode: "onTouched" });
  const { register, control, handleSubmit, reset, setValue, setError, formState: { errors, isSubmitting, isDirty } } = form;
  const [sekme, setSekme] = useState("sicil");
  const [lokasyonlar, setLokasyonlar] = useState<Lokasyon[]>([]);
  const [orgAgac, setOrgAgac] = useState<OrgAgac | null>(null);
  const [nakilAcik, setNakilAcik] = useState(false);
  const [rotasyonSayac, setRotasyonSayac] = useState(0);
  const [gorevDegistirSayac, setGorevDegistirSayac] = useState(0);
  const [tcAranan, setTcAranan] = useState("");
  const [tcAraniyor, setTcAraniyor] = useState(false);
  const [tcSonuc, setTcSonuc] = useState<KisiTcSonucu | null>(null);
  const [tcArandi, setTcArandi] = useState(false);
  const [karaListeOnay, setKaraListeOnay] = useState(false);
  const [karaListedenCikar, setKaraListedenCikar] = useState(false);

  const [gecis, setGecis] = useState<GecisBilgisi | null>(null);
  useEffect(() => {
    setGecis(null);
    // Yalnız sunucu sürümünde var; masaüstünde kanal yok (hata sessizce yok sayılır)
    if (acik && personel?.id) void Promise.resolve().then(() => window.api["personel:gecis"](personel.id)).then(setGecis, () => setGecis(null));
  }, [acik, personel?.id]);

  useEffect(() => {
    if (acik) {
      void window.api["kayit:liste"]("lokasyon", {}, ["kod"]).then(setLokasyonlar, () => setLokasyonlar([]));
      // Yalnız sunucu sürümünde ve org.oku izni varsa dolar; masaüstünde sessizce null kalır.
      void Promise.resolve().then(() => window.api["org:sema"](null)).then(setOrgAgac, () => setOrgAgac(null));
    }
  }, [acik, firmaId]);

  const tcSorgula = async (hamTc: string) => {
    const tc = hamTc.replace(/\D/g, "");
    setTcAranan(tc);
    setValue("tc_kimlik_no", tc, { shouldDirty: true });
    setKaraListeOnay(false);
    setKaraListedenCikar(false);
    if (!tcGecerli(tc)) {
      setTcSonuc(null);
      setTcArandi(false);
      return;
    }
    setTcAraniyor(true);
    try {
      const r = await window.api["kisi:tcAra"](tc);
      setTcSonuc(r);
      setTcArandi(true);
      if (r) {
        const k = r.kisi;
        setValue("ad", k.ad, { shouldDirty: true });
        setValue("soyad", k.soyad, { shouldDirty: true });
        setValue("tc_kimlik_no", k.tc_kimlik_no, { shouldDirty: true });
        setValue("sgk_sicil_no", k.sgk_sicil_no ?? "");
        setValue("cinsiyet", k.cinsiyet ?? "");
        setValue("dogum_tarihi", k.dogum_tarihi ?? "");
        setValue("dogum_yeri", k.dogum_yeri ?? "");
        setValue("baba_adi", k.baba_adi ?? "");
        setValue("ana_adi", k.ana_adi ?? "");
        setValue("ogrenim", k.ogrenim ?? "");
        setValue("telefon", k.telefon ?? "");
        setValue("eposta", k.eposta ?? "");
        setValue("adres", k.adres ?? "");
        setValue("evli", k.evli === 1);
        setValue("cocuk_sayisi", String(k.cocuk_sayisi ?? 0));
        setValue("cocuk_0_6_sayisi", String(k.cocuk_0_6_sayisi ?? 0));
        setValue("banka_adi", k.banka_adi ?? "");
        setValue("banka_sube_kodu", k.banka_sube_kodu ?? "");
        setValue("banka_hesap_no", k.banka_hesap_no ?? "");
        setValue("iban", k.iban ? ibanBicimle(k.iban) : "");
      }
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setTcAraniyor(false);
    }
  };

  useEffect(() => {
    if (!acik || firmaSigortaliSayisi !== undefined || !firmaId) return;
    void window.api["kayit:liste"]("personel", { firma_id: firmaId }, ["id"]).then(
      (l) => setHesapSigortali(new Set(l.filter((p) => !p.isten_cikis && p.grup !== "YÖNETİM").map((p) => (p.kisi_id != null ? `k:${p.kisi_id}` : `p:${p.id}`))).size),
      () => setHesapSigortali(0),
    );
  }, [acik, firmaId, firmaSigortaliSayisi]);

  useEffect(() => {
    if (acik) {
      reset(formdan(personel, varsayilanSube, firmaBesAktif));
      setSekme("sicil");
      setTcSonuc(null);
      setTcArandi(false);
      setKaraListeOnay(false);
      setKaraListedenCikar(false);
      if (!personel && baslangicAday) { setValue("ad", baslangicAday.ad); setValue("soyad", baslangicAday.soyad); setValue("gorev", baslangicAday.gorev); }
      const ilkTc = !personel && baslangicTc ? baslangicTc.replace(/\D/g, "") : "";
      setTcAranan(ilkTc);
      if (ilkTc) void tcSorgula(ilkTc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acik, personel, baslangicTc, baslangicAday, reset, varsayilanSube]);

  const hataliSekme = (ad: keyof typeof SEKMELER) => SEKMELER[ad].some((alan) => errors[alan]);
  const seciliSube = useWatch({ control: form.control, name: "sube_id" });
  const ayniSubedeAktif = !!tcSonuc?.istihdamlar.some(x => x.firma_id === firmaId && x.sube_id === Number(seciliSube) && !x.isten_cikis);
  const karaListede = tcSonuc?.kisi.durum === "KARA_LİSTE";

  const kaydet = handleSubmit(async (f) => {
    try {
      const kayit = kayda(f);
      if (personel) {
        // Web: form hangi kayıt sürümüyle açıldıysa onunla yazılır (arka plan yenilemesi sürümü sessizce ilerletip başkasının değişikliğini ezemez). Masaüstünde sürüm kolonu yoktur.
        const acilisSurum = (window as unknown as { __izinler?: string[] }).__izinler ? (personel as unknown as { surum?: unknown }).surum : undefined;
        const degisiklik = (typeof acilisSurum === "number" ? { ...yazilabilir(kayit), surum: acilisSurum } : yazilabilir(kayit)) as Partial<Personel>;
        await window.api["kayit:guncelle"]("personel", personel.id, degisiklik);
        toast.success(`${f.ad} ${f.soyad} kaydedildi`);
      } else {
        const temizTc = (f.tc_kimlik_no || tcAranan).replace(/\D/g, "");
        if (!tcGecerli(temizTc)) {
          setError("tc_kimlik_no", { message: "Geçerli 11 haneli TC kimlik no girin" });
          toast.error("Yeni işe giriş için geçerli bir 11 haneli TC kimlik no girin");
          return;
        }
        if (karaListede && !karaListeOnay && !karaListedenCikar) {
          toast.error("Kişi Kara Liste'de; işe alım için onay kutusunu işaretleyin");
          return;
        }
        await window.api["personel:iseGiris"]({
          firmaId,
          kisiId: tcSonuc?.kisi.id ?? null,
          kisi: {
            tc_kimlik_no: temizTc,
            ad: f.ad,
            soyad: f.soyad,
            sgk_sicil_no: kayit.sgk_sicil_no ?? null,
            cinsiyet: kayit.cinsiyet ?? null,
            dogum_tarihi: kayit.dogum_tarihi ?? null,
            dogum_yeri: kayit.dogum_yeri ?? null,
            baba_adi: kayit.baba_adi ?? null,
            ana_adi: kayit.ana_adi ?? null,
            ogrenim: kayit.ogrenim ?? null,
            telefon: kayit.telefon ?? null,
            eposta: kayit.eposta ?? null,
            adres: kayit.adres ?? null,
            evli: kayit.evli ?? 0,
            cocuk_sayisi: kayit.cocuk_sayisi ?? 0,
            cocuk_0_6_sayisi: kayit.cocuk_0_6_sayisi ?? 0,
            banka_adi: kayit.banka_adi ?? null,
            banka_sube_kodu: kayit.banka_sube_kodu ?? null,
            banka_hesap_no: kayit.banka_hesap_no ?? null,
            iban: kayit.iban ?? null,
          },
          personel: kayit as Record<string, string | number | null>,
          karaListeOnay,
          karaListedenCikar,
        });
        toast.success(`${f.ad} ${f.soyad} işe giriş kaydı oluşturuldu`);
      }
      kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, (hatalar) => {
    const ilk = (Object.keys(SEKMELER) as Array<keyof typeof SEKMELER>).find((k) => SEKMELER[k].some((a) => hatalar[a]));
    if (ilk) setSekme(ilk);
  });

  // Alan yetkisi: görme yok → gizli; değiştirme yok → salt okunur (sunucu da aynısını zorlar)
  const gizli = (ad: string) => alanDurumu(ad) === "gizli";
  const salt = (ad: string) => saltOkunur || alanDurumu(ad) !== "serbest";
  const alan = (ad: FieldPath<Form>, etiket: string, ek?: { tip?: string; sinif?: string; ipucu?: string; tabular?: boolean }) => gizli(ad) ? null : (
    <Alan etiket={etiket} hata={errors[ad as keyof Form]?.message} ipucu={ek?.ipucu} className={ek?.sinif}>
      <Input id={ad} type={ek?.tip ?? "text"} className={cn("h-8", ek?.tabular && "tabular text-right")}
        aria-invalid={!!errors[ad as keyof Form]} disabled={salt(ad)} {...register(ad)} />
    </Alan>
  );
  const secim = (ad: FieldPath<Form>, etiket: string, secenekler: Parameters<typeof Secim>[0]["secenekler"], bos?: string) => gizli(ad) ? null : (
    <Alan etiket={etiket} hata={errors[ad as keyof Form]?.message}>
      <Controller control={control} name={ad} render={({ field }) => (
        <Secim id={ad} deger={(field.value as string) || null} degisti={(v) => field.onChange(v ?? "")}
          secenekler={secenekler} bos={bos} devreDisi={salt(ad)} />
      )} />
    </Alan>
  );

  const baslik = personel ? `${personel.ad} ${personel.soyad}` : "Personel Ekle (İşe Giriş)";

  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{baslik}</DialogTitle>
          <DialogDescription>
            {personel
              ? `Sicil ${personel.sicil_no ?? "—"}${personel.kisi_id ? ` · Kişi #${personel.kisi_id}` : ""} · son değişiklik ${personel.guncelleme.slice(0, 16).replace("T", " ")}`
              : "Önce TC kimlik numarası ile Kişi Kartı sorgulanır; varsa bilgiler getirilir, güncellenir ve yeni işe giriş kaydı açılır."}
          </DialogDescription>
        </DialogHeader>

        {!personel && !saltOkunur && (
          <div className="space-y-2 rounded-xl border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="tc-sorgu" className="text-xs font-semibold">TC Kimlik No</Label>
              <Input
                id="tc-sorgu"
                className="tabular h-8 w-44"
                maxLength={11}
                placeholder="11 haneli TC no…"
                value={tcAranan}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "");
                  setTcAranan(v);
                  setValue("tc_kimlik_no", v, { shouldDirty: true });
                  if (v.length === 11) void tcSorgula(v);
                  else {
                    setTcSonuc(null);
                    setTcArandi(false);
                  }
                }}
              />
              <Button type="button" size="sm" variant="outline" disabled={tcAraniyor || tcAranan.length !== 11}
                onClick={() => void tcSorgula(tcAranan)}>
                {tcAraniyor ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Kişi Kartı Sorgula
              </Button>
              {errors.tc_kimlik_no && <span className="text-xs text-destructive">{errors.tc_kimlik_no.message}</span>}
              {tcArandi && !tcSonuc && (
                <span className="text-xs text-muted-foreground">Bu TC ile kayıtlı Kişi Kartı yok — kaydederken otomatik oluşturulacak.</span>
              )}
            </div>

            {tcSonuc && (
              <div className="space-y-2 rounded-lg border bg-card p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{tcSonuc.kisi.ad} {tcSonuc.kisi.soyad}</span>
                    <span className={cn("rounded-full px-2 py-px text-[10px] font-medium", kisiDurumEtiketi(tcSonuc.kisi.durum).sinif)}>
                      {kisiDurumEtiketi(tcSonuc.kisi.durum).metin}
                    </span>
                    <span className="text-muted-foreground">Kişi Kartı #{tcSonuc.kisi.id} · {tcSonuc.istihdamlar.length} önceki kayıt</span>
                  </div>
                  <span className="text-muted-foreground">Güncel olmayan iletişim/adres alanlarını aşağıdan düzeltebilirsiniz.</span>
                </div>

                {karaListede && (
                  <div className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-destructive">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="size-3.5" /> Bu kişi KARA LİSTE'de! {tcSonuc.kisi.kara_liste_nedeni ? `(${tcSonuc.kisi.kara_liste_nedeni})` : ""}
                    </div>
                    <div className="flex flex-wrap gap-4 text-foreground">
                      <label className="flex items-center gap-1.5">
                        <Checkbox checked={karaListeOnay} onCheckedChange={(c) => setKaraListeOnay(c === true)} />
                        Kara listede olduğunu onaylıyorum, yine de işe al
                      </label>
                      <label className="flex items-center gap-1.5">
                        <Checkbox checked={karaListedenCikar} onCheckedChange={(c) => setKaraListedenCikar(c === true)} />
                        İşe alımda kara listeden çıkar
                      </label>
                    </div>
                  </div>
                )}

                {ayniSubedeAktif && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 font-medium text-destructive">
                    Bu kişi seçilen şubede zaten aktif. İkinci çalışma için farklı bir şube seçin.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-4">
                  <Input className="h-7 text-xs" placeholder="Telefon" {...register("telefon")} />
                  <Input className="h-7 text-xs" placeholder="E-posta" {...register("eposta")} />
                  <Input className="h-7 text-xs" placeholder="IBAN" {...register("iban")} />
                  <Input className="h-7 text-xs" placeholder="Adres" {...register("adres")} />
                </div>
              </div>
            )}
          </div>
        )}

        <form id="personel-karti" onSubmit={kaydet} className="min-h-0 flex-1 overflow-y-auto">
          <Tabs value={sekme} onValueChange={setSekme}>
            <TabsList>
              <SekmeBasligi deger="sicil" hata={hataliSekme("sicil")}>Sicil ve iş</SekmeBasligi>
              <SekmeBasligi deger="ucret" hata={hataliSekme("ucret")}>Ücret ve matrah</SekmeBasligi>
              <SekmeBasligi deger="kimlik" hata={hataliSekme("kimlik")}>Kimlik ve iletişim</SekmeBasligi>
              <SekmeBasligi deger="bes" hata={hataliSekme("bes")}>Otomatik BES</SekmeBasligi>
              <SekmeBasligi deger="banka" hata={hataliSekme("banka")}>Banka ve notlar</SekmeBasligi>
              {personel && <SekmeBasligi deger="donem">Çalışma dönemleri</SekmeBasligi>}
              {personel && <SekmeBasligi deger="icra">İcra / nafaka</SekmeBasligi>}
              {personel && <SekmeBasligi deger="ozluk">Özlük dosyası</SekmeBasligi>}
              {personel && <SekmeBasligi deger="gecmis">Geçmiş (History)</SekmeBasligi>}
            </TabsList>

            <TabsContent value="sicil" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {gecis && (gecis.onceki || gecis.ciftKartlar.length > 0) && (
                <div className="col-span-3 space-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                  {gecis.onceki && (
                    <p>
                      <b>{gecis.onceki.ayniFirma ? "Aynı firmadaki önceki kart" : `${gecis.onceki.firmaAd} kartından geçiş`}</b>
                      {gecis.onceki.subeAd ? ` (${gecis.onceki.subeAd})` : ""}: çıkış {gecis.onceki.istenCikis ? tarihGoster(gecis.onceki.istenCikis) : "—"}
                      {gecis.kidemDevam && personel?.kidem_baslangic ? `; kıdem ${tarihGoster(personel.kidem_baslangic)} tarihinden devam ediyor` : ""}
                      {gecis.hizmetDevam && personel?.hizmet_tarihi ? `; hizmet ${tarihGoster(personel.hizmet_tarihi)} tarihinden devam ediyor` : ""}.
                      {" "}Yıllık izinde önceki kartta kullanılan ve parası ödenen günler bu kartın bakiyesinden düşülür.
                    </p>
                  )}
                  {gecis.ciftKartlar.map((c) => (
                    <p key={c.id} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <span>
                        <b>{c.firmaAd}</b> firmasında da aynı kişiye ait tarihleri çakışan bir kart var (giriş {tarihGoster(c.iseGiris)}, çıkış {c.istenCikis ? tarihGoster(c.istenCikis) : "yok"}).
                        Eski kartın çıkışını girin ya da bu kartı kontrol edin; ikisi birden açıkken iki firmanın bordrosuna da girer.
                      </span>
                    </p>
                  ))}
                </div>
              )}
              {alan("ad", "Ad")}
              {alan("soyad", "Soyad")}
              {alan("sicil_no", "Sicil no", { ipucu: "Kişi başına tek sicil; Kişi Kartına işlenir, kişinin diğer kartlarına yayılır" })}
              {alan("satici_kodu", "Satıcı kodu", { tabular: true, ipucu: "Satış / prim dosyalarındaki satıcı kodu; boşsa sicil no kullanılır" })}
              {secim("sube_id", "Şube", subeler.map((x) => ({ deger: String(x.id), etiket: x.ad })))}
              {secim("lokasyon_id", "Norm kadro lokasyonu",
                lokasyonlar.filter((x) => x.aktif === 1 || String(x.id) === form.getValues("lokasyon_id"))
                  .map((x) => ({ deger: String(x.id), etiket: x.ad })), "Şube ile aynı / yok")}
              {personel && !saltOkunur && (
                <Alan etiket="Kadro lokasyonu hareketi">
                  <Button type="button" variant="outline" size="sm" onClick={() => { setSekme("gecmis"); setRotasyonSayac((n) => n + 1); }}>
                    Rotasyon yap (tarihli geçiş)
                  </Button>
                </Alan>
              )}
              <Alan etiket="Norm kadro raporu">
                <Controller control={control} name="norm_kadro_disi" render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={saltOkunur} />
                    Bu kişiyi sayma
                  </label>
                )} />
              </Alan>
              {alan("ise_giris", "İşe giriş", { tip: "date" })}
              {alan("isten_cikis", "İşten çıkış", { tip: "date" })}
              {alan("cikis_nedeni", "Çıkış nedeni (SGK kodu)")}
              {secim("sozlesme_turu", "Sözleşme türü", SOZLESME_TURLERI)}
              {alan("kidem_baslangic", "Kıdem başlangıcı", { tip: "date", ipucu: "Tazminat hesabı; boşsa işe giriş tarihi" })}
              {alan("hizmet_tarihi", "Hizmet tarihi", { tip: "date", ipucu: "Yıllık izin hesabı; boşsa kıdem başlangıcı / işe giriş" })}
              {alan("sicil_no", "Sicil no (PDKS)", { tabular: true, ipucu: "Firmanın personel numarası; puantaj eşleştirmesinde kullanılır" })}
              {orgAgac && orgAgac.gorevler.length > 0 && (
                <Alan etiket="Görev (Organizasyon)">
                  <Controller control={control} name="org_gorev_id" render={({ field }) => (
                    <Secim
                      id="org_gorev_id"
                      deger={field.value || null}
                      degisti={(v) => {
                        field.onChange(v ?? "");
                        if (!v) {
                          setValue("org_birim_id", "", { shouldDirty: true });
                          return;
                        }
                        const g = orgAgac.gorevler.find((x) => String(x.id) === v);
                        if (!g) return;
                        setValue("org_birim_id", String(g.birim_id), { shouldDirty: true });
                        setValue("gorev", g.ad, { shouldDirty: true });
                        const b = orgAgac.birimler.find((x) => x.id === g.birim_id);
                        const dept = b?.tip === "DEPARTMAN" ? b : orgAgac.birimler.find((x) => x.id === b?.ust_id);
                        if (dept?.ad) setValue("departman", dept.ad, { shouldDirty: true });
                        if (g.sgk_meslek_kodu && !form.getValues("meslek_kodu")) {
                          setValue("meslek_kodu", g.sgk_meslek_kodu, { shouldDirty: true });
                        }
                      }}
                      secenekler={orgAgac.gorevler.filter((g) => g.aktif === 1 || String(g.id) === field.value).map((g) => ({ deger: String(g.id), etiket: `${g.kod} — ${g.ad}` }))}
                      bos="Seçilmedi"
                      devreDisi={salt("gorev")}
                    />
                  )} />
                </Alan>
              )}
              {personel && !saltOkunur && orgAgac && orgAgac.gorevler.length > 0 && (
                <Alan etiket="Görev değişikliği">
                  <Button type="button" variant="outline" size="sm" onClick={() => { setSekme("gecmis"); setGorevDegistirSayac((n) => n + 1); }}>
                    Görev değiştir (tarihli)
                  </Button>
                </Alan>
              )}
              {alan("departman", "Departman")}
              {alan("gorev", "Görev / unvan")}
              {alan("meslek_kodu", "Meslek kodu (ÇSGB)")}
              {alan("izin_devir_gun", "Yıllık izin açılış bakiyesi (gün)", { tabular: true, ipucu: "Program öncesi kalan izin; o tarihe kadarki hak ve kullanımlar dahil" })}
              {alan("izin_devir_tarihi", "Bakiye tarihi", { tip: "date", ipucu: "Bu tarihten sonraki hak ve izinler programdan hesaplanır" })}
            </TabsContent>

            <TabsContent value="ucret" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {alan("ucret", "Ücret", { tabular: true })}
              {secim("tahakkuk_sekli", "Tahakkuk şekli", [{ deger: "NET", etiket: "Net" }, { deger: "BRÜT", etiket: "Brüt (sınanmadı)" }])}
              {secim("ucret_sekli", "Ücret şekli", [{ deger: "AYLIK", etiket: "Aylık" }, { deger: "GÜNLÜK", etiket: "Günlük" }])}
              {secim("ucret_tipi", "Ücret tipi", [{ deger: "DİĞER", etiket: "Diğer" }, { deger: "ASGARİ", etiket: "Asgari ücret" }])}
              {secim("grup", "Personel grubu", GRUPLAR)}
              {secim("mesai_bicimi", "Mesai alma biçimi", [{ deger: "ÜCRET", etiket: "Ücret" }, { deger: "İZİN", etiket: "İzin" }, { deger: "ALMAZ", etiket: "Mesai almaz" }, { deger: "ÖZEL", etiket: "Kişiye özel (Mesai Hesabı'nda)" }])}
              <EngelliDerecesi control={control} secim={secim} />
              <Alan etiket="Teşvik kanunu" hata={errors.kanun_no?.message} ipucu="İşveren SGK istisnasını belirler">
                <Controller control={control} name="kanun_no" render={({ field }) => (
                  <Secim id="kanun_no" deger={field.value || null} degisti={(v) => field.onChange(v ?? "05510")} devreDisi={saltOkunur}
                    secenekler={KANUNLAR.some((k) => k.deger === field.value) ? KANUNLAR : [...KANUNLAR, { deger: field.value, etiket: field.value }]} />
                )} />
              </Alan>
              <Alan etiket="Asgari ücret GV/damga istisnası">
                <Controller control={control} name="asgari_istisna_uygula" render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={saltOkunur} />
                    Uygula
                  </label>
                )} />
              </Alan>
              {!gizli("evli") && (
<Alan etiket="Aile durumu" ipucu="Aile yardımı istisnası için">
                <Controller control={control} name="evli" render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={salt("evli")} />
                    Evli
                  </label>
                )} />
              </Alan>
)}
              {alan("cocuk_sayisi", "Çocuk sayısı", { tabular: true, ipucu: "Çocuk yardımı istisnası (SGK en çok 2)" })}
              {alan("cocuk_0_6_sayisi", "0–6 yaş çocuk sayısı", { tabular: true, ipucu: "GV istisnası iki kat" })}
              {alan("ise_giris_devir", "Devreden GV matrahı (işe girişte)", { tabular: true, ipucu: "Yıl içinde başka işverenden gelen kümülatif matrah" })}
              {alan("ise_giris_au_devir", "Devreden asgari ücret matrahı", { tabular: true })}
              {personel?.aktarim_donemi && (
                <p className="col-span-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  Zirve aktarımı: {personel.aktarim_donemi} ayına devreden GV matrahı{" "}
                  <span className="tabular text-foreground">{kurustanMetin(personel.aktarim_devir_kurus)}</span>, A.Ü. matrahı{" "}
                  <span className="tabular text-foreground">{kurustanMetin(personel.aktarim_au_devir_kurus)}</span>
                  {" "}(o ay önceki bordro yoksa bordroda bu kullanılır).
                </p>
              )}
              <BrutOnizleme control={control} />
            </TabsContent>

            <TabsContent value="kimlik" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {alan("tc_kimlik_no", "TC kimlik no", { tabular: true })}
              {alan("sgk_sicil_no", "SGK sicil no")}
              {secim("cinsiyet", "Cinsiyet", [{ deger: "E", etiket: "Erkek" }, { deger: "K", etiket: "Kadın" }], "—")}
              {alan("dogum_tarihi", "Doğum tarihi", { tip: "date" })}
              {alan("dogum_yeri", "Doğum yeri")}
              {alan("ogrenim", "Öğrenim durumu")}
              {alan("baba_adi", "Baba adı")}
              {alan("ana_adi", "Ana adı")}
              <div />
              {alan("telefon", "Telefon")}
              {alan("eposta", "E-posta", { tip: "email" })}
              <div />
              {!gizli("adres") && (
<Alan etiket="Adres" className="col-span-3">
                <Textarea id="adres" rows={2} disabled={salt("adres")} {...register("adres")} />
              </Alan>
)}
            </TabsContent>

            <TabsContent value="bes" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {!gizli("bes_uygula") && (
<Alan etiket="Otomatik BES">
                <Controller control={control} name="bes_uygula" render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={salt("bes_uygula")} />
                    Uygulansın
                  </label>
                )} />
              </Alan>
)}
              {alan("bes_cikis_tarihi", "BES çıkış (cayma) tarihi", { tip: "date", ipucu: "Bu ay ve sonrasında kesilmez" })}
              <BesZorunluluk control={control} firmaBesKapsam={firmaBesKapsam} sigortaliSayisi={sigortaliSayisi} />
              {secim("bes_sekli", "Kesinti şekli", [{ deger: "ORAN", etiket: "Oran (%)" }, { deger: "TUTAR", etiket: "Sabit tutar (TL)" }], "Yasal %3 (varsayılan)")}
              <BesAyrinti control={control} alan={alan} />
              <p className="col-span-3 text-xs text-muted-foreground">
                4632 s. K. ek m.2: tüm şubelerde {BES_FIRMA_ESIK} ve üzeri sigortalı çalışanı olan firmalar otomatik BES (OKS)
                kapsamındadır (Firmalar ekranından değiştirilebilir). Kesinti, SGK matrahının %3'ü (kuruş atılır) olarak her ay
                netten düşülür. Personel isterse oranı artırabilir ya da sabit tutar seçebilir; tutar %3'ün altına düşerse %3 kesilir.
                Bordroda BES hücresine elle yazılan tutar o ay için geçerlidir.
              </p>
            </TabsContent>

            <TabsContent value="banka" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {alan("banka_adi", "Banka")}
              {alan("banka_sube_kodu", "Şube kodu", { tabular: true, ipucu: "Ana veri (Akbank vb.)" })}
              {alan("banka_hesap_no", "Hesap no", { tabular: true, ipucu: "Ana veri" })}
              <div className="col-span-3 flex items-end gap-2">
                <div className="flex-1">{alan("iban", "IBAN (alternatif)", { tabular: false })}</div>
                {!salt("iban") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0"
                    onClick={() => {
                      const uretilen = akbankIbanUret(form.getValues("banka_sube_kodu"), form.getValues("banka_hesap_no"));
                      if (!uretilen) return void toast.error("Geçerli şube kodu (1-4 hane) ve hesap no (1-9 hane) girin");
                      setValue("iban", ibanBicimle(uretilen), { shouldDirty: true, shouldValidate: true });
                      toast.success("Akbank IBAN üretildi");
                    }}
                  >
                    IBAN Üret (Akbank)
                  </Button>
                )}
              </div>
              {!gizli("notlar") && (
<Alan etiket="Notlar" className="col-span-3">
                <Textarea id="notlar" rows={5} disabled={salt("notlar")} {...register("notlar")} />
              </Alan>
)}
            </TabsContent>

            {personel && (
              <TabsContent value="donem" className="pt-3">
                <IstihdamDonemleri personelId={personel.id} iseGiris={personel.ise_giris} istenCikis={personel.isten_cikis}
                  cikisNedeni={personel.cikis_nedeni} saltOkunur={saltOkunur} acik={sekme === "donem"}
                  yenidenGirildi={() => { kaydedildi(); kapat(); }} />
              </TabsContent>
            )}

            {personel && (
              <TabsContent value="icra" className="pt-3">
                <IcraDosyalari personelId={personel.id} saltOkunur={saltOkunur} acik={sekme === "icra"} />
              </TabsContent>
            )}

            {personel && (
              <TabsContent value="ozluk" className="pt-3">
                <OzlukDosyasi kisiId={personel.kisi_id ?? undefined} kisiAdi={`${personel.ad} ${personel.soyad}`} personelId={personel.id} saltOkunur={saltOkunur} acik={sekme === "ozluk"} />
              </TabsContent>
            )}

            {personel && (
              <TabsContent value="gecmis" className="pt-3">
                <PersonelGecmis personelId={personel.id} subeler={subeler} lokasyonlar={lokasyonlar} orgAgac={orgAgac} saltOkunur={saltOkunur}
                  acik={sekme === "gecmis"} degisti={kaydedildi} rotasyonIste={rotasyonSayac} gorevDegistirIste={gorevDegistirSayac} />
              </TabsContent>
            )}
          </Tabs>
        </form>

        <DialogFooter>
          {!saltOkunur && personel && !personel.isten_cikis && (
            <Button type="button" variant="outline" className="mr-auto" onClick={() => setNakilAcik(true)}>SGK işyeri değişimi (nakil)</Button>
          )}
          <Button variant="outline" onClick={kapat}>{saltOkunur ? "Kapat" : "Vazgeç"}</Button>
          {!saltOkunur && (
            <Button type="submit" form="personel-karti" disabled={isSubmitting || (!!personel && !isDirty) || ayniSubedeAktif}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
            </Button>
          )}
        </DialogFooter>
        {personel && nakilAcik && (
          <NakilDialog acik={nakilAcik} kapat={() => setNakilAcik(false)} personel={personel} subeler={subeler}
            lokasyonlar={lokasyonlar} tamam={() => { kaydedildi(); kapat(); }} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SekmeBasligi({ deger, hata, children }: { deger: string; hata?: boolean; children: ReactNode }) {
  return (
    <TabsTrigger value={deger} className="gap-1.5">
      {children}
      {hata && <span className="size-1.5 rounded-full bg-destructive" />}
    </TabsTrigger>
  );
}

function Alan({ etiket, hata, ipucu, className, children }: { etiket: string; hata?: string; ipucu?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label className="text-xs">{etiket}</Label>
      {children}
      {hata ? <p className="text-xs text-destructive">{hata}</p> : ipucu ? <p className="text-xs text-muted-foreground">{ipucu}</p> : null}
    </div>
  );
}

/** Zorunlu katılım bilgisi: firma eşiği (5+ sigortalı) + 45 yaş altı ve emekli olmayanlar (4632 ek m.2). */
function BesZorunluluk({ control, firmaBesKapsam, sigortaliSayisi }: { control: ReturnType<typeof useForm<Form>>["control"]; firmaBesKapsam: OtomatikBesKapsam; sigortaliSayisi: number }) {
  const [dogum, grup, uygula] = useWatch({ control, name: ["dogum_tarihi", "grup", "bes_uygula"] });
  if (firmaBesKapsam === "HARIC") {
    return (
      <div className="flex items-end pb-1 text-xs">
        <span className="rounded bg-muted px-2 py-1 text-muted-foreground">Firma BES hariç (muaf)</span>
      </div>
    );
  }
  if (!firmaBesKapsamindaMi(firmaBesKapsam, sigortaliSayisi)) {
    return (
      <div className="flex items-end pb-1 text-xs">
        <span className="rounded bg-muted px-2 py-1 text-muted-foreground">
          Firma muaf ({sigortaliSayisi}/{BES_FIRMA_ESIK} çalışan · 4632 ek m.2)
        </span>
      </div>
    );
  }
  const bugun = new Date().toISOString().slice(0, 10);
  const yas = dogum ? Number(bugun.slice(0, 4)) - Number(dogum.slice(0, 4)) - (bugun.slice(5) < dogum.slice(5) ? 1 : 0) : null;
  const zorunlu = grup !== "EMEKLİ" && (yas === null || yas < 45);
  return (
    <div className="flex items-end pb-1 text-xs">
      <span className={cn("rounded px-2 py-1", zorunlu && !uygula ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-muted text-muted-foreground")}>
        {zorunlu ? "Zorunlu katılım" : "İsteğe bağlı"}
        {yas !== null && ` · ${yas} yaş`}{grup === "EMEKLİ" && " · emekli"}
        {zorunlu && !uygula && " — kapalı!"}
      </span>
    </div>
  );
}

function BesAyrinti({ control, alan }: { control: ReturnType<typeof useForm<Form>>["control"]; alan: (ad: FieldPath<Form>, etiket: string, ek?: { tabular?: boolean; ipucu?: string }) => ReactNode }) {
  const sekil = useWatch({ control, name: "bes_sekli" });
  if (sekil === "ORAN") return alan("bes_orani", "Kesinti oranı (%)", { tabular: true, ipucu: "En az 3" });
  if (sekil === "TUTAR") return alan("bes_tutar", "Aylık kesinti tutarı (TL)", { tabular: true, ipucu: "%3'ün altına düşerse %3 kesilir" });
  return <div />;
}

function EngelliDerecesi({ control, secim }: { control: ReturnType<typeof useForm<Form>>["control"]; secim: (ad: FieldPath<Form>, e: string, s: Array<{ deger: string; etiket: string }>, b?: string) => ReactNode }) {
  const grup = useWatch({ control, name: "grup" });
  if (grup !== "ENGELLİ") return <div />;
  return <>{secim("engelli_derece", "Engelli derecesi", [{ deger: "1", etiket: "1. derece" }, { deger: "2", etiket: "2. derece" }, { deger: "3", etiket: "3. derece" }], "—")}</>;
}

/** Tam ay, devirsiz tahmini brüt (yalnız bilgi; gerçek bordro kümülatif matrahla hesaplanır). */
function BrutOnizleme({ control }: { control: ReturnType<typeof useForm<Form>>["control"] }) {
  const [ucret, tahakkuk, sekil, grup, engelli, istisna] = useWatch({
    control, name: ["ucret", "tahakkuk_sekli", "ucret_sekli", "grup", "engelli_derece", "asgari_istisna_uygula"],
  });
  const [sonuc, setSonuc] = useState<{ brut: string; net: string; maliyet: string } | null>(null);
  const simdi = useMemo(() => new Date(), []);

  useEffect(() => {
    if (tahakkuk !== "NET" || sekil !== "AYLIK" || !tutarGecerli(ucret) || metindenKurus(ucret) === 0) {
      setSonuc(null);
      return;
    }
    const t = setTimeout(() => {
      window.api["motor:hesapla"]({
        yil: simdi.getFullYear(), ay: simdi.getMonth() + 1, ucret: kurustanSayi(metindenKurus(ucret)), grup,
        engelliDerece: engelli ? (Number(engelli) as 1 | 2 | 3) : null, asgariIstisnaUygula: istisna,
      }).then(
        (r) => setSonuc({ brut: String(r.aylikBrut), net: String(r.netOdenecek), maliyet: String(r.toplamMaliyet) }),
        () => setSonuc(null),
      );
    }, 300);
    return () => clearTimeout(t);
  }, [ucret, tahakkuk, sekil, grup, engelli, istisna, simdi]);

  if (!sonuc) return <div />;
  return (
    <div className="col-span-3 rounded-md border bg-muted/40 px-3 py-2 text-xs">
      <span className="text-muted-foreground">Tahmini (bu ay, devirsiz, tam ay): </span>
      brüt <b className="tabular">{tl(sonuc.brut)}</b> · net <b className="tabular">{tl(sonuc.net)}</b> ·
      işverene maliyet <b className="tabular">{tl(sonuc.maliyet)}</b>
    </div>
  );
}
