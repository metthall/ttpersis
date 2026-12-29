import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("İş analizi — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_isa_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0;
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
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('IX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('IY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("isa.goruntule", "GORUNTULEYICI", [fY]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  let g1 = 0, g2 = 0, b1 = 0, madde = 0;
  it("süreç/thread/pipeline kodları, gölge iş ve rapor (uydurma veri)", async () => {
    const d = await tamam(admin, "org:birimKaydet", { firmaId: fX, kisaltma: "LD", ad: "Lojistik" });
    b1 = await tamam(admin, "org:birimKaydet", { firmaId: fX, ustId: d, kisaltma: "TT", ad: "Tedarik" });
    g1 = await tamam(admin, "org:gorevKaydet", { birimId: b1, kisaltma: "MK", ad: "Görev A" });
    g2 = await tamam(admin, "org:gorevKaydet", { birimId: d, kisaltma: "ST", ad: "Görev B" });
    const t = await tamam(admin, "org:tanimKaydet", { gorevId: g1, hazirlayan: "Hazırlayan A", maddeler: [{ tur: "GOREV", metin: "Sipariş hazırlama" }] });
    madde = (await sql("SELECT id FROM org_gorev_madde WHERE tanim_id = $1", [t]))[0].id;
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, org_gorev_id) VALUES ($1,$2,'Personel A','X','2025-01-01',$3)", [fX, sX, g1]);
    const s1 = await tamam(admin, "isa:surecKaydet", { birimId: b1, ad: "Sipariş hazırlama" }); // birim altında → departman kısaltması
    const s2 = await tamam(admin, "isa:surecKaydet", { birimId: d, ad: "Sevkiyat" });
    expect((await sql("SELECT kod FROM isa_surec ORDER BY id")).map((r: any) => r.kod)).toEqual(["P-LD-01", "P-LD-02"]);
    const th1 = await tamam(admin, "isa:threadKaydet", { surecId: s1, gorevId: g1, maddeId: madde, ad: "Toplama", ciktiBirimi: "Sipariş", stdDk: 6, aylikHacim: 1500, sinif: "KD", otomasyon: "DUSUK" });
    const th2 = await tamam(admin, "isa:threadKaydet", { surecId: s1, gorevId: g1, ad: "Kontrol", ciktiBirimi: "Sipariş", stdDk: 3, aylikHacim: 1000, sinif: "KDS", otomasyon: "YUKSEK" });
    expect((await sql("SELECT kod FROM isa_thread ORDER BY id")).map((r: any) => r.kod)).toEqual(["P-LD-01-T01", "P-LD-01-T02"]);
    await hata(admin, "isa:threadKaydet", 422, { surecId: s1, gorevId: g2, maddeId: madde, ad: "Yanlış madde", ciktiBirimi: "x", stdDk: 1, aylikHacim: 1, sinif: "KD", otomasyon: "DUSUK" }); // madde başka göreve ait
    await hata(admin, "isa:threadKaydet", 422, { surecId: s1, gorevId: g1, ad: "Eksi", ciktiBirimi: "x", stdDk: -1, aylikHacim: 1, sinif: "KD", otomasyon: "DUSUK" });
    const o = await tamam(admin, "isa:ozet", fX);
    expect(o.threadler.map((x: any) => [x.kod, x.saat, x.golge])).toEqual([["P-LD-01-T01", 150, false], ["P-LD-01-T02", 50, true]]);
    const r = await tamam(admin, "isa:rapor", fX, {});
    expect(r.ozet).toMatchObject({ thread: 2, saat: 200, golgeSayi: 1, golgeSaat: 50, kdsSaat: 50 });
    expect(r.gorevler).toHaveLength(1);
    expect(r.gorevler[0]).toMatchObject({ kod: "LD-MK", kisi: 1, saat: 200 });
    expect(r.gorevler[0].doluluk).toBeCloseTo(200 / 150);
    expect((await tamam(admin, "isa:rapor", fX, { surecId: s2 })).ozet.thread).toBe(0);
    expect((await tamam(admin, "isa:rapor", fX, { kapasite: 200 })).gorevler[0].doluluk).toBeCloseTo(1);
    // pipeline
    const pl = await tamam(admin, "isa:pipelineKaydet", { firmaId: fX, ad: "Siparişten sevkiyata", baslangicTetigi: "Sipariş", bitisCiktisi: "Teslim" });
    await tamam(admin, "isa:adimKaydet", pl, [{ etiket: "Toplama", threadId: th1, birimId: b1, beklemeSaat: 0 }, { etiket: "Sevk", birimId: d, beklemeSaat: 12 }]);
    const p = (await tamam(admin, "isa:ozet", fX)).pipelineler[0];
    expect(p.kod).toBe("PL01");
    expect(p.hesap).toMatchObject({ adimSayisi: 2, devirSayisi: 1, toplamBeklemeSaat: 12 });
    await hata(admin, "isa:threadSil", 409, th1); // pipeline adımında
    await tamam(admin, "isa:threadSil", th2);
    await hata(admin, "isa:surecSil", 409, s1);
    await tamam(admin, "isa:surecSil", s2);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo = 'isa_thread' ORDER BY id")).map((x: any) => x.islem)).toEqual(["EKLE", "EKLE", "SİL"]);
  });

  it("yetki ve firma kapsamı", async () => {
    await hata(goruntuleyici, "isa:surecKaydet", 403, { birimId: b1, ad: "Yetkisiz" });
    await hata(goruntuleyici, "isa:ozet", 404, fX);
    await hata(goruntuleyici, "isa:adimKaydet", 403, 1, []);
    expect((await tamam(goruntuleyici, "isa:ozet", fY)).surecler).toEqual([]);
    await hata(admin, "isa:surecKaydet", 422, { birimId: b1, ad: "Başka firma görevi", sahipGorevId: (await sql("SELECT id FROM org_gorev LIMIT 1"))[0].id + 999 });
  });

  it("grup geneli (firma bağımsız) süreç, thread, pipeline ve çok firmalı doluluk raporu", async () => {
    const sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const dG = await tamam(admin, "org:birimKaydet", { firmaId: null, kisaltma: "SP", ad: "Satış" });
    const gG = await tamam(admin, "org:gorevKaydet", { birimId: dG, kisaltma: "ST", ad: "Satış Görevlisi", seviye: "OPERASYON" });
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, org_gorev_id) VALUES ($1,$2,'Personel G1','X','2025-01-01',$3)", [fX, sX, gG]);
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, org_gorev_id) VALUES ($1,$2,'Personel G2','Y','2025-01-01',$3)", [fY, sY, gG]);
    const sr = await tamam(admin, "isa:surecKaydet", { birimId: dG, ad: "Grup Satış Süreci" });
    const th = await tamam(admin, "isa:threadKaydet", { surecId: sr, gorevId: gG, ad: "Müşteri Karşılama", ciktiBirimi: "fiş", stdDk: 10, aylikHacim: 1800, sinif: "KD", otomasyon: "DUSUK" });
    const pl = await tamam(admin, "isa:pipelineKaydet", { firmaId: null, ad: "Grup Akışı", baslangicTetigi: "Giriş", bitisCiktisi: "Satış" });
    await tamam(admin, "isa:adimKaydet", pl, [{ etiket: "Satış", threadId: th, birimId: dG, beklemeSaat: 0 }]);
    const ozet = await tamam(goruntuleyici, "isa:ozet", null);
    expect(ozet.surecler.map((x: any) => x.kod)).toEqual(["P-SP-01"]);
    expect(ozet.pipelineler.map((x: any) => x.kod)).toEqual(["PL01"]);
    const rapor = await tamam(admin, "isa:rapor", null, { kapasite: 150 });
    expect(rapor.gorevler[0]).toMatchObject({ kod: "SP-ST", kisi: 2, saat: 300 });
    expect(rapor.gorevler[0].doluluk).toBeCloseTo(1);
    const raporKisiti = await tamam(goruntuleyici, "isa:rapor", null, { kapasite: 150 });
    expect(raporKisiti.gorevler[0]).toMatchObject({ kod: "SP-ST", kisi: 1, saat: 300 });
  });
});
