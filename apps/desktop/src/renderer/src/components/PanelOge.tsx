/** Sağ panel içerikleri için ortak küçük parçalar: "ad — değer" satırı, bölüm başlığı, boş metin, uyarı kutusu. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const PSatir = ({ a, b, kalin, ton }: { a: ReactNode; b: ReactNode; kalin?: boolean; ton?: "eksi" | "artı" }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5">
    <span className="min-w-0 text-muted-foreground">{a}</span>
    <span className={cn("min-w-0 text-right tabular break-words", kalin && "font-semibold", ton === "eksi" && "text-rose-600 dark:text-rose-400", ton === "artı" && "text-emerald-700 dark:text-emerald-400")}>{b}</span>
  </div>
);
export const PBaslik = ({ children }: { children: ReactNode }) => (
  <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>
);
export const PBos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;
export const PUyari = ({ children }: { children: ReactNode }) => (
  <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 leading-snug text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{children}</div>
);
