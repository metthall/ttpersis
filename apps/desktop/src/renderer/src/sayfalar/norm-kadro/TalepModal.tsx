/** İşe alım / açık pozisyon talebi ekleme ve düzenleme penceresi. */
import { useState } from "react";
import { toast } from "sonner";
import type { NormKadroSatiri, NormTalep, NormTalepDurum, NormTalepOncelik } from "@bordro/db/tipler";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { TALEP_DURUMLARI, TALEP_DURUM_ETIKET, TALEP_ONCELIKLERI, TALEP_ONCELIK_ETIKET } from "./ortak";

export function TalepModal({
  lokasyonlar,
  gorevSecenekleri,
  baslangic,
  varsayilanLokasyonId,
  varsayilanGorevAd,
  varsayilanAdet,
  kapat,
  bitti,
}: {
  lokasyonlar: NormKadroSatiri[];
  gorevSecenekleri: Array<{ anahtar: string; ad: string; kisi: number }>;
  baslangic?: NormTalep | null;
  varsayilanLokasyonId?: number;
  varsayilanGorevAd?: string;
  varsayilanAdet?: number;
  kapat: () => void;
  bitti: () => Promise<void>;
}) {
  const [lokasyonId, setLokasyonId] = useState<string | null>(
    baslangic ? String(baslangic.lokasyonId) : varsayilanLokasyonId ? String(varsayilanLokasyonId) : null,
  );
  const [gorevAd, setGorevAd] = useState(baslangic?.gorevAd ?? varsayilanGorevAd ?? "");
  const [adet, setAdet] = useState(String(baslangic?.adet ?? Math.max(1, varsayilanAdet ?? 1)));
  const [oncelik, setOncelik] = useState<NormTalepOncelik>(baslangic?.oncelik ?? "NORMAL");
  const [durum, setDurum] = useState<NormTalepDurum>(baslangic?.durum ?? "TALEP");
  const [hedefTarih, setHedefTarih] = useState(baslangic?.hedefTarih ?? "");
  const [aciklama, setAciklama] = useState(baslangic?.aciklama ?? "");
  const [mesgul, setMesgul] = useState(false);

  const kaydet = async () => {
    if (!lokasyonId) { toast.error("Lokasyon seçin"); return; }
    if (!gorevAd.trim()) { toast.error("Görev / pozisyon adı girin"); return; }
    if (!/^\d+$/.test(adet.trim()) || Number(adet.trim()) < 1 || Number(adet.trim()) > 500) {
      toast.error("Adet 1–500 arasında bir tam sayı olmalı");
      return;
    }
    const nAdet = Number(adet.trim());
    setMesgul(true);
    try {
      await window.api["norm:talepKaydet"]({
        id: baslangic?.id ?? null,
        lokasyonId: Number(lokasyonId),
        gorevAd: gorevAd.trim(),
        adet: nAdet,
        oncelik,
        durum,
        hedefTarih: hedefTarih || null,
        aciklama: aciklama.trim() || null,
      });
      toast.success(baslangic ? "Talep güncellendi" : "İşe alım talebi oluşturuldu");
      kapat();
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && !mesgul && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{baslangic ? "Açık pozisyon talebini düzenle" : "Yeni işe alım / açık pozisyon talebi"}</DialogTitle>
          <DialogDescription>Eksik kadro için takip edilecek açık pozisyon kaydı açın.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label className="text-xs">Lokasyon</Label>
            <Secim
              deger={lokasyonId}
              degisti={setLokasyonId}
              secenekler={lokasyonlar.map((l) => ({ deger: String(l.id), etiket: `${l.kod} — ${l.ad} (${l.firmaKod})` }))}
              yerTutucu="Lokasyon seçin"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="talep-gorev" className="text-xs">Görev / pozisyon adı</Label>
            <Input
              id="talep-gorev"
              list="norm-gorev-onerileri"
              value={gorevAd}
              maxLength={120}
              onChange={(e) => setGorevAd(e.target.value)}
              placeholder="Ör. Mağaza Müdürü, Satış Danışmanı"
            />
            <datalist id="norm-gorev-onerileri">
              {gorevSecenekleri.map((g) => <option key={g.anahtar} value={g.ad} />)}
            </datalist>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="talep-adet" className="text-xs">Adet</Label>
              <Input id="talep-adet" type="number" min={1} max={500} value={adet} onChange={(e) => setAdet(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Öncelik</Label>
              <Secim
                deger={oncelik}
                degisti={(v) => v && setOncelik(v as NormTalepOncelik)}
                secenekler={TALEP_ONCELIKLERI.map((o) => ({ deger: o, etiket: TALEP_ONCELIK_ETIKET[o].ad }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Durum</Label>
              <Secim
                deger={durum}
                degisti={(v) => v && setDurum(v as NormTalepDurum)}
                secenekler={TALEP_DURUMLARI.map((d) => ({ deger: d, etiket: TALEP_DURUM_ETIKET[d].ad }))}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="talep-tarih" className="text-xs">Hedef işe başlama tarihi (isteğe bağlı)</Label>
            <Input id="talep-tarih" type="date" value={hedefTarih} onChange={(e) => setHedefTarih(e.target.value)} />
          </div>

          <div className="space-y-1">
            <Label htmlFor="talep-aciklama" className="text-xs">Açıklama</Label>
            <Textarea id="talep-aciklama" rows={3} maxLength={1000} value={aciklama} onChange={(e) => setAciklama(e.target.value)} placeholder="Vardiya, deneyim veya aciliyet notu" />
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" disabled={mesgul} onClick={kapat}>Vazgeç</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
