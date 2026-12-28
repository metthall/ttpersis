/** Ana Sayfa ay özeti (`ozet:ana`): firma bazında puantaj/bordro durumu; yalnız erişilebilir firmalar. SQLite `anaOzet` ile aynı sonuç. */
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";

const sema = z.tuple([z.number().int().min(2000).max(2100), z.number().int().min(1).max(12)]);
const ayrintiSema = z.tuple([z.number().int().min(2000).max(2100), z.number().int().min(1).max(12), z.number().int().positive().nullable().optional()]);

function sonGunTarihi(yil: number, ay: number): string {
  return new Date(Date.UTC(yil, ay, 0)).toISOString().slice(0, 10);
}

function son6Ay(yil: number, ay: number): Array<{ yil: number; ay: number }> {
  const sonuc: Array<{ yil: number; ay: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const t = yil * 12 + ay - 1 - i;
    sonuc.push({ yil: Math.floor(t / 12), ay: (t % 12) + 1 });
  }
  return sonuc;
}

export async function anaOzet(db: Havuz, k: Kimlik, a: unknown[]) {
  if (!izinVar(k, "firma.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (firma.oku)");
  const g = sema.safeParse(a);
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz girdi: yıl/ay");
  const [yil, ay] = g.data;
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  const bas = `${donem}-01`;
  const ayda = `p.firma_id = f.id AND ((p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date))
    OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= $2::date AND g.isten_cikis >= $1::date))`;
  // $1=ay başı $2=ay sonu $3=yıl $4=ay $5=dönem
  const sonGun = new Date(Date.UTC(yil, ay, 0)).toISOString().slice(0, 10);
  const r = await db.query(
    `SELECT f.id AS "firmaId", f.kod, f.unvan,
       (SELECT count(*)::int FROM sube s WHERE s.firma_id = f.id) AS sube,
       (SELECT count(*)::int FROM personel p WHERE ${ayda}) AS kisi,
       (SELECT count(DISTINCT b.personel_id)::int FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = $3 AND d.ay = $4 AND d.puantaj_no = 1) AS kayitli,
       (SELECT count(*)::int FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = $3 AND d.ay = $4 AND d.puantaj_no = 1) AS "donemSayisi",
       (SELECT count(*)::int FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = $3 AND d.ay = $4 AND d.puantaj_no = 1 AND d.durum = 'KİLİTLİ') AS "kilitliDonem",
       (SELECT count(*)::int FROM personel p WHERE p.firma_id = f.id AND p.ise_giris BETWEEN $1::date AND $2::date) AS giris,
       (SELECT count(*)::int FROM personel p WHERE p.firma_id = f.id AND p.isten_cikis BETWEEN $1::date AND $2::date) AS cikis,
       (SELECT count(*)::int FROM personel p WHERE p.firma_id = f.id AND p.isten_cikis IS NULL AND COALESCE(p.iban, '') = '') AS "ibanEksik",
       (SELECT count(*)::int FROM personel_izni i JOIN personel p ON p.id = i.personel_id WHERE p.firma_id = f.id AND i.baslangic <= $2::date AND i.bitis >= $1::date) AS izin,
       (SELECT count(*)::int FROM avans v JOIN personel p ON p.id = v.personel_id WHERE p.firma_id = f.id AND v.kesinti_donemi = $5) AS avans
     FROM firma f ORDER BY f.kod`, [bas, sonGun, yil, ay, donem]);
  const firmalar = (r.rows as Array<Record<string, unknown>>)
    .filter((x) => k.tumFirmalar || firmaErisimi(k, Number(x.firmaId)))
    .map(({ donemSayisi, kilitliDonem, ...s }) => ({
      ...s,
      durum: donemSayisi && kilitliDonem === donemSayisi ? "KİLİTLİ" : kilitliDonem ? "KISMİ" : s.kayitli ? "TASLAK" : "BAŞLANMADI",
    }));
  return { yil, ay, firmalar };
}

export async function anaOzetAyrinti(db: Havuz, k: Kimlik, a: unknown[]) {
  if (!izinVar(k, "firma.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (firma.oku)");
  const g = ayrintiSema.safeParse(a);
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz girdi: yıl/ay/firmaId");
  const [yil, ay, hamFirmaId] = g.data;
  const firmaId = hamFirmaId ?? null;
  if (firmaId !== null && !k.tumFirmalar && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "izin-yok", "Bu firmaya erişim izniniz yok");
  }

  let firmaIds: number[];
  if (firmaId !== null) {
    firmaIds = [firmaId];
  } else {
    const fr = await db.query<{ id: number }>("SELECT id::int AS id FROM firma");
    firmaIds = fr.rows.map((r) => r.id).filter((id) => k.tumFirmalar || firmaErisimi(k, id));
  }

  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  const bas = `${donem}-01`;
  const son = sonGunTarihi(yil, ay);
  const ucretGor = izinVar(k, "alan.ucret") && izinVar(k, "bordro.oku");
  const personelGor = izinVar(k, "personel.oku");

  if (!firmaIds.length) {
    return {
      yil, ay, firmaId,
      maliyet: ucretGor ? { brutToplamKurus: 0, netOdenecekKurus: 0, kayitSayisi: 0 } : null,
      trend: son6Ay(yil, ay).map((t) => ({ ...t, kisi: 0, brutToplamKurus: ucretGor ? 0 : null, netOdenecekKurus: ucretGor ? 0 : null })),
      subeler: [],
      hareketler: { girisler: [], cikislar: [], izinler: [] },
    };
  }

  const maliyet = ucretGor
    ? (await db.query<{ brut: number; net: number; kayit: number }>(
        `SELECT COALESCE(SUM(b.brut_toplam_kurus), 0)::double precision AS brut,
                COALESCE(SUM(b.net_odenecek_kurus), 0)::double precision AS net,
                COUNT(*)::int AS kayit
         FROM bordro_satiri b
         JOIN bordro_donemi d ON d.id = b.donem_id
         JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`,
        [firmaIds, yil, ay],
      )).rows[0]
    : null;

  const aylar6 = son6Ay(yil, ay);
  const trend = await Promise.all(aylar6.map(async (t) => {
    const tDonem = `${t.yil}-${String(t.ay).padStart(2, "0")}`;
    const tBas = `${tDonem}-01`;
    const tSon = sonGunTarihi(t.yil, t.ay);
    const kisiR = await db.query<{ kisi: number }>(
      `SELECT COUNT(*)::int AS kisi FROM personel p
       WHERE p.firma_id = ANY($1::bigint[])
         AND ((p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date))
           OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= $3::date AND g.isten_cikis >= $2::date))`,
      [firmaIds, tBas, tSon],
    );
    let brut: number | null = null;
    let net: number | null = null;
    if (ucretGor) {
      const tR = await db.query<{ brut: number; net: number }>(
        `SELECT COALESCE(SUM(b.brut_toplam_kurus), 0)::double precision AS brut,
                COALESCE(SUM(b.net_odenecek_kurus), 0)::double precision AS net
         FROM bordro_satiri b
         JOIN bordro_donemi d ON d.id = b.donem_id
         JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`,
        [firmaIds, t.yil, t.ay],
      );
      brut = Number(tR.rows[0]?.brut ?? 0);
      net = Number(tR.rows[0]?.net ?? 0);
    }
    return { yil: t.yil, ay: t.ay, kisi: kisiR.rows[0]?.kisi ?? 0, brutToplamKurus: brut, netOdenecekKurus: net };
  }));

  const subeler = firmaId !== null
    ? (await db.query<{ subeId: number; kod: string; ad: string; kisi: number; kayitli: number; donemDurum: string | null }>(
        `SELECT s.id::int AS "subeId", s.kod, s.ad,
           (SELECT COUNT(*)::int FROM personel p WHERE p.sube_id = s.id AND ((p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date))
             OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= $3::date AND g.isten_cikis >= $2::date))) AS kisi,
           (SELECT COUNT(DISTINCT b.personel_id)::int FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
             WHERE d.sube_id = s.id AND d.yil = $4 AND d.ay = $5 AND d.puantaj_no = 1) AS kayitli,
           (SELECT d.durum FROM bordro_donemi d WHERE d.sube_id = s.id AND d.yil = $4 AND d.ay = $5 AND d.puantaj_no = 1 LIMIT 1) AS "donemDurum"
         FROM sube s WHERE s.firma_id = $1 ORDER BY s.kod`,
        [firmaId, bas, son, yil, ay],
      )).rows.map(({ donemDurum, ...s }) => ({
        ...s,
        durum: donemDurum === "KİLİTLİ" ? "KİLİTLİ" as const : s.kayitli > 0 ? "TASLAK" as const : "BAŞLANMADI" as const,
      }))
    : [];

  const [girisler, cikislar, izinler] = personelGor
    ? await Promise.all([
        db.query<{ id: number; adSoyad: string; firmaKisa: string; subeAd: string; tarih: string }>(
          `SELECT p.id::int AS id, (p.ad || ' ' || p.soyad) AS "adSoyad", f.kod AS "firmaKisa", COALESCE(s.ad, '') AS "subeAd", p.ise_giris::text AS tarih
           FROM personel p
           JOIN firma f ON f.id = p.firma_id
           LEFT JOIN sube s ON s.id = p.sube_id
           WHERE p.firma_id = ANY($1::bigint[]) AND p.ise_giris BETWEEN $2::date AND $3::date
           ORDER BY p.ise_giris DESC, p.id DESC LIMIT 10`,
          [firmaIds, bas, son],
        ).then((r) => r.rows),
        db.query<{ id: number; adSoyad: string; firmaKisa: string; subeAd: string; tarih: string }>(
          `SELECT p.id::int AS id, (p.ad || ' ' || p.soyad) AS "adSoyad", f.kod AS "firmaKisa", COALESCE(s.ad, '') AS "subeAd", p.isten_cikis::text AS tarih
           FROM personel p
           JOIN firma f ON f.id = p.firma_id
           LEFT JOIN sube s ON s.id = p.sube_id
           WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis BETWEEN $2::date AND $3::date
           ORDER BY p.isten_cikis DESC, p.id DESC LIMIT 10`,
          [firmaIds, bas, son],
        ).then((r) => r.rows),
        db.query<{ id: number; adSoyad: string; firmaKisa: string; tur: string; baslangic: string; bitis: string; gun: number }>(
          `SELECT i.id::int AS id, (p.ad || ' ' || p.soyad) AS "adSoyad", f.kod AS "firmaKisa", i.tur, i.baslangic::text AS baslangic, i.bitis::text AS bitis, i.gun::double precision AS gun
           FROM personel_izni i
           JOIN personel p ON p.id = i.personel_id
           JOIN firma f ON f.id = p.firma_id
           WHERE p.firma_id = ANY($1::bigint[]) AND i.baslangic <= $3::date AND i.bitis >= $2::date
           ORDER BY i.baslangic DESC, i.id DESC LIMIT 10`,
          [firmaIds, bas, son],
        ).then((r) => r.rows.map((x) => ({ ...x, gun: Number(x.gun) }))),
      ])
    : [[], [], []];

  return {
    yil,
    ay,
    firmaId,
    maliyet: maliyet ? { brutToplamKurus: Number(maliyet.brut), netOdenecekKurus: Number(maliyet.net), kayitSayisi: maliyet.kayit } : null,
    trend,
    subeler,
    hareketler: { girisler, cikislar, izinler },
  };
}
