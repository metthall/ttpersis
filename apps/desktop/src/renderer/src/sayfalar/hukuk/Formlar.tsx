/**
 * Hukuki Takip (Faz 10c) formları: İcra/Nafaka düzenleme, Arabuluculuk düzenleme ve Hukuki Word belge üretimi.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FileSignature } from "lucide-react";
import {
  ICRA_DURUMLARI,
  type IcraDosyasi, type IcraTakipSatiri, type Personel, type SablonBilgisi,
} from "../../../../shared/api";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";

const buAy = () => new Date().toISOString().slice(0, 7);

const oranMetin = (o: string) => (o === "0.25" ? "1/4" : String(Number(o) * 100).replace(".", ",") + "%");
function oranCoz(m: string): string {
  const t = m.trim().replace(",", ".");
  if (/^1\/\d+$/.test(t)) return String(1 / Number(t.slice(2)));
  if (t.endsWith("%")) return String(Number(t.slice(0, -1)) / 100);
  return String(Number(t));
}
function cevapOner(teblig: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(teblig)) return "";
  const d = new Date(`${teblig}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

export function IcraFormPenceresi({
  kayit, personeller, kapat, kaydedildi,
}: {
  kayit: IcraTakipSatiri | null; personeller: Personel[]; kapat: () => void; kaydedildi: () => Promise<void>;
}) {
  const [personelId, setPersonelId] = useState<number | null>(kayit?.personelId ?? null);
  const [tur, setTur] = useState<"HACİZ" | "NAFAKA">(kayit?.tur ?? "HACİZ");
  const [sira, setSira] = useState(String(kayit?.sira ?? 1));
  const [daire, setDaire] = useState(kayit?.icraDairesi ?? "");
  const [dosyaNo, setDosyaNo] = useState(kayit?.dosyaNo ?? "");
  const [alacakli, setAlacakli] = useState(kayit?.alacakli ?? "");
  const [toplamBorc, setToplamBorc] = useState(kayit?.toplamBorcKurus == null ? "" : kurustanMetin(kayit.toplamBorcKurus));
  const [oran, setOran] = useState(kayit ? oranMetin(kayit.oran) : "1/4");
  const [aylikTutar, setAylikTutar] = useState(kayit?.aylikTutarKurus == null ? "" : kurustanMetin(kayit.aylikTutarKurus));
  const [baslangic, setBaslangic] = useState(kayit?.baslangic ?? buAy());
  const [bitis, setBitis] = useState(kayit?.bitis ?? "");
  const [teblig, setTeblig] = useState(kayit?.tebligTarihi ?? "");
  const [cevapSon, setCevapSon] = useState(kayit?.cevapSonTarihi ?? "");
  const [cevapTarihi, setCevapTarihi] = useState(kayit?.cevapTarihi ?? "");
  const [durum, setDurum] = useState<(typeof ICRA_DURUMLARI)[number]>(kayit?.durum ?? "AÇIK");
  const [iban, setIban] = useState(kayit?.icraIban ?? "");
  const [aciklama, setAciklama] = useState(kayit?.aciklama ?? "");
  const [aktif, setAktif] = useState(kayit ? kayit.aktif : true);
  const [mesgul, setMesgul] = useState(false);

  const kaydet = async () => {
    if (!personelId) return void toast.error("Personel seçin");
    setMesgul(true);
    try {
      const kurus = (v: string) => (v.trim() ? metindenKurus(v) : null);
      const veri: Partial<IcraDosyasi> = {
        personel_id: personelId, tur, sira: Number(sira || 1),
        icra_dairesi: daire.trim() || null, dosya_no: dosyaNo.trim() || null, alacakli: alacakli.trim() || null,
        toplam_borc_kurus: kurus(toplamBorc), oran: oranCoz(oran || "1/4"), aylik_tutar_kurus: kurus(aylikTutar),
        baslangic, bitis: bitis || null, teblig_tarihi: teblig || null, cevap_son_tarihi: cevapSon || null,
        cevap_tarihi: cevapTarihi || null, durum, icra_iban: iban.trim() || null, aciklama: aciklama.trim() || null,
        aktif: aktif ? 1 : 0,
      };
      if (kayit) await window.api["kayit:guncelle"]("icra_dosyasi", kayit.id, veri);
      else await window.api["kayit:ekle"]("icra_dosyasi", veri);
      toast.success("İcra / nafaka dosyası kaydedildi");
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
      <DialogContent className="sm:max-w-2xl" data-hukuk-icra-form>
        <DialogHeader>
          <DialogTitle>{kayit ? "İcra / nafaka dosyasını düzenle" : "Yeni icra / nafaka dosyası"}</DialogTitle>
          <DialogDescription>Bordroda kesinti otomatik hesaplanır; tebliğ ve cevap tarihleri süre takibinde listelenir.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 grid gap-1 sm:col-span-2">
            <Label className="text-xs">Personel</Label>
            <PersonelSecici personeller={personeller} deger={personelId} degisti={setPersonelId} devreDisi={!!kayit} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Tür</Label>
            <Secim deger={tur} degisti={(v) => setTur((v ?? "HACİZ") as "HACİZ" | "NAFAKA")}
              secenekler={[{ deger: "HACİZ", etiket: "Haciz (icra)" }, { deger: "NAFAKA", etiket: "Nafaka" }]} />
          </div>
          <div className="grid gap-1"><Label className="text-xs">Sıra</Label><Input type="number" className="h-8" value={sira} onChange={(e) => setSira(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">İcra dairesi</Label><Input className="h-8" value={daire} onChange={(e) => setDaire(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Dosya no</Label><Input className="h-8" value={dosyaNo} onChange={(e) => setDosyaNo(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Alacaklı</Label><Input className="h-8" value={alacakli} onChange={(e) => setAlacakli(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Toplam borç (TL)</Label><Input className="h-8" placeholder="boş: sınırsız" value={toplamBorc} onChange={(e) => setToplamBorc(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">{tur === "NAFAKA" ? "Aylık nafaka (TL)" : "Aylık sabit tutar"}</Label><Input className="h-8" placeholder={tur === "NAFAKA" ? "" : "boş: oran kadar"} value={aylikTutar} onChange={(e) => setAylikTutar(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Aylık oran</Label><Input className="h-8" disabled={tur === "NAFAKA"} value={oran} onChange={(e) => setOran(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Başlangıç ayı</Label><Input type="month" className="h-8" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Bitiş ayı</Label><Input type="month" className="h-8" value={bitis} onChange={(e) => setBitis(e.target.value)} /></div>
          <div className="grid gap-1">
            <Label className="text-xs">Tebliğ tarihi</Label>
            <Input type="date" className="h-8" value={teblig} onChange={(e) => {
              const v = e.target.value;
              setTeblig(v);
              if (!cevapSon && v) setCevapSon(cevapOner(v));
            }} />
          </div>
          <div className="grid gap-1"><Label className="text-xs">Cevap son tarihi (+7 gün)</Label><Input type="date" className="h-8" value={cevapSon} onChange={(e) => setCevapSon(e.target.value)} /></div>
          <div className="grid gap-1">
            <Label className="text-xs">Cevap tarihi</Label>
            <Input type="date" className="h-8" value={cevapTarihi} onChange={(e) => {
              const v = e.target.value;
              setCevapTarihi(v);
              if (v && durum === "AÇIK") setDurum("CEVAPLANDI");
            }} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Durum</Label>
            <Secim deger={durum} degisti={(v) => setDurum((v ?? "AÇIK") as (typeof ICRA_DURUMLARI)[number])} secenekler={[...ICRA_DURUMLARI]} />
          </div>
          <div className="col-span-2 grid gap-1"><Label className="text-xs">İcra IBAN</Label><Input className="h-8" placeholder="TR..." value={iban} onChange={(e) => setIban(e.target.value)} /></div>
          <div className="col-span-2 grid gap-1"><Label className="text-xs">Açıklama</Label><Input className="h-8" value={aciklama} onChange={(e) => setAciklama(e.target.value)} /></div>
          <label className="flex items-end gap-2 pb-1.5 text-sm">
            <Checkbox checked={aktif} onCheckedChange={(v) => setAktif(v === true)} /> Bordroda aktif
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HukukiBelgePenceresi({
  firmaId, personelId, icraId, arabuluculukId, baslik, kapat,
}: {
  firmaId: number; personelId: number; icraId?: number; arabuluculukId?: number; baslik: string; kapat: () => void;
}) {
  const [sablonlar, setSablonlar] = useState<SablonBilgisi[]>([]);
  const [sablonId, setSablonId] = useState<number | null>(null);
  const [pdf, setPdf] = useState(false);
  const [ozluk, setOzluk] = useState(true);
  const [mesgul, setMesgul] = useState(false);

  useEffect(() => {
    void window.api["sablon:liste"](firmaId).then((l) => {
      const aktif = l.filter((s) => s.aktif === 1);
      const hukuki = aktif.filter((s) => s.tur === "HUKUKİ");
      const sec = icraId ? hukuki.find((s) => s.dosya_adi.includes("icra")) : hukuki.find((s) => s.dosya_adi.includes("arabuluculuk"));
      setSablonlar(aktif);
      setSablonId((sec ?? hukuki[0] ?? aktif[0])?.id ?? null);
    }).catch((e) => toast.error(hataMesaji(e)));
  }, [firmaId, icraId]);

  const uret = async () => {
    if (!sablonId) return;
    setMesgul(true);
    try {
      const r = await window.api["belge:uret"]({
        sablonId, personelIdler: [personelId], icraId: icraId ?? null, arabuluculukId: arabuluculukId ?? null, pdf, ozluk,
      });
      if (!r) return;
      if (r.hatalar.length) toast.error(r.hatalar.join(" · "));
      else toast.success("Belge üretildi");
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
          <DialogTitle>Belge üret · {baslik}</DialogTitle>
          <DialogDescription>Seçili şablon bu kaydın ve personelin bilgileriyle doldurulup seçeceğiniz klasöre kaydedilir.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Word şablonu</Label>
            <Secim
              deger={sablonId ? String(sablonId) : null}
              degisti={(v) => setSablonId(v ? Number(v) : null)}
              secenekler={sablonlar.map((s) => ({ deger: String(s.id), etiket: `${s.ad} (${s.tur})` }))}
            />
          </div>
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={pdf} onCheckedChange={(v) => setPdf(v === true)} /> PDF'e de çevir (Word veya LibreOffice gerekir)</label>
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={ozluk} onCheckedChange={(v) => setOzluk(v === true)} /> Personelin özlük dosyasına da ekle</label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul || !sablonId} onClick={() => void uret()}><FileSignature /> Üret</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
