/** Aramalı, çoklu seçimli süzgeç menüsü. Boş seçim = "hepsi". Süzgeç alanları içindir; form alanları Secim kullanır. */
import { useMemo, useState } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Secenek } from "./Secim";

interface Props {
  deger: readonly string[];
  degisti: (deger: string[]) => void;
  secenekler: readonly Secenek[] | readonly string[];
  /** Hiçbiri seçili değilken görünen metin, ör. "Tüm lokasyonlar" */
  bos: string;
  className?: string;
}

export function CokluSecim({ deger, degisti, secenekler, bos, className }: Props) {
  const [acik, setAcik] = useState(false);
  const [q, setQ] = useState("");
  const liste = useMemo<Secenek[]>(() => secenekler.map((s) => (typeof s === "string" ? { deger: s, etiket: s } : s)), [secenekler]);
  const secili = new Set(deger);
  const gorunen = liste.filter((s) => !q.trim() || s.etiket.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr")));
  const degis = (d: string) => degisti(secili.has(d) ? deger.filter((x) => x !== d) : [...deger, d]);
  const ozet = deger.length === 0 ? bos : deger.length === 1 ? (liste.find((s) => s.deger === deger[0])?.etiket ?? deger[0]!) : `${deger.length} seçili`;

  return (
    <Popover.Root open={acik} onOpenChange={(a) => { setAcik(a); if (!a) setQ(""); }}>
      <Popover.Trigger asChild>
        <button type="button" aria-label={bos}
          className={cn("flex h-8 w-56 items-center justify-between gap-2 rounded-md border bg-transparent px-3 text-left text-sm hover:bg-accent/40", className)}>
          <span className={cn("truncate", deger.length === 0 && "text-muted-foreground")}>{ozet}</span>
          <ChevronDown className="size-4 shrink-0 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-50 w-72 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <div className="flex items-center gap-2 border-b px-2 pb-1">
            <Search className="size-4 shrink-0 opacity-60" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara…" className="h-8 w-full bg-transparent text-sm outline-none" />
            {deger.length > 0 && (
              <button type="button" title="Seçimi temizle" onClick={() => degisti([])} className="rounded p-1 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {gorunen.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">Sonuç yok</div>}
            {gorunen.map((s) => (
              <button key={s.deger} type="button" onClick={() => degis(s.deger)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent">
                <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", secili.has(s.deger) && "border-primary bg-primary text-primary-foreground")}>
                  {secili.has(s.deger) && <Check className="size-3" />}
                </span>
                <span className="truncate">{s.etiket}</span>
              </button>
            ))}
          </div>
          {gorunen.length > 1 && q.trim() && (
            <div className="border-t px-2 pt-1">
              <button type="button" onClick={() => degisti([...new Set([...deger, ...gorunen.map((s) => s.deger)])])} className="py-1 text-xs text-primary hover:underline">
                Görünenlerin hepsini seç ({gorunen.length})
              </button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
