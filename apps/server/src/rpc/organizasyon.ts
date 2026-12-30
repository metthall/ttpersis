/**
 * Organizasyon kanalları (`org:*`): departman/birim ağacı, görev, görev tanımı sürümleri, kontroller.
 * İzin: okuma `org.oku`, yazma `org.yaz`, tanım onayı/yürürlüğe alma `org.onayla` (kanal kapısı + işleyici).
 * Firma kapsamı: yalnız erişilebilir firmaların kayıtlarına dokunulur (başka firmanın kaydı "yok" gibi davranır).
 * Her yazma denetim izine yazılır; verilen kod değişmez, silinen sıra yeniden kullanılmaz (org_kod_sayac).
 * Bu modül personel kartına YAZMAZ; eşleme ve atama ayrı, onaylı akışla yapılır.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import {
  belgeKodu, birimKodu, departmanKodu, gorevKodu, kisaltmaGecerli, kodTemizle, maddeKodu, metinNormal, revizyonEtiketi, sgkMeslekKoduGecerli,
} from "./org-kod.js";
import { gorevAdiTasi } from "./gorev-anahtar.js";
import { gecmisYaz } from "./personel-gecmis.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const gerekli = (k: Kimlik, izin: string): void => { if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`); };
const firmaKontrol = (k: Kimlik, firmaId: number | null): void => {
  if (firmaId !== null && !(k.tumFirmalar || firmaErisimi(k, firmaId))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
};
const kapsamId = (v: unknown): number | null => (v === null ? null : Number(v));
const kimlik = z.number().int().positive();
const opsKimlik = z.number().int().positive().nullish();
const metin = (n: number) => z.string().max(n).nullish();

/** Havuz verilirse kendi işlemini açar; açık işlem istemcisi verilirse onun içinde çalışır (Excel içe aktarma tek işlemde birleştirir). */
export function calistir<T>(db: Havuz | Istemci, fn: (q: Istemci) => Promise<T>): Promise<T> {
  return "release" in db ? fn(db) : islem(db, fn);
}

/** Sayaçtan sonraki sıra numarası (aynı işlemde kilitli artırım). firmaId null ise grup geneli sayaç kullanılır. */
export async function sonrakiNo(q: Istemci, firmaId: number | null, onek: string): Promise<number> {
  if (firmaId === null) {
    const r = await q.query<{ son_no: number }>(
      `INSERT INTO org_kod_sayac_genel (onek, son_no) VALUES ($1,1)
       ON CONFLICT (onek) DO UPDATE SET son_no = org_kod_sayac_genel.son_no + 1 RETURNING son_no`, [onek]);
    return Number(r.rows[0]!.son_no);
  }
  const r = await q.query<{ son_no: number }>(
    `INSERT INTO org_kod_sayac (firma_id, onek, son_no) VALUES ($1,$2,1)
     ON CONFLICT (firma_id, onek) DO UPDATE SET son_no = org_kod_sayac.son_no + 1 RETURNING son_no`, [firmaId, onek]);
  return Number(r.rows[0]!.son_no);
}

const birimSema = z.object({
  firmaId: opsKimlik, ustId: kimlik.nullish(), kisaltma: z.string().max(12), ad: z.string().max(120),
  maliyetMerkeziKodu: metin(40), aciklama: metin(500), amirGorevId: kimlik.nullish(), aktif: z.boolean().optional(),
}).strict();
const gorevSema = z.object({
  birimId: kimlik, kisaltma: z.string().max(12), ad: z.string().max(120), bagliGorevId: kimlik.nullish(),
  gorevAilesi: metin(60),
  seviye: z.enum(["UST_YONETIM", "MUDUR", "YONETICI", "SEF_SORUMLU", "KIDEMLI_UZMAN", "UZMAN", "UZMAN_YRD", "OPERASYON", "DESTEK", "OZEL"]).nullish(),
  primRolu: z.enum(["SATIS", "MUDUR", "KASA", "DEPO", "BOLGE", "DIGER"]).nullish(),
  sgkMeslekKodu: metin(10), sgkYeterli: z.boolean().nullish(), sgkNotu: metin(500), aktif: z.boolean().optional(),
}).strict();
const maddeSema = z.object({ kod: z.string().max(60).nullish(), tur: z.enum(["GOREV", "SORUMLULUK", "YETKI"]), metin: z.string().min(3).max(1000), surecKodu: metin(40) }).strict();
const tanimSema = z.object({
  gorevId: kimlik, amac: metin(2000), nitelikler: metin(2000), calismaKosullari: metin(2000), hazirlayan: metin(120),
  maddeler: z.array(maddeSema).max(60),
}).strict();

