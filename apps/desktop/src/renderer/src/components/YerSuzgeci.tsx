/**
 * Lokasyon süzgeci: listesi kişi olan her ekranda aynı seçici. Üst çubuktaki Gösterim'i izler:
 * SGK lokasyon seçiliyse SGK şubeleri, Kadro lokasyon seçiliyse kadro lokasyonları listelenir.
 * Seçenekler ekrandaki kayıtlardan gelir (kimsesi olmayan lokasyon çıkmaz); boş seçim = hepsi.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useCalisma } from "@/calisma";
import { CokluSecim } from "./CokluSecim";
import { YERSIZ, yerSecenekleri, type Yer } from "@/lib/yer";

export type { Yer };

export interface YerSuzgeci {
  /** Kayıt seçili lokasyonlardan birinde mi (seçim yoksa hep doğru) */
  gecer: (y: Yer) => boolean;
  /** Geçerli seçim; o an listede bulunmayan lokasyon sayılmaz (gizli süzgeç kalmaz) */
  secili: readonly string[];
  ozet: string | null;
  secici: ReactNode;
}

/** `yerler` çağıran ekranda useMemo ile verilir. */
export function useYerSuzgeci(yerler: readonly Yer[], sinif = "w-60"): YerSuzgeci {
  const { gosterim, firma } = useCalisma();
  const [secim, setSecim] = useState<string[]>([]);
  useEffect(() => { setSecim([]); }, [gosterim, firma?.id]);
  const secenekler = useMemo(() => yerSecenekleri(yerler, gosterim), [yerler, gosterim]);
  // Metin anahtarıyla sabitlenir: veri yenilenince (ör. tek hücre kaydı) süzgeç "değişti" sayılmaz
  const anahtar = JSON.stringify(secim.filter((d) => secenekler.some((s) => s.deger === d)));
  const secili = useMemo(() => JSON.parse(anahtar) as string[], [anahtar]);
  const gecer = useCallback((y: Yer) => !secili.length || secili.includes(y[gosterim]?.trim() || YERSIZ), [secili, gosterim]);
  return {
    gecer, secili,
    ozet: secili.length ? secili.map((d) => secenekler.find((s) => s.deger === d)!.etiket).join(", ") : null,
    secici: <CokluSecim className={sinif} deger={secili} degisti={setSecim} bos={gosterim === "sgk" ? "Tüm SGK şubeleri" : "Tüm kadro lokasyonları"} secenekler={secenekler} />,
  };
}
