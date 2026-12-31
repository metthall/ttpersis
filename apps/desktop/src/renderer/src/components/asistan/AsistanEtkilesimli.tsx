/**
 * Generative UI kartı: Persis AI'ın ürettiği etkileşimli HTML+CSS+JS ekranını yalıtılmış iframe içinde gösterir.
 * Güvenlik: `sandbox="allow-scripts"` (`allow-same-origin` YOK), `referrerPolicy="no-referrer"`, CSP `connect-src 'none'`.
 */
import { useMemo, useState } from "react";
import { Download, Maximize2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTema } from "@/lib/tema";
import type { Gorsel } from "./AsistanGrafik";

type EtkilesimliGorsel = Extract<Gorsel, { tur: "etkilesimli" }>;

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

function guvenliSrcDoc(html: string, koyu: boolean, renkler: Record<string, string>): string {
  const yedek = koyu
    ? { bg: "#181716", card: "#22201e", fg: "#f0ede8", muted: "#9e9a93", border: "#332f2c", primary: "#f47d5c", primaryFg: "#181716" }
    : { bg: "#f6f3ec", card: "#fcfaf6", fg: "#1b1917", muted: "#5c5750", border: "#d9d2c6", primary: "#a8381f", primaryFg: "#fcfaf6" };
  const al = (k: string, y: string) => renkler[k] || y;
  const cssDegiskenler = [
    `--bg:${al("--background", yedek.bg)}`,
    `--card:${al("--card", yedek.card)}`,
    `--fg:${al("--foreground", yedek.fg)}`,
    `--muted:${al("--muted-foreground", yedek.muted)}`,
    `--border:${al("--border", yedek.border)}`,
    `--primary:${al("--primary", yedek.primary)}`,
    `--primary-fg:${al("--primary-foreground", yedek.primaryFg)}`,
  ].join(";");
  const temelStil = `<style>:root{${cssDegiskenler};color-scheme:${koyu ? "dark" : "light"}}*{box-sizing:border-box}html,body{margin:0;padding:12px;background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;line-height:1.45}table{width:100%;border-collapse:collapse}th,td{border:1px solid var(--border);padding:6px 8px;text-align:left}button,input,select{font:inherit;color:var(--fg);background:var(--card);border:1px solid var(--border);border-radius:6px;padding:4px 8px}input[type=range]{accent-color:var(--primary)}</style>`;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">${temelStil}</head><body>${html}</body></html>`;
}

function temaTokenlariOku(): Record<string, string> {
  if (typeof window === "undefined" || typeof document === "undefined") return {};
  const cs = getComputedStyle(document.documentElement);
  const anahtarlar = ["--background", "--foreground", "--card", "--muted-foreground", "--border", "--primary", "--primary-foreground"];
  const cikti: Record<string, string> = {};
  for (const k of anahtarlar) {
    const v = cs.getPropertyValue(k).trim();
    if (v) cikti[k] = v;
  }
  return cikti;
}

export default function AsistanEtkilesimli({ gorsel }: { gorsel: EtkilesimliGorsel }) {
  const { koyu, renk, paket } = useTema();
  const [buyuk, setBuyuk] = useState(false);
  const srcDoc = useMemo(() => {
    const tokenlar = temaTokenlariOku();
    return guvenliSrcDoc(gorsel.html, koyu, tokenlar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gorsel.html, koyu, renk, paket]);
  const yukseklik = Math.min(900, Math.max(220, gorsel.yukseklik ?? 420));

  const htmlIndir = () => {
    const blob = new Blob([srcDoc], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const temiz = gorsel.baslik.replace(/[^a-zA-Z0-9ğüşöçıİĞÜŞÖÇ_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    a.download = `${temiz || "etkilesimli-rapor"}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
  };

  return (
    <>
      <figure className="overflow-hidden rounded-xl border bg-card">
        <figcaption className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <Sparkles className="size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium" title={gorsel.baslik}>{gorsel.baslik}</div>
            {gorsel.aciklama && <div className="truncate text-xs text-muted-foreground">{gorsel.aciklama}</div>}
          </div>
          <Badge variant="outline" className="shrink-0 text-xs">Etkileşimli</Badge>
          <Button size="icon-sm" variant="ghost" title="HTML indir" aria-label="HTML indir" onClick={htmlIndir}>
            <Download className="size-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Tam ekran aç" aria-label="Tam ekran aç" onClick={() => setBuyuk(true)}>
            <Maximize2 className="size-4" />
          </Button>
        </figcaption>
        <iframe
          title={gorsel.baslik}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={srcDoc}
          style={{ height: yukseklik }}
          className="block w-full border-0 bg-background"
        />
      </figure>

      <Dialog open={buyuk} onOpenChange={setBuyuk}>
        <DialogContent aria-describedby={undefined} className="flex h-[90vh] sm:max-w-[94vw] flex-col gap-3 p-4">
          <DialogHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pr-8">
            <DialogTitle className="min-w-0 truncate text-sm font-semibold">{gorsel.baslik}</DialogTitle>
            <Button size="sm" variant="outline" className="shrink-0" onClick={htmlIndir}><Download className="size-4" /> HTML indir</Button>
          </DialogHeader>
          <iframe
            title={`${gorsel.baslik} (Tam ekran)`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            className="min-h-0 w-full flex-1 rounded-lg border bg-background"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
