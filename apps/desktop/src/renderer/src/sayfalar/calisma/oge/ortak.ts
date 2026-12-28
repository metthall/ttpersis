/** Genel öğe türleri için ortak veri kancası: liste, kaydet (sürüm denetimli), sil. Çakışmada uyarır ve son hâli yükler. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaOge, CalismaOgeTuru } from "../../../../../shared/api";
import { hataMesaji } from "@/lib/bicim";

export interface OgeGirdisi { id?: number; baslik: string; durum?: string | null; tarih?: string | null; veri: unknown; surum?: number }

export function useOgeler(ic: CalismaAlaniIci, tur: CalismaOgeTuru) {
  const [liste, setListe] = useState<CalismaOge[] | null>(null);
  const yukle = useCallback(() => window.api["alan:ogeListe"]({ alanId: ic.alan.id, tur }).then(setListe, (e) => toast.error(hataMesaji(e))), [ic.alan.id, tur]);
  useEffect(() => { setListe(null); void yukle(); }, [yukle]);
  /** Kaydeder; sürüm çakışırsa yazmaz, uyarır ve listeyi yeniler (null döner). */
  const kaydet = useCallback(async (o: OgeGirdisi): Promise<{ id: number; surum: number } | null> => {
    try {
      const r = await window.api["alan:ogeKaydet"]({ alanId: ic.alan.id, tur, ...o });
      void yukle();
      return r;
    } catch (e) {
      const m = String((e as Error).message ?? e);
      if (/siz açtıktan sonra|surum-cakismasi/.test(m)) { toast.warning("Bu kayıt başka biri tarafından değiştirilmiş; son hâli yüklendi, değişikliğinizi yeniden yapın."); void yukle(); }
      else toast.error(hataMesaji(e));
      return null;
    }
  }, [ic.alan.id, tur, yukle]);
  const sil = useCallback(async (id: number) => {
    try { await window.api["alan:ogeSil"]({ alanId: ic.alan.id, id }); void yukle(); } catch (e) { toast.error(hataMesaji(e)); }
  }, [ic.alan.id, yukle]);
  return { liste, kaydet, sil, yukle };
}

export const bugun = () => new Date().toISOString().slice(0, 10);
