/** Prim ekranı kanalları (`prim:*`, yalnız sunucu). Çalışma bütün firmaları kapsadığı için tüm firmalara yetki ister. Kurallar: prim/servis.ts, prim/aktar.ts. */
import { islem, type Istemci } from "@bordro/db-pg";
import type { PrimAktarimSonucu, PrimAyi, PrimGecmisAyi, PrimGirisOzeti, PrimOnizleme, PrimParametreDonemi } from "@bordro/db/tipler";
import type { PrimParametre } from "@bordro/motor";
import { z } from "zod";
import type { Yapan } from "../bordro/modul-onerisi.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { dosyaYaz, gecmistenAl, type PrimDosyasi } from "../prim/aktar.js";
import * as s from "../prim/servis.js";
import { oncekiAylar } from "../satis/gecmis.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";
import { primSablonExcel } from "./sablon-excel.js";

const idT = z.number().int().positive(), yilT = z.number().int().min(2000).max(2100), ayT = z.number().int().min(1).max(12);
const kurusT = z.number().int().min(0).max(1e13), adetT = z.number().int().min(0).max(1e8);
const oranT = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, "ondalık sayı olmalı");
const donemT = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const hucreT = z.enum(["sat", "mud", "bol", "kas", "bel", "onl", "kam", "ek", "say", "yuz", "myz", "kot"]);
const gorevT = z.object({ gorev: z.enum(["SATIS", "MUDUR", "KASA", "DEPO", "BOLGE", "DIGER"]), magazaId: idT.nullable(), bolge: z.string().max(200).nullable(), ucretKurus: kurusT, primGunu: z.number().int().min(0).max(30), primYuzdesi: z.number().min(0).max(200).optional().default(100) });
const mkdGorevT = z.enum(["MUDUR", "KASA", "DEPO"]);
const magazaT = z.object({
  id: idT.nullable(), ad: z.string().trim().min(1).max(200), bolge: z.string().trim().max(200).nullable().transform((b) => b || null), tur: z.enum(["NORMAL", "VALMENTI", "KOTASIZ", "CADIR"]),
  ciroKurus: z.number().int().min(-1e13).max(1e13), kotaKurus: kurusT, urunAdedi: adetT.nullable(), faturaAdedi: adetT.nullable(), belgeOrt: oranT.nullable(), kotasizTablo: z.number().int().min(0).max(20), franchise: z.boolean().optional().default(false), lokasyonId: idT.nullable(),
  elleYuzde: z.string().regex(/^\d{1,2}(\.\d{1,4})?$/, "yüzde geçersiz").nullable(), elleYuzdeSebep: z.string().trim().max(500),
});
const eslesmeT = z.object({ personelId: idT.optional(), magazaId: idT.optional(), yoksay: z.boolean().optional() }).refine((e) => e.personelId || e.magazaId || e.yoksay, "seçim yapılmadı");
const listeT = <T extends z.ZodType>(t: T) => z.array(t).min(1).max(50);
const parametreT: z.ZodType<PrimParametre> = z.object({
  basamaklar: listeT(z.object({ esik: oranT, satis: oranT, valmenti: oranT, mudur: oranT, kasaKurus: kurusT, kasaSatisKurus: kurusT })),
  kotasiz: listeT(z.object({ ad: z.string().trim().min(1).max(60), basamaklar: listeT(z.object({ esik: oranT, carpan: oranT })) })),
  belge: listeT(z.object({ esik: oranT, kurus: kurusT })), bolge: listeT(z.object({ esik: oranT, carpan: oranT })),
  bolgeMagaza: listeT(z.object({ enAz: z.number().int().min(0).max(1000), farkKurus: kurusT, sepetSabitKurus: kurusT })),
  magazaEsik: oranT, rotasyonYuzde: oranT, cadirYuzde: oranT, onlineUrunKurus: kurusT, onlineKusurluKurus: kurusT, sepetEsik: oranT, sepetMagazaKurus: kurusT, sayimUstKurus: kurusT,
}).strict();

const dagitimT = z.array(z.object({ hedefPersonelId: idT, hedefIstihdamId: idT.nullable(), tutarKurus: kurusT })).min(1).max(20);
const yuzdeT = z.number().min(-90).max(500);
const kotaDenemesiT = z.object({ yuzde: yuzdeT, magazalar: z.array(z.object({ magazaId: idT, yuzde: yuzdeT })).max(2000) });
const SABLON_ADI = { magaza: "magaza-kotasi", kisisel: "kisisel-kota", online: "online-paket" } as const;

function dogrula<T>(t: z.ZodType<T, any>, v: unknown): T {
  const r = t.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}
