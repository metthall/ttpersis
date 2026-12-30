/**
 * Akış başlatan kayıtlar: programdaki olaylar (kanal kancası ya da kayıt tablosu izleme) ve yaklaşan tarihler. Alan adları kataloğunkiyle aynıdır
 * (packages/db/src/akis/katalog.ts). Her kaydın `_anahtar`ı vardır; bir akış aynı anahtarı ikinci kez işlemez.
 */
import { BAGLANTI_OLAYLARI, gunEkle, istanbulTarihi, ayEkle, type Oge } from "@bordro/db/akis";
import { hedefTanimi } from "@bordro/db/belge-okuyucu";
import type { Havuz } from "@bordro/db-pg";
import { izinVar, type Kimlik } from "../kimlik.js";
import { adiGizle } from "../belge-oku/gelen.js";
import { denemeSonu } from "../rpc/ofis-takvim.js";
import { evet, sayi, tl } from "./ortak.js";

const T = (s: string) => `to_char(${s}, 'YYYY-MM-DD')`;
const yilFarki = (bas: string | null, t: string): number | null => (bas ? Math.max(0, Number(t.slice(0, 4)) - Number(bas.slice(0, 4)) - (t.slice(5) < bas.slice(5) ? 1 : 0)) : null);

interface KisiSatiri { id: string; firma_id: string; firma: string; ad: string; soyad: string; sicil_no: string | null; grup: string | null; sube: string | null; lokasyon: string | null; departman: string | null; gorev: string | null; cinsiyet: string | null; dogum: string | null; giris: string | null; cikis: string | null; ucret_kurus: string | null }
/** Personel alanları. `k` verilirse firma ve ücret yetkisi uygulanır. */
export async function kisiler(db: Pick<Havuz, "query">, kosul: string, degerler: unknown[], tarih: string | ((id: number) => string), k?: Kimlik): Promise<Map<number, Oge>> {
  const r = await db.query<KisiSatiri>(
    `SELECT p.id, p.firma_id, f.kod AS firma, p.ad, p.soyad, p.sicil_no, p.grup, s.kod || ' ' || s.ad AS sube, l.ad AS lokasyon, p.departman, p.gorev, p.cinsiyet,
            ${T("p.dogum_tarihi")} AS dogum, ${T("p.ise_giris")} AS giris, ${T("p.isten_cikis")} AS cikis, p.ucret_kurus
       FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
      WHERE ${kosul} ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, degerler);
  const m = new Map<number, Oge>();
  for (const p of r.rows) {
    const id = Number(p.id), firmaId = Number(p.firma_id), t = typeof tarih === "string" ? tarih : tarih(id);
    if (k && !k.tumFirmalar && !k.firmalar.has(firmaId)) continue;
    m.set(id, {
      personelId: id, firmaId, firma: p.firma, adSoyad: `${p.ad} ${p.soyad}`, sicilNo: p.sicil_no, grup: p.grup, sube: p.sube, lokasyon: p.lokasyon, departman: p.departman, gorev: p.gorev,
      cinsiyet: p.cinsiyet, yas: yilFarki(p.dogum, t), kidemYili: yilFarki(p.giris, t), iseGiris: p.giris, istenCikis: p.cikis, ucret: k && !izinVar(k, "alan.ucret") ? null : tl(p.ucret_kurus),
    });
  }
  return m;
}
/** `personel_id` taşıyan satırlara kişi alanlarını ekler; `ek` satırdan üretilen alanlardır. */
async function kisili<S extends { personel_id: string | number }>(db: Pick<Havuz, "query">, satirlar: S[], ek: (s: S) => Oge, tarih?: (s: S) => string): Promise<Oge[]> {
  if (!satirlar.length) return [];
  const bugun = istanbulTarihi(new Date()), gun = new Map(satirlar.map((s) => [Number(s.personel_id), tarih?.(s) ?? bugun]));
  const kart = await kisiler(db, "p.id = ANY($1)", [[...gun.keys()]], (id) => gun.get(id) ?? bugun);
  return satirlar.flatMap((s) => { const p = kart.get(Number(s.personel_id)); return p ? [{ ...p, ...ek(s) }] : []; });
}
const imza = (anahtar: string, tarih: string | null): Oge => ({ _id: anahtar, _anahtar: anahtar, _tarih: tarih ?? istanbulTarihi(new Date()) });

// ---------- Kanal kancası olan olaylar ----------
type Db = Pick<Havuz, "query">;
export async function girisOlayi(db: Db, id: number): Promise<Oge[]> {
  const r = (await db.query<{ personel_id: string; giris: string }>(`SELECT id AS personel_id, ${T("ise_giris")} AS giris FROM personel WHERE id = $1`, [id])).rows;
  return kisili(db, r, (s) => imza(`giris:${s.personel_id}:${s.giris}`, s.giris), (s) => s.giris);
}
export async function cikisOlayi(db: Db, id: number): Promise<Oge[]> {
  const r = (await db.query(`SELECT personel_id, ${T("cikis_tarihi")} AS tarih, cikis_kodu, kidem_hak, kidem_brut_kurus, ihbar_kurus, izin_gun, izin_kurus FROM cikis_kaydi WHERE personel_id = $1`, [id])).rows;
  return kisili(db, r, (c) => ({ cikisTarihi: c.tarih, cikisKodu: c.cikis_kodu, kidemHakki: evet(c.kidem_hak), kidemTutari: tl(c.kidem_brut_kurus), ihbarTutari: tl(c.ihbar_kurus), izinGunu: sayi(c.izin_gun), izinUcreti: tl(c.izin_kurus), ...imza(`cikis:${id}:${c.tarih}`, c.tarih) }), (c) => c.tarih);
}
export async function izinOlayi(db: Db, id: number): Promise<Oge[]> {
  const r = (await db.query(`SELECT personel_id, tur, ${T("baslangic")} AS bas, ${T("bitis")} AS bit, gun::float8 AS gun FROM personel_izni WHERE id = $1 AND baslangic IS NOT NULL`, [id])).rows;
  return kisili(db, r, (i) => ({ izinTuru: i.tur, izinGunu: sayi(i.gun), baslangic: i.bas, bitis: i.bit, ...imza(`izin:${id}`, i.bas) }), (i) => i.bas);
}
export async function icraOlayi(db: Db, id: number): Promise<Oge[]> {
  const r = (await db.query(`SELECT personel_id, tur, toplam_borc_kurus, ${T("teblig_tarihi")} AS teblig, dosya_no FROM icra_dosyasi WHERE id = $1`, [id])).rows;
  return kisili(db, r, (i) => ({ icraTuru: i.tur, borc: tl(i.toplam_borc_kurus), tebligTarihi: i.teblig, dosyaNo: i.dosya_no, ...imza(`icra:${id}`, i.teblig) }), (i) => i.teblig ?? istanbulTarihi(new Date()));
}

/** Ayın bordro satırları; `kilitli` verilirse yalnız kilitli dönemler. */
export async function bordroSatirlari(db: Db, firmalar: number[] | null, donem: string, a: { kilitli?: boolean; personelId?: number | null; k?: Kimlik } = {}): Promise<Oge[]> {
  const [yil, ay] = donem.split("-").map(Number) as [number, number], son = gunEkle(ayEkle(`${donem}-01`, 1), -1);
  const FM = (x: string) => `COALESCE(NULLIF(${x}.girdi->'puantaj'->>'fm1Saat','')::numeric, 0) + COALESCE(NULLIF(${x}.girdi->'puantaj'->>'fm2Saat','')::numeric, 0)`;
  const r = (await db.query(
    `SELECT b.id, b.personel_id, b.net_odenecek_kurus AS net, b.brut_toplam_kurus AS brut, round(COALESCE((b.sonuc->>'toplamMaliyet')::numeric, 0) * 100)::text AS maliyet, d.durum,
            (b.girdi->'puantaj'->>'primGunu')::float8 AS prim, (${FM("b")})::float8 AS fm,
            (SELECT sum(${FM("y")})::float8 FROM bordro_satiri y JOIN bordro_donemi e ON e.id = y.donem_id WHERE y.personel_id = b.personel_id AND e.yil = d.yil AND e.ay <= d.ay) AS yil_fm
       FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
      WHERE ($1::bigint[] IS NULL OR s.firma_id = ANY($1)) AND d.yil = $2 AND d.ay = $3 AND (NOT $4 OR d.durum = 'KİLİTLİ') AND ($5::bigint IS NULL OR b.personel_id = $5) ORDER BY b.id`,
    [firmalar, yil, ay, a.kilitli === true, a.personelId ?? null])).rows;
  const kart = await kisiler(db, "p.id = ANY($1)", [[...new Set(r.map((x) => Number(x.personel_id)))]], son, a.k);
  return r.flatMap((x) => {
    const p = kart.get(Number(x.personel_id));
    return p ? [{ ...p, donem, net: tl(x.net), brut: tl(x.brut), maliyet: tl(x.maliyet), primGunu: sayi(x.prim), fmSaat: sayi(x.fm), yilFmSaat: sayi(x.yil_fm), kilitli: evet(x.durum === "KİLİTLİ"), ...imza(`kilitKisi:${donem}:${x.id}`, son) }] : [];
  });
}
/** Kilitlenen ay: firma özeti (bir kayıt) ve kişiler. */
export async function kilitOlaylari(db: Db, firmaId: number, yil: number, ay: number): Promise<{ kilit: Oge[]; kilitKisi: Oge[] }> {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`, kisi = await bordroSatirlari(db, [firmaId], donem, { kilitli: true });
  const firma = (await db.query<{ kod: string }>("SELECT kod FROM firma WHERE id = $1", [firmaId])).rows[0]?.kod ?? "";
  const kurus = (v: unknown) => BigInt(String(v ?? "0").replace(".", "")), topla = (ad: string) => tl(kisi.reduce((t, x) => t + kurus(x[ad]), 0n));
  const temiz = kisi.map(({ kilitli: _k, yilFmSaat: _y, ...x }): Oge => x);
  return { kilit: [{ firmaId, firma, donem, kisiSayisi: new Set(kisi.map((x) => x.personelId)).size, toplamNet: topla("net"), toplamMaliyet: topla("maliyet"), ...imza(`kilit:${firmaId}:${donem}`, gunEkle(ayEkle(`${donem}-01`, 1), -1)) }], kilitKisi: temiz };
}

// ---------- Tablosu izlenen olaylar ----------
/** Kullanıcının görebildiği çalışma alanları (kişisel alanı ve üyesi olduğu ekipler). */
export const ALAN_KOSULU = (kisi: string) => `((a.tur = 'KISISEL' AND a.sahip_id = ${kisi}) OR (a.tur = 'EKIP' AND EXISTS (SELECT 1 FROM calisma_alani_uye u WHERE u.alan_id = a.id AND u.kullanici_id = ${kisi})))`;

/** `sonra` anından sonraki kayıtlar, en eskisi önce. Yetki ve firma süzgeci çağırandadır (motor.ts `olayGeldi`). */
export const IZLEMELER: Record<string, (db: Db, sonra: Date, sahip: Kimlik) => Promise<Oge[]>> = {
  async kartDegisti(db, sonra, k) {
    const r = (await db.query(`SELECT id, personel_id, ${T("tarih")} AS tarih, tur, eski_deger, yeni_deger, kaynak FROM personel_gecmis WHERE zaman > $1 AND tur IN ('ÜCRET','GÖREV','ŞUBE','LOKASYON') ORDER BY id LIMIT 20000`, [sonra])).rows;
    return kisili(db, r, (x) => { const gizli = x.tur === "ÜCRET" && !izinVar(k, "alan.ucret"); return { degisiklik: x.tur, eskiDeger: gizli ? null : x.eski_deger, yeniDeger: gizli ? null : x.yeni_deger, degisiklikTarihi: x.tarih, kaynak: x.kaynak, ...imza(`kart:${x.id}`, x.tarih) }; });
  },
  async avans(db, sonra) {
    const r = (await db.query(`SELECT id, personel_id, ${T("tarih")} AS tarih, tutar_kurus, kesinti_donemi FROM avans WHERE olusturma > $1 ORDER BY id LIMIT 20000`, [sonra])).rows;
    return kisili(db, r, (x) => ({ avansTutari: tl(x.tutar_kurus), avansTarihi: x.tarih, kesintiDonemi: x.kesinti_donemi, ...imza(`avans:${x.id}`, x.tarih) }));
  },
  async pdks(db, sonra) {
    return (await db.query(`SELECT a.id, a.firma_id, f.kod, a.dosya, ${T("a.ilk_tarih")} AS ilk, ${T("a.son_tarih")} AS son, a.yeni, a.degisen FROM pdks_aktarim a JOIN firma f ON f.id = a.firma_id WHERE a.zaman > $1 ORDER BY a.id LIMIT 20000`, [sonra])).rows
      .map((x): Oge => ({ firmaId: Number(x.firma_id), firma: x.kod, dosya: x.dosya, ilkTarih: x.ilk, sonTarih: x.son, yeniKayit: x.yeni, degisenKayit: x.degisen, ...imza(`pdks:${x.id}`, null) }));
  },
  async arabuluculuk(db, sonra) {
    return (await db.query(`SELECT a.id, a.firma_id, f.kod, a.personel_id, COALESCE(a.basvurucu, p.ad || ' ' || p.soyad) AS kim, ${T("a.basvuru_tarihi")} AS bas, ${T("a.toplanti_tarihi")} AS toplanti, a.durum
      FROM arabuluculuk a JOIN firma f ON f.id = a.firma_id LEFT JOIN personel p ON p.id = a.personel_id WHERE a.olusturma > $1 ORDER BY a.id LIMIT 20000`, [sonra])).rows
      .map((x): Oge => ({ firmaId: Number(x.firma_id), firma: x.kod, personelId: sayi(x.personel_id), basvurucu: x.kim, basvuruTarihi: x.bas, toplantiTarihi: x.toplanti, durum: x.durum, ...imza(`arabuluculuk:${x.id}`, x.bas) }));
  },
  async odendi(db, sonra) {
    return (await db.query(`SELECT o.id, o.firma_id, f.kod, o.baslik, o.tur, o.alici, o.tutar_kurus, ${T("o.vade_tarihi")} AS vade, ${T("o.odeme_tarihi")} AS odeme FROM finans_odeme o JOIN firma f ON f.id = o.firma_id WHERE o.durum = 'ODENDI' AND o.guncelleme > $1 ORDER BY o.id LIMIT 20000`, [sonra])).rows
      .map((x): Oge => ({ firmaId: Number(x.firma_id), firma: x.kod, odemeBasligi: x.baslik, odemeTuru: x.tur, alici: x.alici, tutar: tl(x.tutar_kurus), vade: x.vade, odemeTarihi: x.odeme, ...imza(`odendi:${x.id}`, x.odeme) }));
  },
  sgkRapor: (db, sonra) => sgkRaporlari(db, "r.eklenme > $1", [sonra]),
  /** Yalnız izlenen klasörden gelenler. Firması olmayan belgeyi, ekranda olduğu gibi, tüm firmalara yetkili kullanıcı görür. */
  async belgeGeldi(db, sonra, k) {
    return (await db.query(`SELECT g.id, g.firma_id, f.kod, g.dosya_adi, g.durum, g.neden, g.satir_sayisi, s.ad AS sablon, s.hedef FROM belge_gelen g LEFT JOIN firma f ON f.id = g.firma_id LEFT JOIN belge_okuma_sablonu s ON s.id = g.sablon_id
      WHERE g.kaynak_id IS NOT NULL AND g.olusturma > $1 AND (g.firma_id IS NOT NULL OR $2) ORDER BY g.id LIMIT 20000`, [sonra, k.tumFirmalar])).rows
      .map((x): Oge => ({ firmaId: sayi(x.firma_id), firma: x.kod, belgeNo: Number(x.id), dosya: adiGizle(x.dosya_adi), hedef: x.hedef ? hedefTanimi(x.hedef).ad : null, sablon: x.sablon, belgeDurumu: x.durum, satirSayisi: x.satir_sayisi, neden: x.neden, ...imza(`belge:${x.id}`, null) }));
  },
  async taseronFatura(db, sonra) {
    return (await db.query(`SELECT t.id, i.firma_id, f.kod, tf.ad, t.fatura_no, ${T("t.tarih")} AS tarih, t.matrah_kurus, t.odenecek_kurus FROM taseron_fatura t JOIN taseron_iliski i ON i.id = t.iliski_id JOIN taseron_firma tf ON tf.id = i.taseron_firma_id JOIN firma f ON f.id = i.firma_id
      WHERE t.olusturma > $1 ORDER BY t.id LIMIT 20000`, [sonra])).rows
      .map((x): Oge => ({ firmaId: Number(x.firma_id), firma: x.kod, taseron: x.ad, faturaNo: x.fatura_no, faturaTarihi: x.tarih, matrah: tl(x.matrah_kurus), odenecek: tl(x.odenecek_kurus), ...imza(`taseronFatura:${x.id}`, x.tarih) }));
  },
  // Dışarıdan gelenler; tabloyu baglanti/izleyici.ts ve webhook kapısı doldurur
  ...Object.fromEntries(BAGLANTI_OLAYLARI.map(({ kod }) => [kod, async (db: Db, sonra: Date): Promise<Oge[]> =>
    (await db.query<{ anahtar: string; veri: Oge }>("SELECT anahtar, veri FROM baglanti_olayi WHERE olay = $1 AND zaman > $2 ORDER BY id LIMIT 50000", [kod, sonra])).rows
      .map(({ anahtar, veri: { gelisTarihi, ...x } }) => ({ ...x, ...imza(`${kod}:${anahtar}`, gelisTarihi ? String(gelisTarihi) : null) }))])),
  gorevBitti: async (db, sonra, k) => (await gorevler(db, k, "g.durum = 'BITTI' AND g.guncelleme > $2", [sonra])).map((x): Oge => ({ ...x, ...imza(`gorevBitti:${x.gorevNo}`, null) })),
};
export async function sgkRaporlari(db: Db, kosul: string, degerler: unknown[]): Promise<Oge[]> {
  const r = (await db.query(
    `SELECT r.id, p.id AS personel_id, ${T("COALESCE(r.hastane_yatis, r.ayakta_baslama)")} AS bas, ${T("COALESCE(r.ayakta_bitis, r.hastane_cikis)")} AS bit, r.vaka, r.rapor_durumu, r.izin_id
       FROM sgk_rapor r JOIN LATERAL (SELECT id, firma_id FROM personel WHERE tc_kimlik_no = r.tc_kimlik_no ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC LIMIT 1) p ON true WHERE ${kosul} ORDER BY r.id LIMIT 5000`, degerler)).rows;
  return kisili(db, r, (x) => ({ raporBaslangic: x.bas, raporBitis: x.bit, vaka: x.vaka, raporDurumu: x.rapor_durumu, izneAktarildi: evet(x.izin_id !== null), ...imza(`sgkRapor:${x.id}`, x.bas) }));
}
export async function gorevler(db: Db, k: Kimlik, kosul: string, degerler: unknown[] = []): Promise<Oge[]> {
  return (await db.query(`SELECT g.id, g.baslik, a.ad AS alan, u.ad_soyad, ${T("g.son_tarih")} AS son FROM calisma_gorev g JOIN calisma_alani a ON a.id = g.alan_id LEFT JOIN kullanici u ON u.id = g.atanan_id
    WHERE ${ALAN_KOSULU("$1")} AND NOT a.arsivde AND ${kosul} ORDER BY g.son_tarih NULLS LAST, g.id LIMIT 5000`, [k.kullaniciId, ...degerler])).rows
    .map((x): Oge => ({ gorevNo: Number(x.id), gorevBasligi: x.baslik, alan: x.alan, atanan: x.ad_soyad, sonTarih: x.son }));
}

// ---------- Yaklaşan tarihler ----------
/** Bugün ile `gun` gün sonrası arasındaki tarihler. Aynı kayıt aynı tarih için bir kez işlenir (`_anahtar`). */
export async function yaklasanlar(db: Havuz, k: Kimlik, konu: string, gun: number, bugun: string): Promise<Oge[]> {
  const son = gunEkle(bugun, Math.max(0, Math.min(366, Math.round(gun) || 0))), firmalar = k.tumFirmalar ? null : [...k.firmalar];
  const F = "($1::bigint[] IS NULL OR p.firma_id = ANY($1))", kalan = (t: string) => Math.round((Date.parse(t) - Date.parse(bugun)) / 86_400_000);
  const ek = (id: string | number, t: string): Oge => ({ tarih: t, kalanGun: kalan(t), ...imza(`${konu}:${id}:${t}`, bugun) });
  const icinde = (t: string | null): t is string => t !== null && t >= bugun && t <= son;
  const calisan = async () => [...(await kisiler(db, `${F} AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND p.ise_giris <= $2::date`, [firmalar, bugun], bugun, k)).values()];
  const sql = async (metin: string) => (await db.query(metin, [firmalar, bugun, son])).rows;
  switch (konu) {
    case "deneme": return (await calisan()).flatMap((p) => { const t = p.iseGiris ? denemeSonu(String(p.iseGiris)) : null; return icinde(t) ? [{ ...p, ...ek(Number(p.personelId), t) }] : []; });
    case "yildonumu": return (await calisan()).flatMap((p) => {
      const g = String(p.iseGiris ?? ""), l: Oge[] = [];
      for (let y = Number(bugun.slice(0, 4)); g && y <= Number(son.slice(0, 4)); y++) { const n = y - Number(g.slice(0, 4)), t = ayEkle(g, n * 12); if (n > 0 && icinde(t)) l.push({ ...p, kacinciYil: n, ...ek(Number(p.personelId), t) }); }
      return l;
    });
    case "dogum": {
      const d = new Map((await db.query<{ id: string; d: string }>(`SELECT id, ${T("dogum_tarihi")} AS d FROM personel p WHERE ${F} AND dogum_tarihi IS NOT NULL`, [firmalar])).rows.map((x) => [Number(x.id), x.d]));
      return (await calisan()).flatMap((p) => {
        const g = d.get(Number(p.personelId)), l: Oge[] = [];
        for (let y = Number(bugun.slice(0, 4)); g && y <= Number(son.slice(0, 4)); y++) { const t = ayEkle(g, (y - Number(g.slice(0, 4))) * 12); if (icinde(t)) l.push({ ...p, ...ek(Number(p.personelId), t) }); }
        return l;
      });
    }
    case "izinBitis": return kisili(db, await sql(`SELECT i.id, i.personel_id, i.tur, ${T("i.bitis")} AS t FROM personel_izni i JOIN personel p ON p.id = i.personel_id WHERE ${F} AND i.bitis BETWEEN $2::date AND $3::date`), (x) => ({ izinTuru: x.tur, ...ek(x.id, x.t) }));
    case "icraCevap": return kisili(db, await sql(`SELECT i.id, i.personel_id, i.dosya_no, i.icra_dairesi, ${T("i.cevap_son_tarihi")} AS t FROM icra_dosyasi i JOIN personel p ON p.id = i.personel_id WHERE ${F} AND i.durum = 'AÇIK' AND i.cevap_tarihi IS NULL AND i.cevap_son_tarihi BETWEEN $2::date AND $3::date`), (x) => ({ dosyaNo: x.dosya_no, icraDairesi: x.icra_dairesi, ...ek(x.id, x.t) }));
    case "arabuluculukToplanti": return (await sql(`SELECT p.id, p.firma_id, f.kod, p.personel_id, COALESCE(p.basvurucu, k.ad || ' ' || k.soyad) AS kim, ${T("p.toplanti_tarihi")} AS t FROM arabuluculuk p JOIN firma f ON f.id = p.firma_id LEFT JOIN personel k ON k.id = p.personel_id WHERE ${F} AND p.durum IN ('BAŞVURU','GÖRÜŞME') AND p.toplanti_tarihi BETWEEN $2::date AND $3::date`))
      .map((x) => ({ firmaId: Number(x.firma_id), firma: x.kod, personelId: sayi(x.personel_id), basvurucu: x.kim, ...ek(x.id, x.t) }));
    case "odemeVadesi": return (await sql(`SELECT p.id, p.firma_id, f.kod, p.baslik, p.tur, p.alici, p.tutar_kurus - p.odenen_kurus AS kalan, ${T("p.vade_tarihi")} AS t FROM finans_odeme p JOIN firma f ON f.id = p.firma_id WHERE ${F} AND p.durum NOT IN ('ODENDI','IPTAL') AND p.vade_tarihi BETWEEN $2::date AND $3::date ORDER BY p.vade_tarihi, p.id`))
      .map((x) => ({ firmaId: Number(x.firma_id), firma: x.kod, odemeBasligi: x.baslik, odemeTuru: x.tur, alici: x.alici, kalanTutar: tl(x.kalan), ...ek(x.id, x.t) }));
    case "taseronSozlesme": return (await sql(`SELECT s.id, p.firma_id, f.kod, tf.ad AS taseron, s.ad, s.otomatik_uzama, ${T("s.bitis")} AS t FROM taseron_sozlesme s JOIN taseron_iliski p ON p.id = s.iliski_id JOIN taseron_firma tf ON tf.id = p.taseron_firma_id JOIN firma f ON f.id = p.firma_id WHERE ${F} AND p.aktif AND s.bitis BETWEEN $2::date AND $3::date`))
      .map((x) => ({ firmaId: Number(x.firma_id), firma: x.kod, taseron: x.taseron, sozlesme: x.ad, otomatikUzama: evet(x.otomatik_uzama), ...ek(x.id, x.t) }));
    case "gorevSon": return (await gorevler(db, k, "g.durum <> 'BITTI' AND g.son_tarih BETWEEN $2::date AND $3::date", [bugun, son])).map(({ sonTarih, ...x }) => ({ ...x, ...ek(Number(x.gorevNo), String(sonTarih)) }));
    default: throw new Error(`Tanınmayan tarih konusu: ${konu}`);
  }
}

/** Deneme için olayın en son gerçek örneği (kimliğin gördüğü firmalardan). */
export async function olayOrnegi(db: Havuz, k: Kimlik, olay: string, akisFirma: number | null): Promise<Oge[]> {
  const firmalar = akisFirma !== null ? [akisFirma] : k.tumFirmalar ? null : [...k.firmalar], F = "($1::bigint[] IS NULL OR p.firma_id = ANY($1))";
  const son = async (sql: string) => sayi((await db.query<{ id: string }>(sql, [firmalar])).rows[0]?.id);
  if (olay === "kilit" || olay === "kilitKisi") {
    const d = (await db.query<{ firma_id: string; yil: number; ay: number }>("SELECT p.firma_id, d.yil, d.ay FROM bordro_donemi d JOIN sube p ON p.id = d.sube_id WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) AND d.durum = 'KİLİTLİ' ORDER BY d.yil DESC, d.ay DESC, p.firma_id LIMIT 1", [firmalar])).rows[0];
    return d ? (await kilitOlaylari(db, Number(d.firma_id), d.yil, d.ay))[olay] : [];
  }
  const id = olay === "giris" ? await son(`SELECT p.id FROM personel p WHERE ${F} ORDER BY p.ise_giris DESC, p.id DESC LIMIT 1`)
    : olay === "cikis" ? await son(`SELECT p.id FROM cikis_kaydi c JOIN personel p ON p.id = c.personel_id WHERE ${F} ORDER BY c.id DESC LIMIT 1`)
    : olay === "izin" ? await son(`SELECT i.id FROM personel_izni i JOIN personel p ON p.id = i.personel_id WHERE ${F} AND i.baslangic IS NOT NULL ORDER BY i.id DESC LIMIT 1`)
    : olay === "icra" ? await son(`SELECT i.id FROM icra_dosyasi i JOIN personel p ON p.id = i.personel_id WHERE ${F} ORDER BY i.id DESC LIMIT 1`) : null;
  if (id !== null) return { giris: girisOlayi, cikis: cikisOlayi, izin: izinOlayi, icra: icraOlayi }[olay as "giris"](db, id);
  const izle = IZLEMELER[olay];
  if (!izle) return [];
  return (await izle(db, new Date(Date.now() - 400 * 86_400_000), k)).filter((o) => !o.firmaId || firmalar === null || firmalar.includes(Number(o.firmaId))).slice(-1);
}
