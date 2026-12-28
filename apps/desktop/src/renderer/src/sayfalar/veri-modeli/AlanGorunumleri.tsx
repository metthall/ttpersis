/**
 * Çalışma alanının "Görünümler" sekmesi: alana bağlı model sorguları ve panolar canlı çalışır (veri kopyalanmaz).
 * Rakamlar izleyenin kendi yetkisiyle hesaplanır: alana üye olmak bordro verisi görmek demek değildir.
 */
import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { KayitliSorgu, ModelSonucu, ModelSorgusu, SorguGorunumu } from "@bordro/db/veri-modeli";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useTema } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { islemIzni } from "../../lib/alan-izin";
import { Panolar } from "./Panolar";
import { SonucGorunumu } from "./SonucGorunumu";

const SAKLA = "bordro.veriModeli.sorgu";

export function AlanGorunumleri({ alanId, duzenle }: { alanId: number; duzenle: boolean }) {
  const { firma, git } = useCalisma();
  const { koyu } = useTema();
  const firmaId = firma?.id ?? null;
  const [bolum, setBolum] = useState<"sorgu" | "pano">("sorgu");
  const [liste, setListe] = useState<KayitliSorgu[]>([]);
  const [acik, setAcik] = useState<number | null>(null);
  const [sonuc, setSonuc] = useState<ModelSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const yukle = useCallback(() => window.api["model:sorgular"](firmaId, alanId).then(setListe, (e) => toast.error(hataMesaji(e))), [alanId, firmaId]);
  useEffect(() => { setAcik(null); setSonuc(null); void yukle(); }, [yukle]);
  const ac = async (s: KayitliSorgu) => {
    setAcik(s.id); setSonuc(null); setHata(null);
    try { setSonuc((await window.api["model:sorguCalistir"](s.id, firmaId)).sonuc); } catch (e) { setHata(hataMesaji(e)); }
  };
  const sil = async (s: KayitliSorgu) => {
    if (!window.confirm(`"${s.ad}" görünümü alandan silinsin mi?`)) return;
    try { await window.api["model:sorguSil"](s.id); if (acik === s.id) { setAcik(null); setSonuc(null); } await yukle(); } catch (e) { toast.error(hataMesaji(e)); }
  };
  const keşfetteAc = (sorgu: ModelSorgusu, _g?: SorguGorunumu) => { localStorage.setItem(SAKLA, JSON.stringify(sorgu)); git("veriModeli"); };
  const secili = liste.find((x) => x.id === acik) ?? null;
  const yazabilir = duzenle && islemIzni("model.yaz");

  return (
    <div className="space-y-3 text-sm">
      <p className="max-w-3xl text-xs text-muted-foreground">
        Görünümler Veri Modeli'nden gelir ve canlı çalışır. Rakamlar sizin yetkinizle hesaplanır: alana üye olmak bordro verisi görmek demek değildir.
      </p>
      <div className="flex rounded-lg border p-0.5 text-xs w-fit">
        {([["sorgu", "Sorgular"], ["pano", "Panolar"]] as const).map(([k, ad]) => (
          <Button key={k} size="sm" variant={bolum === k ? "secondary" : "ghost"} className="h-7" onClick={() => setBolum(k)}>{ad}</Button>
        ))}
      </div>
      {bolum === "pano" && <Panolar firmaId={firmaId} koyu={koyu} alanId={alanId} saltOkunur={!yazabilir} sorguAc={keşfetteAc} />}
      {bolum === "sorgu" && (
        <>
          {!liste.length && <p className="text-muted-foreground">Bu alanda henüz sorgu yok.</p>}
          <ul className="max-w-3xl divide-y rounded border">
            {liste.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <button className="min-w-0 flex-1 text-left" onClick={() => ac(s)}>
                  <div className={cn("truncate", acik === s.id && "font-medium text-primary")}>{s.ad}</div>
                  <div className="text-xs text-muted-foreground">{s.sahip}{s.klasor ? ` · ${s.klasor}` : ""}{s.aciklama ? ` · ${s.aciklama}` : ""}</div>
                </button>
                {yazabilir && <Button size="sm" variant="ghost" onClick={() => sil(s)} aria-label="Sil"><Trash2 className="size-4" /></Button>}
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" onClick={() => git("veriModeli")}>Veri Modeli'nde yeni sorgu kur</Button>
          {hata && <p className="rounded bg-destructive/10 p-2 text-destructive">{hata}</p>}
          {sonuc && secili && (
            <div className="rounded-lg border bg-card">
              <SonucGorunumu sonuc={sonuc} sorgu={secili.sorgu} gorunum={secili.gorunum} koyu={koyu} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
