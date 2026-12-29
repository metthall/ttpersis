import { memo } from "react";
import { cn } from "@/lib/utils";
import { metniCoz, type Parca } from "@/lib/bicimli-metin";

const Parcalar = ({ p }: { p: Parca[] }) => <>{p.map((x, i) => x.tur === "kalin" ? <strong key={i}>{x.metin}</strong> : x.tur === "kod" ? <code key={i} className="rounded bg-muted px-1 text-[0.9em]">{x.metin}</code> : <span key={i}>{x.metin}</span>)}</>;

export const BicimliMetin = memo(function BicimliMetin({ metin }: { metin: string }) {
  return (
    <div className="space-y-2 break-words leading-relaxed">
      {metniCoz(metin).map((b, i) => {
        if (b.tur === "baslik") return <div key={i} className="pt-1 font-semibold"><Parcalar p={b.parcalar} /></div>;
        if (b.tur === "kod") return <pre key={i} className="overflow-x-auto rounded border bg-muted/50 p-2 text-xs">{b.metin}</pre>;
        if (b.tur === "liste") {
          const Etiket = b.sirali ? "ol" : "ul";
          return <Etiket key={i} className={cn("space-y-1 pl-5", b.sirali ? "list-decimal" : "list-disc")}>{b.ogeler.map((o, k) => <li key={k} className={o.girinti ? "list-[circle]" : undefined} style={{ marginLeft: `${o.girinti}rem` }}><Parcalar p={o.parcalar} /></li>)}</Etiket>;
        }
        if (b.tur === "tablo") return (
          <div key={i} className="overflow-x-auto rounded border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60"><tr>{b.baslik.map((h, k) => <th key={k} className={cn("px-2 py-1.5 font-medium", b.sagda[k] ? "text-right" : "text-left")}><Parcalar p={h} /></th>)}</tr></thead>
              <tbody>{b.satirlar.map((r, n) => <tr key={n} className="border-t">{r.map((h, k) => <td key={k} className={cn("px-2 py-1.5 align-top", b.sagda[k] && "whitespace-nowrap text-right tabular-nums")}><Parcalar p={h} /></td>)}</tr>)}</tbody>
            </table>
          </div>
        );
        return <p key={i} className="whitespace-pre-wrap"><Parcalar p={b.parcalar} /></p>;
      })}
    </div>
  );
});
