/**
 * İşten çıkış penceresi: SGK çıkış kodu, kıdem / ihbar / kullanılmayan izin ücreti önizlemesi, kaydet (personel kartına
 * çıkış tarihi ve nedeni de yazılır), geri al ve hesap dökümü PDF. Boş bırakılan alanlar otomatik doldurulur.
 * `yalnizHesap`: aynı form Tazminat > Tazminat Hesabı sekmesinde sayfa içinde açılır, hiçbir şey kaydetmez.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FileDown, Save, Undo2 } from "lucide-react";
import { CIKIS_KODLARI } from "@bordro/db/tipler";
import type { CikisGirdi, CikisHesabi, Personel } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanMetin, metindenKurus, tarihGoster } from "@/lib/dogrulama";

interface Form {
  cikisTarihi: string;
  cikisKodu: string;
  kidemBaslangic: string;
  brut: string;
  kidemHak: boolean | null;
  ihbarHak: boolean | null;
  ihbarGun: string;
  izinGun: string;
  aciklama: string;
  ihbarBordroyaYaz: boolean;
  /** Kullanıcı istisnayı bu açılışta değiştirdi (değiştirmediyse kayıttaki seçim ve bordrodaki elle düzeltme korunur) */
  yazSecildi: boolean;
}

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

function girdiye(f: Form): CikisGirdi {
  return {
    cikisTarihi: f.cikisTarihi, cikisKodu: f.cikisKodu, kidemBaslangic: f.kidemBaslangic || null,
    giydirilmisBrutKurus: f.brut.trim() ? metindenKurus(f.brut) : null, kidemHak: f.kidemHak, ihbarHak: f.ihbarHak,
    ihbarGun: f.ihbarGun.trim() ? Number(f.ihbarGun) : null, izinGun: f.izinGun.trim() ? f.izinGun.replace(",", ".") : null,
    aciklama: f.aciklama || null, ihbarBordroyaYaz: f.ihbarBordroyaYaz,
  };
}

