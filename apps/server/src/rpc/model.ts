/**
 * Veri Modeli (`model:*`): sorgu çalıştırma, ölçüler, kayıtlı sorgular ve panolar.
 * Sorgu/pano kayıtta yalnız alan kimliklerini taşır; çalıştırırken ÇAĞIRANIN izin ve firma kapsamıyla derlenir (alana bağlı olan da öyle:
 * alan üyeliği bordro verisi görmek demek değildir). Sorgular salt okunur işlemde, zaman aşımıyla çalışır.
 */
import type { Havuz } from "@bordro/db-pg";
import {
  FILTRE_ADLARI, bilesenTuru, gorunurModelTablolari, modelAlani, sorguDerle,
  type KayitliSorgu, type ModelSonucu, type ModelSorgusu, type OlcuTanimi, type Pano, type PanoAyari, type PanoOgesi, type SorguFiltresi,
} from "@bordro/db/veri-modeli";
import { buyukHarf } from "@bordro/db/olcu-dili";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { modelCalistir } from "../model/calistir.js";
import { olcuDenetle, olcuKutuphanesi, olcuTanimlari } from "../model/olcu.js";
import { ModelHatasi } from "@bordro/db/veri-modeli";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const id = z.number().int().positive();
const alanKimligi = z.string().regex(/^[a-zA-Z]+\.[a-zA-Z]+$/);
const veriTuru = z.enum(["metin", "sayi", "para", "tarih", "yuzde"]);
const deger = z.union([z.string().max(200), z.number()]);
const filtreSema = z.object({
  alan: alanKimligi,
  op: z.enum(["esit", "esitDegil", "icinde", "buyuk", "kucuk", "arasinda", "icerir", "bos", "dolu"]),
  deger: z.union([deger, z.array(deger).max(300)]).optional(),
});
export const sorguSema = z.object({
  kaynak: z.string().regex(/^[a-z]+$/),
  boyutlar: z.array(alanKimligi).max(8),
  sutunlar: z.array(alanKimligi).max(4).optional(),
  olculer: z.array(z.object({ alan: alanKimligi, toplama: z.enum(["toplam", "ortalama", "say", "tekil", "en_az", "en_cok"]) })).max(12),
  hesaplananlar: z.array(z.object({ ad: z.string().max(80), ifade: z.string().max(2000), veriTuru })).max(8).optional(),
  filtreler: z.array(filtreSema).max(20).optional(),
  sirala: z.object({ kolon: z.string().regex(/^[bsoh]\d{1,2}$/), azalan: z.boolean() }).optional(),
  limit: z.number().int().min(1).max(5000).optional(),
});
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const izinFn = (k: Kimlik) => (i: string) => izinVar(k, i);
const modelHatasi = <T>(f: () => T): T => {
  try { return f(); } catch (e) { if (e instanceof ModelHatasi) throw hata422(e.message); throw e; }
};
const firmaKontrol = (k: Kimlik, firmaId: number | null) => {
  if (firmaId !== null && !firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "yetki-yok", "Bu firmaya erişiminiz yok");
};

async function calistir(db: Havuz, k: Kimlik, sorgu: ModelSorgusu, firmaId: number | null): Promise<ModelSonucu> {
  firmaKontrol(k, firmaId);
  const kutuphane = await olcuKutuphanesi(db, firmaId);
  try { return await modelCalistir(db, sorgu, { izin: izinFn(k), firmalar: firmaSuzgeci(k), firmaId, kutuphane }); }
  catch (e) { if (e instanceof ModelHatasi) throw hata422(e.message); throw e; }
}