const kapi = (c: Ctx): Yapan => {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Prim çalışması bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
  return { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip };
};
const primIslem = <T>(c: Ctx, f: (q: Istemci) => Promise<T>) => islem(c.db, async q => {
  await q.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  return f(q);
}).catch((e: unknown) => {
  if ((e as { code?: string }).code === "40001") throw new HttpHatasi(409, "surum-cakismasi", "Ay başka bir kullanıcı tarafından değiştirildi; ekranı yenileyip tekrar deneyin");
  throw e;
});
/** [yıl, ay, …ek] argümanlı yazma kanalı: kapı + doğrulama + tek işlem. */
const yazma = <T extends [z.ZodType, ...z.ZodType[]] | [], R>(ek: T, f: (q: Istemci, y: Yapan, a: [number, number, ...{ [K in keyof T]: z.output<T[K]> }]) => Promise<R>) =>
  async (c: Ctx, a: unknown[]): Promise<R> => {
    const y = kapi(c), g = dogrula(z.tuple([yilT, ayT, ...ek] as never), a) as [number, number, ...{ [K in keyof T]: z.output<T[K]> }];
    return primIslem(c, (q) => f(q, y, g));
  };

export const primKanallari = {
  async ayModu(c: Ctx, a: unknown[]): Promise<void> {
    const y = kapi(c), [yil, ay, alanlar, surum] = dogrula(z.tuple([yilT, ayT, z.array(z.enum(["veriler", "parametreler", "gonderim"])).max(3).refine(l => new Set(l).size === l.length, "Alanlar tekrarlanamaz"), z.number().int().min(0)]), a);
    const izinler = { veriler: "prim.yaz", parametreler: "prim.parametre", gonderim: "prim.gonder" } as const;
    if (!Object.values(izinler).some(i => izinVar(c.kimlik!, i)) || alanlar.some(a => !izinVar(c.kimlik!, izinler[a]))) throw new HttpHatasi(403, "yetki-yok", "Seçilen bölümü düzenlemeye açma yetkiniz yok");
    return primIslem(c, q => s.ayModuKaydet(q, yil, ay, alanlar, surum, y));
  },
  ayParametreKaydet: yazma([parametreT, z.number().int().min(1)], (q, y, [yil, ay, deger, surum]) => s.ayParametreKaydet(q, yil, ay, deger, surum, y)),
  ayBorcYenile: yazma([], (q, y, [yil, ay]) => s.ayBorcYenile(q, yil, ay, y)),
  bolgeGruplarindanAl: yazma([], (q, y, [yil, ay]) => s.bolgeGruplarindanAl(q, yil, ay, y)),
  ozetler: async (c: Ctx): Promise<PrimGirisOzeti> => { kapi(c); return s.girisOzeti(c.db); },
  ay: async (c: Ctx, a: unknown[]): Promise<PrimAyi> => { kapi(c); const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a); return primIslem(c, q => s.ayGetir(q, yil, ay)); },
  async kadroYenile(c: Ctx, a: unknown[]): Promise<{ kisi: number; korunan: number; lokasyonGrupId: number | null }> {
    const y = kapi(c);
    const [yil, ay, grupId] = a.length >= 3
      ? dogrula(z.tuple([yilT, ayT, idT.nullish()]), a)
      : [...dogrula(z.tuple([yilT, ayT]), a), undefined] as const;
    return primIslem(c, (q) => s.kadroYenile(q, yil, ay, y, grupId));
  },
  kapsamSec: yazma([idT.nullable()], (q, y, [yil, ay, grupId]) => s.kapsamSecimi(q, yil, ay, grupId, y)),
  hucre: yazma([idT, hucreT, z.number().int().min(0), z.string().max(30).nullable()], (q, y, [yil, ay, pid, h, m, d]) => s.hucreYaz(q, yil, ay, pid, h, m, d, y)),
  sebep: yazma([idT, z.string().trim().max(500)], (q, y, [yil, ay, pid, m]) => s.sebepYaz(q, yil, ay, pid, m, y)),
  gorev: yazma([idT, z.array(gorevT).min(1).max(10).nullable()], (q, y, [yil, ay, pid, l]) => s.gorevYaz(q, yil, ay, pid, l, y)),
  mudurAta: yazma([idT, idT], (q, y, [yil, ay, magazaId, pid]) => s.mudurAta(q, yil, ay, magazaId, pid, y)),
  async mkdAta(c: Ctx, a: unknown[]) {
    const y = kapi(c);
    const [yil, ay, magazaId, pid, gorev, primGunu, primYuzdesi] = a.length >= 7
      ? dogrula(z.tuple([yilT, ayT, idT, idT, mkdGorevT, z.number().int().min(0).max(30).nullish(), z.number().min(0).max(200).nullish()]), a)
      : a.length >= 6
        ? [...dogrula(z.tuple([yilT, ayT, idT, idT, mkdGorevT, z.number().int().min(0).max(30).nullish()]), a), null] as const
        : [...dogrula(z.tuple([yilT, ayT, idT, idT, mkdGorevT]), a), null, null] as const;
    return primIslem(c, (q) => s.mkdAta(q, yil, ay, magazaId, pid, gorev, primGunu ?? null, primYuzdesi ?? null, y));
  },
  mkdKaldir: yazma([idT, idT, mkdGorevT], (q, y, [yil, ay, magazaId, pid, gorev]) => s.mkdKaldir(q, yil, ay, magazaId, pid, gorev, y)),
  bolgeReelGuncelle: yazma([z.string().trim().min(1).max(200), z.array(idT).max(2000)], (q, y, [yil, ay, bolge, idler]) => s.bolgeReelGuncelle(q, yil, ay, bolge, idler, y)),
  async bolgeDestekEkle(c: Ctx, a: unknown[]): Promise<void> {
    const y = kapi(c);
    const [yil, ay, bolge, magazaId, not] = a.length >= 5
      ? dogrula(z.tuple([yilT, ayT, z.string().trim().min(1).max(200), idT, z.string().trim().max(500).optional()]), a)
      : [...dogrula(z.tuple([yilT, ayT, z.string().trim().min(1).max(200), idT]), a), ""] as const;
    return primIslem(c, (q) => s.bolgeDestekEkle(q, yil, ay, bolge, magazaId, not ?? "", y));
  },
  bolgeDestekSil: yazma([z.string().trim().min(1).max(200), idT], (q, y, [yil, ay, bolge, magazaId]) => s.bolgeDestekSil(q, yil, ay, bolge, magazaId, y)),
  magaza: yazma([magazaT], (q, y, [yil, ay, m]) => s.magazaYaz(q, yil, ay, m, y)),
  eslestir: yazma([z.enum(["satis", "kota", "online"]), idT, eslesmeT], (q, y, [yil, ay, t, id, e]) => s.satirEslestir(q, yil, ay, t, id, e, y)),
  yoksaymayiKaldir: yazma([], (q, y, [yil, ay]) => s.yoksaymayiKaldir(q, yil, ay, y)),
  sayimSecimi: yazma([z.boolean()], (q, y, [yil, ay, k]) => s.sayimSecimi(q, yil, ay, k, y)),
  odemeDagitim: yazma([idT, dagitimT.nullable()], (q, y, [yil, ay, pid, dagitim]) => s.odemeDagitimKaydet(q, yil, ay, pid, dagitim, y)),
  gonder: yazma([], (q, y, [yil, ay]) => s.gonder(q, yil, ay, y)),
  geriCek: yazma([], (q, y, [yil, ay]) => s.geriCek(q, yil, ay, y)),
  /** Kota ve online paket yükleme şablonu; ayın (yoksa en son ayın) mağazaları ve satıcıları yazılı gelir. */
  async sablon(c: Ctx, a: unknown[]) {
    kapi(c);
    const [yil, ay, tur] = dogrula(z.tuple([yilT, ayT, z.enum(["magaza", "kisisel", "online"]).nullish()]), [a[0], a[1], a[2] ?? null]);
    return { dosyaAdi: `${tur ? SABLON_ADI[tur] : "prim-sablon"}-${yil}-${String(ay).padStart(2, "0")}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: (await primSablonExcel(await s.sablonVerisi(c.db, yil, ay), tur ?? undefined)).toString("base64") };
  },
  gecmistenAl: yazma([], (q, y, [yil, ay]) => gecmistenAl(q, yil, ay, y)),
  async dosyaAktar(c: Ctx, a: unknown[]): Promise<PrimAktarimSonucu> {
    const y = kapi(c), [yil, ay, yol] = dogrula(z.tuple([yilT, ayT, z.string()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "prim");
    let d: PrimDosyasi;
    try { d = await c.isci.cagir<PrimDosyasi>("prim.oku", { yol: g.yol }, 600_000); } finally { await g.bitir(); }
    return primIslem(c, (q) => dosyaYaz(q, yil, ay, d, g.dosyaAdi, y));
  },
  async onizle(c: Ctx, a: unknown[]): Promise<PrimOnizleme> { kapi(c); const [yil, ay, deger, kota] = dogrula(z.tuple([yilT, ayT, parametreT, kotaDenemesiT.nullish()]), [a[0], a[1], a[2], a[3] ?? null]); return s.onizle(c.db, yil, ay, deger, kota ?? undefined); },
  /** Tablodaki ve sağ paneldeki önceki üç ay; kaydı olmayan ay dönmez. */
  async gecmis(c: Ctx, a: unknown[]): Promise<PrimGecmisAyi[]> { kapi(c); const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a); return oncekiAylar(c.db, yil, ay); },
  async parametreler(c: Ctx): Promise<PrimParametreDonemi[]> { kapi(c); return s.parametreDonemleri(c.db); },
  async parametreKaydet(c: Ctx, a: unknown[]): Promise<{ etkilenen: string[] }> {
    const y = kapi(c), [d, deger, surum] = dogrula(z.tuple([donemT, parametreT, z.number().int().min(0)]), a);
    return primIslem(c, (q) => s.parametreKaydet(q, d, deger, surum, y));
  },
  async sayim(c: Ctx) { kapi(c); return s.sayimListe(c.db); },
  async sayimEkle(c: Ctx, a: unknown[]): Promise<number> {
    const y = kapi(c), [pid, kurus, aciklama] = dogrula(z.tuple([idT, z.number().int().min(-1e11).max(1e11).refine((k) => k !== 0, "tutar sıfır olamaz"), z.string().trim().min(1).max(300)]), a);
    return primIslem(c, (q) => s.sayimElle(q, pid, kurus, aciklama, y));
  },
};
