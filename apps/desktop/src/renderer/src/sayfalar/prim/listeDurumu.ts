/** Ayın hangi listelerinin alındığı (Dosya al penceresi; saf hesap). */
import type { PrimAktarimSonucu, PrimAyi, PrimListeTuru } from "../../../../shared/api";

/** Alındıysa kısa özet, alınmadıysa null. Eşleşmeyi bekleyen satırlar da alınmış sayılır. */
export function listeDurumlari(v: PrimAyi | null): Record<PrimListeTuru | "satis", string | null> {
  if (!v) return { satis: null, magaza: null, kisisel: null, online: null };
  const bekleyen = (tur: string) => v.eslesmeyenler.filter((e) => e.tur === tur).length, ozet = (n: number, ad: string, b = 0) => (n + b ? `${n} ${ad} alındı${b ? `, ${b} satır eşleştirme bekliyor` : ""}` : null);
  return {
    satis: ozet(v.magazalar.filter((m) => m.ciroKurus !== 0).length, "mağaza", bekleyen("satis")), magaza: ozet(v.magazalar.filter((m) => m.kotaKurus > 0).length, "mağaza"),
    kisisel: ozet(v.kisiler.filter((k) => k.magazalar.some((m) => m.dosyaKotaKurus > 0)).length, "kişi", bekleyen("kota")), online: ozet(v.kisiler.filter((k) => k.onlineUrun || k.onlineKusurlu).length, "kişi", bekleyen("online")),
  };
}
const LISTE_ADI: Record<PrimListeTuru, string> = { magaza: "mağaza kotası", kisisel: "kişisel kota", online: "online paket" };
/** Seçilen dosyada beklenen liste yoksa uyarı metni. */
export const listeYok = (s: PrimAktarimSonucu, tur: PrimListeTuru): string | null => (s.listeler.includes(tur) ? null : `Bu dosyada dolu bir ${LISTE_ADI[tur]} listesi bulunamadı. Şablonu indirip sütun başlıklarını karşılaştırın.`);