// ---------- Kayıtlı sorgu / pano ortak ----------
interface Satir { id: number; firma_id: number | null; ad: string; aciklama: string | null; sahip_id: number; alan_id: number | null; sahip: string; guncelleme: Date }
interface SorguSatiri extends Satir { klasor: string | null; sorgu: ModelSorgusu; gorunum: KayitliSorgu["gorunum"] }
interface PanoSatiri extends Satir { ogeler: PanoOgesi[]; yil: number | null; ayar: PanoAyari }
const ortak = (r: Satir) => ({
  id: Number(r.id), firmaId: r.firma_id === null ? null : Number(r.firma_id), ad: r.ad, aciklama: r.aciklama,
  alanId: r.alan_id === null ? null : Number(r.alan_id), sahip: r.sahip, guncelleme: new Date(r.guncelleme).toISOString(),
});
const sorguEsle = (r: SorguSatiri): KayitliSorgu => ({ ...ortak(r), klasor: r.klasor, sorgu: r.sorgu, gorunum: r.gorunum });
const panoEsle = (r: PanoSatiri): Pano => ({ ...ortak(r), ogeler: r.ogeler, yil: r.yil, ayar: r.ayar ?? {} });
const SORGU_SEC = `SELECT q.id, q.firma_id, q.ad, q.klasor, q.aciklama, q.sorgu, q.gorunum, q.sahip_id, q.alan_id, q.guncelleme, u.ad_soyad AS sahip FROM model_sorgu q JOIN kullanici u ON u.id = q.sahip_id`;
const PANO_SEC = `SELECT q.id, q.firma_id, q.ad, q.aciklama, q.ogeler, q.yil, q.ayar, q.sahip_id, q.alan_id, q.guncelleme, u.ad_soyad AS sahip FROM model_pano q JOIN kullanici u ON u.id = q.sahip_id`;

type Tablo = "model_sorgu" | "model_pano";
/** Liste: alanId verilirse o alanın kayıtları (alana erişim gerekir); verilmezse kişisel kayıtlarım. firmaId: o firmaya özel + tüm firmalar. */
async function listele<T extends Satir>(db: Havuz, k: Kimlik, sec: string, alanId: number | null, firmaId: number | null, sira: string): Promise<T[]> {
  firmaKontrol(k, firmaId);
  if (alanId !== null) {
    await alanKapisi(db, k, alanId, "oku");
    return (await db.query<T>(`${sec} WHERE q.alan_id = $1 ORDER BY ${sira}`, [alanId])).rows;
  }
  return (await db.query<T>(
    `${sec} WHERE q.alan_id IS NULL AND q.sahip_id = $1 AND (q.firma_id IS NULL OR $2::bigint IS NULL OR q.firma_id = $2) ORDER BY ${sira}`, [k.kullaniciId, firmaId])).rows;
}

/** Değiştirme/silme: kişisel kaydı yalnız sahibi; alan kaydını sahibi ya da alanda DÜZENLE yetkisi olan. */
async function kayitYetkisi(db: Havuz, k: Kimlik, s: { sahip_id: number; alan_id: number | null }): Promise<void> {
  if (s.alan_id === null) {
    if (Number(s.sahip_id) !== k.kullaniciId) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı");
    return;
  }
  await alanKapisi(db, k, Number(s.alan_id), Number(s.sahip_id) === k.kullaniciId ? "oku" : "yaz");
}
async function adCakismasi(db: Havuz, tablo: Tablo, k: Kimlik, alanId: number | null, firmaId: number | null, ad: string, haric?: number) {
  const r = await db.query<{ id: number; ad: string }>(
    `SELECT id, ad FROM ${tablo} WHERE COALESCE(alan_id, 0) = COALESCE($1::bigint, 0) AND (alan_id IS NOT NULL OR sahip_id = $2) AND firma_id IS NOT DISTINCT FROM $3`, [alanId, k.kullaniciId, firmaId]);
  if (r.rows.some((x) => Number(x.id) !== haric && x.ad.toLocaleUpperCase("tr") === ad.toLocaleUpperCase("tr"))) {
    throw hata422(`"${ad}" adında bir ${tablo === "model_sorgu" ? "sorgu" : "pano"} zaten var.`);
  }
}
async function firmaVar(db: Havuz, firmaId: number | null) {
  if (firmaId !== null && !(await db.query("SELECT 1 FROM firma WHERE id = $1", [firmaId])).rowCount) throw hata422("Firma bulunamadı");
}

