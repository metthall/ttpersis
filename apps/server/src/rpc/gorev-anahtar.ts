/**
 * Görev adı eşleştirmesi. Kartta görev ya Organizasyon'daki görevden ya da serbest metinden gelir; kademe, basamak ve kritik görev bu adla eşleşir.
 * Anahtarı her yerde veritabanı üretir (Türkçe büyük harf, tek boşluk), istemci hesaplamaz.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import { HttpHatasi } from "../kimlik.js";

export const anahtarSql = (ifade: string): string => `NULLIF(btrim(regexp_replace(upper(${ifade} COLLATE "tr-TR-x-icu"), '\\s+', ' ', 'g')), '')`;
/** `p` personel, `g` org_gorev (LEFT JOIN) takma adlarıyla */
export const GOREV_ADI = "COALESCE(g.ad, p.gorev)";
export const GOREV_ANAHTARI = anahtarSql(GOREV_ADI);

/** Kullanıcının seçtiği görev adını doğrular: çalışanların ya da organizasyonun görevlerinden biri olmalı. */
export async function gorevBul(q: Sorgulayici, ad: string): Promise<{ anahtar: string; ad: string }> {
  const r = (await q.query<{ anahtar: string; ad: string }>(
    `SELECT a.anahtar, btrim(x.ad) AS ad FROM (SELECT ${anahtarSql("$1::text")} AS anahtar) a
       JOIN (SELECT ad FROM org_gorev UNION ALL SELECT gorev FROM personel WHERE gorev IS NOT NULL) x ON ${anahtarSql("x.ad")} = a.anahtar LIMIT 1`, [ad])).rows[0];
  if (!r) throw new HttpHatasi(422, "gorev-yok", `Görev bulunamadı: ${ad}`);
  return r;
}
/** Bugün çalışanların görevleri, kişi sayılarıyla ($1: izinli firmalar ya da NULL), organizasyondaki boş görevlerle birlikte. */
export const GOREVLER_SQL = `
  SELECT t.anahtar, min(t.ad) AS ad, sum(t.kisi)::int AS kisi FROM (
    SELECT ${GOREV_ANAHTARI} AS anahtar, min(btrim(${GOREV_ADI})) AS ad, count(*) AS kisi FROM personel p LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
     WHERE (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[])) GROUP BY 1
    UNION ALL SELECT ${anahtarSql("o.ad")}, min(btrim(o.ad)), 0 FROM org_gorev o WHERE $1::bigint[] IS NULL OR o.firma_id = ANY($1::bigint[]) GROUP BY 1
  ) t WHERE t.anahtar IS NOT NULL GROUP BY t.anahtar`;
export const bugun = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
/** Tarihte geçerli bant; `p` personel. Net ücrete net, brüt ücrete brüt bant. */
export const bantSql = (takma: string, kademe: string, tarihIfadesi: string): string => `LEFT JOIN LATERAL (
    SELECT b.alt_kurus, b.orta_kurus, b.ust_kurus FROM ucret_bandi b WHERE b.kademe_id = ${kademe} AND b.tahakkuk_sekli = p.tahakkuk_sekli AND b.yururluk <= ${tarihIfadesi} ORDER BY b.yururluk DESC LIMIT 1) ${takma} ON TRUE`;
/**
 * Kişinin notu; `p` personel. Nakilde yeni kart açılır, not eski kartta kalır: aynı kişinin (`kisi_id`) öteki kartlarına da bakılır, aynı yılda kendi kartı önceliklidir.
 * `kosul`, performans_notu için `x` takma adını kullanır.
 */
export const notSql = (takma: string, kosul: string): string => `LEFT JOIN LATERAL (
    SELECT x.harf, x.yil, x.not_aciklamasi, xp.firma_id FROM performans_notu x JOIN personel xp ON xp.id = x.personel_id
     WHERE (xp.id = p.id OR xp.kisi_id = p.kisi_id) AND ${kosul} ORDER BY x.yil DESC, (xp.id = p.id) DESC, xp.ise_giris DESC, xp.id DESC LIMIT 1) ${takma} ON TRUE`;

/**
 * Organizasyon'da görev adı değişince kademe, basamak ve kritik görev bağını yeni ada taşır.
 * Eski adı başka görev ya da çalışan hâlâ kullanıyorsa eski bağ da kalır; yeni adın kendi bağı varsa o korunur.
 * Kritik görev firmaya aittir: o firmada eski adı kullanan kalmadıysa taşınır.
 */
