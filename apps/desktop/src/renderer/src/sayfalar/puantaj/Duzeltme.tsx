/** Bir kişi-günün düzeltilmesi: ham basım değişmez; kaynak, bildiren ve neden saklanır. */
import { useState } from "react";
import { toast } from "sonner";
import { DUZELTME_KAYNAKLARI, GUN_KODLARI, type DuzeltmeKaynagi } from "@bordro/db/puantaj-hesap";
import type { PuantajDuzeltme, PuantajGun } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";

export interface DuzeltilecekGun {
  kisiId: number;
  tarih: string;
  ad: string;
  gun: PuantajGun | null;
}

/** "930" / "9:30" → "09:30"; boş boş kalır, tanınmayan olduğu gibi döner (sunucu reddeder). */
function saatBicimle(s: string): string {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(s.trim());
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : s.trim();
}

export const trTarih = (t: string) => `${t.slice(8)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

export function DuzeltmePenceresi({ firmaId, hedef, kapat, bitti }: {
  firmaId: number;
  hedef: DuzeltilecekGun;
  kapat: () => void;
  bitti: () => Promise<void>;
}) {
  const d = hedef.gun?.duzeltme;
  const [giris, setGiris] = useState(hedef.gun?.giris ?? "");
  const [cikis, setCikis] = useState(hedef.gun?.cikis ?? "");
  const [kod, setKod] = useState<string | null>(hedef.gun?.kod ?? null);
  const [kaynak, setKaynak] = useState<string | null>(d?.kaynak ?? null);
  const [bildiren, setBildiren] = useState(d?.bildiren ?? "");
  const [aciklama, setAciklama] = useState(d?.aciklama ?? "");
  const [suruyor, setSuruyor] = useState(false);

  const calistir = async (is: () => Promise<unknown>, mesaj: string) => {
    setSuruyor(true);
    try {
      await is();
      toast.success(mesaj);
      await bitti();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSuruyor(false);
    }
  };
  const kaydet = () => {
    if (!kaynak) return void toast.error("Bilginin kaynağını seçin");
    const veri: PuantajDuzeltme = {
      kisiId: hedef.kisiId, tarih: hedef.tarih, giris: saatBicimle(giris) || null, cikis: saatBicimle(cikis) || null, kod,
      kaynak: kaynak as DuzeltmeKaynagi, bildiren: bildiren || null, aciklama,
    };
    void calistir(() => window.api["puantaj:duzelt"](firmaId, veri), "Düzeltme kaydedildi");
  };
  const ham = d?.ham ?? hedef.gun;
  const kodlar = Object.entries(GUN_KODLARI).map(([deger, ad]) => ({ deger, etiket: `${deger} · ${ad}` }));
  if (kod && !(kod in GUN_KODLARI)) kodlar.push({ deger: kod, etiket: `${kod} · tanımsız` });

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg" data-puantaj-duzeltme>
        <DialogHeader>
          <DialogTitle>{hedef.ad} · {trTarih(hedef.tarih)}</DialogTitle>
          <DialogDescription>
            Ham kayıt: {ham ? `${ham.giris ?? "?"} – ${ham.cikis ?? "?"}${ham.kod ? ` · ${ham.kod}` : ""}` : "yok"}. Ham basım değişmez; düzeltme günün yerine geçer.
          </DialogDescription>
        </DialogHeader>
        {d && (
          <p className="text-xs text-muted-foreground">
            Son düzeltme: {d.kullanici} · {trTarih(d.zaman.slice(0, 10))} {d.zaman.slice(11, 16)}
            {d.hamDegisti && <span className="ml-1 font-semibold text-amber-700 dark:text-amber-400">· Sonradan aktarılan ham kayıt farklı, kontrol edin.</span>}
          </p>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div className="grid gap-1">
            <Label htmlFor="d-giris" className="text-xs">Giriş</Label>
            <Input id="d-giris" className="h-8" placeholder="09:30" value={giris} onChange={(e) => setGiris(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="d-cikis" className="text-xs">Çıkış</Label>
            <Input id="d-cikis" className="h-8" placeholder="18:30" value={cikis} onChange={(e) => setCikis(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Gün kodu</Label>
            <Secim deger={kod} degisti={setKod} bos="Yok" secenekler={kodlar} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Kaynak</Label>
            <Secim deger={kaynak} degisti={setKaynak} yerTutucu="Seçin" secenekler={DUZELTME_KAYNAKLARI} />
          </div>
          <div className="col-span-2 grid gap-1">
            <Label htmlFor="d-bildiren" className="text-xs">Bildiren</Label>
            <Input id="d-bildiren" className="h-8" value={bildiren} onChange={(e) => setBildiren(e.target.value)} />
          </div>
          <div className="col-span-3 grid gap-1">
            <Label htmlFor="d-aciklama" className="text-xs">Neden</Label>
            <Textarea id="d-aciklama" rows={2} value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          {d && (
            <Button variant="ghost" className="mr-auto" disabled={suruyor}
              onClick={() => void calistir(() => window.api["puantaj:duzeltmeSil"](firmaId, hedef.kisiId, hedef.tarih), "Gün ham kayda döndü")}>
              Düzeltmeyi kaldır
            </Button>
          )}
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={suruyor} onClick={kaydet}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
