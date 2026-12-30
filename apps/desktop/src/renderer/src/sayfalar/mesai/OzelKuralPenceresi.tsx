/**
 * Mesai Hesabı: karttaki mesai biçimi "Kişiye özel" olan personelin hesap kuralı (kendi çarpanı ve üst sınırı ya da aylık sabit net tutar).
 */
import { useState } from "react";
import { toast } from "sonner";
import type { MesaiOzelKural, MesaiSatiri } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sayiMetni, tl } from "@/lib/bicim";
import { AY_ADI } from "@/lib/donem";

const ayYaz = (d: string) => `${AY_ADI[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const sayi = (n: number) => String(n).replace(".", ",");
const coz = (s: string) => { try { return s.trim() ? Number(sayiMetni(s)) : NaN; } catch { return NaN; } };

export const ozelKuralMetni = (k: MesaiOzelKural): string => k.tur === "SABİT"
  ? `ayda ${tl((k.sabitKurus! / 100).toFixed(2))} net`
  : `×${sayi(k.fazlaYuzde! / 100)}, tatil ×${sayi(k.tatilYuzde! / 100)}${k.ustSinirDk ? `, en çok ${sayi(Math.round((k.ustSinirDk / 60) * 100) / 100)} saat` : ""}`;

interface Props {
  satir: MesaiSatiri & { firmaId: number };
  /** Ekranda açık ay (YYYY-AA); yeni kural bu aydan başlar */
  donem: string;
  kapat: () => void;
  islem: (is: () => Promise<void>, ileti: string) => Promise<void>;
}

export function OzelKuralPenceresi({ satir, donem, kapat, islem }: Props) {
  const k = satir.ozelKural ?? null;
  const [tur, setTur] = useState<MesaiOzelKural["tur"]>(k?.tur ?? "ÇARPAN");
  const [fazla, setFazla] = useState(sayi((k?.fazlaYuzde ?? 150) / 100));
  const [tatil, setTatil] = useState(sayi((k?.tatilYuzde ?? 100) / 100));
  const [sinir, setSinir] = useState(k?.ustSinirDk ? sayi(Math.round((k.ustSinirDk / 60) * 100) / 100) : "");
  const [sabit, setSabit] = useState(k?.sabitKurus ? sayi(k.sabitKurus / 100) : "");
  const [aciklama, setAciklama] = useState(k?.aciklama ?? "");
  const [silOnay, setSilOnay] = useState(false);
  const [baslangic, setBaslangic] = useState(donem);

  const gonder = async () => {
    const carpan = tur === "ÇARPAN";
    const f = Math.round(coz(fazla) * 100), t = Math.round(coz(tatil) * 100), s = sinir.trim() ? Math.round(coz(sinir) * 60) : null, n = Math.round(coz(sabit) * 100);
    if (carpan && !(f >= 1 && f <= 500 && t >= 1 && t <= 500)) return void toast.error("Çarpan 0,01 ile 5,00 arasında olmalı (ör. 1,5)");
    if (carpan && s !== null && !(s > 0)) return void toast.error("Üst sınırı saat olarak girin (ör. 20) ya da boş bırakın");
    if (!carpan && !(n > 0)) return void toast.error("Aylık sabit net tutarı girin");
    await islem(() => window.api["mesai:ozelKuralKaydet"](satir.firmaId, satir.personelId!, {
      baslangic, tur, fazlaYuzde: carpan ? f : null, tatilYuzde: carpan ? t : null, ustSinirDk: carpan ? s : null, sabitKurus: carpan ? null : n, aciklama: aciklama.trim() || null,
    }), "Kişiye özel hesap kaydedildi");
  };
  const alan = (id: string, etiket: string, deger: string, degisti: (v: string) => void, ek: { type?: string; placeholder?: string } = {}) => (
    <div className="grid gap-1">
      <Label htmlFor={id} className="text-xs">{etiket}</Label>
      <Input id={id} className="h-8" value={deger} onChange={(e) => degisti(e.target.value)} {...ek} />
    </div>
  );
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md" data-mesai-ozel>
        <DialogHeader>
          <DialogTitle>{satir.ad} · kişiye özel hesap</DialogTitle>
          <DialogDescription>
            {k ? `Geçerli kural: ${ozelKuralMetni(k)} (${ayYaz(k.baslangic)} ayından beri).` : "Henüz kural yok; bu kişinin mesai tutarı 0 kalır."} Bordroya yine yalnız onayla yazılır.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Hesap</Label>
            <Secim deger={tur} degisti={(v) => v && setTur(v as MesaiOzelKural["tur"])} secenekler={[{ deger: "ÇARPAN", etiket: "Kendi çarpanı" }, { deger: "SABİT", etiket: "Aylık sabit net" }]} />
          </div>
          {alan("ozel-baslangic", "Geçerli olduğu ilk ay", baslangic, setBaslangic, { type: "month" })}
          {tur === "ÇARPAN" ? <>
            {alan("ozel-fazla", "Fazla saat çarpanı", fazla, setFazla)}
            {alan("ozel-tatil", "Resmi tatil çarpanı", tatil, setTatil)}
            {alan("ozel-sinir", "Ayda en çok fazla saat", sinir, setSinir, { placeholder: "sınır yok" })}
          </> : alan("ozel-sabit", "Aylık net tutar (TL)", sabit, setSabit)}
          <div className="col-span-2">{alan("ozel-aciklama", "Açıklama", aciklama, setAciklama)}</div>
        </div>
        {tur === "SABİT" && <p className="text-xs text-muted-foreground">Kişinin o ay çalışılan günü yoksa tutar önerilmez.</p>}
        <DialogFooter>
          {k && <Button variant="outline" className="mr-auto text-destructive" onClick={() => setSilOnay(true)}>Kuralı sil</Button>}
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => void gonder()}>Kaydet</Button>
        </DialogFooter>
        {k && <Onay acik={silOnay} kapat={() => setSilOnay(false)} baslik="Kural silinsin mi?"
          aciklama={`${ayYaz(k.baslangic)} ayından beri geçerli kural silinecek; o aydan sonraki açık ayların mesai hesabı değişir. Yalnız bundan sonrasını değiştirmek için silmek yerine yeni ayla kaydedin.`}
          onayla={() => islem(() => window.api["mesai:ozelKuralSil"](satir.firmaId, satir.personelId!, k.baslangic), "Kural silindi")} />}
      </DialogContent>
    </Dialog>
  );
}
