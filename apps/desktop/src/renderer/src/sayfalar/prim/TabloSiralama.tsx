/** Prim tablosunun çok sütunlu sıralaması: düzey ekle, yönü çevir, hazır sıralamalar. Sıralama AG Grid sütun durumundadır; başlığa Ctrl + tık da düzey ekler. */
import { useState } from "react";
import { Popover } from "radix-ui";
import { ArrowDownNarrowWide, ArrowUpNarrowWide, ListOrdered, Plus, X } from "lucide-react";
import { Secim, type Secenek } from "@/components/Secim";
import { Button } from "@/components/ui/button";

export interface SiraDuzeyi { alan: string; yon: "asc" | "desc" }
const EN_COK = 5;
const HAZIR: ReadonlyArray<{ ad: string; duzeyler: SiraDuzeyi[] }> = [
  { ad: "Mağaza, sonra satışı yüksekten düşüğe", duzeyler: [{ alan: "magaza", yon: "asc" }, { alan: "satis", yon: "desc" }] },
  { ad: "Bölge, mağaza, satış sırası", duzeyler: [{ alan: "bolge", yon: "asc" }, { alan: "magaza", yon: "asc" }, { alan: "sira", yon: "asc" }] },
  { ad: "Başarısı en yüksekten", duzeyler: [{ alan: "basari", yon: "desc" }] },
  { ad: "Net primi en yüksekten", duzeyler: [{ alan: "net", yon: "desc" }] },
];

export function TabloSiralama({ duzeyler, degisti, alanlar }: { duzeyler: SiraDuzeyi[]; degisti: (d: SiraDuzeyi[]) => void; alanlar: Secenek[] }) {
  const [acik, setAcik] = useState(false);
  const bos = alanlar.filter((a) => !duzeyler.some((d) => d.alan === a.deger));
  const degis = (i: number, d: Partial<SiraDuzeyi>) => degisti(duzeyler.map((x, j) => (j === i ? { ...x, ...d } : x)));
  return (
    <Popover.Root open={acik} onOpenChange={setAcik}>
      <Popover.Trigger asChild><Button size="sm" variant="outline" className="h-8 font-normal"><ListOrdered /> Sırala{duzeyler.length > 0 && ` (${duzeyler.length})`}</Button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-50 w-96 space-y-2 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-md">
          {duzeyler.map((d, i) => (
            <div key={d.alan} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">{i ? "sonra" : "önce"}</span>
              <Secim aramali className="flex-1" deger={d.alan} degisti={(v) => v && degis(i, { alan: v })} secenekler={alanlar.filter((a) => a.deger === d.alan || bos.includes(a))} />
              <Button size="icon" variant="outline" className="size-8" title={d.yon === "asc" ? "Artan (A-Z, küçükten büyüğe)" : "Azalan (Z-A, büyükten küçüğe)"} aria-label="Yönü çevir" onClick={() => degis(i, { yon: d.yon === "asc" ? "desc" : "asc" })}>{d.yon === "asc" ? <ArrowUpNarrowWide /> : <ArrowDownNarrowWide />}</Button>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Düzeyi kaldır" onClick={() => degisti(duzeyler.filter((_, j) => j !== i))}><X /></Button>
            </div>
          ))}
          <div className="flex justify-between">
            <Button size="sm" variant="ghost" disabled={!bos.length || duzeyler.length >= EN_COK} onClick={() => degisti([...duzeyler, { alan: bos[0]!.deger, yon: "asc" }])}><Plus /> Düzey ekle</Button>
            {duzeyler.length > 0 && <Button size="sm" variant="ghost" onClick={() => degisti([])}>Sıralamayı kaldır</Button>}
          </div>
          <div className="border-t pt-2">
            {HAZIR.map((h) => <button key={h.ad} type="button" className="block w-full rounded px-2 py-1.5 text-left hover:bg-accent" onClick={() => { degisti(h.duzeyler); setAcik(false); }}>{h.ad}</button>)}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
