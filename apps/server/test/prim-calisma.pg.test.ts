import ExcelJS from "exceljs";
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

  it("gelişmiş kurallar: kıdem basamağı, kıstelyevm, çakışan/çıkış sonrası izin düşümü, taban/tavan/yuvarlama", async () => {
    // pA (2020-01-05) -> 2026-11'de 82 ay kıdem, pB (2026-10-01) -> 1 ay kıdem
    // Çakışan iki izin: 2026-09-01..2026-09-10 ve 2026-09-05..2026-09-12 -> birleşik 12 gün (20 değil!)
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun, kullanim) VALUES ($1, 'ÜCRETSİZ', '2026-09-01', '2026-09-10', 10, 'İZİN')", [pA]);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun, kullanim) VALUES ($1, 'ÜCRETSİZ', '2026-09-05', '2026-09-12', 8, 'İZİN')", [pA]);
    const cId = await tamam(admin, "prim:calismaKaydet", null, yeni({
      ad: "Gelişmiş kural",
      yontem: "SABIT",
      sabitKurus: 1_000_000,
      maasYuzde: null,
      senaryo: true,
      kurallar: {
        kidemBasamaklari: [{ minAy: 0, yuzde: 50 }, { minAy: 12, yuzde: 100 }],
        kist: { etkin: true, donemAy: 6, izinDus: true, izinTurleri: ["ÜCRETSİZ"] },
        tabanKurus: 200_000,
        tavanKurus: 940_000,
        yuvarlamaKurus: 100,
      },
    }));
    await tamam(admin, "prim:calismaKisiEkle", cId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA, pB] });
    const c = await tamam(admin, "prim:calismaGetir", cId);
    const kA = c.kisiler.find((x: any) => x.personelId === pA);
    const kB = c.kisiler.find((x: any) => x.personelId === pB);
    // 2026-06-01 .. 2026-11-30 = 183 gün; pA: çakışan izinler tekilleşti -> 12 gün düşüldü -> 171/183 * 1_000_000 = 934_426 -> yuv 934_400
    expect(kA.donemGun).toBe(183);
    expect(kA.dusulenIzinGun).toBe(12);
    expect(kA.tutarKurus).toBe(Math.round((1_000_000 * 171) / 183 / 100) * 100);
    // pB: 2026-10-01..2026-11-30 = 61 gün, kıdem %50 -> 500_000 * 61 / 183 = 166_667 -> taban 200_000
    expect(kB.calisilanGun).toBe(61);
    expect(kB.tutarKurus).toBe(200_000);
  });

  it("ucretYenile: ücret değişmese bile izin değişince bekleyen öneriyi düşürür", async () => {
    const uId = await tamam(admin, "prim:calismaKaydet", null, yeni({
      ad: "İzin öneri düşme",
      ay: 10,
      yontem: "SABIT",
      sabitKurus: 1_000_000,
      maasYuzde: null,
      kurallar: { kist: { etkin: true, donemAy: 6, izinDus: true, izinTurleri: ["ÜCRETSİZ"] } },
    }));
    await tamam(admin, "prim:calismaKisiEkle", uId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA] });
    await tamam(admin, "prim:calismaGonder", uId);
    // Ücret değişmedi, yalnız yeni ücretsiz izin eklendi
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun, kullanim) VALUES ($1, 'ÜCRETSİZ', '2026-08-01', '2026-08-05', 5, 'İZİN')", [pA]);
    expect(await tamam(admin, "prim:calismaUcretYenile", uId)).toBe(1);
    const sonra = await tamam(admin, "prim:calismaGetir", uId);
    expect(sonra.durum).toBe("TASLAK");
    expect(sonra.oneri.bekleyen).toBe(0);
    expect(sonra.kisiler[0].dusulenIzinGun).toBe(17);
  });

  it("brüt ücretlinin net karşılığı bordro motorundan çözülür; senaryo bordroya gönderilemez ve resmîleştirilir", async () => {
    await sql("UPDATE personel SET tahakkuk_sekli = 'BRÜT', ucret_kurus = 5000000 WHERE id = $1", [pB]);
    const ozetOnce = await tamam(admin, "prim:ozetler");
    const senId = await tamam(admin, "prim:calismaKaydet", null, yeni({
      ad: "Senaryo brüt",
      yontem: "MAAS",
      maasYuzde: 50,
      senaryo: true,
      kurallar: { brutUcretliNetCevir: true },
    }));
    await tamam(admin, "prim:calismaKisiEkle", senId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA, pB] });
    const c = await tamam(admin, "prim:calismaGetir", senId);
    const kB = c.kisiler.find((x: any) => x.personelId === pB);
    expect(kB.brutUcretMi).toBe(true);
    expect(kB.ucretKurus).toBeGreaterThan(2_000_000);
    expect(kB.tutarKurus).toBe(Math.round(kB.ucretKurus * 0.5));
    // Senaryo bordroya önerilemez ve ana özete girmez
    await hata(admin, "prim:calismaGonder", 409, senId);
    expect((await tamam(admin, "prim:ozetler")).ikramiye.calismaSayisi).toBe(ozetOnce.ikramiye.calismaSayisi);
    await tamam(admin, "prim:calismaResmilestir", senId);
    const ozetSonra = await tamam(admin, "prim:ozetler");
    expect(ozetSonra.ikramiye.calismaSayisi).toBe(ozetOnce.ikramiye.calismaSayisi + 1);
    expect(ozetSonra.ikramiye.kisiSayisi).toBe(ozetOnce.ikramiye.kisiSayisi + 2);
    expect(ozetSonra.ikramiye.toplamKurus).toBe(ozetOnce.ikramiye.toplamKurus + c.toplamKurus);
  });

  it("kariyer.oku izni olmadan performans notu kuralı listelenemez, açılamaz, değiştirilemez ve performansHarf maskelenir", async () => {
    await sql("INSERT INTO performans_notu (personel_id, yil, harf, kaydeden) VALUES ($1, 2025, 'A', 'admin') ON CONFLICT (personel_id, yil) DO UPDATE SET harf = 'A'", [pA]);
    const notId = await tamam(admin, "prim:calismaKaydet", null, yeni({
      ad: "Performanslı",
      yontem: "SABIT",
      sabitKurus: 1_000_000,
      maasYuzde: null,
      senaryo: true,
      kurallar: { performansNotu: { etkin: true, yil: 2025, carpanlar: { A: 120, B: 100, C: 80, D: 0, YOK: 100 } } },
    }));
    await tamam(admin, "prim:calismaKisiEkle", notId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA] });
    const cAdmin = await tamam(admin, "prim:calismaGetir", notId);
    expect(cAdmin.kisiler[0].performansHarf).toBe("A");
    expect(cAdmin.kisiler[0].tutarKurus).toBe(1_200_000);

    // Tüm firmalara yetkili ama kariyer.oku izni olmayan kullanıcı oluştur
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('PRIM_NO_KAR', 'Prim (Kariyersiz)', FALSE)");
    const grupId = (await sql("INSERT INTO izin_grubu (kod, ad) VALUES ('G_PRIM_NO_KAR', 'Prim Kariyersiz') RETURNING id"))[0].id;
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT $1, k, 'ver' FROM unnest(ARRAY['firma.oku', 'personel.oku', 'prim.oku', 'prim.yaz', 'prim.gonder', 'bordro.oku', 'alan.ucret']) k", [grupId]);
    await sql("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('PRIM_NO_KAR', $1)", [grupId]);
    const uRes = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "prim.kariyersiz", adSoyad: "Kariyersiz", rol: "PRIM_NO_KAR", firmalar: [fX], tumFirmalar: true });
    const g1 = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "prim.kariyersiz", parola: uRes.json.geciciParola });
    await http("POST", "/api/ben/parola", g1.json.belirtec, { eski: uRes.json.geciciParola, yeni: PAROLA });
    const kariyersizToken = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "prim.kariyersiz", parola: PAROLA })).json.belirtec;

    // Listede görünmez, getir/gönder/sil/kisiCikar/kopyala/resmilestir 403 döner
    const listeK = await tamam(kariyersizToken, "prim:calismaListe", "IKRAMIYE");
    expect(listeK.some((x: any) => x.id === notId)).toBe(false);
    await hata(kariyersizToken, "prim:calismaGetir", 403, notId);
    await hata(kariyersizToken, "prim:calismaGonder", 403, notId);
    await hata(kariyersizToken, "prim:calismaSil", 403, notId);
    await hata(kariyersizToken, "prim:calismaResmilestir", 403, notId);
    await hata(kariyersizToken, "prim:calismaKisiCikar", 403, notId, [pA]);
    await hata(kariyersizToken, "prim:calismaKaydet", 403, null, yeni({
      ad: "İzinsiz not",
      senaryo: true,
      kurallar: { performansNotu: { etkin: true, yil: 2025, carpanlar: { A: 120, B: 100, C: 80, D: 0, YOK: 100 } } },
    }));
    // Normal çalışmada performansHarf maskelenir ve kopyalanınca taşınmaz
    const normalId = await tamam(admin, "prim:calismaKaydet", null, yeni({ ad: "Normal maske", senaryo: true }));
    await tamam(admin, "prim:calismaKisiEkle", normalId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA] });
    const cMaskeli = await tamam(kariyersizToken, "prim:calismaGetir", normalId);
    expect(cMaskeli.kisiler[0].performansHarf).toBeNull();
    const kopyaId = await tamam(kariyersizToken, "prim:calismaKopyala", normalId, { ad: "Maskeli kopya", yil: 2026, ay: 11, senaryo: true, kisileriKopyala: true, elleTutarlariKopyala: false });
    expect((await tamam(admin, "prim:calismaGetir", kopyaId)).kisiler[0].performansHarf).toBeNull();
  });

  it("maliyet analizi, ay kıyası, senaryo kopyalama/kıyaslama ve net/maliyet bütçe sığdırma", async () => {
    const aId = await tamam(admin, "prim:calismaKaydet", null, yeni({ ad: "Maliyet A", yontem: "SABIT", sabitKurus: 1_000_000, maasYuzde: null, senaryo: true }));
    await tamam(admin, "prim:calismaKisiEkle", aId, { firmaId: null, birim: null, kidemAy: 0, personelIdler: [pA] });
    const maliyet = await tamam(admin, "prim:calismaMaliyet", aId, { yil: 2027, ay: 1 });
    expect(maliyet.ozet.toplamNetKurus).toBe(1_000_000);
    expect(maliyet.ozet.toplamBrutFarkKurus).toBeGreaterThan(1_000_000);
    expect(maliyet.ozet.toplamIsverenMaliyetFarkKurus).toBeGreaterThan(maliyet.ozet.toplamBrutFarkKurus);
    expect(maliyet.ozet.maliyetCarpani).toBeGreaterThan(1);
    expect(maliyet.kiyas).toMatchObject({ yil: 2027, ay: 1, toplamNetKurus: 1_000_000 });
    // 2027 seti tanımlı; önceki yıla düşme uyarısı çıkmamalı.
    expect(maliyet.uyarilar.some((u: string) => u.includes("2027"))).toBe(false);
    expect(maliyet.kirilim.firma.length).toBe(1);

    const bId = await tamam(admin, "prim:calismaKopyala", aId, { ad: "Maliyet B", yil: 2026, ay: 12, senaryo: true, kisileriKopyala: true, elleTutarlariKopyala: false });
    const kiyas = await tamam(admin, "prim:calismaKiyasla", [aId, bId], true);
    expect(kiyas.bazId).toBe(aId);
    expect(kiyas.satirlar.length).toBe(2);
    expect(kiyas.maliyetDahil).toBe(true);
    expect(kiyas.satirlar[0].netFarkKurus).toBe(0);
    expect(kiyas.satirlar[1].maliyetFarkKurus).not.toBeNull();

    // NET bütçe sığdırma
    const netHedef = await tamam(admin, "prim:calismaButceUygula", aId, { tur: "NET", tutarKurus: 750_000 });
    expect(netHedef.olcekOnBinde).toBe(7500);
    expect(netHedef.sonucKurus).toBe(750_000);
    expect((await tamam(admin, "prim:calismaGetir", aId)).kurallar.olcekOnBinde).toBe(7500);

    // MALIYET bütçe sığdırma (hedefi aşmaz ve hedefe çok yakın)
    const hedefMaliyet = Math.round(maliyet.ozet.toplamIsverenMaliyetFarkKurus * 0.8);
    const malHedef = await tamam(admin, "prim:calismaButceUygula", bId, { tur: "MALIYET", tutarKurus: hedefMaliyet });
    expect(malHedef.sonucKurus).toBeLessThanOrEqual(hedefMaliyet);
    expect(malHedef.sonucKurus).toBeGreaterThan(hedefMaliyet * 0.99);
    expect((await tamam(admin, "prim:calismaGetir", bId)).kurallar.olcekOnBinde).toBe(malHedef.olcekOnBinde);

    // Boş çalışma bütçe ve gönderim hatası
    const bosId = await tamam(admin, "prim:calismaKaydet", null, yeni({ ad: "Boş test", yontem: "SABIT", sabitKurus: 100_000, maasYuzde: null }));
    await hata(admin, "prim:calismaButceUygula", 422, bosId, { tur: "NET", tutarKurus: 100_000 });
    await hata(admin, "prim:calismaGonder", 422, bosId);
  });

  it("Excel şablonu, içe aktarma, formül enjeksiyonu nötrleştirme ve sunum çıktıları (xlsx/pdf)", async () => {
    const eId = await tamam(admin, "prim:calismaKaydet", null, yeni({ ad: "Excel Test", yontem: "ELLE", sabitKurus: null, maasYuzde: null, senaryo: true }));
    const sablon = await tamam(admin, "prim:calismaSablon", eId);
    expect(Buffer.from(sablon.veri, "base64").subarray(0, 2).toString("latin1")).toBe("PK");

    // Geçerli xlsx hazırla ve yükle (formül benzeri not dahil)
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Liste");
    ws.addRow(["Firma Kodu", "Sicil No", "Ad Soyad", "Performans %", "Elle Net Tutar (TL)", "Not"]);
    ws.addRow(["UX", "1001", "Personel A", 110, 12500.5, "=SUM(1,2)"]);
    ws.addRow(["UX", "9999", "Olmayan", 100, 1000, ""]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const yukle = await fetch(`${taban}/api/yukle?amac=prim&ad=test.xlsx`, {
      method: "POST",
      headers: { authorization: `Bearer ${admin}`, "content-type": "application/octet-stream", "content-length": String(buf.length) },
      body: buf,
    });
    expect(yukle.status).toBe(201);
    const yId = ((await yukle.json()) as { id: number }).id;

    const onizleme = await tamam(admin, "prim:calismaExcelOku", eId, `yukleme:${yId}`);
    expect(onizleme).toMatchObject({ yeniSayisi: 1, hataSayisi: 1 });
    const uygu = await tamam(admin, "prim:calismaExcelUygula", eId, onizleme.anahtar);
    expect(uygu).toEqual({ eklenen: 1, guncellenen: 0, hataSayisi: 1 });

    // Yazılan değerleri doğrula
    const detay = await tamam(admin, "prim:calismaGetir", eId);
    expect(detay.kisiler[0]).toMatchObject({ personelId: pA, performans: 110, elleKurus: 1_250_050, notu: "=SUM(1,2)" });

    const xlsx = await tamam(admin, "prim:calismaCikti", eId, "xlsx", { maliyetDahil: true });
    const xlsxBuf = Buffer.from(xlsx.veri, "base64");
    expect(xlsxBuf.subarray(0, 2).toString("latin1")).toBe("PK");
    // Şablonda da formül nötrleştirme doğrulaması
    const sablon2 = await tamam(admin, "prim:calismaSablon", eId);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(Buffer.from(sablon2.veri, "base64") as any);
    expect(wb2.getWorksheet("Liste")?.getRow(2).getCell(6).value).toBe("'=SUM(1,2)");

    const pdf = await tamam(admin, "prim:calismaCikti", eId, "pdf", { maliyetDahil: true });
    expect(Buffer.from(pdf.veri, "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});
