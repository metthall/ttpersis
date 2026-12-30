/**
 * Ücretlendirme kanalları (`ucret:*`): zam ve sıkışma önizlemesinin verisi, ücret kararı (taslak → uygula → geri al).
 * Hesap `@bordro/db/ucret-zam` içindedir; ekran önizleme için, sunucu kayıt için aynı fonksiyonu çağırır. İstemcinin hesapladığı tutara güvenilmez.
 * Personel kartında tek bir geçerli ücret vardır ve kilitlenmemiş her ayın bordrosu karttan okur. Bu yüzden karar ancak şu durumda uygulanır:
 *   - işyerinin yürürlükten önceki bütün bordroları kilitli (yoksa eski ay yeni ücretle hesaplanırdı),
 *   - yürürlük ayı ve sonrası kilitli değil (kilitli aya dokunulmaz).
 * Firma kapsamı: kararın içindeki firmalardan birine bile erişimi olmayan kullanıcı kararı görmez.
 */
import { islem, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import { kurusa } from "@bordro/db/para";
import { degisenler, zamHesapla, type UcretKarari, type UcretKararOzeti, type UcretKisi, type UcretPersoneli, type ZamGirdisi, type ZamUyarisi } from "@bordro/db/ucret-zam";
import { hesapla, parametre } from "@bordro/motor";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { bantSql, GOREV_ADI, GOREV_ANAHTARI } from "./gorev-anahtar.js";
import { kayitGuncelleTx } from "./kayit.js";
import { islemOncesiYedek } from "./oneri.js";

export const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
export const idT = z.number().int().positive();
export const kurusT = z.number().int().positive().max(1e11);
export const yururlukT = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-01$/, "Yürürlük ayın 1'i olmalı");
const oranT = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "Oran 0 ile 999 arasında olmalı");
const matrisSatiri = z.object({ ALT: oranT, ORTA: oranT, UST: oranT }).strict();
const metinT = z.string().max(200).nullable();
const girdiT: z.ZodType<ZamGirdisi> = z.object({
  ayar: z.object({
    yururluk: yururlukT, oran: oranT, matris: z.object({ A: matrisSatiri, B: matrisSatiri, C: matrisSatiri, D: matrisSatiri }).strict().nullish(),
    tabanNetKurus: kurusT, tabanBrutKurus: kurusT, tamTl: z.boolean(),
    sikismaYuzde: z.number().int().min(0).max(100), kidemAy: z.number().int().min(1).max(120), sikismaDuzelt: z.boolean(),
  }).strict().refine((a) => a.tabanNetKurus < a.tabanBrutKurus, "Net asgari ücret brütten küçük olmalı"),
  kapsam: z.object({ firmaId: idT.nullable(), departman: metinT, gorev: metinT }).strict(),
  elle: z.record(z.string().regex(/^\d+$/), kurusT), haric: z.array(idT).max(20000),
}).strict();

