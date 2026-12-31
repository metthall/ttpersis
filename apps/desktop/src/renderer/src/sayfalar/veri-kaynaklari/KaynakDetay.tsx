/** Bir kaynağın ayrıntısı: çekilen veri, klasördeki dosyalar, çalışma geçmişi. */
import { useEffect, useState } from "react";
import type { VeriKaynagi, VeriKaynagiDetay, VeriKaynagiDosyasi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { DurumRozeti, sayi, TUR, zaman } from "./ortak";

const DOSYA: Record<VeriKaynagiDosyasi["durum"], { ad: string; sinif: string }> = {
  YENI: { ad: "Yeni", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  ACILDI: { ad: "Açıldı", sinif: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  ISLENDI: { ad: "İşlendi", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  ATLANDI: { ad: "Atlandı", sinif: "bg-muted text-muted-foreground" },
};
const SONUC = { DEGISTI: "Yeni veri geldi", AYNI: "Bağlandı", HATA: "Hata" } as const;
const boyut = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`);

export function KaynakDetay({ k, acabilir, mesgul, kapat, dosyaAc, dosyaDurum }: {
  k: VeriKaynagi; acabilir: boolean; mesgul: boolean; kapat: () => void; dosyaAc: (d: VeriKaynagiDosyasi) => void; dosyaDurum: (d: VeriKaynagiDosyasi, durum: "YENI" | "ISLENDI" | "ATLANDI") => void;
}) {
  const [d, setD] = useState<VeriKaynagiDetay | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const dosyali = k.tur === "KLASOR" || k.tur === "EXCEL_DOSYA" || k.tur === "SYNOLOGY_DSM";
  useEffect(() => {   // açıkken yeni veri gelirse yenilenir
    if (!k.gorebilir) return;
    let iptal = false;
    window.api["vk:detay"](k.id).then((r) => { if (!iptal) { setD(r); setHata(null); } }, (e) => { if (!iptal) setHata(hataMesaji(e)); });
    return () => { iptal = true; };
  }, [k.id, k.gorebilir, k.sonDegisim, k.durum]);

  return (
    <Dialog open onOpenChange={(a) => { if (!a) kapat(); }}>
      <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">{k.ad} <DurumRozeti durum={k.durum} /></DialogTitle>
          <DialogDescription>{TUR[k.tur].ad}{k.sonBasari ? ` · son bağlantı ${zaman(k.sonBasari)}` : ""}{k.aciklama ? ` · ${k.aciklama}` : ""}</DialogDescription>
        </DialogHeader>
        {(k.hata || k.sonHata) && <p role="alert" className="text-xs text-destructive">{k.hata ?? k.sonHata}</p>}
        <Tabs defaultValue={k.gorebilir && !(dosyali && !k.sonDegisim && k.dosyalar.length) ? "veri" : "dosya"} className="min-h-0 flex-1">
          <TabsList>{k.gorebilir && <TabsTrigger value="veri">Çekilen veri</TabsTrigger>}{dosyali && <TabsTrigger value="dosya">Dosyalar ({k.dosyalar.length})</TabsTrigger>}{k.gorebilir && <TabsTrigger value="gecmis">Geçmiş</TabsTrigger>}</TabsList>
          {!k.gorebilir && !dosyali && <p className="p-3 text-xs text-muted-foreground">Çekilen veriyi görmek için izniniz yok.</p>}
          <TabsContent value="veri" className="min-h-0">
            {hata ? <p className="p-3 text-xs text-destructive">{hata}</p> : !d ? <p className="p-3 text-xs text-muted-foreground">Yükleniyor…</p> : !d.veri ? <p className="p-3 text-xs text-muted-foreground">{k.bilgi ?? "Henüz veri çekilmedi."}</p> : <>
              <p className="pb-2 text-xs text-muted-foreground">{sayi(d.veri.toplam)} satır, {zaman(d.veri.zaman)}{d.veri.toplam > d.veri.satirlar.length ? ` · ilk ${d.veri.satirlar.length} satır gösteriliyor` : ""}{k.bilgi ? ` · ${k.bilgi}` : ""}</p>
              <div className="max-h-[52vh] overflow-auto rounded border">
                <table className="w-full text-xs"><thead className="sticky top-0 bg-muted"><tr>{d.veri.sutunlar.map((s) => <th key={s} className="whitespace-nowrap px-2 py-1 text-left font-medium">{s}</th>)}</tr></thead>
                  <tbody>{d.veri.satirlar.map((r, i) => <tr key={i} className="border-t">{r.map((h, j) => <td key={j} className="max-w-64 truncate whitespace-nowrap px-2 py-1">{h === null ? "" : typeof h === "boolean" ? (h ? "Evet" : "Hayır") : String(h)}</td>)}</tr>)}</tbody></table>
              </div>
            </>}
          </TabsContent>
          <TabsContent value="dosya" className="min-h-0 max-h-[56vh] overflow-auto">
            {k.dosyalar.length ? (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase text-muted-foreground"><th className="py-1.5">Dosya</th><th>Değişiklik</th><th>Boyut</th><th>Durum</th><th /></tr></thead>
                <tbody>{k.dosyalar.map((f) => (
                  <tr key={f.id} className="border-t">
                    <td className="py-1.5">{f.ad}</td><td className="whitespace-nowrap">{zaman(f.degisim)}</td><td className="whitespace-nowrap">{boyut(f.boyut)}</td>
                    <td><span title={f.durumZaman ? `${f.durumKullanici}, ${zaman(f.durumZaman)}` : undefined} className={cn("rounded px-1.5 py-0.5 text-xs", DOSYA[f.durum].sinif)}>{DOSYA[f.durum].ad}</span></td>
                    <td className="whitespace-nowrap text-right">{acabilir && <>
                      {f.durum === "YENI" || f.durum === "ACILDI"
                        ? <><Button size="sm" variant="ghost" disabled={mesgul} onClick={() => dosyaDurum(f, "ATLANDI")}>Atla</Button><Button size="sm" variant="ghost" disabled={mesgul} onClick={() => dosyaDurum(f, "ISLENDI")}>İşlendi</Button></>
                        : <Button size="sm" variant="ghost" disabled={mesgul} onClick={() => dosyaDurum(f, "YENI")}>Geri al</Button>}
                      <Button size="sm" variant="outline" disabled={mesgul} onClick={() => dosyaAc(f)}>Aç</Button>
                    </>}</td>
                  </tr>))}
                </tbody>
              </table>
            ) : <p className="p-3 text-xs text-muted-foreground">Klasörde uygun dosya yok.</p>}
          </TabsContent>
          <TabsContent value="gecmis" className="min-h-0 max-h-[56vh] overflow-auto">
            <p className="pb-2 text-xs text-muted-foreground">Yalnız değişiklikler ve hatalar yazılır; veri aynı kaldıkça satır eklenmez.</p>
            {d?.gecmis.length ? <table className="w-full text-xs"><tbody>{d.gecmis.map((g, i) => (
              <tr key={i} className="border-t"><td className="whitespace-nowrap py-1.5 pr-3">{zaman(g.zaman)}</td><td className={cn("whitespace-nowrap pr-3", g.sonuc === "HATA" && "text-destructive")}>{SONUC[g.sonuc]}</td><td className="whitespace-nowrap pr-3">{g.sonuc === "DEGISTI" ? `${sayi(g.satir)} satır` : ""}</td><td className="text-muted-foreground">{g.aciklama}</td></tr>))}</tbody></table>
              : <p className="p-3 text-xs text-muted-foreground">Henüz kayıt yok.</p>}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
