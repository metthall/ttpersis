import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { bordroGetir, donemKilidiAc, donemKilitle, kisiKilidi, kisiKilitleri, puantajKaydet } from "../src/bordro/servis.js";
import { genelKanallar } from "../src/rpc/genel.js";
import type { Kimlik } from "../src/kimlik.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
describe.skipIf(!process.env.TT_DB_PASSWORD)("Tek bordro kilidi — geçici PostgreSQL", () => {
  let db: Havuz, yonetim: Havuz, f: number, s1: number, s2: number, a: number, b: number, c: number, dis: number;
  let no = 0;
  const sema = `t_tek_kilit_${Date.now().toString(36)}`;
  const sql = async (q: string, p: unknown[] = []) => (await db.query(q, p)).rows;
  const oku = (ay = 11) => bordroGetir(db, f, 2026, ay);
  const kilit = (idler: number[], deger: boolean, ay = 11) => kisiKilidi(db, "test", null, f, 2026, ay, idler, deger);
  const kayitlar = (ay = 11) => sql("SELECT b.* FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id JOIN sube s ON s.id=d.sube_id WHERE s.firma_id=$1 AND d.yil=2026 AND d.ay=$2 ORDER BY b.id", [f, ay]);
  beforeAll(async () => {
    const cfg = pgYapilandirmasi(); yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`); db = havuzOlustur(cfg, { sema }); await migrasyonUygula(db);
  });
  afterAll(async () => { await db?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });
  beforeEach(async () => {
    no++;
    f = (await sql("INSERT INTO firma(kod,unvan) VALUES ($1,'Kurgusal Firma') RETURNING id", [`K${no}`]))[0].id;
    const fd = (await sql("INSERT INTO firma(kod,unvan) VALUES ($1,'Diğer Firma') RETURNING id", [`D${no}`]))[0].id;
    s1 = (await sql("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'1','Şube A') RETURNING id", [f]))[0].id;
    s2 = (await sql("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'2','Şube B') RETURNING id", [f]))[0].id;
    const sd = (await sql("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'1','Dış Şube') RETURNING id", [fd]))[0].id;
    const kisi = async (firma: number, sube: number, ad: string) => (await sql("INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris,ucret_kurus,bes_uygula) VALUES ($1,$2,$3,'Örnek','2026-01-01',4741329,false) RETURNING id", [firma, sube, ad]))[0].id;
    a = await kisi(f, s1, "Personel A"); b = await kisi(f, s1, "Personel B"); c = await kisi(f, s2, "Personel C"); dis = await kisi(fd, sd, "Personel D");
  });
  it("kişi kilidi hesabı dondurur, ücret değişikliği yansımaz, açık kişi yazılabilir", async () => {
    await kilit([a], true);
    const eski = (await oku()).satirlar.find((s) => s.personelId === a)!;
    expect(eski.kilitli).toBe(true); expect(eski.kayitSurum).toBeGreaterThan(0);
    await sql("UPDATE personel SET ucret_kurus=5123456 WHERE id=$1", [a]);
    const yeni = (await oku()).satirlar.find((s) => s.personelId === a)!;
    expect(yeni.sonuc).toEqual(eski.sonuc); expect(yeni.ucretKurus).toBe(eski.ucretKurus);
    await expect(puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: a, puantaj: eski.puantaj, surum: eski.kayitSurum }])).rejects.toMatchObject({ kod: "kisi-kilitli" });
    const acik = (await oku()).satirlar.find((s) => s.personelId === b)!;
    await expect(puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: b, puantaj: { ...acik.puantaj, primGunu: 25 } }])).resolves.toHaveLength(1);
  });
  it("Kasım'da bir kişi açılırken diğer kişiler ve kilitli Aralık değişmez", async () => {
    await donemKilitle(db, "test", null, f, 2026, 11); await donemKilitle(db, "test", null, f, 2026, 12);
    const aralik = await kayitlar(12), once = (await oku()).satirlar.find((s) => s.personelId === b)!;
    await kilit([a], false);
    const son = await oku(); expect(son.durum).toBe("TASLAK");
    expect(son.satirlar.find((s) => s.personelId === a)!.kilitli).toBe(false);
    expect(son.satirlar.filter((s) => s.personelId !== a).every((s) => s.kilitli)).toBe(true);
    expect(son.satirlar.find((s) => s.personelId === b)!.sonuc).toEqual(once.sonuc);
    expect(await kayitlar(12)).toEqual(aralik);
    const acik = son.satirlar.find((s) => s.personelId === a)!;
    await expect(puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: a, surum: acik.kayitSurum, puantaj: { ...acik.puantaj, primGunu: 23 } }])).resolves.toHaveLength(1);
  });
  it("şube seçimi, çoklu kişi ve firma aynı kilidi kullanır", async () => {
    await kilit([a, b], true); expect((await oku()).durum).toBe("TASLAK");
    await kilit([c], true); expect((await oku()).durum).toBe("KİLİTLİ");
    await kilit([a, b], false);
    expect(await kisiKilitleri(db, f, 2026, 11)).toEqual([c]);
    expect((await oku()).satirlar.filter((s) => s.subeId === s1).every((s) => !s.kilitli)).toBe(true);
    await kilit([a, b], true); await donemKilidiAc(db, "test", null, f, 2026, 11);
    expect(await kisiKilitleri(db, f, 2026, 11)).toEqual([]);
  });
  it("kilidi yinelemek hesap/sürüm değiştirmez; yabancı kişi bütün işlemi geri alır", async () => {
    await kilit([a], true); const eski = await kayitlar();
    await kilit([a, a], true); expect(await kayitlar()).toEqual(eski);
    await expect(kilit([b, dis], true)).rejects.toMatchObject({ kod: "bulunamadi" });
    expect(await kisiKilitleri(db, f, 2026, 11)).toEqual([a]);
    const iz = await sql("SELECT eski,yeni FROM denetim_izi WHERE tablo='bordro_kisi_kilidi' AND kayit_id=$1 ORDER BY id DESC LIMIT 1", [a]);
    expect(iz[0].eski.kilitli).toBe(false); expect(iz[0].yeni.kilitli).toBe(true);
    expect(iz[0].yeni.hesaplar).toHaveLength(1);
  });
  it("eşzamanlı kilitleme ve puantaj yazımı aynı firma-ay sırasına girer", async () => {
    const ilk = (await oku()).satirlar.find((s) => s.personelId === a)!;
    const sonuc = await Promise.allSettled([kilit([a], true), puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: a, puantaj: { ...ilk.puantaj, primGunu: 24 } }])]);
    expect(sonuc[0].status).toBe("fulfilled");
    if (sonuc[1].status === "rejected") expect(sonuc[1].reason.kod).toMatch(/kisi-kilitli|surum-gerekli/);
    const son = (await oku()).satirlar.find((s) => s.personelId === a)!;
    expect(son.kilitli).toBe(true);
    expect((await kayitlar()).find((r) => Number(r.personel_id) === a).sonuc).toEqual(son.sonuc);
  });
  it("bağlı satırın devri donmuş hesaptan gelir; kilitli sonraki satıra dolaylı yazma geri alınır", async () => {
    const kisi = (await sql("INSERT INTO kisi(tc_kimlik_no,ad,soyad) VALUES ('10000000146','Personel','Örnek') RETURNING id"))[0].id;
    await sql("UPDATE personel SET kisi_id=$1,isten_cikis='2026-11-15' WHERE id=$2", [kisi, a]);
    await sql("UPDATE personel SET kisi_id=$1,ise_giris='2026-11-16' WHERE id=$2", [kisi, b]);
    await kilit([a], true);
    const eski = (await oku()).satirlar.find((s) => s.personelId === a)!;
    await sql("UPDATE personel SET ucret_kurus=5234567 WHERE id=$1", [a]);
    const sonraki = (await oku()).satirlar.find((s) => s.personelId === b)!;
    expect(sonraki.devirMatrah).toBe(String(eski.sonuc!.devirMatrahSonra));
    await puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: b, surum: sonraki.kayitSurum, puantaj: { ...sonraki.puantaj, primGunu: 10 } }]);
    expect((await oku()).satirlar.find((s) => s.personelId === a)!.sonuc).toEqual(eski.sonuc);
    await kilit([b], true); await kilit([a], false);
    const once = await kayitlar(), acik = (await oku()).satirlar.find((s) => s.personelId === a)!;
    await expect(puantajKaydet(db, "test", null, f, 2026, 11, [{ personelId: a, surum: acik.kayitSurum, puantaj: { ...acik.puantaj, primGunu: 12 } }])).rejects.toMatchObject({ kod: "kisi-kilitli" });
    expect(await kayitlar()).toEqual(once);
  });
  it("kilit izinin ücret hesapları hem ücret izni hem firma erişimi gerektirir", async () => {
    await kilit([a], true);
    const k: Kimlik = { kullaniciId: 1, kullaniciAdi: "test", adSoyad: "Test", rol: "YONETICI", oturumId: 1, csrf: "test", parolaDegistirmeli: false,
      izinler: new Set(["denetim.oku"]), tumFirmalar: true, firmalar: new Set<number>() };
    const iz = (await genelKanallar.denetimKayit(db, k, ["bordro_kisi_kilidi", a]));
    expect(JSON.stringify(iz)).not.toContain("hesaplar");
    const ucretli = { ...k, izinler: new Set(["denetim.oku", "alan.ucret"]), tumFirmalar: false };
    const disFirma = (await genelKanallar.denetimSon(db, ucretli, [500])).filter((s: any) => s.tablo === "bordro_kisi_kilidi" && Number(s.kayit_id) === a);
    expect(JSON.stringify(disFirma)).not.toContain("hesaplar");
    const izinli = await genelKanallar.denetimKayit(db, { ...ucretli, firmalar: new Set([f]) }, ["bordro_kisi_kilidi", a]);
    expect(izinli[0]!.yeni).toMatchObject({ firmaId: f, hesaplar: [expect.objectContaining({ sonuc: expect.objectContaining({ netOdenecek: expect.any(String) }) })] });
  });
  it("eski kilit işaretinde hesap eksikse canlı net gösterilmez; yeniden kilitleme güvenle onarır", async () => {
    await sql("INSERT INTO bordro_kisi_kilidi(personel_id,yil,ay,kullanici) VALUES ($1,2026,11,'test')", [a]);
    const eski = (await oku()).satirlar.find((s) => s.personelId === a)!;
    expect(eski.kilitli).toBe(true); expect(eski.sonuc).toBeNull(); expect(eski.hata).toMatch(/yeniden uygulayın/);
    await sql("UPDATE personel SET ucret_kurus=5123456 WHERE id=$1", [a]);
    expect((await oku()).satirlar.find((s) => s.personelId === a)!.sonuc).toBeNull();
    await kilit([a], true);
    const onarilan = (await oku()).satirlar.find((s) => s.personelId === a)!;
    expect(onarilan.kayitli).toBe(true); expect(onarilan.hata).toBeNull(); expect(onarilan.sonuc).not.toBeNull();
  });
});
