/** Düz HTML tabloları için ortak kart çerçevesi ve tek pop-up Genişlet çalışma alanı. */
import { useEffect, useState, type ReactNode } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TabloKapsayiciProps {
  baslik?: string;
  altBaslik?: string;
  satirSayisi?: number;
  araclar?: ReactNode;
  altBilgi?: ReactNode;
  children: ReactNode;
  sinif?: string;
  icerikSinif?: string;
}

export function TabloKapsayici({
  baslik,
  altBaslik,
  satirSayisi,
  araclar,
  altBilgi,
  children,
  sinif,
  icerikSinif,
}: TabloKapsayiciProps) {
  const [genis, setGenis] = useState(false);

  useEffect(() => {
    if (!genis) return;
    const dinle = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [data-slot="select-content"]')) return;
      setGenis(false);
    };
    window.addEventListener("keydown", dinle);
    return () => window.removeEventListener("keydown", dinle);
  }, [genis]);

  return (
    <div className={cn("flex min-h-0 flex-col", sinif)}>
      {genis && (
        <div
          className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[2px]"
          onClick={() => setGenis(false)}
          aria-hidden="true"
        />
      )}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden bg-card",
          genis
            ? "fixed inset-3 z-40 rounded-2xl border border-border shadow-2xl"
            : "rounded-xl border border-border shadow-xs",
        )}
      >
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/25 px-3 py-1.5">
          <div className="flex min-w-0 items-baseline gap-2">
            {baslik && <span className="truncate text-xs font-semibold text-foreground">{baslik}</span>}
            {altBaslik && <span className="truncate text-[11px] text-muted-foreground">{altBaslik}</span>}
          </div>
          {araclar}
          <div className="flex-1" />
          {satirSayisi !== undefined && (
            <span className="tabular text-[11px] text-muted-foreground">{satirSayisi} satır</span>
          )}
          <button
            type="button"
            data-tablo-genislet
            onClick={() => setGenis((v) => !v)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
              genis
                ? "border-primary/40 bg-primary text-primary-foreground hover:bg-primary/90"
                : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
            )}
            title={genis ? "Daralt (Esc)" : "Tam ekran pop-up olarak genişlet"}
          >
            {genis ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            <span>{genis ? "Daralt" : "Genişlet"}</span>
          </button>
        </div>

        <div className={cn("min-h-0 flex-1 overflow-auto", icerikSinif)}>
          {children}
        </div>

        {altBilgi && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            {altBilgi}
          </div>
        )}
      </div>
    </div>
  );
}
