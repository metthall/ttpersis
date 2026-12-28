/**
 * Multinet ek yüklemeleri, sipariş/fatura, bakiye raporu ve tarife girişi (yalnız sunucu). Bütün kişi, kart ve tutarlar UYDURMADIR.
 */
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { IceKaynak, YanHakTarifeSatiri } from "@bordro/db/tipler";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { yolHesapla } from "../src/rpc/yemek.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe("yol hesabı", () => {
  const t = (x: Partial<YanHakTarifeSatiri>): YanHakTarifeSatiri => ({ id: 1, kalem: "YOL", grup: "", bolge: "ISTANBUL", gecerlilikBas: "2026-01-01", gunlukKurus: 13900, ustSinirKurus: 362800, sabitKurus: null, aciklama: null, ...x });
  it("İstanbul: 25 günde günlük × gün, 26 gün ve üstünde üst sınırın tamamı", () => {
    expect(yolHesapla(t({ tamAyGun: 26 }), 25, "M1")).toBe(347500);
    expect(yolHesapla(t({ tamAyGun: 26 }), 26, "M1")).toBe(362800);      // 26 × 139 = 3.614 olurdu
    expect(yolHesapla(t({}), 26, "M1")).toBe(361400);
    expect(yolHesapla(t({ tamAyGun: 26 }), 30, "M1")).toBe(362800);
  });
  it("İzmir: yalnız kapsamdaki lokasyonlar (yazım farkı önemsiz)", () => {
    const i = t({ bolge: "IZMIR", gunlukKurus: 3500, ustSinirKurus: 90000, kapsam: "Westpark, Novada" });
    expect(yolHesapla(i, 10, "İZMİR WESTPARK")).toBe(35000);
    expect(yolHesapla(i, 10, "Novada Menemen")).toBe(35000);
    expect(yolHesapla(i, 10, "Başka Mağaza")).toBe(0);
    expect(yolHesapla(i, 10, null)).toBe(0);
  });
});

