import type { CikisGirdi, CikisHesabi } from './tipler.js';

export interface TazminatPrimAyi {
  donem: string;
  brutKurus: number;
  dahil: boolean;
  kaynakBrutKurus: number;
}
export interface TazminatGirdi {
  personelId: number;
  cikis: CikisGirdi;
  aylikBrutKurus?: number | null;
  yemekKurus?: number | null;
  hesapAyiDahil: boolean;
  primAylar?: TazminatPrimAyi[];
}
export interface TazminatHesabi {
  kaynakImzasi: string;
  cikis: CikisHesabi;
  aylikBrutKurus: number;
  yemekKurus: number;
  yemekKaynagi: string;
  satisOperasyonu: boolean;
  primAylar: TazminatPrimAyi[];
  primOrtalamasiKurus: number;
  dahilAySayisi: number;
  giydirilmisBrutKurus: number;
  netKurus: number;
  vergi: {
    devir: string; ucretMatrahi: string; ihbarMatrahi: string;
    hesaplananGv: string; istisna: string; odenecekGv: string; damga: string;
    dilimler: Array<{ alt: string; ust: string; oran: string; matrah: string; vergi: string }>;
  };
  uyarilar: string[];
}
export interface TazminatBordrosu {
  id: number; personelId: number; firmaId: number; firmaKod: string; personelAd: string;
  sicil: string; sube: string; cikisTarihi: string; durum: 'TASLAK' | 'KESINLESEN'; surum: number;
  girdi: TazminatGirdi; hesap: TazminatHesabi;
}
