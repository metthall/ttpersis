/**
 * Organizasyon ve İş Analizi için Excel içe aktarma paneli (yalnız web/sunucu sürümü).
 * Akış: boş şablonu indir → doldur → Excel seç → ÖNİZLEME (hiçbir şey yazılmaz) → hata yoksa UYGULA (hep ya da hiç).
 */
import { useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import type { OrgExcelSonuc } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const DURUM: Record<string, { ad: string; sinif: string }> = {
  YENI: { ad: "Yeni", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  GUNCELLE: { ad: "Güncelle", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  AYNI: { ad: "Aynı", sinif: "bg-muted text-muted-foreground" },
  HATA: { ad: "Hata", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

export function ExcelAktarimPaneli({ tur, firmaId, yazabilir, bitti }: { tur: "org" | "isa"; firmaId: number | null; yazabilir: boolean; bitti: () => void }) {
  const [dosya, setDosya] = useState<string | null>(null);
  const [sonuc, setSonuc] = useState<OrgExcelSonuc | null>(null);
  const [calisiyor, setCalisiyor] = useState(false);
  const adi = tur === "org" ? "Organizasyon" : "İş analizi";
  const onizleKanal = tur === "org" ? "org:excelOnizle" : "isa:excelOnizle";
  const uygulaKanal = tur === "org" ? "org:excelUygula" : "isa:excelUygula";
  const sablonKanal = tur === "org" ? "org:sablon" : "isa:sablon";

  const sablonIndir = async () => {
    try { const y = await window.api[sablonKanal](); if (y) toast.success(`${adi} şablonu indirildi`, { description: y }); } catch (e) { toast.error(hataMesaji(e)); }
  };
  const sec = async () => {
    setCalisiyor(true);
    try {
      const d = await window.api["dosya:excelSec"]();
      if (!d) return;
      setDosya(d);
      setSonuc(await window.api[onizleKanal](d, firmaId));
    } catch (e) { toast.error(hataMesaji(e)); } finally { setCalisiyor(false); }
  };
  const uygula = async () => {
    if (!dosya) return;
    setCalisiyor(true);
    try {
      const s = await window.api[uygulaKanal](dosya, firmaId);
      setSonuc(s);
      if (s.uygulandi) { toast.success(`Kaydedildi: ${s.ozet.yeni} yeni, ${s.ozet.guncellenen} güncellendi`); setDosya(null); bitti(); }
      else toast.warning("Hiçbir kayıt yazılmadı; ayrıntı listede.");
    } catch (e) { toast.error(hataMesaji(e)); } finally { setCalisiyor(false); }
  };

  const degisiklik = sonuc ? sonuc.ozet.yeni + sonuc.ozet.guncellenen : 0;
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Boş şablonu indirip doldurun (gri italik satırlar örnektir, atlanır). Dosya önce <b>önizlenir</b>, hiçbir şey yazılmaz; hata yoksa <b>Uygula</b> hepsini tek işlemde yazar.
        Kodlar kısaltmalardan üretilir ve değişmez; aynı dosyayı tekrar yüklemek kayıt çoğaltmaz. Boş bırakılan isteğe bağlı hücre mevcut değeri korur.
        {tur === "org" ? " Görev tanımları TASLAK sürüm olarak gelir; onay ekrandan yapılır." : " Süreç, thread ve pipeline için görev/birim kodları Organizasyon'da tanımlı olmalı."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => void sablonIndir()}><Download className="size-3.5" /> Boş şablonu indir</Button>
        {yazabilir && <Button size="sm" onClick={() => void sec()} disabled={calisiyor}><Upload className="size-3.5" /> {calisiyor ? "Çalışıyor…" : "Excel seç ve önizle"}</Button>}
      </div>
      {sonuc && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <FileSpreadsheet className="size-4 text-muted-foreground" /><span className="font-medium">{sonuc.dosya}</span>
            <span className="rounded bg-emerald-100 px-1.5 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{sonuc.ozet.yeni} yeni</span>
            <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">{sonuc.ozet.guncellenen} güncelle</span>
            <span className="rounded bg-muted px-1.5 text-xs text-muted-foreground">{sonuc.ozet.ayni} aynı</span>
            {sonuc.ozet.hata > 0 && <span className="rounded bg-red-100 px-1.5 text-xs text-red-800 dark:bg-red-950 dark:text-red-300">{sonuc.ozet.hata} hata</span>}
            <span className="flex-1" />
            {yazabilir && !sonuc.uygulandi && (
              <Button size="sm" onClick={() => void uygula()} disabled={calisiyor || sonuc.ozet.hata > 0 || degisiklik === 0}
                title={sonuc.ozet.hata > 0 ? "Önce hataları düzeltin" : degisiklik === 0 ? "Değişiklik yok" : undefined}>
                Uygula ({degisiklik})
              </Button>
            )}
            {sonuc.uygulandi && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Uygulandı</span>}
          </div>
          {sonuc.uyarilar.map((u) => <div key={u} className="text-xs text-amber-700 dark:text-amber-400">{u}</div>)}
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-muted-foreground"><th className="py-1">Sayfa</th><th>Satır</th><th>Durum</th><th>Kod</th><th>Ad</th><th>Mesaj</th></tr></thead>
            <tbody>
              {sonuc.satirlar.map((s, i) => (
                <tr key={`${s.sayfa}-${s.satir}-${i}`} className="border-t align-top">
                  <td className="py-1">{s.sayfa}</td><td>{s.satir}</td>
                  <td><span className={cn("rounded px-1.5 text-xs", DURUM[s.durum]?.sinif)}>{DURUM[s.durum]?.ad}</span></td>
                  <td className="font-mono text-xs">{s.kod}</td><td>{s.ad}</td><td className="text-xs text-red-700 dark:text-red-400">{s.mesaj}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
