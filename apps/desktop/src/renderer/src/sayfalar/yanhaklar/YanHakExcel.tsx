/** Yan hak listesini Excel'den alma: şablon, dosya seçme, ön izleme, onay. */
import { useState } from "react";
import { toast } from "sonner";
import { Download, FileUp } from "lucide-react";
import type { YanHakExcelSonucu, YanHakExcelTuru } from "@bordro/db/yan-hak-kayit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { DurumRozeti } from "./YanHaklarOrtak";

const AD: Record<YanHakExcelTuru, string> = { varlik: "Araç ve GSM listesi", gider: "Gider listesi (yakıt, HGS, ceza, kira, fatura)", hak: "Yol, sağlık ve lojman listesi" };

export function YanHakExcel({ tur, kapat, bitti }: { tur: YanHakExcelTuru; kapat: () => void; bitti: () => unknown }) {
  const [s, setS] = useState<YanHakExcelSonucu | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const calis = async (is: () => Promise<unknown>) => { setMesgul(true); try { await is(); } catch (e) { toast.error(hataMesaji(e), { duration: 12000 }); } finally { setMesgul(false); } };
  const sec = () => calis(async () => { const yol = await window.api["dosya:excelSec"](); if (yol) setS(await window.api["yanhak:excelOku"](tur, yol)); });
  const uygula = () => calis(async () => {
    if (!s) return;
    const r = await window.api["yanhak:excelUygula"](tur, s.anahtar);
    toast.success(`${r.yeni} yeni, ${r.degisir} değişen kayıt yazıldı${r.hatali ? `; ${r.hatali} hatalı satır atlandı` : ""}`);
    kapat(); await bitti();
  });
  const degisenler = s?.satirlar.filter((x) => x.degisen) ?? [];
  const hatalar = s?.satirlar.filter((x) => x.hata) ?? [];
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Excel'den al</DialogTitle><DialogDescription>{AD[tur]}. Aynı dosya ikinci kez alınırsa kayıtlar çoğalmaz. Var olan kayıtta boş hücre ve dosyada olmayan sütun eski değerini korur.</DialogDescription></DialogHeader>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void calis(async () => { if (await window.api["yanhak:sablon"](tur)) toast.success("Şablon indirildi"); })}><Download className="size-3.5" /> Boş şablon</Button>
          <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void sec()}><FileUp className="size-3.5" /> {mesgul ? "Çalışıyor…" : "Dosya seç"}</Button>
        </div>
        {s && <>
          <div className="flex flex-wrap items-center gap-2 text-xs"><b>{s.dosya}</b><DurumRozeti ton="yesil">{s.yeni} yeni</DurumRozeti><DurumRozeti ton="bilgi">{s.degisir} değişir</DurumRozeti><DurumRozeti>{s.ayni} aynı</DurumRozeti><DurumRozeti ton={s.hatali ? "tehlike" : "notr"}>{s.hatali} hatalı</DurumRozeti></div>
          {!!hatalar.length && <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">{hatalar.map((x) => <li key={x.satir}><b className="tabular">Satır {x.satir}</b>{x.konu && ` (${x.konu})`}: {x.hata}</li>)}</ul>}
          {!!degisenler.length && <ul aria-label="Değişecek alanlar" className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">{degisenler.map((x) => <li key={x.satir}><b className="tabular">Satır {x.satir}</b>{x.konu && ` (${x.konu})`}: {x.degisen}</li>)}</ul>}
        </>}
        <DialogFooter><Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button><Button size="sm" disabled={mesgul || !s || !(s.yeni + s.degisir)} onClick={() => void uygula()}>{s?.hatali ? "Hatasız satırları yaz" : "Yaz"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
