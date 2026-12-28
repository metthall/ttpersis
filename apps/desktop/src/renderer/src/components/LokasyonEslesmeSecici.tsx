/**
 * Tüm içe aktarma ekranlarının paylaştığı "Lokasyon İsmiyle Eşleştirerek Al" onay kutusu ve
 * Parametreler > Lokasyon Tanım Eşleştirme sütun seçicisi.
 */
import type { LokasyonKaynak } from "../../../shared/api";
import { Secim } from "@/components/Secim";
import { Checkbox } from "@/components/ui/checkbox";

interface Props {
  kaynaklar: LokasyonKaynak[];
  seciliId: number | null;
  degisti: (id: number | null) => void;
  /** İşaretlendiğinde öncelikle seçilecek sütun adı (ör. "Puantaj", "Zirve") */
  varsayilanAd?: string;
}

export function LokasyonEslesmeSecici({ kaynaklar, seciliId, degisti, varsayilanAd }: Props) {
  const etkin = seciliId !== null;

  const isaretDegisti = (c: boolean | "indeterminate") => {
    if (c === true) {
      const varsayilan = varsayilanAd
        ? kaynaklar.find((k) => k.ad.toLocaleLowerCase("tr-TR") === varsayilanAd.toLocaleLowerCase("tr-TR"))
        : undefined;
      const hedef = varsayilan ?? kaynaklar[0];
      degisti(hedef ? hedef.id : null);
    } else {
      degisti(null);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-md border bg-card px-2.5 py-1 text-xs">
      <label className="flex cursor-pointer items-center gap-1.5 font-medium">
        <Checkbox
          checked={etkin}
          disabled={!kaynaklar.length}
          onCheckedChange={isaretDegisti}
        />
        Lokasyon İsmiyle Eşleştirerek Al
      </label>
      {etkin && (
        <div className="w-36">
          <Secim
            deger={String(seciliId)}
            degisti={(v) => degisti(v ? Number(v) : null)}
            secenekler={kaynaklar.map((k) => ({ deger: String(k.id), etiket: k.ad }))}
            yerTutucu="Sütun seçin"
          />
        </div>
      )}
      {!kaynaklar.length && (
        <span className="text-muted-foreground">(Tanım tablosunda sütun yok)</span>
      )}
    </div>
  );
}