describe.skipIf(!process.env.TT_PG_PASSWORD)("Multinet ek yükleme, sipariş, bakiye raporu, tarife", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", muhasebe = "", goruntule = "", baskaFirma = "";
  let excel: IceKaynak = { dosya: "x.xlsx", sayfalar: ["S"], sayfa: "S", baslikSatiri: 1, basliklar: [], satirlar: [] };
  const isci = { cagir: async () => excel, durdur: () => undefined } as never;
  const sema = `t_mns_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  const p: Record<string, number> = {};
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const tamam = async (kanal: string, ...a: unknown[]) => { const r = await rpc(admin, kanal, ...a); expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200); return r.json.sonuc; };
  const sql = async (q: string, pr: unknown[] = []) => (await havuz.query(q, pr)).rows;
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  const defter = async (k: string) => (await tamam("yemek:defter", fA, 2026)).filter((d: any) => d.personelId === p[k]).map((d: any) => [d.ay, d.kaynak, d.yuklenenKurus]);
  const ek = (x: object) => ({ tur: "EK", personelIdler: [p.PA], gun: null, gunlukKurus: null, tutarKurus: null, aciklama: "", ...x });
  const siparis = (x: object) => ({ id: null, yil: 2026, ay: 11, tur: "ANA", siparisNo: "S-1", siparisTarihi: "2026-12-01", aktifTarihi: "2026-12-02", tutarKurus: 100000, aciklama: "", faturaNo: "", faturaTarihi: null, faturaKurus: null, odenenKurus: null, ...x });

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    for (let i = 0; i < 100; i++) {      // hazır roller sunucu açılırken arka planda kurulur
      if ((await sql("SELECT 1 FROM izin_grubu_izin WHERE grup_id = (SELECT id FROM izin_grubu WHERE kod = 'G_HAZIR_MUHASEBE') AND izin_kod = 'multinet.yukle'")).length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    fA = (await sql("INSERT INTO firma (kod, unvan, kisa_kod) VALUES ('SA','Örnek Firma A A.Ş.','TT') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('SB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [fA]))[0].id;
    const lok = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim, il) VALUES ($1,'M1','Mağaza Bir','MAĞAZA','İstanbul') RETURNING id", [fA]))[0].id;
    for (const [ad, sicil, cikis] of [["PA", "2001", null], ["PB", "2002", null], ["PC", "2003", "2026-10-15"]] as const)
      p[ad] = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no, lokasyon_id) VALUES ($1,$2,$3,'Örnek','2025-01-05',$4,3303000,$5,$6) RETURNING id", [fA, sube, ad, cikis, sicil, lok]))[0].id;
    // Onaylı Kasım: PA 10 gün eski günlük 400 TL ile (bugünkü 423), yol 139 × 10; PB güncel tarifeyle
    for (const [k, yemek] of [["PA", 400000], ["PB", 423000]] as const) {
      await sql("INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, fiili_gun, yemek_kurus, yol_bolge, yol_gun, yol_kurus, toplam_kurus, mahsup_kurus, yuklenecek_kurus, durum) VALUES ($1,$2,2026,11,'MAGAZA',10,$3,'ISTANBUL',10,139000,$4,0,$4,'ONAYLI')", [fA, p[k], yemek, yemek + 139000]);
    }
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    muhasebe = await kullanici("mns.muhasebe", "HAZIR_MUHASEBE", [fA]);
    goruntule = await kullanici("mns.goruntule", "HAZIR_YALNIZ_GORUNTULE", [fA]);
    baskaFirma = await kullanici("mns.baska", "HAZIR_MUHASEBE", [fB]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("FARK: yalnız eksik yüklenene önerir, ikinci kez çoğaltmaz, tarife artınca yalnız yeni farkı ekler", async () => {
    expect(await tamam("yemek:farkOner", fA, 2026, 11)).toEqual({ eklenen: 1, toplamKurus: 23000 });      // PA 10 × (423 − 400)
    expect(await tamam("yemek:farkOner", fA, 2026, 11)).toEqual({ eklenen: 0, toplamKurus: 0 });
    await tamam("yemek:tarifeKaydet", { kalem: "YEMEK", grup: "MAGAZA", bolge: "", gecerlilikBas: "2026-11-01", gunlukKurus: 45000, ustSinirKurus: null, sabitKurus: null, tamAyGun: null, kapsam: "" });
    expect(await tamam("yemek:farkOner", fA, 2026, 11)).toEqual({ eklenen: 2, toplamKurus: 2 * 27000 });      // ikisine de 10 × (450 − 423)
    expect(await tamam("yemek:farkOner", fA, 2026, 10)).toEqual({ eklenen: 0, toplamKurus: 0 });
    expect(await defter("PA")).toEqual([]);      // öneri deftere girmez
  });

  it("ek yükleme: gün × günlük, onay → defter toplamı, kısmi geri alma, onaylı silinmez", async () => {
    expect(await tamam("yemek:ekEkle", fA, 2026, 11, ek({ gun: 2, gunlukKurus: 42300, personelIdler: [p.PA, p.PB, p.PA] }))).toEqual({ eklenen: 2, toplamKurus: 169200 });
    await tamam("yemek:ekEkle", fA, 2026, 11, ek({ tutarKurus: 10000 }));
    const l = (await tamam("yemek:ekler", fA, 2026, 11)).filter((s: any) => s.tur === "EK" && s.personelId === p.PA);
    expect(l.map((s: any) => [s.gun, s.tutarKurus, s.durum]).sort()).toEqual([[2, 84600, "ONERI"], [null, 10000, "ONERI"]].sort());
    const idler = l.map((s: any) => s.id), sabit = l.find((s: any) => s.gun === null).id;
    expect(await tamam("yemek:ekOnayla", fA, idler, true)).toBe(2);
    expect(await defter("PA")).toEqual([[11, "EK", 94600]]);
    expect(await tamam("yemek:ekOnayla", fA, idler, true)).toBe(0);
    expect((await rpc(admin, "yemek:ekSil", fA, [sabit])).json.hata).toBe("onayli");
    expect(await tamam("yemek:ekOnayla", fA, [sabit], false)).toBe(1);
    expect(await defter("PA")).toEqual([[11, "EK", 84600]]);
    expect(await tamam("yemek:ekSil", fA, idler)).toBe(1);      // yalnız öneri olan
    expect(await defter("PA")).toEqual([[11, "EK", 84600]]);
    // maliyete aktarım onaylı ekleri de içerir: 539.000 + 562.000 + 84.600
    await tamam("yemek:maliyeteAktar", fA, 2026, 11);
    expect((await sql("SELECT toplam_kurus::int AS t FROM maliyet_yan_hak WHERE firma_id = $1 AND tur = 'MULTİNET'", [fA]))[0].t).toBe(539000 + 562000 + 84600);
  });

  it("geçersiz ek girdileri ve başka firmanın kişisi reddedilir", async () => {
    for (const x of [ek({}), ek({ tutarKurus: 0 }), ek({ gun: 1 }), ek({ gun: 1, gunlukKurus: 100, tutarKurus: 100 }), ek({ tutarKurus: 100, tur: "YOK" }), ek({ tutarKurus: 100, personelIdler: [] })])
      expect((await rpc(admin, "yemek:ekEkle", fA, 2026, 11, x)).durum, JSON.stringify(x)).toBe(422);
    expect((await rpc(admin, "yemek:ekEkle", fB, 2026, 11, ek({ tutarKurus: 100 }))).durum).toBe(422);
  });

  it("ek yükleme Excel'i: kart yoksa üretilmez; varsa yalnız o türün onaylıları, kişi başına tek satır", async () => {
    expect((await rpc(admin, "yemek:ekExcel", fA, 2026, 11, "EK")).json.hata).toBe("kart-sorunu");
    expect((await rpc(admin, "yemek:ekExcel", fA, 2026, 11, "PRIM")).json.hata).toBe("onayli-yok");
    await tamam("yemek:kartKaydet", fA, p.PA, "0099000000000001");
    await tamam("yemek:ekEkle", fA, 2026, 11, ek({ tutarKurus: 5050 }));
    const yeni = (await tamam("yemek:ekler", fA, 2026, 11)).find((s: any) => s.tutarKurus === 5050);
    await tamam("yemek:ekOnayla", fA, [yeni.id], true);
    const x = await tamam("yemek:ekExcel", fA, 2026, 11, "EK");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(x.veri, "base64") as never);
    const satirlar: unknown[] = []; wb.getWorksheet("KartYukleme")!.eachRow((r) => satirlar.push([r.getCell(1).value, r.getCell(2).value]));
    expect(satirlar).toEqual([["Kart Numarası", "Tutar"], ["0099000000000001", 896.5]]);
    expect(x.dosyaAdi).toBe("01.11.2026 Multinet TT EK.xlsx");
    expect(JSON.stringify(await sql("SELECT yeni FROM denetim_izi WHERE olay = 'MULTINET_EXCEL_INDIR'"))).not.toContain("0099000000000001");
  });

  it("sipariş: ekle, yinelenen no reddi, faturayı güncelle, liste toplamlarıyla dön, sil; denetim izi", async () => {
    const id = await tamam("yemek:siparisKaydet", fA, siparis({ tutarKurus: 1101000 }));
    expect((await rpc(admin, "yemek:siparisKaydet", fA, siparis({}))).json.hata).toBe("zaten-var");
    expect(await tamam("yemek:siparisKaydet", fA, siparis({ id, tutarKurus: 1101000, faturaNo: "F-1", faturaTarihi: "2026-12-05", faturaKurus: 1090000, odenenKurus: 0 }))).toBe(id);
    await tamam("yemek:siparisKaydet", fB, siparis({}));      // aynı no başka firmada olabilir
    const o = await tamam("yemek:siparisler", fA, 2026);
    expect(o.siparisler).toEqual([siparis({ id, tutarKurus: 1101000, faturaNo: "F-1", faturaTarihi: "2026-12-05", faturaKurus: 1090000, odenenKurus: 0 })]);
    expect(o.listeler).toEqual(expect.arrayContaining([{ ay: 11, tur: "ANA", kurus: 1101000 }, { ay: 11, tur: "EK", kurus: 89650 }]));
    expect((await rpc(admin, "yemek:siparisSil", fB, id)).durum).toBe(404);
    expect((await rpc(admin, "yemek:siparisKaydet", fB, siparis({ id, siparisNo: "S-9" }))).durum).toBe(404);
    await tamam("yemek:siparisSil", fA, id);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo = 'multinet_siparis' AND kayit_id = $1 ORDER BY id", [id])).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
  });

  it("bakiye raporu: sicille eşleşir, defterle yan yana, hiçbir şey yazmaz; başlık yoksa anlaşılır hata", async () => {
    const yukle = async () => {
      const wb = new ExcelJS.Workbook(); wb.addWorksheet("S").addRow(["x"]);
      const bayt = Buffer.from(await wb.xlsx.writeBuffer());
      const r = await fetch(`${taban}/api/yukle?amac=multinetBakiye&ad=bakiye.xlsx&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(bayt.length) }, body: new Uint8Array(bayt) });
      expect(r.status, await r.clone().text()).toBe(201);
      return `yukleme:${(await r.json()).id}`;
    };
    excel = { ...excel, basliklar: ["Sicil No", "Ad Soyad", "Bakiye", "Son İşlem"], satirlar: [{ no: 2, h: ["2001", "x", "1.250,75", "01.12.2026"] }, { no: 3, h: [2003, "x", 40, null] }, { no: 4, h: ["9999", "x", 10.5, null] }, { no: 5, h: ["2002", "x", "bozuk", null] }, { no: 6, h: [null, null, null, null] }] };
    const once = await sql("SELECT COUNT(*)::int AS n FROM yemek_bakiye_hareketi");
    const r = await tamam("yemek:bakiyeRaporu", fA, 2026, await yukle());
    expect(r.dosya).toBe("bakiye.xlsx"); expect(r.okunamayan).toBe(1);
    expect(r.satirlar.map((s: any) => [s.sicilNo, s.ad, s.ayrildi, s.bakiyeKurus, s.yuklenenKurus])).toEqual([["2001", "PA Örnek", false, 125075, 89650], ["2003", "PC Örnek", true, 4000, 0], ["9999", null, false, 1050, 0]]);
    expect(await sql("SELECT COUNT(*)::int AS n FROM yemek_bakiye_hareketi")).toEqual(once);
    excel = { ...excel, basliklar: ["Kart", "Tutar"] };
    expect((await rpc(admin, "yemek:bakiyeRaporu", fA, 2026, await yukle())).json.hata).toBe("sutun-yok");
  });

  it("tarife: aynı ay düzeltilir, geçersiz birleşim reddedilir, onaylı yükleme değişmez", async () => {
    const t = { kalem: "YOL", grup: "", bolge: "BURSA", gecerlilikBas: "2027-01-01", gunlukKurus: 4500, ustSinirKurus: 110000, sabitKurus: null, tamAyGun: null, kapsam: "" };
    await tamam("yemek:tarifeKaydet", t); await tamam("yemek:tarifeKaydet", { ...t, gunlukKurus: 4600 });
    expect((await tamam("yemek:tarife")).filter((x: any) => x.bolge === "BURSA").map((x: any) => [x.gecerlilikBas, x.gunlukKurus])).toEqual([["2027-01-01", 4600], ["2026-01-01", 3900]]);
    for (const x of [{ ...t, bolge: "" }, { ...t, grup: "MAGAZA" }, { ...t, gecerlilikBas: "2027-01-15" }, { ...t, gunlukKurus: 0 }]) expect((await rpc(admin, "yemek:tarifeKaydet", x)).durum).toBe(422);
    expect((await sql("SELECT toplam_kurus::int AS t FROM yemek_yukleme WHERE personel_id = $1", [p.PA]))[0].t).toBe(539000);
    expect((await rpc(muhasebe, "yemek:tarifeKaydet", t)).durum).toBe(403);      // yalnız tüm firmalara yetkili
  });

  it("yetki ve firma kapsamı", async () => {
    const hepsi: Array<[string, ...unknown[]]> = [["yemek:ekler", fA, 2026, 11], ["yemek:ekEkle", fA, 2026, 11, ek({ tutarKurus: 1 })], ["yemek:ekSil", fA, [1]], ["yemek:ekOnayla", fA, [1], true], ["yemek:farkOner", fA, 2026, 11], ["yemek:ekExcel", fA, 2026, 11, "EK"],
      ["yemek:siparisler", fA, 2026], ["yemek:siparisKaydet", fA, siparis({ siparisNo: "S-3" })], ["yemek:siparisSil", fA, 1], ["yemek:bakiyeRaporu", fA, 2026, "yukleme:1"]];
    for (const [k, ...a] of hepsi) expect((await rpc(baskaFirma, k, ...a)).durum, k).toBe(403);
    for (const [k, ...a] of hepsi.filter(([x]) => /Ekle|Sil|Onayla|Oner|Kaydet|Excel/.test(x))) expect((await rpc(goruntule, k, ...a)).durum, k).toBe(403);
    expect((await rpc(muhasebe, "yemek:ekler", fA, 2026, 11)).durum).toBe(200);
  });
});
