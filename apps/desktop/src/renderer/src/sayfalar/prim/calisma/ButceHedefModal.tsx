/** İkramiye / Merkez – Depo: hedef net veya işveren maliyeti bütçesine sığdırma penceresi. */
import { useState } from "react";
import { toast } from "sonner";
import type { PrimCalismasi } from "@bordro/db/prim-calisma";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";

export function ButceHedefModal({
  c,
  kapat,
  bitti,
}: {
  c: PrimCalismasi;
  kapat: () => void;
  bitti: () => unknown;
}) {
  const [tur, setTur] = useState<"NET" | "MALIYET">(c.kurallar.butceHedef?.tur ?? "NET");
  const [tutar, setTutar] = useState(c.kurallar.butceHedef ? kurustanMetin(c.kurallar.butceHedef.tutarKurus) : kurustanMetin(c.toplamKurus));
  const [mesgul, setMesgul] = useState(false);

  const uygula = async () => {
    let kurus: number | null;
    try {
      kurus = metindenKurus(tutar);
    } catch (e) {
      toast.error(hataMesaji(e));
      return;
    }
    if (!kurus || kurus <= 0) {
      toast.error("Geçerli bir bütçe tutarı girin");
      return;
    }
    setMesgul(true);
    try {
      const r = await window.api["prim:calismaButceUygula"](c.id, { tur, tutarKurus: kurus });
      const olcek = (r.olcekOnBinde / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      toast.success(`Bütçeye sığdırıldı: ölçek %${olcek}, sonuç ${kurustanMetin(r.sonucKurus)} ₺`, { duration: 9000 });
      kapat();
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e), { duration: 10_000 });
    } finally {
      setMesgul(false);
    }
  };

  const kaldir = async () => {
    setMesgul(true);
    try {
      const { olcekOnBinde: _o, butceHedef: _b, ...kalan } = c.kurallar;
      await window.api["prim:calismaKaydet"](c.id, {
        tur: c.tur,
        ad: c.ad,
        yil: c.yil,
        ay: c.ay,
        yontem: c.yontem,
        sabitKurus: c.sabitKurus,
        maasYuzde: c.maasYuzde,
        aciklama: c.aciklama,
        senaryo: c.senaryo,
        kurallar: kalan,
      });
      toast.success("Bütçe ölçeği kaldırıldı");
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
          <DialogTitle>Hedef bütçeye sığdır</DialogTitle>
          <DialogDescription>
            Elle girilen tutarlar sabit tutulur; kurallı kişilerin tutarları hedef bütçeyi aşmayacak şekilde otomatik orantılanır.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={tur === "NET"}
              onClick={() => setTur("NET")}
              className={`rounded-lg border p-2.5 text-left text-xs ${tur === "NET" ? "border-primary bg-primary/5 font-medium" : "hover:bg-accent/40"}`}
            >
              <div>Toplam Net Bütçe</div>
              <div className="mt-0.5 font-normal text-muted-foreground">Çalışanın eline geçen</div>
            </button>
            <button
              type="button"
              aria-pressed={tur === "MALIYET"}
              onClick={() => setTur("MALIYET")}
              className={`rounded-lg border p-2.5 text-left text-xs ${tur === "MALIYET" ? "border-primary bg-primary/5 font-medium" : "hover:bg-accent/40"}`}
            >
              <div>İşveren Maliyeti</div>
              <div className="mt-0.5 font-normal text-muted-foreground">Brüt + SGK + işsizlik</div>
            </button>
          </div>
          {c.oneri.bekleyen > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              Dikkat: Bütçe ölçeğini değiştirmek veya kaldırmak bekleyen bordro önerisini düşürür.
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="bh-tutar" className="text-xs">Hedef tutar (₺)</Label>
            <Input id="bh-tutar" inputMode="decimal" className="h-8 tabular" value={tutar} onChange={(e) => setTutar(e.target.value)} />
          </div>
          {c.kurallar.olcekOnBinde != null && (
            <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              Mevcut ölçek: <b>%{(c.kurallar.olcekOnBinde / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
            </div>
          )}
        </div>
        <DialogFooter>
          {c.kurallar.olcekOnBinde != null && (
            <Button size="sm" variant="ghost" className="mr-auto" disabled={mesgul} onClick={() => void kaldir()}>Ölçeği kaldır</Button>
          )}
          <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void uygula()}>Hesapla ve uygula</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
