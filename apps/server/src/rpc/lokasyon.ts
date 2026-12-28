/**
 * Ortak lokasyon kataloğu kanalları (`lokasyon:*`): tipler, gruplamalı gruplar, grup üyelikleri, harici isim eşleştirme.
 * Kurallar packages/db/src/lokasyon.ts ile aynıdır. Sunucuda ek olarak: okuma `firma.oku`, yazma `parametre.yaz` (kayit:lokasyon ile aynı),
 * lokasyon kayıtlarına YALNIZ erişilebilir firmalar için dokunulur (başka firmanın lokasyonu "yok" gibi davranır), her yazma denetim izine yazılır.
 * `lokasyon:eslesmeSablon` (yerel kaydetme penceresi) sunucuda yoktur (AÇIK); `lokasyon:eslesmeExcelOku` yüklenen dosya kimliğini alır (POST /api/yukle?amac=lokasyon).
 */
import { hariciAdlar } from "./pdks-lokasyon.js";
import { lokasyonEslesmeSablonExcel } from "./sablon-excel.js";
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { sade } from "@bordro/db/ice-alanlar";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const oku = (k: Kimlik): void => { if (!izinVar(k, "firma.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (firma.oku)"); };
const yaz = (k: Kimlik): void => { if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)"); };
const tr = (s: string): string => s.trim().toLocaleUpperCase("tr-TR");
const kimlik = z.number().int().positive();
const iso = (r: Record<string, unknown>): Record<string, unknown> => ({ ...r, olusturma: r.olusturma instanceof Date ? r.olusturma.toISOString() : r.olusturma });
const erisilebilirMi = (k: Kimlik, firmaId: unknown): boolean => k.tumFirmalar || firmaErisimi(k, Number(firmaId));

/** Erişilebilir firmalardaki lokasyonlar (kod anahtarıyla). */
async function lokasyonlar(db: Havuz | Istemci, k: Kimlik): Promise<{ id: number; firma_id: number; kod: string; ad: string }[]> {
  const r = await db.query<{ id: number; firma_id: number; kod: string; ad: string }>("SELECT id, firma_id, kod, ad FROM lokasyon ORDER BY id");
  return r.rows.filter((l) => erisilebilirMi(k, l.firma_id));
}
const kodHaritasi = (liste: { id: number; firma_id: number; kod: string; ad: string }[]): Map<string, { id: number; firma_id: number; kod: string; ad: string }> => {
  const h = new Map<string, { id: number; firma_id: number; kod: string; ad: string }>();
  for (const l of liste) { const a = tr(l.kod); if (a && !h.has(a)) h.set(a, l); }
  return h;
};

const tipSema = z.object({
  kod: z.string().max(40), ad: z.string().max(120), gruplamali: z.boolean(), coklu_uyelik: z.boolean().optional(),
  aciklama: z.string().max(500).nullish(), sira: z.number().int().min(0).max(100000).optional(), aktif: z.boolean().optional(),
}).strict();
const grupSema = z.object({
  tip_id: kimlik, ust_id: kimlik.nullish(), kod: z.string().max(40), ad: z.string().max(120), aciklama: z.string().max(500).nullish(), aktif: z.boolean().optional(),
}).strict();
const satirlarSema = z.array(z.object({ kod: z.unknown(), ad: z.unknown() })).max(5000);

async function donguVarMi(q: Istemci, id: number, adayUstId: number): Promise<boolean> {
  let simdiki: number | null = adayUstId; const gorulen = new Set<number>([id]);
  while (simdiki !== null) {
    if (gorulen.has(simdiki)) return true;
    gorulen.add(simdiki);
    const ust: { ust_id: number | null } | undefined = (await q.query<{ ust_id: number | null }>("SELECT ust_id FROM lokasyon_grup WHERE id = $1", [simdiki])).rows[0];
    simdiki = ust?.ust_id ?? null;
  }
  return false;
}

async function kaynakKaydetTx(q: Istemci, k: Kimlik, ip: string | null, ad: string, id?: number): Promise<number> {
  const temiz = ad.trim();
  if (!temiz) throw new HttpHatasi(422, "gecersiz-girdi", "Kaynak sütun adı boş olamaz");
  const cakisan = (await q.query("SELECT id FROM lokasyon_kaynak WHERE upper(trim(ad)) = upper($1) AND ($2::bigint IS NULL OR id <> $2)", [temiz, id ?? null])).rows[0];
  if (cakisan) throw new HttpHatasi(409, "tekrar-kayit", `"${temiz}" adında bir eşleştirme sütunu zaten var`);
  if (id) {
    const eski = (await q.query("SELECT * FROM lokasyon_kaynak WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Eşleştirme sütunu bulunamadı");
    await q.query("UPDATE lokasyon_kaynak SET ad = $2 WHERE id = $1", [id, temiz]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_kaynak", kayitId: id, islem: "GÜNCELLE", eski: { ad: eski.ad }, yeni: { ad: temiz }, ip });
    return id;
  }
  const maks = Number((await q.query<{ s: number | null }>("SELECT max(sira) AS s FROM lokasyon_kaynak")).rows[0]!.s ?? 30);
  const yeni = Number((await q.query<{ id: number }>("INSERT INTO lokasyon_kaynak (ad, sira) VALUES ($1,$2) RETURNING id", [temiz, maks + 10])).rows[0]!.id);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_kaynak", kayitId: yeni, islem: "EKLE", yeni: { ad: temiz }, ip });
  return yeni;
}

interface Onizleme { dosya: string; onerilenAd: string; toplamSatir: number; eslesen: Array<{ kod: string; ortakAd: string; hariciAd: string; lokasyonId: number }>; atlananBos: number; bulunamayanKodlar: string[]; cakisanAdlar: string[] }
interface IceKaynak { basliklar: string[]; satirlar: Array<{ h: Array<string | number | null> }> }
function sutunBul(basliklar: string[], adaylar: string[], varsayilan: number): number {
  const norm = basliklar.map((b) => sade(b));
  for (const a of adaylar) { const i = norm.indexOf(a); if (i >= 0) return i; }
  return varsayilan < basliklar.length ? varsayilan : -1;
}

export const lokasyonKanallari = {
  /** `lokasyon:eslesmeSablon` → boş Lokasyon Eşleştirme şablonu (kullanıcının erişebildiği firmaların lokasyon kodlarıyla; base64). */
  async eslesmeSablon(db: Havuz, k: Kimlik) {
    const katalog = await lokasyonKanallari.katalog(db, k) as unknown as Array<{ kod: string; ad: string; firmaKod: string; aktif: number }>;
    return { dosyaAdi: "Lokasyon Eşleştirme Şablonu.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: (await lokasyonEslesmeSablonExcel(katalog)).toString("base64") };
  },
  async katalog(db: Havuz, k: Kimlik) {
    oku(k);
    const l = await db.query(
      `SELECT l.id, l.firma_id, f.kod AS "firmaKod", l.kod, l.ad, l.birim, l.konsept, l.kategori, l.bolge, l.derece, l.il, l.m2, l.norm_kadro, l.durum, l.adres, l.aktif
         FROM lokasyon l JOIN firma f ON f.id = l.firma_id ORDER BY l.kod, l.id`);
    const uyeler = (await db.query(
      `SELECT u.lokasyon_id, g.id AS grup_id, g.tip_id, t.ad AS tip_ad, g.kod AS grup_kod, g.ad AS grup_ad
         FROM lokasyon_grup_uye u JOIN lokasyon_grup g ON g.id = u.grup_id JOIN lokasyon_tipi t ON t.id = g.tip_id ORDER BY t.sira, t.ad, g.kod`)).rows;
    const harita = new Map<number, unknown[]>();
    for (const u of uyeler) (harita.get(Number(u.lokasyon_id)) ?? harita.set(Number(u.lokasyon_id), []).get(Number(u.lokasyon_id))!).push({ grupId: u.grup_id, tipId: u.tip_id, tipAd: u.tip_ad, grupKod: u.grup_kod, grupAd: u.grup_ad });
    return l.rows.filter((x) => erisilebilirMi(k, x.firma_id)).map((x) => ({ ...x, aktif: x.aktif ? 1 : 0, gruplar: harita.get(Number(x.id)) ?? [] }));
  },

  async tipListe(db: Havuz, k: Kimlik) {
    oku(k);
    return (await db.query("SELECT * FROM lokasyon_tipi ORDER BY sira, ad, id")).rows.map(iso);
  },

  async tipKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    yaz(k);
    const g = dogrula(tipSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    const kod = tr(g.kod), ad = g.ad.trim();
    if (!kod) throw new HttpHatasi(422, "gecersiz-girdi", "Lokasyon tipi kodu boş olamaz");
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Lokasyon tipi adı boş olamaz");
    return islem(db, async (q) => {
      const eski = id ? (await q.query("SELECT * FROM lokasyon_tipi WHERE id = $1 FOR UPDATE", [id])).rows[0] : undefined;
      if (id && !eski) throw new HttpHatasi(404, "bulunamadi", "Lokasyon tipi bulunamadı");
      if (eski?.sistem === 1 && kod !== eski.kod) throw new HttpHatasi(409, "sistem-kaydi", "Sistem lokasyon tipinin kodu değiştirilemez");
      const gruplamali = eski?.sistem === 1 ? 0 : (g.gruplamali ? 1 : 0);
      const coklu = g.coklu_uyelik ? 1 : 0;
      const aciklama = g.aciklama?.trim() || null;
      const sira = g.sira ?? Number(eski?.sira ?? 100);
      const aktif = g.aktif === undefined ? Number(eski?.aktif ?? 1) : (g.aktif ? 1 : 0);
      if ((await q.query("SELECT id FROM lokasyon_tipi WHERE upper(trim(kod)) = upper($1) AND ($2::bigint IS NULL OR id <> $2)", [kod, id ?? null])).rowCount) throw new HttpHatasi(409, "tekrar-kayit", `"${kod}" kodlu lokasyon tipi zaten var`);
      const yeni = { kod, ad, gruplamali, coklu_uyelik: coklu, aciklama, sira, aktif };
      if (id) {
        await q.query("UPDATE lokasyon_tipi SET kod=$2, ad=$3, gruplamali=$4, coklu_uyelik=$5, aciklama=$6, sira=$7, aktif=$8 WHERE id=$1", [id, kod, ad, gruplamali, coklu, aciklama, sira, aktif]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_tipi", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        return id;
      }
      const yid = Number((await q.query<{ id: number }>("INSERT INTO lokasyon_tipi (kod, ad, gruplamali, coklu_uyelik, sistem, aciklama, sira, aktif) VALUES ($1,$2,$3,$4,0,$5,$6,$7) RETURNING id", [kod, ad, gruplamali, coklu, aciklama, sira, aktif])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_tipi", kayitId: yid, islem: "EKLE", yeni, ip });
      return yid;
    });
  },

  async tipSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    yaz(k);
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = (await q.query("SELECT * FROM lokasyon_tipi WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) return;
      if (eski.sistem === 1) throw new HttpHatasi(409, "sistem-kaydi", "Sistem lokasyon tipleri silinemez");
      await q.query("DELETE FROM lokasyon_tipi WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_tipi", kayitId: id, islem: "SİL", eski, ip });
    });
    return null;
  },

  async grupListe(db: Havuz, k: Kimlik, a: unknown[]) {
    oku(k);
    const tipId = a[0] === undefined || a[0] === null ? undefined : dogrula(kimlik, a[0]);
    const gruplar = (await db.query(
      `SELECT g.*, t.kod AS "tipKod", t.ad AS "tipAd" FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id = g.tip_id
        ${tipId !== undefined ? "WHERE g.tip_id = $1 ORDER BY g.kod, g.id" : "ORDER BY t.sira, t.ad, g.kod, g.id"}`, tipId !== undefined ? [tipId] : [])).rows;
    const erisim = new Set((await lokasyonlar(db, k)).map((l) => Number(l.id)));
    const uyeler = (await db.query<{ grup_id: number; lokasyon_id: number }>("SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye ORDER BY lokasyon_id")).rows;
    const harita = new Map<number, number[]>();
    for (const u of uyeler) if (erisim.has(Number(u.lokasyon_id))) (harita.get(Number(u.grup_id)) ?? harita.set(Number(u.grup_id), []).get(Number(u.grup_id))!).push(Number(u.lokasyon_id));
    return gruplar.map((g) => ({ ...iso(g), uyeIds: harita.get(Number(g.id)) ?? [] }));
  },

  async grupKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    yaz(k);
    const g = dogrula(grupSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    const kod = tr(g.kod), ad = g.ad.trim();
    if (!kod) throw new HttpHatasi(422, "gecersiz-girdi", "Grup kodu boş olamaz");
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Grup adı boş olamaz");
    return islem(db, async (q) => {
      const tip = (await q.query("SELECT * FROM lokasyon_tipi WHERE id = $1", [g.tip_id])).rows[0];
      if (!tip) throw new HttpHatasi(404, "bulunamadi", "Lokasyon tipi bulunamadı");
      if (tip.gruplamali !== 1) throw new HttpHatasi(409, "gruplamali-degil", "Yalnız gruplamalı lokasyon tiplerine grup eklenebilir");
      const ustId = g.ust_id ?? null;
      if (ustId !== null) {
        const ust = (await q.query("SELECT id, tip_id FROM lokasyon_grup WHERE id = $1", [ustId])).rows[0];
        if (!ust || Number(ust.tip_id) !== Number(tip.id)) throw new HttpHatasi(422, "gecersiz-girdi", "Üst grup aynı lokasyon tipinde olmalı");
        if (id && await donguVarMi(q, id, ustId)) throw new HttpHatasi(422, "gecersiz-girdi", "Üst grup seçiminde döngü oluşturulamaz");
      }
      if ((await q.query("SELECT id FROM lokasyon_grup WHERE tip_id = $1 AND upper(trim(kod)) = upper($2) AND ($3::bigint IS NULL OR id <> $3)", [tip.id, kod, id ?? null])).rowCount) throw new HttpHatasi(409, "tekrar-kayit", `Bu tipte "${kod}" kodlu grup zaten var`);
      const aciklama = g.aciklama?.trim() || null; const aktif = g.aktif === undefined ? 1 : (g.aktif ? 1 : 0);
      const yeni = { tip_id: Number(tip.id), ust_id: ustId, kod, ad, aciklama, aktif };
      if (id) {
        const eski = (await q.query("SELECT * FROM lokasyon_grup WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!eski) throw new HttpHatasi(404, "bulunamadi", "Lokasyon grubu bulunamadı");
        await q.query("UPDATE lokasyon_grup SET tip_id=$2, ust_id=$3, kod=$4, ad=$5, aciklama=$6, aktif=$7 WHERE id=$1", [id, yeni.tip_id, ustId, kod, ad, aciklama, aktif]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_grup", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        return id;
      }
      const yid = Number((await q.query<{ id: number }>("INSERT INTO lokasyon_grup (tip_id, ust_id, kod, ad, aciklama, aktif) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [yeni.tip_id, ustId, kod, ad, aciklama, aktif])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_grup", kayitId: yid, islem: "EKLE", yeni, ip });
      return yid;
    });
  },

  async grupSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    yaz(k);
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = (await q.query("SELECT * FROM lokasyon_grup WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) return;
      await q.query("DELETE FROM lokasyon_grup WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_grup", kayitId: id, islem: "SİL", eski, ip });
    });
    return null;
  },

  /** Üyelik kümesi YALNIZ erişilebilir firmaların lokasyonları için değişir; erişilemeyen firmaların üyelikleri korunur. */
  async grupUyeleri(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    yaz(k);
    const grupId = dogrula(kimlik, a[0]);
    const ids = [...new Set(dogrula(z.array(kimlik).max(5000), a[1]))];
    await islem(db, async (q) => {
      const grup = (await q.query<{ id: number; tip_id: number; coklu_uyelik: number }>(
        "SELECT g.id, g.tip_id, t.coklu_uyelik FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id = g.tip_id WHERE g.id = $1 FOR UPDATE OF g", [grupId])).rows[0];
      if (!grup) throw new HttpHatasi(404, "bulunamadi", "Lokasyon grubu bulunamadı");
      const erisim = new Set((await lokasyonlar(q, k)).map((l) => Number(l.id)));
      for (const lid of ids) if (!erisim.has(lid)) throw new HttpHatasi(404, "bulunamadi", `Lokasyon bulunamadı: ${lid}`);
      const erisimDizi = [...erisim];
      const eski = (await q.query<{ lokasyon_id: number }>("SELECT lokasyon_id FROM lokasyon_grup_uye WHERE grup_id = $1 AND lokasyon_id = ANY($2::bigint[]) ORDER BY lokasyon_id", [grupId, erisimDizi])).rows.map((r) => Number(r.lokasyon_id));
      await q.query("DELETE FROM lokasyon_grup_uye WHERE grup_id = $1 AND lokasyon_id = ANY($2::bigint[])", [grupId, erisimDizi]);
      for (const lid of ids) {
        if (grup.coklu_uyelik === 0) await q.query("DELETE FROM lokasyon_grup_uye WHERE lokasyon_id = $1 AND grup_id IN (SELECT id FROM lokasyon_grup WHERE tip_id = $2)", [lid, grup.tip_id]);
        await q.query("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES ($1,$2)", [grupId, lid]);
      }
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_grup_uye", kayitId: grupId, islem: "GÜNCELLE", eski: { uyeIds: eski }, yeni: { uyeIds: ids }, ip });
    });
    return null;
  },

  async kaynakListe(db: Havuz, k: Kimlik) {
    oku(k);
    return (await db.query("SELECT * FROM lokasyon_kaynak ORDER BY sira, ad, id")).rows.map(iso);
  },

  async kaynakKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    yaz(k);
    const ad = dogrula(z.string().max(120), a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    return islem(db, (q) => kaynakKaydetTx(q, k, ip, ad, id));
  },

  async kaynakSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    yaz(k);
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = (await q.query("SELECT * FROM lokasyon_kaynak WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) return;
      await q.query("DELETE FROM lokasyon_kaynak WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_kaynak", kayitId: id, islem: "SİL", eski, ip });
    });
    return null;
  },

  async eslesmeTablo(db: Havuz, k: Kimlik) {
    oku(k);
    const kaynaklar = (await db.query("SELECT * FROM lokasyon_kaynak ORDER BY sira, ad, id")).rows.map(iso);
    const loklar = (await db.query(`SELECT l.id, l.kod, l.ad, f.kod AS "firmaKod", l.aktif, l.firma_id FROM lokasyon l JOIN firma f ON f.id = l.firma_id ORDER BY l.kod, l.id`)).rows.filter((l) => erisilebilirMi(k, l.firma_id));
    const harita = new Map<number, Record<number, string>>();
    for (const e of (await db.query<{ kaynak_id: number; lokasyon_id: number; harici_ad: string }>("SELECT kaynak_id, lokasyon_id, harici_ad FROM lokasyon_eslesme")).rows) {
      const d = harita.get(Number(e.lokasyon_id)) ?? {}; d[Number(e.kaynak_id)] = e.harici_ad; harita.set(Number(e.lokasyon_id), d);
    }
    return { kaynaklar, satirlar: loklar.map((l) => ({ lokasyonId: Number(l.id), kod: l.kod, ad: l.ad, firmaKod: l.firmaKod, aktif: l.aktif ? 1 : 0, degerler: harita.get(Number(l.id)) ?? {} })) };
  },

  /** `ekle` = true: lokasyonun eski harici adları korunur, yeni ad ";" ile eklenir (PDKS ekranındaki "Eşleştir"); yoksa hücre değişir. */
  async eslesmeHucreKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    yaz(k);
    const kaynakId = dogrula(kimlik, a[0]), lokasyonId = dogrula(kimlik, a[1]);
    let temiz = dogrula(z.string().max(2000).nullable(), a[2] ?? null)?.trim() || "";
    const ekle = dogrula(z.boolean(), a[3] ?? false);
    await islem(db, async (q) => {
      if (!(await q.query("SELECT 1 FROM lokasyon_kaynak WHERE id = $1", [kaynakId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Eşleştirme sütunu bulunamadı");
      const lok = (await q.query<{ firma_id: number }>("SELECT firma_id FROM lokasyon WHERE id = $1", [lokasyonId])).rows[0];
      if (!lok || !erisilebilirMi(k, lok.firma_id)) throw new HttpHatasi(404, "bulunamadi", "Lokasyon bulunamadı");
      const eski = (await q.query<{ harici_ad: string }>("SELECT harici_ad FROM lokasyon_eslesme WHERE kaynak_id = $1 AND lokasyon_id = $2 FOR UPDATE", [kaynakId, lokasyonId])).rows[0];
      if (ekle && temiz && eski) {
        const adlar = hariciAdlar(eski.harici_ad);
        temiz = adlar.some((x) => sade(x) === sade(temiz)) ? eski.harici_ad : [...adlar, temiz].join("; ");
      }
      if (!temiz) {
        if (eski) {
          await q.query("DELETE FROM lokasyon_eslesme WHERE kaynak_id = $1 AND lokasyon_id = $2", [kaynakId, lokasyonId]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_eslesme", kayitId: lokasyonId, islem: "SİL", eski: { kaynak_id: kaynakId, harici_ad: eski.harici_ad }, ip });
        }
        return;
      }
      await q.query("INSERT INTO lokasyon_eslesme (kaynak_id, lokasyon_id, harici_ad) VALUES ($1,$2,$3) ON CONFLICT (kaynak_id, lokasyon_id) DO UPDATE SET harici_ad = EXCLUDED.harici_ad", [kaynakId, lokasyonId, temiz]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_eslesme", kayitId: lokasyonId, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ? { kaynak_id: kaynakId, harici_ad: eski.harici_ad } : undefined, yeni: { kaynak_id: kaynakId, harici_ad: temiz }, ip });
    });
    return null;
  },

  async eslesmeTopluKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    yaz(k);
    const kaynakAdVeyaId = dogrula(z.union([kimlik, z.string().max(120)]), a[0]);
    const satirlar = dogrula(satirlarSema, a[1]);
    return islem(db, async (q) => {
      let kaynak: { id: number; ad: string } | undefined;
      if (typeof kaynakAdVeyaId === "number") {
        kaynak = (await q.query<{ id: number; ad: string }>("SELECT id, ad FROM lokasyon_kaynak WHERE id = $1", [kaynakAdVeyaId])).rows[0];
        if (!kaynak) throw new HttpHatasi(404, "bulunamadi", "Eşleştirme sütunu bulunamadı");
      } else {
        const ad = kaynakAdVeyaId.trim();
        if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Kaynak sütun adı boş olamaz");
        kaynak = (await q.query<{ id: number; ad: string }>("SELECT id, ad FROM lokasyon_kaynak WHERE upper(trim(ad)) = upper($1)", [ad])).rows[0];
        if (!kaynak) { const id = await kaynakKaydetTx(q, k, ip, ad); kaynak = { id, ad }; }
      }
      const harita = kodHaritasi(await lokasyonlar(q, k));
      const bulunamayan = new Set<string>(); const adKullanim = new Map<string, Set<string>>();
      let yazilan = 0, atlananBos = 0;
      for (const s of satirlar) {
        const kod = String(s.kod ?? "").trim(), ad = String(s.ad ?? "").trim();
        if (!kod || !ad) { atlananBos++; continue; }
        if (ad.length > 300) throw new HttpHatasi(422, "gecersiz-girdi", "Harici ad çok uzun");
        const lok = harita.get(tr(kod));
        if (!lok) { bulunamayan.add(kod); continue; }
        const na = sade(ad);
        if (na) { const set = adKullanim.get(na) ?? new Set<string>(); set.add(lok.kod); adKullanim.set(na, set); }
        await q.query("INSERT INTO lokasyon_eslesme (kaynak_id, lokasyon_id, harici_ad) VALUES ($1,$2,$3) ON CONFLICT (kaynak_id, lokasyon_id) DO UPDATE SET harici_ad = EXCLUDED.harici_ad", [kaynak.id, lok.id, ad]);
        yazilan++;
      }
      const cakisanAdlar: string[] = [];
      for (const [na, kodlar] of adKullanim) if (kodlar.size > 1) cakisanAdlar.push(`${na} (${[...kodlar].join(", ")})`);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "lokasyon_kaynak", kayitId: kaynak.id, islem: "GÜNCELLE", yeni: { topluEslesme: true, kaynakAd: kaynak.ad, yazilan, atlananBos, bulunamayanSayisi: bulunamayan.size }, ip });
      return { kaynakId: kaynak.id, kaynakAd: kaynak.ad, yazilan, atlananBos, bulunamayanKodlar: [...bulunamayan].sort((x, y) => x.localeCompare(y, "tr")), cakisanAdlar };
    });
  },

  /** `yuklemeId`: POST /api/yukle?amac=lokasyon ile yüklenen Excel/CSV. Yalnız önizleme üretir, hiçbir şey yazmaz. */
  async eslesmeExcelOku(c: Ctx, a: unknown[]): Promise<Onizleme> {
    const k = c.kimlik!; yaz(k);
    const yuklemeId = dogrula(kimlik, a[0]);
    const g = await geciciDosya(c.db, k, yuklemeId, "lokasyon");
    try {
      const kaynak = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 120_000);
      if (kaynak.basliklar.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Excel dosyasında en az 2 sütun olmalı: 'Kod' ve 'Lokasyon İsmi'.");
      const kodIdx = sutunBul(kaynak.basliklar, ["kod", "lokasyon kodu", "lokasyon kod", "magaza kodu", "sube kodu"], 0);
      const adIdx = sutunBul(kaynak.basliklar, ["lokasyon ismi", "lokasyon adi", "lokasyon", "magaza adi", "isim", "ad", "harici ad"], kodIdx === 0 ? 1 : 0);
      if (kodIdx < 0 || adIdx < 0 || kodIdx === adIdx) throw new HttpHatasi(422, "gecersiz-girdi", "Dosyada 'Kod' ve 'Lokasyon İsmi' sütunları belirlenemedi.");
      if (kaynak.satirlar.length > 20000) throw new HttpHatasi(422, "gecersiz-girdi", "Dosyada çok fazla satır var (en çok 20.000)");
      const harita = kodHaritasi(await lokasyonlar(c.db, k));
      const eslesen: Onizleme["eslesen"] = []; const bulunamayan = new Set<string>(); const adKullanim = new Map<string, Set<string>>(); let atlananBos = 0;
      for (const s of kaynak.satirlar) {
        const kod = s.h[kodIdx] == null ? "" : String(s.h[kodIdx]).trim();
        const hariciAd = s.h[adIdx] == null ? "" : String(s.h[adIdx]).trim();
        if (!kod || !hariciAd) { atlananBos++; continue; }
        const lok = harita.get(tr(kod));
        if (!lok) { bulunamayan.add(kod); continue; }
        const na = sade(hariciAd);
        if (na) { const set = adKullanim.get(na) ?? new Set<string>(); set.add(lok.kod); adKullanim.set(na, set); }
        eslesen.push({ kod: lok.kod, ortakAd: lok.ad, hariciAd, lokasyonId: Number(lok.id) });
      }
      const cakisanAdlar: string[] = [];
      for (const [na, kodlar] of adKullanim) if (kodlar.size > 1) cakisanAdlar.push(`${na} (${[...kodlar].join(", ")})`);
      const dosya = g.dosyaAdi;
      const onerilenAd = dosya.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Yeni Kaynak";
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "yukleme", kayitId: yuklemeId, olay: "LOKASYON_EXCEL_ONIZLEME", yeni: { toplamSatir: kaynak.satirlar.length }, ip: c.ip });
      return { dosya, onerilenAd, toplamSatir: kaynak.satirlar.length, eslesen, atlananBos, bulunamayanKodlar: [...bulunamayan].sort((x, y) => x.localeCompare(y, "tr")), cakisanAdlar };
    } finally { await g.bitir(); }
  },
};
