import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { havuzOlustur, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { anaDuzenGetir, anaDuzenKaydet, anaWidgetTamamenSil } from "../src/rpc/ana-widget.js";
import { yeniTasarim } from "../../desktop/src/shared/widget-tasarim.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import type { Kimlik } from "../src/kimlik.js";

describe.skipIf(!process.env.TT_DB_PASSWORD)("widget kütüphanesi — yalnız geçici PostgreSQL", () => {
  const sema = `t_widget_lib_${Date.now().toString(36)}`;
  let yonetim: Havuz, db: Havuz;
  const k = { kullaniciId: 1, kullaniciAdi: "widget.test" } as Kimlik;
  const diger = { kullaniciId: 2, kullaniciAdi: "widget.diger" } as Kimlik;
  const a = "a".repeat(32), b = "b".repeat(32);
  const goc = (ad: string) => readFileSync(new URL(`../../../packages/db-pg/migrations/${ad}`, import.meta.url), "utf8");
  const oge = (oid: string, id: string) => ({ oid, wid: "tasarim", w: 6, h: 4, ayar: { izgaraSurumu: 2, tasarimId: id, tasarim: yeniTasarim() } });
  const hazir = { oid: "hazir", wid: "kpi-personel", w: 6, h: 4, ayar: { izgaraSurumu: 2 } };
  const veri = () => {
    const ilk = oge("ilk-kullanim", "tasarim-a");
    const ikinci = oge("ikinci-kullanim", "tasarim-a");
    const bagimsiz = oge("bagimsiz", "tasarim-b");
    return { profil: `tuval:${a}`, duzen: [ilk, hazir], notMetin: "Korunacak not", tuvaller: [
      { id: a, ad: "Tuval A", duzen: [ilk, hazir], notMetin: "A notu" },
      { id: b, ad: "Tuval B", duzen: [ikinci, bagimsiz, hazir], notMetin: "B notu" },
    ] };
  };
  beforeAll(async () => {
    yonetim = havuzOlustur(pgYapilandirmasi());
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    db = havuzOlustur(pgYapilandirmasi(), { sema });
    await db.query("CREATE TABLE kullanici (id bigint PRIMARY KEY); INSERT INTO kullanici VALUES (1), (2)");
    await db.query("CREATE TABLE denetim_izi (kullanici text, tablo text, kayit_id bigint, islem text, olay text, eski jsonb, yeni jsonb, ip text)");
    for (const ad of ["0100_ana_sayfa_duzen.sql", "0101_ana_sayfa_tuval.sql", "0102_widget_kutuphanesi.sql", "0103_widget_tasarim_kisit.sql"]) await db.query(goc(ad));
  });
  beforeEach(async () => { await db.query("TRUNCATE kullanici_widget_tasarimi, kullanici_ana_tuval, kullanici_ana_duzen, denetim_izi"); });
  afterAll(async () => { await db?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("mevcut kartları içeriklerini değiştirmeden kütüphaneye alır; göç tekrar çalışır", async () => {
    const eski = oge("eski-kimlik", "eski-kimlik");
    const eskiAyar = eski.ayar as Record<string, unknown>;
    delete eskiAyar.tasarimId;
    await db.query("INSERT INTO kullanici_ana_duzen (kullanici_id,duzen) VALUES (1,$1::jsonb)", [JSON.stringify([eski])]);
    await db.query("INSERT INTO kullanici_ana_tuval (kullanici_id,id,ad,duzen) VALUES (1,$1,'Eski tuval',$2::jsonb)", [a, JSON.stringify([eski])]);
    await db.query(goc("0102_widget_kutuphanesi.sql"));
    await db.query(goc("0102_widget_kutuphanesi.sql"));
    const r = await anaDuzenGetir(db, k);
    expect(r?.kutuphane).toHaveLength(1);
    expect(r?.kutuphane[0]).toMatchObject({ id: "eski-kimlik", w: 6, h: 4, tasarim: eski.ayar.tasarim });
    expect(r?.duzen).toEqual([{ ...eski, ayar: { ...eski.ayar, baslik: eski.ayar.tasarim.baslik } }]);
    expect(r?.tuvaller[0]?.duzen).toEqual(r?.duzen);
    expect((await db.query("SELECT duzen FROM kullanici_ana_duzen WHERE kullanici_id=1")).rows[0].duzen).toEqual([eski]);
    expect((await db.query("SELECT duzen FROM kullanici_ana_tuval WHERE kullanici_id=1")).rows[0].duzen).toEqual([eski]);
    expect(DB_DISLANAN).toContain("kullanici_widget_tasarimi");
  });
  it("tuvalden son kullanım kaldırılsa da tasarımı kütüphanede tutar", async () => {
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [oge("tek", "tek")], notMetin: "" }]);
    const r = await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "" }]);
    expect(r.duzen).toEqual([]);
    expect(r.kutuphane.map((x) => x.id)).toEqual(["tek"]);
  });
  it("kütüphaneden ve bütün tuvallere eklenen kullanımlardan siler; bağımsız kopyayı, notları, diğer kullanıcıyı korur", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    await anaDuzenKaydet(db, diger, [{ profil: "yonetici", duzen: [oge("diger", "tasarim-a")], notMetin: "Diğer not" }]);
    const r = await anaWidgetTamamenSil(db, k, ["tasarim-a"]);
    expect(r.kutuphane.map((x) => x.id)).toEqual(["tasarim-b"]);
    expect(r.duzen).toEqual([hazir]);
    expect(r.tuvaller.find((t) => t.id === a)).toMatchObject({ duzen: [hazir], notMetin: "A notu", ad: "Tuval A" });
    expect(r.tuvaller.find((t) => t.id === b)?.duzen.map((o: any) => o.oid)).toEqual(["bagimsiz", "hazir"]);
    expect(r.notMetin).toBe("Korunacak not");
    expect((await anaDuzenGetir(db, diger))?.kutuphane.map((x) => x.id)).toEqual(["tasarim-a"]);
    const silinen = await db.query("SELECT w,h,tasarim,silindi FROM kullanici_widget_tasarimi WHERE kullanici_id=1 AND id='tasarim-a'");
    expect(silinen.rows[0]).toEqual({ w: null, h: null, tasarim: null, silindi: true });
    const iz = await db.query("SELECT eski,yeni FROM denetim_izi WHERE olay='WIDGET_TAMAMEN_SIL'");
    expect(JSON.stringify(iz.rows)).not.toContain("Yeni widget");
    await db.query(goc("0102_widget_kutuphanesi.sql"));
    expect((await anaDuzenGetir(db, k))?.kutuphane.map((x) => x.id)).toEqual(["tasarim-b"]);
  });
  it("eski sekmedeki düzen kaydı silinen tasarımı diriltemez; ikinci silme güvenlidir", async () => {
    const eski = veri();
    await anaDuzenKaydet(db, k, [eski]);
    const silinmis = await anaWidgetTamamenSil(db, k, ["tasarim-a"]);
    await expect(anaDuzenKaydet(db, k, [eski])).rejects.toMatchObject({ durum: 409, kod: "widget-silinmis" });
    expect(await anaDuzenGetir(db, k)).toEqual(silinmis);
    expect(await anaWidgetTamamenSil(db, k, ["tasarim-a"])).toEqual(silinmis);
  });
  it("önceki editör tasarım kimliğini atsa da kullanım kimliğiyle silineni diriltemez", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    await anaWidgetTamamenSil(db, k, ["tasarim-a"]);
    const eskiEditor = oge("ikinci-kullanim", "tasarim-a");
    delete (eskiEditor.ayar as Record<string, unknown>).tasarimId;
    await expect(anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [eskiEditor], notMetin: "" }])).rejects.toMatchObject({ durum: 409, kod: "widget-eski-istemci" });
    expect((await anaDuzenGetir(db, k))?.kutuphane.map((x) => x.id)).toEqual(["tasarim-b"]);
  });
  it("eski tuvalin yerleşimini kaydetmek güncellenen kütüphane tasarımını ve varsayılan boyutu geri alamaz", async () => {
    const ilk = veri();
    await anaDuzenKaydet(db, k, [ilk]);
    const yeni = { ...ilk.duzen[0]!, w: 8, h: 8, ayar: { ...ilk.duzen[0]!.ayar, tasarim: { ...yeniTasarim(), baslik: "Güncel tasarım" } } };
    await anaDuzenKaydet(db, k, [{ ...ilk, duzen: [yeni, hazir], tasarimKaydi: { id: "tasarim-a", w: 8, h: 8, tasarim: yeni.ayar.tasarim } }]);
    // B eski gömülü tasarımıyla yalnız konum kaydediyor.
    await anaDuzenKaydet(db, k, [{ profil: `tuval:${b}`, duzen: ilk.tuvaller[1]!.duzen.map((o, i) => ({ ...o, x: 1, y: i * 8 + 1 })), notMetin: "B notu", tuvaller: [] }]);
    const r = await anaDuzenGetir(db, k);
    expect(r?.kutuphane.find((x) => x.id === "tasarim-a")).toMatchObject({ w: 8, h: 8, tasarim: { baslik: "Güncel tasarım" } });
    expect(r?.duzen[0].ayar.tasarim.baslik).toBe("Güncel tasarım");
    expect(r?.tuvaller.find((t) => t.id === a)?.duzen[0].ayar.tasarim.baslik).toBe("Güncel tasarım");
  });
  it("kütüphaneden düzenleme bütün bağlı tuvallere yansır; yerleşimleri ve bağımsız tasarımı korur", async () => {
    const ilk = veri();
    const aKart = { ...ilk.duzen[0]!, x: 2, y: 5, w: 6, h: 4 };
    const bKart = { ...ilk.tuvaller[1]!.duzen[0]!, x: 10, y: 12, w: 10, h: 8 };
    const yerlesim = { ...ilk, duzen: [aKart, hazir], tuvaller: [
      { ...ilk.tuvaller[0]!, duzen: [aKart, hazir] },
      { ...ilk.tuvaller[1]!, duzen: [bKart, ilk.tuvaller[1]!.duzen[1]!, hazir] },
    ] };
    await anaDuzenKaydet(db, k, [yerlesim]);
    await anaDuzenKaydet(db, diger, [{ profil: "yonetici", duzen: [oge("diger-kart", "tasarim-a")], notMetin: "" }]);
    const once = await anaDuzenGetir(db, k), digerOnce = await anaDuzenGetir(db, diger);
    const tasarim = { ...yeniTasarim(), baslik: "Kütüphaneden güncellendi", aciklama: "Ortak açıklama", renk: "info" as const };
    tasarim.sekmeler.push({ ...tasarim.sekmeler[0]!, id: "ikinci", ad: "Girişler", metrikler: ["giris"] });
    const r = await anaDuzenKaydet(db, k, [{ ...yerlesim, tuvaller: [], tasarimKaydi: { id: "tasarim-a", w: 12, h: 12, tasarim } }]);
    expect(r.duzen).toHaveLength(2);
    expect(r.duzen[0]).toMatchObject({ oid: aKart.oid, x: 2, y: 5, w: 6, h: 4, ayar: { baslik: tasarim.baslik, tasarim } });
    expect(r.tuvaller.find((t) => t.id === a)?.duzen[0]).toMatchObject({ oid: aKart.oid, x: 2, y: 5, w: 6, h: 4, ayar: { baslik: tasarim.baslik, tasarim } });
    expect(r.tuvaller.find((t) => t.id === b)?.duzen[0]).toMatchObject({ oid: bKart.oid, x: 10, y: 12, w: 10, h: 8, ayar: { baslik: tasarim.baslik, tasarim } });
    expect(r.kutuphane.find((t) => t.id === "tasarim-a")).toMatchObject({ w: 12, h: 12, tasarim });
    expect(r.tuvaller.find((t) => t.id === b)?.duzen[1]).toEqual(once?.tuvaller.find((t) => t.id === b)?.duzen[1]);
    expect(await anaDuzenGetir(db, diger)).toEqual(digerOnce);
    expect((await anaDuzenGetir(db, k))?.duzen[0].ayar.tasarim).toEqual(tasarim);
  });
  it("hiçbir tuvalde kullanılmayan tasarımı yeni kart oluşturmadan düzenler", async () => {
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [oge("tek", "tek")], notMetin: "" }]);
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "" }]);
    const tasarim = { ...yeniTasarim(), baslik: "Kullanılmayan tasarım" };
    const r = await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "", tasarimKaydi: { id: "tek", w: 8, h: 8, tasarim } }]);
    expect(r.duzen).toEqual([]);
    expect(r.tuvaller).toEqual([]);
    expect(r.kutuphane).toEqual([{ id: "tek", w: 8, h: 8, tasarim }]);
  });
  it("kütüphaneden düzenlemede başkasının veya silinmiş tasarımın üzerine yazamaz", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    await anaDuzenKaydet(db, diger, [{ profil: "yonetici", duzen: [oge("diger", "yalniz-diger")], notMetin: "" }]);
    const once = await anaDuzenGetir(db, k), digerOnce = await anaDuzenGetir(db, diger);
    const tasarimKaydi = { id: "yalniz-diger", w: 6, h: 4, tasarim: yeniTasarim() };
    await expect(anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "", tasarimKaydi }])).rejects.toMatchObject({ durum: 404 });
    expect(await anaDuzenGetir(db, k)).toEqual(once);
    expect(await anaDuzenGetir(db, diger)).toEqual(digerOnce);
    await anaWidgetTamamenSil(db, k, ["tasarim-a"]);
    const silinmis = await anaDuzenGetir(db, k);
    await expect(anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "", tasarimKaydi: { ...tasarimKaydi, id: "tasarim-a" } }])).rejects.toMatchObject({ durum: 409 });
    expect(await anaDuzenGetir(db, k)).toEqual(silinmis);
  });
  it("kütüphane düzenlemesi başarısızsa bütün kullanımlar eski tasarımda kalır", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    const once = await anaDuzenGetir(db, k);
    await db.query("ALTER TABLE denetim_izi ADD CONSTRAINT kayit_deneme CHECK (olay <> 'WIDGET_TASARIM_KAYDET') NOT VALID");
    try {
      await expect(anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "", tasarimKaydi: { id: "tasarim-a", w: 6, h: 4, tasarim: { ...yeniTasarim(), baslik: "Geri alınmalı" } } }])).rejects.toMatchObject({ code: "23514" });
      expect(await anaDuzenGetir(db, k)).toEqual(once);
    } finally { await db.query("ALTER TABLE denetim_izi DROP CONSTRAINT kayit_deneme"); }
  });
  it("eşzamanlı eski kayıt ile silme yarışında sonuç silinmiş kalır", async () => {
    const eski = veri();
    await anaDuzenKaydet(db, k, [eski]);
    const sonuclar = await Promise.allSettled([anaWidgetTamamenSil(db, k, ["tasarim-a"]), anaDuzenKaydet(db, k, [eski])]);
    expect(sonuclar[0].status).toBe("fulfilled");
    expect((await anaDuzenGetir(db, k))?.kutuphane.some((x) => x.id === "tasarim-a")).toBe(false);
    expect((await anaDuzenGetir(db, k))?.duzen).toEqual([hazir]);
  });
  it("başkasının kaydına erişmez; geçersiz kimlik reddedilir", async () => {
    await anaDuzenKaydet(db, k, [{ profil: "yonetici", duzen: [], notMetin: "" }]);
    await anaDuzenKaydet(db, diger, [{ profil: "yonetici", duzen: [oge("diger", "yalniz-diger")], notMetin: "" }]);
    await expect(anaWidgetTamamenSil(db, k, ["yalniz-diger"])).rejects.toMatchObject({ durum: 404 });
    await expect(anaWidgetTamamenSil(db, k, [""])).rejects.toMatchObject({ durum: 422 });
    expect((await anaDuzenGetir(db, diger))?.duzen).toHaveLength(1);
  });
  it("işlemin sonunda hata olursa kütüphane ve bütün tuval silmeleri geri alınır", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    const once = await anaDuzenGetir(db, k);
    await db.query("ALTER TABLE denetim_izi ADD CONSTRAINT silme_deneme CHECK (olay <> 'WIDGET_TAMAMEN_SIL')");
    try {
      await expect(anaWidgetTamamenSil(db, k, ["tasarim-a"])).rejects.toMatchObject({ code: "23514" });
      expect(await anaDuzenGetir(db, k)).toEqual(once);
    } finally { await db.query("ALTER TABLE denetim_izi DROP CONSTRAINT silme_deneme"); }
  });
  it("biçim, boyut, ilişki ve silinmiş kaydın içeriğinin temizlenmesi veritabanında zorunludur", async () => {
    await anaDuzenKaydet(db, k, [veri()]);
    await expect(db.query("UPDATE kullanici_widget_tasarimi SET w=25 WHERE kullanici_id=1")).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE kullanici_widget_tasarimi SET tasarim=NULL WHERE kullanici_id=1")).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE kullanici_widget_tasarimi SET silindi=true WHERE kullanici_id=1")).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("INSERT INTO kullanici_widget_tasarimi(kullanici_id,id,silindi) VALUES(999,'x',true)")).rejects.toMatchObject({ code: "23503" });
  });
});
