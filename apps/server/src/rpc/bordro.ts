/**
 * Aylık Bordro RPC kanalları (masaüstü `api.ts` adlarıyla): bordro:getir, bordro:puantajKaydet, bordro:kilitle, bordro:kilidiAc,
 * bordro:gecmis + bordro:donemAc. Her kanal: kimlik (üst katman) → rol izni (oku/yaz/kilitle ayrı) → firma yetkisi →
 * yazmada dönem düzenleme kilidi (423) → kayıt sürümü (409) → denetim. Tutarı yalnız sunucudaki motor hesaplar.
 * Ücret alanı izni (alan.ucret) yoksa tüm tutarlar yanıttan çıkarılır ve yazma reddedilir.
 */
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { HttpHatasi, alanDuzenle, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { kilitSahibiMi, kilitYokHatasi } from "../rotalar/kilit.js";
import { birinciAc, birinciSabitle, eksiCoz, eksiGeriAl, kalemSirasiDegistir, odemeAyi } from "../bordro/odeme.js";
import { cikisGetir, cikisKaydet, cikisOnizle, cikisSil } from "../bordro/cikis.js";
import { bordroGecmis, bordroGetir, donemAc, donemKilidiAc, donemKilitle, kisiKilidi, kisiKilitleri, puantajKaydet, type BordroCikti } from "../bordro/servis.js";

const donemSema = z.object({ firmaId: z.number().int().positive(), yil: z.number().int().min(2000).max(2100), ay: z.number().int().min(1).max(12) });
const tutarlar = z.record(z.string().max(80), z.number().int().min(-1e13).max(1e13));
const puantajSema = z.object({
  primGunu: z.number().int().min(0).max(31),
  fm1Saat: z.string().max(12), fm2Saat: z.string().max(12),
  odemeler: tutarlar, kesintiler: tutarlar,
  primGunuElle: z.boolean().optional(), avansElle: z.boolean().optional(), besElle: z.boolean().optional(), icraElle: z.boolean().optional(),
  istisnaGunu: z.number().int().min(0).max(31).optional(), cikisElle: z.boolean().optional(),
  elleTekrar: z.array(z.string().max(100)).optional(),
  ucretKurus: z.number().int().min(0).max(1e13).optional(), ucretSekli: z.enum(["AYLIK", "GÜNLÜK"]).optional(),
}).strict();
const kayitSema = z.object({
  personelId: z.number().int().positive(), istihdamId: z.number().int().positive().nullish(),
  surum: z.number().int().nullish(), puantaj: puantajSema,
}).strict();

function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}

function yetki(k: Kimlik, izin: string, firmaId: number): void {
  if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
}

async function kilitGerekli(db: Havuz, k: Kimlik, firmaId: number, yil: number, ay: number): Promise<void> {
  if (!(await kilitSahibiMi(db, k, firmaId, yil, ay))) throw kilitYokHatasi(firmaId, [[yil, ay]]);
}

const ucretGorur = (k: Kimlik) => izinVar(k, "alan.ucret");

/** alan.ucret yoksa tutarlar çıkarılır (ücret, ödeme/kesinti tutarı, devir ve hesap sonucu). */
function maskele<T extends BordroCikti>(g: T, k: Kimlik): T {
  if (ucretGorur(k)) return g;
  return {
    ...g,
    satirlar: g.satirlar.map((s) => ({
      ...s, ucretKurus: 0, devirMatrah: "", auDevirMatrah: "", sonuc: null, avansKurus: 0, icra: {}, tekrar: {},
      puantaj: { ...s.puantaj, odemeler: {}, kesintiler: {}, ucretKurus: undefined },
    })),
  };
}

