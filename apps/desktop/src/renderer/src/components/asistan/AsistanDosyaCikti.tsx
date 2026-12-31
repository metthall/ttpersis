/**
 * Persis AI tarafından üretilen ofis dosyası / grafik çıktısı indirme kartı (`/api/ai/cikti/:id`).
 */
import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText, FileType, Image as ImageIcon, Loader2, Presentation, RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { csrfYenile } from "../../web/api-istemci";
import type { Gorsel } from "./AsistanGrafik";

type DosyaCikti = Extract<Gorsel, { tur: "dosyaCikti" }>;

const boyutMetni = (b: number): string =>
  b >= 1024 * 1024
    ? `${(b / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`
    : b >= 1024
    ? `${Math.round(b / 1024).toLocaleString("tr-TR")} KB`
    : `${b.toLocaleString("tr-TR")} B`;

const bicimIkonu = (bicim: string) => {
  if (bicim === "xlsx" || bicim === "csv") return FileSpreadsheet;
  if (bicim === "pptx") return Presentation;
  if (bicim === "png") return ImageIcon;
  if (bicim === "docx") return FileType;
  return FileText;
};

export default function AsistanDosyaCikti({ gorsel }: { gorsel: DosyaCikti }) {
  const [indiriliyor, setIndiriliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [onizlemeUrl, setOnizlemeUrl] = useState<string | null>(null);
  const [onizlemeYukleniyor, setOnizlemeYukleniyor] = useState(false);
  const [onizlemeHata, setOnizlemeHata] = useState<string | null>(null);
  const [onizlemeDeneme, setOnizlemeDeneme] = useState(0);
  const Ikon = bicimIkonu(gorsel.bicim);

  useEffect(() => {
    setOnizlemeUrl(null);
    setOnizlemeHata(null);
    if (gorsel.bicim !== "png") {
      setOnizlemeYukleniyor(false);
      return;
    }
    const iptal = new AbortController();
    let aktif: string | null = null;
    setOnizlemeYukleniyor(true);
    const yukle = async (tekrar = false): Promise<Response> => {
      const r = await fetch(`/api/ai/cikti/${encodeURIComponent(gorsel.ciktiId)}`, { credentials: "same-origin", signal: iptal.signal });
      if (r.status === 401 && !tekrar) {
        await csrfYenile();
        return yukle(true);
      }
      return r;
    };
    yukle()
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`Görsel yüklenemedi (${r.status})`))))
      .then((blob) => {
        if (iptal.signal.aborted) return;
        aktif = URL.createObjectURL(blob);
        setOnizlemeUrl(aktif);
      })
      .catch((e) => {
        if (iptal.signal.aborted) return;
        setOnizlemeHata(hataMesaji(e));
      })
      .finally(() => {
        if (!iptal.signal.aborted) setOnizlemeYukleniyor(false);
      });
    return () => {
      iptal.abort();
      if (aktif) URL.revokeObjectURL(aktif);
    };
  }, [gorsel.bicim, gorsel.ciktiId, onizlemeDeneme]);

  const indir = useCallback(async () => {
    setIndiriliyor(true);
    setHata(null);
    try {
      const r = await fetch(`/api/ai/cikti/${encodeURIComponent(gorsel.ciktiId)}?indir=1`, { credentials: "same-origin" });
      if (!r.ok) {
        if (r.status === 401) await csrfYenile();
        let mesaj = `Dosya indirilemedi (${r.status})`;
        try {
          const j = (await r.json()) as { mesaj?: string };
          if (j?.mesaj) mesaj = j.mesaj;
        } catch { /* json değil */ }
        throw new Error(mesaj);
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = gorsel.dosyaAdi;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 25_000);
    } catch (e) {
      setHata(hataMesaji(e));
    } finally {
      setIndiriliyor(false);
    }
  }, [gorsel.ciktiId, gorsel.dosyaAdi]);

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Ikon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={gorsel.baslik}>{gorsel.baslik}</div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline" className="uppercase">{gorsel.bicim}</Badge>
            <span>{boyutMetni(gorsel.boyut)}</span>
            {gorsel.ozet && <span className="truncate">· {gorsel.ozet}</span>}
          </div>
        </div>
        <Button size="sm" variant="outline" className="min-w-[140px]" aria-label={`${gorsel.baslik} indir`} disabled={indiriliyor} onClick={() => void indir()}>
          {indiriliyor ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          <span>İndir</span>
        </Button>
      </div>
      {hata && <p role="alert" className="border-t bg-destructive/10 px-3.5 py-1.5 text-xs text-destructive">{hata}</p>}
      {gorsel.bicim === "png" && onizlemeYukleniyor && (
        <div role="status" className="flex items-center justify-center gap-2 border-t bg-muted/30 p-6 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span>Görsel yükleniyor…</span>
        </div>
      )}
      {gorsel.bicim === "png" && onizlemeHata && (
        <div role="alert" className="flex items-center justify-between gap-2 border-t bg-destructive/10 px-3.5 py-2 text-xs text-destructive">
          <span>{onizlemeHata}</span>
          <Button size="sm" variant="outline" onClick={() => setOnizlemeDeneme((n) => n + 1)}>
            <RotateCw className="size-3.5" /> Yeniden dene
          </Button>
        </div>
      )}
      {onizlemeUrl && (
        <div className="border-t bg-muted/30 p-2">
          <img src={onizlemeUrl} alt={gorsel.baslik} className="max-h-96 w-full rounded object-contain" />
        </div>
      )}
    </div>
  );
}
