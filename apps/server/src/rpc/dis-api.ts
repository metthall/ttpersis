/** Yönetim > API ekranının kanalları (`api:*`, yalnız sunucu): aç/kapat, anahtarlar, veri grupları, günlük. Anahtarın tamamı yalnız üretildiği anda bir kez döner. */
import { islem, type Sorgulayici } from "@bordro/db-pg";
import { API_GRUPLARI, type ApiAnahtarSatiri, type ApiGunlukSatiri, type ApiOzeti, type ApiYeniAnahtar } from "@bordro/db/tipler";
import { z } from "zod";
import { anahtarUret, apiAyari, apiOkumaHavuzu } from "../api/kapi.js";
import { GRUP_KODLARI } from "../api/uclar.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";

const idT = z.number().int().positive();
const grupT = z.string().refine((g) => GRUP_KODLARI.has(g), "Veri grubu tanınmadı");
const bugun = (): string => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date());
const anahtarT = z.object({
  ad: z.string().trim().min(2, "Uygulama adını yazın").max(80),
  firmalar: z.array(idT).min(1, "En az bir firma seçin").max(1000).nullable(),
  gruplar: z.array(grupT).min(1, "En az bir veri grubu seçin").max(20),
  dakikaSiniri: z.number().int().min(1).max(600),
  bitis: z.iso.date("Son kullanım tarihini seçin"),
}).strict().superRefine((v, c) => {
  const b = bugun(), enGec = `${Number(b.slice(0, 4)) + 1}${b.slice(4)}`;
  if (v.bitis < b) c.addIssue({ code: "custom", message: "Son kullanım tarihi geçmişte olamaz" });
  if (v.bitis > enGec) c.addIssue({ code: "custom", message: "Son kullanım en çok bir yıl sonrası olabilir" });
});
function dogrula<T extends z.ZodType>(t: T, v: unknown): z.output<T> {
  const r = t.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", r.error.issues[0]?.message ?? "Geçersiz girdi");
  return r.data;
}
function kapi(c: Ctx): void {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "API yönetimi bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
}
const denet = (q: Sorgulayici, c: Ctx, olay: string, id: number, yeni: unknown, islemAdi: "EKLE" | "GÜNCELLE" = "GÜNCELLE") => denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "api_anahtar", kayitId: id, islem: islemAdi, olay, yeni, ip: c.ip });
const ayarYaz = (q: Sorgulayici, a: string, d: string) => q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [a, d]);
async function firmaDenetle(q: Sorgulayici, l: number[] | null): Promise<void> {
  if (l && (await q.query("SELECT 1 FROM firma WHERE id = ANY($1)", [l])).rowCount !== new Set(l).size) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen firmalardan biri bulunamadı");
}
const bulunamadi = () => new HttpHatasi(409, "degismis", "Anahtar bulunamadı ya da iptal edilmiş; sayfayı yenileyin");