const sorguGirdi = z.object({
  id: id.optional(), firmaId: id.nullable(), ad: z.string().trim().min(1).max(120), klasor: z.string().trim().max(80).nullish(), aciklama: z.string().max(500).nullish(),
  sorgu: sorguSema, gorunum: z.enum(["tablo", "bar", "line", "donut", "kpi"]), alanId: id.nullish(),
});
const panoOge = z.object({
  id: z.union([z.string().max(60), z.number()]), sorguId: id.optional(), sorgu: sorguSema.optional(), baslik: z.string().max(120).optional(), altBaslik: z.string().max(200).optional(),
  gorunum: z.string().max(30), genislik: z.number(), yukseklik: z.number(),
  ayar: z.object({ kisa: z.boolean().optional(), hedef: z.number().optional(), etiket: z.boolean().optional(), metin: z.string().max(5000).optional(), lejantYok: z.boolean().optional() }).optional(),
});
const panoGirdi = z.object({
  id: id.optional(), firmaId: id.nullable(), ad: z.string().trim().min(1).max(120), aciklama: z.string().max(500).nullish(), ogeler: z.array(panoOge).max(60),
  yil: z.number().int().nullable(), alanId: id.nullish(),
  ayar: z.object({ palet: z.string().max(30).optional(), zemin: z.enum(["tema", "lacivert"]).optional(), suzgecler: z.array(filtreSema).max(20).optional() }).optional(),
});
const olcuGirdi = z.object({
  id: id.optional(), firmaId: id.nullable(), tur: z.enum(["OLCU", "FONKSIYON"]), ad: z.string().trim().min(1).max(80), kaynak: z.string().regex(/^[a-z]+$/).nullable(),
  parametreler: z.array(z.string().max(40)).max(10), ifade: z.string().max(4000), veriTuru, aciklama: z.string().max(500).nullable(),
});

