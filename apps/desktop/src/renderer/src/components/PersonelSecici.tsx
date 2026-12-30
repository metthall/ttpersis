/** Aranabilir personel seçici: ad, soyad, sicil veya TC ile süzer (yüzlerce personelde Select yetersiz). */
import { useMemo, useRef, useState } from "react";
import type { Personel } from "../../../shared/api";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Listenin kullandığı alanlar: tam personel kaydı şart değil. */
export type SecilenPersonel = Pick<Personel, "id" | "ad" | "soyad" | "firma_id" | "isten_cikis"> & { tc_kimlik_no?: string | null; /** Verilirse (null dahil) etikette ve aramada kayıt numarası yerine sicil kullanılır */ sicil_no?: string | null };
interface Props {
  personeller: readonly SecilenPersonel[];
  deger: number | null;
  degisti: (id: number | null) => void;
  devreDisi?: boolean;
  /** Verilirse etikette firma kodu da görünür (Tüm firmalar). */
  firmaKodlari?: ReadonlyMap<number, string>;
}

const kucult = (s: string) => s.toLocaleLowerCase("tr");
const numara = (p: SecilenPersonel): string => (p.sicil_no === undefined ? String(p.id) : p.sicil_no ?? "");

export function PersonelSecici({ personeller, deger, degisti, devreDisi, firmaKodlari }: Props) {
  const etiket = (p: SecilenPersonel) => `${`${p.ad} ${p.soyad}`.trim()}${numara(p) ? ` · ${numara(p)}` : ""}${firmaKodlari ? ` · ${firmaKodlari.get(p.firma_id) ?? ""}` : ""}${p.isten_cikis ? " (çıkmış)" : ""}`;
  const secili = personeller.find((p) => p.id === deger) ?? null;
  const [ara, setAra] = useState<string | null>(null);
  const [vurgu, setVurgu] = useState(0);
  const kutu = useRef<HTMLDivElement>(null);
  const acik = ara !== null;

  const sonuc = useMemo(() => {
    if (ara === null) return [];
    const k = kucult(ara.trim());
    const liste = k
      ? personeller.filter((p) => kucult(`${p.ad} ${p.soyad} ${p.ad} ${p.soyad} ${numara(p)} ${p.tc_kimlik_no ?? ""}`).includes(k))
      : personeller.filter((p) => !p.isten_cikis);
    return liste.slice(0, 50);
  }, [ara, personeller]);

  const sec = (p: SecilenPersonel) => {
    degisti(p.id);
    setAra(null);
  };

  return (
    <div className="relative" ref={kutu}>
      <Input
        className="h-8"
        disabled={devreDisi}
        placeholder={personeller.some((p) => p.tc_kimlik_no) ? "Ad, soyad, sicil veya TC yazın…" : "Ad, soyad veya sicil yazın…"}
        value={acik ? ara : secili ? etiket(secili) : ""}
        onFocus={() => { setAra(""); setVurgu(0); }}
        onBlur={(e) => { if (!kutu.current?.contains(e.relatedTarget as Node)) setAra(null); }}
        onChange={(e) => { setAra(e.target.value); setVurgu(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setVurgu((v) => Math.min(v + 1, sonuc.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setVurgu((v) => Math.max(v - 1, 0)); }
          else if (e.key === "Enter" && sonuc[vurgu]) { e.preventDefault(); sec(sonuc[vurgu]!); }
          else if (e.key === "Escape" && acik) { e.preventDefault(); e.stopPropagation(); setAra(null); }
        }}
      />
      {acik && (
        <div className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover py-1 text-sm shadow-md" tabIndex={-1}>
          {sonuc.length === 0 && <div className="px-3 py-2 text-muted-foreground">Bulunamadı</div>}
          {sonuc.map((p, i) => (
            <button
              key={p.id}
              type="button"
              tabIndex={-1}
              className={cn("block w-full px-3 py-1.5 text-left", i === vurgu && "bg-accent", p.isten_cikis && "text-muted-foreground")}
              onMouseDown={(e) => { e.preventDefault(); sec(p); }}
              onMouseEnter={() => setVurgu(i)}
            >
              {etiket(p)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