export async function gorevAdiTasi(q: Sorgulayici, eskiAd: string, yeniAd: string, firmaId: number | null): Promise<{ kademe: number; basamak: number; kritikGorev: number; normGorev: number } | null> {
  const a = (await q.query<{ eski: string | null; yeni: string | null }>(`SELECT ${anahtarSql("$1::text")} AS eski, ${anahtarSql("$2::text")} AS yeni`, [eskiAd, yeniAd])).rows[0]!;
  if (!a.eski || !a.yeni || a.eski === a.yeni) return null;
  const calisan = `SELECT 1 FROM personel p LEFT JOIN org_gorev g ON g.id = p.org_gorev_id WHERE (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND ${GOREV_ANAHTARI} = $1`;
  const kademe = (await q.query("INSERT INTO gorev_kademesi (gorev_anahtar, gorev_ad, kademe_id) SELECT $2, $3, kademe_id FROM gorev_kademesi WHERE gorev_anahtar = $1 ON CONFLICT DO NOTHING", [a.eski, a.yeni, yeniAd])).rowCount ?? 0;
  const basamak = (await q.query(
    `INSERT INTO kariyer_adimi (kaynak_anahtar, kaynak_ad, hedef_anahtar, hedef_ad, min_ay, min_harf, sart)
     SELECT * FROM (SELECT CASE WHEN kaynak_anahtar = $1 THEN $2 ELSE kaynak_anahtar END AS k, CASE WHEN kaynak_anahtar = $1 THEN $3 ELSE kaynak_ad END,
                           CASE WHEN hedef_anahtar = $1 THEN $2 ELSE hedef_anahtar END AS h, CASE WHEN hedef_anahtar = $1 THEN $3 ELSE hedef_ad END, min_ay, min_harf, sart
                      FROM kariyer_adimi WHERE $1 IN (kaynak_anahtar, hedef_anahtar)) t WHERE t.k <> t.h ON CONFLICT DO NOTHING`, [a.eski, a.yeni, yeniAd])).rowCount ?? 0;
  const kritikGorev = (await q.query(
    `UPDATE kritik_gorev kg SET gorev_anahtar = $3, gorev_ad = $4 WHERE kg.gorev_anahtar = $1 AND ($5::bigint IS NULL OR kg.firma_id = $5)
        AND NOT EXISTS (${calisan} AND p.firma_id = kg.firma_id)
        AND NOT EXISTS (SELECT 1 FROM org_gorev o WHERE ${anahtarSql("o.ad")} = $1 AND (o.firma_id IS NULL OR o.firma_id = kg.firma_id))
        AND NOT EXISTS (SELECT 1 FROM kritik_gorev z WHERE z.firma_id = kg.firma_id AND COALESCE(z.lokasyon_id, 0) = COALESCE(kg.lokasyon_id, 0) AND z.gorev_anahtar = $3)`, [a.eski, bugun(), a.yeni, yeniAd, firmaId])).rowCount ?? 0;
  const normGorev = (await q.query(
    `UPDATE norm_kadro_gorev_hedef gh SET gorev_anahtar = $3, gorev_ad = left(btrim($4), 120)
      WHERE gh.gorev_anahtar = $1
        AND ($5::bigint IS NULL OR EXISTS (SELECT 1 FROM lokasyon l WHERE l.id = gh.lokasyon_id AND l.firma_id = $5))
        AND NOT EXISTS (${calisan} AND p.firma_id = (SELECT l2.firma_id FROM lokasyon l2 WHERE l2.id = gh.lokasyon_id))
        AND NOT EXISTS (SELECT 1 FROM org_gorev o WHERE ${anahtarSql("o.ad")} = $1 AND (o.firma_id IS NULL OR o.firma_id = (SELECT l3.firma_id FROM lokasyon l3 WHERE l3.id = gh.lokasyon_id)))
        AND NOT EXISTS (SELECT 1 FROM norm_kadro_gorev_hedef z WHERE z.lokasyon_id = gh.lokasyon_id AND z.yil = gh.yil AND z.ay = gh.ay AND z.gorev_anahtar = $3)`,
    [a.eski, bugun(), a.yeni, yeniAd, firmaId],
  )).rowCount ?? 0;
  if (!(await q.query(`SELECT 1 FROM org_gorev o WHERE ${anahtarSql("o.ad")} = $1 UNION ALL ${calisan} LIMIT 1`, [a.eski, bugun()])).rowCount) {
    await q.query("DELETE FROM gorev_kademesi WHERE gorev_anahtar = $1", [a.eski]);
    await q.query("DELETE FROM kariyer_adimi WHERE $1 IN (kaynak_anahtar, hedef_anahtar)", [a.eski]);
  }
  return kademe || basamak || kritikGorev || normGorev ? { kademe, basamak, kritikGorev, normGorev } : null;
}
