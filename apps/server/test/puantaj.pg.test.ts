import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Puantaj kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_pnt_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, kisiA = 0, kisiB = 0, personelA = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    personelA = (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2026-01-05',3303000,'10000000146') RETURNING id`, [fA, sube]))[0].id;
    kisiA = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad, lokasyon) VALUES ($1,'S1','Personel A','Mağaza 1') RETURNING id", [fA]))[0].id;
    kisiB = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad) VALUES ($1,'S9','Personel Z') RETURNING id", [fB]))[0].id;
    const ak = (await sql("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'uydurma.xlsx','Aralık','AYLIK','t','2026-12-01','2026-12-31',2,0,0) RETURNING id", [fA]))[0].id;
    await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id, lokasyon) VALUES ($1,'2026-12-01','09:00','18:00',$2,'Mağaza 1'), ($1,'2026-12-02','09:00','17:30',$2,'Mağaza 1'), ($1,'2026-12-03',NULL,NULL,$2,'Mağaza 1')", [kisiA, ak]);
    await sql("UPDATE pdks_basim SET kod='Yİ' WHERE kisi_id=$1 AND tarih='2026-12-03'", [kisiA]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("puantaj:ay: ayın günleri, kurallar ve dönemler gelir; yalnız basımı olan kişi listelenir", async () => {
    const r = await rpc(admin, "puantaj:ay", fA, 2026, 12);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const a = r.json.sonuc;
    expect(a.gunSayisi).toBe(31); expect(a.donemler).toEqual(["2026-12"]);
    expect(a.kisiler).toHaveLength(1);
    const k = a.kisiler[0];
    expect(k.sicil).toBe("S1"); expect(k.gunler[0]).toMatchObject({ giris: "09:00", cikis: "18:00" });
    expect(k.gunler[2]).toMatchObject({ kod: "Yİ" }); expect(k.gunler[4]).toBeNull();
    expect(a.kurallar.normDk).toBe(450);
  });

  it("YETKİ ve FİRMA: görüntüleyici okur ama yazamaz; başka firmaya erişemez", async () => {
    expect((await rpc(goruntuleyici, "puantaj:ay", fA, 2026, 12)).durum).toBe(200);
    expect((await rpc(goruntuleyici, "puantaj:ay", fB, 2026, 12)).json.hata).toBe("firma-izni-yok");
    const d = await rpc(goruntuleyici, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-12-04", giris: "09:00", cikis: "18:00", kaynak: "E-POSTA", aciklama: "Deneme" });
    expect(d.durum).toBe(403);
    expect((await rpc(goruntuleyici, "pdks:eslestir", kisiA, personelA)).durum).toBe(403);
  });

  it("DÜZELTME: gün eklenir, ham değişimi izlenir, denetim yazılır, silinince ham kayda döner; başka firmanın kişisi reddedilir", async () => {
    const d = await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-12-04", giris: "10:00", cikis: "19:00", kaynak: "E-POSTA", bildiren: "Müdür A", aciklama: "Kart okutulamadı" });
    expect(d.durum, JSON.stringify(d.json)).toBe(200);
    let a = (await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kisiler[0];
    expect(a.gunler[3]).toMatchObject({ giris: "10:00", cikis: "19:00", duzeltme: { kaynak: "E-POSTA", aciklama: "Kart okutulamadı", hamDegisti: false } });
    // aynı güne ikinci düzeltme birincinin yerine geçer
    await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-12-04", giris: "10:30", cikis: "19:00", kaynak: "TELEFON", aciklama: "Güncel" });
    expect(Number((await sql("SELECT count(*)::int AS n FROM pdks_duzeltme WHERE kisi_id=$1", [kisiA]))[0].n)).toBe(1);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='pdks_duzeltme' ORDER BY id")).map((x) => x.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    expect((await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-12-05", giris: "25:00", kaynak: "E-POSTA", aciklama: "x" })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-12-05", kaynak: "E-POSTA", aciklama: "x" })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiB, tarih: "2026-12-05", giris: "09:00", cikis: "18:00", kaynak: "E-POSTA", aciklama: "x" })).json.hata).toBe("bulunamadi");
    await rpc(admin, "puantaj:duzeltmeSil", fA, kisiA, "2026-12-04");
    a = (await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kisiler[0];
    expect(a.gunler[3]).toBeNull();
  });

  it("KIRPMA: kırpılacak süre olan güne karar verilir, olmayana verilemez, geri alınır", async () => {
    const yok = await rpc(admin, "puantaj:kirpmaKarar", fA, [{ kisiId: kisiA, tarih: "2026-12-01" }], "ONAY");
    expect(yok.json.hata).toBe("gecersiz-girdi");
    const uzun = await rpc(admin, "puantaj:kirpmaKarar", fA, [{ kisiId: kisiA, tarih: "2026-12-02" }], "ONAY");
    expect(uzun.durum, JSON.stringify(uzun.json)).toBe(200); expect(uzun.json.sonuc).toBe(1);
    expect((await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kisiler[0].gunler[1].kirpma).toBe("ONAY");
    expect((await rpc(admin, "puantaj:kirpmaKarar", fA, [{ kisiId: kisiA, tarih: "2026-12-02" }], null)).json.sonuc).toBe(1);
    expect((await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kisiler[0].gunler[1].kirpma).toBeNull();
  });

  it("EŞLEŞTİRME ve kurallar: personel eşleşir, tekrar eşleşemez; kurallar sınırlarla kaydedilir; aktarım listesi gelir", async () => {
    expect((await rpc(admin, "pdks:eslestir", kisiA, personelA)).durum).toBe(200);
    expect((await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kisiler[0].personelAd).toBe("Personel A");
    const kisiA2 = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad) VALUES ($1,'S2','Personel A (2)') RETURNING id", [fA]))[0].id;
    expect((await rpc(admin, "pdks:eslestir", kisiA2, personelA)).json.hata).toBe("cakisma");
    expect((await rpc(admin, "pdks:eslestir", kisiB, personelA)).json.hata).toBe("gecersiz-girdi"); // başka firmanın PDKS kişisi + personel
    const kural = { normDk: 480, calismaEsigiDk: 60, uzunMolaEsigiDk: 540, uzunMolaDk: 90, kisaMolaEsigiDk: 180, kisaMolaDk: 60, kisaGunDk: 240, yuvarlamaDk: 30, kirpmaUyariEsigiDk: 30 };
    expect((await rpc(admin, "puantaj:kurallarKaydet", kural)).durum).toBe(200);
    expect((await rpc(admin, "puantaj:ay", fA, 2026, 12)).json.sonuc.kurallar.normDk).toBe(480);
    expect((await rpc(admin, "puantaj:kurallarKaydet", { ...kural, normDk: 99999 })).json.hata).toBe("gecersiz-girdi");
    const l = (await rpc(admin, "pdks:aktarimlar", fA)).json.sonuc;
    expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ dosya: "uydurma.xlsx", bicim: "AYLIK", ilk_tarih: "2026-12-01" });
  });
});
