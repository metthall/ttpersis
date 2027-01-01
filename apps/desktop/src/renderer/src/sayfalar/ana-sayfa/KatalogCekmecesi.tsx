/** + Widget Kütüphanesi Çekmecesi: arama, 7 kategori filtresi, yetki süzmesi ve tek tık ekleme. */
import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { AnaWidgetOgesi, AnaWidgetKutuphaneKaydi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { WIDGET_KATALOGU, WIDGET_KATEGORILERI, widgetIzinliMi } from "./katalog";
import type { WidgetId, WidgetKategorisi } from "./tipler";

export function KatalogCekmecesi({
  acik,
  kapat,
  mevcutOgeler,
  onEkle,
  kutuphane, onOzelEkle, onTamamenSil, onDuzenle, mesgul,
}: {
  acik: boolean;
  kapat: () => void;
  mevcutOgeler: AnaWidgetOgesi[];
  onEkle: (wid: WidgetId) => void;
  kutuphane: AnaWidgetKutuphaneKaydi[];
  mesgul: boolean;
  onOzelEkle: (kayit: AnaWidgetKutuphaneKaydi) => void;
  onTamamenSil?: (id: string) => void;
  onDuzenle: (kayit: AnaWidgetKutuphaneKaydi) => void;
}) {
  const [arama, setArama] = useState("");
  const [kategori, setKategori] = useState<"Tümü" | WidgetKategorisi>("Tümü");
  const [sadeceYeni, setSadeceYeni] = useState(false);

  const izinliListe = useMemo(() => WIDGET_KATALOGU.filter(widgetIzinliMi), []);
  const filtrelenmis = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr");
    return izinliListe.filter((w) => {
      if (sadeceYeni && !w.yeni) return false;
      if (kategori !== "Tümü" && w.kat !== kategori) return false;
      if (q && !(w.ad + " " + w.aciklama + " " + w.kat).toLocaleLowerCase("tr").includes(q)) return false;
      return true;
    });
  }, [izinliListe, arama, kategori, sadeceYeni]);

  return (
    <Dialog open={acik} onOpenChange={(o) => !o && !mesgul && kapat()}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b bg-card px-5 py-3.5">
          <DialogTitle className="text-base">Widget Kütüphanesi</DialogTitle>
          <DialogDescription className="text-xs">
            Tasarımlarınızı düzenleyin, tuvale ekleyin veya tüm kullanımlarıyla silin. Tasarım değişiklikleri kullanıldığı tüm tuvallere yansır.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 border-b bg-muted/30 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={arama}
                onChange={(e) => setArama(e.target.value)}
                placeholder="Widget ara (ör. ısı, fark, teşvik, bant, taşeron, pdks, ai)…"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
              <Checkbox checked={sadeceYeni} onCheckedChange={(v) => setSadeceYeni(v === true)} />
              <span>Yalnız Yeni</span>
            </label>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 ana-ince-kaydir">
            {WIDGET_KATEGORILERI.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKategori(k)}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  kategori === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
                )}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 ana-ince-kaydir">
          <section className="space-y-3 sm:col-span-2" aria-label="Widget’larım">
            <h2 className="text-sm font-semibold">Widget’larım ({kutuphane.length})</h2>
            {!kutuphane.length && <p className="text-xs text-muted-foreground">Henüz kayıtlı tasarımınız yok. Widget oluştur ile başlayın.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {kutuphane.filter((k) => !arama.trim() || k.tasarim.baslik.toLocaleLowerCase("tr-TR").includes(arama.trim().toLocaleLowerCase("tr-TR"))).map((k) => <div key={k.id} className="space-y-3 rounded-xl border bg-card p-3.5">
                <h3 className="text-sm font-semibold">{k.tasarim.baslik}</h3>
                <p className="text-xs text-muted-foreground">{k.tasarim.sekmeler.length} sekme · {k.w}×{k.h}</p>
                <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={mesgul} aria-label={`${k.tasarim.baslik} tasarımını düzenle`} onClick={() => onDuzenle(k)}><Pencil className="mr-1 size-3.5" /> Düzenle</Button>{onTamamenSil && <Button size="sm" variant="outline" className="text-destructive" disabled={mesgul} aria-label={`${k.tasarim.baslik} tasarımını tamamen sil`} onClick={() => onTamamenSil(k.id)}><Trash2 className="mr-1 size-3.5" /> Tamamen sil</Button>}<Button size="sm" disabled={mesgul} onClick={() => onOzelEkle(k)}><Plus className="mr-1 size-3.5" /> Tuvale ekle</Button></div>
              </div>)}
            </div>
          </section>
          <h2 className="border-t pt-3 text-sm font-semibold sm:col-span-2">Hazır şablonlar ({izinliListe.length})</h2>
          {filtrelenmis.map((w) => {
            const Ikon = w.ikon;
            const ekliSayi = mevcutOgeler.filter((x) => x.wid === w.id).length;
            return (
              <div key={w.id} className="flex flex-col justify-between gap-2.5 rounded-xl border bg-card p-3.5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                      <Ikon className="size-4 shrink-0 text-primary" />
                      <span className="truncate">{w.ad}</span>
                      {w.yeni && (
                        <span className="shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-800 dark:bg-green-950 dark:text-green-300">
                          Yeni
                        </span>
                      )}
                    </div>
                    {ekliSayi > 0 && (
                      <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        Eklendi ({ekliSayi})
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{w.kat}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{w.aciklama}</p>
                </div>
                <div className="flex items-center justify-between gap-2 border-t pt-2.5">
                  <span className="text-[11px] tabular text-muted-foreground">
                    Boyut: {w.boyutlar.map(([bw, bh]) => `${bw}×${bh}`).join(", ")}
                  </span>
                  <Button size="sm" disabled={mesgul} className="h-7 gap-1 px-2.5 text-xs" onClick={() => onEkle(w.id)}>
                    <Plus className="size-3.5" /> Ekle
                  </Button>
                </div>
              </div>
            );
          })}
          {!filtrelenmis.length && (
            <div className="py-10 text-center text-sm text-muted-foreground sm:col-span-2">
              Aramaya uygun hazır şablon bulunamadı.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