export const bordroKanallari = {
  async getir(db: Havuz, k: Kimlik, args: unknown[]) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.oku", firmaId);
    return maskele(await bordroGetir(db, firmaId, yil, ay), k);
  },

  async gecmis(db: Havuz, k: Kimlik, args: unknown[]) {
    const personelId = dogrula(z.number().int().positive(), args[0]);
    const f = (await db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0]?.firma_id;
    if (f === undefined || !firmaErisimi(k, Number(f))) throw new HttpHatasi(404, "bulunamadi");
    yetki(k, "bordro.oku", Number(f));
    const g = await bordroGecmis(db, personelId);
    return ucretGorur(k) ? g : g.map((s) => ({ ...s, brutToplamKurus: 0, netOdenecekKurus: 0 }));
  },

  async donemAc(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.yaz", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    return { yeni: await donemAc(db, firmaId, yil, ay, k.kullaniciAdi, ip) };
  },

  async puantajKaydet(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const kayitlar = dogrula(z.array(kayitSema).min(1).max(2000), args[3]);
    yetki(k, "bordro.yaz", firmaId);
    if (!alanDuzenle(k, "alan.ucret")) throw new HttpHatasi(403, "alan-izni-yok", "Tutar girişi için ücret değiştirme izni (alan.ucret.degistir) gerekli");
    await kilitGerekli(db, k, firmaId, yil, ay);
    const s = await puantajKaydet(db, k.kullaniciAdi, ip, firmaId, yil, ay, kayitlar.map((x) => ({ ...x, istihdamId: x.istihdamId ?? null })));
    return s;
  },

  async kisiKilitleri(db: Havuz, k: Kimlik, args: unknown[]) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.oku", firmaId);
    return kisiKilitleri(db, firmaId, yil, ay);
  },

  async kisiKilidi(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const idler = dogrula(z.union([z.array(z.number().int().positive()).min(1).max(2000), z.object({ kapsam: z.literal("FIRMA") }).strict(), z.object({ kapsam: z.literal("SUBE"), subeId: z.number().int().positive() }).strict()]), args[3]);
    const kilitle = dogrula(z.boolean(), args[4]);
    yetki(k, "bordro.kilitle", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    await kisiKilidi(db, k.kullaniciAdi, ip, firmaId, yil, ay, idler, kilitle);
    return null;
  },

  async kilitle(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.kilitle", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    await donemKilitle(db, k.kullaniciAdi, ip, firmaId, yil, ay);
    return null;
  },

  async kilidiAc(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.kilitle", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    await donemKilidiAc(db, k.kullaniciAdi, ip, firmaId, yil, ay);
    return null;
  },

  async odemeAyi(db: Havuz, k: Kimlik, args: unknown[]) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    yetki(k, "bordro.oku", firmaId);
    if (!ucretGorur(k)) throw new HttpHatasi(403, "alan-izni-yok", "Ödeme tutarları için ücret alanı izni (alan.ucret) gerekli");
    return odemeAyi(db, firmaId, yil, ay);
  },

  async odemeBirinciSabitle(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const kayitlar = dogrula(z.array(z.object({ personelId: z.number().int().positive(), tutarKurus: z.number().int().min(0).max(1e13).optional() }).strict()).min(1).max(2000), args[3]);
    yetki(k, "bordro.yaz", firmaId);
    if (!alanDuzenle(k, "alan.ucret")) throw new HttpHatasi(403, "alan-izni-yok", "Ödeme tutarları için ücret değiştirme izni (alan.ucret.degistir) gerekli");
    await kilitGerekli(db, k, firmaId, yil, ay);
    return birinciSabitle(db, k.kullaniciAdi, ip, firmaId, yil, ay, kayitlar);
  },

  async odemeBirinciAc(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const idler = dogrula(z.array(z.number().int().positive()).min(1).max(2000), args[3]);
    yetki(k, "bordro.yaz", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    return birinciAc(db, k.kullaniciAdi, ip, firmaId, yil, ay, idler);
  },

  async odemeKalemSirasi(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const personelId = dogrula(z.number().int().positive(), args[3]);
    const kalem = dogrula(z.string().min(1).max(80), args[4]);
    const sira = dogrula(z.union([z.literal(1), z.literal(2), z.null()]), args[5]);
    yetki(k, "bordro.yaz", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    await kalemSirasiDegistir(db, k.kullaniciAdi, ip, firmaId, yil, ay, personelId, kalem, sira);
  },

  async odemeEksiGeriAl(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const idler = dogrula(z.array(z.number().int().positive()).min(1).max(2000), args[3]);
    yetki(k, "bordro.yaz", firmaId);
    await kilitGerekli(db, k, firmaId, yil, ay);
    return eksiGeriAl(db, k.kullaniciAdi, ip, firmaId, yil, ay, idler);
  },

  async odemeEksiCoz(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const { firmaId, yil, ay } = dogrula(donemSema, { firmaId: args[0], yil: args[1], ay: args[2] });
    const secim = dogrula(z.discriminatedUnion("tur", [
      z.object({ personelId: z.number().int().positive(), tur: z.literal("AVANS"), kesintiDonemi: z.string().max(7).optional() }).strict(),
      z.object({ personelId: z.number().int().positive(), tur: z.literal("TAMAMLA"), kalem: z.string().max(80).optional() }).strict(),
    ]), args[3]);
    yetki(k, "bordro.yaz", firmaId);
    if (!alanDuzenle(k, "alan.ucret")) throw new HttpHatasi(403, "alan-izni-yok", "Ödeme tutarları için ücret değiştirme izni (alan.ucret.degistir) gerekli");
    await kilitGerekli(db, k, firmaId, yil, ay);
    return eksiCoz(db, k.kullaniciAdi, ip, firmaId, yil, ay, secim);
  },

  // ---- İşten çıkış (kıdem / ihbar / kullanılmayan izin): tüm tutarlar ücret alanıdır → alan.ucret şart ----

  async cikisGetir(db: Havuz, k: Kimlik, args: unknown[]) {
    const pid = await cikisYetki(db, k, args[0], "bordro.oku");
    return cikisGetir(db, pid);
  },

  async cikisOnizle(db: Havuz, k: Kimlik, args: unknown[]) {
    const pid = await cikisYetki(db, k, args[0], "bordro.oku");
    return cikisOnizle(db, pid, dogrula(cikisGirdiSema, args[1]));
  },

  async cikisKaydet(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const pid = await cikisYetki(db, k, args[0], "bordro.yaz");
    cikisTutarYetkisi(k);
    const girdi = dogrula(cikisGirdiSema, args[1]);
    const f = await personelFirma(db, pid);
    // çıkış tarihi ayı (ve varsa önceki kaydın ayı) için dönem düzenleme kilidi
    const aylar = new Set([girdi.cikisTarihi.slice(0, 7)]);
    const eski = (await db.query<{ a: string }>("SELECT to_char(cikis_tarihi,'YYYY-MM') a FROM cikis_kaydi WHERE personel_id = $1", [pid])).rows[0];
    if (eski) aylar.add(eski.a);
    for (const a of aylar) await kilitGerekli(db, k, f, Number(a.slice(0, 4)), Number(a.slice(5, 7)));
    return cikisKaydet(db, k.kullaniciAdi, ip, pid, girdi);
  },

  async cikisSil(db: Havuz, k: Kimlik, args: unknown[], ip: string | null) {
    const pid = await cikisYetki(db, k, args[0], "bordro.yaz");
    cikisTutarYetkisi(k);
    const f = await personelFirma(db, pid);
    const eski = (await db.query<{ a: string }>("SELECT to_char(cikis_tarihi,'YYYY-MM') a FROM cikis_kaydi WHERE personel_id = $1", [pid])).rows[0];
    if (eski) await kilitGerekli(db, k, f, Number(eski.a.slice(0, 4)), Number(eski.a.slice(5, 7)));
    await cikisSil(db, k.kullaniciAdi, ip, pid);
    return null;
  },
};

const cikisGirdiSema = z.object({
  cikisTarihi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cikisKodu: z.string().max(10),
  kidemBaslangic: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  giydirilmisBrutKurus: z.number().int().min(0).max(1e13).nullish(),
  kidemHak: z.boolean().nullish(), ihbarHak: z.boolean().nullish(),
  ihbarGun: z.number().int().min(0).max(365).nullish(),
  izinGun: z.string().max(10).nullish(),
  aciklama: z.string().max(500).nullish(), ihbarBordroyaYaz: z.boolean().nullish(),
}).strict();

async function personelFirma(db: Havuz, pid: number): Promise<number> {
  const r = (await db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [pid])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  return Number(r.firma_id);
}

/** Çıkış kaydı tazminat ve izin tutarı yazar: ücreti yalnız görebilen kullanıcı kaydedemez, geri alamaz. */
function cikisTutarYetkisi(k: Kimlik): void {
  if (!alanDuzenle(k, "alan.ucret")) throw new HttpHatasi(403, "alan-izni-yok", "Çıkış kaydı için ücret değiştirme izni (alan.ucret.degistir) gerekli");
}

/** Personel kimliğini doğrular; rol izni + firma yetkisi + ücret alanı izni (çıkış hesabı tamamen tutardır). */
async function cikisYetki(db: Havuz, k: Kimlik, arg: unknown, izin: string): Promise<number> {
  const pid = dogrula(z.number().int().positive(), arg);
  let f: number;
  try { f = await personelFirma(db, pid); } catch (e) {
    if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
    throw e;
  }
  if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`);
  // Başka firmanın personeli: varlığı sızmasın diye "yok" ile aynı yanıt (404)
  if (!firmaErisimi(k, f)) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  if (!ucretGorur(k)) throw new HttpHatasi(403, "alan-izni-yok", "Çıkış hesabı için ücret alanı izni (alan.ucret) gerekli");
  return pid;
}
