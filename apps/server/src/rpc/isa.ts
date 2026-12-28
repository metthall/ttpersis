/**
 * İş analizi kanalları (`isa:*`): süreç, thread, pipeline, rapor. Organizasyon yapısına (org_birim/org_gorev/org_gorev_madde) bağlıdır.
 * İzin: okuma `isa.oku`, yazma `isa.yaz`, silme `isa.sil`; firma kapsamı organizasyon kanallarıyla aynıdır. Her yazma denetim izine yazılır.
 * Kodlar: süreç P-<departman kısaltması>-NN, thread <süreç>-TNN, pipeline PLNN (org_kod_sayac; sıra yeniden verilmez).
 * Hesap yalnız saf modülde (isa-hesap.ts); bu kanallar personel/bordroya YAZMAZ.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { pipelineHesapla, raporHesapla, threadSaat, VARSAYILAN_KAPASITE, type GorevGirdi, type ThreadGirdi } from "./isa-hesap.js";
import { calistir, sonrakiNo } from "./organizasyon.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const gerekli = (k: Kimlik, izin: string): void => { if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`); };
const firmaKontrol = (k: Kimlik, firmaId: number | null): void => { if (firmaId !== null && !(k.tumFirmalar || firmaErisimi(k, firmaId))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı"); };
const kapsamId = (v: unknown): number | null => (v === null ? null : Number(v));
const kimlik = z.number().int().positive();
const opsKimlik = z.number().int().positive().nullish();
const metin = (n: number) => z.string().max(n).nullish();
const num = (max: number) => z.number().min(0).max(max);

const surecSema = z.object({ birimId: kimlik, ad: z.string().min(2).max(160), grup: metin(80), sahipGorevId: kimlik.nullish(), aktif: z.boolean().optional() }).strict();
const threadSema = z.object({
  surecId: kimlik, gorevId: kimlik, aliciGorevId: kimlik.nullish(), maddeId: kimlik.nullish(), ad: z.string().min(2).max(160), ciktiBirimi: z.string().min(1).max(40),
  stdDk: num(100000), aylikHacim: num(100000000), sinif: z.enum(["KD", "IG", "KDS"]), otomasyon: z.enum(["DUSUK", "ORTA", "YUKSEK"]), aktif: z.boolean().optional(),
}).strict();
const pipelineSema = z.object({ firmaId: opsKimlik, ad: z.string().min(2).max(160), baslangicTetigi: metin(200), bitisCiktisi: metin(200) }).strict();
const adimSema = z.array(z.object({ etiket: z.string().min(1).max(200), threadId: kimlik.nullish(), birimId: kimlik.nullish(), beklemeSaat: num(100000) }).strict()).max(80);
const suzgecSema = z.object({ birimId: kimlik.nullish(), surecId: kimlik.nullish(), gorevId: kimlik.nullish(), kapasite: z.number().min(1).max(744).nullish() }).strict();

async function satir(q: Havuz | Istemci, k: Kimlik, tablo: "isa_surec" | "isa_thread" | "isa_pipeline", id: number, kilit = false) {
  const r = (await q.query(`SELECT * FROM ${tablo} WHERE id = $1${kilit ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!r || (r.firma_id !== null && !(k.tumFirmalar || firmaErisimi(k, Number(r.firma_id))))) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı");
  return r as Record<string, any>;
}
/** Başka kapsamın (firma/grup) görevi/birimi/maddesi bağlanamaz. */
async function ayniFirma(q: Istemci, firmaId: number | null, tablo: "org_gorev" | "org_birim", id: number | null | undefined, ad: string): Promise<Record<string, any> | null> {
  if (!id) return null;
  const r = (await q.query(`SELECT * FROM ${tablo} WHERE id = $1`, [id])).rows[0];
  if (!r || kapsamId(r.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} aynı kapsamda (firma/grup) olmalı`);
  return r;
}
const iso = (r: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(r).map(([a, v]) => [a, v instanceof Date ? v.toISOString() : v]));

export const isaKanallari = {
  /** `isa:ozet(firmaId?)` → süreçler, thread'ler (aylık saat/FTE/gölge işaretli), pipeline'lar (adımlar ve devir/bekleme hesabı). null = grup geneli. */
  async ozet(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "isa.oku");
    const firmaId = dogrula(opsKimlik, a[0]) ?? null; firmaKontrol(k, firmaId);
    const kosul = firmaId === null ? "firma_id IS NULL" : "firma_id = $1";
    const prm = firmaId === null ? [] : [firmaId];
    const surecler = (await db.query(`SELECT * FROM isa_surec WHERE ${kosul} ORDER BY kod`, prm)).rows.map(iso);
    const threadler = (await db.query(`SELECT * FROM isa_thread WHERE ${kosul} ORDER BY kod`, prm)).rows.map((t) => ({
      ...iso(t), saat: threadSaat({ suresDk: Number(t.std_dk), hacim: Number(t.aylik_hacim) }), golge: t.madde_id === null,
    }));
    const pipelineler = (await db.query(`SELECT * FROM isa_pipeline WHERE ${kosul} ORDER BY kod`, prm)).rows;
    const adimlar = pipelineler.length ? (await db.query("SELECT * FROM isa_pipeline_adim WHERE pipeline_id = ANY($1::bigint[]) ORDER BY pipeline_id, sira", [pipelineler.map((p) => p.id)])).rows : [];
    return {
      surecler, threadler,
      pipelineler: pipelineler.map((p) => {
        const ad = adimlar.filter((x) => String(x.pipeline_id) === String(p.id));
        return { ...iso(p), adimlar: ad, hesap: pipelineHesapla(ad.map((x) => ({ sira: Number(x.sira), etiket: x.etiket, birimId: x.birim_id === null ? null : Number(x.birim_id), beklemeSaat: Number(x.bekleme_saat) }))) };
      }),
    };
  },

  async surecKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "isa.yaz");
    const g = dogrula(surecSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    return calistir(db, async (q) => {
      const birim = (await q.query("SELECT * FROM org_birim WHERE id = $1", [g.birimId])).rows[0];
      if (!birim || (birim.firma_id !== null && !(k.tumFirmalar || firmaErisimi(k, Number(birim.firma_id))))) throw new HttpHatasi(404, "bulunamadi", "Birim bulunamadı");
      const firmaId = kapsamId(birim.firma_id);
      await ayniFirma(q, firmaId, "org_gorev", g.sahipGorevId, "Süreç sahibi görev");
      const ortak = { ad: g.ad.trim(), grup: g.grup?.trim() || null, sahip_gorev_id: g.sahipGorevId ?? null };
      if (id) {
        const eski = await satir(q, k, "isa_surec", id, true);
        if (kapsamId(eski.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Sürecin kapsamı (firma/grup) değiştirilemez");
        const dEski = (await q.query("SELECT COALESCE(u.kod, b.kod) AS d FROM org_birim b LEFT JOIN org_birim u ON u.id = b.ust_id WHERE b.id = $1", [eski.birim_id])).rows[0]?.d;
        const dYeni = (await q.query("SELECT COALESCE(u.kod, b.kod) AS d FROM org_birim b LEFT JOIN org_birim u ON u.id = b.ust_id WHERE b.id = $1", [g.birimId])).rows[0]?.d;
        if (dEski !== dYeni) throw new HttpHatasi(409, "kod-degismez", "Süreç kodu departmana bağlıdır; başka departmana taşınamaz");
        const yeni = { ...ortak, birim_id: g.birimId, aktif: g.aktif === undefined ? Number(eski.aktif) : g.aktif ? 1 : 0 };
        await q.query("UPDATE isa_surec SET birim_id=$2, ad=$3, grup=$4, sahip_gorev_id=$5, aktif=$6 WHERE id=$1", [id, yeni.birim_id, yeni.ad, yeni.grup, yeni.sahip_gorev_id, yeni.aktif]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_surec", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        return id;
      }
      const dept = birim.tip === "DEPARTMAN" ? birim : (await q.query("SELECT * FROM org_birim WHERE id = $1", [birim.ust_id])).rows[0]!;
      const onek = `P-${String(dept.kod).replace(/^D-/, "")}-`;
      const kod = `${onek}${String(await sonrakiNo(q, firmaId, onek)).padStart(2, "0")}`;
      const yid = Number((await q.query<{ id: number }>("INSERT INTO isa_surec (firma_id, birim_id, kod, ad, grup, sahip_gorev_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [firmaId, g.birimId, kod, ortak.ad, ortak.grup, ortak.sahip_gorev_id])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_surec", kayitId: yid, islem: "EKLE", yeni: { firma_id: firmaId, birim_id: g.birimId, kod, ...ortak }, ip });
      return yid;
    });
  },

  async surecSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "isa.sil");
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = await satir(q, k, "isa_surec", id, true);
      if ((await q.query("SELECT 1 FROM isa_thread WHERE surec_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Thread'i olan süreç silinemez; pasifleyin");
      await q.query("DELETE FROM isa_surec WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_surec", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  async threadKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "isa.yaz");
    const g = dogrula(threadSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    return calistir(db, async (q) => {
      const surec = await satir(q, k, "isa_surec", g.surecId, true);
      const firmaId = kapsamId(surec.firma_id);
      await ayniFirma(q, firmaId, "org_gorev", g.gorevId, "Görev");
      await ayniFirma(q, firmaId, "org_gorev", g.aliciGorevId, "Alıcı görev");
      if (g.maddeId) {
        const m = (await q.query("SELECT t.gorev_id FROM org_gorev_madde m JOIN org_gorev_tanimi t ON t.id = m.tanim_id WHERE m.id = $1", [g.maddeId])).rows[0];
        if (!m || Number(m.gorev_id) !== g.gorevId) throw new HttpHatasi(422, "gecersiz-girdi", "Görev maddesi, thread'i yapan göreve ait olmalı");
      }
      const ortak = { gorev_id: g.gorevId, alici_gorev_id: g.aliciGorevId ?? null, madde_id: g.maddeId ?? null, ad: g.ad.trim(), cikti_birimi: g.ciktiBirimi.trim(), std_dk: g.stdDk, aylik_hacim: g.aylikHacim, sinif: g.sinif, otomasyon: g.otomasyon };
      if (id) {
        const eski = await satir(q, k, "isa_thread", id, true);
        if (Number(eski.surec_id) !== g.surecId) throw new HttpHatasi(409, "kod-degismez", "Thread kodu sürece bağlıdır; başka sürece taşınamaz");
        const yeni = { ...ortak, aktif: g.aktif === undefined ? Number(eski.aktif) : g.aktif ? 1 : 0 };
        await q.query("UPDATE isa_thread SET gorev_id=$2, alici_gorev_id=$3, madde_id=$4, ad=$5, cikti_birimi=$6, std_dk=$7, aylik_hacim=$8, sinif=$9, otomasyon=$10, aktif=$11 WHERE id=$1",
          [id, yeni.gorev_id, yeni.alici_gorev_id, yeni.madde_id, yeni.ad, yeni.cikti_birimi, yeni.std_dk, yeni.aylik_hacim, yeni.sinif, yeni.otomasyon, yeni.aktif]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_thread", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        return id;
      }
      const onek = `${surec.kod}-T`;
      const kod = `${onek}${String(await sonrakiNo(q, firmaId, onek)).padStart(2, "0")}`;
      const yid = Number((await q.query<{ id: number }>(
        `INSERT INTO isa_thread (firma_id, surec_id, gorev_id, alici_gorev_id, madde_id, kod, ad, cikti_birimi, std_dk, aylik_hacim, sinif, otomasyon) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [firmaId, g.surecId, ortak.gorev_id, ortak.alici_gorev_id, ortak.madde_id, kod, ortak.ad, ortak.cikti_birimi, ortak.std_dk, ortak.aylik_hacim, ortak.sinif, ortak.otomasyon])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_thread", kayitId: yid, islem: "EKLE", yeni: { firma_id: firmaId, surec_id: g.surecId, kod, ...ortak }, ip });
      return yid;
    });
  },

  async threadSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "isa.sil");
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = await satir(q, k, "isa_thread", id, true);
      if ((await q.query("SELECT 1 FROM isa_pipeline_adim WHERE thread_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Pipeline adımında kullanılan thread silinemez; pasifleyin");
      await q.query("DELETE FROM isa_thread WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_thread", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  async pipelineKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "isa.yaz");
    const g = dogrula(pipelineSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    const firmaId = g.firmaId ?? null;
    firmaKontrol(k, firmaId);
    return calistir(db, async (q) => {
      const ortak = { ad: g.ad.trim(), baslangic_tetigi: g.baslangicTetigi?.trim() || null, bitis_ciktisi: g.bitisCiktisi?.trim() || null };
      if (id) {
        const eski = await satir(q, k, "isa_pipeline", id, true);
        if (kapsamId(eski.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Pipeline kapsamı (firma/grup) değiştirilemez");
        await q.query("UPDATE isa_pipeline SET ad=$2, baslangic_tetigi=$3, bitis_ciktisi=$4 WHERE id=$1", [id, ortak.ad, ortak.baslangic_tetigi, ortak.bitis_ciktisi]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_pipeline", kayitId: id, islem: "GÜNCELLE", eski, yeni: ortak, ip });
        return id;
      }
      const kod = `PL${String(await sonrakiNo(q, firmaId, "PL")).padStart(2, "0")}`;
      const yid = Number((await q.query<{ id: number }>("INSERT INTO isa_pipeline (firma_id, kod, ad, baslangic_tetigi, bitis_ciktisi) VALUES ($1,$2,$3,$4,$5) RETURNING id", [firmaId, kod, ortak.ad, ortak.baslangic_tetigi, ortak.bitis_ciktisi])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_pipeline", kayitId: yid, islem: "EKLE", yeni: { firma_id: firmaId, kod, ...ortak }, ip });
      return yid;
    });
  },

  async pipelineSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "isa.sil");
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = await satir(q, k, "isa_pipeline", id, true);
      await q.query("DELETE FROM isa_pipeline WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_pipeline", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  /** `isa:adimKaydet(pipelineId, adimlar[])`: pipeline'ın adım listesini bütün olarak değiştirir (sıra dizideki sıradır). */
  async adimKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "isa.yaz");
    const pid = dogrula(kimlik, a[0]); const adimlar = dogrula(adimSema, a[1]);
    await calistir(db, async (q) => {
      const p = await satir(q, k, "isa_pipeline", pid, true);
      const firmaId = kapsamId(p.firma_id);
      for (const x of adimlar) {
        await ayniFirma(q, firmaId, "org_birim", x.birimId, "Adım birimi");
        if (x.threadId) { const t = (await q.query("SELECT firma_id FROM isa_thread WHERE id = $1", [x.threadId])).rows[0]; if (!t || kapsamId(t.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Adım thread'i aynı kapsamda (firma/grup) olmalı"); }
      }
      const eski = (await q.query("SELECT sira, etiket, thread_id, birim_id, bekleme_saat FROM isa_pipeline_adim WHERE pipeline_id = $1 ORDER BY sira", [pid])).rows;
      await q.query("DELETE FROM isa_pipeline_adim WHERE pipeline_id = $1", [pid]);
      let sira = 0;
      for (const x of adimlar) { sira += 1; await q.query("INSERT INTO isa_pipeline_adim (pipeline_id, sira, thread_id, etiket, birim_id, bekleme_saat) VALUES ($1,$2,$3,$4,$5,$6)", [pid, sira, x.threadId ?? null, x.etiket.trim(), x.birimId ?? null, x.beklemeSaat]); }
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "isa_pipeline", kayitId: pid, islem: "GÜNCELLE", olay: "adımlar değişti", eski, yeni: adimlar, ip });
    });
  },

  /** `isa:rapor(firmaId?, süzgeç)` → saat, FTE, doluluk (organizasyondaki aktif personel sayısıyla), gölge iş, değer ve otomasyon payı. null = grup geneli. */
  async rapor(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "isa.oku");
    const firmaId = dogrula(opsKimlik, a[0]) ?? null; firmaKontrol(k, firmaId);
    const s = dogrula(suzgecSema, a[1] ?? {});
    const kosul = [firmaId === null ? "t.firma_id IS NULL" : "t.firma_id = $1", "t.aktif = 1"];
    const p: unknown[] = firmaId === null ? [] : [firmaId];
    if (s.surecId) { p.push(s.surecId); kosul.push(`t.surec_id = $${p.length}`); }
    if (s.gorevId) { p.push(s.gorevId); kosul.push(`t.gorev_id = $${p.length}`); }
    if (s.birimId) { p.push(s.birimId); kosul.push(`(g.birim_id = $${p.length} OR b.ust_id = $${p.length})`); }
    const rows = (await db.query(
      `SELECT t.id, t.kod, t.ad, t.gorev_id, t.madde_id, t.surec_id, t.std_dk, t.aylik_hacim, t.sinif, t.otomasyon
         FROM isa_thread t JOIN org_gorev g ON g.id = t.gorev_id JOIN org_birim b ON b.id = g.birim_id WHERE ${kosul.join(" AND ")} ORDER BY t.kod`, p)).rows;
    const threadler: ThreadGirdi[] = rows.map((r) => ({ id: Number(r.id), kod: r.kod, ad: r.ad, gorevId: Number(r.gorev_id), suresDk: Number(r.std_dk), hacim: Number(r.aylik_hacim), sinif: r.sinif, otomasyon: r.otomasyon, maddeId: r.madde_id === null ? null : Number(r.madde_id), surecId: Number(r.surec_id) }));
    const gp: unknown[] = [];
    let kisiKosul = "p.org_gorev_id = g.id AND p.isten_cikis IS NULL";
    if (firmaId !== null) {
      gp.push(firmaId);
      kisiKosul += ` AND p.firma_id = $${gp.length}`;
    } else if (!k.tumFirmalar) {
      gp.push([...k.firmalar]);
      kisiKosul += ` AND p.firma_id = ANY($${gp.length}::bigint[])`;
    }
    const gorevKosul = firmaId === null ? "g.firma_id IS NULL" : `g.firma_id = $${gp.push(firmaId)}`;
    const gorevler: GorevGirdi[] = (await db.query(
      `SELECT g.id, g.kod, g.ad, (SELECT count(*) FROM personel p WHERE ${kisiKosul})::int AS kisi FROM org_gorev g WHERE ${gorevKosul}`, gp)).rows
      .map((g) => ({ id: Number(g.id), kod: g.kod, ad: g.ad, kisi: Number(g.kisi) }));
    return raporHesapla(threadler, gorevler, s.kapasite ?? VARSAYILAN_KAPASITE);
  },
};
