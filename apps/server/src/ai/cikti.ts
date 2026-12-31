/**
 * Persis AI dosya çıktıları (`ai_cikti`): xlsx, pdf, docx, pptx, csv, json, html, png.
 * İndirme sırasında sahip, firma (null için tüm firmalar) ve `alan.ucret` yetkisi bytea okunmadan önce zorlanır;
 * 90 günden eski kayıtlar partili olarak temizlenir.
 */
import { randomUUID } from "node:crypto";
import { metinSuz } from "@bordro/ai";
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { firmaErisimi, HttpHatasi, izinVar } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";

export const EN_BUYUK_AI_CIKTI = 20 * 1024 * 1024;
export const AI_CIKTI_BICIMLERI = ["xlsx", "pdf", "docx", "pptx", "csv", "json", "html", "png"] as const;
export type AiCiktiBicimi = (typeof AI_CIKTI_BICIMLERI)[number];

export const AI_CIKTI_MIME: Record<AiCiktiBicimi, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
  html: "text/html; charset=utf-8",
  png: "image/png",
};

export interface AiCiktiKayitSonuc {
  ciktiId: string;
  baslik: string;
  bicim: AiCiktiBicimi;
  dosyaAdi: string;
  boyut: number;
  ozet: string;
}

export function guvenliDosyaAdi(baslik: string, bicim: AiCiktiBicimi): string {
  const sade = baslik
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 140) || "persis-ai-cikti";
  return sade.toLowerCase().endsWith(`.${bicim}`) ? sade : `${sade}.${bicim}`;
}

const UCRET_SOZCUKLERI = /(?:^|[^a-z0-9])(ucret|maas|brut|net\s*odenecek|maliyet|prim|ikramiye|tazminat|kidem|ihbar|avans|icra|bes|vergi|sgk\s*matrah|isveren|tutar|tl|bordro|maaslar|ucretler)(?:[^a-z0-9]|$)/;
const trSade = (s: string): string =>
  s.toLocaleLowerCase("tr").replace(/[ığüşöçâîû]/g, (h) => ({ ı: "i", ğ: "g", ü: "u", ş: "s", ö: "o", ç: "c", â: "a", î: "i", û: "u" }[h] ?? h));

export function ucretIcerirMi(metin: string): boolean {
  return UCRET_SOZCUKLERI.test(trSade(metin));
}

const SON_TEMIZLIK = new WeakMap<Havuz, number>();
export async function eskiCiktilariTemizle(db: Havuz, log?: Ctx["log"]): Promise<number> {
  const simdi = Date.now();
  const once = SON_TEMIZLIK.get(db) ?? 0;
  if (simdi - once < 24 * 60 * 60 * 1000) return 0;
  try {
    const r = await db.query(
      `DELETE FROM ai_cikti WHERE id IN (
         SELECT id FROM ai_cikti WHERE olusturma < now() - interval '90 days'
         ORDER BY olusturma ASC LIMIT 100 FOR UPDATE SKIP LOCKED
       )`,
    );
    SON_TEMIZLIK.set(db, simdi);
    return r.rowCount ?? 0;
  } catch (e) {
    // Başarısız temizliği logla ve 15 dk sonra tekrar dene
    SON_TEMIZLIK.set(db, simdi - 24 * 60 * 60 * 1000 + 15 * 60 * 1000);
    log?.("uyari", "eski ai_cikti temizliği başarısız", { hata: (e as Error).message });
    return 0;
  }
}

