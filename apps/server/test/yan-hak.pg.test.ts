import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yan Haklar — gerçek PostgreSQL (uydurma veri)", () => {
  let excel: { basliklar: string[]; satirlar: unknown[][] } = { basliklar: [], satirlar: [] };
  const isci = { cagir: async () => ({ dosya: "", sayfalar: ["Liste"], sayfa: "Liste", baslikSatiri: 1, basliklar: excel.basliklar, satirlar: excel.satirlar.map((h, i) => ({ no: i + 2, h })) }), durdur: () => undefined } as never;
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", ikX = "", muhX = "";
  const sema = `t_yanhak_${Date.now().toString(36)}`;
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
    durdur = async () => { await s.durdur(); };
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
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    ikX = await kullanici("yanhak.goruntule", "GORUNTULEYICI", [fX]);
    muhX = await kullanici("yanhak.muh", "MUHASEBE", [fX]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });
  const ay = (kim: string, a = 11) => tamam(kim, "yanhak:ay", 2026, a);
  let arac = 0, zimmet = 0, yol = 0;

  it("varlık ve zimmet: tekrar ve çakışma reddedilir, firma kapsamı zorlanır, denetim izi yazılır", async () => {
    arac = await tamam(admin, "yanhak:kaydet", "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "34 abc  01", aylik_kurus: 2_000_000, limit_kurus: 500_000, baslangic: "2026-01-01" });
    expect((await sql("SELECT kod FROM yanhak_varlik WHERE id = $1", [arac]))[0].kod).toBe("34 ABC 01");
    await hata(admin, "yanhak:kaydet", 409, "varlik", null, { firma_id: fY, tur: "ARAÇ", kod: "34 ABC 01", baslangic: "2026-01-01" });
    await hata(admin, "yanhak:kaydet", 422, "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "34 X 1", baslangic: "2026-02-30" });
    await hata(admin, "yanhak:kaydet", 422, "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "34 X 1", baslangic: "2026-01-01", bilinmeyen: 1 });
    await hata(ikX, "yanhak:kaydet", 403, "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "34 X 1", baslangic: "2026-01-01" });
    await hata(muhX, "yanhak:kaydet", 403, "varlik", null, { firma_id: fY, tur: "ARAÇ", kod: "34 X 1", baslangic: "2026-01-01" });
    zimmet = await tamam(admin, "yanhak:kaydet", "zimmet", null, { varlik_id: arac, personel_id: pAyr, baslangic: "2026-01-01" });
    expect((await hata(admin, "yanhak:kaydet", 409, "zimmet", null, { varlik_id: arac, personel_id: pA, baslangic: "2026-11-15" })).mesaj).toMatch(/Ayrılan D/);
    await hata(muhX, "yanhak:kaydet", 404, "zimmet", null, { varlik_id: arac, personel_id: pY, baslangic: "2026-12-01" });
    expect((await sql("SELECT count(*)::int AS n FROM denetim_izi WHERE tablo LIKE 'yanhak_%'"))[0].n).toBe(2);
  });

  it("gider, limit aşımı, ceza ve ayrılanda açık kalan; çıkışta kapatma", async () => {
    for (const [tarih, tur, tutar_kurus] of [["2026-11-05", "YAKIT", 600_000], ["2026-11-06", "CEZA", 100_000], ["2026-11-07", "HGS", 5_000]] as const) await tamam(admin, "yanhak:kaydet", "gider", null, { varlik_id: arac, tarih, tur, tutar_kurus });
    await hata(admin, "yanhak:kaydet", 409, "gider", null, { varlik_id: arac, tarih: "2026-11-05", tur: "YAKIT", tutar_kurus: 600_000 });
    await hata(admin, "yanhak:sil", 409, "varlik", arac);
    await hata(ikX, "yanhak:ay", 403, 2026, 11);
    const v = await ay(muhX);
    const t = (tur: string) => v.satirlar.filter((s: any) => s.tur === tur).reduce((x: number, s: any) => x + s.kurus, 0);
    expect([t("ARAÇ"), t("YAKIT")]).toEqual([2_105_000, 600_000]);
    expect(v.yansitmalar.map((y: any) => [y.personelId, y.kurus])).toEqual(expect.arrayContaining([[pAyr, 100_000], [pAyr, 100_000]]));
    expect(v.acikKalanlar).toMatchObject([{ tablo: "zimmet", id: zimmet, cikis: "2026-11-10" }]);
    expect(await tamam(muhX, "yanhak:kapat", [{ tablo: "zimmet", id: zimmet }])).toBe(1);
    expect((await ay(admin)).acikKalanlar).toEqual([]);
    expect((await ay(admin)).zimmetler[0].bitis).toBe("2026-11-10");
    await tamam(admin, "yanhak:kaydet", "zimmet", null, { varlik_id: arac, personel_id: pA, baslangic: "2026-11-15" });
  });

  it("haklar: nakit yol bordroya önerilir, sağlık ve araç maliyete aktarılır; ikinci aktarım çoğaltmaz, elle girilene dokunmaz", async () => {
    yol = await tamam(admin, "yanhak:kaydet", "hak", null, { personel_id: pA, tur: "YOL", sekil: "AYLIK", tutar_kurus: 300_000, odeme: "NAKİT", baslangic: "2026-01-01" });
    await tamam(admin, "yanhak:kaydet", "hak", null, { personel_id: pA, tur: "SAĞLIK", plan: "TSS", sekil: "YILLIK", tutar_kurus: 1_200_000, calisan_kurus: 120_000, baslangic: "2026-01-01" });
    await tamam(admin, "yanhak:kaydet", "hak", null, { personel_id: pY, tur: "YOL", sekil: "GÜNLÜK", tutar_kurus: 10_000, baslangic: "2026-01-01" });
    await hata(admin, "yanhak:kaydet", 422, "hak", null, { personel_id: pA, tur: "SAĞLIK", sekil: "AYLIK", tutar_kurus: 1, odeme: "NAKİT", baslangic: "2026-02-01" });
    await sql("INSERT INTO maliyet_yan_hak (firma_id, yil, ay, tur, birim, toplam_kurus, indirim_kurus, aciklama) VALUES ($1, 2026, 11, 'YAKIT', 'DİĞER', 777, 0, 'elle')", [fX]);
    const r = await tamam(admin, "yanhak:maliyeteAktar", 2026, 11);
    expect(r.yazilan).toBe(2);
    expect(r.atlanan.join(" ")).toMatch(/UY.*puantaj/);
    expect(r.atlanan.join(" ")).toMatch(/UX YAKIT.*elle/);
    expect((await sql("SELECT tur, toplam_kurus::int AS t FROM maliyet_yan_hak ORDER BY tur")).map((x) => [x.tur, x.t])).toEqual(expect.arrayContaining([["YAKIT", 777], ["ARAÇ", 2_105_000], ["ÖZEL SAĞLIK", 90_000]]));
    expect((await tamam(admin, "yanhak:maliyeteAktar", 2026, 11)).yazilan).toBe(0);
    await hata(ikX, "yanhak:bordroyaOner", 403, 2026, 11);
    expect((await tamam(admin, "yanhak:bordroyaOner", 2026, 11)).onerilen).toBe(1);
    const o = () => sql("SELECT kalem, net_kurus::int AS k, durum FROM modul_onerisi WHERE kaynak_modul = 'yanhak' AND durum IN ('onerildi','onaylandi') ORDER BY id");
    expect(await o()).toEqual([{ kalem: "YOL ÜCRETİ", k: 300_000, durum: "onerildi" }]);
    // Tutar değişirse eski öneri yerine yenisi geçer; hak kalkınca öneri geri çekilir
    await tamam(admin, "yanhak:kaydet", "hak", yol, { personel_id: pA, tur: "YOL", sekil: "AYLIK", tutar_kurus: 350_000, odeme: "NAKİT", baslangic: "2026-01-01" });
    await tamam(admin, "yanhak:bordroyaOner", 2026, 11);
    expect(await o()).toEqual([{ kalem: "YOL ÜCRETİ", k: 350_000, durum: "onerildi" }]);
    // Onaylanmış öneri aynı tutarla yeniden gitmez; hak kalkarsa 0 önerilir
    await sql("UPDATE modul_onerisi SET durum = 'onaylandi' WHERE kaynak_modul = 'yanhak' AND durum = 'onerildi'");
    expect((await tamam(admin, "yanhak:bordroyaOner", 2026, 11)).onerilen).toBe(0);
    await tamam(admin, "yanhak:sil", "hak", yol);
    expect((await tamam(admin, "yanhak:bordroyaOner", 2026, 11)).onerilen).toBe(1);
    expect((await o()).filter((x) => x.durum === "onerildi")).toEqual([{ kalem: "YOL ÜCRETİ", k: 0, durum: "onerildi" }]);
    // Kilitli ay atlanır
    await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1, 2026, 11, 'KİLİTLİ') ON CONFLICT (sube_id, yil, ay, puantaj_no) DO UPDATE SET durum = 'KİLİTLİ'", [sX]);
    expect((await tamam(admin, "yanhak:bordroyaOner", 2026, 11)).atlanan.join()).toMatch(/UX: bordro kilitli/);
  });

  it("destek: kıdem ve firma süzgeciyle doldurma, teslim, başka firmanın kişisi", async () => {
    const d = await tamam(admin, "yanhak:kaydet", "destek", null, { firma_id: null, tur: "HEDİYE", ad: "Yılbaşı", tarih: "2026-12-20", birim_kurus: 250_000, kidem_ay: 6, odeme: "ÇEK / AYNİ" });
    await hata(muhX, "yanhak:kaydet", 403, "destek", null, { firma_id: null, tur: "HEDİYE", ad: "X", tarih: "2026-12-20", birim_kurus: 1 });
    expect(await tamam(muhX, "yanhak:destekDoldur", d)).toBe(1);
    expect(await tamam(admin, "yanhak:destekDoldur", d)).toBe(1);
    expect(await tamam(admin, "yanhak:destekDoldur", d)).toBe(0);
    const k = (await ay(admin, 12)).destekKisileri;
    expect(k.map((x: any) => x.personel_id).sort()).toEqual([pA, pY].sort());
    expect(await tamam(muhX, "yanhak:destekTeslim", d, k.map((x: any) => x.id), "2026-12-21")).toBe(1);
    expect((await ay(muhX, 12)).destekKisileri).toHaveLength(1);
    await hata(admin, "yanhak:kaydet", 422, "destek", null, { firma_id: fX, tur: "ÖZEL GÜN", ad: "Doğum", tarih: "2026-12-20", birim_kurus: 1, odeme: "NAKİT" });
  });

  it("kurallar: kıdemi dolan ve hakkı olmayan listelenir; kuralı yalnız bütün firmalara yetkili değiştirir", async () => {
    await hata(muhX, "yanhak:kaydet", 403, "kural", null, { tur: "GSM", baslangic: "2020-01-01" });
    await tamam(admin, "yanhak:kaydet", "kural", null, { tur: "SAĞLIK", gorev: "kasiyer", kidem_ay: 60, baslangic: "2020-01-01" });
    expect((await ay(admin, 12)).eksikler.map((e: any) => e.personelId)).toEqual([pY]);
    expect(pB).toBeGreaterThan(0);
  });
  it("aynı ayda çakışan ikinci nakit hak reddedilir; ay ortasında değişen nakit hak kişi bazında atlanır", async () => {
    const hak = (ek: object) => ({ personel_id: pY, tur: "LOJMAN", sekil: "AYLIK", tutar_kurus: 400_000, odeme: "NAKİT", baslangic: "2026-01-01", ...ek });
    const ilk = await tamam(admin, "yanhak:kaydet", "hak", null, hak({}));
    await hata(admin, "yanhak:kaydet", 409, "hak", null, hak({ plan: "Yeni", baslangic: "2026-10-16", tutar_kurus: 500_000 }));
    await tamam(admin, "yanhak:kaydet", "hak", ilk, hak({ bitis: "2026-10-15" }));
    await tamam(admin, "yanhak:kaydet", "hak", null, hak({ plan: "Yeni", baslangic: "2026-10-16", tutar_kurus: 500_000 }));
    expect((await tamam(admin, "yanhak:bordroyaOner", 2026, 10)).atlanan.join()).toMatch(/UY: 1 kişi önerilmedi/);
    expect(await sql("SELECT 1 FROM modul_onerisi WHERE kaynak_modul = 'yanhak' AND personel_id = $1 AND ay = 10 AND durum = 'onerildi'", [pY])).toEqual([]);
  });

  it("Excel: ön izleme yazmaz; hatalı satır ötekini bozmaz; ikinci yükleme aynıdır; boş ya da eksik sütun dolu alanı silmez", async () => {
    const yukle = async () => {
      const wb = new ExcelJS.Workbook(); wb.addWorksheet("S").addRow(["x"]);
      const r = await fetch(`${taban}/api/yukle?amac=yanhak&ad=liste.xlsx`, { method: "POST", headers: { authorization: `Bearer ${admin}` }, body: new Uint8Array(await wb.xlsx.writeBuffer()) });
      const j = await r.json() as { id: string };
      expect(r.status, JSON.stringify(j)).toBeLessThan(300);
      return tamam(admin, "yanhak:excelOku", "varlik", `yukleme:${j.id}`);
    };
    const uygula = async () => tamam(admin, "yanhak:excelUygula", "varlik", (await yukle()).anahtar);
    const oku = async () => (await sql("SELECT ad, aylik_kurus::int AS aylik, limit_kurus::int AS limit FROM yanhak_varlik WHERE kod = '34 ORN 99'"))[0];
    const durum = (r: any) => r.satirlar.map((s: any) => s.durum);
    excel = { basliklar: ["Firma kodu", "Tür", "Plaka / hat no", "Model / tarife", "Aylık sabit gider", "Aylık limit", "Başlangıç"], satirlar: [["UX", "ARAÇ", "34 ORN 99", "Model A", 25_000, 5_000, "01.01.2026"], ["YOK", "ARAÇ", "34 ORN 98", null, null, null, "01.01.2026"]] };
    expect(durum(await yukle())).toEqual(["YENİ", "HATA"]);
    expect(await oku()).toBeUndefined();
    expect(durum(await uygula())).toEqual(["YENİ", "HATA"]);
    expect(await oku()).toEqual({ ad: "Model A", aylik: 2_500_000, limit: 500_000 });
    expect(durum(await uygula())).toEqual(["AYNI", "HATA"]);
    excel = { basliklar: ["Firma kodu", "Tür", "Plaka / hat no", "Aylık sabit gider", "Başlangıç", "Aylık limit"], satirlar: [["UX", "ARAÇ", "34 ORN 99", 26_000, "01.01.2026", null]] };
    const r = await uygula();
    expect([durum(r), r.satirlar[0].degisen]).toEqual([["DEĞİŞİR"], expect.stringContaining("Aylık sabit gider")]);
    expect(await oku()).toEqual({ ad: "Model A", aylik: 2_600_000, limit: 500_000 });
  });
  it("araç firma değiştirince geçmiş eski firmada kalır: firma değişmez, eski kayıt biter, yenisi açılır; Excel gideri tarihine göre yazar", async () => {
    const v = (ek: object) => ({ firma_id: fX, tur: "ARAÇ", kod: "34 ORN 50", baslangic: "2026-01-01", ...ek });
    const eski = await tamam(admin, "yanhak:kaydet", "varlik", null, v({}));
    await tamam(admin, "yanhak:kaydet", "gider", null, { varlik_id: eski, tarih: "2026-05-05", tur: "YAKIT", tutar_kurus: 1_000 });
    await hata(admin, "yanhak:kaydet", 409, "varlik", eski, v({ firma_id: fY }));
    await hata(admin, "yanhak:kaydet", 409, "varlik", null, v({ firma_id: fY, baslangic: "2026-06-01" }));
    await tamam(admin, "yanhak:kaydet", "varlik", eski, v({ bitis: "2026-05-31" }));
    const yeni = await tamam(admin, "yanhak:kaydet", "varlik", null, v({ firma_id: fY, baslangic: "2026-06-01" }));
    await hata(admin, "yanhak:kaydet", 409, "varlik", eski, v({ bitis: "2026-06-01" }));
    excel = { basliklar: ["Plaka / hat no", "Tarih", "Gider türü", "Tutar"], satirlar: [["34 ORN 50", "10.05.2026", "HGS", 10], ["34 ORN 50", "10.06.2026", "HGS", 20], ["34 ORN 50", "10.12.2025", "HGS", 30]] };
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("S").addRow(["x"]);
    const y = await (await fetch(`${taban}/api/yukle?amac=yanhak&ad=g.xlsx`, { method: "POST", headers: { authorization: `Bearer ${admin}` }, body: new Uint8Array(await wb.xlsx.writeBuffer()) })).json() as { id: string };
    const r = await tamam(admin, "yanhak:excelUygula", "gider", (await tamam(admin, "yanhak:excelOku", "gider", `yukleme:${y.id}`)).anahtar);
    expect(r.satirlar.map((x: any) => x.durum)).toEqual(["YENİ", "YENİ", "HATA"]);
    expect((await sql("SELECT varlik_id::int AS v FROM yanhak_gider WHERE tur = 'HGS' AND varlik_id = ANY($1::bigint[]) ORDER BY tarih", [[eski, yeni]])).map((x) => x.v)).toEqual([eski, yeni]);
  });

  it("veritabanı kısıtına takılan girdi 500 değil anlaşılır hata verir", async () => {
    await hata(admin, "yanhak:kaydet", 422, "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "X".repeat(45), baslangic: "2026-01-01" });
    await hata(admin, "yanhak:kaydet", 422, "varlik", null, { firma_id: fX, tur: "ARAÇ", kod: "34 ORN 51", baslangic: "0000-01-01" });
    const g = (belge_no: string) => ({ varlik_id: arac, tarih: "2026-08-01", tur: "HGS", tutar_kurus: 500, belge_no });
    await tamam(admin, "yanhak:kaydet", "gider", null, g("1"));
    const iki = await tamam(admin, "yanhak:kaydet", "gider", null, g("2"));
    await hata(admin, "yanhak:kaydet", 409, "gider", iki, g("1"));
    await tamam(admin, "yanhak:bordroyaOner", 2015, 1);
  });
});
