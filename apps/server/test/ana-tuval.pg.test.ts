import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { havuzOlustur, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { anaDuzenGetir, anaDuzenKaydet } from "../src/rpc/ana-widget.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import type { Kimlik } from "../src/kimlik.js";
import { yeniTasarim } from "../../desktop/src/shared/widget-tasarim.js";
import { ornekParcalar } from "../../desktop/src/shared/widget-parcalar.js";

describe.skipIf(!process.env.TT_DB_PASSWORD)("kişisel tuval — geçici PostgreSQL", () => {
  const sema = `t_tuval_${Date.now().toString(36)}`;
  let yonetim: Havuz, db: Havuz;
  const k = { kullaniciId: 1, kullaniciAdi: "tuval.test" } as Kimlik;
  const a = { id: "a".repeat(32), ad: "Pano A", duzen: [], notMetin: "" };
  const b = { id: "b".repeat(32), ad: "Pano B", duzen: [], notMetin: "B notu" };
  const kayit = { profil: `tuval:${a.id}`, duzen: [], notMetin: "", tuvaller: [a, b] };
  const goc = (ad: string) => readFileSync(new URL(`../../../packages/db-pg/migrations/${ad}`, import.meta.url), "utf8");
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    db = havuzOlustur(cfg, { sema });
    await db.query("CREATE TABLE kullanici (id bigint PRIMARY KEY); INSERT INTO kullanici VALUES (1), (2)");
    await db.query("CREATE TABLE denetim_izi (kullanici text, tablo text, kayit_id bigint, islem text, olay text, eski jsonb, yeni jsonb, ip text)");
    await db.query(goc("0100_ana_sayfa_duzen.sql"));
    await db.query("INSERT INTO kullanici_ana_duzen (kullanici_id, profil, not_metin) VALUES (1, 'bordro', 'Eski not')");
    await db.query(goc("0101_ana_sayfa_tuval.sql"));
    await db.query(goc("0102_widget_kutuphanesi.sql"));
    await db.query(goc("0103_widget_tasarim_kisit.sql"));
  });
  afterAll(async () => { await db?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("dolu eski tabloyu ve eski notu korur; göç tekrar çalışır", async () => {
    expect(await anaDuzenGetir(db, k)).toMatchObject({ profil: "bordro", notMetin: "Eski not", tuvaller: [] });
    await db.query(goc("0101_ana_sayfa_tuval.sql"));
    expect(DB_DISLANAN).toContain("kullanici_ana_tuval");
  });
  it("iki boş tuvali adları ve notlarıyla kaydeder, yeniden okur ve kullanıcıları ayırır", async () => {
    expect(await anaDuzenKaydet(db, k, [kayit])).toMatchObject(kayit);
    expect(await anaDuzenGetir(db, k)).toMatchObject(kayit);
    expect(await anaDuzenGetir(db, { kullaniciId: 2 } as Kimlik)).toBeNull();
    expect(await anaDuzenKaydet(db, { kullaniciId: 2, kullaniciAdi: "tuval.diger" } as Kimlik, [{ ...kayit, tuvaller: [a] }])).toMatchObject({ tuvaller: [a] });
  });
  it("eski istemcinin kaydı kişisel tuvalleri silmez; yeniden adlandırma kalıcıdır", async () => {
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "Eski istemci" }]);
    expect(await anaDuzenGetir(db, k)).toMatchObject({ tuvaller: [a, b] });
    const degisen = { ...a, ad: "Yeni pano", duzen: [{ oid: "w1", wid: "hizli-not", x: 4, y: 5, w: 4, h: 2, ayar: {} }] };
    await anaDuzenKaydet(db, k, [{ ...kayit, tuvaller: [degisen, b] }]);
    const okunan = await anaDuzenGetir(db, k);
    expect(okunan?.tuvaller.find((t) => t.id === a.id)).toEqual(degisen);
  });
  it("ad çakışırsa aktif düzen dahil tüm işlemi geri alır", async () => {
    const once = await anaDuzenGetir(db, k);
    await expect(anaDuzenKaydet(db, k, [{ ...kayit, profil: "bordro", tuvaller: [{ ...a, ad: b.ad }] }])).rejects.toMatchObject({ durum: 422 });
    expect(await anaDuzenGetir(db, k)).toEqual(once);
  });
  it("yalnız değişen tuval kaydedilince diğer sekmenin tuvali ezilmez ve kişisel içerik denetim izine çıkmaz", async () => {
    const degisenB = { ...b, notMetin: "Saklanacak örnek not" };
    await anaDuzenKaydet(db, k, [{ ...kayit, tuvaller: [degisenB] }]);
    await anaDuzenKaydet(db, k, [{ ...kayit, tuvaller: [{ ...a, ad: "A güncel" }] }]);
    expect((await anaDuzenGetir(db, k))?.tuvaller.find((t) => t.id === b.id)).toEqual(degisenB);
    const izler = await db.query("SELECT eski, yeni FROM denetim_izi WHERE tablo = 'kullanici_ana_tuval'");
    expect(izler.rowCount).toBeGreaterThan(0);
    expect(JSON.stringify(izler.rows)).not.toContain(degisenB.notMetin);
    expect(izler.rows.at(-1)?.yeni[0]).toMatchObject({ id: a.id, widgetSayisi: 0 });
  });
  it("ad ve kimlik biçimini, tekilliği ve ilişkiyi doğrudan veritabanında zorlar", async () => {
    await expect(db.query("UPDATE kullanici_ana_tuval SET ad = ' ' WHERE kullanici_id = 1")).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE kullanici_ana_tuval SET id = 'gecersiz' WHERE kullanici_id = 1")).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE kullanici_ana_tuval SET ad = 'Aynı ad' WHERE kullanici_id = 1")).rejects.toMatchObject({ code: "23505" });
    await expect(db.query("INSERT INTO kullanici_ana_tuval (kullanici_id,id,ad) VALUES (999,$1,'Pano')", [a.id])).rejects.toMatchObject({ code: "23503" });
  });
  it("parçalı tasarımı yeniden okur ve kütüphaneden değişikliği tüm kullanımlara yansıtır", async () => {
    const tasarim = yeniTasarim();
    tasarim.sekmeler[0] = { ...tasarim.sekmeler[0]!, sablon: "serbest", parcalar: ornekParcalar("kilit") };
    const oge = { oid: "parca-kart", wid: "tasarim", w: 8, h: 4, ayar: { izgaraSurumu: 2, tasarimId: "parca-kart", baslik: tasarim.baslik, tasarim } };
    await anaDuzenKaydet(db, k, [{ ...kayit, duzen: [oge], tuvaller: [{ ...a, duzen: [oge] }, { ...b, duzen: [{ ...oge, oid: "ikinci", w: 12 }] }] }]);
    expect((await anaDuzenGetir(db, k))?.kutuphane.find((v) => v.id === "parca-kart")?.tasarim).toEqual(tasarim);
    const yeni = { ...tasarim, baslik: "Parça düzenlemesi", sekmeler: [{ ...tasarim.sekmeler[0]!, parcalar: ornekParcalar("giris") }] };
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [oge], notMetin: "", tasarimKaydi: { id: "parca-kart", w: 8, h: 4, tasarim: yeni } }]);
    const son = await anaDuzenGetir(db, k);
    expect(son?.duzen[0]?.ayar.tasarim).toEqual(yeni);
    for (const t of son!.tuvaller) expect(t.duzen[0]?.ayar.tasarim).toEqual(yeni);
    expect(son?.tuvaller.find((t) => t.id === b.id)?.duzen[0]?.w).toBe(12);
  });
  it("özelleştirilmiş widget sekmeleri ve 24 sütun ölçüsü yeniden açıldığında korunur", async () => {
    const tasarim = yeniTasarim();
    tasarim.sekmeler.push({ ...tasarim.sekmeler[0]!, id: "egilim", ad: "Eğilim", kaynak: "trend", sablon: "cizgi" });
    const oge = { oid: "ozel-kart", wid: "tasarim", w: 24, h: 16, x: 1, y: 1, ayar: { izgaraSurumu: 2, tasarimId: "ozel-kart", baslik: tasarim.baslik, tasarim } };
    const tuval = { ...a, ad: "Widget denemesi", duzen: [oge] };
    await anaDuzenKaydet(db, k, [{ ...kayit, duzen: [oge], tuvaller: [tuval] }]);
    const okunan = await anaDuzenGetir(db, k);
    expect(okunan?.duzen).toEqual([oge]);
    expect(okunan?.tuvaller.find((t) => t.id === a.id)).toEqual(tuval);
    expect((await anaDuzenGetir(db, { kullaniciId: 2 } as Kimlik))?.duzen).not.toEqual([oge]);
  });
});
