/** İkramiye / Merkez – Depo: Excel şablon indirme ve önizlemeli içe aktarma penceresi. */
import { useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import type { PrimExcelOnizleme } from "@bordro/db/prim-calisma";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin } from "@/lib/dogrulama";
import { DurumRozeti, type RozetTon } from "../../yanhaklar/YanHaklarOrtak";

const DURUM: Record<PrimExcelOnizleme["satirlar"][number]["durum"], [string, RozetTon]> = {
  YENI: ["Yeni eklenecek", "yesil"],
  GUNCELLENECEK: ["Güncellenecek", "bilgi"],
  DEGISMEDI: ["Değişmedi", "notr"],
  HATA: ["Hata", "tehlike"],
};

export function CalismaExcelModal({
  calismaId,
  kapat,
  bitti,
}: {
  calismaId: number;
  kapat: () => void;
  bitti: () => unknown;
}) {
  const [onizleme, setOnizleme] = useState<PrimExcelOnizleme | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const sablonIndir = async () => {
    setMesgul(true);
    try {
      const s = await window.api["prim:calismaSablon"](calismaId);
      if (s) toast.success("Excel şablonu indirildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const dosyaSec = async () => {
    setMesgul(true);
    try {
      const yol = await window.api["dosya:excelSec"]();
      if (!yol) return;
      const o = await window.api["prim:calismaExcelOku"](calismaId, yol);
      setOnizleme(o);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const uygula = async () => {
    if (!onizleme) return;
    setMesgul(true);
    try {
      const r = await window.api["prim:calismaExcelUygula"](calismaId, onizleme.anahtar);
      toast.success(`${r.eklenen} kişi eklendi, ${r.guncellenen} kişi güncellendi${r.hataSayisi ? ` (${r.hataSayisi} satır atlandı)` : ""}`);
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
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="size-4 text-primary" /> Excel ile içe aktar</DialogTitle>
          <DialogDescription>
            Şablonu indirip düzenleyin; yüklenen dosyadaki kişiler önce önizlenir, onaylarsanız eklenir/güncellenir.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void sablonIndir()}><Download className="size-3.5" /> Şablon indir</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void dosyaSec()}><Upload className="size-3.5" /> Excel seç ve önizle</Button>
          {onizleme && <span className="text-xs text-muted-foreground">{onizleme.dosyaAdi}</span>}
        </div>

        {onizleme && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 text-xs">
              <DurumRozeti ton="yesil">{onizleme.yeniSayisi} yeni</DurumRozeti>
              <DurumRozeti ton="bilgi">{onizleme.guncelleSayisi} güncellenecek</DurumRozeti>
              <DurumRozeti ton="notr">{onizleme.degismeyenSayisi} aynı</DurumRozeti>
              {onizleme.hataSayisi > 0 && <DurumRozeti ton="tehlike">{onizleme.hataSayisi} hatalı</DurumRozeti>}
            </div>
            <div className="max-h-72 overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5 text-left font-medium">#</th>
                    <th className="px-2 py-1.5 text-left font-medium">Firma / Sicil</th>
                    <th className="px-2 py-1.5 text-left font-medium">Ad Soyad</th>
                    <th className="px-2 py-1.5 text-right font-medium">Perf %</th>
                    <th className="px-2 py-1.5 text-right font-medium">Elle Net</th>
                    <th className="px-2 py-1.5 text-left font-medium">Durum / Açıklama</th>
                  </tr>
                </thead>
                <tbody>
                  {onizleme.satirlar.map((s) => (
                    <tr key={`${s.satirNo}-${s.sicilNo}`} className="border-t">
                      <td className="px-2 py-1 tabular">{s.satirNo}</td>
                      <td className="px-2 py-1">{s.firmaKod || "—"} / {s.sicilNo || "—"}</td>
                      <td className="px-2 py-1">{s.ad || "—"}</td>
                      <td className="px-2 py-1 text-right tabular">{s.performans ?? "—"}</td>
                      <td className="px-2 py-1 text-right tabular">{kurustanMetin(s.elleKurus)}</td>
                      <td className="px-2 py-1">
                        <DurumRozeti ton={DURUM[s.durum][1]}>{DURUM[s.durum][0]}</DurumRozeti>
                        {s.mesaj && <span className="ml-2 text-destructive">{s.mesaj}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={kapat}>Kapat</Button>
          {onizleme && (
            <Button
              size="sm"
              disabled={mesgul || (onizleme.yeniSayisi + onizleme.guncelleSayisi === 0)}
              onClick={() => void uygula()}
            >
              Onayla ve uygula ({onizleme.yeniSayisi + onizleme.guncelleSayisi})
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
