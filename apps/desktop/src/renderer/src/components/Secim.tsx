/** shadcn Select üzerinde ince sarmalayıcı: null değer ("seçilmedi") desteği ve basit seçenek listesi. */
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown, Search } from "lucide-react";

const BOS = "__bos__";
const UZUN_LISTE = 7;

export interface Secenek {
  deger: string;
  etiket: string;
}

interface Props {
  deger: string | null;
  degisti: (deger: string | null) => void;
  secenekler: readonly Secenek[] | readonly string[];
  /** Verilirse listenin başına "seçilmedi" satırı eklenir. */
  bos?: string;
  yerTutucu?: string;
  devreDisi?: boolean;
  className?: string;
  id?: string;
  boyut?: "sm" | "default";
  /** Kısa listede de arama kutulu, kaydırmalı açılır pencere kullan. */
  aramali?: boolean;
  /** Yanında görünür etiketi olmayan seçimlerde ekran okuyucu adı. */
  etiket?: string;
}

export function Secim({ deger, degisti, secenekler, bos, yerTutucu, devreDisi, className, id, boyut = "sm", aramali, etiket }: Props) {
  const liste: Secenek[] = secenekler.map((s) => (typeof s === "string" ? { deger: s, etiket: s } : s));
  // Uzun listede arama kutulu açılır pencere; kısa listede klasik seçim
  if (aramali || liste.length > UZUN_LISTE) return <AramaliSecim {...{ deger, degisti, liste, bos, yerTutucu, devreDisi, className, id, etiket }} />;
  return (
    <Select value={deger ?? (bos ? BOS : "")} onValueChange={(v) => degisti(v === BOS ? null : v)} disabled={devreDisi}>
      <SelectTrigger id={id} aria-label={etiket} size={boyut} className={cn("w-full", className)}>
        <SelectValue placeholder={yerTutucu} />
      </SelectTrigger>
      <SelectContent>
        {bos && <SelectItem value={BOS}>{bos}</SelectItem>}
        {liste.map((s) => <SelectItem key={s.deger} value={s.deger}>{s.etiket}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

interface AramaliProps { deger: string | null; degisti: (d: string | null) => void; liste: Secenek[]; bos?: string; yerTutucu?: string; devreDisi?: boolean; className?: string; id?: string; etiket?: string }

function AramaliSecim({ deger, degisti, liste, bos, yerTutucu, devreDisi, className, id, etiket }: AramaliProps) {
  const [acik, setAcik] = useState(false);
  const [q, setQ] = useState("");
  const gorunen = liste.filter((s) => !q.trim() || s.etiket.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr")));
  const secili = liste.find((s) => s.deger === deger);
  const sec = (d: string | null) => { degisti(d); setAcik(false); setQ(""); };
  return (
    <Popover.Root open={acik} onOpenChange={(a) => { setAcik(a); if (!a) setQ(""); }}>
      <Popover.Trigger asChild disabled={devreDisi}>
        <button id={id} aria-label={etiket ? `${etiket}: ${secili?.etiket ?? bos ?? "seçilmedi"}` : undefined} type="button" disabled={devreDisi}
          className={cn("flex h-8 w-full items-center justify-between gap-2 rounded-md border bg-transparent px-3 text-left text-sm hover:bg-accent/40 disabled:opacity-50", className)}>
          <span className={cn("truncate", !secili && "text-muted-foreground")}>{secili?.etiket ?? bos ?? yerTutucu ?? "Seçin"}</span>
          <ChevronDown className="size-4 shrink-0 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-50 w-[var(--radix-popover-trigger-width)] min-w-64 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <div className="flex items-center gap-2 border-b px-2 pb-1">
            <Search className="size-4 shrink-0 opacity-60" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && gorunen[0]) sec(gorunen[0].deger); }} placeholder="Ara…" className="h-8 w-full bg-transparent text-sm outline-none" />
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {bos && !q.trim() && <SecimSatiri etiket={bos} secili={deger === null} sec={() => sec(null)} soluk />}
            {gorunen.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">Sonuç yok</div>}
            {gorunen.map((s) => <SecimSatiri key={s.deger} etiket={s.etiket} secili={s.deger === deger} sec={() => sec(s.deger)} />)}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SecimSatiri({ etiket, secili, sec, soluk }: { etiket: string; secili: boolean; sec: () => void; soluk?: boolean }) {
  return (
    <button type="button" onClick={sec} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent">
      <Check className={cn("size-4 shrink-0", !secili && "invisible")} />
      <span className={cn("truncate", soluk && "text-muted-foreground")}>{etiket}</span>
    </button>
  );
}
