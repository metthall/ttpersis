/**
 * İkramiye ve Merkez – Depo prim çalışmaları: tipler ve tutar hesabı (saf). Bordro hesabı değildir; tutar NET'tir ve bordroya yalnız önerilir.
 * AÇIK: ikramiyenin yıl içindeki dönemleri, tutarı ve kıdem şartı şirket kararıdır; program kural varsaymaz, çalışmayı açan kişi seçer.
 */
import type { LokasyonBirim } from "./tipler.js";

export type PrimCalismaTuru = "IKRAMIYE" | "MERKEZ_DEPO";
export type PrimCalismaYontemi = "SABIT" | "MAAS" | "ELLE";
export const PRIM_CALISMA_KALEMI: Record<PrimCalismaTuru, string> = { IKRAMIYE: "İKRAMİYE", MERKEZ_DEPO: "TEŞVİK PRİMİ" };
export const PRIM_CALISMA_YONTEMI: Record<PrimCalismaYontemi, string> = { SABIT: "Herkese aynı tutar", MAAS: "Net ücretin yüzdesi", ELLE: "Kişi kişi elle" };

export interface PrimCalismaGirdisi { tur: PrimCalismaTuru; ad: string; yil: number; ay: number; yontem: PrimCalismaYontemi; sabitKurus: number | null; /** 100 = bir net ücret */ maasYuzde: number | null; aciklama: string | null }
export interface PrimCalismaOzeti extends PrimCalismaGirdisi { id: number; durum: "TASLAK" | "GÖNDERİLDİ"; surum: number; kisiSayisi: number; eksikSayisi: number; toplamKurus: number; oneri: { bekleyen: number; onayli: number; reddedilen: number } }
export interface PrimCalismaKisisi {
  personelId: number; ad: string; sicilNo: string | null; firmaId: number; firmaKod: string; birim: LokasyonBirim | null; lokasyon: string | null; gorev: string | null;
  /** Aylık net ücret; brüt ya da günlük ücretlide null */
  ucretKurus: number | null; performans: number; elleKurus: number | null; notu: string | null;
  /** null: hesaplanamadı (elle tutar gerekir) */
  tutarKurus: number | null; oneri: "onerildi" | "onaylandi" | "reddedildi" | "geri_alindi" | null;
}
export interface PrimCalismasi extends PrimCalismaOzeti { kisiler: PrimCalismaKisisi[] }
export interface PrimCalismaKapsami { firmaId: number | null; birim: LokasyonBirim | null; kidemAy: number }

/** Tutar = taban × performans; yarım kuruş yukarı. Elle girilen tutar her zaman geçerlidir. */
export function primCalismaTutari(c: Pick<PrimCalismaGirdisi, "yontem" | "sabitKurus" | "maasYuzde">, k: Pick<PrimCalismaKisisi, "ucretKurus" | "performans" | "elleKurus">): number | null {
  if (k.elleKurus !== null) return k.elleKurus;
  if (c.yontem === "SABIT") return Math.floor(((c.sabitKurus ?? 0) * k.performans + 50) / 100);
  if (c.yontem === "MAAS" && k.ucretKurus !== null) return Math.floor((k.ucretKurus * (c.maasYuzde ?? 0) * k.performans + 5000) / 10_000);
  return null;
}
