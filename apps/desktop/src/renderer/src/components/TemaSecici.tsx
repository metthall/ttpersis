/** Görünüm seçimi: açık / koyu / sistem + renk teması, ya da hazır tema. Seçim anında uygulanır. */
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { PAKETLER, RENKLER, temaDegistir, useTema, type TemaModu } from "@/lib/tema";
import { cn } from "@/lib/utils";

const MODLAR: Array<{ id: TemaModu; ad: string; ikon: typeof Sun }> = [
  { id: "acik", ad: "Açık", ikon: Sun },
  { id: "koyu", ad: "Koyu", ikon: Moon },
  { id: "sistem", ad: "Sisteme uy", ikon: Monitor },
];

export function TemaSecici() {
  const tema = useTema();
  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg border bg-background p-1">
        {MODLAR.map((m) => {
          const secili = !tema.paket && tema.mod === m.id;
          return (
            <button
              key={m.id}
              data-tema-mod={m.id}
              aria-pressed={secili}
              onClick={() => temaDegistir({ mod: m.id })}
              className={cn(
                "flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm",
                secili ? "bg-card font-semibold text-primary shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <m.ikon className="size-4" /> {m.ad}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {RENKLER.map((r) => (
          <Ornek
            key={r.id}
            kimlik={{ "data-tema-renk": r.id }}
            ad={r.ad}
            secili={!tema.paket && tema.renk === r.id}
            sec={() => temaDegistir({ renk: r.id })}
            ana={r.id === RENKLER[0].id ? "#f47d5c" : `oklch(${tema.koyu ? 0.76 : r.anaL} ${r.anaC} ${r.ton})`}
            zemin={r.id === RENKLER[0].id ? (tema.koyu ? "#1b1917" : "#f4f1ea") : `oklch(${tema.koyu ? 0.17 : 0.945} ${0.016 * r.kroma} ${r.ton})`}
            kart={r.id === RENKLER[0].id ? (tema.koyu ? "#1f1f1f" : "#fbf9f5") : tema.koyu ? `oklch(0.26 ${0.02 * r.kroma} ${r.ton})` : "#fff"}
          />
        ))}
      </div>
      <div>
        <div className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Hazır temalar</div>
        <div className="grid grid-cols-4 gap-2">
          {PAKETLER.map((t) => (
            <Ornek
              key={t.id}
              kimlik={{ "data-tema-paket": t.id }}
              ad={t.ad}
              secili={tema.paket === t.id}
              sec={() => temaDegistir({ paket: t.id })}
              ana={t.vurgu}
              zemin={t.zemin}
              kart={t.kart}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Küçük ekran örneği: menü + kart + ana renk. */
function Ornek({ kimlik, ad, secili, sec, ana, zemin, kart }: {
  kimlik: Record<string, string>; ad: string; secili: boolean; sec: () => void; ana: string; zemin: string; kart: string;
}) {
  return (
    <button
      {...kimlik}
      aria-pressed={secili}
      title={ad}
      onClick={sec}
      className={cn("min-w-0 rounded-xl border p-1.5 text-left transition-colors hover:border-ring", secili && "border-primary ring-1 ring-primary")}
    >
      <span className="flex h-12 gap-1.5 rounded-lg border p-1.5" style={{ background: zemin }}>
        <span className="w-3 rounded-sm" style={{ background: kart }} />
        <span className="flex flex-1 flex-col justify-between rounded-sm p-1.5" style={{ background: kart }}>
          <span className="h-1.5 w-3/4 rounded-full opacity-30" style={{ background: ana }} />
          <span className="h-2.5 w-1/2 self-end rounded-sm" style={{ background: ana }} />
        </span>
      </span>
      <span className="flex items-center justify-between gap-1 px-1 pt-1.5 text-xs">
        <span className="truncate">{ad}</span>
        {secili && <Check className="size-3.5 shrink-0 text-primary" />}
      </span>
    </button>
  );
}
