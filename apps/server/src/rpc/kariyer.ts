/**
 * Kariyer ve yedekleme kanalları (`kariyer:*`): performans notu, kariyer basamakları, terfi adayları, kritik görev ve halef adayları, işten ayrılma oranı.
 * Hiçbir kanal karttaki görevi ya da ücreti değiştirmez; terfi, personel kartında ve ücret kararıyla yapılır.
 * Basamaklar grup genelidir; kişi içeren her şey kullanıcının firmalarıyla sınırlıdır.
 */
import { islem, type Sorgulayici } from "@bordro/db-pg";
import { adimEksikleri, ISVEREN_FESHI, KENDI_ISTEGI, NAKIL_KODLARI, type AyrilmaSatiri, type HalefAdayi, type KariyerAdayi, type KariyerAdimGirdisi, type KariyerAdimi, type KritikGorev, type KritikGorevGirdisi, type PerformansGirdisi, type PerformansSatiri } from "@bordro/db/kariyer";
import { bantKonumu, bantOrani, HARFLER, terfiOnerisi, type GorevSatiri } from "@bordro/db/ucret-bant";
import { tamAy } from "@bordro/db/ucret-zam";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { firmaErisimi, firmaSuzgeci, HttpHatasi, izinVar } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { anahtarSql, bantSql, bugun, GOREV_ADI, GOREV_ANAHTARI, gorevBul, GOREVLER_SQL, notSql } from "./gorev-anahtar.js";
import { dogrula, idT } from "./ucret.js";
import { grupYetkisi } from "./ucret-yapi.js";

const harfT = z.enum(HARFLER), yilT = z.number().int().min(2000).max(2100);
const aciklamaT = z.string().max(1000).nullable().transform((x) => x?.trim() || null);
const gorevT = z.string().trim().min(1, "Görev seçin").max(200);
const adimT = z.object({ id: idT.optional(), kaynak: gorevT, hedef: gorevT, minAy: z.number().int().min(0).max(600), minHarf: harfT.nullable(), sart: aciklamaT }).strict();
const notT = z.array(z.object({ personelId: idT, harf: harfT.nullable(), aciklama: aciklamaT }).strict()).min(1).max(5000);
const kritikT = z.object({ id: idT.optional(), firmaId: idT, lokasyonId: idT.nullable(), gorev: gorevT, aciklama: aciklamaT }).strict();

const KISI = `p.id::int AS "personelId", p.firma_id::int AS "firmaId", f.kod AS "firmaKod", p.ad, p.soyad, p.sicil_no AS "sicilNo", l.ad AS "lokasyonAd", ${GOREV_ADI} AS gorev`;
const KISI_KAYNAK = "personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id";
const CALISAN = "p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[]))";
const SIRA = `f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`;
/** Son not; iki yıldan eski not sayılmaz. */
const SON_NOT = notSql("n", "x.yil >= EXTRACT(YEAR FROM $2::date) - 2");
const ADIM = `a.id::int AS id, a.kaynak_anahtar AS "kaynakAnahtar", a.kaynak_ad AS "kaynakAd", a.hedef_anahtar AS "hedefAnahtar", a.hedef_ad AS "hedefAd", a.min_ay AS "minAy", a.min_harf AS "minHarf", a.sart`;

