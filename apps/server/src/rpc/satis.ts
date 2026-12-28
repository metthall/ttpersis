/** Satış geçmişi kanalları (`satis:*`, yalnız sunucu). Mağazalar firmalar arasında ortak olduğu için tüm firmalara yetki ister. Kurallar: satis/gecmis.ts. */
import { islem } from "@bordro/db-pg";
import type { SatisDosyaOkuma, SatisDosyasi, SatisGunUrunu, SatisKisiAyi, SatisPerformansi, SatisUrunOzeti } from "@bordro/db/tipler";
import { z } from "zod";
import type { Yapan } from "../bordro/modul-onerisi.js";
import { HttpHatasi } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import * as s from "../satis/gecmis.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

const idT = z.number().int().positive(), donemT = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const kapi = (c: Ctx): Yapan => {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Satış geçmişi bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
  return { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip };
};
function dogrula<T extends z.ZodType>(t: T, v: unknown): z.output<T> {
  const r = t.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}

export const satisKanallari = {
  /** Dosyayı okur ve BEKLİYOR yazar. Yüklenen dosya işlenince silinir (toplu yüklemede sınır dolmasın, gerçek döküm sunucuda kalmasın). */
  async dosyaOku(c: Ctx, a: unknown[]): Promise<SatisDosyaOkuma> {
    const y = kapi(c), [yol, donem, gecmis] = dogrula(z.tuple([z.string(), donemT.nullable(), z.boolean().optional()]), a), id = yuklemeKimligi(yol);
    const g = await geciciDosya(c.db, c.kimlik!, id, "prim");
    // Geçmiş yüklemesi: kitabın içerik özeti aynı kitabın ikinci kez eklenmesini önler (yükleme kaydı kitapla birlikte saklanan SHA-256'yı tutar)
    const izi = gecmis ? String((await c.db.query<{ sha256: string }>("SELECT sha256 FROM yukleme WHERE id = $1", [id])).rows[0]?.sha256 ?? "") : "";
    let d: s.GecmisDosyasi;
    try { d = await c.isci.cagir<s.GecmisDosyasi>("prim.oku", { yol: g.yol, yalniz: ["data", "kisisel kota", "parametre"] }, 600_000); } finally { await g.bitir(); }
    const idler = await islem(c.db, (q) => s.gecmiseYaz(q, d, g.dosyaAdi, donem ?? s.addanDonem(g.dosyaAdi), "BEKLİYOR", y, izi ? { gecmis: { izi } } : {}));
    await c.db.query("DELETE FROM yukleme WHERE id = $1", [id]);
    return { dosya: g.dosyaAdi, okunan: await s.dosyalar(c.db, idler) };
  },
  async dosyalar(c: Ctx): Promise<SatisDosyasi[]> { kapi(c); return s.dosyalar(c.db); },
  async dosyaMagazalari(c: Ctx, a: unknown[]) { kapi(c); return s.dosyaMagazalari(c.db, dogrula(z.tuple([idT]), a)[0]); },
  async onayla(c: Ctx, a: unknown[]): Promise<number> { const y = kapi(c), [l] = dogrula(z.tuple([z.array(idT).min(1).max(1000)]), a); return islem(c.db, (q) => s.onayla(q, l, y)); },
  async sil(c: Ctx, a: unknown[]): Promise<void> { const y = kapi(c), [id] = dogrula(z.tuple([idT]), a); return islem(c.db, (q) => s.sil(q, id, y)); },
  async magazaBirlestir(c: Ctx, a: unknown[]): Promise<void> { const y = kapi(c), [k, h] = dogrula(z.tuple([idT, idT]), a); return islem(c.db, (q) => s.birlestir(q, k, h, y)); },
  async performans(c: Ctx, a: unknown[]): Promise<SatisPerformansi> { kapi(c); const [b, e] = dogrula(z.tuple([donemT.nullable(), donemT.nullable()]), a); return s.performans(c.db, b, e); },
  async kisi(c: Ctx, a: unknown[]): Promise<SatisKisiAyi[]> { kapi(c); return s.kisiAylari(c.db, dogrula(z.tuple([z.string().min(1).max(300)]), a)[0]); },
  async kisiGunleri(c: Ctx, a: unknown[]): Promise<SatisGunUrunu[]> { kapi(c); const [k, d] = dogrula(z.tuple([z.string().min(1).max(300), donemT]), a); return s.kisiGunleri(c.db, k, d); },
  async urunler(c: Ctx, a: unknown[]): Promise<SatisUrunOzeti> { kapi(c); const [b, e] = dogrula(z.tuple([donemT.nullable(), donemT.nullable()]), a); return s.urunler(c.db, b, e); },
};
