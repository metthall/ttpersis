/** Kişinin kullanabileceği modeller ve agentlar (`/api/ai/durum`); ekranlar aynı yanıtı paylaşır. */
import { useEffect, useState } from "react";
import { hataMesaji } from "@/lib/bicim";
import { istek } from "../../web/api-istemci";

export interface AiModeli { id: string; ad: string; servis: string; ajan: boolean; yalnizAjan: boolean; uyelikle: boolean }
export interface AiKomutu { komut: string; baslik: string; aciklama: string }
export interface AiDurumu { hazir: boolean; modeller: AiModeli[]; komutlar: AiKomutu[]; agentlar: Array<{ id: number; ad: string; aciklama: string; komutlar: AiKomutu[] }> }

let bellek: Promise<AiDurumu> | null = null;
export const aiDurumuOku = (yenile = false): Promise<AiDurumu> => {
  if (yenile || !bellek) { const p = istek<AiDurumu>("GET", "/api/ai/durum"); bellek = p; p.catch(() => { if (bellek === p) bellek = null; }); }
  return bellek!;
};
/** Model, skill ya da agent değişince açık asistan paneli ve listeler yenilenir. */
export const aiDegisti = (): void => { bellek = null; window.dispatchEvent(new Event("ai-modeller")); };

export function useAiDurum(gerekli = true): { durum: AiDurumu | null; hata: string } {
  const [durum, setDurum] = useState<AiDurumu | null>(null), [hata, setHata] = useState("");
  useEffect(() => {
    if (!gerekli) return;
    const oku = () => { aiDurumuOku().then((d) => { setDurum(d); setHata(""); }, (e) => setHata(hataMesaji(e))); };
    oku(); window.addEventListener("ai-modeller", oku);
    return () => window.removeEventListener("ai-modeller", oku);
  }, [gerekli]);
  return { durum, hata };
}
