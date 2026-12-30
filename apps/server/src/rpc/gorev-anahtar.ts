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
