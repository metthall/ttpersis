/** İkramiye / Merkez – Depo çalışma oluşturma, düzenleme ve kopyalama formları. */
import { useState } from "react";
import { toast } from "sonner";
import {
  PRIM_CALISMA_KALEMI,
  PRIM_CALISMA_YONTEMI,
  type PrimCalismaOzeti,
  type PrimCalismaTuru,
  type PrimCalismaYontemi,
} from "@bordro/db/prim-calisma";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";

const donemStr = (yil: number, ay: number) => `${yil}-${String(ay).padStart(2, "0")}`;

export function CalismaFormu({
  tur,
  ilk,
  kapat,
  bitti,
}: {
  tur: PrimCalismaTuru;
  ilk: PrimCalismaOzeti | null;
  kapat: () => void;
  bitti: (id: number) => unknown;
}) {
  const [d, setD] = useState(() => {
    const t = new Date();
    return {
      ad: ilk?.ad ?? "",
      donem: ilk ? donemStr(ilk.yil, ilk.ay) : donemStr(t.getFullYear(), t.getMonth() + 1),
      yontem: ilk?.yontem ?? ("MAAS" as PrimCalismaYontemi),
      sabit: kurustanMetin(ilk?.sabitKurus),
      yuzde: String(ilk?.maasYuzde ?? 50),
      aciklama: ilk?.aciklama ?? "",
      senaryo: ilk?.senaryo ?? false,
    };
  });
  const [mesgul, setMesgul] = useState(false);

  const kaydet = async () => {
    setMesgul(true);
    try {
      const [yil, ay] = d.donem.split("-").map(Number) as [number, number];
      const id = await window.api["prim:calismaKaydet"](ilk?.id ?? null, {
        tur,
        ad: d.ad,
        yil,
        ay,
        yontem: d.yontem,
        sabitKurus: d.yontem === "SABIT" ? metindenKurus(d.sabit) : null,
        maasYuzde: d.yontem === "MAAS" ? Number(d.yuzde) : null,
        aciklama: d.aciklama || null,
        senaryo: d.senaryo,
        kurallar: ilk?.kurallar ?? {},
      });
      toast.success("Kaydedildi");
      kapat();
      await bitti(id);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const alan = (id: string, etiket: string, ic: React.ReactNode) => (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{etiket}</Label>
      {ic}
    </div>
  );

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{ilk ? "Çalışmayı düzenle" : "Yeni çalışma"}</DialogTitle>
          <DialogDescription>
            Tutarlar nettir; bordroda {PRIM_CALISMA_KALEMI[tur]} kalemine önerilir. Senaryo olarak açarsanız bordroya önerilmez.
          </DialogDescription>
        </DialogHeader>
        <form id="pc-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
          {alan("pc-ad", "Ad *", <Input id="pc-ad" required className="h-8" value={d.ad} onChange={(e) => setD({ ...d, ad: e.target.value })} placeholder="Örn. 2026 Yıl Sonu %50" />)}
          {alan("pc-donem", "Bordro ayı *", <Input id="pc-donem" required type="month" className="h-8" value={d.donem} onChange={(e) => setD({ ...d, donem: e.target.value })} />)}
          {alan(
            "pc-yontem",
            "Tutar nasıl belirlenecek?",
            <Secim
              id="pc-yontem"
              deger={d.yontem}
              degisti={(y) => y && setD({ ...d, yontem: y as PrimCalismaYontemi })}
              secenekler={Object.entries(PRIM_CALISMA_YONTEMI).map(([deger, etiket]) => ({ deger, etiket }))}
            />,
          )}
          {d.yontem === "SABIT" && alan("pc-sabit", "Kişi başı net tutar (₺) *", <Input id="pc-sabit" required inputMode="decimal" className="h-8" value={d.sabit} onChange={(e) => setD({ ...d, sabit: e.target.value })} />)}
          {d.yontem === "MAAS" && alan("pc-yuzde", "Net ücretin yüzdesi *", <Input id="pc-yuzde" required type="number" min={1} max={1000} className="h-8" value={d.yuzde} onChange={(e) => setD({ ...d, yuzde: e.target.value })} />)}
          <div className="sm:col-span-2">
            {alan("pc-aciklama", "Açıklama", <Input id="pc-aciklama" className="h-8" value={d.aciklama} onChange={(e) => setD({ ...d, aciklama: e.target.value })} />)}
          </div>
          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={d.senaryo}
              disabled={!!ilk && ilk.surum > 0}
              onChange={(e) => setD({ ...d, senaryo: e.target.checked })}
            />
            <span>
              <b>Senaryo çalışması</b> (yönetim sunumu / alternatif karşılaştırma için; bordroya gönderilemez)
            </span>
          </label>
        </form>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button size="sm" type="submit" form="pc-form" disabled={mesgul}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CalismaKopyalaModal({
  kaynak,
  kapat,
  bitti,
}: {
  kaynak: PrimCalismaOzeti;
  kapat: () => void;
  bitti: (id: number) => unknown;
}) {
  const [ad, setAd] = useState(`${kaynak.ad} (Senaryo)`);
  const [donem, setDonem] = useState(donemStr(kaynak.yil, kaynak.ay));
  const [senaryo, setSenaryo] = useState(true);
  const [kisileriKopyala, setKisileriKopyala] = useState(true);
  const [elleTutarlariKopyala, setElleTutarlariKopyala] = useState(true);
  const [mesgul, setMesgul] = useState(false);

  const kopyala = async () => {
    setMesgul(true);
    try {
      const [yil, ay] = donem.split("-").map(Number) as [number, number];
      const yeniId = await window.api["prim:calismaKopyala"](kaynak.id, {
        ad: ad.trim(),
        yil,
        ay,
        senaryo,
        kisileriKopyala,
        elleTutarlariKopyala: kisileriKopyala && elleTutarlariKopyala,
      });
      toast.success("Çalışma kopyalandı");
      kapat();
      await bitti(yeniId);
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
          <DialogTitle>Çalışmayı kopyala</DialogTitle>
          <DialogDescription>
            "{kaynak.ad}" kurallarıyla yeni bir çalışma veya alternatif senaryo oluşturun. Ay değişirse ücret, kıdem ve izin verileri yeniden hesaplanır.
          </DialogDescription>
        </DialogHeader>
        <form id="pc-kopya-form" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void kopyala(); }}>
          <div className="space-y-1">
            <Label htmlFor="pck-ad" className="text-xs">Yeni çalışma adı *</Label>
            <Input id="pck-ad" required className="h-8" value={ad} onChange={(e) => setAd(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pck-donem" className="text-xs">Hedef bordro ayı *</Label>
            <Input id="pck-donem" required type="month" className="h-8" value={donem} onChange={(e) => setDonem(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" className="size-4 accent-primary" checked={senaryo} onChange={(e) => setSenaryo(e.target.checked)} />
            <span>Senaryo olarak kaydet (bordroya önerilmez)</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" className="size-4 accent-primary" checked={kisileriKopyala} onChange={(e) => setKisileriKopyala(e.target.checked)} />
            <span>Listedeki kişileri de kopyala</span>
          </label>
          {kisileriKopyala && (
            <label className="flex items-center gap-2 pl-6 text-xs">
              <input type="checkbox" className="size-4 accent-primary" checked={elleTutarlariKopyala} onChange={(e) => setElleTutarlariKopyala(e.target.checked)} />
              <span>Elle girilen tutarları koru</span>
            </label>
          )}
        </form>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button size="sm" type="submit" form="pc-kopya-form" disabled={mesgul}>Kopyala</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
