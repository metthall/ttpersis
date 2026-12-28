/**
 * Database bölümü bağlamı: sol menü ağacı ile sağdaki sayfa arasında seçim + şema/şablon verisi.
 * Şema ilk açılışta yüklenir; şablon kaydedilince/silinince `yenile()` çağrılır.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { SemaBilgisi, SorguSablonu } from "../../../shared/api";
import { hataMesaji } from "@/lib/bicim";

export type DbSecim =
  | { tur: "tablo"; ad: string }
  | { tur: "diyagram" }
  | { tur: "sorgu"; sablonId?: number; sql?: string; anahtar: number };

interface DbBaglami {
  sema: SemaBilgisi | null;
  /** Şema okunamadıysa nedeni (ör. salt okunur rol kurulmamış); ekranda kalıcı gösterilir. */
  semaHata: string | null;
  sablonlar: SorguSablonu[];
  yukleniyor: boolean;
  yenile: () => Promise<void>;
  secim: DbSecim | null;
  sec: (s: DbSecim) => void;
}

const Baglam = createContext<DbBaglami | null>(null);

export function DbSaglayici({ children, ac }: { children: ReactNode; ac: () => void }) {
  const [sema, setSema] = useState<SemaBilgisi | null>(null);
  const [semaHata, setSemaHata] = useState<string | null>(null);
  const [sablonlar, setSablonlar] = useState<SorguSablonu[]>([]);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [secim, setSecim] = useState<DbSecim | null>(null);

  const yenile = useCallback(async () => {
    setYukleniyor(true);
    try {
      // Birbirinden bağımsız: şema kapalı olsa da kayıtlı şablonlar görünür
      const [s, t] = await Promise.allSettled([
        window.api["db:sema"](),
        window.api["kayit:liste"]("sorgu_sablonu", undefined, ["klasor", "ad"]),
      ]);
      if (s.status === "fulfilled") { setSema(s.value); setSemaHata(null); } else { setSema(null); setSemaHata(hataMesaji(s.reason)); }
      if (t.status === "fulfilled") setSablonlar(t.value); else toast.error(`Şablonlar okunamadı: ${hataMesaji(t.reason)}`);
    } finally {
      setYukleniyor(false);
    }
  }, []);

  const sec = useCallback((s: DbSecim) => { setSecim(s); ac(); }, [ac]);

  const deger = useMemo(() => ({ sema, semaHata, sablonlar, yukleniyor, yenile, secim, sec }), [sema, semaHata, sablonlar, yukleniyor, yenile, secim, sec]);
  return <Baglam.Provider value={deger}>{children}</Baglam.Provider>;
}

export function useDb(): DbBaglami {
  const b = useContext(Baglam);
  if (!b) throw new Error("DbSaglayici yok");
  return b;
}

let sayac = 0;
/** Her "yeni sorgu" tıklaması yeni bir editör açsın diye benzersiz anahtar. */
export const yeniAnahtar = () => ++sayac;
