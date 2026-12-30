/**
 * "Dosyadan al": seçilen Excel, CSV, PDF ya da resim Belge Okuyucu'da bu ekranın hedefiyle açılır (yalnız sunucu sürümü).
 * Kayıt burada yapılmaz; satırlar Belge Okuyucu'da görülüp onaylanır.
 */
import { FileScan } from "lucide-react";
import { toast } from "sonner";
import type { BelgeHedef } from "@bordro/db/belge-okuyucu";
import { Button } from "@/components/ui/button";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { modulGorunur } from "@/moduller";
import { useCalisma } from "../calisma";

/** İlk hedef, yeni şablonda önerilir. Kullanılamıyorsa null. */
export function useDosyadanAl(hedefler: readonly BelgeHedef[], kisi?: { id: number; ad: string }): (() => void) | null {
  const { belgeOkuyucuAc } = useCalisma();
  if (!modulGorunur("belgeOkuyucu") || !["belgeoku.yaz", "alan.tc", "alan.ucret"].every(islemIzni)) return null;
  return () => void window.api["dosya:belgeSec"]().then((yollar) => { if (yollar.length) belgeOkuyucuAc({ hedefler, yollar, kisi }); }).catch((e) => toast.error(hataMesaji(e)));
}
export const DOSYADAN_AL = { ad: "Dosyadan al", ikon: FileScan, ipucu: "Excel, CSV, PDF ya da taranmış belgeden al (Belge Okuyucu)" };

export function DosyadanAl({ hedefler, kisi, className }: { hedefler: readonly BelgeHedef[]; kisi?: { id: number; ad: string }; className?: string }) {
  const al = useDosyadanAl(hedefler, kisi);
  return al && <Button size="sm" variant="outline" className={className} title={DOSYADAN_AL.ipucu} onClick={al}><DOSYADAN_AL.ikon /> {DOSYADAN_AL.ad}</Button>;
}
