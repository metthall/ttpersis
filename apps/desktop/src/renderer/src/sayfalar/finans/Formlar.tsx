/**
 * Finans modülü formları (Faz 10e): yeni/düzenle ödeme penceresi, kısmi/tam ödeme hareketleri ve toplu ödeme onayı.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import {
  FINANS_TURLERI,
  type FinansHareketSatiri, type FinansOdemeDurumu, type FinansOdemeSatiri,
  type FinansOdemeTuru, type Firma, type Personel,
} from "../../../../shared/api";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const buDonem = () => bugun().slice(0, 7);
const trTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");
const kurusTl = (k: number) => tl((k / 100).toFixed(2));

export function FinansOdemeModal({
  kayit, firmalar, varsayilanFirmaId, kapat, kaydedildi,
}: {
  kayit: FinansOdemeSatiri | null;
  firmalar: Firma[];
  varsayilanFirmaId: number | null;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const ilkFirma = kayit?.firmaId ?? varsayilanFirmaId ?? firmalar[0]?.id ?? 0;
  const [firmaId, setFirmaId] = useState<number>(ilkFirma);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [personelId, setPersonelId] = useState<number | null>(kayit?.personelId ?? null);
  const [tur, setTur] = useState<FinansOdemeTuru>(kayit?.tur ?? "DIGER");
  const [donem, setDonem] = useState(kayit?.donem ?? buDonem());
  const [baslik, setBaslik] = useState(kayit?.baslik ?? "");
  const [alici, setAlici] = useState(kayit?.alici ?? "");
  const [aliciIban, setAliciIban] = useState(kayit?.aliciIban ?? "");
  const [vadeTarihi, setVadeTarihi] = useState(kayit?.vadeTarihi ?? bugun());
  const [tutar, setTutar] = useState(kayit ? kurustanMetin(kayit.tutarKurus) : "");
  const [durum, setDurum] = useState<FinansOdemeDurumu>(kayit?.durum ?? "PLANLANDI");
  const [aciklama, setAciklama] = useState(kayit?.aciklama ?? "");
  const [mesgul, setMesgul] = useState(false);

  useEffect(() => {
    if (!firmaId) return;
    window.api["kayit:liste"]("personel", { firma_id: firmaId }, ["soyad", "ad"])
      .then(setPersoneller)
      .catch(() => setPersoneller([]));
  }, [firmaId]);

  const personelSec = (id: number | null) => {
    setPersonelId(id);
    if (!id) return;
    const p = personeller.find((x) => x.id === id);
    if (!p) return;
    if (!alici.trim()) setAlici(`${p.ad} ${p.soyad}`);
    if (!aliciIban.trim() && p.iban) setAliciIban(p.iban);
  };

  const kaydet = async () => {
    if (!firmaId) return void toast.error("Firma seçin");
    if (!baslik.trim()) return void toast.error("Ödeme başlığı yazın");
    setMesgul(true);
    try {
      const tutarKurus = metindenKurus(tutar || "0");
      await window.api["finans:kaydet"]({
        id: kayit?.id,
        firmaId,
        personelId,
        tur,
        donem: donem.trim() || null,
        baslik: baslik.trim(),
        alici: alici.trim() || null,
        aliciIban: aliciIban.trim() || null,
        vadeTarihi,
        tutarKurus,
        durum,
        aciklama: aciklama.trim() || null,
      });
      toast.success(kayit ? "Finans ödemesi güncellendi" : "Yeni finans ödemesi eklendi");
      await kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const hareketVar = (kayit?.odenenKurus ?? 0) > 0;

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-2xl" data-finans-odeme-form>
        <DialogHeader>
          <DialogTitle>{kayit ? "Finans ödemesini düzenle" : "Yeni finans ödemesi"}</DialogTitle>
          <DialogDescription>
            {kayit?.kaynakTuru && kayit.kaynakTuru !== "ELLE"
              ? `Kaynak: ${kayit.kaynakTuru} (${kayit.kaynakAnahtar ?? ""}) — açık kalem tutar ve vadesi değiştirilebilir.`
              : "Bordro dışı veya ek ödeme yükümlülüğü ekleyin."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="grid gap-1">
            <Label className="text-xs">Firma</Label>
            <Secim
              deger={String(firmaId)}
              degisti={(v) => { if (v) { setFirmaId(Number(v)); setPersonelId(null); } }}
              devreDisi={!!kayit}
              secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} · ${f.unvan}` }))}
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Ödeme türü</Label>
            <Secim
              deger={tur}
              degisti={(v) => setTur((v ?? "DIGER") as FinansOdemeTuru)}
              secenekler={FINANS_TURLERI.map((t) => ({ deger: t.kod, etiket: t.ad }))}
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Dönem (YYYY-AA)</Label>
            <Input type="month" className="h-8" value={donem} onChange={(e) => setDonem(e.target.value)} />
          </div>
          <div className="grid gap-1 sm:col-span-2">
            <Label className="text-xs">Başlık / açıklama</Label>
            <Input className="h-8" placeholder="Örn. Ekim maaş, SGK prim ödemesi, kıdem taksiti…" value={baslik} onChange={(e) => setBaslik(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Tutar (TL)</Label>
            <Input className="h-8 text-right tabular" placeholder="0,00" value={tutar} onChange={(e) => setTutar(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Vade tarihi</Label>
            <Input type="date" className="h-8" value={vadeTarihi} onChange={(e) => setVadeTarihi(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Durum</Label>
            <Secim
              deger={durum}
              devreDisi={hareketVar && durum !== "IPTAL"}
              degisti={(v) => setDurum((v ?? "PLANLANDI") as FinansOdemeDurumu)}
              secenekler={[
                { deger: "PLANLANDI", etiket: "Planlandı" },
                { deger: "ONAYLANDI", etiket: "Onaylandı" },
                ...(hareketVar ? [{ deger: "KISMI", etiket: "Kısmi Ödendi" }, { deger: "ODENDI", etiket: "Ödendi" }] : []),
                { deger: "IPTAL", etiket: "İptal" },
              ]}
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">İlgili personel (isteğe bağlı)</Label>
            <PersonelSecici personeller={personeller} deger={personelId} degisti={personelSec} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Alıcı</Label>
            <Input className="h-8" placeholder="Kurum, kişi veya icra dairesi" value={alici} onChange={(e) => setAlici(e.target.value)} />
          </div>
          <div className="grid gap-1 sm:col-span-2">
            <Label className="text-xs">Alıcı IBAN</Label>
            <Input className="h-8 font-mono text-xs" placeholder="TR…" value={aliciIban} onChange={(e) => setAliciIban(e.target.value)} />
          </div>
          <div className="grid gap-1 sm:col-span-3">
            <Label className="text-xs">Not / açıklama</Label>
            <Input className="h-8" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FinansHareketModal({
  odeme, hareketler, saltOkunur, kapat, kaydedildi,
}: {
  odeme: FinansOdemeSatiri;
  hareketler: FinansHareketSatiri[];
  saltOkunur: boolean;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const mevcutHareketler = hareketler.filter((h) => h.odemeId === odeme.id);
  const [tarih, setTarih] = useState(bugun());
  const [tutar, setTutar] = useState(odeme.kalanKurus > 0 ? kurustanMetin(odeme.kalanKurus) : "");
  const [banka, setBanka] = useState(odeme.banka ?? "");
  const [dekontNo, setDekontNo] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const [odemeKanali,setOdemeKanali]=useState<'FINANS_TALIMATI'|'IK_MAAS_HESABI'>('FINANS_TALIMATI');

  const [dagilim,setDagilim]=useState<Array<{personelId:number;personelAd:string;kalanKurus:number;metin:string}>>([]);
  const [dagilimHatasi,setDagilimHatasi]=useState<string|null>(null);
  useEffect(()=>{let etkin=true;window.api['finans:maasDagilimi'](odeme.id).then(x=>{if(etkin)setDagilim(x.map(p=>({...p,metin:kurustanMetin(p.kalanKurus)})));}).catch(e=>{if(etkin)setDagilimHatasi(hataMesaji(e));});return()=>{etkin=false;};},[odeme.id]);
  const ekle = async () => {
    setMesgul(true);
    try {
      const tutarKurus = metindenKurus(tutar || "0");
      if (tutarKurus <= 0) return void toast.error("Ödeme tutarı 0'dan büyük olmalı");
      await window.api["finans:hareketEkle"](odeme.id, {
        tarih, odemeKanali,
        maasDagilimi:dagilim.map(p=>({personelId:p.personelId,tutarKurus:metindenKurus(p.metin||"0")})).filter(p=>p.tutarKurus>0),
        tutarKurus,
        banka: banka.trim() || null,
        dekontNo: dekontNo.trim() || null,
        aciklama: aciklama.trim() || null,
      });
      toast.success("Ödeme hareketi kaydedildi");
      await kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const hareketSil = async (id: number) => {
    setMesgul(true);
    try {
      await window.api["finans:hareketSil"](id);
      toast.success("Ödeme hareketi silindi");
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
      <DialogContent className="sm:max-w-xl" data-finans-hareket-form>
        <DialogHeader>
          <DialogTitle>Ödeme hareketi — {odeme.baslik}</DialogTitle>
          <DialogDescription>
            {odeme.firmaKod} · Vade {trTarih(odeme.vadeTarihi)} · Planlanan {kurusTl(odeme.tutarKurus)} TL · Kalan{" "}
            <span className="font-semibold text-foreground">{kurusTl(odeme.kalanKurus)} TL</span>
          </DialogDescription>
        </DialogHeader>

        {!saltOkunur && odeme.durum !== "IPTAL" && (
          <div className="grid grid-cols-1 gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label className="text-xs">Ödeme tarihi</Label>
              <Input type="date" className="h-8" value={tarih} onChange={(e) => setTarih(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Ödenen tutar (TL)</Label>
              <Input className="h-8 text-right tabular" value={tutar} onChange={(e) => setTutar(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Ödeme kanalı</Label>
              <Secim deger={odemeKanali} degisti={v=>setOdemeKanali(v as typeof odemeKanali)} secenekler={[{deger:'FINANS_TALIMATI',etiket:'Finans Talimatı'},{deger:'IK_MAAS_HESABI',etiket:'İK Maaş Hesabı'}]}/>
              <Label className="text-xs">Banka / hesap</Label>
              <Input className="h-8" placeholder="Örn. Garanti TL, Akbank…" value={banka} onChange={(e) => setBanka(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Dekont / referans no</Label>
              <Input className="h-8" placeholder="EFT / Havale no" value={dekontNo} onChange={(e) => setDekontNo(e.target.value)} />
            </div>
            <div className="grid gap-1 sm:col-span-2">
              <Label className="text-xs">Açıklama</Label>
              <Input className="h-8" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            </div>
            {dagilimHatasi&&<p role="alert" className="text-destructive sm:col-span-2">{dagilimHatasi}</p>}
            {!!dagilim.length&&<div className="max-h-48 overflow-auto space-y-2 sm:col-span-2"><p className="text-xs">Maaş ödemesini kişiyle eşleyin. Kısmi ödemede yalnız ödenen kişi tutarlarını girin.</p>{dagilim.map((p,i)=><label key={p.personelId} className="flex items-center gap-2 text-xs"><span className="flex-1">{p.personelAd} · Kalan {kurusTl(p.kalanKurus)}</span><Input className="h-8 w-32" aria-label={`${p.personelAd} ödenen tutar`} value={p.metin} onChange={e=>setDagilim(l=>l.map((x,j)=>i===j?{...x,metin:e.target.value}:x))}/></label>)}</div>}
            <div className="flex justify-end sm:col-span-2">
              <Button size="sm" disabled={mesgul} onClick={() => void ekle()}>Ödeme kaydet</Button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">Önceki ödeme hareketleri ({mevcutHareketler.length})</div>
          {mevcutHareketler.length === 0 ? (
            <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Henüz ödeme hareketi yok.</div>
          ) : (
            <div className="max-h-48 overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/40 text-left text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">Tarih</th>
                    <th className="px-2.5 py-1.5 font-medium">Banka / Dekont</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">Tutar</th>
                    {!saltOkunur && <th className="w-8 px-1.5 py-1.5" />}
                  </tr>
                </thead>
                <tbody>
                  {mevcutHareketler.map((h) => (
                    <tr key={h.id} className="border-b last:border-b-0">
                      <td className="px-2.5 py-1.5 tabular">{trTarih(h.tarih)}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="text-[11px]">{h.odemeKanali==='IK_MAAS_HESABI'?'İK Maaş Hesabı':'Finans Talimatı'}</div><div>{[h.banka, h.dekontNo].filter(Boolean).join(" · ") || "—"}</div>
                        {h.aciklama && <div className="text-[11px] text-muted-foreground">{h.aciklama}</div>}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular">{kurusTl(h.tutarKurus)} TL</td>
                      {!saltOkunur && (
                        <td className="px-1.5 py-1.5 text-right">
                          <Button size="icon" variant="ghost" className="size-6 text-destructive" title="Hareketi sil" disabled={mesgul}
                            onClick={() => void hareketSil(h.id)}>
                            <Trash2 className="size-3" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>Kapat</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FinansTopluOdeModal({
  idler, toplamKalanKurus, kapat, kaydedildi,
}: {
  idler: number[];
  toplamKalanKurus: number;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const [tarih, setTarih] = useState(bugun());
  const [banka, setBanka] = useState("");
  const [dekontNo, setDekontNo] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const [odemeKanali,setOdemeKanali]=useState<'FINANS_TALIMATI'|'IK_MAAS_HESABI'>('FINANS_TALIMATI');

  const onayla = async () => {
    setMesgul(true);
    try {
      const n = await window.api["finans:topluOde"](idler, {
        tarih, odemeKanali,
        banka: banka.trim() || null,
        dekontNo: dekontNo.trim() || null,
        aciklama: aciklama.trim() || null,
      });
      toast.success(`${n} ödeme ödendi olarak kaydedildi`);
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
          <DialogTitle>Seçili ödemeleri tamamla ({idler.length} kalem)</DialogTitle>
          <DialogDescription>
            Toplam kalan tutar: <span className="font-semibold text-foreground">{kurusTl(toplamKalanKurus)} TL</span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1"><Label className="text-xs">Ödeme tarihi</Label><Input type="date" className="h-8" value={tarih} onChange={(e) => setTarih(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Ödeme kanalı</Label><Secim deger={odemeKanali} degisti={v=>setOdemeKanali(v as typeof odemeKanali)} secenekler={[{deger:'FINANS_TALIMATI',etiket:'Finans Talimatı'},{deger:'IK_MAAS_HESABI',etiket:'İK Maaş Hesabı'}]}/><Label className="text-xs">Banka / hesap</Label><Input className="h-8" value={banka} onChange={(e) => setBanka(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Dekont / referans</Label><Input className="h-8" value={dekontNo} onChange={(e) => setDekontNo(e.target.value)} /></div>
          <div className="grid gap-1"><Label className="text-xs">Açıklama</Label><Input className="h-8" value={aciklama} onChange={(e) => setAciklama(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void onayla()}>Tamamını Ödendi İşaretle</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
