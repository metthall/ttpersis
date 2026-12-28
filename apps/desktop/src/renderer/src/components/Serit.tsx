/**
 * Ortak Excel tarzı şerit (tüm modüller). Sekmeler üstte; bir sekmeye ÇİFT TIKLAYINCA şerit "ikon" durumuna iner
 * (ikonlar sekme satırına çekilir, yalnız ikon kalır), tekrar çift tıklayınca "tam" (etiketli, gruplu) açılır.
 * Sağdaki ⌃ düğmesi şeridi tamamen gizler; gizliyken bir sekmeye tıklamak tam şeridi açar.
 * Durum `anahtar` başına tarayıcıda saklanır. Modül yalnız sekme/grup/öğe tanımını verir.
 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SeritOge {
  id: string; ad: string; ikon?: LucideIcon; onClick?: () => void;
  /** Basılı (açık) görünüm, örn. Kalın seçili. */
  secili?: boolean; devreDisi?: boolean;
  /** Etiketsiz öğe için kısa metin ikonu (örn. "B"). */
  metin?: ReactNode;
  /** Açılır liste, renk seçici gibi özel öğe; verilirse düğme yerine bu çizilir. */
  ozel?: ReactNode;
}
export interface SeritGrup { ad: string; ogeler: SeritOge[] }
export interface SeritSekme { id: string; ad: string; gruplar: SeritGrup[] }
export type SeritDurum = "tam" | "ikon" | "gizli";

const K = (a: string) => `serit:${a}`;
function oku(a: string): { durum: SeritDurum; sekme?: string } {
  try { const v = JSON.parse(localStorage.getItem(K(a)) ?? "null"); if (v && ["tam", "ikon", "gizli"].includes(v.durum)) return v; } catch { /* yok say */ }
  return { durum: "tam" };
}

function IkonDugme({ o }: { o: SeritOge }) {
  if (o.ozel) return <>{o.ozel}</>;
  const I = o.ikon;
  return (
    <button type="button" title={o.ad} aria-label={o.ad} aria-pressed={o.secili} disabled={o.devreDisi} onMouseDown={(e) => e.preventDefault()} onClick={o.onClick}
      className={cn("flex h-6 min-w-6 items-center justify-center rounded border border-transparent px-1 text-xs transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40", o.secili && "border-primary bg-primary/10 text-primary")}>
      {I ? <I className="size-3.5" /> : o.metin}
    </button>
  );
}
function BuyukDugme({ o }: { o: SeritOge }) {
  if (o.ozel) return <>{o.ozel}</>;
  const I = o.ikon;
  return (
    <button type="button" title={o.ad} aria-pressed={o.secili} disabled={o.devreDisi} onMouseDown={(e) => e.preventDefault()} onClick={o.onClick}
      className={cn("flex min-w-11 flex-col items-center gap-0.5 rounded border border-transparent px-1.5 py-1 text-[10.5px] leading-tight transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40", o.secili && "border-primary bg-primary/10 text-primary")}>
      <span className="flex h-5 items-center text-sm">{I ? <I className="size-[18px]" /> : o.metin}</span>
      <span className="max-w-20 truncate">{o.ad.replace(/\s*\(.*\)$/, "")}</span>
    </button>
  );
}

export function Serit({ anahtar, sekmeler, sol, sag, className }: { anahtar: string; sekmeler: SeritSekme[]; sol?: ReactNode; sag?: ReactNode; className?: string }) {
  const [d, setD] = useState(() => oku(anahtar));
  useEffect(() => { try { localStorage.setItem(K(anahtar), JSON.stringify(d)); } catch { /* yok say */ } }, [anahtar, d]);
  const aktifId = sekmeler.some((s) => s.id === d.sekme) ? d.sekme! : sekmeler[0]!.id;
  const aktif = sekmeler.find((s) => s.id === aktifId)!;
  const ikonSatiri = d.durum === "ikon";
  return (
    <div className={cn("shrink-0 rounded-md border bg-card text-xs", className)}>
      <div className="flex h-8 items-center gap-0.5 overflow-hidden px-1.5">
        {sol}
        {sekmeler.map((s) => (
          <button key={s.id} type="button"
            onClick={() => setD((x) => ({ durum: x.durum === "gizli" ? "tam" : x.durum, sekme: s.id }))}
            onDoubleClick={() => setD({ sekme: s.id, durum: d.durum === "tam" ? "ikon" : "tam" })}
            title="Çift tıklayın: ikon satırı ⇄ tam şerit"
            className={cn("relative rounded-t px-2.5 py-1 whitespace-nowrap hover:bg-accent/60", s.id === aktifId ? "font-semibold text-primary after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:bg-primary" : "text-muted-foreground")}>{s.ad}</button>
        ))}
        {ikonSatiri && (
          <div className="ml-1 flex min-w-0 items-center gap-0.5 overflow-hidden border-l pl-1.5">
            {aktif.gruplar.map((g, i) => (
              <div key={g.ad} className="flex items-center gap-0.5">{i > 0 && <span className="mx-1 h-4 w-px bg-border" />}{g.ogeler.map((o) => <IkonDugme key={o.id} o={o} />)}</div>
            ))}
          </div>
        )}
        <span className="flex-1" />
        {sag}
        <button type="button" title={d.durum === "gizli" ? "Şeridi göster" : "Şeridi gizle"} onClick={() => setD((x) => ({ ...x, durum: x.durum === "gizli" ? "tam" : "gizli" }))}
          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent">{d.durum === "gizli" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}</button>
      </div>
      {d.durum === "tam" && (
        <div className="flex items-stretch overflow-x-auto border-t bg-muted/20">
          {aktif.gruplar.map((g) => (
            <div key={g.ad} className="flex shrink-0 flex-col border-r px-1.5 pt-1">
              <div className="flex flex-1 items-start gap-0.5">{g.ogeler.map((o) => <BuyukDugme key={o.id} o={o} />)}</div>
              <div className="py-0.5 text-center text-[10px] text-muted-foreground">{g.ad}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
