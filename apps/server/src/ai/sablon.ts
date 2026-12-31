/**
 * Persis AI merkezi şablon kütüphanesi: 6 çıktı biçimi (xlsx, pdf, docx, pptx, grafik, ui) için
 * hazır tablo tipi, öğrenilen stil DNA'sı, birebir iskelet dosya ve Firma Marka Kiti (`firma_marka`) mirası.
 */
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { firmaErisimi } from "../kimlik.js";
import { markaYukle } from "../rpc/marka.js";
import type { Ctx } from "../sunucu.js";

export const SABLON_BICIMLERI = ["xlsx", "pdf", "docx", "pptx", "grafik", "ui"] as const;
export type SablonBicim = (typeof SABLON_BICIMLERI)[number];

export const SABLON_YONTEMLERI = ["hazir", "ogrenilen", "iskelet"] as const;
export type SablonYontem = (typeof SABLON_YONTEMLERI)[number];

export const TABLO_TIPLERI = ["duz", "kpi", "gruplu", "karsilastirma", "pivot", "karne", "ikikat", "coksekme"] as const;
export type TabloTipi = (typeof TABLO_TIPLERI)[number];

export const SABLON_TEMALARI = ["marka", "lacivert", "antrasit", "baski", "yesil", "ozel"] as const;
export type SablonTema = (typeof SABLON_TEMALARI)[number];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export const sablonAyarSema = z.object({
  yogunluk: z.enum(["compact", "standard", "wide"]).optional(),
  zebra: z.boolean().optional(),
  kenarlik: z.boolean().optional(),
  otofiltre: z.boolean().optional(),
  sabitBaslik: z.boolean().optional(),
  toplamSatiri: z.boolean().optional(),
  paraBicimi: z.boolean().optional(),
  yataySayfa: z.boolean().optional(),
  fontAdi: z.string().max(60).optional(),
  fontBoyut: z.number().min(7).max(24).optional(),
  baslikRenk: z.string().regex(HEX_RE).optional(),
  zebraRenk: z.string().regex(HEX_RE).optional(),
  toplamRenk: z.string().regex(HEX_RE).optional(),
  sekmeAdi: z.string().max(31).optional(),
  baslangicHucresi: z.string().regex(/^[A-Za-z]{1,3}\d{1,5}$/).optional(),
  yerTutucu: z.string().max(80).optional(),
  altBilgi: z.string().max(300).optional(),
  logoGoster: z.boolean().optional(),
}).passthrough();

export type SablonAyar = z.infer<typeof sablonAyarSema>;

export const sablonGirdiSema = z.object({
  kod: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,60}$/, "Kod 2–60 küçük harf, rakam, - veya _ olmalı"),
  ad: z.string().trim().min(2).max(120),
  aciklama: z.string().max(400).default(""),
  bicim: z.enum(SABLON_BICIMLERI),
  yontem: z.enum(SABLON_YONTEMLERI).default("hazir"),
  tabloTipi: z.enum(TABLO_TIPLERI).default("duz"),
  tema: z.enum(SABLON_TEMALARI).default("marka"),
  firmaId: z.number().int().positive().nullable().default(null),
  markaKullan: z.boolean().default(true),
  ayar: sablonAyarSema.default({}),
  dosyaBase64: z.string().max(14_000_000).nullable().optional(),
  dosyaAdi: z.string().max(200).nullable().optional(),
  dosyaSil: z.boolean().optional(),
  varsayilan: z.boolean().default(false),
});

export type SablonGirdi = z.infer<typeof sablonGirdiSema>;

export interface AiSablonKaydi {
  id: number;
  kod: string;
  ad: string;
  aciklama: string;
  bicim: SablonBicim;
  yontem: SablonYontem;
  tabloTipi: TabloTipi;
  tema: SablonTema;
  firmaId: number | null;
  markaKullan: boolean;
  ayar: SablonAyar;
  dosyaVar: boolean;
  dosyaBoyut: number | null;
  dosyaAdi: string | null;
  varsayilan: boolean;
  olusturan: string;
  guncelleme: string;
}

export interface SablonMarka {
  renk: string | null;
  altBilgi: string | null;
  logoBase64: string | null;
  logoTuru: "png" | "jpeg" | null;
}

