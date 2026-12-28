/** Çalışma alanı kalıcılığı: yapıtlar durumlarını `useKalici` ile çalışma alanı deposuna yazar; alan yeniden açılınca geri yüklenir. */
import { createContext, useContext, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export interface DurumDeposu { al: (yapit: string, anahtar: string) => unknown; koy: (yapit: string, anahtar: string, v: unknown) => void }
/** Tuval çalışma alanının içinde mi (Çalışmalar sekmesi)? Alan içinde şerit/panel tercihleri ayrı anahtarla tutulur ve dar ekranda panel kapalı başlar. */
export const AlanIciBaglami = createContext(false);
export const DepoBaglami = createContext<DurumDeposu | null>(null);
export const YapitBaglami = createContext<string>("");

/** useState gibi; ilk değeri depodan okur, değişince depoya yazar. */
export function useKalici<T>(anahtar: string, ilk: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const depo = useContext(DepoBaglami);
  const yapit = useContext(YapitBaglami);
  const [v, setV] = useState<T>(() => {
    const k = depo?.al(yapit, anahtar);
    return k !== undefined ? (k as T) : typeof ilk === "function" ? (ilk as () => T)() : ilk;
  });
  useEffect(() => { depo?.koy(yapit, anahtar, v); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return [v, setV];
}
