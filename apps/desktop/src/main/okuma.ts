/**
 * Hesap ağırlıklı okuma işleri: ayrı iş parçacığında (okuma.isci.ts) salt okunur bağlantıyla çalışır, böylece
 * taslak ay hesaplanırken ana süreç (pencere ve diğer IPC istekleri) donmaz. Burada yalnız yazmayan işler bulunur;
 * veritabanına tek yazar yine ana süreçtir. Yeni iş: bu listeye ekle, isleyiciler'de okuyucu.oku ile çağır.
 */
import {
  aphbVerisi, avansDokumu, bankaListesi, bordroGetir, bordroKarsilastirma, demografiRaporu, finansOzeti,
  hukukOzeti, izinDokumu, kalemAnalizi, kidemIzinKarsiligi, konsolideMaliyet, maasListesi, maliyetRaporu,
  mesaiAyi, mesaiDevamsizlikRaporu, muhasebeFisi, muhsgkVerisi, muhsgkXml, odemeAyi,
  personelBordroKarnesi, personelListesi, reelMaliyet, tahakkukIcmali, tazminatBordrosu, tesvikRaporu, turnoverRaporu,
  ucretGecmisi, yillikMaliyet, type Veritabani,
} from "@bordro/db";
import type { RaporIstegi } from "../shared/api";

function raporGetir(vt: Veritabani, firmaId: number | null, i: RaporIstegi) {
  switch (i.tur) {
    case "maliyet": return maliyetRaporu(vt, firmaId, i.bas, i.son, i.grup, { lokasyonTipId: i.lokasyonTipId, lokasyonGrupId: i.lokasyonGrupId });
    case "personel": return personelListesi(vt, firmaId, i.tarih, i.lokasyonGrupId);
    case "ucret": return ucretGecmisi(vt, firmaId, i.bas, i.son, i.lokasyonGrupId);
    case "izin": return izinDokumu(vt, firmaId, i.bas, i.son, i.lokasyonGrupId);
    case "avans": return avansDokumu(vt, firmaId, i.bas, i.son, i.lokasyonGrupId);
    case "banka": return bankaListesi(vt, firmaId, i.yil, i.ay, i.odeme, i.lokasyonGrupId);
    case "fis": return muhasebeFisi(vt, firmaId, i.yil, i.ay, i.lokasyonGrupId);
    case "karsilastirma": return bordroKarsilastirma(vt, firmaId, i.yil1, i.ay1, i.yil2, i.ay2, i.lokasyonGrupId);
    case "turnover": return turnoverRaporu(vt, firmaId, i.bas, i.son, i.grup, { lokasyonTipId: i.lokasyonTipId, lokasyonGrupId: i.lokasyonGrupId });
    case "tazminat": return tazminatBordrosu(vt, firmaId, i.yil, i.ay, i.lokasyonGrupId);
    case "karsilik": return kidemIzinKarsiligi(vt, firmaId, i.tarih, i.lokasyonGrupId);
    case "demografi": return demografiRaporu(vt, firmaId, i.tarih, i.lokasyonGrupId);
    case "tesvik": return tesvikRaporu(vt, firmaId, i.bas, i.son, i.grup, { lokasyonTipId: i.lokasyonTipId, lokasyonGrupId: i.lokasyonGrupId });
    case "kalem": return kalemAnalizi(vt, firmaId, i.bas, i.son, i.altTur, i.lokasyonGrupId);
    case "mesaiDevamsizlik": return mesaiDevamsizlikRaporu(vt, firmaId, i.yil, i.basAy, i.sonAy, i.lokasyonGrupId);
    case "karne": return personelBordroKarnesi(vt, i.personelId, i.yil);
  }
}

export const OKUMA_ISLERI = {
  bordro: bordroGetir,
  aphb: aphbVerisi,
  muhsgk: muhsgkVerisi,
  muhsgkXml,
  rapor: raporGetir,
  mesai: mesaiAyi,
  odeme: odemeAyi,
  hukuk: hukukOzeti,
  finans: finansOzeti,
  maasListesi,
  tahakkuk: tahakkukIcmali,
  konsolide: konsolideMaliyet,
  yillik: yillikMaliyet,
  reel: reelMaliyet,
};

export type OkumaIsi = keyof typeof OKUMA_ISLERI;
export type OkumaArgumanlari<K extends OkumaIsi> = Parameters<(typeof OKUMA_ISLERI)[K]> extends [Veritabani, ...infer A] ? A : never;
export type OkumaSonucu<K extends OkumaIsi> = ReturnType<(typeof OKUMA_ISLERI)[K]>;

export interface OkumaMesaji { id: number; is: OkumaIsi; yol: string; kullanici: string; args: unknown[] }
export type OkumaYaniti = { id: number; sonuc: unknown } | { id: number; hata: string; yigin?: string };
