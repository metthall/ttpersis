/** Asistanın ürettiği çok kartlı PNG/PDF görsel rapor kartı: önizleme, ortak Dialog ile büyütme, PNG/PDF indirme. */
import { useCallback, useEffect, useState } from "react";
import { Download, FileText, Loader2, Maximize2, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { csrfYenile } from "../../web/api-istemci";
import type { Gorsel } from "./AsistanGrafik";

type GorselRapor = Extract<Gorsel, { tur: "gorselRapor" }>;

async function yanitHatasi(r: Response, varsayilan: string): Promise<string> {
  if (r.status === 401) {
    // Oturum düşüşünü merkezi yenileme / yönlendirme akışına bildir.
    await csrfYenile();
  }
  try {
    const j = (await r.json()) as { mesaj?: string };
    if (j?.mesaj) return j.mesaj;
  } catch { /* sunucu JSON dönmedi */ }
  return `${varsayilan} (${r.status})`;
}

export default function AsistanGorselRapor({ gorsel }: { gorsel: GorselRapor }) {
  const [url, setUrl] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [indirHata, setIndirHata] = useState<string | null>(null);
  const [buyuk, setBuyuk] = useState(false);
  const [indiriliyor, setIndiriliyor] = useState<"png" | "pdf" | null>(null);
  const [denemeNo, setDenemeNo] = useState(0);

  useEffect(() => {
    const iptal = new AbortController();
    let aktifUrl: string | null = null;
    setUrl(null);
    setHata(null);
    setIndirHata(null);

    const u = `/api/ai/gorsel-rapor/${encodeURIComponent(gorsel.raporId)}?bicim=png`;
    fetch(u, { credentials: "same-origin", signal: iptal.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(await yanitHatasi(r, "Görsel yüklenemedi"));
        return r.blob();
      })
      .then((blob) => {
        if (iptal.signal.aborted) return;
        aktifUrl = URL.createObjectURL(blob);
        setUrl(aktifUrl);
      })
      .catch((e) => {
        if (iptal.signal.aborted) return;
        setHata(hataMesaji(e));
      });
    return () => {
      iptal.abort();
      if (aktifUrl) URL.revokeObjectURL(aktifUrl);
    };
  }, [gorsel.raporId, denemeNo]);

  const indir = useCallback(async (bicim: "png" | "pdf") => {
    setIndiriliyor(bicim);
    setIndirHata(null);
    try {
      const r = await fetch(`/api/ai/gorsel-rapor/${encodeURIComponent(gorsel.raporId)}?bicim=${bicim}&indir=1`, {
        credentials: "same-origin",
      });
      if (!r.ok) throw new Error(await yanitHatasi(r, "İndirme başarısız"));
      const blob = await r.blob();
      const dl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = dl;
      a.download = `${gorsel.dosyaAdi.replace(/\.(png|pdf)$/i, "")}.${bicim}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dl), 30_000);
    } catch (e) {
      setIndirHata(hataMesaji(e));
    } finally {
      setIndiriliyor(null);
    }
  }, [gorsel.dosyaAdi, gorsel.raporId]);

  const temaEtiketi = gorsel.tema === "acik_baski" ? "Açık baskı" : "Koyu neon";

  return (
    <>
      <figure className="overflow-hidden rounded-lg border bg-card">
        <figcaption className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5">
          <span className="min-w-[120px] flex-1 truncate font-medium" title={gorsel.baslik}>{gorsel.baslik}</span>
          <Badge variant="outline" className="shrink-0 text-[11px]">{gorsel.kartSayisi} kart · {temaEtiketi}</Badge>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="icon-sm" variant="ghost" title="Tam ekran aç" aria-label="Tam ekran aç" disabled={!url} onClick={() => setBuyuk(true)}>
              <Maximize2 />
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={indiriliyor !== null} onClick={() => void indir("png")}>
              {indiriliyor === "png" ? <Loader2 className="animate-spin" /> : <Download />}
              <span>PNG</span>
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={indiriliyor !== null} onClick={() => void indir("pdf")}>
              {indiriliyor === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />}
              <span>PDF</span>
            </Button>
          </div>
        </figcaption>
        {indirHata && (
          <p role="alert" className="border-b bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            {indirHata}
          </p>
        )}
        <div className="grid min-h-[220px] place-items-center bg-muted/40 p-2">
          {hata ? (
            <div role="alert" className="flex flex-col items-center gap-2 p-3 text-center text-sm text-destructive">
              <p>{hata}</p>
              <Button size="sm" variant="outline" onClick={() => setDenemeNo((n) => n + 1)}>
                <RotateCcw /> Yeniden dene
              </Button>
            </div>
          ) : !url ? (
            <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
              <span className="sr-only">Görsel rapor yükleniyor</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setBuyuk(true)}
              aria-label={`${gorsel.baslik} raporunu tam ekran aç`}
              className="w-full cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <img
                src={url}
                alt={gorsel.baslik}
                className="max-h-[420px] w-full rounded object-contain"
              />
            </button>
          )}
        </div>
      </figure>

      <Dialog open={buyuk} onOpenChange={setBuyuk}>
        <DialogContent className="flex h-[90vh] max-w-[94vw] flex-col gap-3 p-4">
          <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pr-8">
            <DialogTitle className="min-w-0 truncate text-sm font-medium">{gorsel.baslik}</DialogTitle>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={indiriliyor !== null} onClick={() => void indir("png")}>
                {indiriliyor === "png" ? <Loader2 className="animate-spin" /> : <Download />} PNG indir
              </Button>
              <Button size="sm" variant="secondary" disabled={indiriliyor !== null} onClick={() => void indir("pdf")}>
                {indiriliyor === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />} PDF indir
              </Button>
            </div>
          </DialogHeader>
          {indirHata && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
              {indirHata}
            </p>
          )}
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto rounded-md bg-muted/40 p-2">
            {url && <img src={url} alt={gorsel.baslik} className="max-h-full max-w-full rounded object-contain" />}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
