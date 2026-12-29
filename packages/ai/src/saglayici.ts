/**
 * Model sağlayıcısının ortak sözleşmesi. Programın geri kalanı yalnız bunu bilir; başka bir servis ya da yerel model eklemek için
 * bu arayüzü uygulayan bir dosya yazılır (Claude: claude.ts). İleti blokları Claude biçimindedir; başka sağlayıcı kendi içinde çevirir.
 */
import type { Ajan } from "./ajan.js";

export interface Blok { type: string; [alan: string]: unknown }
export interface Mesaj { role: "user" | "assistant"; content: Blok[] }
export interface AracTanimi { ad: string; aciklama: string; girdi: Record<string, unknown> }
export interface Kullanim { girdi: number; cikti: number; onbellek: number }

export interface ModelIstegi {
  sistem: string;
  araclar: AracTanimi[];
  mesajlar: Mesaj[];
  sinyal: AbortSignal;
  /** Yanıt metni parça parça gelir. */
  metin(parca: string): void;
}
/** bitti: yanıt tamam · arac: model araç istiyor · sinir: uzunluk sınırı, yanıt yarım · ret: model yanıtlamayı reddetti */
export type Durma = "bitti" | "arac" | "sinir" | "ret";
/** `bloklar` geçmişe OLDUĞU GİBİ eklenir (düşünme blokları dahil); değiştirilirse model sonraki isteği reddeder. */
export interface ModelYaniti { bloklar: Blok[]; durma: Durma; model: string; kullanim: Kullanim }

export interface Saglayici {
  readonly model: string;
  /** Uzun, çok adımlı işleri yürüten ajan; sağlayıcıda yoksa bu biçim ekranda görünmez. */
  readonly ajan?: Ajan;
  /** Kişisel Claude üyeliğiyle çalışan ajan. YALNIZ `kullanici` (üyelik sahibi) içindir; başka kullanıcının isteği buradan geçmez. */
  readonly uyelik?: { readonly kullanici: string; readonly ajan: Ajan };
  /** API anahtarı yok: `uret` kullanılamaz, yalnız üyelik sahibi asistanı kullanabilir. */
  readonly yalnizUyelik?: boolean;
  uret(istek: ModelIstegi): Promise<ModelYaniti>;
}

/** `mesaj` kullanıcıya gösterilir. `gecmis`: saklanan düşünme blokları geçersiz (araç listesi ya da yönerge değişmiş). */
export class SaglayiciHatasi extends Error {
  constructor(readonly kod: "anahtar" | "baglanti" | "yogun" | "model" | "gecmis" | "hata", mesaj: string) { super(mesaj); this.name = "SaglayiciHatasi"; }
}
