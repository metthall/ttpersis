import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("İkramiye ve Merkez – Depo prim çalışmaları — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", muhX = "";
  const sema = `t_pcalisma_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, pA = 0, pB = 0, pAyr = 0, pY = 0;
  type Y = { durum: number; json: any };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const tamam = async (kim: string, kanal: string, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(200); return r.json.sonuc; };
  const hata = async (kim: string, kanal: string, durum: number, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(durum); return r.json; };
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { isci.durdur(); await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('UX','Örnek Firma X A.Ş.') RETURNING id"))[0].id);
    fY = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('UY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id);
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    const sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const kisi = async (f: number, sb: number, ad: string, sicil: string, giris: string, cikis: string | null = null) =>
      Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, sicil_no, ise_giris, isten_cikis, ucret_kurus, ucret_tipi, gorev) VALUES ($1,$2,$3,'Örnek',$4,$5,$6,3000000,'DİĞER','Kasiyer') RETURNING id", [f, sb, ad, sicil, giris, cikis]))[0].id);
    pA = await kisi(fX, sX, "Personel A", "1001", "2020-01-05");
    pB = await kisi(fX, sX, "Personel B", "1002", "2026-10-01");
    pAyr = await kisi(fX, sX, "Ayrılan D", "1003", "2020-01-05", "2026-11-10");
    pY = await kisi(fY, sY, "Personel Y", "1001", "2020-01-05");
    const lok = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'MD','Merkez','MERKEZ') RETURNING id", [fX]))[0].id;
    await sql("UPDATE personel SET lokasyon_id = $1 WHERE id = $2", [lok, pA]);
    await sql("UPDATE personel SET tahakkuk_sekli = 'BRÜT' WHERE id = $1", [pY]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    muhX = await kullanici("yanhak.muh", "MUHASEBE", [fX]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });
  const yeni = (ek: object = {}) => ({ tur: "IKRAMIYE", ad: "Yıl sonu", yil: 2026, ay: 11, yontem: "MAAS", sabitKurus: null, maasYuzde: 50, aciklama: null, ...ek });
  const oneriler = () => sql("SELECT personel_id::int AS p, kalem, net_kurus::int AS k, durum FROM modul_onerisi WHERE kaynak_modul = 'primcalisma' AND durum <> 'dustu' ORDER BY id");
  let id = 0;

  it("çalışma: kapsam, kıdem, brüt ücretlide elle tutar; tek firmalı kullanıcı giremez", async () => {
    await hata(muhX, "prim:calismaListe", 403, "IKRAMIYE");
    id = await tamam(admin, "prim:calismaKaydet", null, yeni());
    await hata(admin, "prim:calismaKaydet", 409, null, yeni());
    await hata(admin, "prim:calismaKaydet", 422, null, yeni({ ad: "x", maasYuzde: null }));
    expect(await tamam(admin, "prim:calismaKisiEkle", id, { firmaId: null, birim: null, kidemAy: 12 })).toBe(3);
    const c = await tamam(admin, "prim:calismaGetir", id);
    expect(Object.fromEntries(c.kisiler.map((k: any) => [k.personelId, k.tutarKurus]))).toEqual({ [pA]: 1_500_000, [pAyr]: 1_500_000, [pY]: null });
    expect((await hata(admin, "prim:calismaGonder", 422, id)).mesaj).toMatch(/1 kişinin/);
    await tamam(admin, "prim:calismaKisiYaz", id, [pY], { elleKurus: 1_000_000 });
    await tamam(admin, "prim:calismaKisiYaz", id, [pA], { performans: 120 });
    expect((await tamam(admin, "prim:calismaListe", "IKRAMIYE"))[0]).toMatchObject({ kisiSayisi: 3, eksikSayisi: 0, toplamKurus: 4_300_000, durum: "TASLAK" });
  });

  it("öneri: gönderilir, değişince eskisi düşer, onaylı olan yeniden gitmez, çıkarılana sıfır önerilir", async () => {
    expect(await tamam(admin, "prim:calismaGonder", id)).toEqual({ onerilen: 3, degismeyen: 0, toplamKurus: 4_300_000 });
    expect(await oneriler()).toEqual(expect.arrayContaining([{ p: pA, kalem: "İKRAMİYE", k: 1_800_000, durum: "onerildi" }]));
    await hata(admin, "prim:calismaKaydet", 409, id, yeni({ ay: 12 }));
    await sql("UPDATE modul_onerisi SET durum = 'onaylandi' WHERE durum = 'onerildi'");
    await hata(admin, "prim:calismaSil", 409, id);
    await tamam(admin, "prim:calismaKisiCikar", id, [pAyr]);
    await tamam(admin, "prim:calismaKisiYaz", id, [pA], { performans: 100 });
    expect(await tamam(admin, "prim:calismaGonder", id)).toEqual({ onerilen: 2, degismeyen: 1, toplamKurus: 2_500_000 });
    expect((await oneriler()).filter((o) => o.durum === "onerildi")).toEqual(expect.arrayContaining([{ p: pAyr, kalem: "İKRAMİYE", k: 0, durum: "onerildi" }, { p: pA, kalem: "İKRAMİYE", k: 1_500_000, durum: "onerildi" }]));
    expect(await tamam(admin, "prim:calismaGeriCek", id)).toBe(2);
  });

  it("aynı kişi aynı ay iki ikramiye çalışmasında olamaz; merkez – depo ayrı kalemdir ve yalnız kendi lokasyonlarını alır", async () => {
    const iki = await tamam(admin, "prim:calismaKaydet", null, yeni({ ad: "İkinci", yontem: "SABIT", sabitKurus: 100, maasYuzde: null }));
    await tamam(admin, "prim:calismaKisiEkle", iki, { firmaId: null, birim: null, kidemAy: 0 });
    expect((await hata(admin, "prim:calismaGonder", 409, iki)).mesaj).toMatch(/Yıl sonu/);
    await tamam(admin, "prim:calismaSil", iki);
    const md = await tamam(admin, "prim:calismaKaydet", null, yeni({ tur: "MERKEZ_DEPO", ad: "Depo", yontem: "SABIT", sabitKurus: 250_000, maasYuzde: null }));
    expect(await tamam(admin, "prim:calismaKisiEkle", md, { firmaId: null, birim: null, kidemAy: 0 })).toBe(1);
    await tamam(admin, "prim:calismaGonder", md);
    expect((await oneriler()).at(-1)).toEqual({ p: pA, kalem: "TEŞVİK PRİMİ", k: 250_000, durum: "onerildi" });
    const o = await tamam(admin, "prim:ozetler");
    expect(o.ikramiye).toEqual({ calismaSayisi: 1, sonDonem: { yil: 2026, ay: 11 }, toplamKurus: 2_500_000, kisiSayisi: 2 });
    expect(o.merkezDepo).toMatchObject({ calismaSayisi: 1, lokasyonSayisi: 1, personelSayisi: 1, toplamKurus: 250_000 });
    expect([fY, sX, pB].every(Boolean)).toBe(true);
  });
  it("ay içinde firma değiştiren kişi bir kez eklenir; ücret değişince yenilenmeden gönderilmez; kişi varken ay değişmez", async () => {
    const kisi = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000146','Personel C','Örnek') RETURNING id"))[0].id;
    await sql("UPDATE personel SET kisi_id = $1 WHERE id = ANY($2::bigint[])", [kisi, [pAyr, pY]]);
    await sql("UPDATE personel SET ise_giris = '2026-11-11', tahakkuk_sekli = 'NET' WHERE id = $1", [pY]);
    const c = await tamam(admin, "prim:calismaKaydet", null, yeni({ tur: "MERKEZ_DEPO", ad: "Firma değişimi" }));
    await sql("UPDATE personel SET lokasyon_id = (SELECT id FROM lokasyon LIMIT 1) WHERE id = ANY($1::bigint[])", [[pAyr, pY]]);
    expect(await tamam(admin, "prim:calismaKisiEkle", c, { firmaId: null, birim: null, kidemAy: 0 })).toBe(2);
    expect((await tamam(admin, "prim:calismaGetir", c)).kisiler.map((k: any) => k.personelId).sort()).toEqual([pA, pY].sort());
    await hata(admin, "prim:calismaKaydet", 409, c, yeni({ tur: "MERKEZ_DEPO", ad: "Firma değişimi", ay: 12 }));
    await tamam(admin, "prim:calismaKisiCikar", c, [pA]);
    await tamam(admin, "prim:calismaGonder", c);
    await sql("UPDATE personel SET ucret_kurus = 4000000 WHERE id = $1", [pY]);
    expect((await hata(admin, "prim:calismaGonder", 409, c)).mesaj).toMatch(/Ücretleri yenile/);
    expect(await tamam(admin, "prim:calismaUcretYenile", c)).toBe(1);
    // Değişiklik bekleyen öneriyi düşürür: eski tutar onaylanamaz
    expect((await oneriler()).filter((o) => o.p === pY && o.kalem === "TEŞVİK PRİMİ" && o.durum === "onerildi")).toEqual([]);
    expect(await tamam(admin, "prim:calismaGonder", c)).toMatchObject({ onerilen: 1, toplamKurus: 2_000_000 });
  });
});