export function IstenCikis({ acik, kapat = () => {}, personel: secili, saltOkunur, degisti = () => {}, yalnizHesap = false }: {
  acik: boolean; kapat?: () => void; personel: Personel | null; saltOkunur: boolean; degisti?: () => void; yalnizHesap?: boolean;
}) {
  // Kaydedince kişi "çalışanlar" listesinden düşer ve listede seçim başkasına geçer; pencere açıldığı kişide kalır
  const acilan = useRef<Personel | null>(null);
  if (!acik) acilan.current = null;
  else acilan.current ??= secili;
  const personel = acilan.current;
  const [form, setForm] = useState<Form | null>(null);
  const [hesap, setHesap] = useState<CikisHesabi | null>(null);
  const [kayitli, setKayitli] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [onay, setOnay] = useState(false);
  /** Ekrandaki tutarlar formdaki son değişikliğin hesabı değil; bu sürede kaydedilmez */
  const [bekliyor, setBekliyor] = useState(false);
  const istekNo = useRef(0);

  useEffect(() => {
    if (!acik || !personel) return;
    setHesap(null);
    setHata(null);
    void (yalnizHesap ? Promise.resolve(null) : window.api["cikis:getir"](personel.id)).then((h) => {
      setKayitli(!!h);
      if (h) {
        const g = h.girdi;
        setForm({
          cikisTarihi: g.cikisTarihi, cikisKodu: g.cikisKodu, kidemBaslangic: g.kidemBaslangic ?? "",
          brut: kurustanMetin(g.giydirilmisBrutKurus), kidemHak: g.kidemHak, ihbarHak: g.ihbarHak,
          ihbarGun: g.ihbarGun == null ? "" : String(g.ihbarGun), izinGun: String(g.izinGun ?? "").replace(".", ","), aciklama: g.aciklama ?? "",
          ihbarBordroyaYaz: g.ihbarBordroyaYaz ?? true, yazSecildi: false,
        });
        setHesap(h);
      } else {
        // Kartta kod elle "4" gibi yazılmış olabilir
        const kartKodu = personel.cikis_nedeni?.padStart(2, "0");
        setForm({
          cikisTarihi: personel.isten_cikis ?? bugun(),
          cikisKodu: CIKIS_KODLARI.some((k) => k.kod === kartKodu) ? kartKodu! : "",
          kidemBaslangic: "", brut: "", kidemHak: null, ihbarHak: null, ihbarGun: "", izinGun: "", aciklama: "", ihbarBordroyaYaz: false, yazSecildi: true,
        });
      }
    }).catch((e) => toast.error(hataMesaji(e)));
  }, [acik, personel, yalnizHesap]);

  // Önizleme (yazmaz)
  useEffect(() => {
    const no = ++istekNo.current; // geç gelen eski yanıt yeni hesabın üzerine yazmaz
    const bitir = (h: CikisHesabi | null, e: string | null) => { if (no === istekNo.current) { setHesap(h); setHata(e); setBekliyor(false); } };
    if (!acik || !personel || !form || !form.cikisKodu || !form.cikisTarihi) { bitir(null, null); return; }
    setBekliyor(true);
    const z = setTimeout(() => {
      let girdi: CikisGirdi;
      try {
        girdi = girdiye(form);
      } catch (e) {
        bitir(null, hataMesaji(e));
        return;
      }
      window.api["cikis:onizle"](personel.id, girdi)
        .then((h) => bitir(h, null))
        .catch((e) => bitir(null, hataMesaji(e)));
    }, 250);
    return () => clearTimeout(z);
  }, [acik, personel, form]);

  const kod = useMemo(() => CIKIS_KODLARI.find((k) => k.kod === form?.cikisKodu), [form?.cikisKodu]);
  if (!personel || !form) return null;
  const set = (d: Partial<Form>) => setForm({ ...form, ...d });

  const kaydet = async () => {
    setMesgul(true);
    try {
      const h = await window.api["cikis:kaydet"](personel.id, { ...girdiye(form), ihbarBordroyaYaz: form.yazSecildi ? form.ihbarBordroyaYaz : null });
      setHesap(h);
      setKayitli(true);
      setForm((f) => f && { ...f, yazSecildi: false });
      const istisna = !!h.ihbar && !!h.girdi.ihbarBordroyaYaz;
      const tazminat = [h.kidem && "Kıdem", h.ihbar && !istisna && (h.kidem ? "ihbar" : "İhbar")].filter(Boolean).join(" ve ");
      const ucret = [h.izin && "İzin ücreti", istisna && (h.izin ? "ihbar" : "İhbar")].filter(Boolean).join(" ve ");
      toast.success(["Çıkış kaydedildi.", tazminat && `${tazminat} öneridir; Tazminat bölümünde bordroyu hazırlayıp kesinleştirin.`, ucret && `${ucret} ücret bordrosuna girdi.`].filter(Boolean).join(" "));
      degisti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };
  const geriAl = async () => {
    if (!confirm("Çıkış kaydı silinsin ve personel kartındaki çıkış tarihi/nedeni temizlensin mi? Kişi Tazminat Bordrosu'ndan düşer; bu kayıttan ücret bordrosuna yazılan izin ücreti (ve istisna ihbar) kaldırılır, elle yazdığınız farklı tutar kalır.")) return;
    try {
      await window.api["cikis:sil"](personel.id);
      toast.success("Çıkış geri alındı");
      degisti();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const pdf = async () => {
    try {
      const yol = await window.api["cikis:dokum"](personel.id);
      if (yol) toast.success("Hesap dökümü kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const alan = (ad: keyof Form, etiket: string, ek?: { tip?: string; yer?: string; ipucu?: string }) => (
    <div className="space-y-1">
      <Label className="text-xs" htmlFor={`cikis-${ad}`}>{etiket}</Label>
      <Input id={`cikis-${ad}`} className="h-8" type={ek?.tip ?? "text"} placeholder={ek?.yer} value={String(form[ad] ?? "")} disabled={saltOkunur}
        onChange={(e) => set({ [ad]: e.target.value } as Partial<Form>)} />
      {ek?.ipucu && <p className="text-[11px] text-muted-foreground">{ek.ipucu}</p>}
    </div>
  );
  const hak = (ad: "kidemHak" | "ihbarHak", etiket: string, varsayilan: boolean | undefined) => (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={form[ad] ?? varsayilan ?? false} disabled={saltOkunur}
        onCheckedChange={(c) => set({ [ad]: c === true } as Partial<Form>)} />
      {etiket}
      {form[ad] != null && form[ad] !== varsayilan && <span className="text-xs text-amber-600">(koddan farklı)</span>}
    </label>
  );
  const satir = (a: string, d: string, kalin = false) => (
    <div className={`flex justify-between gap-4 ${kalin ? "border-t pt-1 font-semibold" : ""}`}><span>{a}</span><span className="tabular">{d}</span></div>
  );

  const icerik = (
    <>
        <div className="grid grid-cols-4 gap-x-3 gap-y-2">
          {alan("cikisTarihi", "Çıkış tarihi", { tip: "date" })}
          <div className="col-span-3 space-y-1">
            <Label className="text-xs" htmlFor="cikis-kodu">SGK çıkış kodu</Label>
            <Secim id="cikis-kodu" deger={form.cikisKodu || null} devreDisi={saltOkunur} yerTutucu="Çıkış nedeni seçin"
              degisti={(v) => set({ cikisKodu: v ?? "", kidemHak: null, ihbarHak: null })}
              secenekler={CIKIS_KODLARI.map((k) => ({ deger: k.kod, etiket: `${k.kod} — ${k.ad}` }))} />
          </div>
          {alan("kidemBaslangic", "Kıdem başlangıcı", { tip: "date", ipucu: "Boş: karttaki kıdem başlangıcı / işe giriş" })}
          {alan("brut", "Giydirilmiş aylık brüt (TL)", { yer: hesap ? tl(hesap.girdi.giydirilmisBrutKurus! / 100) : "otomatik", ipucu: "Boş: son bordrodan" })}
          {alan("ihbarGun", "İhbar süresi (gün)", { yer: hesap?.ihbar ? String(hesap.ihbar.yasalGun) : "yasal", ipucu: "Boş: 4857 m.17 süresi" })}
          {alan("izinGun", "Kullanılmayan izin (gün)", { yer: hesap ? String(hesap.izin?.kalanKayit ?? 0) : "kayıtlardan", ipucu: "Boş: izin kayıtlarındaki kalan" })}
          <div className="col-span-2 flex items-center gap-6 pt-1">
            {hak("kidemHak", "Kıdem tazminatı hakkı", kod?.kidem)}
            {hak("ihbarHak", "İhbar tazminatı hakkı", kod?.ihbar)}
          </div>
          {!yalnizHesap && <div className="col-span-2">{alan("aciklama", "Açıklama")}</div>}
        </div>

        {hata && <p className="text-sm text-destructive">{hata}</p>}
        {!kayitli && <p className="text-sm font-medium text-amber-600">{yalnizHesap ? "Bu ekran yalnız hesaplar; hiçbir şey kaydetmez." : "Bu bir önizlemedir; henüz hiçbir şey kaydedilmedi."}</p>}
        {hesap && (
          <div className="grid grid-cols-2 gap-4 rounded-md border p-3 text-sm">
            <div className="space-y-1">
              <p className="font-medium">Kıdem tazminatı</p>
              {hesap.kidem ? (
                <>
                  {satir("Hizmet süresi", `${hesap.hizmet.yil} yıl ${hesap.hizmet.ay} ay ${hesap.hizmet.gun} gün`)}
                  {satir("Esas ücret (tavan " + tl(hesap.kidem.tavan) + ")", tl(hesap.kidem.esasUcret))}
                  {satir("Brüt", tl(hesap.kidem.brut))}
                  {satir("Damga", `− ${tl(hesap.kidem.damga)}`)}
                  {satir("Net kıdem", tl(hesap.kidem.net), true)}
                </>
              ) : <p className="text-muted-foreground">Yok</p>}
            </div>
            <div className="space-y-1">
              <p className="font-medium">İhbar tazminatı</p>
              {hesap.ihbar ? (
                <>
                  {satir(`Brüt (${hesap.ihbar.gun} gün)`, tl(hesap.ihbar.brut))}
                  {hesap.ihbar.vergi && (
                    <>
                      {satir("Gelir vergisi", `− ${tl(hesap.ihbar.vergi.gelirVergisi)}`)}
                      {satir("Damga", `− ${tl(hesap.ihbar.vergi.damga)}`)}
                      {satir("Net ihbar", tl(hesap.ihbar.vergi.net), true)}
                    </>
                  )}
                  {!hesap.ihbar.vergi && <p className="text-xs text-muted-foreground">{form.ihbarBordroyaYaz ? "İstisna: ücret bordrosunda; vergisi ve neti orada." : "Vergisi hesaplanamadı."}</p>}
                </>
              ) : <p className="text-muted-foreground">Yok</p>}
            </div>
            <div className="col-span-2 space-y-1 border-t pt-3">
              <p className="font-medium">Ödenecek</p>
              {(hesap.kidem || hesap.ihbar?.vergi) && satir("Tazminat Bordrosu (net kıdem + net ihbar)", tl(Number(hesap.kidem?.net ?? 0) + Number(hesap.ihbar?.vergi?.net ?? 0)))}
              {hesap.bordro && satir(`Ücret bordrosu neti (${hesap.bordro.donem}${hesap.bordro.durum === "TASLAK" ? ", taslak" : ""})`, tl(hesap.bordro.netOdenecek))}
              {hesap.izin && <p className="text-xs text-muted-foreground">Ücret bordrosunda kullanılmayan izin ücreti var: {hesap.izin.gun.replace(".", ",")} gün, {tl(hesap.izin.tutar)} TL ({hesap.izin.netMi ? "net" : "brüt"}).</p>}
              {hesap.bordro ? satir("Toplam", tl(hesap.toplamOdenecek), true) : <p className="text-xs text-muted-foreground">Çıkış ayının ücret bordrosu hesaplanamadı; toplam yalnız tazminattır.</p>}
            </div>
            {hesap.ihbar && !yalnizHesap && (
              <label className="col-span-2 flex items-start gap-2 border-t pt-3">
                <Checkbox className="mt-0.5" checked={form.ihbarBordroyaYaz} disabled={saltOkunur} onCheckedChange={(c) => set({ ihbarBordroyaYaz: c === true, yazSecildi: true })} />
                <span>
                  İstisna: ihbar tazminatını {form.cikisTarihi.slice(0, 7).split("-").reverse().join("/")} ücret bordrosuna yaz
                  <span className="block text-xs text-muted-foreground">Normalde boş bırakın: ihbar Tazminat Bordrosu'na girer. Seçerseniz oraya girmez, ücret bordrosunda ödenir.</span>
                </span>
              </label>
            )}
            <p className="col-span-2 text-xs text-muted-foreground">Giydirilmiş brüt: {hesap.brutKaynagi}.</p>
            {hesap.uyarilar.map((u) => <p key={u} className="col-span-2 text-xs text-amber-600">{u}</p>)}
          </div>
        )}

    </>
  );
  if (yalnizHesap) return <div className="flex max-w-4xl flex-col gap-3">{icerik}</div>;

  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>İşten çıkış — {personel.ad} {personel.soyad}</DialogTitle>
          <DialogDescription>
            İşe giriş {tarihGoster(personel.ise_giris)}. Boş alanlar otomatik doldurulur. Kaydedince kişi işten çıkar: kartta çıkış tarihi ve nedeni
            yazılır, kıdem ve ihbar Tazminat Bordrosu'na, kullanılmayan izin ücreti ücret bordrosuna girer. Yalnız hesaplamak için Bordro &gt; Tazminat ekranını kullanın.
          </DialogDescription>
        </DialogHeader>
        {icerik}
        <DialogFooter className="gap-2">
          {kayitli && !saltOkunur && <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={() => void geriAl()}><Undo2 /> Çıkışı geri al</Button>}
          {kayitli && <Button type="button" variant="outline" onClick={() => void pdf()}><FileDown /> Hesap dökümü (PDF)</Button>}
          {!saltOkunur && <Button type="button" disabled={mesgul || bekliyor || !hesap || !form.cikisKodu || !!hata} onClick={() => (kayitli && !form.yazSecildi ? void kaydet() : setOnay(true))}><Save /> {kayitli ? "Değişikliği kaydet" : "İşten çıkışı kaydet"}</Button>}
        </DialogFooter>
        <Onay acik={onay} kapat={() => setOnay(false)} onayMetni={kayitli ? "Kaydet" : "İşten çıkar"} onayla={kaydet}
          baslik={`${personel.ad} ${personel.soyad} ${kayitli ? "için çıkış kaydı değişsin mi?" : `${tarihGoster(form.cikisTarihi)} tarihinde işten çıkarılsın mı?`}`}
          aciklama={["Personel kartına çıkış tarihi ve nedeni yazılır.",
            hesap?.kidem && `Kıdem ${tl(hesap.kidem.brut)} TL Tazminat Bordrosu'na girer.`,
            hesap?.ihbar && `İhbar ${tl(hesap.ihbar.brut)} TL ${form.ihbarBordroyaYaz ? "istisna olarak ücret bordrosuna yazılır" : "Tazminat Bordrosu'na girer"}.`,
            hesap?.izin && `İzin ücreti ${tl(hesap.izin.tutar)} TL ücret bordrosuna yazılır.`].filter(Boolean).join(" ")} />
      </DialogContent>
    </Dialog>
  );
}
