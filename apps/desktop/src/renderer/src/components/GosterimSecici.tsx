/** Ekranın gruplama türü: SGK lokasyon (resmi) / Kadro lokasyon (maliyet). Seçim `useGosterim` ile ekran bazında hatırlanır. */
import { GOSTERIM_ETIKET, type Gosterim } from "@/calisma";
import { Secim } from "@/components/Secim";

export function GosterimSecici({ deger, degisti, className, devreDisi, ipucu }: { deger: Gosterim; degisti: (g: Gosterim) => void; className?: string; devreDisi?: boolean; ipucu?: string }) {
  return (
    <div className={devreDisi ? "flex items-center gap-1.5 text-xs text-muted-foreground opacity-50" : "flex items-center gap-1.5 text-xs text-muted-foreground"} title={ipucu}>
      <span>Gösterim</span>
      <Secim className={className ?? "w-44"} devreDisi={devreDisi} deger={deger} degisti={(v) => v && degisti(v as Gosterim)}
        secenekler={(Object.keys(GOSTERIM_ETIKET) as Gosterim[]).map((g) => ({ deger: g, etiket: GOSTERIM_ETIKET[g] }))} />
    </div>
  );
}
