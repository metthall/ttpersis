/** Lokasyon norm hedefini dönemlik (tek/çoklu sezonluk ay) veya kalıcı olarak düzenleme penceresi. */
import { useState } from "react";
import { toast } from "sonner";
import type { NormKadroSatiri } from "@bordro/db/tipler";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { AY_ADI } from "./ortak";

export function NormHedefModal({
  lokasyon,
  yil,
  ay,
  kaliciIzni,
  kapat,
  bitti,
}: {
  lokasyon: NormKadroSatiri;
  yil: number;
  ay: number;
  kaliciIzni: boolean;
  kapat: () => void;
  bitti: () => Promise<void>;
}) {
  const [mod, setMod] = useState<"donem" | "kalici">("donem");
  const [normStr, setNormStr] = useState(lokasyon.norm === null ? "" : String(lokasyon.norm));
  const [notMetni, setNotMetni] = useState(lokasyon.hedefNot ?? "");
  const [seciliAylar, setSeciliAylar] = useState<Set<number>>(() => new Set([ay]));
  const [mesgul, setMesgul] = useState(false);

  const ayDegis = (m: number) => {
    setSeciliAylar((prev) => {
      const y = new Set(prev);
      if (y.has(m)) y.delete(m);
      else y.add(m);
      return y;
    });
  };

  const kaydet = async () => {
    const bos = normStr.trim() === "";
    if (!bos && (!/^\d+$/.test(normStr.trim()) || Number(normStr) > 10000)) {
      toast.error("Norm sayısı 0–10.000 arasında bir tam sayı olmalı");
      return;
    }
    const norm = bos ? null : Number(normStr.trim());
    if (mod === "donem" && seciliAylar.size === 0) {
      toast.error("En az bir ay seçin");
      return;
    }
    setMesgul(true);
    try {
      const r = await window.api["norm:hedefKaydet"]({
        lokasyonId: lokasyon.id,
        yil,
        ay,
        norm,
        kalici: mod === "kalici",
        notMetni: notMetni.trim() || null,
        cokluAylar: mod === "donem" ? [...seciliAylar] : undefined,
      });
      toast.success(
        mod === "kalici"
          ? `${lokasyon.ad} sabit normu güncellendi`
          : norm === null
            ? `${r.guncellenen} ayın özel normu kaldırıldı (sabit norma dönüldü)`
            : `${r.guncellenen} ay için norm hedefi kaydedildi`,
      );
      kapat();
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && !mesgul && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Norm hedefi düzenle — {lokasyon.kod} {lokasyon.ad}</DialogTitle>
          <DialogDescription>
            Mevcut sabit norm: <b>{lokasyon.sabitNorm ?? "—"}</b> · {AY_ADI[ay - 1]} {yil} etkin normu: <b>{lokasyon.norm ?? "—"}</b>
            {lokasyon.hedefKaynak === "DONEM" ? " (dönemlik)" : lokasyon.hedefKaynak === "SABIT" ? " (sabit)" : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <fieldset className="flex flex-wrap gap-4" disabled={mesgul}>
            <legend className="sr-only">Norm hedefi türü</legend>
            <label className="flex items-center gap-2 text-xs">
              <input type="radio" checked={mod === "donem"} onChange={() => setMod("donem")} />
              Dönemlik / sezonluk plan ({yil})
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="radio"
                checked={mod === "kalici"}
                disabled={!kaliciIzni}
                onChange={() => setMod("kalici")}
              />
              Kalıcı sabit norm {!kaliciIzni && <span className="text-muted-foreground">(lokasyon düzenleme yetkisi gerekir)</span>}
            </label>
          </fieldset>

          <div className="space-y-1">
            <Label htmlFor="norm-hedef-sayi" className="text-xs">Hedef norm kişi sayısı</Label>
            <Input
              id="norm-hedef-sayi"
              type="number"
              min={0}
              max={10000}
              value={normStr}
              onChange={(e) => setNormStr(e.target.value)}
              placeholder={mod === "donem" ? "Boş bırakılırsa sabit norma döner" : "Boş bırakılırsa temizlenir"}
            />
          </div>

          {mod === "donem" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Uygulanacak aylar ({yil})</Label>
                <div className="flex gap-2 text-[11px]">
                  <button type="button" className="text-primary hover:underline" onClick={() => setSeciliAylar(new Set([6, 7, 8]))}>Yaz</button>
                  <button type="button" className="text-primary hover:underline" onClick={() => setSeciliAylar(new Set(Array.from({ length: 12 }, (_, i) => i + 1)))}>Tüm yıl</button>
                  <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSeciliAylar(new Set([ay]))}>Sadece {AY_ADI[ay - 1]}</button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 rounded-md border p-2.5 text-xs">
                {AY_ADI.map((ad, idx) => {
                  const m = idx + 1;
                  return (
                    <label key={m} className="flex items-center gap-1.5 cursor-pointer">
                      <Checkbox checked={seciliAylar.has(m)} onCheckedChange={() => ayDegis(m)} />
                      <span>{ad}</span>
                    </label>
                  );
                })}
              </div>
              <div className="space-y-1">
                <Label htmlFor="norm-hedef-not" className="text-xs">Not (isteğe bağlı, ör. Yaz sezonu / Bayram takviyesi)</Label>
                <Textarea id="norm-hedef-not" rows={2} maxLength={500} value={notMetni} onChange={(e) => setNotMetni(e.target.value)} />
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" disabled={mesgul} onClick={kapat}>Vazgeç</Button>
          <Button size="sm" disabled={mesgul} onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
