/** Rapor Merkezi için hafif, tema uyumlu bar ve yatay karşılaştırma grafikleri (harici bağımlılık yok). */
import type { RaporGrafik } from "../../../../shared/api";
import { tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

function bicim(birim: RaporGrafik["birim"], deger: number): string {
  if (birim === "para") return `${tl(deger.toFixed(2))} TL`;
  if (birim === "yuzde") return `%${deger.toFixed(1)}`;
  return Number.isInteger(deger) ? String(deger) : deger.toFixed(1);
}

export function GrafikKarti({ grafik }: { grafik: RaporGrafik }) {
  if (!grafik.noktalar.length) return null;
  const maxAbs = Math.max(1, ...grafik.noktalar.map((n) => Math.abs(n.deger)));

  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="mb-2 text-xs font-semibold">{grafik.baslik}</div>
      {grafik.tur === "bar" ? (
        <div className="flex h-36 items-end gap-1.5 pt-3">
          {grafik.noktalar.map((n, i) => {
            const h = Math.max(4, Math.round((Math.abs(n.deger) / maxAbs) * 100));
            return (
              <div
                key={`${n.etiket}-${i}`}
                className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1 h-full"
                title={`${n.etiket}: ${bicim(grafik.birim, n.deger)}`}
              >
                <span className="text-[9px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 tabular">
                  {bicim(grafik.birim, n.deger)}
                </span>
                <div
                  className={cn(
                    "w-full max-w-10 rounded-t transition-all",
                    n.deger < 0 ? "bg-red-500/80" : "bg-primary/80 group-hover:bg-primary",
                  )}
                  style={{ height: `${h}%` }}
                />
                <span className="w-full truncate text-center text-[10px] text-muted-foreground">{n.etiket}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {grafik.noktalar.map((n, i) => {
            const w = Math.max(3, Math.round((Math.abs(n.deger) / maxAbs) * 100));
            return (
              <div key={`${n.etiket}-${i}`} className="grid grid-cols-[minmax(90px,150px)_1fr_auto] items-center gap-2 text-[11px]">
                <span className="truncate text-muted-foreground" title={n.etiket}>{n.etiket}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full", n.deger < 0 ? "bg-red-500/80" : "bg-primary/80")}
                    style={{ width: `${w}%` }}
                  />
                </div>
                <span className={cn("min-w-20 text-right font-medium tabular", n.deger < 0 && "text-red-600 dark:text-red-400")}>
                  {bicim(grafik.birim, n.deger)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
