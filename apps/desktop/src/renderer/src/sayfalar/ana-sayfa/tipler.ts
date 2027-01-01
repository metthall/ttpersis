/** Ana Sayfa Widget Sistemi ortak tipleri. */
import type { LucideIcon } from "lucide-react";
import type {
  AnaOzet, AnaOzetAyrinti, AnaWidgetOgesi, AnaWidgetVeriPaketi, DenetimKaydi, Firma,
} from "../../../../shared/api";

export type WidgetKategorisi =
  | "Özet & KPI"
  | "Onay & Risk"
  | "Bordro & Finans"
  | "Mağaza & Op."
  | "İK & Hukuk"
  | "Yan Hak & Kariyer"
  | "Ofis, AI & Sistem";

export type WidgetId = "tasarim"
  | "kpi-personel" | "kpi-maliyet" | "kpi-kilit" | "kpi-devir"
  | "onay-kuyrugu" | "dikkat-radari" | "deneme-suresi" | "aydan-aya-fark" | "eksik-evrak"
  | "aylik-akis" | "trend-grafik" | "hizli-hesap" | "odeme-takvimi" | "tesvik-kazanci" | "magaza-reel-maliyet" | "kidem-yuku" | "beyanname-durum"
  | "firmalar-tablo" | "norm-kadro" | "prim-kota" | "puantaj-isi-haritasi" | "sube-durumlari" | "pdks-canli"
  | "hareketler" | "hukuk-icra" | "demografi-kadro" | "taseron-mutabakat" | "kutlamalar"
  | "multinet-yanhak" | "ucret-bant" | "kariyer-yedekleme"
  | "gorevlerim" | "takvim-yasal" | "hizli-islemler" | "persis-ai" | "veri-modeli-kart" | "son-degisiklikler" | "hizli-not" | "belge-studyosu" | "sunucu-kaynaklar";

export type WidgetBoyutu = readonly [number, number];

export interface WidgetTanimi {
  id: WidgetId;
  ad: string;
  kat: WidgetKategorisi;
  ikon: LucideIcon;
  aciklama: string;
  /** Kullanıcının widget'ı görmesi için gereken tüm izinler (boş = herkese açık). */
  izinler: readonly string[];
  /** `ozet:widgetVeri` üzerinden istenen tembel veri anahtarları. */
  veriAnahtarlari: readonly (keyof AnaWidgetVeriPaketi)[];
  boyutlar: readonly WidgetBoyutu[];
  varsayilan: WidgetBoyutu;
  varsayilanAyar: Record<string, unknown>;
  yeni?: boolean;
}

export interface RolProfili {
  id: string;
  ad: string;
  aciklama: string;
  ogeler: AnaWidgetOgesi[];
}

export interface WidgetBaglami {
  donem: { yil: number; ay: number };
  ayAdi: string;
  firma: Firma | null;
  firmalar: Firma[];
  firmaSec: (id: number | null) => void;
  git: (modulId: string) => void;
  donemeGit: (modulId: string) => void;
  hizliHesapAc: () => void;
  ozet: AnaOzet | null;
  ayrinti: AnaOzetAyrinti | null;
  veri: AnaWidgetVeriPaketi;
  kadroOneriSayisi: number;
  denetimKayitlari: DenetimKaydi[];
  notMetin: string;
  notDegistir: (yeni: string) => void;
  ogeGuncelle: (oid: string, yama: Partial<AnaWidgetOgesi>) => void;
  veriyiYenile: () => void;
}

export const AYLAR = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
] as const;

export const AYLAR_KISA = [
  "Oca", "Şub", "Mar", "Nis", "May", "Haz",
  "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara",
] as const;
