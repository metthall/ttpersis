/**
 * Hukuki Takip: firma bazlı özetlerin "Tüm firmalar" görünümü için birleştirilmesi (saf; masaüstü ve sunucu ortak).
 * Satırlara firma, SGK işyeri (şube) ve kadro lokasyonu bağlamı eklenir (Gösterim seçicisi için).
 */
import type { HukukOzeti } from "./tipler.js";

export interface HukukKisiBaglami {
  firmaId: number;
  firmaKod: string;
  subeKod: string | null;
  lokasyonAd: string | null;
}

export function hukukOzetiBirlestir(parcalar: HukukOzeti[]): HukukOzeti {
  const sureler = parcalar.flatMap((p) => p.sureler).sort((a, b) => a.kalanGun - b.kalanGun || a.tarih.localeCompare(b.tarih));
  return {
    bugun: parcalar[0]?.bugun ?? "",
    icralar: parcalar.flatMap((p) => p.icralar),
    arabuluculuklar: parcalar.flatMap((p) => p.arabuluculuklar),
    sureler,
  };
}

/** Kişi (personelId) bağlamlarını ve firma kodlarını satırlara yazar; personeli olmayan arabuluculuk satırı yalnız firmasını alır. */
export function hukukBaglamiUygula(o: HukukOzeti, kisiler: Map<number, HukukKisiBaglami>, firmaKodlari: Map<number, string>): HukukOzeti {
  return {
    ...o,
    icralar: o.icralar.map((r) => {
      const b = kisiler.get(r.personelId);
      return b ? { ...r, firmaId: b.firmaId, firmaKod: b.firmaKod, subeKod: b.subeKod, lokasyonAd: b.lokasyonAd } : r;
    }),
    arabuluculuklar: o.arabuluculuklar.map((r) => {
      const b = r.personelId != null ? kisiler.get(r.personelId) : undefined;
      return { ...r, firmaKod: b?.firmaKod ?? firmaKodlari.get(r.firmaId), subeKod: b?.subeKod ?? null, lokasyonAd: b?.lokasyonAd ?? null };
    }),
  };
}
