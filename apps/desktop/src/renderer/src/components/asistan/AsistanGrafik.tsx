/** Asistanın sohbette gösterdiği grafik. Tarif asistandan, veri kullanıcının kendi yetkisiyle programdan gelir; eski sohbette de güncel veriyi gösterir. */
import { useEffect, useState } from "react";
import { Loader2, SquareArrowOutUpRight } from "lucide-react";
import type { ModelSonucu, SorguGorunumu } from "@bordro/db/veri-modeli";
import { bilesenTuru } from "@bordro/db/veri-modeli";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useTema } from "@/lib/tema";
import type { HazirSorgu } from "../../calisma";
import { SonucGorunumu } from "../../sayfalar/veri-modeli/SonucGorunumu";

export type Gorsel =
  | (Omit<HazirSorgu, "gorunum"> & { tur: "grafik" | "ekran"; gorunum: string })
  | { tur: "gorselRapor"; raporId: string; baslik: string; tema: string; bicim: "png" | "pdf"; dosyaAdi: string; kartSayisi: number }
  | { tur: "etkilesimli"; baslik: string; aciklama?: string; html: string; yukseklik?: number }
  | { tur: "dosyaCikti"; ciktiId: string; baslik: string; bicim: string; dosyaAdi: string; boyut: number; ozet?: string };

const EKRAN_KARSILIGI: Record<string, SorguGorunumu> = { cizgi: "line", pasta: "donut", halka: "donut", tablo: "tablo", kpi: "kpi", line: "line", donut: "donut" };
export const hazirSorgu = (g: Extract<Gorsel, { tur: "grafik" | "ekran" }>): HazirSorgu => ({ baslik: g.baslik, firmaId: g.firmaId, sorgu: g.sorgu, gorunum: EKRAN_KARSILIGI[g.gorunum] ?? "bar" });

export default function AsistanGrafik({ gorsel, genis, ac }: { gorsel: Extract<Gorsel, { tur: "grafik" | "ekran" }>; genis: boolean; ac?: () => void }) {
  const { koyu } = useTema();
  const [sonuc, setSonuc] = useState<ModelSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  useEffect(() => {
    let iptal = false;
    window.api["model:sorgula"](gorsel.firmaId, gorsel.sorgu).then((s) => { if (!iptal) setSonuc(s); }, (e) => { if (!iptal) setHata(hataMesaji(e)); });
    return () => { iptal = true; };
  }, [gorsel]);
  const yukseklik = genis ? 380 : 300;
  return (
    <figure className="overflow-hidden rounded-lg border bg-card">
      <figcaption className="flex items-center gap-2 border-b px-3 py-1.5 font-medium">
        <span className="min-w-0 flex-1 truncate" title={gorsel.baslik}>{gorsel.baslik}</span>
        {ac && <Button size="icon-sm" variant="ghost" title="Veri Modeli'nde aç" aria-label="Veri Modeli'nde aç" onClick={ac}><SquareArrowOutUpRight /></Button>}
      </figcaption>
      <div style={{ minHeight: yukseklik }} className="grid">
        {hata ? <p className="self-center p-3 text-center text-destructive">{hata}</p>
          : !sonuc ? <Loader2 className="size-5 animate-spin place-self-center text-muted-foreground" />
          : <div className="min-w-0"><SonucGorunumu sonuc={sonuc} sorgu={gorsel.sorgu} gorunum={bilesenTuru(gorsel.gorunum)} koyu={koyu} yukseklik={yukseklik} kucuk /></div>}
      </div>
    </figure>
  );
}
