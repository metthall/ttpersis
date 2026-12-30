/**
 * "Tüm firmalar" seçiliyken, ayarları/değerleri firmaya göre ayrı tutulan ekranlar için firma başına bölüm gösterir.
 * Firma seçtirmez: her bölüm kendi firmasıyla çalışır, üst çubuktaki seçim değişmez. Bölümler açılınca yüklenir.
 */
import { useState, type ComponentType } from "react";
import { Building2, ChevronDown, ChevronRight } from "lucide-react";
import { FirmaKapsami, useCalisma } from "@/calisma";
import { bekleyenFirma } from "@/lib/bekleyen-dosya";
import { cn } from "@/lib/utils";

export function FirmaBolumleri({ Sayfa, className }: { Sayfa: ComponentType; className?: string }) {
  const { firmalar, git } = useCalisma();
  const [acik, setAcik] = useState<Set<number>>(() => new Set([bekleyenFirma() ?? firmalar[0]?.id ?? 0]));
  if (!firmalar.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
        <Building2 className="size-8" />
        <p>Önce bir firma ekleyin.</p>
        <button type="button" className="rounded-md border px-3 py-1 hover:bg-accent" onClick={() => git("firmalar")}>Firmalara git</button>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-3 overflow-y-auto p-3", className)} data-firma-bolumleri>
      {firmalar.map((f) => {
        const a = acik.has(f.id);
        return (
          <section key={f.id} className="rounded-md border bg-card text-card-foreground">
            <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-accent"
              onClick={() => setAcik((o) => { const y = new Set(o); if (!y.delete(f.id)) y.add(f.id); return y; })}>
              {a ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              <b>{f.kod}</b><span className="truncate text-muted-foreground">{f.unvan}</span>
            </button>
            {a && <div className="min-h-64 border-t"><FirmaKapsami firma={f}><Sayfa /></FirmaKapsami></div>}
          </section>
        );
      })}
    </div>
  );
}
