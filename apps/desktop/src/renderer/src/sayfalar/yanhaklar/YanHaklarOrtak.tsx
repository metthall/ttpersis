/**
 * Yan Haklar tasarım önizlemesi için ortak görsel bileşenler.
 * Yalnız gösterim amaçlıdır; veritabanı veya IPC bağlantısı yoktur.
 */
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Calendar, Info, Sparkles, type LucideIcon } from "lucide-react";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function onizlemeUyarisi(etiket?: string) {
  toast.info(
    etiket
      ? `"${etiket}" — tasarım önizlemesi (veritabanı ve işlem bağlantısı henüz yok).`
      : "Tasarım önizlemesi — bu düğme henüz bağlı değil.",
  );
}

export type RozetTon = "yesil" | "uyari" | "tehlike" | "bilgi" | "notr";

const ROZET_SINIF: Record<RozetTon, string> = {
  yesil: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  uyari: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  tehlike: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300",
  bilgi: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
  notr: "border-border bg-muted/60 text-muted-foreground",
};

export function DurumRozeti({ ton = "notr", children, className }: { ton?: RozetTon; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium",
        ROZET_SINIF[ton],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SayfaBaslik({
  ikon: Ikon,
  baslik,
  aciklama,
  donem = "Kasım 2026",
  aksiyonlar,
  onizleme = true,
}: {
  ikon: LucideIcon;
  baslik: string;
  aciklama: string;
  donem?: string;
  aksiyonlar?: ReactNode;
  /** false: ekran gerçek veriye bağlı (önizleme rozeti gösterilmez) */
  onizleme?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-card text-primary shadow-xs">
          <Ikon className="size-5" />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{baslik}</h1>
            {onizleme && (
              <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-[10px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <Sparkles className="size-3" /> Tasarım önizlemesi
              </Badge>
            )}
            <span className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-muted-foreground">
              <Calendar className="size-3" /> {donem}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{aciklama}</p>
        </div>
      </div>
      {aksiyonlar && <div className="flex flex-wrap items-center gap-2">{aksiyonlar}</div>}
    </div>
  );
}

export function KpiKart({
  etiket,
  deger,
  alt,
  ton = "normal",
}: {
  etiket: string;
  deger: string;
  alt?: string;
  ton?: "normal" | "yesil" | "uyari" | "tehlike";
}) {
  const sinif =
    ton === "yesil"
      ? "border-emerald-200 dark:border-emerald-900"
      : ton === "uyari"
        ? "border-amber-200 dark:border-amber-900"
        : ton === "tehlike"
          ? "border-red-200 dark:border-red-900"
          : "border-border";
  const degerSinif =
    ton === "yesil"
      ? "text-emerald-700 dark:text-emerald-400"
      : ton === "uyari"
        ? "text-amber-700 dark:text-amber-400"
        : ton === "tehlike"
          ? "text-red-700 dark:text-red-400"
          : "text-foreground";
  return (
    <div className={cn("rounded-xl border bg-card px-4 py-3 shadow-xs", sinif)}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{etiket}</div>
      <div className={cn("mt-1 text-xl font-semibold tabular", degerSinif)}>{deger}</div>
      {alt && <div className="mt-0.5 text-[11px] text-muted-foreground">{alt}</div>}
    </div>
  );
}

export function BilgiSeridi({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  );
}

export function OrnekTablo({
  basliklar,
  children,
  altBilgi,
  baslik,
}: {
  basliklar: ReadonlyArray<{ ad: string; sag?: boolean; sinif?: string }>;
  children: ReactNode;
  altBilgi?: ReactNode;
  baslik?: string;
}) {
  return (
    <TabloKapsayici baslik={baslik ?? "Önizleme Tablosu"} altBilgi={altBilgi} sinif="min-h-0 flex-1">
      <table className="tablo">
        <thead className="sticky top-0 z-10">
          <tr>
            {basliklar.map((b) => (
              <th
                key={b.ad}
                className={cn(b.sag && "sag", b.sinif)}
              >
                {b.ad}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </TabloKapsayici>
  );
}

export function FiltreCubugu({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
      {children}
    </div>
  );
}
