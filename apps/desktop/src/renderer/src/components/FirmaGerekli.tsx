/**
 * Tek firma gerektiren ekranlar "Tüm firmalar" seçiliyken çıkmaz sokak yerine bunu gösterir:
 * firma bu pencereden aranıp tek tıkla seçilir (üst çubuktaki seçimle aynıdır), son kullanılan firma önde durur.
 */
import { useMemo, useState } from "react";
import { Building2, Search } from "lucide-react";
import { useCalisma } from "@/calisma";
import { cn } from "@/lib/utils";

export function FirmaGerekli({ aciklama, className, secildi }: { aciklama: string; className?: string; secildi?: (id: number) => void }) {
  const { firmalar, firmaSec, sonFirmaId, git } = useCalisma();
  const [q, setQ] = useState("");
  const liste = useMemo(() => {
    const t = q.trim().toLocaleLowerCase("tr");
    return firmalar
      .filter((f) => !t || `${f.kod} ${f.unvan}`.toLocaleLowerCase("tr").includes(t))
      .sort((a, b) => Number(b.id === sonFirmaId) - Number(a.id === sonFirmaId));
  }, [firmalar, q, sonFirmaId]);
  return (
    <div className={cn("flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground", className)}>
      <Building2 className="size-8" />
      {firmalar.length ? (
        <>
          <p>{aciklama}</p>
          <div className="w-full max-w-sm rounded-md border bg-card text-card-foreground">
            {firmalar.length > 6 && (
              <div className="flex items-center gap-2 border-b px-3">
                <Search className="size-4 shrink-0 opacity-60" />
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Firma ara…" className="h-9 w-full bg-transparent text-sm outline-none" />
              </div>
            )}
            <div className="max-h-64 overflow-y-auto py-1">
              {liste.length === 0 && <div className="px-3 py-2">Sonuç yok</div>}
              {liste.map((f) => (
                <button key={f.id} type="button" onClick={() => (secildi ? secildi(f.id) : firmaSec(f.id))} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-accent">
                  <span className="truncate"><b className="mr-2">{f.kod}</b>{f.unvan}</span>
                  {f.id === sonFirmaId && <span className="shrink-0 text-xs text-muted-foreground">son kullanılan</span>}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <p>Önce bir firma ekleyin.</p>
          <button type="button" className="rounded-md border px-3 py-1 hover:bg-accent" onClick={() => git("firmalar")}>Firmalara git</button>
        </>
      )}
    </div>
  );
}
