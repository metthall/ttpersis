import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Muhasebe kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_muh_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, pA = 0, pB = 0;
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
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146') RETURNING id", [fA, sube]))[0].id;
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

  it("TAHAKKUK: şube × grup icmali bordroyla aynı; işveren maliyeti = net + SGK + vergi + kesinti; taslak uyarısı; firma süzgeci", async () => {
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc;
    const r = await rpc(admin, "muhasebe:tahakkuk", fA, 2026, 10);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const v = r.json.sonuc;
    expect(v.tahakkuk.length).toBeGreaterThanOrEqual(1);
    expect(v.tahakkukToplam.kisiSayisi).toBe(b.satirlar.filter((s: any) => s.sonuc).length);
    const t = v.tahakkukToplam;
    expect(t.isverenMaliyetiKurus).toBeGreaterThanOrEqual(t.netOdenecekKurus + t.netSgkPrimiKurus + t.odenecekGvKurus + t.damgaKurus);
    expect(t.netOdenecekKurus).toBeGreaterThan(0);
    expect(t.netSgkPrimiKurus).toBeGreaterThan(0);
    expect(v.uyarilar.join(" ")).toContain("kilitli değil");
    const toplamlar = v.tahakkuk.reduce((a: number, x: any) => a + x.netOdenecekKurus, 0);
    expect(toplamlar).toBe(t.netOdenecekKurus);
    // tüm firmalar: yalnız izinli firmalar
    const hepsi = (await rpc(admin, "muhasebe:tahakkuk", null, 2026, 10)).json.sonuc;
    expect(hepsi.tahakkukToplam.kisiSayisi).toBe(t.kisiSayisi);
    const muh = await kullanici("muh.baska", "MUHASEBE", [fB]);
    expect((await rpc(muh, "muhasebe:tahakkuk", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "muhasebe:tahakkuk", null, 2026, 10)).json.sonuc.tahakkukToplam.kisiSayisi).toBe(0);
    expect((await rpc(admin, "muhasebe:tahakkuk", fA, 2026, 13)).json.hata).toBe("gecersiz-girdi");
  });

  it("KESİNTİ: avans/BES kesintisi kişi bazlı satırda görünür", async () => {
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
    const w = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, [{ personelId: pA, puantaj: { ...b.puantaj, kesintiler: { ...b.puantaj.kesintiler, "SERBEST KESİNTİ": 12345 } } }]);
    expect(w.durum, JSON.stringify(w.json)).toBe(200);
    const v = (await rpc(admin, "muhasebe:tahakkuk", fA, 2026, 10)).json.sonuc;
    const k = v.kesintiler.find((x: any) => x.personelId === pA);
    expect(k).toBeTruthy();
    expect(k.digerKesintiKurus).toBeGreaterThanOrEqual(12345);
    expect(k.toplamKesintiKurus).toBe(k.avansKurus + k.besKurus + k.nafakaKurus + k.hacizKurus + k.digerKesintiKurus);
    expect(v.kesintiToplam.toplamKesintiKurus).toBe(v.kesintiler.reduce((a: number, x: any) => a + x.toplamKesintiKurus, 0));
  });

  it("YAN HAK: ekle, aynı anahtar güncellenir (çift kayıt yok), net = toplam − indirim, sil; denetim", async () => {
    const g = { firmaId: fA, yil: 2026, ay: 10, tur: "multinet", birim: "MAĞAZA", toplamKurus: 500000, indirimKurus: 20000, aciklama: "Örnek" };
    const e = await rpc(admin, "muhasebe:yanHakKaydet", g);
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const e2 = await rpc(admin, "muhasebe:yanHakKaydet", { ...g, toplamKurus: 600000 });
    expect(e2.json.sonuc).toBe(e.json.sonuc);
    const liste = (await rpc(admin, "muhasebe:yanHakListe", fA, 2026, 10)).json.sonuc;
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ tur: "MULTİNET", birim: "MAĞAZA", toplamKurus: 600000, indirimKurus: 20000, netKurus: 580000 });
    expect((await rpc(admin, "muhasebe:yanHakListe", fA, 2026, 11)).json.sonuc).toEqual([]);
    expect((await rpc(admin, "muhasebe:yanHakKaydet", { ...g, birim: "YOK" })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "muhasebe:yanHakSil", e.json.sonuc)).durum).toBe(200);
    expect((await rpc(admin, "muhasebe:yanHakListe", fA, 2026, 10)).json.sonuc).toEqual([]);
    const izler = (await sql("SELECT islem FROM denetim_izi WHERE tablo = 'maliyet_yan_hak' ORDER BY id")).map((x: any) => x.islem);
    expect(izler).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
  });

  it("TİCARİ: mağaza + online girişi, toplu yükleme (bulunamayan kod bildirilir), başka firmanın lokasyonu reddedilir; yetki", async () => {
    const lokA = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'M1','Örnek Mağaza') RETURNING id", [fA]))[0].id;
    const lokB = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'M2','Örnek Mağaza B') RETURNING id", [fB]))[0].id;
    const e = await rpc(admin, "muhasebe:ticariKaydet", { firmaId: fA, yil: 2026, ay: 10, lokasyonId: lokA, ciroKurus: 1000000, kotaKurus: 900000, adet: 40 });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    expect((await rpc(admin, "muhasebe:ticariKaydet", { firmaId: fA, yil: 2026, ay: 10, lokasyonId: lokA, ciroKurus: 1100000 })).json.sonuc).toBe(e.json.sonuc);
    expect((await rpc(admin, "muhasebe:ticariKaydet", { firmaId: fA, yil: 2026, ay: 10, lokasyonId: lokB, ciroKurus: 1 })).json.hata).toBe("gecersiz-girdi");
    const t = await rpc(admin, "muhasebe:ticariToplu", fA, 2026, 10, [{ kod: "m1", ciroKurus: 1200000, kotaKurus: 0 }, { kod: "ONLINE", ciroKurus: 300000, kotaKurus: 250000, adet: 5 }, { kod: "YOKKOD", ciroKurus: 1, kotaKurus: 1 }]);
    expect(t.json.sonuc).toEqual({ yazilan: 2, bulunamayan: ["YOKKOD"] });
    const liste = (await rpc(admin, "muhasebe:ticariListe", fA, 2026, 10)).json.sonuc;
    expect(liste).toHaveLength(2);
    expect(liste.find((x: any) => x.kanal === "ONLINE")).toMatchObject({ lokasyonId: null, lokasyonAd: "Online Satış", ciroKurus: 300000, adet: 5 });
    expect(liste.find((x: any) => x.lokasyonKod === "M1")).toMatchObject({ kanal: "MAGAZA", ciroKurus: 1200000 });
    // yetki: görüntüleyici (muhasebe.oku yok) okuyamaz; başka firmanın muhasebecisi yazamaz
    expect((await rpc(goruntuleyici, "muhasebe:ticariListe", fA, 2026, 10)).durum).toBe(403);
    const muh = await kullanici("muh.fb", "MUHASEBE", [fB]);
    expect((await rpc(muh, "muhasebe:ticariKaydet", { firmaId: fA, yil: 2026, ay: 10, ciroKurus: 5 })).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "muhasebe:ticariListe", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "muhasebe:ticariListe", null, 2026, 10)).json.sonuc).toEqual([]);
  });
});