const iso = (r: Record<string, unknown>): Record<string, unknown> => {
  const o: Record<string, unknown> = { ...r };
  for (const [a, v] of Object.entries(o)) if (v instanceof Date) o[a] = v.toISOString();
  return o;
};

async function birimGetir(q: Havuz | Istemci, k: Kimlik, id: number, kilit = false) {
  const b = (await q.query(`SELECT * FROM org_birim WHERE id = $1${kilit ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!b || (b.firma_id !== null && !(k.tumFirmalar || firmaErisimi(k, Number(b.firma_id))))) throw new HttpHatasi(404, "bulunamadi", "Birim bulunamadı");
  return b as Record<string, any>;
}
async function gorevGetir(q: Havuz | Istemci, k: Kimlik, id: number, kilit = false) {
  const g = (await q.query(`SELECT * FROM org_gorev WHERE id = $1${kilit ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!g || (g.firma_id !== null && !(k.tumFirmalar || firmaErisimi(k, Number(g.firma_id))))) throw new HttpHatasi(404, "bulunamadi", "Görev bulunamadı");
  return g as Record<string, any>;
}

export const organizasyonKanallari = {
  /** `org:sema(firmaId?)` → birimler (departman + birim), görevler, yürürlükteki tanım özeti, personel sayıları. null = grup geneli ortak yapı. */
  async sema(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "org.oku");
    const firmaId = dogrula(opsKimlik, a[0]) ?? null; firmaKontrol(k, firmaId);
    const birimler = firmaId === null
      ? (await db.query("SELECT * FROM org_birim WHERE firma_id IS NULL ORDER BY kod")).rows.map(iso)
      : (await db.query("SELECT * FROM org_birim WHERE firma_id = $1 ORDER BY kod", [firmaId])).rows.map(iso);
    const personelParams: unknown[] = [];
    let personelFiltre = "p.org_gorev_id = g.id AND p.isten_cikis IS NULL";
    if (firmaId !== null) {
      personelParams.push(firmaId);
      personelFiltre += ` AND p.firma_id = $${personelParams.length}`;
    } else if (!k.tumFirmalar) {
      personelParams.push([...k.firmalar]);
      personelFiltre += ` AND p.firma_id = ANY($${personelParams.length}::bigint[])`;
    }
    const gorevler = (await db.query(
      `SELECT g.*, (SELECT count(*) FROM personel p WHERE ${personelFiltre})::int AS personel_sayisi,
              (SELECT t.surum FROM org_gorev_tanimi t WHERE t.gorev_id = g.id AND t.durum = 'YURURLUKTE') AS yururluk_surum,
              (SELECT count(*) FROM org_gorev_tanimi t WHERE t.gorev_id = g.id)::int AS tanim_sayisi
         FROM org_gorev g WHERE ${firmaId === null ? "g.firma_id IS NULL" : `g.firma_id = $${personelParams.push(firmaId)}`} ORDER BY g.kod`, personelParams)).rows.map(iso);
    return { birimler, gorevler };
  },

  async birimKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "org.yaz");
    const g = dogrula(birimSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    const firmaId = g.firmaId ?? null;
    firmaKontrol(k, firmaId);
    const kisaltma = kodTemizle(g.kisaltma), ad = g.ad.trim();
    if (!kisaltmaGecerli(kisaltma)) throw new HttpHatasi(422, "gecersiz-girdi", "Kısaltma 2-4 harf/rakam olmalı (ör. LD, TT)");
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Ad boş olamaz");
    return calistir(db, async (q) => {
      let ust: Record<string, any> | undefined;
      if (g.ustId) {
        ust = await birimGetir(q, k, g.ustId);
        if (kapsamId(ust.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Üst birim aynı kapsamda (firma/grup) olmalı");
        if (ust.tip !== "DEPARTMAN") throw new HttpHatasi(422, "gecersiz-girdi", "Birim doğrudan bir departmanın altında olmalı (en çok 2 düzey)");
      }
      const tip = ust ? "BIRIM" : "DEPARTMAN";
      const amir = g.amirGorevId ?? null;
      if (amir) {
        const ag = await gorevGetir(q, k, amir);
        if (kapsamId(ag.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Amir görevi aynı kapsamda (firma/grup) olmalı");
      }
      if (id) {
        const eski = await birimGetir(q, k, id, true);
        if (kapsamId(eski.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Birimin kapsamı (firma/grup) değiştirilemez");
        // Kod verilince değişmez: kısaltma ve üst birim kod üretiminin parçasıdır, değiştirilemez.
        if (eski.kisaltma !== kisaltma || String(eski.ust_id ?? "") !== String(g.ustId ?? "")) throw new HttpHatasi(409, "kod-degismez", "Kodu oluşturan kısaltma veya üst birim sonradan değiştirilemez; yeni birim açın, eskisini pasifleyin");
        const yeni = { ad, maliyet_merkezi_kodu: g.maliyetMerkeziKodu?.trim() || null, aciklama: g.aciklama?.trim() || null, amir_gorev_id: amir, aktif: g.aktif === undefined ? Number(eski.aktif) : g.aktif ? 1 : 0 };
        await q.query("UPDATE org_birim SET ad=$2, maliyet_merkezi_kodu=$3, aciklama=$4, amir_gorev_id=$5, aktif=$6 WHERE id=$1", [id, yeni.ad, yeni.maliyet_merkezi_kodu, yeni.aciklama, yeni.amir_gorev_id, yeni.aktif]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_birim", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        // Personel kartındaki `departman` metni atama anında kopyalanır (birimdeki kişide üst departmanın adı).
        // Departman adı değişince, yalnız eski adı taşıyan ve bu departman/alt birimlerine bağlı kartlar yeni adı alır.
        if (eski.tip === "DEPARTMAN" && String(eski.ad) !== ad) {
          const kartlar = (await q.query<{ id: number }>(
            `UPDATE personel SET departman = $3, guncelleme = now()
              WHERE org_birim_id IN (SELECT id FROM org_birim WHERE id = $1 OR ust_id = $1) AND departman = $2
              RETURNING id`, [id, eski.ad, ad])).rows;
          for (const p of kartlar) {
            await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: Number(p.id), islem: "GÜNCELLE", olay: "ORG_DEPARTMAN_AD", eski: { departman: eski.ad }, yeni: { departman: ad }, ip });
          }
        }
        return id;
      }
      const kod = ust ? birimKodu(String(ust.kod), kisaltma) : departmanKodu(kisaltma);
      const varMi = firmaId === null
        ? await q.query("SELECT 1 FROM org_birim WHERE firma_id IS NULL AND upper(kod) = upper($1)", [kod])
        : await q.query("SELECT 1 FROM org_birim WHERE firma_id = $1 AND upper(kod) = upper($2)", [firmaId, kod]);
      if (varMi.rowCount) throw new HttpHatasi(409, "tekrar-kayit", `"${kod}" kodlu kayıt zaten var`);
      const yeni = { firma_id: firmaId, ust_id: g.ustId ?? null, tip, kod, kisaltma, ad, maliyet_merkezi_kodu: g.maliyetMerkeziKodu?.trim() || null, aciklama: g.aciklama?.trim() || null, amir_gorev_id: amir };
      const yid = Number((await q.query<{ id: number }>(
        `INSERT INTO org_birim (firma_id, ust_id, tip, kod, kisaltma, ad, maliyet_merkezi_kodu, aciklama, amir_gorev_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [yeni.firma_id, yeni.ust_id, tip, kod, kisaltma, ad, yeni.maliyet_merkezi_kodu, yeni.aciklama, amir])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_birim", kayitId: yid, islem: "EKLE", yeni, ip });
      return yid;
    });
  },

  async birimSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "org.sil");
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = await birimGetir(q, k, id, true);
      if ((await q.query("SELECT 1 FROM org_birim WHERE ust_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Alt birimi olan kayıt silinemez; önce alt birimleri kaldırın ya da pasifleyin");
      if ((await q.query("SELECT 1 FROM org_gorev WHERE birim_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Görevi olan birim silinemez; pasifleyin");
      if ((await q.query("SELECT 1 FROM personel WHERE org_birim_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Personele bağlı birim silinemez; pasifleyin");
      await q.query("DELETE FROM org_birim WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_birim", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  async gorevKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "org.yaz");
    const g = dogrula(gorevSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    const kisaltma = kodTemizle(g.kisaltma), ad = g.ad.trim();
    if (!kisaltmaGecerli(kisaltma)) throw new HttpHatasi(422, "gecersiz-girdi", "Kısaltma 2-4 harf/rakam olmalı (ör. MK)");
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Ad boş olamaz");
    const sgk = g.sgkMeslekKodu?.trim() || null;
    if (sgk && !sgkMeslekKoduGecerli(sgk)) throw new HttpHatasi(422, "gecersiz-girdi", "SGK meslek kodu NNNN.NN biçiminde olmalı (ör. 5223.03)");
    return calistir(db, async (q) => {
      const birim = await birimGetir(q, k, g.birimId);
      const firmaId = kapsamId(birim.firma_id);
      // Departman kodu: görev kodu departman kısaltmasını taşır (birim altındaysa üst departmandan).
      const dept = birim.tip === "DEPARTMAN" ? birim : await birimGetir(q, k, Number(birim.ust_id));
      let bagli: number | null = g.bagliGorevId ?? null;
      if (bagli) {
        const bg = await gorevGetir(q, k, bagli);
        if (kapsamId(bg.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Bağlı görev aynı kapsamda (firma/grup) olmalı");
        if (id && bagli === id) throw new HttpHatasi(422, "gecersiz-girdi", "Görev kendine bağlanamaz");
      }
      const sgkYeterli = g.sgkYeterli === undefined || g.sgkYeterli === null ? null : g.sgkYeterli ? 1 : 0;
      const ortak = { gorev_ailesi: g.gorevAilesi?.trim() || null, seviye: g.seviye ?? null, prim_rolu: g.primRolu ?? null, sgk_meslek_kodu: sgk, sgk_yeterli: sgkYeterli, sgk_notu: g.sgkNotu?.trim() || null, bagli_gorev_id: bagli };
      if (id) {
        const eski = await gorevGetir(q, k, id, true);
        if (String(eski.kod).toUpperCase() !== gorevKodu(String(dept.kod), kisaltma).toUpperCase())
          throw new HttpHatasi(409, "kod-degismez", "Görev kodu kısaltma ve departmana bağlıdır; farklı departmana taşımak için yeni görev açın, eskisini pasifleyin");
        if (bagli) { // döngü kontrolü
          let s: number | null = bagli; const gorulen = new Set<number>([id]);
          while (s !== null) {
            if (gorulen.has(s)) throw new HttpHatasi(422, "gecersiz-girdi", "Bağlı görev zinciri döngü oluşturuyor");
            gorulen.add(s);
            s = ((await q.query("SELECT bagli_gorev_id FROM org_gorev WHERE id = $1", [s])).rows[0]?.bagli_gorev_id as number | null) ?? null;
          }
        }
        const yeni = { ...ortak, birim_id: g.birimId, ad, aktif: g.aktif === undefined ? Number(eski.aktif) : g.aktif ? 1 : 0 };
        await q.query(
          `UPDATE org_gorev SET birim_id=$2, ad=$3, aktif=$4, gorev_ailesi=$5, seviye=$6, sgk_meslek_kodu=$7, sgk_yeterli=$8, sgk_notu=$9, bagli_gorev_id=$10, prim_rolu=$11 WHERE id=$1`,
          [id, yeni.birim_id, yeni.ad, yeni.aktif, yeni.gorev_ailesi, yeni.seviye, yeni.sgk_meslek_kodu, yeni.sgk_yeterli, yeni.sgk_notu, yeni.bagli_gorev_id, yeni.prim_rolu]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip });
        const tasinan = await gorevAdiTasi(q, String(eski.ad), ad, firmaId);
        if (tasinan) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev", kayitId: id, islem: "GÜNCELLE", olay: "GOREV_BAGLARI_TASINDI", eski: { ad: eski.ad }, yeni: { ad, ...tasinan }, ip });
        return id;
      }
      const kod = gorevKodu(String(dept.kod), kisaltma);
      const varMi = firmaId === null
        ? await q.query("SELECT 1 FROM org_gorev WHERE firma_id IS NULL AND upper(kod) = upper($1)", [kod])
        : await q.query("SELECT 1 FROM org_gorev WHERE firma_id = $1 AND upper(kod) = upper($2)", [firmaId, kod]);
      if (varMi.rowCount) throw new HttpHatasi(409, "tekrar-kayit", `"${kod}" kodlu görev zaten var`);
      const yeni = { firma_id: firmaId, birim_id: g.birimId, kod, kisaltma, ad, ...ortak };
      const yid = Number((await q.query<{ id: number }>(
        `INSERT INTO org_gorev (firma_id, birim_id, bagli_gorev_id, kod, kisaltma, ad, gorev_ailesi, seviye, sgk_meslek_kodu, sgk_yeterli, sgk_notu, prim_rolu) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [firmaId, g.birimId, bagli, kod, kisaltma, ad, ortak.gorev_ailesi, ortak.seviye, sgk, sgkYeterli, ortak.sgk_notu, ortak.prim_rolu])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev", kayitId: yid, islem: "EKLE", yeni, ip });
      return yid;
    });
  },

  async gorevSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "org.sil");
    const id = dogrula(kimlik, a[0]);
    await islem(db, async (q) => {
      const eski = await gorevGetir(q, k, id, true);
      if ((await q.query("SELECT 1 FROM org_gorev_tanimi WHERE gorev_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Görev tanımı olan görev silinemez; pasifleyin");
      if ((await q.query("SELECT 1 FROM personel WHERE org_gorev_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Personele bağlı görev silinemez; pasifleyin");
      if ((await q.query("SELECT 1 FROM org_gorev WHERE bagli_gorev_id = $1", [id])).rowCount || (await q.query("SELECT 1 FROM org_birim WHERE amir_gorev_id = $1", [id])).rowCount) throw new HttpHatasi(409, "kullanimda", "Başka kayıtların bağlı olduğu görev silinemez; pasifleyin");
      await q.query("DELETE FROM org_gorev WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  /** `org:tanimListe(gorevId)` → görev tanımı sürümleri (yeniden eskiye) ve maddeleri. */
  async tanimListe(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "org.oku");
    const gorevId = dogrula(kimlik, a[0]);
    const g = await gorevGetir(db, k, gorevId);
    const tanimlar = (await db.query("SELECT * FROM org_gorev_tanimi WHERE gorev_id = $1 ORDER BY surum DESC", [gorevId])).rows;
    const maddeler = tanimlar.length ? (await db.query("SELECT * FROM org_gorev_madde WHERE tanim_id = ANY($1::bigint[]) ORDER BY tanim_id, sira, id", [tanimlar.map((t) => t.id)])).rows : [];
    return tanimlar.map((t) => ({ ...iso(t), gorev_kod: g.kod, surum_kodu: `GT-${g.kod}/v${t.surum}`, maddeler: maddeler.filter((m) => String(m.tanim_id) === String(t.id)) }));
  },

  /** `org:tanimKaydet(girdi, id?)`: id yoksa yeni TASLAK sürüm (sürüm no otomatik); id varsa yalnız TASLAK değiştirilir. */
  async tanimKaydet(db: Havuz | Istemci, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "org.yaz");
    const g = dogrula(tanimSema, a[0]); const id = a[1] === undefined || a[1] === null ? undefined : dogrula(kimlik, a[1]);
    return calistir(db, async (q) => {
      const gorev = await gorevGetir(q, k, g.gorevId, true);
      let tanimId = id;
      const eski = id ? (await q.query("SELECT * FROM org_gorev_tanimi WHERE id = $1 FOR UPDATE", [id])).rows[0] : undefined;
      if (id) {
        if (!eski || Number(eski.gorev_id) !== g.gorevId) throw new HttpHatasi(404, "bulunamadi", "Görev tanımı bulunamadı");
        if (eski.durum !== "TASLAK") throw new HttpHatasi(409, "kilitli", "Yalnız TASLAK sürüm değiştirilebilir; değişiklik için yeni sürüm açın");
        await q.query("UPDATE org_gorev_tanimi SET amac=$2, nitelikler=$3, calisma_kosullari=$4, hazirlayan=$5 WHERE id=$1", [id, g.amac?.trim() || null, g.nitelikler?.trim() || null, g.calismaKosullari?.trim() || null, g.hazirlayan?.trim() || null]);
      } else {
        const surum = Number((await q.query<{ s: number }>("SELECT COALESCE(max(surum),0)+1 AS s FROM org_gorev_tanimi WHERE gorev_id = $1", [g.gorevId])).rows[0]!.s);
        tanimId = Number((await q.query<{ id: number }>(
          `INSERT INTO org_gorev_tanimi (gorev_id, surum, amac, nitelikler, calisma_kosullari, hazirlayan) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [g.gorevId, surum, g.amac?.trim() || null, g.nitelikler?.trim() || null, g.calismaKosullari?.trim() || null, g.hazirlayan?.trim() || null])).rows[0]!.id);
      }
      // Maddeler: kodu verilen mevcut madde korunur (kod değişmez), yeni maddeler sayaçtan kod alır, listede olmayanlar silinir.
      const mevcut = new Map((await q.query<{ id: number; kod: string }>("SELECT id, kod FROM org_gorev_madde WHERE tanim_id = $1", [tanimId])).rows.map((m) => [m.kod, Number(m.id)]));
      const korunan = new Set<string>();
      let sira = 0;
      for (const m of g.maddeler) {
        sira += 1;
        const kod = m.kod && mevcut.has(m.kod) && !korunan.has(m.kod) ? m.kod : maddeKodu(String(gorev.kod), await sonrakiNo(q, kapsamId(gorev.firma_id), `G-${gorev.kod}`));
        korunan.add(kod);
        if (mevcut.has(kod)) await q.query("UPDATE org_gorev_madde SET sira=$2, tur=$3, metin=$4, surec_kodu=$5 WHERE id=$1", [mevcut.get(kod), sira, m.tur, m.metin.trim(), m.surecKodu?.trim() || null]);
        else await q.query("INSERT INTO org_gorev_madde (tanim_id, kod, sira, tur, metin, surec_kodu) VALUES ($1,$2,$3,$4,$5,$6)", [tanimId, kod, sira, m.tur, m.metin.trim(), m.surecKodu?.trim() || null]);
      }
      for (const [kod, mid] of mevcut) if (!korunan.has(kod)) await q.query("DELETE FROM org_gorev_madde WHERE id = $1", [mid]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev_tanimi", kayitId: tanimId!, islem: id ? "GÜNCELLE" : "EKLE", eski, yeni: { gorevId: g.gorevId, maddeSayisi: g.maddeler.length }, ip });
      return tanimId!;
    });
  },

  /** `org:tanimDurum(id, durum)`: TASLAK→ONAYLI→YURURLUKTE (öncekisi ARŞİV); belge kodu ve revizyon ilk onayda verilir. */
  async tanimDurum(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "org.onayla");
    const id = dogrula(kimlik, a[0]); const hedef = dogrula(z.enum(["ONAYLI", "YURURLUKTE", "ARSIV"]), a[1]);
    await islem(db, async (q) => {
      const t = (await q.query("SELECT * FROM org_gorev_tanimi WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!t) throw new HttpHatasi(404, "bulunamadi", "Görev tanımı bulunamadı");
      const gorev = await gorevGetir(q, k, Number(t.gorev_id), true);
      const yol: Record<string, string[]> = { TASLAK: ["ONAYLI"], ONAYLI: ["YURURLUKTE", "ARSIV"], YURURLUKTE: ["ARSIV"], ARSIV: [] };
      if (!yol[t.durum as string]?.includes(hedef)) throw new HttpHatasi(409, "gecersiz-durum", `${t.durum} → ${hedef} geçişi yapılamaz`);
      if (hedef === "ONAYLI") {
        if (!(await q.query("SELECT 1 FROM org_gorev_madde WHERE tanim_id = $1", [id])).rowCount) throw new HttpHatasi(422, "eksik", "Onay için en az bir görev maddesi gerekir");
        if (String(t.hazirlayan ?? "").trim() === k.kullaniciAdi) throw new HttpHatasi(409, "ayni-kisi", "Hazırlayan kendi görev tanımını onaylayamaz");
        const belge = t.belge_kodu ?? belgeKodu(await sonrakiNo(q, kapsamId(gorev.firma_id), "İK-GT"));
        const rev = revizyonEtiketi(t.surum);
        await q.query("UPDATE org_gorev_tanimi SET durum='ONAYLI', onaylayan=$2, belge_kodu=$3, revizyon=$4 WHERE id=$1", [id, k.kullaniciAdi, belge, rev]);
      } else if (hedef === "YURURLUKTE") {
        await q.query("UPDATE org_gorev_tanimi SET durum='ARSIV' WHERE gorev_id = $1 AND durum = 'YURURLUKTE'", [t.gorev_id]);
        await q.query("UPDATE org_gorev_tanimi SET durum='YURURLUKTE', yururluk_tarihi = COALESCE(yururluk_tarihi, CURRENT_DATE) WHERE id=$1", [id]);
      } else await q.query("UPDATE org_gorev_tanimi SET durum='ARSIV' WHERE id=$1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "org_gorev_tanimi", kayitId: id, islem: "GÜNCELLE", olay: `durum ${t.durum} → ${hedef}`, ip });
    });
  },

  /**
   * `org:kontrol(firmaId?)`: veri sağlığı. Personel kartındaki serbest metin görevlerin görev kataloğuyla eşleşmesi (öneri; yazmaz),
   * tanımsız görevler, SGK kodu eksik görevler. null = grup geneli ortak katalog + erişilebilir tüm firmalardaki aktif personel.
   */
  async kontrol(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "org.oku");
    const firmaId = dogrula(opsKimlik, a[0]) ?? null; firmaKontrol(k, firmaId);
    const gorevler = firmaId === null
      ? (await db.query("SELECT id, kod, ad, sgk_meslek_kodu, aktif FROM org_gorev WHERE firma_id IS NULL")).rows
      : (await db.query("SELECT id, kod, ad, sgk_meslek_kodu, aktif FROM org_gorev WHERE firma_id = $1", [firmaId])).rows;
    const adHaritasi = new Map<string, { id: number; kod: string }>();
    for (const g of gorevler) adHaritasi.set(metinNormal(String(g.ad)), { id: Number(g.id), kod: String(g.kod) });
    let personelKosul = "isten_cikis IS NULL";
    const personelParams: unknown[] = [];
    if (firmaId !== null) {
      personelParams.push(firmaId);
      personelKosul += ` AND firma_id = $${personelParams.length}`;
    } else if (!k.tumFirmalar) {
      personelParams.push([...k.firmalar]);
      personelKosul += ` AND firma_id = ANY($${personelParams.length}::bigint[])`;
    }
    const metinler = (await db.query(
      `SELECT COALESCE(btrim(gorev),'') AS gorev, count(*)::int AS sayi, count(org_gorev_id)::int AS bagli
         FROM personel WHERE ${personelKosul} GROUP BY 1 ORDER BY sayi DESC, 1`, personelParams)).rows;
    const eslesme = metinler.filter((m) => m.gorev !== "").map((m) => {
      const e = adHaritasi.get(metinNormal(String(m.gorev)));
      return { gorev: m.gorev as string, personelSayisi: Number(m.sayi), bagli: Number(m.bagli), oneriGorevId: e?.id ?? null, oneriKod: e?.kod ?? null };
    });
    const tanimsiz = firmaId === null
      ? (await db.query(
        `SELECT g.id, g.kod, g.ad FROM org_gorev g WHERE g.firma_id IS NULL AND g.aktif = 1
            AND NOT EXISTS (SELECT 1 FROM org_gorev_tanimi t WHERE t.gorev_id = g.id AND t.durum = 'YURURLUKTE') ORDER BY g.kod`)).rows
      : (await db.query(
        `SELECT g.id, g.kod, g.ad FROM org_gorev g WHERE g.firma_id = $1 AND g.aktif = 1
            AND NOT EXISTS (SELECT 1 FROM org_gorev_tanimi t WHERE t.gorev_id = g.id AND t.durum = 'YURURLUKTE') ORDER BY g.kod`, [firmaId])).rows;
    return {
      gorevsizPersonel: Number(metinler.find((m) => m.gorev === "")?.sayi ?? 0),
      eslesme,
      tanimsizGorevler: tanimsiz,
      sgkKodsuzGorevler: gorevler.filter((g) => g.aktif && !g.sgk_meslek_kodu).map((g) => ({ id: Number(g.id), kod: g.kod, ad: g.ad })),
    };
  },

  /** Serbest metin görevli (henüz org_gorev_id bağlanmamış) aktif personelleri seçilen organizasyon görevlerine toplu bağlar ve görev geçmişi yazar. */
  async personelEsle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ guncellenen: number }> {
    gerekli(k, "org.yaz");
    gerekli(k, "personel.yaz");
    const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    const eslemeler = dogrula(
      z.array(z.object({
        gorevMetni: z.string().trim().min(1).max(200),
        orgGorevId: kimlik,
        tarih: z.string().regex(TARIH).nullish(),
      }).strict()).min(1).max(200),
      a[0],
    );
    const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
    return islem(db, async (q) => {
      let guncellenen = 0;
      for (const e of eslemeler) {
        const og = await gorevGetir(q, k, e.orgGorevId);
        const birimId = Number(og.birim_id);
        const birim = (await q.query<{ id: number; tip: string; ad: string; ust_id: number | null }>("SELECT id, tip, ad, ust_id FROM org_birim WHERE id = $1", [birimId])).rows[0];
        let departmanAd: string | null = null;
        if (birim) {
          if (birim.tip === "DEPARTMAN") departmanAd = birim.ad;
          else if (birim.ust_id) {
            const ust = (await q.query<{ ad: string }>("SELECT ad FROM org_birim WHERE id = $1", [birim.ust_id])).rows[0];
            departmanAd = ust?.ad ?? birim.ad;
          } else departmanAd = birim.ad;
        }
        const prm: unknown[] = [e.gorevMetni];
        let firmaFiltre = "";
        if (!k.tumFirmalar) {
          prm.push([...k.firmalar]);
          firmaFiltre = ` AND firma_id = ANY($${prm.length}::bigint[])`;
        }
        if (og.firma_id !== null) {
          prm.push(Number(og.firma_id));
          firmaFiltre += ` AND firma_id = $${prm.length}`;
        }
        const personeller = (await q.query<{ id: number; gorev: string | null; departman: string | null; org_gorev_id: number | null; org_birim_id: number | null }>(
          `SELECT id, gorev, departman, org_gorev_id, org_birim_id FROM personel
            WHERE isten_cikis IS NULL AND org_gorev_id IS NULL AND btrim(COALESCE(gorev, '')) = $1${firmaFiltre}
            FOR UPDATE`,
          prm,
        )).rows;
        if (!personeller.length) continue;
        const idler = personeller.map((p) => Number(p.id));
        await q.query(
          `UPDATE personel SET org_gorev_id = $2, org_birim_id = $3, gorev = $4, departman = COALESCE(NULLIF($5, ''), departman), guncelleme = now()
            WHERE id = ANY($1::bigint[])`,
          [idler, e.orgGorevId, birimId, og.ad, departmanAd ?? ""],
        );
        const gecmisTarih = e.tarih ?? bugun;
        for (const p of personeller) {
          const pid = Number(p.id);
          await gecmisYaz(q, k.kullaniciAdi, ip, {
            personelId: pid,
            tarih: gecmisTarih,
            tur: "GÖREV",
            eski: p.gorev?.trim() || null,
            yeni: String(og.ad),
            orgGorevId: e.orgGorevId,
            orgBirimId: birimId,
            kaynak: "AKTARIM",
            aciklama: `Organizasyon görevi bağlandı (${String(og.kod)})`,
          });
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi,
            tablo: "personel",
            kayitId: pid,
            islem: "GÜNCELLE",
            olay: "ORG_GOREV_ESLE",
            eski: { org_gorev_id: p.org_gorev_id, gorev: p.gorev },
            yeni: { org_gorev_id: e.orgGorevId, org_birim_id: birimId, gorev: og.ad },
            ip,
          });
          guncellenen++;
        }
      }
      return { guncellenen };
    });
  },
};
