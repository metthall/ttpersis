/** Açık ekranın asistana bildirdiği seçimler (tablo, alan, süzgeç, hata). Asistan yalnız soru gönderilirken okur; sunucudaki karşılığı rotalar/ai.ts `ekranSema`. */
import { useEffect, useRef } from "react";

const kaynaklar = new Map<string, () => object | null>();

export function useEkranBilgisi(modulId: string, bilgi: () => object | null): void {
  const son = useRef(bilgi);
  useEffect(() => { son.current = bilgi; });
  useEffect(() => { const al = () => son.current(); kaynaklar.set(modulId, al); return () => { if (kaynaklar.get(modulId) === al) kaynaklar.delete(modulId); }; }, [modulId]);
}
export const ekranBilgisi = (modulId: string): object | null => kaynaklar.get(modulId)?.() ?? null;