export const disApiKanallari = {
  async ozet(c: Ctx): Promise<ApiOzeti> {
    kapi(c);
    const ayar = await apiAyari(c.db);
    const say = (await c.db.query<{ istek: number; hata: number; engel: number }>(
      `SELECT COUNT(*) AS istek, COUNT(*) FILTER (WHERE kod >= 500) AS hata, COUNT(*) FILTER (WHERE kod IN (401, 403, 429)) AS engel FROM api_gunluk WHERE zaman > now() - interval '24 hours'`)).rows[0]!;
    const anahtarlar = (await c.db.query<ApiAnahtarSatiri>(
      `SELECT a.id, a.ad, a.onek, a.firmalar, a.gruplar, a.dakika_siniri AS "dakikaSiniri", to_char(a.bitis, 'YYYY-MM-DD') AS bitis, a.olusturan,
              CASE WHEN a.iptal_zamani IS NOT NULL THEN 'IPTAL' WHEN a.bitis < b.gun THEN 'BITTI' WHEN a.bitis < b.gun + 14 THEN 'BITIYOR' ELSE 'ETKIN' END AS durum,
              (SELECT MAX(zaman) FROM api_gunluk g WHERE g.anahtar_id = a.id) AS "sonIstek"
         FROM api_anahtar a CROSS JOIN (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS gun) b
        ORDER BY (a.iptal_zamani IS NOT NULL OR a.bitis < b.gun), a.id DESC`)).rows;
    return {
      acik: ayar.acik, baglanti: apiOkumaHavuzu(c.db).tur, https: c.https, son24: say,
      gruplar: API_GRUPLARI.map((g) => ({ ...g, acik: !ayar.kapaliGruplar.includes(g.kod) })),
      anahtarlar: anahtarlar.map((a) => ({ ...a, firmalar: a.firmalar?.map(Number) ?? null })),
    };
  },
  async ac(c: Ctx, a: unknown[]): Promise<void> {
    kapi(c);
    const [acik] = dogrula(z.tuple([z.boolean()]), a);
    if (acik && apiOkumaHavuzu(c.db).tur === "yok") throw new HttpHatasi(409, "okuma-rolu-yok", "API açılamaz: salt okunur veritabanı bağlantısı kurulu değil. Sunucu bilgisayarında database-kur.cmd dosyasını bir kez çalıştırın.");
    await islem(c.db, async (q) => { await ayarYaz(q, "api.acik", acik ? "1" : "0"); await denet(q, c, acik ? "API_ACILDI" : "API_KAPATILDI", 0, { acik }); });
  },
  async grupAc(c: Ctx, a: unknown[]): Promise<void> {
    kapi(c);
    const [grup, acik] = dogrula(z.tuple([grupT, z.boolean()]), a);
    await islem(c.db, async (q) => {
      await q.query("SELECT pg_advisory_xact_lock(hashtext('api.kapali_gruplar'))");
      if (grup === "bordro") await ayarYaz(q, "api.bordro_acik", acik ? "1" : "0");
      else {
        const l = (await apiAyari(q)).kapaliGruplar.filter((g) => g !== grup && g !== "bordro");
        await ayarYaz(q, "api.kapali_gruplar", JSON.stringify(acik ? l : [...l, grup]));
      }
      await denet(q, c, "API_GRUBU", 0, { grup, acik });
    });
  },
  async anahtarEkle(c: Ctx, a: unknown[]): Promise<ApiYeniAnahtar> {
    kapi(c);
    const [g] = dogrula(z.tuple([anahtarT]), a), y = anahtarUret();
    return islem(c.db, async (q) => {
      await firmaDenetle(q, g.firmalar);
      const id = (await q.query<{ id: number }>("INSERT INTO api_anahtar (ad, onek, ozet, firmalar, gruplar, dakika_siniri, bitis, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [g.ad, y.onek, y.ozet, g.firmalar, g.gruplar, g.dakikaSiniri, g.bitis, c.kimlik!.kullaniciAdi])).rows[0]!.id;
      await denet(q, c, "API_ANAHTAR_EKLENDI", id, g, "EKLE");
      return { id, anahtar: y.anahtar };
    });
  },
  async anahtarGuncelle(c: Ctx, a: unknown[]): Promise<void> {
    kapi(c);
    const [id, g] = dogrula(z.tuple([idT, anahtarT]), a);
    await islem(c.db, async (q) => {
      await firmaDenetle(q, g.firmalar);
      const r = await q.query("UPDATE api_anahtar SET ad = $2, firmalar = $3, gruplar = $4, dakika_siniri = $5, bitis = $6 WHERE id = $1 AND iptal_zamani IS NULL", [id, g.ad, g.firmalar, g.gruplar, g.dakikaSiniri, g.bitis]);
      if (!r.rowCount) throw bulunamadi();
      await denet(q, c, "API_ANAHTAR_DEGISTI", id, g);
    });
  },
  /** Yeni anahtar üretir; eskisi o anda geçersiz olur. */
  async anahtarYenile(c: Ctx, a: unknown[]): Promise<ApiYeniAnahtar> {
    kapi(c);
    const [id] = dogrula(z.tuple([idT]), a), y = anahtarUret();
    await islem(c.db, async (q) => {
      if (!(await q.query("UPDATE api_anahtar SET onek = $2, ozet = $3 WHERE id = $1 AND iptal_zamani IS NULL", [id, y.onek, y.ozet])).rowCount) throw bulunamadi();
      await denet(q, c, "API_ANAHTAR_YENILENDI", id, { onek: y.onek });
    });
    return { id, anahtar: y.anahtar };
  },
  async anahtarIptal(c: Ctx, a: unknown[]): Promise<void> {
    kapi(c);
    const [id] = dogrula(z.tuple([idT]), a);
    await islem(c.db, async (q) => {
      if (!(await q.query("UPDATE api_anahtar SET iptal_zamani = now() WHERE id = $1 AND iptal_zamani IS NULL", [id])).rowCount) throw bulunamadi();
      await denet(q, c, "API_ANAHTAR_IPTAL", id, {});
    });
  },
  async gunluk(c: Ctx, a: unknown[]): Promise<ApiGunlukSatiri[]> {
    kapi(c);
    const [anahtarId, yalnizHata] = dogrula(z.tuple([idT.nullable(), z.boolean()]), a);
    return (await c.db.query<ApiGunlukSatiri>(
      `SELECT g.id, g.zaman, a.ad AS uygulama, g.uc, f.unvan AS firma, g.kayit, g.kod, g.ms FROM api_gunluk g LEFT JOIN api_anahtar a ON a.id = g.anahtar_id LEFT JOIN firma f ON f.id = g.firma_id
        WHERE ($1::bigint IS NULL OR g.anahtar_id = $1) AND (NOT $2 OR g.kod >= 400) ORDER BY g.id DESC LIMIT 200`, [anahtarId, yalnizHata])).rows;
  },
};
