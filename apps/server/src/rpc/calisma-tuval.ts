/**
 * Çalışma alanı "Çalışmalar" (`alan:tuval*`): eski Maaş Çalışmaları tuvalinin alan içindeki karşılığı.
 * Her çalışma yapıt sekmeli tek belgedir (tablo, sayfa, tahta, pano, ...); genel içerik tipidir, ücret izni gerekmez.
 * İzin yalnız maaş verisi bağlanan çalışmaya uygulanır (`maasli`: maaş tablosu işaretli ya da modül verisi var; sunucu içerikten türetir):
 * o çalışmayı bordro.oku + alan.ucret olmayan açamaz, yazamaz, silemez; maaşlı hâle de getiremez.
 * Kayıtta sürüm denetimi var: beklenen sürüm uymazsa 409, başkasının işi sessizce ezilmez. Python betikleri sunucuda çalışmaz.
 * Eski `maas_calisma` belgesi (ve `kaynak_id` sütunu) veritabanında durur, silinmez; eski menü kaldırıldığı için alana alma kanalı yoktur.
 */
import { type Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
/** Tek istek sınırı 1 MB (http.ts); JSON kaçışları için pay bırakılır. */
const ENCOK_BOYUT = 700_000;

export interface TuvalOzet { id: number; ad: string; ikon: string; renk: number; yapitSayisi: number; guncelleme: string; surum: number; maasli: boolean; kilitli: boolean }

const ucretYetkisi = (k: Kimlik) => izinVar(k, "bordro.oku") && izinVar(k, "alan.ucret");
const kilitHatasi = () => new HttpHatasi(403, "izin-yok", "Bu çalışma maaş verisi içeriyor; açmak için bordro okuma ve ücret alanı izni gerekir");

const ozet = (r: { id: string | number; ad: string; ikon: string; renk: number; yapit_sayisi: number; guncelleme: Date | string; surum: number; maasli: boolean }, k: Kimlik): TuvalOzet =>
  ({ id: Number(r.id), ad: r.ad, ikon: r.ikon, renk: r.renk, yapitSayisi: r.yapit_sayisi, guncelleme: new Date(r.guncelleme).toISOString(), surum: r.surum, maasli: r.maasli, kilitli: r.maasli && !ucretYetkisi(k) });

function icerikDogrula(json: string): { sayi: number; maasli: boolean } {
  if (Buffer.byteLength(json, "utf8") > ENCOK_BOYUT) throw new HttpHatasi(413, "cok-buyuk", "Çalışma en çok yaklaşık 700 KB tutabilir; büyük tabloları silin");
  let o: unknown;
  try { o = JSON.parse(json); } catch { throw hata422("Çalışma içeriği geçerli JSON değil"); }
  const yapitlar = (o as { yapitlar?: unknown } | null)?.yapitlar;
  if (!o || typeof o !== "object" || !Array.isArray(yapitlar)) throw hata422("Çalışma içeriği biçimi geçersiz");
  const maasli = (yapitlar as Array<{ maas?: unknown }>).some((y) => !!y && (y.maas === true))
    || ((o as { durum?: { _alan?: { modul?: unknown } } }).durum?._alan?.modul as unknown[] | undefined)?.length! > 0;
  return { sayi: yapitlar.length, maasli };
}

export const tuvalKanallari = {
  async tuvalListe(db: Havuz, k: Kimlik, a: unknown[]): Promise<TuvalOzet[]> {
    const g = dogrula(z.object({ alanId: id }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const r = await db.query(`SELECT id, ad, ikon, renk, yapit_sayisi, guncelleme, surum, maasli FROM calisma_tuval WHERE alan_id = $1 ORDER BY guncelleme DESC, id DESC`, [g.alanId]);
    return r.rows.map((x) => ozet(x, k));
  },

  async tuvalAc(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const r = (await db.query(`SELECT id, ad, ikon, renk, yapit_sayisi, guncelleme, surum, maasli, icerik FROM calisma_tuval WHERE id = $1 AND alan_id = $2`, [g.id, g.alanId])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
    if (r.maasli && !ucretYetkisi(k)) throw kilitHatasi();
    return { ...ozet(r, k), icerik: r.icerik as string };
  },

  async tuvalKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ id: number; surum: number }> {
    const g = dogrula(z.object({
      alanId: id, id: id.optional(), ad: z.string().trim().min(1).max(120).optional(), ikon: z.string().max(20).optional(), renk: z.number().int().min(0).max(31).optional(),
      icerik: z.string().optional(), surum: z.number().int().positive().optional(),
    }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    const ic = g.icerik !== undefined ? icerikDogrula(g.icerik) : undefined;
    const boyut = g.icerik !== undefined ? Buffer.byteLength(g.icerik, "utf8") : undefined;
    if (ic?.maasli && !ucretYetkisi(k)) throw new HttpHatasi(403, "izin-yok", "Maaş tablosu işaretlemek ya da modül verisi bağlamak için bordro okuma ve ücret alanı izni gerekir");
    if (!g.id) {
      if (!g.ad) throw hata422("Çalışma adı gerekli");
      const r = await db.query(
        `INSERT INTO calisma_tuval (alan_id, ad, ikon, renk, icerik, yapit_sayisi, maasli, boyut, olusturan_id)
         VALUES ($1,$2,$3,$4,COALESCE($5, '{"yapitlar":[],"aktifId":null,"durum":{}}'),$6,$7,$8,$9) RETURNING id`,
        [g.alanId, g.ad, g.ikon ?? "tablo", g.renk ?? 0, g.icerik ?? null, ic?.sayi ?? 0, ic?.maasli ?? false, boyut ?? 0, k.kullaniciId]);
      const yeni = Number(r.rows[0].id);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_tuval", kayitId: yeni, islem: "EKLE", yeni: { ad: g.ad }, ip });
      return { id: yeni, surum: 1 };
    }
    if (!g.surum) throw hata422("Güncellemede beklenen sürüm (surum) gerekli");
    const mevcut = (await db.query("SELECT maasli, surum FROM calisma_tuval WHERE id = $1 AND alan_id = $2", [g.id, g.alanId])).rows[0];
    if (!mevcut) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
    if (mevcut.maasli && !ucretYetkisi(k)) throw kilitHatasi();
    // Sürüm denetimi: araya başka kayıt girdiyse yazma, uyar (istemci son hâli yeniden yükler).
    const r = await db.query(
      `UPDATE calisma_tuval SET ad = COALESCE($4, ad), ikon = COALESCE($5, ikon), renk = COALESCE($6, renk),
              icerik = COALESCE($7, icerik), yapit_sayisi = COALESCE($8, yapit_sayisi), maasli = COALESCE($9, maasli), boyut = COALESCE($10, boyut),
              surum = surum + 1, guncelleme = now()
        WHERE id = $1 AND alan_id = $2 AND surum = $3 RETURNING surum`,
      [g.id, g.alanId, g.surum, g.ad ?? null, g.ikon ?? null, g.renk ?? null, g.icerik ?? null, ic?.sayi ?? null, ic?.maasli ?? null, boyut ?? null]);
    if (!r.rows[0]) throw new HttpHatasi(409, "surum-cakismasi", "Bu çalışma siz açtıktan sonra başka biri tarafından değiştirildi; yeniden açıp son hâliyle devam edin");
    // İçerik denetim izine yazılmaz (maaş verisi içerebilir); yalnız kim, ne zaman, kaç bayt.
    if (g.icerik !== undefined) await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_tuval", kayitId: g.id, islem: "GÜNCELLE", yeni: { boyut }, ip });
    return { id: g.id, surum: r.rows[0].surum };
  },

  async tuvalSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    const var_ = (await db.query("SELECT maasli FROM calisma_tuval WHERE id = $1 AND alan_id = $2", [g.id, g.alanId])).rows[0];
    if (var_?.maasli && !ucretYetkisi(k)) throw kilitHatasi();
    const r = await db.query(`DELETE FROM calisma_tuval WHERE id = $1 AND alan_id = $2 RETURNING ad`, [g.id, g.alanId]);
    if (!r.rows[0]) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_tuval", kayitId: g.id, islem: "SİL", eski: { ad: r.rows[0].ad }, ip });
  },
};