export const modelKanallari = {
  /** Kullanıcının izniyle görebildiği kaynaklar (arayüz modeli kendisi süzer; bu, sunucu görünümünü doğrulamak içindir). */
  async tanim(k: Kimlik) {
    return { tablolar: gorunurModelTablolari(izinFn(k)).map((t) => ({ id: t.id, ad: t.ad, olgu: t.olgu, alanlar: t.alanlar.map((a) => a.id) })) };
  },

  async sorgula(db: Havuz, k: Kimlik, a: unknown[]): Promise<ModelSonucu> {
    const firmaId = dogrula(id.nullish(), a[0]) ?? null;
    return calistir(db, k, dogrula(sorguSema, a[1]), firmaId);
  },

  /** Süzgeç seçimi için bir boyutun farklı değerleri (en çok 300). */
  async degerler(db: Havuz, k: Kimlik, a: unknown[]): Promise<Array<string | number>> {
    const firmaId = dogrula(id.nullish(), a[0]) ?? null;
    const kaynak = dogrula(z.string().regex(/^[a-z]+$/), a[1]);
    const alan = dogrula(alanKimligi, a[2]);
    const r = await calistir(db, k, { kaynak, boyutlar: [alan], olculer: [], limit: 300 }, firmaId);
    return r.satirlar.map((s) => s.b0).filter((v): v is string | number => v !== null && v !== undefined);
  },

  // ----- Ölçüler -----
  async olculer(db: Havuz, k: Kimlik, a: unknown[]): Promise<OlcuTanimi[]> {
    const firmaId = dogrula(id.nullish(), a[0]) ?? null;
    firmaKontrol(k, firmaId);
    return olcuTanimlari(db, firmaId);
  },
  async olcuKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const g = dogrula(olcuGirdi, a[0]);
    firmaKontrol(k, g.firmaId);
    await firmaVar(db, g.firmaId);
    const ad = g.tur === "FONKSIYON" ? buyukHarf(g.ad) : g.ad;
    const mevcut = (await db.query<{ id: number; ad: string }>("SELECT id, ad FROM olcu_tanimi WHERE tur = $1 AND firma_id IS NOT DISTINCT FROM $2", [g.tur, g.firmaId])).rows;
    if (mevcut.some((r) => Number(r.id) !== g.id && buyukHarf(r.ad) === buyukHarf(ad))) throw hata422(`"${ad}" adında bir ${g.tur === "OLCU" ? "ölçü" : "fonksiyon"} zaten var.`);
    const tanim = { ...g, ad, kaynak: g.tur === "OLCU" ? g.kaynak : null, parametreler: g.tur === "FONKSIYON" ? g.parametreler : [] };
    const kutuphane = await olcuKutuphanesi(db, g.firmaId, g.id);
    modelHatasi(() => olcuDenetle({ ...tanim, aciklama: g.aciklama }, kutuphane, izinFn(k)));
    const kayit = [g.firmaId, g.tur, ad, tanim.kaynak, JSON.stringify(tanim.parametreler), g.ifade.trim(), g.veriTuru, g.aciklama?.trim() || null];
    if (g.id) {
      const eski = (await db.query("SELECT ad FROM olcu_tanimi WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Tanım bulunamadı");
      await db.query(
        "UPDATE olcu_tanimi SET firma_id=$2, tur=$3, ad=$4, kaynak=$5, parametreler=$6, ifade=$7, veri_turu=$8, aciklama=$9, guncelleme=now() WHERE id=$1", [g.id, ...kayit]);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "olcu_tanimi", kayitId: g.id, islem: "GÜNCELLE", eski: { ad: eski.ad }, yeni: { ad }, ip });
      return g.id;
    }
    const r = (await db.query<{ id: number }>(
      "INSERT INTO olcu_tanimi (firma_id, tur, ad, kaynak, parametreler, ifade, veri_turu, aciklama, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [...kayit, k.kullaniciAdi])).rows[0]!;
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "olcu_tanimi", kayitId: Number(r.id), islem: "EKLE", yeni: { ad }, ip });
    return Number(r.id);
  },
  async olcuSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const oid = dogrula(id, a[0]);
    const eski = (await db.query<{ ad: string; firma_id: number | null }>("SELECT ad, firma_id FROM olcu_tanimi WHERE id = $1", [oid])).rows[0];
    if (!eski) return;
    firmaKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
    await db.query("DELETE FROM olcu_tanimi WHERE id = $1", [oid]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "olcu_tanimi", kayitId: oid, islem: "SİL", eski: { ad: eski.ad }, ip });
  },

  // ----- Kayıtlı sorgular -----
  /** `alanId` verilirse o alanın sorguları (alana erişim gerekir); verilmezse kişisel sorgularım. */
  async sorgular(db: Havuz, k: Kimlik, a: unknown[]): Promise<KayitliSorgu[]> {
    const firmaId = dogrula(id.nullish(), a[0]) ?? null;
    const alanId = dogrula(id.nullish(), a[1]) ?? null;
    return (await listele<SorguSatiri>(db, k, SORGU_SEC, alanId, firmaId, "COALESCE(q.klasor, ''), lower(q.ad)")).map(sorguEsle);
  },

  /** Kayıtlı sorguyu çağıranın yetkisiyle çalıştırır (alana bağlıysa alana erişim gerekir). */
  async sorguCalistir(db: Havuz, k: Kimlik, a: unknown[]): Promise<{ sorgu: KayitliSorgu; sonuc: ModelSonucu }> {
    const sid = dogrula(id, a[0]);
    const firmaId = dogrula(id.nullish(), a[1]) ?? null;
    const r = (await db.query<SorguSatiri>(`${SORGU_SEC} WHERE q.id = $1`, [sid])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Sorgu bulunamadı");
    await erisimKapisi(db, k, r);
    return { sorgu: sorguEsle(r), sonuc: await calistir(db, k, r.sorgu, firmaId ?? (r.firma_id === null ? null : Number(r.firma_id))) };
  },

  async sorguKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const g = dogrula(sorguGirdi, a[0]);
    firmaKontrol(k, g.firmaId);
    await firmaVar(db, g.firmaId);
    const alanId = g.alanId ?? null;
    if (alanId !== null) await alanKapisi(db, k, alanId, "yaz");
    // Kaydedilen sorgu en azından çağıranın yetkisiyle derlenebilmeli (geçersiz/yetkisiz alan, bozuk formül kaydedilmez).
    const kutuphane = await olcuKutuphanesi(db, g.firmaId);
    modelHatasi(() => sorguDerle(g.sorgu, g.firmaId, kutuphane, { izin: izinFn(k), firmalar: firmaSuzgeci(k) }));
    await adCakismasi(db, "model_sorgu", k, alanId, g.firmaId, g.ad, g.id);
    const kayit = [g.firmaId, g.ad, g.klasor || null, JSON.stringify(g.sorgu), g.gorunum, g.aciklama?.trim() || null, alanId];
    if (g.id) {
      const eski = (await db.query<{ sahip_id: number; alan_id: number | null }>("SELECT sahip_id, alan_id FROM model_sorgu WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Sorgu bulunamadı");
      await kayitYetkisi(db, k, eski);
      await db.query("UPDATE model_sorgu SET firma_id=$2, ad=$3, klasor=$4, sorgu=$5, gorunum=$6, aciklama=$7, alan_id=$8, guncelleme=now() WHERE id=$1", [g.id, ...kayit]);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_sorgu", kayitId: g.id, islem: "GÜNCELLE", yeni: { ad: g.ad, alanId }, ip });
      return g.id;
    }
    const r = (await db.query<{ id: number }>(
      "INSERT INTO model_sorgu (firma_id, ad, klasor, sorgu, gorunum, aciklama, alan_id, sahip_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [...kayit, k.kullaniciId])).rows[0]!;
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_sorgu", kayitId: Number(r.id), islem: "EKLE", yeni: { ad: g.ad, alanId }, ip });
    return Number(r.id);
  },

  async sorguSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const sid = dogrula(id, a[0]);
    const eski = (await db.query<{ ad: string; sahip_id: number; alan_id: number | null }>("SELECT ad, sahip_id, alan_id FROM model_sorgu WHERE id = $1", [sid])).rows[0];
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Sorgu bulunamadı");
    await kayitYetkisi(db, k, eski);
    await db.query("DELETE FROM model_sorgu WHERE id = $1", [sid]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_sorgu", kayitId: sid, islem: "SİL", eski: { ad: eski.ad }, ip });
  },

  // ----- Panolar -----
  async panolar(db: Havuz, k: Kimlik, a: unknown[]): Promise<Pano[]> {
    const firmaId = dogrula(id.nullish(), a[0]) ?? null;
    const alanId = dogrula(id.nullish(), a[1]) ?? null;
    return (await listele<PanoSatiri>(db, k, PANO_SEC, alanId, firmaId, "lower(q.ad)")).map(panoEsle);
  },

  async panoKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const g = dogrula(panoGirdi, a[0]);
    firmaKontrol(k, g.firmaId);
    await firmaVar(db, g.firmaId);
    if (g.yil !== null && (g.yil < 2000 || g.yil > 2100)) throw hata422("Yıl geçersiz.");
    const alanId = g.alanId ?? null;
    if (alanId !== null) await alanKapisi(db, k, alanId, "yaz");
    const kutuphane = await olcuKutuphanesi(db, g.firmaId);
    const secenek = { izin: izinFn(k), firmalar: firmaSuzgeci(k) };
    const ogeler = g.ogeler.map((o): PanoOgesi => {
      const gorunum = bilesenTuru(o.gorunum);
      let sorgu = o.sorgu as ModelSorgusu | undefined;
      if (sorgu && (sorgu.boyutlar.length || sorgu.olculer.length || sorgu.hesaplananlar?.length)) {
        try { sorguDerle(sorgu, g.firmaId, kutuphane, secenek); } catch (e) {
          if (e instanceof ModelHatasi) throw hata422(`"${o.baslik || "Başlıksız"}" kartının sorgusu geçersiz: ${e.message}`);
          throw e;
        }
      }
      if (!sorgu && o.sorguId === undefined && gorunum !== "metin") sorgu = { kaynak: "bordro", boyutlar: [], olculer: [] };
      return {
        id: String(o.id), sorguId: sorgu ? undefined : o.sorguId, sorgu, baslik: o.baslik?.trim() || undefined, altBaslik: o.altBaslik?.trim() || undefined, gorunum,
        ayar: o.ayar ? { kisa: o.ayar.kisa, etiket: o.ayar.etiket || undefined, lejantYok: o.ayar.lejantYok || undefined, hedef: Number.isFinite(o.ayar.hedef) ? o.ayar.hedef : undefined, metin: o.ayar.metin || undefined } : undefined,
        genislik: Math.min(4, Math.max(1, Math.round(o.genislik))) as PanoOgesi["genislik"],
        yukseklik: Math.min(4, Math.max(1, Math.round(o.yukseklik))) as PanoOgesi["yukseklik"],
      };
    });
    const suzgecler: SorguFiltresi[] = (g.ayar?.suzgecler ?? []).map((f) => {
      if (!modelAlani(f.alan)) throw hata422(`Süzgeç alanı bilinmiyor: ${f.alan}`);
      if (!(f.op in FILTRE_ADLARI)) throw hata422("Süzgeç işleci geçersiz.");
      return { alan: f.alan, op: f.op, deger: f.deger };
    });
    const ayar: PanoAyari = { palet: g.ayar?.palet || undefined, zemin: g.ayar?.zemin === "lacivert" ? "lacivert" : undefined, suzgecler: suzgecler.length ? suzgecler : undefined };
    await adCakismasi(db, "model_pano", k, alanId, g.firmaId, g.ad, g.id);
    const kayit = [g.firmaId, g.ad, g.aciklama?.trim() || null, JSON.stringify(ogeler), g.yil, JSON.stringify(ayar), alanId];
    if (g.id) {
      const eski = (await db.query<{ sahip_id: number; alan_id: number | null }>("SELECT sahip_id, alan_id FROM model_pano WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Pano bulunamadı");
      await kayitYetkisi(db, k, eski);
      await db.query("UPDATE model_pano SET firma_id=$2, ad=$3, aciklama=$4, ogeler=$5, yil=$6, ayar=$7, alan_id=$8, guncelleme=now() WHERE id=$1", [g.id, ...kayit]);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_pano", kayitId: g.id, islem: "GÜNCELLE", yeni: { ad: g.ad, alanId }, ip });
      return g.id;
    }
    const r = (await db.query<{ id: number }>(
      "INSERT INTO model_pano (firma_id, ad, aciklama, ogeler, yil, ayar, alan_id, sahip_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [...kayit, k.kullaniciId])).rows[0]!;
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_pano", kayitId: Number(r.id), islem: "EKLE", yeni: { ad: g.ad, alanId }, ip });
    return Number(r.id);
  },

  async panoSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const pid = dogrula(id, a[0]);
    const eski = (await db.query<{ ad: string; sahip_id: number; alan_id: number | null }>("SELECT ad, sahip_id, alan_id FROM model_pano WHERE id = $1", [pid])).rows[0];
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Pano bulunamadı");
    await kayitYetkisi(db, k, eski);
    await db.query("DELETE FROM model_pano WHERE id = $1", [pid]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "model_pano", kayitId: pid, islem: "SİL", eski: { ad: eski.ad }, ip });
  },
};

/** Kayıtlı sorgunun kapısı: kişiselse yalnız sahibi, alandaysa alana erişen. */
async function erisimKapisi(db: Havuz, k: Kimlik, r: { sahip_id: number; alan_id: number | null }): Promise<void> {
  if (r.alan_id === null) { if (Number(r.sahip_id) !== k.kullaniciId) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı"); }
  else await alanKapisi(db, k, Number(r.alan_id), "oku");
}
