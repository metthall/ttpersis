/** Yetki servisi: grup atamalarını veritabanından okur, saf çözücüyle etkin izni hesaplar. İzin kararı burada DEĞİL, cozucu.ts'dedir. */
import type { Sorgulayici } from "@bordro/db-pg";
import { type GrupAtama, type IzinKarari, izinleriCoz, acikIzinler } from "./cozucu.js";
import { KATALOG } from "./katalog.js";

interface AtamaSatiri { kaynak: "rol" | "kisi"; grup_kod: string; grup_ad: string; izin_kod: string | null; durum: "ver" | "yasakla" | null }

/** Kullanıcıya gelen tüm gruplar (rolünün + kişiye özel) ve her grubun belirtilen izinleri. */
export async function kullaniciAtamalari(q: Sorgulayici, kullaniciId: number): Promise<GrupAtama[]> {
  const r = await q.query<AtamaSatiri>(
    `SELECT a.kaynak, g.kod AS grup_kod, g.ad AS grup_ad, gi.izin_kod, gi.durum
       FROM (SELECT 'rol'::text AS kaynak, rg.grup_id FROM kullanici k JOIN rol_grup rg ON rg.rol_kod = k.rol_kod WHERE k.id = $1
             UNION ALL SELECT 'kisi', kg.grup_id FROM kullanici_grup kg WHERE kg.kullanici_id = $1) a
       JOIN izin_grubu g ON g.id = a.grup_id
       LEFT JOIN izin_grubu_izin gi ON gi.grup_id = g.id
      ORDER BY g.kod, gi.izin_kod`, [kullaniciId]);
  const harita = new Map<string, { kaynak: "rol" | "kisi"; grupKod: string; grupAd: string; izinler: Array<{ izin: string; durum: "ver" | "yasakla" }> }>();
  for (const s of r.rows) {
    const anahtar = `${s.kaynak}:${s.grup_kod}`;
    let a = harita.get(anahtar);
    if (!a) { a = { kaynak: s.kaynak, grupKod: s.grup_kod, grupAd: s.grup_ad, izinler: [] }; harita.set(anahtar, a); }
    if (s.izin_kod && s.durum) a.izinler.push({ izin: s.izin_kod, durum: s.durum });
  }
  return [...harita.values()];
}

/** Etkin izinler + neden. Katalogda etkin (aktif) olmayan maddeler yok sayılır. */
export async function etkinIzinleri(q: Sorgulayici, kullaniciId: number): Promise<Map<string, IzinKarari>> {
  const aktif = new Set((await q.query<{ kod: string }>("SELECT kod FROM izin WHERE aktif")).rows.map((x) => x.kod));
  const kat = KATALOG.filter((m) => aktif.has(m.kod)).map((m) => ({ kod: m.kod, gerektirir: m.gerektirir ?? null }));
  return izinleriCoz(await kullaniciAtamalari(q, kullaniciId), kat);
}

export async function acikIzinKumesi(q: Sorgulayici, kullaniciId: number): Promise<Set<string>> {
  return acikIzinler(await etkinIzinleri(q, kullaniciId));
}