/** Performans notu ayrı izne bağlıdır; izni olmayan nota göre zam hazırlayamaz (herkes sessizce tek oran alırdı). */
const notGorur = (k: Kimlik): boolean => izinVar(k, "kariyer.oku");
const bantJson = (t: string): string => `CASE WHEN ${t}.alt_kurus IS NOT NULL THEN json_build_object('altKurus', ${t}.alt_kurus, 'ortaKurus', ${t}.orta_kurus, 'ustKurus', ${t}.ust_kurus) END`;
const SAYILAR = ["personelId", "kisiId", "firmaId", "ucretKurus"] as const;
async function personelOku(q: Sorgulayici, k: Kimlik, yururluk: string, kararId: number | null, notOku = notGorur(k)): Promise<UcretKisi[]> {
  const r = await q.query<Record<string, unknown>>(
    `SELECT p.id AS "personelId", p.kisi_id AS "kisiId", p.firma_id AS "firmaId", f.kod AS "firmaKod", p.ad, p.soyad, p.sicil_no AS "sicilNo", s.ad AS "subeAd", l.ad AS "lokasyonAd",
            p.departman, ${GOREV_ADI} AS gorev, p.grup, p.sozlesme_turu AS sozlesme, to_char(COALESCE(p.kidem_baslangic, p.ise_giris),'YYYY-MM-DD') AS "kidemBaslangic",
            p.ucret_kurus AS "ucretKurus", p.ucret_tipi AS "ucretTipi", p.ucret_sekli AS "ucretSekli", p.tahakkuk_sekli AS "tahakkukSekli",
            (SELECT to_char(max(uk.yururluk),'YYYY-MM-DD') FROM ucret_karari_satiri us JOIN ucret_karari uk ON uk.id = us.karar_id
              WHERE us.personel_id = p.id AND uk.durum = 'UYGULANDI' AND uk.yururluk > $1::date - interval '6 months' AND uk.id IS DISTINCT FROM $3::bigint) AS "sonKarar",
            k.kod AS "kademeKod", n.harf, ${bantJson("bo")} AS "bantOnce", ${bantJson("by")} AS bant
       FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id
       LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
       LEFT JOIN gorev_kademesi gk ON gk.gorev_anahtar = ${GOREV_ANAHTARI} LEFT JOIN ucret_kademesi k ON k.id = gk.kademe_id
       ${bantSql("bo", "gk.kademe_id", "$1::date - 1")} ${bantSql("by", "gk.kademe_id", "$1::date")}
       LEFT JOIN performans_notu n ON $4 AND n.personel_id = p.id AND n.yil = EXTRACT(YEAR FROM $1::date) - 1
      WHERE p.ise_giris <= $1::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date) AND ($2::bigint[] IS NULL OR p.firma_id = ANY($2::bigint[]))
      ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, [yururluk, firmaSuzgeci(k), kararId, notOku]);
  return r.rows.map((x) => { for (const a of SAYILAR) if (x[a] != null) x[a] = Number(x[a]); return x as unknown as UcretKisi; });
}

/** Yürürlük yılının asgari ücreti programda varsa (yoksa kullanıcı ekranda girer; önceki yılın tutarı sessizce kullanılmaz). */
function tabanOku(yururluk: string): UcretPersoneli["taban"] {
  const yil = Number(yururluk.slice(0, 4)), ay = Number(yururluk.slice(5, 7));
  const set = parametre(yil, ay);
  if (!set.baslangic.startsWith(`${yil}-`)) return null;
  return { brutKurus: kurusa(set.asgariBrut), netKurus: kurusa(hesapla({ yil, ay, ucret: set.asgariBrut, tahakkukSekli: "BRÜT" }, set).netOdenecek) };
}

interface KararKaydi { id: number; ad: string; yururluk: string; durum: UcretKararOzeti["durum"]; surum: number; girdi: ZamGirdisi }
async function kararKilitle(q: Istemci, k: Kimlik, id: number): Promise<KararKaydi> {
  const r = (await q.query<KararKaydi>("SELECT id, ad, to_char(yururluk,'YYYY-MM-DD') AS yururluk, durum, surum, girdi FROM ucret_karari WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (r) {
    const f = (await q.query<{ firma_id: number }>("SELECT DISTINCT firma_id FROM ucret_karari_satiri WHERE karar_id = $1", [id])).rows;
    if (f.every((x) => firmaErisimi(k, Number(x.firma_id)))) return { ...r, id: Number(r.id), surum: Number(r.surum) };
  }
  throw new HttpHatasi(404, "bulunamadi", "Ücret kararı bulunamadı");
}
const durumBekle = (r: KararKaydi, durum: KararKaydi["durum"], m: string): void => { if (r.durum !== durum) throw new HttpHatasi(409, "karar-durumu", m); };

const OZET = `SELECT k.id, k.ad, to_char(k.yururluk,'YYYY-MM-DD') AS yururluk, k.durum, k.surum, k.olusturan, k.guncelleme, k.uygulayan, k.uygulama_zamani AS "uygulamaZamani", k.geri_alan AS "geriAlan",
    count(s.personel_id)::int AS kisi,
    COALESCE(sum((s.yeni_kurus - s.eski_kurus) * CASE s.ucret_sekli WHEN 'GÜNLÜK' THEN 30 ELSE 1 END) FILTER (WHERE s.tahakkuk_sekli = 'NET'), 0)::text AS "farkNetKurus",
    COALESCE(sum((s.yeni_kurus - s.eski_kurus) * CASE s.ucret_sekli WHEN 'GÜNLÜK' THEN 30 ELSE 1 END) FILTER (WHERE s.tahakkuk_sekli = 'BRÜT'), 0)::text AS "farkBrutKurus"
  FROM ucret_karari k JOIN ucret_karari_satiri s ON s.karar_id = k.id`;
const zaman = (d: unknown): string | null => (d instanceof Date ? d.toISOString() : (d as string | null));
const ozet = (r: Record<string, unknown>): UcretKararOzeti => ({
  ...(r as unknown as UcretKararOzeti), id: Number(r.id), surum: Number(r.surum), farkNetKurus: Number(r.farkNetKurus), farkBrutKurus: Number(r.farkBrutKurus),
  guncelleme: zaman(r.guncelleme)!, uygulamaZamani: zaman(r.uygulamaZamani),
});

const ayAdi = (y: number, a: number): string => `${String(a).padStart(2, "0")}.${y}`;
/** Karardaki kişilerin işyerlerinde bordro kilitlerini denetler (dosya başındaki kural). `geriAl`: yalnız yürürlük ve sonrası kilitli olmamalı. */
async function bordroKapisi(q: Istemci, kararId: number, yururluk: string, geriAl: boolean): Promise<void> {
  const yil = Number(yururluk.slice(0, 4)), ay = Number(yururluk.slice(5, 7)), sira = yil * 12 + ay - 1;
  const r = (await q.query<{ firma: string; sube: string; yil: number | null; ay: number | null; durum: string | null }>(
    `SELECT f.kod AS firma, s.ad AS sube, d.yil, d.ay, d.durum
       FROM (SELECT DISTINCT p.sube_id FROM ucret_karari_satiri u JOIN personel p ON p.id = u.personel_id WHERE u.karar_id = $1) x
       JOIN sube s ON s.id = x.sube_id JOIN firma f ON f.id = s.firma_id JOIN bordro_donemi d ON d.sube_id = s.id
      ORDER BY f.kod, s.ad, d.yil, d.ay FOR SHARE OF d`, [kararId])).rows.map((x) => ({ ...x, sira: Number(x.yil) * 12 + Number(x.ay) - 1 }));
  const say = (l: typeof r): string => { const m = [...new Set(l.map((x) => `${x.firma} ${x.sube} ${ayAdi(Number(x.yil), Number(x.ay))}`))]; return m.slice(0, 5).join(", ") + (m.length > 5 ? ` ve ${m.length - 5} dönem daha` : ""); };
  const kilitli = r.filter((x) => x.sira >= sira && x.durum === "KİLİTLİ");
  if (kilitli.length) throw new HttpHatasi(409, "ay-kilitli", `Yürürlük ayı ya da sonrası kilitli: ${say(kilitli)}. Kilitli aya dokunulmaz.`);
  if (geriAl) return;
  const acik = r.filter((x) => x.sira < sira && x.durum !== "KİLİTLİ");
  if (acik.length) throw new HttpHatasi(409, "onceki-ay-acik", `Önce şu bordroları kilitleyin: ${say(acik)}. Kilitlenmemiş ay yeni ücretle hesaplanır.`);
  // Bordrosu programda tutulan işyerinde bir önceki ay hiç kaydedilmemişse o ay da yeni ücretle hesaplanırdı.
  const oncekiYil = Math.floor((sira - 1) / 12), oncekiAy = ((sira - 1) % 12) + 1;
  const subeler = [...new Set(r.filter((x) => x.sira < sira).map((x) => `${x.firma} ${x.sube}`))];
  const eksik = subeler.filter((s) => !r.some((x) => `${x.firma} ${x.sube}` === s && x.sira === sira - 1));
  if (eksik.length) throw new HttpHatasi(409, "onceki-ay-acik", `${ayAdi(oncekiYil, oncekiAy)} bordrosu henüz yapılmamış: ${eksik.slice(0, 5).join(", ")}. Önce o ayı hesaplayıp kilitleyin.`);
}

/** Nota göre hazırlanan taslak, sonradan değişen not ya da bantla farklı sonuç veriyorsa uygulanmaz. */
async function notlarAyniMi(q: Istemci, k: Kimlik, karar: KararKaydi): Promise<void> {
  const satirlar = zamHesapla(await personelOku(q, k, karar.yururluk, karar.id, true), karar.girdi).satirlar, simdi = new Map(satirlar.map((s) => [s.kisi.personelId, s.yeniKurus]));
  // Kartı değişmiş ya da ayrılmış kişiyi kartlaraYaz kendi iletisiyle söyler.
  const farkli = (await q.query<{ id: number; yeni: string; ad: string }>(
    `SELECT u.personel_id AS id, u.yeni_kurus::text AS yeni, p.ad || ' ' || p.soyad AS ad FROM ucret_karari_satiri u JOIN personel p ON p.id = u.personel_id
      WHERE u.karar_id = $1 AND p.ucret_kurus = u.eski_kurus AND p.ucret_sekli = u.ucret_sekli AND p.tahakkuk_sekli = u.tahakkuk_sekli ORDER BY 3`, [karar.id])).rows
    .filter((s) => simdi.has(Number(s.id)) && simdi.get(Number(s.id)) !== Number(s.yeni)).map((s) => s.ad);
  // Taslakta zam almayan (ör. D, %0) ama yeni notuyla alacak olanlar
  const karardaki = (await q.query<{ p: number; f: number }>("SELECT personel_id AS p, firma_id AS f FROM ucret_karari_satiri WHERE karar_id = $1", [karar.id])).rows;
  const kisiler = new Set(karardaki.map((x) => Number(x.p))), firmalar = new Set(karardaki.map((x) => Number(x.f)));
  farkli.push(...satirlar.filter((s) => !s.haric && s.farkKurus !== 0 && s.kisi.harf && !kisiler.has(s.kisi.personelId) && firmalar.has(s.kisi.firmaId)).map((s) => `${s.kisi.ad} ${s.kisi.soyad}`));
  if (farkli.length) throw new HttpHatasi(409, "hesap-degismis", `Taslaktan sonra performans notu, bant ya da kart değişmiş; ${farkli.length} kişinin zammı artık farklı: ${farkli.slice(0, 5).join(", ")}${farkli.length > 5 ? "…" : ""}. Taslağı açıp yeniden kaydedin.`);
}

/** Kararı kartlara yazar. `ileri`: eski → yeni; değilse geri alma. Kart karardan sonra değiştiyse hiçbir şey yazılmaz. */
async function kartlaraYaz(c: Ctx, q: Istemci, karar: KararKaydi, ileri: boolean): Promise<number> {
  const k = c.kimlik!;
  const satirlar = (await q.query<{ personel_id: number; hedef: string; hedef_tipi: string; eski_tipi: string; yeni_tipi: string; uyar: boolean; ad: string }>(
    `SELECT u.personel_id, u.eski_tipi, u.yeni_tipi, p.ad || ' ' || p.soyad AS ad,
            (CASE WHEN $2 THEN u.yeni_kurus ELSE u.eski_kurus END)::text AS hedef, CASE WHEN $2 THEN u.yeni_tipi ELSE u.eski_tipi END AS hedef_tipi,
            (p.ucret_kurus = CASE WHEN $2 THEN u.eski_kurus ELSE u.yeni_kurus END AND p.ucret_tipi = CASE WHEN $2 THEN u.eski_tipi ELSE u.yeni_tipi END
              AND p.ucret_sekli = u.ucret_sekli AND p.tahakkuk_sekli = u.tahakkuk_sekli AND p.firma_id = u.firma_id
              AND (NOT $2 OR p.isten_cikis IS NULL OR p.isten_cikis >= $3::date)) AS uyar
       FROM ucret_karari_satiri u JOIN personel p ON p.id = u.personel_id WHERE u.karar_id = $1 ORDER BY u.personel_id FOR UPDATE OF p`, [karar.id, ileri, karar.yururluk])).rows;
  const degisen = satirlar.filter((s) => !s.uyar);
  if (degisen.length) {
    throw new HttpHatasi(409, "kart-degismis", `${degisen.length} kişinin kartı bu karardan sonra değişmiş: ${degisen.slice(0, 5).map((s) => s.ad).join(", ")}${degisen.length > 5 ? "…" : ""}. ${ileri ? "Taslağı açıp yeniden kaydedin." : "Geri alma yapılmadı; bu kişileri kartlarından düzeltin."}`);
  }
  for (const s of satirlar) {
    await kayitGuncelleTx(c.db, q, k, "personel", Number(s.personel_id), { ucret_kurus: Number(s.hedef), ...(s.eski_tipi === s.yeni_tipi ? {} : { ucret_tipi: s.hedef_tipi }) }, c.ip, "SİSTEM",
      { tarih: karar.yururluk, aciklama: `${ileri ? "Ücret kararı" : "Ücret kararı geri alındı"}: ${karar.ad}` });
  }
  return satirlar.length;
}

export const ucretKanallari = {
  async personel(c: Ctx, a: unknown[]): Promise<UcretPersoneli> {
    const yururluk = dogrula(yururlukT, a[0]);
    return { kisiler: await personelOku(c.db, c.kimlik!, yururluk, null), taban: tabanOku(yururluk) };
  },

  async kararlar(c: Ctx): Promise<UcretKararOzeti[]> {
    return (await c.db.query<Record<string, unknown>>(`${OZET} GROUP BY k.id HAVING $1::bigint[] IS NULL OR bool_and(s.firma_id = ANY($1::bigint[])) ORDER BY k.yururluk DESC, k.id DESC LIMIT 200`, [firmaSuzgeci(c.kimlik!)])).rows.map(ozet);
  },

  async karar(c: Ctx, a: unknown[]): Promise<UcretKarari> {
    const id = dogrula(idT, a[0]);
    const r = (await c.db.query<Record<string, unknown>>(`${OZET} WHERE k.id = $1 GROUP BY k.id HAVING $2::bigint[] IS NULL OR bool_and(s.firma_id = ANY($2::bigint[]))`, [id, firmaSuzgeci(c.kimlik!)])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Ücret kararı bulunamadı");
    const girdi = (await c.db.query<{ girdi: ZamGirdisi }>("SELECT girdi FROM ucret_karari WHERE id = $1", [id])).rows[0]!.girdi;
    // Tablo ile eski/yeni ücretin yan yana gelmesi kişinin notunu ele verir.
    if (girdi.ayar.matris && !notGorur(c.kimlik!)) throw new HttpHatasi(403, "izin-yok", "Bu karar performans notuna göre hazırlanmış; ayrıntısı için performans notlarını görme izni gerekir");
    const satirlar = (await c.db.query<Record<string, unknown>>(
      `SELECT u.personel_id AS "personelId", f.kod AS "firmaKod", p.ad, p.soyad, COALESCE(g.ad, p.gorev) AS gorev, u.ucret_sekli AS "ucretSekli", u.tahakkuk_sekli AS "tahakkukSekli",
              u.eski_kurus AS "eskiKurus", u.yeni_kurus AS "yeniKurus", u.uyarilar
         FROM ucret_karari_satiri u JOIN personel p ON p.id = u.personel_id JOIN firma f ON f.id = u.firma_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
        WHERE u.karar_id = $1 ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, [id])).rows
      .map((x) => ({ ...x, personelId: Number(x.personelId), eskiKurus: Number(x.eskiKurus), yeniKurus: Number(x.yeniKurus), uyarilar: x.uyarilar as ZamUyarisi[] }) as unknown as UcretKarari["satirlar"][number]);
    return { ...ozet(r), girdi, satirlar };
  },

  async kararKaydet(c: Ctx, a: unknown[]): Promise<{ id: number; surum: number }> {
    const ad = dogrula(z.string().trim().min(1, "Karara ad verin").max(120), a[0]);
    const girdi = dogrula(girdiT, a[1]);
    const eskiId = a[2] == null ? null : dogrula(idT, a[2]), surum = eskiId === null ? 0 : dogrula(idT, a[3]);
    const k = c.kimlik!;
    if (girdi.kapsam.firmaId !== null && !firmaErisimi(k, girdi.kapsam.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    if (girdi.ayar.matris && !notGorur(k)) throw new HttpHatasi(403, "izin-yok", "Nota göre zam için performans notlarını görme izni gerekir");
    return islem(c.db, async (q) => {
      if (eskiId !== null) {
        const e = await kararKilitle(q, k, eskiId);
        durumBekle(e, "TASLAK", "Yalnız taslak değiştirilebilir");
        if (e.surum !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Taslak başkası tarafından değiştirilmiş; yeniden açın", { guncelSurum: e.surum });
      }
      const satirlar = degisenler(zamHesapla(await personelOku(q, k, girdi.ayar.yururluk, eskiId), girdi));
      if (!satirlar.length) throw new HttpHatasi(422, "bos-karar", "Ücreti değişen kimse yok; oranı ve kapsamı kontrol edin");
      const r = eskiId === null
        ? (await q.query<{ id: number; surum: number }>("INSERT INTO ucret_karari (ad, yururluk, girdi, olusturan) VALUES ($1,$2,$3,$4) RETURNING id, surum", [ad, girdi.ayar.yururluk, JSON.stringify(girdi), k.kullaniciAdi])).rows[0]!
        : (await q.query<{ id: number; surum: number }>("UPDATE ucret_karari SET ad=$2, yururluk=$3, girdi=$4, surum=surum+1, guncelleme=now() WHERE id=$1 RETURNING id, surum", [eskiId, ad, girdi.ayar.yururluk, JSON.stringify(girdi)])).rows[0]!;
      const id = Number(r.id);
      await q.query("DELETE FROM ucret_karari_satiri WHERE karar_id = $1", [id]);
      await q.query(
        `INSERT INTO ucret_karari_satiri (karar_id, personel_id, firma_id, ucret_sekli, tahakkuk_sekli, eski_kurus, yeni_kurus, eski_tipi, yeni_tipi, uyarilar)
         SELECT $1, x.p, x.f, x.us, x.ts, x.e, x.y, x.et, x.yt, ARRAY(SELECT jsonb_array_elements_text(x.u))
           FROM jsonb_to_recordset($2::jsonb) AS x(p bigint, f bigint, us text, ts text, e bigint, y bigint, et text, yt text, u jsonb)`,
        [id, JSON.stringify(satirlar.map((s) => ({ p: s.kisi.personelId, f: s.kisi.firmaId, us: s.kisi.ucretSekli, ts: s.kisi.tahakkukSekli, e: s.eskiKurus, y: s.yeniKurus, et: s.kisi.ucretTipi, yt: s.yeniTipi, u: s.uyarilar })))]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ucret_karari", kayitId: id, islem: eskiId === null ? "EKLE" : "GÜNCELLE", yeni: { ad, yururluk: girdi.ayar.yururluk, oran: girdi.ayar.oran, ...(girdi.ayar.matris ? { matris: girdi.ayar.matris } : {}), kisi: satirlar.length }, ip: c.ip });
      return { id, surum: Number(r.surum) };
    });
  },

  async kararSil(c: Ctx, a: unknown[]): Promise<null> {
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const e = await kararKilitle(q, c.kimlik!, id);
      durumBekle(e, "TASLAK", "Uygulanmış karar silinmez; geri alınabilir");
      await q.query("DELETE FROM ucret_karari WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ucret_karari", kayitId: id, islem: "SİL", eski: { ad: e.ad, yururluk: e.yururluk }, ip: c.ip });
    });
    return null;
  },

  async kararUygula(c: Ctx, a: unknown[]): Promise<{ kisi: number; yedek: string }> {
    const id = dogrula(idT, a[0]), surum = dogrula(idT, a[1]), k = c.kimlik!;
    const denetle = async (q: Istemci): Promise<KararKaydi> => {
      const e = await kararKilitle(q, k, id);
      durumBekle(e, "TASLAK", "Bu karar zaten uygulanmış");
      if (e.surum !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Taslak başkası tarafından değiştirilmiş; yeniden açın", { guncelSurum: e.surum });
      const alti = (await q.query<{ ad: string }>("SELECT p.ad || ' ' || p.soyad AS ad FROM ucret_karari_satiri u JOIN personel p ON p.id = u.personel_id WHERE u.karar_id = $1 AND 'TABAN_ALTI' = ANY(u.uyarilar) ORDER BY 1", [id])).rows;
      if (alti.length) throw new HttpHatasi(422, "asgari-alti", `${alti.length} kişinin yeni ücreti asgari ücretin altında: ${alti.slice(0, 5).map((x) => x.ad).join(", ")}. Taslakta düzeltin ya da hariç tutun.`);
      if (e.girdi.ayar.matris) await notlarAyniMi(q, k, e);
      await bordroKapisi(q, id, e.yururluk, false);
      return e;
    };
    await islem(c.db, denetle);   // yedek uzun sürebilir: engel varsa önce söyle
    const yedek = await islemOncesiYedek(c);
    const kisi = await islem(c.db, async (q) => {
      const e = await denetle(q);
      const n = await kartlaraYaz(c, q, e, true);
      await q.query("UPDATE ucret_karari SET durum='UYGULANDI', uygulayan=$2, uygulama_zamani=now(), guncelleme=now() WHERE id=$1", [id, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ucret_karari", kayitId: id, islem: "GÜNCELLE", olay: "UCRET_KARARI_UYGULANDI", yeni: { ad: e.ad, yururluk: e.yururluk, kisi: n }, ip: c.ip });
      return n;
    });
    return { kisi, yedek };
  },

  async kararGeriAl(c: Ctx, a: unknown[]): Promise<{ kisi: number; yedek: string }> {
    const id = dogrula(idT, a[0]), k = c.kimlik!;
    const denetle = async (q: Istemci): Promise<KararKaydi> => {
      const e = await kararKilitle(q, k, id);
      durumBekle(e, "UYGULANDI", "Yalnız uygulanmış karar geri alınır");
      await bordroKapisi(q, id, e.yururluk, true);
      return e;
    };
    await islem(c.db, denetle);
    const yedek = await islemOncesiYedek(c);
    const kisi = await islem(c.db, async (q) => {
      const e = await denetle(q);
      const n = await kartlaraYaz(c, q, e, false);
      await q.query("UPDATE ucret_karari SET durum='GERI_ALINDI', geri_alan=$2, geri_alma_zamani=now(), guncelleme=now() WHERE id=$1", [id, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ucret_karari", kayitId: id, islem: "GÜNCELLE", olay: "UCRET_KARARI_GERI_ALINDI", yeni: { ad: e.ad, yururluk: e.yururluk, kisi: n }, ip: c.ip });
      return n;
    });
    return { kisi, yedek };
  },
};