export async function aiCiktiKaydet(
  c: Ctx,
  g: {
    baslik: string;
    bicim: AiCiktiBicimi;
    dosyaAdi?: string;
    icerik: Buffer;
    ozet?: string;
    firmaId?: number | null;
    ucretIcerir?: boolean;
  },
): Promise<AiCiktiKayitSonuc> {
  const k = c.kimlik!;
  const baslik = metinSuz(g.baslik).trim().slice(0, 200) || "Persis AI Çıktısı";
  const ozet = metinSuz(g.ozet ?? "").trim().slice(0, 500);
  const firmaId = g.firmaId ?? null;
  if (firmaId !== null) c.firmaKontrol(firmaId);
  else if (!k.tumFirmalar) {
    throw new HttpHatasi(403, "tum-firma-gerek", "Firmasız (tüm firmalar) çıktı oluşturmak için tüm firmalara yetki gerekir.");
  }
  const metinOrnegi = `${baslik} ${ozet} ${["csv", "json", "html"].includes(g.bicim) ? g.icerik.subarray(0, 64_000).toString("utf8") : ""}`;
  const ucret = g.ucretIcerir === true || ucretIcerirMi(metinOrnegi);
  if (ucret && !izinVar(k, "alan.ucret")) {
    throw new HttpHatasi(403, "izin-yok", "Ücret verisi içeren çıktı oluşturmak için alan.ucret izni gerekir.");
  }
  if (!g.icerik.length || g.icerik.length > EN_BUYUK_AI_CIKTI) {
    throw new HttpHatasi(422, "gecersiz-girdi", `Dosya boyutu 1 bayt ile ${EN_BUYUK_AI_CIKTI / 1024 / 1024} MB arasında olmalıdır.`);
  }
  const id = randomUUID();
  const dosyaAdi = guvenliDosyaAdi(metinSuz(g.dosyaAdi ?? baslik), g.bicim);
  const mime = AI_CIKTI_MIME[g.bicim];
  await c.db.query(
    `INSERT INTO ai_cikti (id, kullanici_id, firma_id, baslik, bicim, dosya_adi, mime, boyut, ozet, icerik, ucret_icerir)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, k.kullaniciId, firmaId, baslik, g.bicim, dosyaAdi, mime, g.icerik.length, ozet, g.icerik, ucret],
  );
  void eskiCiktilariTemizle(c.db, c.log);
  return { ciktiId: id, baslik, bicim: g.bicim, dosyaAdi, boyut: g.icerik.length, ozet };
}

export async function aiCiktiIndir(
  c: Ctx,
  ciktiId: string,
): Promise<{ dosyaAdi: string; mime: string; bicim: AiCiktiBicimi; icerik: Buffer }> {
  if (!z.uuid().safeParse(ciktiId).success) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Çıktı numarası geçersiz.");
  }
  const k = c.kimlik!;
  // Önce TOAST `icerik` okumadan meta + sahip + süre denetimi yapılır.
  const meta = (
    await c.db.query<{
      firma_id: string | null;
      bicim: AiCiktiBicimi;
      dosya_adi: string;
      mime: string;
      ucret_icerir: boolean;
    }>(
      `SELECT firma_id, bicim, dosya_adi, mime, ucret_icerir
       FROM ai_cikti
       WHERE id = $1 AND kullanici_id = $2 AND olusturma >= now() - interval '90 days'`,
      [ciktiId, k.kullaniciId],
    )
  ).rows[0];
  if (!meta) throw new HttpHatasi(404, "bulunamadi", "Dosya çıktısı bulunamadı veya süresi doldu.");
  const firmaId = meta.firma_id === null ? null : Number(meta.firma_id);
  if (firmaId === null && !k.tumFirmalar) {
    throw new HttpHatasi(403, "tum-firma-gerek", "Bu çıktı tüm firmaları kapsadığı için tüm firmalara yetki gerekir.");
  }
  if (firmaId !== null && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu çıktının firmasına erişim izniniz yok.", { firmaId });
  }
  if (meta.ucret_icerir && !izinVar(k, "alan.ucret")) {
    throw new HttpHatasi(403, "izin-yok", "Bu dosya ücret bilgisi içerdiği için alan.ucret izni gerekir.");
  }
  const row = (await c.db.query<{ icerik: Buffer }>("SELECT icerik FROM ai_cikti WHERE id = $1 AND kullanici_id = $2", [ciktiId, k.kullaniciId])).rows[0];
  if (!row) throw new HttpHatasi(404, "bulunamadi", "Dosya çıktısı bulunamadı.");
  return { dosyaAdi: meta.dosya_adi, mime: meta.mime, bicim: meta.bicim, icerik: row.icerik };
}