async function kritikKilitle(q: Sorgulayici, c: Ctx, id: number) {
  const r = (await q.query<{ firma_id: number; lokasyon_id: number | null; gorev_ad: string; aciklama: string | null }>("SELECT firma_id, lokasyon_id, gorev_ad, aciklama FROM kritik_gorev WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!r || !firmaErisimi(c.kimlik!, Number(r.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Kritik görev bulunamadı");
  return r;
}

export const kariyerKanallari = {
  /** Bütün kartlardan ve organizasyondan görev adları (basamak ve kritik görev seçimi için). */
  async gorevler(c: Ctx): Promise<Array<Omit<GorevSatiri, "kademeId">>> {
    return (await c.db.query<Omit<GorevSatiri, "kademeId">>(`SELECT * FROM (${GOREVLER_SQL}) x ORDER BY x.ad COLLATE "tr-TR-x-icu"`, [firmaSuzgeci(c.kimlik!), bugun()])).rows;
  },

  async notlar(c: Ctx, a: unknown[]): Promise<PerformansSatiri[]> {
    const yil = dogrula(yilT, a[0]), gun = bugun();
    // Geçmiş yıl: o yıl çalışmış ve hâlâ çalışan herkes; yıl içinde ayrılanlar listelenmez.
    return (await c.db.query<PerformansSatiri>(
      `SELECT ${KISI}, n.harf, CASE WHEN $1::bigint[] IS NULL OR n.firma_id = ANY($1::bigint[]) THEN n.not_aciklamasi END AS aciklama, o.harf AS "oncekiHarf" FROM ${KISI_KAYNAK}
         ${notSql("n", "x.yil = $3")} ${notSql("o", "x.yil = $3 - 1")}
        WHERE ${CALISAN} AND EXTRACT(YEAR FROM COALESCE(p.kidem_baslangic, p.ise_giris)) <= $3 ORDER BY ${SIRA}`, [firmaSuzgeci(c.kimlik!), gun, yil])).rows;
  },

  /** harf null: not silinir. */
  async notKaydet(c: Ctx, a: unknown[]): Promise<{ degisen: number }> {
    const yil = dogrula(yilT, a[0]), notlar = dogrula(notT as z.ZodType<PerformansGirdisi[]>, a[1]), k = c.kimlik!;
    if (new Set(notlar.map((n) => n.personelId)).size !== notlar.length) throw new HttpHatasi(422, "gecersiz-girdi", "Aynı kişi listede birden çok kez var");
    return islem(c.db, async (q) => {
      const eski = new Map((await q.query<{ id: number; firma_id: number; harf: string | null; aciklama: string | null }>(
        "SELECT p.id, p.firma_id, n.harf, n.not_aciklamasi AS aciklama FROM personel p LEFT JOIN performans_notu n ON n.personel_id = p.id AND n.yil = $2 WHERE p.id = ANY($1::bigint[]) ORDER BY p.id FOR NO KEY UPDATE OF p", [notlar.map((n) => n.personelId), yil])).rows.map((r) => [Number(r.id), r]));
      let degisen = 0;
      for (const n of notlar) {
        const e = eski.get(n.personelId);
        if (!e || !firmaErisimi(k, Number(e.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
        const aciklama = n.harf ? n.aciklama : null;
        if (!n.harf && !e.harf && (await q.query("SELECT 1 FROM performans_notu x JOIN personel xp ON xp.id = x.personel_id JOIN personel p ON p.kisi_id = xp.kisi_id AND p.id <> xp.id WHERE p.id = $1 AND x.yil = $2", [n.personelId, yil])).rowCount)
          throw new HttpHatasi(409, "not-eski-kartta", "Bu not kişinin nakilden önceki kartından geliyor; silinemez, yeni bir harf yazılabilir");
        if (e.harf === n.harf && (e.aciklama ?? null) === aciklama) continue;
        if (n.harf) await q.query(`INSERT INTO performans_notu (personel_id, yil, harf, not_aciklamasi, kaydeden) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (personel_id, yil) DO UPDATE SET harf=$3, not_aciklamasi=$4, kaydeden=$5, zaman=now()`, [n.personelId, yil, n.harf, aciklama, k.kullaniciAdi]);
        else await q.query("DELETE FROM performans_notu WHERE personel_id=$1 AND yil=$2", [n.personelId, yil]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "performans_notu", kayitId: n.personelId, islem: !n.harf ? "SİL" : e.harf ? "GÜNCELLE" : "EKLE",
          ...(e.harf ? { eski: { yil, harf: e.harf, notAciklamasi: e.aciklama } } : {}), ...(n.harf ? { yeni: { yil, harf: n.harf, notAciklamasi: aciklama } } : {}), ip: c.ip });
        degisen++;
      }
      return { degisen };
    });
  },

  async adimlar(c: Ctx): Promise<KariyerAdimi[]> {
    return (await c.db.query<KariyerAdimi>(`SELECT ${ADIM} FROM kariyer_adimi a ORDER BY a.kaynak_ad COLLATE "tr-TR-x-icu", a.hedef_ad COLLATE "tr-TR-x-icu"`)).rows;
  },

  async adimKaydet(c: Ctx, a: unknown[]): Promise<{ id: number }> {
    grupYetkisi(c);
    const g = dogrula(adimT as z.ZodType<KariyerAdimGirdisi>, a[0]);
    return islem(c.db, async (q) => {
      const kaynak = await gorevBul(q, g.kaynak), hedef = await gorevBul(q, g.hedef);
      if (kaynak.anahtar === hedef.anahtar) throw new HttpHatasi(422, "gecersiz-girdi", "Basamak aynı göreve gidemez");
      const eski = g.id ? (await q.query<Record<string, unknown>>(`SELECT ${ADIM} FROM kariyer_adimi a WHERE a.id = $1 FOR UPDATE`, [g.id])).rows[0] : null;
      if (g.id && !eski) throw new HttpHatasi(404, "bulunamadi", "Basamak bulunamadı");
      if ((await q.query("SELECT 1 FROM kariyer_adimi WHERE kaynak_anahtar=$1 AND hedef_anahtar=$2 AND id IS DISTINCT FROM $3::bigint", [kaynak.anahtar, hedef.anahtar, g.id ?? null])).rowCount) throw new HttpHatasi(409, "adim-var", "Bu iki görev arasında zaten bir basamak var");
      const d = [kaynak.anahtar, kaynak.ad, hedef.anahtar, hedef.ad, g.minAy, g.minHarf, g.sart];
      const id = Number((await q.query<{ id: number }>(g.id
        ? "UPDATE kariyer_adimi SET kaynak_anahtar=$1, kaynak_ad=$2, hedef_anahtar=$3, hedef_ad=$4, min_ay=$5, min_harf=$6, sart=$7 WHERE id=$8 RETURNING id"
        : "INSERT INTO kariyer_adimi (kaynak_anahtar, kaynak_ad, hedef_anahtar, hedef_ad, min_ay, min_harf, sart) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", g.id ? [...d, g.id] : d)).rows[0]!.id);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "kariyer_adimi", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski } : {}), yeni: { kaynak: kaynak.ad, hedef: hedef.ad, minAy: g.minAy, minHarf: g.minHarf, sart: g.sart }, ip: c.ip });
      return { id };
    });
  },

  async adimSil(c: Ctx, a: unknown[]): Promise<null> {
    grupYetkisi(c);
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = (await q.query<Record<string, unknown>>(`DELETE FROM kariyer_adimi a WHERE a.id = $1 RETURNING ${ADIM}`, [id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Basamak bulunamadı");
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "kariyer_adimi", kayitId: id, islem: "SİL", eski, ip: c.ip });
    });
    return null;
  },

  /** Görevinden bir basamak çıkan herkes, koşullarıyla. Görevdeki süre: geçmişteki son görev değişikliği, yoksa kıdem başlangıcı. */
  async adaylar(c: Ctx): Promise<KariyerAdayi[]> {
    const k = c.kimlik!, gun = bugun(), ucretGorur = izinVar(k, "alan.ucret");
    const r = (await c.db.query<Record<string, any>>(
      `SELECT ${KISI}, a.id::int AS "adimId", a.hedef_ad AS "hedefAd", a.min_ay, a.min_harf, a.sart, n.harf, n.yil AS "harfYil",
              to_char(GREATEST(COALESCE(p.kidem_baslangic, p.ise_giris), COALESCE(gd.tarih, p.kidem_baslangic, p.ise_giris)),'YYYY-MM-DD') AS "gorevBaslangic",
              p.sozlesme_turu = 'KISMİ SÜRELİ' AS kismi, p.tahakkuk_sekli AS tahakkuk, (p.ucret_kurus * CASE p.ucret_sekli WHEN 'GÜNLÜK' THEN 30 ELSE 1 END)::text AS aylik, hb.alt_kurus::text AS hedef_alt,
              kb.alt_kurus::text AS alt, kb.orta_kurus::text AS orta, kb.ust_kurus::text AS ust
         FROM ${KISI_KAYNAK} JOIN kariyer_adimi a ON a.kaynak_anahtar = ${GOREV_ANAHTARI} ${SON_NOT}
         LEFT JOIN LATERAL (SELECT max(x.tarih) AS tarih FROM personel_gecmis x WHERE x.personel_id = p.id AND x.tur = 'GÖREV' AND x.tarih <= $2::date
              AND ${anahtarSql("regexp_replace(COALESCE(x.eski_deger,''), '^.* / ', '')")} IS DISTINCT FROM ${anahtarSql("regexp_replace(COALESCE(x.yeni_deger,''), '^.* / ', '')")} AND COALESCE(x.eski_deger,'') <> '') gd ON TRUE
         LEFT JOIN gorev_kademesi hk ON hk.gorev_anahtar = a.hedef_anahtar ${bantSql("hb", "hk.kademe_id", "$2::date")}
         LEFT JOIN gorev_kademesi gk ON gk.gorev_anahtar = a.kaynak_anahtar ${bantSql("kb", "gk.kademe_id", "$2::date")}
        WHERE ${CALISAN} ORDER BY ${SIRA}, a.hedef_ad`, [firmaSuzgeci(k), gun])).rows;
    return r.map(({ min_ay, min_harf, tahakkuk, aylik: am, hedef_alt, alt, orta, ust, ...x }) => {
      const gorevAy = tamAy(x.gorevBaslangic, gun), aylik = Number(am);
      // Kısmi sürelinin ücreti orantılıdır; tam zamanlı bantla karşılaştırılmaz.
      const bant = orta && !x.kismi ? { altKurus: Number(alt), ortaKurus: Number(orta), ustKurus: Number(ust) } : null, hedefAlt = hedef_alt && !x.kismi ? Number(hedef_alt) : null;
      return {
        ...x, gorevAy, eksikler: adimEksikleri({ gorevAy, harf: x.harf }, { minAy: min_ay, minHarf: min_harf }),
        ucret: ucretGorur && aylik > 0 ? { tahakkukSekli: tahakkuk, aylikKurus: aylik, hedefAltKurus: hedefAlt, oneriKurus: terfiOnerisi(aylik, hedefAlt), bantOrani: bant ? bantOrani(aylik, bant) : null } : null,
        // Bandın altında olmak ücret bilgisidir: ücret izni yoksa hesaplanmaz.
        risk: ucretGorur && aylik > 0 && !!bant && (x.harf === "A" || x.harf === "B") && gorevAy >= 24 && bantKonumu(aylik, bant) === "ALT",
      } as KariyerAdayi;
    });
  },

  async yedekler(c: Ctx): Promise<KritikGorev[]> {
    const k = c.kimlik!, gun = bugun(), firmalar = firmaSuzgeci(k);
    const gorevler = (await c.db.query<Omit<KritikGorev, "adaylar">>(
      `SELECT kg.id::int AS id, kg.firma_id::int AS "firmaId", f.kod AS "firmaKod", kg.lokasyon_id::int AS "lokasyonId", l.ad AS "lokasyonAd", kg.gorev_anahtar AS "gorevAnahtar", kg.gorev_ad AS "gorevAd", kg.aciklama,
              ARRAY(SELECT p.ad || ' ' || p.soyad FROM personel p LEFT JOIN org_gorev g ON g.id = p.org_gorev_id WHERE ${CALISAN} AND p.firma_id = kg.firma_id
                     AND (kg.lokasyon_id IS NULL OR p.lokasyon_id = kg.lokasyon_id) AND ${GOREV_ANAHTARI} = kg.gorev_anahtar ORDER BY 1 LIMIT 20) AS gorevdekiler
         FROM kritik_gorev kg JOIN firma f ON f.id = kg.firma_id LEFT JOIN lokasyon l ON l.id = kg.lokasyon_id
        WHERE $1::bigint[] IS NULL OR kg.firma_id = ANY($1::bigint[]) ORDER BY f.kod, kg.gorev_ad COLLATE "tr-TR-x-icu", l.ad`, [firmalar, gun])).rows;
    // Aday başka firmada olabilir; o firmaya erişimi olmayan kullanıcı kişinin kim olduğunu görmez ama yedeğin var olduğunu görür.
    const adaylar = (await c.db.query<HalefAdayi & { kritik: number; gorur: boolean }>(
      `SELECT h.kritik_gorev_id::int AS kritik, ${KISI}, p.ad || ' ' || p.soyad AS ad, h.hazirlik, h.not_aciklamasi AS aciklama, n.harf, (p.isten_cikis IS NOT NULL AND p.isten_cikis < $2::date) AS ayrildi,
              (p.firma_id = kg.firma_id AND (kg.lokasyon_id IS NULL OR p.lokasyon_id = kg.lokasyon_id) AND ${GOREV_ANAHTARI} IS NOT DISTINCT FROM kg.gorev_anahtar) AS gorevde,
              ($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[])) AS gorur
         FROM halef_adayi h JOIN kritik_gorev kg ON kg.id = h.kritik_gorev_id JOIN ${KISI_KAYNAK} ON p.id = h.personel_id ${SON_NOT}
        WHERE $1::bigint[] IS NULL OR kg.firma_id = ANY($1::bigint[]) ORDER BY h.hazirlik DESC, ${SIRA}`, [firmalar, gun])).rows;
    return gorevler.map((x) => ({ ...x, adaylar: adaylar.filter((h) => h.kritik === x.id).map((h): HalefAdayi => (h.gorur
      ? { personelId: h.personelId, ad: h.ad, firmaKod: h.firmaKod, gorev: h.gorev, lokasyonAd: h.lokasyonAd, hazirlik: h.hazirlik, aciklama: h.aciklama, harf: h.harf, ayrildi: h.ayrildi, gorevde: h.gorevde }
      : { personelId: h.personelId, ad: "Başka firmadan aday", firmaKod: h.firmaKod, gorev: null, lokasyonAd: null, hazirlik: h.hazirlik, aciklama: null, harf: null, ayrildi: h.ayrildi, gorevde: h.gorevde })) }));
  },

  async kritikKaydet(c: Ctx, a: unknown[]): Promise<{ id: number }> {
    const g = dogrula(kritikT as z.ZodType<KritikGorevGirdisi>, a[0]), k = c.kimlik!;
    if (!firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    return islem(c.db, async (q) => {
      const eski = g.id ? await kritikKilitle(q, c, g.id) : null, gorev = await gorevBul(q, g.gorev);
      if (g.lokasyonId !== null && !(await q.query("SELECT 1 FROM personel WHERE firma_id = $1 AND lokasyon_id = $2 UNION ALL SELECT 1 FROM lokasyon WHERE id = $2 AND firma_id = $1 LIMIT 1", [g.firmaId, g.lokasyonId])).rowCount) throw new HttpHatasi(422, "gecersiz-girdi", "Lokasyon bu firmada bulunamadı");
      if ((await q.query("SELECT 1 FROM kritik_gorev WHERE firma_id=$1 AND COALESCE(lokasyon_id,0)=COALESCE($2::bigint,0) AND gorev_anahtar=$3 AND id IS DISTINCT FROM $4::bigint", [g.firmaId, g.lokasyonId, gorev.anahtar, g.id ?? null])).rowCount) throw new HttpHatasi(409, "gorev-var", "Bu görev zaten listede");
      const d = [g.firmaId, g.lokasyonId, gorev.anahtar, gorev.ad, g.aciklama];
      const id = Number((await q.query<{ id: number }>(g.id ? "UPDATE kritik_gorev SET firma_id=$1, lokasyon_id=$2, gorev_anahtar=$3, gorev_ad=$4, aciklama=$5 WHERE id=$6 RETURNING id"
        : "INSERT INTO kritik_gorev (firma_id, lokasyon_id, gorev_anahtar, gorev_ad, aciklama) VALUES ($1,$2,$3,$4,$5) RETURNING id", g.id ? [...d, g.id] : d)).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kritik_gorev", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski } : {}), yeni: { firma_id: g.firmaId, lokasyon_id: g.lokasyonId, gorev_ad: gorev.ad, aciklama: g.aciklama }, ip: c.ip });
      return { id };
    });
  },

  async kritikSil(c: Ctx, a: unknown[]): Promise<null> {
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = await kritikKilitle(q, c, id);
      const adaylar = (await q.query('SELECT personel_id, hazirlik, not_aciklamasi AS "notAciklamasi" FROM halef_adayi WHERE kritik_gorev_id = $1', [id])).rows;
      await q.query("DELETE FROM kritik_gorev WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "kritik_gorev", kayitId: id, islem: "SİL", eski: { ...eski, adaylar }, ip: c.ip });
    });
    return null;
  },

  /** hazirlik null: aday listeden çıkar. */
  async adayKaydet(c: Ctx, a: unknown[]): Promise<null> {
    const id = dogrula(idT, a[0]), personelId = dogrula(idT, a[1]), hazirlik = a[2] == null ? null : dogrula(z.enum(["HAZIR", "GELISIYOR"]), a[2]);
    const aciklama = dogrula(aciklamaT as z.ZodType<string | null>, a[3] ?? null), k = c.kimlik!;
    await islem(c.db, async (q) => {
      const kg = await kritikKilitle(q, c, id);
      const p = (await q.query<{ firma_id: number; cikti: boolean }>("SELECT firma_id, (isten_cikis IS NOT NULL AND isten_cikis < $2::date) AS cikti FROM personel WHERE id = $1", [personelId, bugun()])).rows[0];
      if (!p || !firmaErisimi(k, Number(p.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
      if (hazirlik && p.cikti) throw new HttpHatasi(422, "gecersiz-girdi", "İşten ayrılmış kişi aday olamaz");
      if (hazirlik && (await q.query(`SELECT 1 FROM personel p LEFT JOIN org_gorev g ON g.id = p.org_gorev_id JOIN kritik_gorev x ON x.id = $2 WHERE p.id = $1 AND p.firma_id = $3 AND ($4::bigint IS NULL OR p.lokasyon_id = $4) AND ${GOREV_ANAHTARI} = x.gorev_anahtar`, [personelId, id, kg.firma_id, kg.lokasyon_id])).rowCount) throw new HttpHatasi(422, "zaten-gorevde", "Bu kişi zaten bu görevde; yedeği başka biri olmalı");
      const eski = (await q.query('SELECT hazirlik, not_aciklamasi AS "notAciklamasi" FROM halef_adayi WHERE kritik_gorev_id=$1 AND personel_id=$2', [id, personelId])).rows[0];
      if (!hazirlik && !eski) return;
      if (hazirlik) await q.query("INSERT INTO halef_adayi (kritik_gorev_id, personel_id, hazirlik, not_aciklamasi) VALUES ($1,$2,$3,$4) ON CONFLICT (kritik_gorev_id, personel_id) DO UPDATE SET hazirlik=$3, not_aciklamasi=$4", [id, personelId, hazirlik, aciklama]);
      else await q.query("DELETE FROM halef_adayi WHERE kritik_gorev_id=$1 AND personel_id=$2", [id, personelId]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "halef_adayi", kayitId: id, islem: !hazirlik ? "SİL" : eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski: { personelId, ...eski } } : {}), ...(hazirlik ? { yeni: { personelId, hazirlik, notAciklamasi: aciklama } } : {}), ip: c.ip });
    });
    return null;
  },

  /** Verilen ayla biten 12 ay (içinde bulunulan ay bugüne kadar): toplam, firma, lokasyon, görev ve ay ay. Sayım veritabanındadır. */
  async ayrilma(c: Ctx, a: unknown[]): Promise<AyrilmaSatiri[]> {
    const sonAy = dogrula(z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Ay YYYY-AA olmalı"), a[0]);
    const firmaId = a[1] == null ? null : dogrula(idT, a[1]), k = c.kimlik!;
    if (firmaId !== null && !firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    const say = (bas: string, son: string): string => `
      count(*) FILTER (WHERE d.bas <= ${bas} AND (d.son IS NULL OR d.son >= ${bas}))::int AS bas, count(*) FILTER (WHERE d.bas <= ${son} AND (d.son IS NULL OR d.son >= ${son}))::int AS son,
      count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil)::int AS ayrilan, count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil AND d.kendi)::int AS kendi,
      count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil AND d.isveren)::int AS isveren, count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil AND NOT d.kendi AND NOT d.isveren)::int AS diger,
      count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil AND d.son - d.kidem < 90)::int AS ilk90, count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND NOT d.nakil AND d.son < d.kidem + interval '1 year')::int AS "ilkYil",
      count(*) FILTER (WHERE d.son BETWEEN ${bas} AND ${son} AND d.nakil)::int AS nakil`;
    // Birkaç milisaniyelik hesap için sorguyu derlemek bir saniyeyi aşıyor.
    return islem(c.db, async (q) => (await q.query("SET LOCAL jit = off"), await q.query<AyrilmaSatiri>(
      `WITH ham AS (
         SELECT p.id, p.kisi_id, p.firma_id, p.lokasyon_id, ${GOREV_ADI} AS gorev, ${GOREV_ANAHTARI} AS anahtar, p.ise_giris AS bas, LEAST(p.ise_giris, COALESCE(p.kidem_baslangic, p.ise_giris)) AS kidem, p.isten_cikis AS son, p.cikis_nedeni AS neden
           FROM personel p LEFT JOIN org_gorev g ON g.id = p.org_gorev_id WHERE $1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[])
         UNION ALL
         SELECT p.id, p.kisi_id, p.firma_id, p.lokasyon_id, ${GOREV_ADI}, ${GOREV_ANAHTARI}, i.ise_giris, i.ise_giris, i.isten_cikis, i.cikis_nedeni
           FROM istihdam_gecmisi i JOIN personel p ON p.id = i.personel_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id WHERE $1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[])
       ), kodlu AS (SELECT h.*, CASE WHEN btrim(h.neden) ~ '^\\d$' THEN '0' || btrim(h.neden) ELSE COALESCE(btrim(h.neden), '') END AS kod FROM ham h),
       d AS (
         SELECT k.*, (k.kod = ANY($3::text[]) OR k.kod ILIKE 'istifa%' OR k.kod ILIKE 'İstifa%') AS kendi, k.kod = ANY($4::text[]) AS isveren,
                (k.son IS NOT NULL AND (k.kod = ANY($5::text[]) OR EXISTS (SELECT 1 FROM personel y WHERE y.kisi_id = k.kisi_id AND y.id <> k.id AND y.ise_giris <= k.son + 7 AND (y.isten_cikis IS NULL OR y.isten_cikis > k.son)))) AS nakil
           FROM kodlu k
       ), aralik AS (SELECT ($2 || '-01')::date - interval '11 months' AS bas, LEAST((($2 || '-01')::date + interval '1 month' - interval '1 day')::date, $6::date) AS son),
       aylar AS (SELECT m::date AS bas, LEAST((m + interval '1 month' - interval '1 day')::date, a.son) AS son FROM aralik a, generate_series(a.bas, a.son, interval '1 month') m)
       SELECT * FROM (
         SELECT CASE WHEN GROUPING(d.anahtar) = 0 THEN 'GOREV' WHEN GROUPING(d.lokasyon_id) = 0 THEN 'LOKASYON' WHEN GROUPING(d.firma_id) = 0 THEN 'FIRMA' ELSE 'TOPLAM' END AS tur,
                CASE WHEN GROUPING(d.anahtar) = 0 THEN COALESCE(min(btrim(d.gorev)), 'Görevi yazılmamış') WHEN GROUPING(d.lokasyon_id) = 0 THEN COALESCE(min(l.ad), 'Lokasyonu yok') WHEN GROUPING(d.firma_id) = 0 THEN min(f.unvan) ELSE 'Toplam' END AS ad,
                CASE WHEN GROUPING(d.firma_id) = 0 THEN min(f.kod) END AS "firmaKod", ${say("a.bas::date", "a.son")}
           FROM d CROSS JOIN aralik a JOIN firma f ON f.id = d.firma_id LEFT JOIN lokasyon l ON l.id = d.lokasyon_id
          GROUP BY GROUPING SETS ((), (d.firma_id), (d.firma_id, d.lokasyon_id), (d.anahtar))
         UNION ALL
         SELECT 'AY', to_char(m.bas, 'YYYY-MM'), NULL, ${say("m.bas", "m.son")} FROM d CROSS JOIN aylar m GROUP BY m.bas
       ) t WHERE t.tur IN ('TOPLAM', 'AY') OR t.bas + t.son + t.ayrilan + t.nakil > 0 ORDER BY t.tur, CASE WHEN t.tur = 'AY' THEN t.ad END, t.ayrilan DESC, t.ad COLLATE "tr-TR-x-icu"`,
      [firmaId !== null ? [firmaId] : firmaSuzgeci(k), sonAy, KENDI_ISTEGI, ISVEREN_FESHI, NAKIL_KODLARI, bugun()])).rows);
  },
};
