/** Otomasyon kanallarının (`otomasyon:*`) tipleri; sunucu ve arayüz ortak kullanır. */
import type { Sorun } from "./denetim.js";
import type { AkisCizimi, CalismaHali, Deger } from "./tipler.js";

export interface AkisOzeti {
  id: number; ad: string; aciklama: string | null; firmaId: number | null; firma: string | null; sahipId: number | null; sahip: string | null; benim: boolean;
  /** Yayımlanan sürüm; null: yalnız taslak */
  surum: number | null; acik: boolean; tetik: string | null; olay: string | null; sonraki: string | null; guncelleme: string;
  /** Taslak yayımlanandan farklı */
  taslakFarkli: boolean;
  sonCalisma: { id: number; durum: CalismaHali; zaman: string } | null;
  bekleyen: number; hatali: number;
}
export interface AkisSurumu { no: number; yayimlayan: string; zaman: string }
export interface AkisDetayi extends AkisOzeti { taslak: AkisCizimi; surumler: AkisSurumu[] }
export interface AkisGirdisi { id?: number; ad: string; aciklama?: string | null; firmaId: number | null; taslak: AkisCizimi }

export interface CalismaOzeti {
  id: number; akisId: number; akisAdi: string; surum: number; durum: CalismaHali; baslatan: string; neden: string | null; kayitSayisi: number;
  baslangic: string; bitis: string | null; uyanma: string | null; hata: string | null; hataDugumu: string | null; bekleyenSoru: number;
}
export type GorunenOge = Record<string, Deger>;
export interface AdimKaydi {
  id: number; dugum: string; ad: string; durum: "ÇALIŞIYOR" | "TAMAM" | "BEKLİYOR" | "HATA"; giren: number; cikan: Record<string, number>;
  girenOrnek: GorunenOge[]; cikanOrnek: Record<string, GorunenOge[]>; mesaj: string | null; baslangic: string | null; bitis: string | null;
}
export interface CalismaDetayi extends CalismaOzeti { cizim: AkisCizimi; adimlar: AdimKaydi[]; bekleyenler: Array<{ dugum: string; adet: number; tur: "onay" | "sure" | "alt"; uyanma: string | null }>; /** Kayıt içerikleri yetki yüzünden gösterilmiyor */ veriGizli: boolean }

export interface IsOnizlemesi { tur: string; metin: string; aciklama?: string; ozet: Array<[string, string]> }
export interface DenemeAdimi extends AdimKaydi { onizleme: IsOnizlemesi[] }
export interface DenemeSonucu { adimlar: DenemeAdimi[]; sorunlar: Sorun[]; not: string | null }

export type OneriDurumu = "BEKLİYOR" | "YAPILACAK" | "UYGULANIYOR" | "UYGULANDI" | "REDDEDİLDİ" | "HATA" | "SÜRESİ DOLDU" | "DÜŞTÜ";
export interface AkisOnerisi {
  id: number; akisId: number | null; akisAdi: string; calismaId: number | null; firmaId: number | null; firma: string | null; personelId: number | null; personelAdi: string | null;
  eylem: IsOnizlemesi & { secenekler?: string[] }; degerler: GorunenOge; durum: OneriDurumu; olayTarihi: string; vade: string | null; sonZaman: string | null; atanan: string | null;
  /** Bu kullanıcı karar verebilir */
  yanitlayabilir: boolean; geriAlinabilir: boolean; sonuc: string | null; kararVeren: string | null; kararZamani: string | null; olusturma: string;
}
export type AkisKarari = "onayla" | "reddet" | "geriAl";
export interface KararSonucu { durum: OneriDurumu; sonuc: string | null; baglanti?: string }

export interface AkisSecenekleri {
  akislar: Array<{ id: number; ad: string; tetik: string | null }>;
  sablonlar: Array<{ id: number; ad: string }>;
  calismaAlanlari: Array<{ id: number; ad: string }>;
  kanallar: Array<{ id: number; ad: string }>;
  /** onaylar: onay kutusunda karar verebilir */
  kullanicilar: Array<{ id: number; ad: string; onaylar: boolean }>;
  sorgular: Array<{ id: number; ad: string }>;
  /** Açık dış bağlantılar (yetkisi olmayana boş gelir) */
  baglantilar: Array<{ id: number; ad: string; tur: string; araclar: Array<{ ad: string; baslik: string; aciklama: string; girdiler: Array<{ ad: string; zorunlu: boolean }> }>; sohbetler: Array<{ id: string; ad: string }> }>;
  /** Bordrodaki net ödeme kalemleri */
  kalemler: string[];
}
