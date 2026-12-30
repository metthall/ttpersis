/** Veri Kaynakları'ndan bir aktarım ekranına verilen dosya: ekran açılınca bir kez okunur (kullanıcı dosyayı seçmiş gibi). */
import { useEffect } from "react";

let bekleyen: { modul: string; dosya: string } | null = null;
export const dosyaBeklet = (modul: string, dosya: string): void => { bekleyen = { modul, dosya }; };

/** Dosya bekliyor mu: içinde bölümü olan ekran doğru bölümü açar. */
export const bekleyenVar = (modul: string): boolean => bekleyen?.modul === modul;

export function useBekleyenDosya(modul: string, oku: (dosya: string) => Promise<unknown>): void {
  useEffect(() => {
    if (bekleyen?.modul !== modul) return;
    const d = bekleyen.dosya; bekleyen = null;
    void oku(d);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- yalnız ekran açılırken
}
