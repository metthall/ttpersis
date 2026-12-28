/**
 * Tablo araç çubuğunda sütun grubu düğmesi ("Ek Ödemeler ▾", "Kesintiler ▾"): sayı gösterir, basınca grubun sütunlarını
 * tek tek göster/gizle listesi açar. Görünürlük AG Grid sütun durumudur; bu yüzden Kayıtlı Görünümler ile birlikte çalışır.
 */
import { useCallback, useEffect, useState } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import type { GridApi } from "ag-grid-community";
import { cn } from "@/lib/utils";

export interface GrupSutun { colId: string; etiket: string }
type Ton = "yesil" | "kirmizi";
const TON: Record<Ton, { dugme: string; nokta: string }> = {
  yesil: { dugme: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", nokta: "bg-emerald-500" },
  kirmizi: { dugme: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300", nokta: "bg-rose-500" },
};

export function SutunGrupDugmesi({ api, ad, ton, sutunlar }: { api: GridApi | null | undefined; ad: string; ton: Ton; sutunlar: GrupSutun[] }) {
  const [, yenile] = useState(0);
  const gorunur = useCallback((id: string) => api?.getColumn(id)?.isVisible() ?? true, [api]);
  useEffect(() => {
    if (!api) return;
    const f = () => yenile((n) => n + 1);
    api.addEventListener("columnVisible", f);
    api.addEventListener("displayedColumnsChanged", f);
    f();
    return () => { if (!api.isDestroyed()) { api.removeEventListener("columnVisible", f); api.removeEventListener("displayedColumnsChanged", f); } };
  }, [api, sutunlar.length]);
  if (!sutunlar.length) return null;
  const sayi = sutunlar.filter((s) => gorunur(s.colId)).length;
  const hepsi = (v: boolean) => api?.setColumnsVisible(sutunlar.map((s) => s.colId), v);
  const t = TON[ton];
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" title={`${ad}: ${sayi} / ${sutunlar.length} sütun görünür`}
          className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium", t.dugme)}>
          <span className={cn("size-1.5 rounded-full", t.nokta)} />{ad}
          <span className="tabular-nums opacity-70">{sayi}/{sutunlar.length}</span>
          <ChevronDown className="size-3 opacity-70" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} className="z-50 w-64 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted-foreground">
            <span className="font-mono tracking-wide uppercase">{ad}</span>
            <span className="flex gap-2"><button type="button" className="text-primary hover:underline" onClick={() => hepsi(true)}>Hepsi</button><button type="button" className="text-primary hover:underline" onClick={() => hepsi(false)}>Hiçbiri</button></span>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {sutunlar.map((s) => {
              const a = gorunur(s.colId);
              return (
                <button key={s.colId} type="button" onClick={() => api?.setColumnsVisible([s.colId], !a)}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent">
                  <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", a && "border-primary bg-primary text-primary-foreground")}>{a && <Check className="size-3" />}</span>
                  <span className="truncate">{s.etiket}</span>
                </button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
