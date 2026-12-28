/**
 * Mesai Hesabı — Excel'de hesaplanan fazla saat, resmi tatil saati ya da net tutar sonucunu işleme penceresi.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, FileSpreadsheet, Trash2 } from "lucide-react";
import { dkMetni } from "@bordro/db/puantaj-hesap";
import type { MesaiExcelDosyaOzeti, MesaiExcelEslesme, MesaiExcelOnizleme } from "../../../../shared/api";
import { Secim, type Secenek } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const kurusMetni = (k: number) => tl((k / 100).toFixed(2));
const DURUM_RENK = {
  "YENİ": "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "GÜNCELLE": "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  HATA: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
} as const;

const ALANLAR: Array<{ alan: keyof MesaiExcelEslesme; etiket: string; aciklama: string }> = [
  { alan: "tc", etiket: "TC kimlik no", aciklama: "TC veya Sicil no'dan en az biri" },
  { alan: "sicil", etiket: "Sicil no (PDKS)", aciklama: "TC yoksa eşleştirme için" },
  { alan: "fazlaSaat", etiket: "Fazla saat (×1,5)", aciklama: "Ondalık (12,5) veya 12:30" },
  { alan: "tatilSaat", etiket: "Resmi tatil saati (×1,0)", aciklama: "İsteğe bağlı" },
  { alan: "tutar", etiket: "Net tutar (TL)", aciklama: "Doluysa saat yerine net esas alınır" },
];

interface Props {
  firmaId: number;
  yil: number;
  ay: number;
  donemEtiketi: string;
  excelAdet: number;
  saltOkunur: boolean;
  kilitli: boolean;
  kapat: () => void;
  yuklendi: () => Promise<void>;
}

export function ExcelYukle({ firmaId, yil, ay, donemEtiketi, excelAdet, saltOkunur, kilitli, kapat, yuklendi }: Props) {
  const [yol, setYol] = useState<string | null>(null);
  const [dosya, setDosya] = useState<MesaiExcelDosyaOzeti | null>(null);
  const [baslikSatiri, setBaslikSatiri] = useState("1");
  const [eslesme, setEslesme] = useState<MesaiExcelEslesme>({});
  const [onizleme, setOnizleme] = useState<MesaiExcelOnizleme | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const oku = async (hedef: string, sayfa?: string, satir = 1) => {
    setMesgul(true);
    try {
      const d = await window.api["mesai:excelOku"](hedef, sayfa, satir);
      setYol(hedef);
      setDosya(d);
      setBaslikSatiri(String(d.baslikSatiri));
      setEslesme(d.oneri);
      setOnizleme(null);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const dosyaSec = async () => {
    const p = await window.api["dosya:excelSec"]();
    if (p) await oku(p);
  };

  useEffect(() => {
    if (!dosya) return;
    let iptal = false;
    void window.api["mesai:excelOnizle"](firmaId, yil, ay, dosya.anahtar, eslesme)
      .then((o) => { if (!iptal) setOnizleme(o); })
      .catch((e) => { if (!iptal) toast.error(hataMesaji(e)); });
    return () => { iptal = true; };
  }, [firmaId, yil, ay, dosya, eslesme]);

  const sutunSecenekleri = useMemo<Secenek[]>(() => {
    if (!dosya) return [];
    return dosya.basliklar.map((b, i) => {
      const ornek = dosya.ornekler[i]?.[0];
      return { deger: String(i), etiket: ornek ? `${b} (ör. ${ornek})` : b };
    });
  }, [dosya]);

  const kaydet = async () => {
    if (!dosya || !onizleme || onizleme.genelHatalar.length || !onizleme.gecerli) return;
    setMesgul(true);
    try {
      const r = await window.api["mesai:excelKaydet"](firmaId, yil, ay, dosya.anahtar, eslesme);
      toast.success(`${r.yazilan} kişinin Excel mesai sonucu işlendi${r.atlanan ? `, ${r.atlanan} satır atlandı` : ""}`);
      await yuklendi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const tumunuTemizle = async () => {
    setMesgul(true);
    try {
      const n = await window.api["mesai:excelSil"](firmaId, yil, ay);
      toast.success(`${n} Excel kaydı temizlendi; PDKS hesabına dönüldü`);
      await yuklendi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const salt = saltOkunur || kilitli;
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-3xl" data-mesai-excel>
        <DialogHeader>
          <DialogTitle>Excel mesai sonucunu işle · {donemEtiketi}</DialogTitle>
          <DialogDescription>
            Excel'den gelen saat veya net tutar seçili ayın mesai listesinde PDKS hesabının yerine geçer; bordroya yalnız onayla yazılır.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          <Button size="sm" variant="outline" disabled={mesgul || salt} onClick={() => void dosyaSec()}>
            <FileSpreadsheet /> {dosya ? "Dosya değiştir" : "Excel seç"}
          </Button>
          {dosya && (
            <>
              <div className="w-44">
                <Label className="text-[11px] text-muted-foreground">Sayfa</Label>
                <Secim deger={dosya.sayfa} devreDisi={mesgul} degisti={(s) => s && yol && void oku(yol, s, 1)} secenekler={dosya.sayfalar} />
              </div>
              <div className="w-24">
                <Label className="text-[11px] text-muted-foreground">Başlık satırı</Label>
                <div className="flex gap-1">
                  <Input className="h-8" value={baslikSatiri} onChange={(e) => setBaslikSatiri(e.target.value)} />
                  <Button size="sm" variant="outline" className="h-8 px-2" disabled={mesgul} onClick={() => {
                    const n = Math.max(1, Math.round(Number(baslikSatiri) || 1));
                    if (yol) void oku(yol, dosya.sayfa, n);
                  }}>Oku</Button>
                </div>
              </div>
              <span className="truncate text-xs text-muted-foreground">{dosya.dosya} · {dosya.satirSayisi} satır</span>
            </>
          )}
        </div>

        {dosya && (
          <div className="grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3">
            {ALANLAR.map((a) => (
              <div key={a.alan} className="grid gap-1">
                <Label className="text-xs">{a.etiket}</Label>
                <Secim
                  deger={eslesme[a.alan] != null ? String(eslesme[a.alan]) : null}
                  degisti={(v) => setEslesme((e) => ({ ...e, [a.alan]: v === null ? null : Number(v) }))}
                  bos="Seçilmedi"
                  secenekler={sutunSecenekleri}
                />
                <span className="text-[11px] text-muted-foreground">{a.aciklama}</span>
              </div>
            ))}
          </div>
        )}

        {onizleme && onizleme.genelHatalar.length > 0 && (
          <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div>{onizleme.genelHatalar.join(" · ")}</div>
          </div>
        )}

        {onizleme && !onizleme.genelHatalar.length && (
          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            <div className="text-xs text-muted-foreground">
              {onizleme.gecerli} geçerli kişi{onizleme.hatali > 0 ? ` · ${onizleme.hatali} hatalı satır atlanacak` : ""}
            </div>
            <div className="min-h-0 max-h-64 overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/90 text-left">
                  <tr className="border-b">
                    <th className="px-2 py-1.5 font-medium">Durum</th>
                    <th className="px-2 py-1.5 font-medium">Kişi</th>
                    <th className="px-2 py-1.5 text-right font-medium">Fazla</th>
                    <th className="px-2 py-1.5 text-right font-medium">Tatil</th>
                    <th className="px-2 py-1.5 text-right font-medium">Net tutar</th>
                    <th className="px-2 py-1.5 font-medium">Not</th>
                  </tr>
                </thead>
                <tbody>
                  {onizleme.satirlar.map((s, i) => (
                    <tr key={`${s.personelId ?? "h"}-${i}`} className="border-b last:border-0">
                      <td className="px-2 py-1">
                        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", DURUM_RENK[s.durum])}>{s.durum}</span>
                      </td>
                      <td className="px-2 py-1 font-medium">{s.ad}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{s.fazlaDk ? dkMetni(s.fazlaDk) : ""}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{s.tatilDk ? dkMetni(s.tatilDk) : ""}</td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        {s.hesapTutarKurus ? `${kurusMetni(s.hesapTutarKurus)}${s.tutarKurus !== null ? " (Excel)" : ""}` : ""}
                      </td>
                      <td className="px-2 py-1 text-muted-foreground">{s.notlar.join(" · ")}</td>
                    </tr>
                  ))}
                  {!onizleme.satirlar.length && (
                    <tr><td colSpan={6} className="px-2 py-4 text-center text-muted-foreground">Eşleşen satır bulunamadı.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter className="flex-wrap items-center gap-2">
          {excelAdet > 0 && !salt && (
            <Button variant="outline" className="mr-auto text-destructive" disabled={mesgul} onClick={() => void tumunuTemizle()}>
              <Trash2 /> Mevcut Excel kayıtlarını temizle ({excelAdet})
            </Button>
          )}
          <Button variant="outline" onClick={kapat}>Kapat</Button>
          <Button
            disabled={salt || mesgul || !onizleme || onizleme.genelHatalar.length > 0 || !onizleme.gecerli}
            onClick={() => void kaydet()}
          >
            Yükle ({onizleme?.gecerli ?? 0})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
