/** Veri Kaynakları'ndan bir aktarım ekranına verilen dosya: ekran açılınca bir kez okunur (kullanıcı dosyayı seçmiş gibi). */
import { useEffect } from "react";

let bekleyen: { modul: string; dosya: string; firmaId?: number } | null = null;
export const dosyaBeklet = (modul: string, dosya: string, firmaId?: number): void => { bekleyen = { modul, dosya, firmaId }; };

/** Bekleyen dosya tek firmanınsa o firma: "Tüm firmalar"da onun bölümü açılır. */
export const bekleyenFirma = (): number | undefined => bekleyen?.firmaId;

/** Dosya bekliyor mu: içinde bölümü olan ekran doğru bölümü açar. */
export const bekleyenVar = (modul: string): boolean => bekleyen?.modul === modul;

export function useBekleyenDosya(modul: string, oku: (dosya: string) => Promise<unknown>, firmaId?: number): void {
  useEffect(() => {
    if (bekleyen?.modul !== modul || (bekleyen.firmaId !== undefined && firmaId !== undefined && bekleyen.firmaId !== firmaId)) return;
    const d = bekleyen.dosya; bekleyen = null;
    void oku(d);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- yalnız ekran açılırken
}