export interface CozulenSablon {
  kod: string | null;
  ad: string | null;
  bicim: SablonBicim;
  yontem: SablonYontem;
  tabloTipi: TabloTipi;
  tema: SablonTema;
  ayar: SablonAyar;
  markaKullan: boolean;
  marka: SablonMarka | null;
  iskeletBase64?: string;
}

export const SABLON_MAKS_BOYUT = 10 * 1024 * 1024;

/** PostgreSQL `undefined_table` (42P01) hatası — göç henüz uygulanmamış ortamları güvenle yakalar. */
export function sablonTabloEksikMi(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === "42P01" || (typeof err?.message === "string" && err.message.includes('relation "ai_sablon" does not exist'));
}

/** ZIP (OOXML) dosya imzası kontrolü (.xlsx / .docx / .pptx). */
export function zipImzaGecerliMi(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05) && (buf[3] === 0x04 || buf[3] === 0x06);
}

interface SablonSatir {
  id: number | string;
  kod: string;
  ad: string;
  aciklama: string;
  bicim: SablonBicim;
  yontem: SablonYontem;
  tabloTipi: TabloTipi;
  tema: SablonTema;
  firmaId: number | string | null;
  markaKullan: boolean;
  ayar: SablonAyar | null;
  dosyaVar: boolean;
  dosyaBoyut: number | null;
  dosyaAdi: string | null;
  varsayilan: boolean;
  olusturan: string;
  guncelleme: Date | string;
}

const LISTE_SQL = `
  SELECT id::int AS id, kod, ad, aciklama, bicim, yontem, tablo_tipi AS "tabloTipi", tema,
         firma_id::int AS "firmaId", marka_kullan AS "markaKullan", ayar,
         (dosya IS NOT NULL) AS "dosyaVar",
         CASE WHEN dosya IS NOT NULL THEN octet_length(dosya)::int ELSE NULL END AS "dosyaBoyut",
         dosya_adi AS "dosyaAdi", varsayilan, olusturan, guncelleme
    FROM ai_sablon
   ORDER BY varsayilan DESC, bicim, ad COLLATE "tr-TR-x-icu"`;

const cevir = (r: SablonSatir): AiSablonKaydi => ({
  id: Number(r.id),
  kod: r.kod,
  ad: r.ad,
  aciklama: r.aciklama ?? "",
  bicim: r.bicim,
  yontem: r.yontem,
  tabloTipi: r.tabloTipi,
  tema: r.tema,
  firmaId: r.firmaId === null ? null : Number(r.firmaId),
  markaKullan: Boolean(r.markaKullan),
  ayar: (r.ayar && typeof r.ayar === "object" ? r.ayar : {}) as SablonAyar,
  dosyaVar: Boolean(r.dosyaVar),
  dosyaBoyut: r.dosyaBoyut === null ? null : Number(r.dosyaBoyut),
  dosyaAdi: r.dosyaAdi ?? null,
  varsayilan: Boolean(r.varsayilan),
  olusturan: r.olusturan,
  guncelleme: r.guncelleme instanceof Date ? r.guncelleme.toISOString() : String(r.guncelleme),
});

/** İkili dosya içeriğini çekmeden tüm şablonları listeler. */
export async function sablonlariListele(db: Havuz): Promise<AiSablonKaydi[]> {
  try {
    return (await db.query<SablonSatir>(LISTE_SQL)).rows.map(cevir);
  } catch (e) {
    if (sablonTabloEksikMi(e)) return [];
    throw e;
  }
}

/** Sohbet `#` paleti için hafif şablon özeti. */
export async function sablonKisayolOzeti(db: Havuz): Promise<Array<{ id: number; kod: string; ad: string; bicim: SablonBicim; tabloTipi: TabloTipi; varsayilan: boolean }>> {
  const l = await sablonlariListele(db);
  return l.map((s) => ({ id: s.id, kod: s.kod, ad: s.ad, bicim: s.bicim, tabloTipi: s.tabloTipi, varsayilan: s.varsayilan }));
}

const TEMA_HEX: Record<SablonTema, string> = {
  marka: "#1E5B84",
  lacivert: "#1B365D",
  antrasit: "#1F1D1B",
  baski: "#333333",
  yesil: "#1E5631",
  ozel: "#1E5B84",
};

