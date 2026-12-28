/** Prim verisini içeri alma penceresi: satış Satış Geçmişi'nden, kotalar ve online paket dosyadan; hangi listenin eksik olduğu yanında yazar. */
import type { ReactNode } from "react";
import type { PrimAyi, PrimListeTuru } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { listeDurumlari } from "./listeDurumu";

interface Props { veri: PrimAyi | null; ad: string; mesgul: string; kapat: () => void; satisAl: () => void; dosyaSec: (tur: PrimListeTuru) => void; sablon: (tur: PrimListeTuru) => void }
const LISTELER: ReadonlyArray<[PrimListeTuru, string, string]> = [
  ["magaza", "Mağaza kotası", "Kod, Mağaza, Kota"], ["kisisel", "Kişisel kota", "Sicil No, Ad Soyad, Mağaza, Kişisel Kota"], ["online", "Online paket", "Mağaza, Sicil, Kullanıcı, Çıkış Ürün Adedi, Kusurlu Sipariş"],
];
const Satir = ({ ad, aciklama, durum, children }: { ad: string; aciklama: string; durum: string | null; children: ReactNode }) => (
  <li className="px-4 py-3" data-prim-liste={ad}>
    <div className="flex items-baseline justify-between gap-3"><b className="font-semibold">{ad}</b><span className={cn("text-right text-sm font-medium", durum ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>{durum ?? "Bekliyor"}</span></div>
    <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{aciklama}</p>
    <div className="flex flex-wrap gap-2">{children}</div>
  </li>
);

export function DosyaAl({ veri, ad, mesgul, kapat, satisAl, dosyaSec, sablon }: Props) {
  const d = listeDurumlari(veri);
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Dosya al: {ad}</DialogTitle><DialogDescription>{mesgul || "Listeleri istediğiniz sırayla alın. Aynı listeyi yeniden almak eskisinin yerine geçer, elle yaptığınız değişiklikler korunur."}</DialogDescription></DialogHeader>
        <ul className="divide-y rounded-md border text-sm">
          <Satir ad="Satış" aciklama="Satış Geçmişi'nden gelir. İadeler, mağaza cirosu ve belge ortalaması da buradan hesaplanır." durum={d.satis}>
            <Button size="sm" variant={d.satis ? "outline" : "default"} disabled={!!mesgul} onClick={satisAl}>{d.satis ? "Yeniden al" : "Satış Geçmişi'nden al"}</Button>
          </Satir>
          {LISTELER.map(([tur, baslik, sutunlar]) => (
            <Satir key={tur} ad={baslik} aciklama={`Sütunlar: ${sutunlar}`} durum={d[tur]}>
              <Button size="sm" variant={d[tur] ? "outline" : "default"} disabled={!!mesgul} onClick={() => dosyaSec(tur)}>Dosya seç</Button>
              <Button size="sm" variant="outline" disabled={!!mesgul} onClick={() => sablon(tur)}>Şablon indir</Button>
            </Satir>))}
        </ul>
        <p className="text-xs text-muted-foreground">Kota şablonlarında mağaza ve satıcı adları yazılı gelir, yalnız kotaları doldurursunuz. Birkaç liste tek dosyadaysa hepsi birden alınır. Sayım listesi de "Dosya seç" ile alınabilir.</p>
      </DialogContent>
    </Dialog>
  );
}
