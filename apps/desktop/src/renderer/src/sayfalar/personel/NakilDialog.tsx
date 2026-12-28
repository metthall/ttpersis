/**
 * SGK işyeri değişimi (nakil): eski personel kartını kapatır, yeni şubede yeni kart açar.
 * Sicil kişide tek kalır, kıdem başlangıcı eski karttan devralınır (yeni kartta değiştirilebilir).
 */
import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import type { Lokasyon, Personel, Sube } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";

interface Props {
  acik: boolean;
  kapat: () => void;
  personel: Personel;
  subeler: Sube[];
  lokasyonlar: Lokasyon[];
  tamam: () => void;
}

const gunSonra = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export function NakilDialog({ acik, kapat, personel, subeler, lokasyonlar, tamam }: Props) {
  const [cikis, setCikis] = useState("");
  const [giris, setGiris] = useState("");
  const [subeId, setSubeId] = useState("");
  const [lokasyonId, setLokasyonId] = useState(personel.lokasyon_id ? String(personel.lokasyon_id) : "");
  const [bekle, setBekle] = useState(false);

  const kaydet = async () => {
    setBekle(true);
    try {
      await window.api["personel:nakil"](personel.id, {
        cikisTarihi: cikis, girisTarihi: giris, subeId: Number(subeId),
        lokasyonId: lokasyonId ? Number(lokasyonId) : null, cikisNedeni: "NAKİL",
      });
      toast.success("Nakil işlendi: eski kart kapandı, yeni kart açıldı");
      tamam();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setBekle(false);
    }
  };

  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>SGK işyeri değişimi (nakil)</DialogTitle>
          <DialogDescription>
            {personel.ad} {personel.soyad}: eski kart çıkış tarihiyle kapanır, seçilen şubede yeni kart açılır.
            Rotasyon (yalnız Kadro Lokasyonu değişimi) için Geçmiş sekmesini kullanın.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1">
            <Label>Eski kartta çıkış tarihi</Label>
            <Input type="date" value={cikis} onChange={(e) => { setCikis(e.target.value); if (!giris && e.target.value) setGiris(gunSonra(e.target.value)); }} />
          </div>
          <div className="space-y-1">
            <Label>Yeni kartta giriş tarihi</Label>
            <Input type="date" value={giris} onChange={(e) => setGiris(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Yeni SGK işyeri (şube)</Label>
            <Secim deger={subeId} degisti={(v) => setSubeId(v ?? "")} bos="Seçin"
              secenekler={subeler.filter((s) => s.id !== personel.sube_id).map((s) => ({ deger: String(s.id), etiket: s.ad }))} />
          </div>
          <div className="space-y-1">
            <Label>Kadro lokasyonu</Label>
            <Secim deger={lokasyonId} degisti={(v) => setLokasyonId(v ?? "")} bos="Aynı kalsın"
              secenekler={lokasyonlar.map((l) => ({ deger: String(l.id), etiket: l.ad }))} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={bekle || !cikis || !giris || !subeId}>
            {bekle && <Loader2 className="animate-spin" />} Nakli işle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