/** Tema ve marka renginden birincil renk kodu (#RRGGBB) üretir. */
export function sablonAnaRengi(s: Pick<CozulenSablon, "tema" | "ayar" | "marka">): string {
  if (s.tema === "marka" && s.marka?.renk) return s.marka.renk;
  if (s.tema === "ozel" && s.ayar.baslikRenk) return s.ayar.baslikRenk;
  return TEMA_HEX[s.tema] ?? "#1E5B84";
}

/**
 * Verilen biçim ve isteğe bağlı şablon kod/adına göre en uygun şablonu ve (yetkiliyse)
 * `firma_marka` bilgisini çözer. Şablon tablosu yoksa güvenli varsayılana düşer.
 */
export async function sablonCozumle(
  c: Ctx,
  bicim: SablonBicim,
  secilen?: string | null,
  firmaId?: number | null,
): Promise<CozulenSablon> {
  interface Kayit extends SablonSatir { dosya: Buffer | null }
  let kayit: Kayit | null = null;
  try {
    if (secilen?.trim()) {
      const aranan = secilen.trim();
      kayit = (await c.db.query<Kayit>(
        `SELECT id::int AS id, kod, ad, aciklama, bicim, yontem, tablo_tipi AS "tabloTipi", tema,
                firma_id::int AS "firmaId", marka_kullan AS "markaKullan", ayar,
                (dosya IS NOT NULL) AS "dosyaVar", NULL::int AS "dosyaBoyut",
                dosya, dosya_adi AS "dosyaAdi", varsayilan, olusturan, guncelleme
           FROM ai_sablon
          WHERE bicim = $1 AND (lower(kod) = lower($2) OR lower(ad) = lower($2))
          LIMIT 1`,
        [bicim, aranan],
      )).rows[0] ?? null;
    }
    if (!kayit) {
      kayit = (await c.db.query<Kayit>(
        `SELECT id::int AS id, kod, ad, aciklama, bicim, yontem, tablo_tipi AS "tabloTipi", tema,
                firma_id::int AS "firmaId", marka_kullan AS "markaKullan", ayar,
                (dosya IS NOT NULL) AS "dosyaVar", NULL::int AS "dosyaBoyut",
                dosya, dosya_adi AS "dosyaAdi", varsayilan, olusturan, guncelleme
           FROM ai_sablon
          WHERE bicim = $1 AND varsayilan = TRUE
          LIMIT 1`,
        [bicim],
      )).rows[0] ?? null;
    }
  } catch (e) {
    if (!sablonTabloEksikMi(e)) throw e;
  }

  const markaKullan = kayit ? Boolean(kayit.markaKullan) : true;
  const etkinFirmaId = firmaId ?? (kayit?.firmaId != null ? Number(kayit.firmaId) : null);
  let marka: SablonMarka | null = null;

  if (markaKullan && etkinFirmaId !== null && c.kimlik && firmaErisimi(c.kimlik, etkinFirmaId)) {
    try {
      const m = await markaYukle(c.db, etkinFirmaId);
      if (m.renk || m.altBilgi || (m.logo && m.logoTuru)) {
        marka = {
          renk: m.renk,
          altBilgi: m.altBilgi,
          logoBase64: m.logo && m.logoTuru ? m.logo.toString("base64") : null,
          logoTuru: m.logoTuru,
        };
      }
    } catch {
      marka = null;
    }
  }

  const sonuc: CozulenSablon = {
    kod: kayit?.kod ?? null,
    ad: kayit?.ad ?? null,
    bicim,
    yontem: kayit?.yontem ?? "hazir",
    tabloTipi: kayit?.tabloTipi ?? "duz",
    tema: kayit?.tema ?? "marka",
    ayar: (kayit?.ayar && typeof kayit.ayar === "object" ? kayit.ayar : {}) as SablonAyar,
    markaKullan,
    marka,
  };

  if (kayit?.yontem === "iskelet" && kayit.dosya) {
    sonuc.iskeletBase64 = kayit.dosya.toString("base64");
  }

  return sonuc;
}

/** Python işçisine gönderilecek sade şablon nesnesi (`iskeletBase64` hariç log dostu özetler için ayrıca kullanılır). */
export function pythonSablonYuku(s: CozulenSablon, tabloTipiUst?: TabloTipi) {
  return {
    yontem: s.yontem,
    tabloTipi: tabloTipiUst ?? s.tabloTipi,
    tema: s.tema,
    ayar: s.ayar,
    ...(s.iskeletBase64 ? { iskeletBase64: s.iskeletBase64 } : {}),
  };
}
