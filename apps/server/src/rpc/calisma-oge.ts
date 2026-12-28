/**
 * Çalışma alanı genel öğeleri (`alan:oge*`): evrak takibi, aday panosu, toplantı notu, akış şeması, sunum.
 * Tek tablo (`calisma_oge`), türe özgü içerik `veri` JSONB'de ve türe göre doğrulanır. Okuma GORUNTULE, yazma DUZENLE üyeye (alanKapisi).
 * Kayıtta sürüm denetimi: beklenen sürüm uymazsa 409 (başkasının işi sessizce ezilmez). Ücret/TC/IBAN alanı yoktur; kullanım kuralı ekranda yazar.
 */
import { type Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const GUN = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const metin = (n: number) => z.string().max(n);

export const OGE_TURLERI = ["EVRAK", "ADAY", "TOPLANTI", "SEMA", "SUNUM"] as const;
export type OgeTuru = (typeof OGE_TURLERI)[number];
export const OGE_DURUMLARI: Partial<Record<OgeTuru, readonly string[]>> = {
  EVRAK: ["BEKLIYOR", "ISTENDI", "GELDI", "TAMAM", "IPTAL"],
  ADAY: ["BASVURU", "GORUSME", "TEKLIF", "ISE_ALINDI", "RED"],
};

/** Türe göre `veri` şeması. Sınırlar tek istek (1 MB) ve makul belge boyutu içindir. */
const VERI: Record<OgeTuru, z.ZodType<unknown>> = {
  EVRAK: z.object({ taraf: metin(200).default(""), tur: metin(80).default(""), referans: metin(80).default(""), not: metin(2000).default("") }),
  ADAY: z.object({ pozisyon: metin(120).default(""), kaynak: metin(120).default(""), iletisim: metin(200).default(""), puan: z.number().int().min(0).max(5).default(0), not: metin(4000).default("") }),
  TOPLANTI: z.object({
    katilimcilar: metin(1000).default(""), gundem: metin(8000).default(""), notlar: metin(20000).default(""),
    eylemler: z.array(z.object({ metin: metin(300), sorumlu: metin(100).default(""), tarih: GUN.nullable().default(null), gorevId: id.nullable().default(null) })).max(100).default([]),
  }),
  SEMA: z.object({
    dugumler: z.array(z.object({ id: z.string().max(20), x: z.number(), y: z.number(), tip: z.enum(["islem", "karar", "baslangic"]), metin: metin(200) })).max(300),
    oklar: z.array(z.object({ id: z.string().max(20), k: z.string().max(20), h: z.string().max(20), etiket: metin(60).default("") })).max(600),
  }),
  SUNUM: z.object({ slaytlar: z.array(z.object({ baslik: metin(200), icerik: metin(4000).default("") })).max(100) }),
};

export interface OgeOzet { id: number; tur: OgeTuru; baslik: string; durum: string | null; tarih: string | null; veri: unknown; surum: number; yazan: string | null; guncelleme: string }
const donus = (r: any): OgeOzet => ({ id: Number(r.id), tur: r.tur, baslik: r.baslik, durum: r.durum, tarih: r.tarih, veri: r.veri, surum: r.surum, yazan: r.yazan ?? null, guncelleme: new Date(r.guncelleme).toISOString() });

export const ogeKanallari = {
  async ogeListe(db: Havuz, k: Kimlik, a: unknown[]): Promise<OgeOzet[]> {
    const g = dogrula(z.object({ alanId: id, tur: z.enum(OGE_TURLERI) }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const r = await db.query(
      `SELECT o.id, o.tur, o.baslik, o.durum, o.tarih, o.veri, o.surum, o.guncelleme, u.ad_soyad AS yazan
         FROM calisma_oge o LEFT JOIN kullanici u ON u.id = o.olusturan_id
        WHERE o.alan_id = $1 AND o.tur = $2 ORDER BY o.tarih NULLS LAST, o.id DESC`, [g.alanId, g.tur]);
    return r.rows.map(donus);
  },

  async ogeKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ id: number; surum: number }> {
    const g = dogrula(z.object({
      alanId: id, id: id.optional(), tur: z.enum(OGE_TURLERI), baslik: z.string().trim().min(1).max(200),
      durum: z.string().max(20).nullable().optional(), tarih: GUN.nullable().optional(), veri: z.unknown(), surum: z.number().int().positive().optional(),
    }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    const veri = dogrula(VERI[g.tur], g.veri ?? {});
    const izinli = OGE_DURUMLARI[g.tur];
    if (izinli && g.durum && !izinli.includes(g.durum)) throw hata422(`Geçersiz durum: ${g.durum}`);
    if (izinli && !g.durum && !g.id) g.durum = izinli[0];
    if (JSON.stringify(veri).length > 600_000) throw new HttpHatasi(413, "cok-buyuk", "Öğe çok büyük");
    if (!g.id) {
      const r = await db.query(
        `INSERT INTO calisma_oge (alan_id, tur, baslik, durum, tarih, veri, olusturan_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [g.alanId, g.tur, g.baslik, g.durum ?? null, g.tarih ?? null, JSON.stringify(veri), k.kullaniciId]);
      const yeni = Number(r.rows[0].id);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_oge", kayitId: yeni, islem: "EKLE", yeni: { tur: g.tur, baslik: g.baslik }, ip });
      return { id: yeni, surum: 1 };
    }
    if (!g.surum) throw hata422("Güncellemede beklenen sürüm (surum) gerekli");
    const var_ = (await db.query("SELECT 1 FROM calisma_oge WHERE id = $1 AND alan_id = $2 AND tur = $3", [g.id, g.alanId, g.tur])).rows[0];
    if (!var_) throw new HttpHatasi(404, "bulunamadi", "Öğe bulunamadı");
    const r = await db.query(
      `UPDATE calisma_oge SET baslik = $5, durum = $6, tarih = $7, veri = $8, surum = surum + 1, guncelleme = now()
        WHERE id = $1 AND alan_id = $2 AND tur = $3 AND surum = $4 RETURNING surum`,
      [g.id, g.alanId, g.tur, g.surum, g.baslik, g.durum ?? null, g.tarih ?? null, JSON.stringify(veri)]);
    if (!r.rows[0]) throw new HttpHatasi(409, "surum-cakismasi", "Bu öğe siz açtıktan sonra başka biri tarafından değiştirildi; yenileyip son hâliyle devam edin");
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_oge", kayitId: g.id, islem: "GÜNCELLE", yeni: { tur: g.tur }, ip });
    return { id: g.id, surum: r.rows[0].surum };
  },

  async ogeSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    const r = await db.query("DELETE FROM calisma_oge WHERE id = $1 AND alan_id = $2 RETURNING tur, baslik", [g.id, g.alanId]);
    if (!r.rows[0]) throw new HttpHatasi(404, "bulunamadi", "Öğe bulunamadı");
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_oge", kayitId: g.id, islem: "SİL", eski: { tur: r.rows[0].tur, baslik: r.rows[0].baslik }, ip });
  },
};
