/** Otomasyon akışlarının ortak tipleri (saf; arayüz ve sunucu aynı kodu kullanır). Akış = düğümler + bağlantılar; düğümler arasında kayıt listesi gezer. */
export type Deger = string | number | boolean | null;
/**
 * Akışta gezen bir kayıt. Düğümler alan ekler. `_` ile başlayanlar iç alandır, ekranda görünmez:
 * `_id` kaydın kimliği (iki daldan aynı düğüme gelen aynı kayıt bir kez işlenir), `_anahtar` olay anahtarı, `_tarih` olay tarihi.
 */
export type Oge = Record<string, Deger>;

export type AlanTipi = "sayi" | "para" | "metin" | "tarih" | "evet";
/** para: TL, iki ondalıklı metin ("28075.50") · tarih: YYYY-AA-GG · evet: "EVET" / "HAYIR" */
export interface Alan { ad: string; etiket: string; tip: AlanTipi; ornek?: string }

export const KOSUL_OPLARI = ["=", "≠", ">", "≥", "<", "≤", "içerir", "içermez", "ile başlar", "şunlardan biri", "boş", "dolu"] as const;
export type KosulOp = (typeof KOSUL_OPLARI)[number];
export interface KosulSatiri { alan: string; op: KosulOp; deger: string }
export interface Kosullar { bagla: "ve" | "veya"; satirlar: KosulSatiri[] }

/** Düğüm hata verirse: dur (çalışma durur, sonra sürdürülebilir) · devam (o kayıt atlanır) · dal ("hata" çıkışından gider) */
export interface HataAyari { deneme: number; bekleDk: number; sonra: "dur" | "devam" | "dal" }

export interface AkisDugumVerisi {
  tur: string;
  /** Kutuda görünen ad; boşsa düğüm türünün adı */
  ad?: string;
  ayar: Record<string, unknown>;
  hata?: HataAyari;
  /** true: düğüm atlanır, kayıtlar olduğu gibi geçer */
  kapali?: boolean;
  not?: string;
  [k: string]: unknown;
}
export interface AkisDugum { id: string; type?: string; position?: { x: number; y: number }; data: AkisDugumVerisi }
export interface AkisBag { id: string; source: string; target: string; sourceHandle?: string | null }
export interface AkisCizimi { nodes: AkisDugum[]; edges: AkisBag[] }

export interface Is { dugum: string; ogeler: Oge[]; bag?: string; deneme?: number }
/**
 * Bekleyen kayıtlar. onay: `oneriId` kararını bekler · sure: `uyanma` zamanını bekler (`tekrar`: hata sonrası yeniden deneme) ·
 * alt: başlatılan alt akışın bitmesini bekler
 */
export type Bekleyen =
  | { tur: "onay"; dugum: string; oneriId: number; oge: Oge }
  | { tur: "sure"; dugum: string; uyanma: string; ogeler: Oge[]; tekrar?: number }
  | { tur: "alt"; dugum: string; calismaId: number; ogeler: Oge[] };
export interface CalismaDurumu { kuyruk: Is[]; bekleyen: Bekleyen[] }

export type CalismaHali = "SIRADA" | "ÇALIŞIYOR" | "BEKLİYOR" | "BİTTİ" | "HATA" | "DURDURULDU";
