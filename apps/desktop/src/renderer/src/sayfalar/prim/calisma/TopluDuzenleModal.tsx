/** İkramiye / Merkez – Depo: seçili kişilere toplu performans %, elle tutar veya not yazma. */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { metindenKurus } from "@/lib/dogrulama";

export function TopluDuzenleModal({
  calismaId,
  seciliIdler,
  kapat,
  bitti,
}: {
  calismaId: number;
  seciliIdler: number[];
  kapat: () => void;
  bitti: () => unknown;
}) {
  const [perfAcik, setPerfAcik] = useState(false);
  const [perf, setPerf] = useState("100");
  const [elleAcik, setElleAcik] = useState(false);
  const [elle, setElle] = useState("");
  const [notAcik, setNotAcik] = useState(false);
  const [notu, setNotu] = useState("");
  const [mesgul, setMesgul] = useState(false);

  const uygula = async () => {
    const degisim: { performans?: number; elleKurus?: number | null; notu?: string | null } = {};
    try {
      if (perfAcik) degisim.performans = Number(perf);
      if (elleAcik) degisim.elleKurus = elle.trim() ? metindenKurus(elle) : null;
      if (notAcik) degisim.notu = notu.trim() || null;
    } catch (e) {
      toast.error(hataMesaji(e));
      return;
    }
    if (!Object.keys(degisim).length) {
      toast.error("En az bir alanı işaretleyin");
      return;
    }
    setMesgul(true);
    try {
      const n = await window.api["prim:calismaKisiYaz"](calismaId, seciliIdler, degisim);
      toast.success(`${n} kişi güncellendi`);
      kapat();
      await bitti();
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
          <DialogTitle>Toplu düzenle ({seciliIdler.length} kişi)</DialogTitle>
          <DialogDescription>Yalnız işaretlediğiniz alanlar seçili kişilerin tamamına yazılır.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={perfAcik} onChange={(e) => setPerfAcik(e.target.checked)} />
              <span>Performans %</span>
            </label>
            {perfAcik && <Input aria-label="Performans yüzdesi" type="number" min={0} max={300} className="h-8" value={perf} onChange={(e) => setPerf(e.target.value)} />}
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={elleAcik} onChange={(e) => setElleAcik(e.target.checked)} />
              <span>Elle net tutar (₺) — boş bırakırsanız temizlenir</span>
            </label>
            {elleAcik && <Input aria-label="Elle net tutar" inputMode="decimal" placeholder="Örn. 15000,00 (boş = temizle)" className="h-8" value={elle} onChange={(e) => setElle(e.target.value)} />}
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={notAcik} onChange={(e) => setNotAcik(e.target.checked)} />
              <span>Not</span>
            </label>
            {notAcik && <Input aria-label="Not" maxLength={500} placeholder="Kısa açıklama" className="h-8" value={notu} onChange={(e) => setNotu(e.target.value)} />}
          </div>
        </div>
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">Bekleyen öneri varsa düşer.</span>
          <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void uygula()}>Uygula</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
