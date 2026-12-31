/**
 * Kişi Kartı penceresi: TC ile benzersiz kişi bilgileri, kan grubu, iletişim, aile, banka, durum (Aktif/Pasif/Kara Liste),
 * ortak özlük dosyası ve tüm firmalardaki istihdam geçmişi. İşe giriş/çıkış tarihi alanı YOKTUR.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Save } from "lucide-react";
import { akbankIbanUret } from "@bordro/db/maas-odeme-saf";
import type { KisiIstihdamSatiri, KisiOzeti } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji, tl } from "@/lib/bicim";
import { ibanBicimle, ibanGecerli, ibanTemizle, kurustanSayi, tarihGoster, tcGecerli } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { OzlukDosyasi } from "../personel/OzlukDosyasi";

const KAN_GRUPLARI = ["A Rh+", "A Rh-", "B Rh+", "B Rh-", "AB Rh+", "AB Rh-", "0 Rh+", "0 Rh-"] as const;
const metin = z.string().trim();

const sema = z.object({
  tc_kimlik_no: metin.refine((v) => tcGecerli(v.replace(/\s/g, "")), "Geçerli bir 11 haneli TC kimlik no girin"),
  ad: metin.min(1, "Ad zorunlu"),
  soyad: metin.min(1, "Soyad zorunlu"),
  sgk_sicil_no: metin,
  cinsiyet: z.enum(["", "E", "K"]),
  dogum_tarihi: z.string(),
  dogum_yeri: metin,
  kan_grubu: metin,
  baba_adi: metin,
  ana_adi: metin,
  ogrenim: metin,
  telefon: metin,
  eposta: metin.refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-posta geçersiz"),
  adres: metin,
  evli: z.boolean(),
  cocuk_sayisi: metin.regex(/^\d{0,2}$/, "Sayı girin"),
  cocuk_0_6_sayisi: metin.regex(/^\d{0,2}$/, "Sayı girin"),
  banka_adi: metin,
  banka_sube_kodu: metin,
  banka_hesap_no: metin,
  iban: metin.refine((v) => v === "" || ibanGecerli(v), "IBAN geçersiz"),
  kara_liste: z.boolean(),
  kara_liste_nedeni: metin,
  notlar: metin,
}).superRefine((v, ctx) => {
  if (Number(v.cocuk_0_6_sayisi || 0) > Number(v.cocuk_sayisi || 0)) {
    ctx.addIssue({ code: "custom", path: ["cocuk_0_6_sayisi"], message: "Toplam çocuk sayısını aşamaz" });
  }
});

type Form = z.infer<typeof sema>;

const SEKMELER = {
  kimlik: ["tc_kimlik_no", "ad", "soyad", "sgk_sicil_no", "cinsiyet", "dogum_tarihi", "dogum_yeri", "kan_grubu", "baba_adi", "ana_adi", "ogrenim", "telefon", "eposta", "adres"],
  aile: ["evli", "cocuk_sayisi", "cocuk_0_6_sayisi", "banka_adi", "banka_sube_kodu", "banka_hesap_no", "iban", "notlar"],
  durum: ["kara_liste", "kara_liste_nedeni"],
} as const satisfies Record<string, readonly (keyof Form)[]>;

const s = (v: string | null | undefined) => v ?? "";

function formdan(k: KisiOzeti | null): Form {
  return {
    tc_kimlik_no: s(k?.tc_kimlik_no),
    ad: s(k?.ad),
    soyad: s(k?.soyad),
    sgk_sicil_no: s(k?.sgk_sicil_no),
    cinsiyet: k?.cinsiyet ?? "",
    dogum_tarihi: s(k?.dogum_tarihi),
    dogum_yeri: s(k?.dogum_yeri),
    kan_grubu: s(k?.kan_grubu),
    baba_adi: s(k?.baba_adi),
    ana_adi: s(k?.ana_adi),
    ogrenim: s(k?.ogrenim),
    telefon: s(k?.telefon),
    eposta: s(k?.eposta),
    adres: s(k?.adres),
    evli: k?.evli === 1,
    cocuk_sayisi: String(k?.cocuk_sayisi ?? 0),
    cocuk_0_6_sayisi: String(k?.cocuk_0_6_sayisi ?? 0),
    banka_adi: s(k?.banka_adi),
    banka_sube_kodu: s(k?.banka_sube_kodu),
    banka_hesap_no: s(k?.banka_hesap_no),
    iban: k?.iban ? ibanBicimle(k.iban) : "",
    kara_liste: k?.durum === "KARA_LİSTE",
    kara_liste_nedeni: s(k?.kara_liste_nedeni),
    notlar: s(k?.notlar),
  };
}

interface Props {
  acik: boolean;
  kapat: () => void;
  kisi: KisiOzeti | null;
  baslangicSekme?: string;
  saltOkunur: boolean;
  kaydedildi: (kisiId: number) => void;
}

export function KisiKartiDialog({ acik, kapat, kisi, baslangicSekme = "kimlik", saltOkunur, kaydedildi }: Props) {
  const form = useForm<Form>({ resolver: zodResolver(sema), defaultValues: formdan(kisi), mode: "onTouched" });
  const { register, control, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = form;
  const [sekme, setSekme] = useState(baslangicSekme);
  const [istihdamlar, setIstihdamlar] = useState<KisiIstihdamSatiri[]>([]);

  useEffect(() => {
    if (acik) {
      reset(formdan(kisi));
      setSekme(baslangicSekme);
      if (kisi) {
        void window.api["kisi:istihdamlar"](kisi.id).then(setIstihdamlar, () => setIstihdamlar([]));
      } else {
        setIstihdamlar([]);
      }
    }
  }, [acik, kisi, baslangicSekme, reset]);

  const hataliSekme = (ad: keyof typeof SEKMELER) => SEKMELER[ad].some((alan) => errors[alan]);
  const karaListeSecili = useWatch({ control, name: "kara_liste" });

  const kaydet = handleSubmit(async (f) => {
    const n = (v: string) => (v.trim() === "" ? null : v.trim());
    try {
      const id = await window.api["kisi:kaydet"]({
        tc_kimlik_no: f.tc_kimlik_no.replace(/\D/g, ""),
        ad: f.ad,
        soyad: f.soyad,
        sgk_sicil_no: n(f.sgk_sicil_no),
        cinsiyet: f.cinsiyet === "" ? null : f.cinsiyet,
        dogum_tarihi: n(f.dogum_tarihi),
        dogum_yeri: n(f.dogum_yeri),
        kan_grubu: n(f.kan_grubu),
        baba_adi: n(f.baba_adi),
        ana_adi: n(f.ana_adi),
        ogrenim: n(f.ogrenim),
        telefon: n(f.telefon),
        eposta: n(f.eposta),
        adres: n(f.adres),
        evli: f.evli ? 1 : 0,
        cocuk_sayisi: Number(f.cocuk_sayisi || 0),
        cocuk_0_6_sayisi: Number(f.cocuk_0_6_sayisi || 0),
        banka_adi: n(f.banka_adi),
        banka_sube_kodu: n(f.banka_sube_kodu),
        banka_hesap_no: n(f.banka_hesap_no),
        iban: f.iban ? ibanTemizle(f.iban) : null,
        durum: f.kara_liste ? "KARA_LİSTE" : (kisi && kisi.aktif_personel_sayisi > 0 ? "AKTİF" : "PASİF"),
        kara_liste_nedeni: f.kara_liste ? n(f.kara_liste_nedeni) : null,
        notlar: n(f.notlar),
      }, kisi?.id);
      toast.success(`${f.ad} ${f.soyad} kişi kartı kaydedildi`);
      kaydedildi(id);
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, (hatalar) => {
    const ilk = (Object.keys(SEKMELER) as Array<keyof typeof SEKMELER>).find((k) => SEKMELER[k].some((a) => hatalar[a]));
    if (ilk) setSekme(ilk);
  });

  const alan = (ad: FieldPath<Form>, etiket: string, ek?: { tip?: string; sinif?: string; ipucu?: string; tabular?: boolean }) => (
    <Alan etiket={etiket} hata={errors[ad as keyof Form]?.message} ipucu={ek?.ipucu} className={ek?.sinif}>
      <Input id={ad} type={ek?.tip ?? "text"} className={cn("h-8", ek?.tabular && "tabular text-right")}
        aria-invalid={!!errors[ad as keyof Form]} disabled={saltOkunur} {...register(ad)} />
    </Alan>
  );
  const secim = (ad: FieldPath<Form>, etiket: string, secenekler: Parameters<typeof Secim>[0]["secenekler"], bos?: string) => (
    <Alan etiket={etiket} hata={errors[ad as keyof Form]?.message}>
      <Controller control={control} name={ad} render={({ field }) => (
        <Secim id={ad} deger={(field.value as string) || null} degisti={(v) => field.onChange(v ?? "")}
          secenekler={secenekler} bos={bos} devreDisi={saltOkunur} />
      )} />
    </Alan>
  );

  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{kisi ? `${kisi.ad} ${kisi.soyad}` : "Yeni Kişi Kartı"}</DialogTitle>
          <DialogDescription>
            {kisi
              ? `TC ${kisi.tc_kimlik_no} · Kişi #${kisi.id} (buradaki değişiklikler bağlı tüm personel kayıtlarına yansır)`
              : "TC kimlik numarası ile tekil kişi kartı (işe giriş/çıkış dönemselliği olmaz)"}
          </DialogDescription>
        </DialogHeader>

        <form id="kisi-karti" onSubmit={kaydet} className="min-h-0 flex-1 overflow-y-auto">
          <Tabs value={sekme} onValueChange={setSekme}>
            <TabsList>
              <SekmeBasligi deger="kimlik" hata={hataliSekme("kimlik")}>Kimlik ve iletişim</SekmeBasligi>
              <SekmeBasligi deger="aile" hata={hataliSekme("aile")}>Aile ve banka</SekmeBasligi>
              <SekmeBasligi deger="durum" hata={hataliSekme("durum")}>Durum</SekmeBasligi>
              {kisi && <SekmeBasligi deger="ozluk">Özlük dosyası</SekmeBasligi>}
              {kisi && <SekmeBasligi deger="istihdam">İstihdam geçmişi ({istihdamlar.length})</SekmeBasligi>}
            </TabsList>

            <TabsContent value="kimlik" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              {alan("tc_kimlik_no", "TC kimlik no (zorunlu)", { tabular: true })}
              {alan("ad", "Ad")}
              {alan("soyad", "Soyad")}
              {alan("sgk_sicil_no", "SGK sicil no")}
              {secim("cinsiyet", "Cinsiyet", [{ deger: "E", etiket: "Erkek" }, { deger: "K", etiket: "Kadın" }], "—")}
              {alan("dogum_tarihi", "Doğum tarihi", { tip: "date" })}
              {alan("dogum_yeri", "Doğum yeri")}
              {secim("kan_grubu", "Kan grubu", [...KAN_GRUPLARI], "—")}
              {alan("ogrenim", "Öğrenim durumu")}
              {alan("baba_adi", "Baba adı")}
              {alan("ana_adi", "Ana adı")}
              <div />
              {alan("telefon", "Telefon")}
              {alan("eposta", "E-posta", { tip: "email" })}
              <div />
              <Alan etiket="Adres" className="col-span-3">
                <Textarea id="kisi-adres" rows={2} disabled={saltOkunur} {...register("adres")} />
              </Alan>
            </TabsContent>

            <TabsContent value="aile" className="grid grid-cols-3 gap-x-4 gap-y-3 pt-3">
              <Alan etiket="Aile durumu" ipucu="Aile yardımı istisnası için">
                <Controller control={control} name="evli" render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={saltOkunur} />
                    Evli
                  </label>
                )} />
              </Alan>
              {alan("cocuk_sayisi", "Çocuk sayısı", { tabular: true })}
              {alan("cocuk_0_6_sayisi", "0–6 yaş çocuk sayısı", { tabular: true })}
              {alan("banka_adi", "Banka")}
              {alan("banka_sube_kodu", "Şube kodu", { tabular: true })}
              {alan("banka_hesap_no", "Hesap no", { tabular: true })}
              <div className="col-span-3 flex items-end gap-2">
                <div className="flex-1">{alan("iban", "IBAN (alternatif)")}</div>
                {!saltOkunur && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0"
                    onClick={() => {
                      const uretilen = akbankIbanUret(form.getValues("banka_sube_kodu"), form.getValues("banka_hesap_no"));
                      if (!uretilen) return void toast.error("Geçerli şube kodu (1-4 hane) ve hesap no (1-9 hane) girin");
                      form.setValue("iban", ibanBicimle(uretilen), { shouldDirty: true, shouldValidate: true });
                      toast.success("Akbank IBAN üretildi");
                    }}
                  >
                    IBAN Üret (Akbank)
                  </Button>
                )}
              </div>
              <Alan etiket="Notlar" className="col-span-3">
                <Textarea id="kisi-notlar" rows={4} disabled={saltOkunur} {...register("notlar")} />
              </Alan>
            </TabsContent>

            <TabsContent value="durum" className="space-y-4 pt-3">
              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <div className="text-xs font-medium text-muted-foreground">Otomatik çalışma durumu</div>
                <div className="mt-1 font-semibold">
                  {kisi ? (kisi.aktif_personel_sayisi > 0 ? `Aktif (${kisi.aktif_personel_sayisi} aktif çalışma)` : "Pasif (aktif çalışma yok)") : "Pasif (yeni kayıt)"}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Aktif / Pasif durumu kişinin herhangi bir firmadaki açık işe giriş kaydına göre otomatik belirlenir.
                </p>
              </div>

              <div className="space-y-3 rounded-xl border p-4">
                <Controller control={control} name="kara_liste" render={({ field }) => (
                  <label className="flex items-center gap-2.5 text-sm font-medium">
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} disabled={saltOkunur} />
                    <AlertTriangle className="size-4 text-destructive" />
                    Kara Liste olarak işaretle
                  </label>
                )} />
                <p className="text-xs text-muted-foreground">
                  Kara Listedeki bir kişi Personel Listesi'nden tekrar işe alınmaya çalışıldığında kırmızı uyarı gösterilir ve onay istenir.
                </p>
                {karaListeSecili && alan("kara_liste_nedeni", "Kara liste nedeni", { sinif: "pt-1" })}
              </div>
            </TabsContent>

            {kisi && (
              <TabsContent value="ozluk" className="pt-3">
                <OzlukDosyasi kisiId={kisi.id} kisiAdi={`${kisi.ad} ${kisi.soyad}`} saltOkunur={saltOkunur} acik={sekme === "ozluk"} />
              </TabsContent>
            )}

            {kisi && (
              <TabsContent value="istihdam" className="pt-3">
                {istihdamlar.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Bu kişiye ait işe giriş kaydı henüz yok.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground">
                      <tr className="border-b text-left">
                        <th className="py-1.5">Bordro No</th>
                        <th>Firma / Şube</th>
                        <th>Giriş</th>
                        <th>Çıkış</th>
                        <th>Görev</th>
                        <th className="text-right">Ücret</th>
                      </tr>
                    </thead>
                    <tbody>
                      {istihdamlar.map((x) => (
                        <tr key={x.id} className="border-b last:border-0">
                          <td className="py-1.5 font-mono">{x.sicil_no ?? `#${x.id}`}</td>
                          <td>{x.firma_kod} · {x.sube_kod} {x.sube_ad}</td>
                          <td className="tabular">{tarihGoster(x.ise_giris)}</td>
                          <td className="tabular">{x.isten_cikis ? `${tarihGoster(x.isten_cikis)}${x.cikis_nedeni ? ` (${x.cikis_nedeni})` : ""}` : "Devam ediyor"}</td>
                          <td>{x.gorev ?? "—"}</td>
                          <td className="tabular text-right">{tl(kurustanSayi(x.ucret_kurus))} ₺</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TabsContent>
            )}
          </Tabs>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={kapat}>{saltOkunur ? "Kapat" : "Vazgeç"}</Button>
          {!saltOkunur && (
            <Button type="submit" form="kisi-karti" disabled={isSubmitting || (!!kisi && !isDirty)}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
            </Button>
          )}
        </DialogFooter>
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
