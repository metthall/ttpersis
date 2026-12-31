/**
 * Maaş Ödeme Listesi > Banka Hesap Bilgileri düzeltme penceresi.
 * Ana veri: Şube Kodu + Hesap No. IBAN alternatif olarak saklanır veya Akbank şube/hesap bilgisinden üretilir.
 */
import { useState } from "react";
import { toast } from "sonner";
import { akbankIbanUret } from "@bordro/db/maas-odeme-saf";
import type { MaasOdemeSatiri } from "../../../../shared/api";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { ibanBicimle, ibanGecerli, ibanTemizle } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function BankaBilgiModal({
  satir,
  kapat,
  kaydedildi,
}: {
  satir: MaasOdemeSatiri;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("alan.iban.degistir") && islemIzni("personel.yaz");
  const [banka, setBanka] = useState(satir.bankaAdi ?? "");
  const [subeKodu, setSubeKodu] = useState(satir.bankaSubeKodu ?? "");
  const [hesapNo, setHesapNo] = useState(satir.bankaHesapNo ?? "");
  const [iban, setIban] = useState(satir.iban ? ibanBicimle(satir.iban) : "");
  const [mesgul, setMesgul] = useState(false);

  const temizIban = ibanTemizle(iban);
  const ibanOk = !temizIban || ibanGecerli(temizIban);
  const bankaKucuk = banka.trim().toLocaleLowerCase("tr-TR");
  const akbankOnizleme = !temizIban && (!bankaKucuk || bankaKucuk.includes("akbank")) ? akbankIbanUret(subeKodu, hesapNo) : null;

  const ibanUret = () => {
    const uretilen = akbankIbanUret(subeKodu, hesapNo);
    if (!uretilen) return void toast.error("Geçerli şube kodu (1–4 hane) ve hesap no (1–9 hane) girin");
    setIban(ibanBicimle(uretilen));
    if (!banka.trim()) setBanka("Akbank");
    toast.success("Akbank IBAN üretildi");
  };

  const kaydet = async () => {
    if (!yazabilir) return;
    if (temizIban && !ibanOk) return void toast.error("Geçersiz IBAN (TR ile başlayan 26 hane kontrol hanesi tutmuyor)");
    setMesgul(true);
    try {
      await window.api["kayit:guncelle"]("personel", satir.personelId, {
        banka_adi: banka.trim() || null,
        banka_sube_kodu: subeKodu.trim() || null,
        banka_hesap_no: hesapNo.trim() || null,
        iban: temizIban || null,
      });
      toast.success("Banka hesap bilgileri güncellendi");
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
          <DialogTitle>Banka Hesap Bilgileri</DialogTitle>
          <DialogDescription>{satir.adSoyad} · {satir.subeAdi}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Banka Adı</Label>
            <Input className="h-8" placeholder="Örn. Akbank" value={banka} disabled={!yazabilir} onChange={(e) => setBanka(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <Label className="text-xs">Şube Kodu (ana veri)</Label>
              <Input className="h-8 font-mono" placeholder="Örn. 0123" value={subeKodu} disabled={!yazabilir} onChange={(e) => setSubeKodu(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Hesap No (ana veri)</Label>
              <Input className="h-8 font-mono" placeholder="Örn. 000123456" value={hesapNo} disabled={!yazabilir} onChange={(e) => setHesapNo(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">IBAN (alternatif)</Label>
              {yazabilir && (
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={ibanUret}
                >
                  Akbank IBAN Üret
                </button>
              )}
            </div>
            <Input className="h-8 font-mono text-xs" placeholder="TR00 0000 0000 0000 0000 0000 00" value={iban} disabled={!yazabilir} onChange={(e) => setIban(e.target.value)} />
            {temizIban && (
              <span className={cn("text-[11px]", ibanOk ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
                {ibanOk ? "IBAN doğrulaması geçerli" : "IBAN formatı veya kontrol hanesi hatalı"}
              </span>
            )}
            {akbankOnizleme && (
              <span className="font-mono text-[11px] text-muted-foreground">
                Otomatik Akbank IBAN (kaydedilmez): {ibanBicimle(akbankOnizleme)}
              </span>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          {yazabilir && (
            <Button size="sm" disabled={mesgul || !ibanOk} onClick={() => void kaydet()}>
              Kaydet
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
