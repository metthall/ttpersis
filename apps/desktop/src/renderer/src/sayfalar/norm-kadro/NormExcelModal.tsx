/** Excel'den toplu norm hedefi şablon indirme, önizleme ve uygulama penceresi. */
import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import type { NormExcelOnizleme } from "@bordro/db/tipler";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { AY_ADI } from "./ortak";

const DURUM_ROZET: Record<NormExcelOnizleme["satirlar"][number]["durum"], { ad: string; cls: string }> = {
  "YENİ": { ad: "Yeni", cls: "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300" },
  "GÜNCELLENECEK": { ad: "Güncellenecek", cls: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  AYNI: { ad: "Aynı", cls: "border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  HATA: { ad: "Hata", cls: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  "YETKİSİZ": { ad: "Yetkisiz", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
};

export function NormExcelModal({
  yil,
  ay,
  kaliciIzni,
  kapat,
  bitti,
}: {
  yil: number;
  ay: number;
  kaliciIzni: boolean;
  kapat: () => void;
  bitti: () => Promise<void>;
}) {
  const [kalici, setKalici] = useState(false);
  const [yol, setYol] = useState<string | null>(null);
  const [onizleme, setOnizleme] = useState<NormExcelOnizleme | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const istekRef = useRef(0);

  const sablonIndir = async () => {
    setMesgul(true);
    try {
      await window.api["norm:excelSablon"](yil, ay);
      toast.success("Norm şablonu indirildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const onizleYolla = async (secilenYol: string, kFlag: boolean) => {
    const no = ++istekRef.current;
    setMesgul(true);
    try {
      const o = await window.api["norm:excelOnizle"](secilenYol, yil, ay, kFlag);
      if (no === istekRef.current) setOnizleme(o);
    } catch (e) {
      if (no === istekRef.current) toast.error(hataMesaji(e));
    } finally {
      if (no === istekRef.current) setMesgul(false);
    }
  };

  const dosyaSec = async () => {
    try {
      const secilen = await window.api["dosya:excelSec"]();
      if (!secilen) return;
      setYol(secilen);
      await onizleYolla(secilen, kalici);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const uygula = async () => {
    if (!yol) return;
    setMesgul(true);
    try {
      const r = await window.api["norm:excelUygula"](yol, yil, ay, kalici);
      toast.success(`${r.uygulananLokasyon} lokasyon ve ${r.uygulananGorev} görev normu güncellendi`);
      kapat();
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const uygulanacak = (onizleme?.ozet.yeni ?? 0) + (onizleme?.ozet.guncellenecek ?? 0);

  return (
    <Dialog open onOpenChange={(a) => !a && !mesgul && kapat()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-primary" /> Excel ile Norm Hedefi Aktar
          </DialogTitle>
          <DialogDescription>
            İki sayfalık şablonu (“Lokasyon Norm” ve “Görev Norm”) indirip doldurun. Yüklenen dosya önce önizlenir; onaylamadan yazılmaz.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="flex flex-wrap items-center gap-3 text-xs" disabled={mesgul}>
          <legend className="sr-only">Hedef aktarım türü</legend>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              checked={!kalici}
              onChange={() => { setKalici(false); if (yol) void onizleYolla(yol, false); }}
            />
            Yalnız {AY_ADI[ay - 1]} {yil} dönemi
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              checked={kalici}
              disabled={!kaliciIzni}
              onChange={() => { setKalici(true); if (yol) void onizleYolla(yol, true); }}
            />
            Kalıcı sabit norm {!kaliciIzni && <span className="text-muted-foreground">(lokasyon düzenleme yetkisi gerekir)</span>}
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void sablonIndir()}>
            <Download className="size-3.5" /> Şablon indir
          </Button>
          <Button size="sm" disabled={mesgul} onClick={() => void dosyaSec()}>
            <Upload className="size-3.5" /> Dosya seç ve önizle
          </Button>
          {onizleme && <span className="text-xs text-muted-foreground">{onizleme.dosyaAdi}</span>}
        </div>

        {onizleme && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge variant="outline" className={DURUM_ROZET["YENİ"].cls}>{onizleme.ozet.yeni} yeni</Badge>
              <Badge variant="outline" className={DURUM_ROZET["GÜNCELLENECEK"].cls}>{onizleme.ozet.guncellenecek} güncellenecek</Badge>
              <Badge variant="outline" className={DURUM_ROZET.AYNI.cls}>{onizleme.ozet.ayni} aynı</Badge>
              {onizleme.ozet.hatali > 0 && <Badge variant="outline" className={DURUM_ROZET.HATA.cls}>{onizleme.ozet.hatali} hatalı</Badge>}
              {onizleme.ozet.yetkisiz > 0 && <Badge variant="outline" className={DURUM_ROZET["YETKİSİZ"].cls}>{onizleme.ozet.yetkisiz} yetkisiz</Badge>}
            </div>
            <div className="max-h-72 overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5 text-left font-medium">Sayfa</th>
                    <th className="px-2 py-1.5 text-left font-medium">Kod / Lokasyon</th>
                    <th className="px-2 py-1.5 text-left font-medium">Görev</th>
                    <th className="px-2 py-1.5 text-right font-medium">Mevcut</th>
                    <th className="px-2 py-1.5 text-right font-medium">Yeni</th>
                    <th className="px-2 py-1.5 text-left font-medium">Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {onizleme.satirlar.map((s, i) => (
                    <tr key={`${s.sayfa}-${s.satirNo}-${i}`} className="border-t">
                      <td className="px-2 py-1">{s.sayfa === "LOKASYON" ? "Lokasyon" : "Görev"}</td>
                      <td className="px-2 py-1"><span className="font-mono">{s.kod || "—"}</span> {s.lokasyonAd ?? ""}</td>
                      <td className="px-2 py-1">{s.gorevAd ?? "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{s.mevcutNorm ?? "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums font-medium">{s.yeniNorm ?? "—"}</td>
                      <td className="px-2 py-1">
                        <Badge variant="outline" className={cn("text-[10px]", DURUM_ROZET[s.durum].cls)}>{DURUM_ROZET[s.durum].ad}</Badge>
                        {s.mesaj && <span className="ml-1.5 text-destructive">{s.mesaj}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button size="sm" variant="outline" disabled={mesgul} onClick={kapat}>Kapat</Button>
          {onizleme && (
            <Button size="sm" disabled={mesgul || uygulanacak === 0} onClick={() => void uygula()}>
              Onayla ve uygula ({uygulanacak})
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
