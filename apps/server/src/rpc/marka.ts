/**
 * Firma marka kiti (packages/db/src/marka.ts ile aynı kurallar): logo (PNG/JPEG, en çok 1 MB), vurgu rengi (#RRGGBB), altbilgi (≤400 karakter).
 * Kanallar: `marka:getir` (logo data URL), `marka:kaydet`, `marka:logoKaydet` (tarayıcı logoyu `/api/yukle?amac=logo` ile yükler, kanala `yukleme:<kimlik>` verir),
 * `marka:logoSil`. Antet kullananlar: rapor PDF'i (`rapor-cikti.ts`) ve Word belgeleri (`belge.ts`, `firma.logo` / `firma.alt_bilgi`).
 * Denetim izine logo içeriği yazılmaz (tür ve bayt sayısı).
 */
import { readFile } from "node:fs/promises";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

export const LOGO_AZAMI = 1024 * 1024;
export const ALT_BILGI_AZAMI = 400;

export interface Marka { renk: string | null; altBilgi: string | null; logo: Buffer | null; logoTuru: "png" | "jpeg" | null }

export async function markaYukle(q: Sorgulayici, firmaId: number): Promise<Marka> {
  const r = (await q.query<{ renk: string | null; alt_bilgi: string | null; logo: Buffer | null; logo_turu: "png" | "jpeg" | null }>(
    "SELECT renk, alt_bilgi, logo, logo_turu FROM firma_marka WHERE firma_id = $1", [firmaId])).rows[0];
  return { renk: r?.renk ?? null, altBilgi: r?.alt_bilgi ?? null, logo: r?.logo ?? null, logoTuru: r?.logo_turu ?? null };
}

export function logoTuru(b: Uint8Array): "png" | "jpeg" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  return null;
}

const idT = z.number().int().positive();
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const ozet = (m: Marka) => ({ renk: m.renk, alt_bilgi: m.altBilgi, logo: m.logo ? `${m.logoTuru}, ${m.logo.length} bayt` : null });

async function yaz(c: Ctx, firmaId: number, degistir: (m: Marka) => Marka): Promise<void> {
  const k = c.kimlik!;
  await islem(c.db as Havuz, async (q) => {
    if (!(await q.query("SELECT 1 FROM firma WHERE id = $1", [firmaId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    const varMi = !!(await q.query("SELECT 1 FROM firma_marka WHERE firma_id = $1 FOR UPDATE", [firmaId])).rowCount;
    const eski = await markaYukle(q, firmaId);
    const yeni = degistir(eski);
    await q.query(
      `INSERT INTO firma_marka (firma_id, renk, alt_bilgi, logo, logo_turu) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (firma_id) DO UPDATE SET renk = $2, alt_bilgi = $3, logo = $4, logo_turu = $5, guncelleme = now()`,
      [firmaId, yeni.renk, yeni.altBilgi, yeni.logo, yeni.logoTuru]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "firma_marka", kayitId: firmaId, islem: varMi ? "GÜNCELLE" : "EKLE", eski: varMi ? ozet(eski) : undefined, yeni: ozet(yeni), ip: c.ip });
  });
}

export const markaKanallari = {
  async getir(c: Ctx, a: unknown[]) {
    const [firmaId] = dogrula(z.tuple([idT]), a);
    firmaKapisi(c.kimlik!, firmaId);
    const m = await markaYukle(c.db, firmaId);
    return { renk: m.renk, altBilgi: m.altBilgi, logo: m.logo && m.logoTuru ? `data:image/${m.logoTuru};base64,${m.logo.toString("base64")}` : null };
  },
  async kaydet(c: Ctx, a: unknown[]): Promise<void> {
    const [firmaId, ayar] = dogrula(z.tuple([idT, z.object({ renk: z.string().nullish(), altBilgi: z.string().nullish() })]), a);
    firmaKapisi(c.kimlik!, firmaId);
    const renk = ayar.renk?.trim() || null;
    if (renk && !/^#[0-9a-fA-F]{6}$/.test(renk)) throw hata422("Renk #RRGGBB biçiminde olmalı");
    const alt = ayar.altBilgi?.replace(/\r\n/g, "\n").trim() || null;
    if (alt && alt.length > ALT_BILGI_AZAMI) throw hata422(`Altbilgi en çok ${ALT_BILGI_AZAMI} karakter olabilir`);
    await yaz(c, firmaId, (m) => ({ ...m, renk: renk?.toUpperCase() ?? null, altBilgi: alt }));
  },
  async logoKaydet(c: Ctx, a: unknown[]): Promise<boolean> {
    const [firmaId, yol] = dogrula(z.tuple([idT, z.string()]), a);
    firmaKapisi(c.kimlik!, firmaId);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "logo");
    let icerik: Buffer;
    try { icerik = await readFile(g.yol); } finally { await g.bitir(); }
    if (icerik.length > LOGO_AZAMI) throw hata422("Logo en çok 1 MB olabilir");
    const tur = logoTuru(icerik);
    if (!tur) throw hata422("Logo PNG ya da JPEG olmalı");
    await yaz(c, firmaId, (m) => ({ ...m, logo: icerik, logoTuru: tur }));
    return true;
  },
  async logoSil(c: Ctx, a: unknown[]): Promise<void> {
    const [firmaId] = dogrula(z.tuple([idT]), a);
    firmaKapisi(c.kimlik!, firmaId);
    await yaz(c, firmaId, (m) => ({ ...m, logo: null, logoTuru: null }));
  },
};
