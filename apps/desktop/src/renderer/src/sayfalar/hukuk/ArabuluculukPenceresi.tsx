/**
 * Arabuluculuk anlaşma detayı: personel & çıkış özeti, arabulucu ücreti, bordro/çıkıştan kalem çekme,
 * hakediş/kesinti listesi, canlı bordro mutabakatı ve çoklu vade planı.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, Plus, Trash2 } from "lucide-react";
import {
  ARABULUCULUK_DURUMLARI,
  type ArabulucuUcretPayi, type ArabuluculukKalem, type ArabuluculukKalemKaynagi, type ArabuluculukKalemTuru,
  type ArabuluculukSatiri, type ArabuluculukVade, type Personel,
} from "../../../../shared/api";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const kurusMetni = (k: number) => tl((k / 100).toFixed(2));
const trTarih = (t: string | null | undefined) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "—");
const kurus = (s: string) => (s.trim() ? metindenKurus(s) : 0);

const HAKEDIS_TURLERI: Array<{ deger: ArabuluculukKalemTuru; etiket: string }> = [
  { deger: "KIDEM", etiket: "Kıdem" }, { deger: "IHBAR", etiket: "İhbar" }, { deger: "MAAS", etiket: "Maaş" },
  { deger: "MESAI", etiket: "Fazla Mesai" }, { deger: "YILLIK_IZIN", etiket: "Yıllık İzin" },
  { deger: "PRIM", etiket: "Prim" }, { deger: "DIGER", etiket: "Diğer" },
];
const KESINTI_TURLERI: Array<{ deger: ArabuluculukKalemTuru; etiket: string }> = [
  { deger: "AVANS", etiket: "Avans" }, { deger: "HACIZ", etiket: "Haciz / Nafaka" }, { deger: "DIGER", etiket: "Diğer" },
];
const KAYNAK_ETIKET: Record<ArabuluculukKalemKaynagi, string> = { BORDRO: "Bordro", KIDEM: "Kıdem", EK: "Ek" };
const PAY_SECENEKLERI: Array<{ deger: ArabulucuUcretPayi; etiket: string }> = [
  { deger: "İŞVEREN", etiket: "1/1 İşveren" },
  { deger: "ORTAK", etiket: "1/2 Ortak" },
  { deger: "PERSONEL", etiket: "1/1 Personel" },
];

interface KalemForm {
  yon: "HAKEDİŞ" | "KESİNTİ";
  tur: ArabuluculukKalemTuru;
  ad: string;
  kaynak: ArabuluculukKalemKaynagi;
  tutar: string;
  aciklama: string;
}
interface VadeForm {
  vadeTarihi: string;
  tutar: string;
  odemeTarihi: string;
  aciklama: string;
}

const kalemdenForm = (k: ArabuluculukKalem): KalemForm => ({
  yon: k.yon, tur: k.tur, ad: k.ad, kaynak: k.kaynak, tutar: kurustanMetin(k.tutarKurus), aciklama: k.aciklama ?? "",
});
const vadedenForm = (v: ArabuluculukVade): VadeForm => ({
  vadeTarihi: v.vadeTarihi, tutar: kurustanMetin(v.tutarKurus), odemeTarihi: v.odemeTarihi ?? "", aciklama: v.aciklama ?? "",
});

export function ArabuluculukPenceresi({
  firmaId, kayit, personeller, kapat, kaydedildi,
}: {
  firmaId: number; kayit: ArabuluculukSatiri | null; personeller: Personel[]; kapat: () => void; kaydedildi: () => Promise<void>;
}) {
  const [personelId, setPersonelId] = useState<number | null>(kayit?.personelId ?? null);
  const [basvurucu, setBasvurucu] = useState(kayit && kayit.personelId === null ? kayit.basvurucu : "");
  const [basvuru, setBasvuru] = useState(kayit?.basvuruTarihi ?? bugun());
  const [arabulucu, setArabulucu] = useState(kayit?.arabulucu ?? "");
  const [dosyaNo, setDosyaNo] = useState(kayit?.buroDosyaNo ?? "");
  const [toplanti, setToplanti] = useState(kayit?.toplantiTarihi ?? "");
  const [durum, setDurum] = useState<(typeof ARABULUCULUK_DURUMLARI)[number]>(kayit?.durum ?? "BAŞVURU");
  const [anlasmaTarihi, setAnlasmaTarihi] = useState(kayit?.anlasmaTarihi ?? "");
  const [elleTutar, setElleTutar] = useState(kayit?.anlasmaTutarKurus == null ? "" : kurustanMetin(kayit.anlasmaTutarKurus));
  const [bordroDonemi, setBordroDonemi] = useState(kayit?.bordroDonemi ?? "");
  const [ucretPayi, setUcretPayi] = useState<ArabulucuUcretPayi | null>(kayit?.arabulucuUcretPayi ?? null);
  const [ucretTutar, setUcretTutar] = useState(kayit?.arabulucuUcretKurus == null ? "" : kurustanMetin(kayit.arabulucuUcretKurus));
  const [aciklama, setAciklama] = useState(kayit?.aciklama ?? "");
  const [kalemler, setKalemler] = useState<KalemForm[]>(() => (kayit?.kalemler ?? []).map(kalemdenForm));
  const [vadeler, setVadeler] = useState<VadeForm[]>(() => {
    if (kayit?.vadeler.length) return kayit.vadeler.map(vadedenForm);
    if (kayit?.odemeVadesi) {
      return [{ vadeTarihi: kayit.odemeVadesi, tutar: kayit.anlasmaTutarKurus != null ? kurustanMetin(kayit.anlasmaTutarKurus) : "", odemeTarihi: kayit.odemeTarihi ?? "", aciklama: "" }];
    }
    return [];
  });
  const [bordroNetKurus, setBordroNetKurus] = useState<number | null>(kayit?.mutabakat?.bordroNetKurus ?? null);
  const [mesgul, setMesgul] = useState(false);

  const personel = personeller.find((p) => p.id === personelId) ?? null;

  useEffect(() => {
    if (!personelId || bordroDonemi) return;
    if (personel?.isten_cikis) setBordroDonemi(personel.isten_cikis.slice(0, 7));
  }, [personelId, personel, bordroDonemi]);

  const guvenliKurus = (s: string): number => {
    try { return kurus(s); } catch { return 0; }
  };

  const hakedisler = kalemler.map((k, i) => ({ ...k, idx: i })).filter((k) => k.yon === "HAKEDİŞ");
  const kesintiler = kalemler.map((k, i) => ({ ...k, idx: i })).filter((k) => k.yon === "KESİNTİ");
  const hakedisToplam = hakedisler.reduce((t, k) => t + guvenliKurus(k.tutar), 0);
  const kesintiToplam = kesintiler.reduce((t, k) => t + guvenliKurus(k.tutar), 0);
  const anlasmaKurus = kalemler.length > 0 ? Math.max(0, hakedisToplam - kesintiToplam) : (elleTutar.trim() ? guvenliKurus(elleTutar) : 0);
  const vadeToplam = vadeler.reduce((t, v) => t + guvenliKurus(v.tutar), 0);
  const kalemBordroNet = kalemler.filter((k) => k.kaynak === "BORDRO").reduce((t, k) => t + (k.yon === "HAKEDİŞ" ? 1 : -1) * guvenliKurus(k.tutar), 0);

  const bordrodanGetir = async () => {
    if (!personelId) return void toast.error("Önce personel seçin");
    setMesgul(true);
    try {
      const o = await window.api["hukuk:arabuluculukOner"](firmaId, personelId, bordroDonemi || null);
      if (o.bordroDonemi) setBordroDonemi(o.bordroDonemi);
      setBordroNetKurus(o.bordroNetKurus);
      setKalemler(o.kalemler.map(kalemdenForm));
      if (o.uyarilar.length) toast.warning(o.uyarilar.join(" · "));
      else toast.success(`${o.kalemler.length} kalem bordro ve çıkış kaydından getirildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const kalemEkle = (yon: "HAKEDİŞ" | "KESİNTİ") => setKalemler((l) => [
    ...l,
    { yon, tur: yon === "HAKEDİŞ" ? "DIGER" : "AVANS", ad: yon === "HAKEDİŞ" ? "Ek Ödeme" : "Kesinti", kaynak: "EK", tutar: "", aciklama: "" },
  ]);
  const kalemGuncelle = (idx: number, ek: Partial<KalemForm>) =>
    setKalemler((l) => l.map((x, i) => (i === idx ? { ...x, ...ek } : x)));
  const kalemSil = (idx: number) => setKalemler((l) => l.filter((_, i) => i !== idx));

  const vadeEkle = () => {
    const kalan = Math.max(0, anlasmaKurus - vadeToplam);
    setVadeler((l) => [...l, { vadeTarihi: anlasmaTarihi || bugun(), tutar: kalan ? kurustanMetin(kalan) : "", odemeTarihi: "", aciklama: "" }]);
  };
  const vadeGuncelle = (idx: number, ek: Partial<VadeForm>) =>
    setVadeler((l) => l.map((x, i) => (i === idx ? { ...x, ...ek } : x)));
  const vadeSil = (idx: number) => setVadeler((l) => l.filter((_, i) => i !== idx));

  const kaydet = async () => {
    setMesgul(true);
    try {
      const kList: ArabuluculukKalem[] = kalemler.map((k, i) => ({
        yon: k.yon, tur: k.tur, ad: k.ad, kaynak: k.kaynak, tutarKurus: kurus(k.tutar), aciklama: k.aciklama || null, sira: i + 1,
      }));
      const vList: ArabuluculukVade[] = vadeler.map((v, i) => ({
        vadeTarihi: v.vadeTarihi, tutarKurus: kurus(v.tutar), odemeTarihi: v.odemeTarihi || null, aciklama: v.aciklama || null, sira: i + 1,
      }));
      await window.api["hukuk:arabuluculukKaydet"](firmaId, {
        id: kayit?.id ?? null,
        personelId,
        basvurucu: basvurucu.trim() || null,
        basvuruTarihi: basvuru,
        arabulucu: arabulucu.trim() || null,
        buroDosyaNo: dosyaNo.trim() || null,
        toplantiTarihi: toplanti || null,
        durum,
        anlasmaTarihi: anlasmaTarihi || null,
        anlasmaTutarKurus: elleTutar.trim() ? kurus(elleTutar) : null,
        odemeVadesi: vList[0]?.vadeTarihi ?? null,
        odemeTarihi: null,
        bordroDonemi: bordroDonemi || null,
        arabulucuUcretPayi: ucretPayi,
        arabulucuUcretKurus: ucretTutar.trim() ? kurus(ucretTutar) : null,
        aciklama: aciklama.trim() || null,
        kalemler: kList,
        vadeler: vList,
      });
      toast.success("Arabuluculuk kaydı kaydedildi");
      await kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const kalemTablosu = (baslik: string, yon: "HAKEDİŞ" | "KESİNTİ", satirlar: Array<KalemForm & { idx: number }>, toplam: number, renki: string) => (
    <div className="rounded-md border">
      <div className="flex items-center justify-between border-b bg-muted/60 px-3 py-1.5">
        <span className={cn("text-xs font-semibold", renki)}>{baslik}</span>
        <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => kalemEkle(yon)}><Plus /> Ekle</Button>
      </div>
      <div className="divide-y">
        {satirlar.map((k) => (
          <div key={k.idx} className="grid grid-cols-12 items-center gap-1.5 px-2 py-1.5 text-xs">
            <div className="col-span-2">
              <Secim
                deger={k.tur}
                degisti={(v) => v && kalemGuncelle(k.idx, { tur: v as ArabuluculukKalemTuru })}
                secenekler={yon === "HAKEDİŞ" ? HAKEDIS_TURLERI : KESINTI_TURLERI}
              />
            </div>
            <Input className="col-span-3 h-7 text-xs" placeholder="Kalem adı" value={k.ad} onChange={(e) => kalemGuncelle(k.idx, { ad: e.target.value })} />
            <div className="col-span-1">
              <span className={cn("inline-block rounded px-1.5 py-0.5 text-[10px] font-medium",
                k.kaynak === "BORDRO" ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" : k.kaynak === "KIDEM" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                {KAYNAK_ETIKET[k.kaynak]}
              </span>
            </div>
            <Input className="col-span-2 h-7 text-right text-xs tabular" placeholder="0,00" value={k.tutar} onChange={(e) => kalemGuncelle(k.idx, { tutar: e.target.value })} />
            <Input className="col-span-3 h-7 text-xs" placeholder="Açıklama" value={k.aciklama} onChange={(e) => kalemGuncelle(k.idx, { aciklama: e.target.value })} />
            <div className="col-span-1 text-right">
              <Button type="button" size="icon" variant="ghost" className="size-6 text-destructive" onClick={() => kalemSil(k.idx)}><Trash2 className="size-3.5" /></Button>
            </div>
          </div>
        ))}
        {!satirlar.length && <div className="px-3 py-2 text-xs text-muted-foreground">Kalem yok.</div>}
      </div>
      <div className="flex justify-between border-t bg-muted/30 px-3 py-1 text-xs font-semibold">
        <span>TOPLAM</span>
        <span className="tabular">{kurusMetni(toplam)}</span>
      </div>
    </div>
  );

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl" data-hukuk-arab-form>
        <DialogHeader>
          <DialogTitle>{kayit ? "Arabuluculuk anlaşması" : "Yeni arabuluculuk kaydı"}</DialogTitle>
          <DialogDescription>Çıkış tazminatları, ilgili ay bordrosu, kesintiler ve vade planı anlaşma dökümünde toplanır.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="col-span-2 grid gap-1">
              <Label className="text-xs">Personel (varsa)</Label>
              <PersonelSecici personeller={personeller} deger={personelId} degisti={setPersonelId} />
            </div>
            <div className="col-span-2 grid gap-1">
              <Label className="text-xs">Başvurucu (personel dışıysa)</Label>
              <Input className="h-8" value={basvurucu} onChange={(e) => setBasvurucu(e.target.value)} />
            </div>
            {personel && (
              <div className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 rounded bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground sm:col-span-4">
                <span>TC: <strong className="text-foreground">{personel.tc_kimlik_no ?? "—"}</strong></span>
                <span>İşe giriş: <strong className="text-foreground">{trTarih(personel.ise_giris)}</strong></span>
                <span>Çıkış: <strong className="text-foreground">{trTarih(personel.isten_cikis)}</strong></span>
                {personel.departman && <span>Bölüm: <strong className="text-foreground">{personel.departman}</strong></span>}
              </div>
            )}
            <div className="grid gap-1"><Label className="text-xs">Başvuru tarihi</Label><Input type="date" className="h-8" value={basvuru} onChange={(e) => setBasvuru(e.target.value)} /></div>
            <div className="grid gap-1"><Label className="text-xs">Arabulucu</Label><Input className="h-8" value={arabulucu} onChange={(e) => setArabulucu(e.target.value)} /></div>
            <div className="grid gap-1"><Label className="text-xs">Büro / dosya no</Label><Input className="h-8" value={dosyaNo} onChange={(e) => setDosyaNo(e.target.value)} /></div>
            <div className="grid gap-1"><Label className="text-xs">Toplantı tarihi</Label><Input type="date" className="h-8" value={toplanti} onChange={(e) => setToplanti(e.target.value)} /></div>
            <div className="grid gap-1">
              <Label className="text-xs">Durum</Label>
              <Secim deger={durum} degisti={(v) => setDurum((v ?? "BAŞVURU") as (typeof ARABULUCULUK_DURUMLARI)[number])} secenekler={[...ARABULUCULUK_DURUMLARI]} />
            </div>
            <div className="grid gap-1"><Label className="text-xs">Anlaşma tarihi</Label><Input type="date" className="h-8" value={anlasmaTarihi} onChange={(e) => setAnlasmaTarihi(e.target.value)} /></div>
            <div className="grid gap-1">
              <Label className="text-xs">Arabulucu ücret payı</Label>
              <Secim deger={ucretPayi} degisti={(v) => setUcretPayi((v as ArabulucuUcretPayi | null) ?? null)} bos="Seçilmedi" secenekler={PAY_SECENEKLERI} />
            </div>
            <div className="grid gap-1"><Label className="text-xs">Arabulucu ücreti (TL)</Label><Input className="h-8" placeholder="0,00" value={ucretTutar} onChange={(e) => setUcretTutar(e.target.value)} /></div>
          </div>

          <div className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/30 p-2.5">
            <div className="grid gap-1">
              <Label className="text-xs">Bağlı bordro ayı (anlaşmaya dahil)</Label>
              <Input type="month" className="h-8 w-40" value={bordroDonemi} onChange={(e) => { setBordroDonemi(e.target.value); setBordroNetKurus(null); }} />
            </div>
            <Button type="button" size="sm" variant="outline" disabled={mesgul || !personelId} onClick={() => void bordrodanGetir()}>
              <Download /> Bordro &amp; Çıkıştan Getir
            </Button>
            {bordroDonemi && (durum === "ANLAŞMA" || durum === "KAPANDI") && (
              <span className="text-xs text-muted-foreground">Bu ayın normal banka ödeme listesine çıkmaz.</span>
            )}
          </div>

          {kalemTablosu("HAKEDİŞLER", "HAKEDİŞ", hakedisler, hakedisToplam, "text-emerald-700 dark:text-emerald-400")}
          {kalemTablosu("KESİNTİLER", "KESİNTİ", kesintiler, kesintiToplam, "text-red-700 dark:text-red-400")}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold">ANLAŞMA TUTARI:</span>
              {kalemler.length > 0 ? (
                <span className="text-base font-bold tabular">{kurusMetni(anlasmaKurus)}</span>
              ) : (
                <Input className="h-8 w-36 text-right font-semibold tabular" placeholder="0,00" value={elleTutar} onChange={(e) => setElleTutar(e.target.value)} />
              )}
            </div>
            {bordroDonemi && bordroNetKurus !== null && (
              <div className="flex items-center gap-1.5 text-xs">
                {kalemBordroNet === bordroNetKurus ? (
                  <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="size-3.5" /> {bordroDonemi} bordro netiyle uyumlu ({kurusMetni(bordroNetKurus)})
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="size-3.5" /> Bordro neti {kurusMetni(bordroNetKurus)}, kalemlerdeki {kurusMetni(kalemBordroNet)}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-md border">
            <div className="flex items-center justify-between border-b bg-muted/60 px-3 py-1.5">
              <span className="text-xs font-semibold">ÖDEME VADELERİ ({vadeler.length})</span>
              <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={vadeEkle}><Plus /> Vade ekle</Button>
            </div>
            <div className="divide-y">
              {vadeler.map((v, i) => (
                <div key={i} className="grid grid-cols-12 items-center gap-1.5 px-2 py-1.5 text-xs">
                  <Input type="date" className="col-span-3 h-7 text-xs" value={v.vadeTarihi} onChange={(e) => vadeGuncelle(i, { vadeTarihi: e.target.value })} />
                  <Input className="col-span-3 h-7 text-right text-xs tabular" placeholder="0,00" value={v.tutar} onChange={(e) => vadeGuncelle(i, { tutar: e.target.value })} />
                  <Input type="date" className="col-span-3 h-7 text-xs" title="Ödeme tarihi (boşsa bekliyor)" value={v.odemeTarihi} onChange={(e) => vadeGuncelle(i, { odemeTarihi: e.target.value })} />
                  <Input className="col-span-2 h-7 text-xs" placeholder="Not" value={v.aciklama} onChange={(e) => vadeGuncelle(i, { aciklama: e.target.value })} />
                  <div className="col-span-1 text-right">
                    <Button type="button" size="icon" variant="ghost" className="size-6 text-destructive" onClick={() => vadeSil(i)}><Trash2 className="size-3.5" /></Button>
                  </div>
                </div>
              ))}
              {!vadeler.length && <div className="px-3 py-2 text-xs text-muted-foreground">Vade girilmedi.</div>}
            </div>
            {vadeler.length > 0 && (
              <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-1 text-xs">
                <span className="font-semibold">VADE TOPLAMI: <span className="tabular">{kurusMetni(vadeToplam)}</span></span>
                {vadeToplam !== anlasmaKurus && (
                  <span className="text-amber-700 dark:text-amber-400">Anlaşma tutarından fark: {kurusMetni(vadeToplam - anlasmaKurus)}</span>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-1">
            <Label className="text-xs">Anlaşma açıklaması</Label>
            <Input className="h-8" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
