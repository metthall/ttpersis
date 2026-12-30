/** Veri Kaynakları (göç 0040): klasör adı ve desen kuralları, CSV çözme, tarama, dosya açma, izin ve firma kapsamı, kök dışına çıkamama. Veriler UYDURMADIR. */
import { createServer, type Server } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, utimesSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { hataMetni, jsonDizisi, parolaAdresi, sheetsAdresi } from "../src/kaynak/baglayici.js";
import { agPaylasimi, klasorCoz, tamYol } from "../src/kaynak/klasor.js";
import { bekleyenleriCek, kaynakIscisi } from "../src/kaynak/motor.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { csvCoz, desenUyar, klasorTemizle } from "../src/rpc/veri-kaynagi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { venvPython } from "../src/cikti/isci.js";
import { rolIzinleri } from "./yetki-yardimci.js";

const DEPO = fileURLToPath(new URL("../../..", import.meta.url));
envYukle(DEPO);
const PAROLA = "Sifre-Deneme-4471";

describe("saf kurallar", () => {
  it("klasör adı kökün altında kalır", () => {
    expect([klasorTemizle("PDKS"), klasorTemizle(" PDKS \\ Kasım 2026 ")]).toEqual(["PDKS", "PDKS/Kasım 2026"]);
    for (const k of ["..", "PDKS/../..", "/etc", "C:\\Veri", "\\\\sunucu\\pay", "a//b", "a/b/c/d/e", "NUL", "con.txt", ".gizli", "a.", ""]) expect(() => klasorTemizle(k), k).toThrow(/Klasör adı/);
  });
  it("tam yol ve ağ paylaşımı (Windows)", () => {
    expect(["D:\\Raporlar\\Kasım (son)", "d:/Raporlar/", "D:", "\"C:\\Veri\"", "\\\\ofis-pc\\Ortak\\PDKS\\", "//10.0.0.5/ortak", "PDKS"].map((k) => klasorCoz(k, true)))
      .toEqual(["D:\\Raporlar\\Kasım (son)", "D:\\Raporlar", "D:\\", "C:\\Veri", "\\\\ofis-pc\\Ortak\\PDKS", "\\\\10.0.0.5\\ortak", "PDKS"]);
    for (const k of ["D:\\a\\..\\b", "D:\\a:gizli", "\\\\ofis-pc", "\\\\ofis-pc\\C$", "\\\\?\\C:\\x", "\\\\.\\C:\\x", "D:\\NUL", "\\tek", "D:goreli"]) expect(() => klasorCoz(k, true), k).toThrow();
    expect([tamYol("PDKS", true), agPaylasimi("\\\\ofis-pc\\Ortak\\PDKS"), agPaylasimi("D:\\x")]).toEqual([false, "\\\\ofis-pc\\Ortak", null]);
  });
  it("ağ parolası yalnız yazıldığı paylaşıma gider", () => {
    const a = (k: string, u: string | null = "ayse") => parolaAdresi("KLASOR", { kullanici: u }, k);
    expect(a("\\\\pc\\ortak\\x")).toBe(a("\\\\PC\\Ortak"));
    expect(a("\\\\pc2\\ortak")).not.toBe(a("\\\\pc\\ortak"));
    expect([a("D:\\x"), a("\\\\pc\\ortak", null)]).toEqual(["", ""]);
  });
  it("desen", () => {
    expect([desenUyar("*", "a.xlsx"), desenUyar("PUANTAJ*.xlsx", "puantaj Kasım.XLSX"), desenUyar("İZİN?.csv", "izin1.csv"), desenUyar("*kasım*", "2026 Kasım son.xlsx")]).toEqual([true, true, true, true]);
    expect([desenUyar("puantaj*.xlsx", "izin.xlsx"), desenUyar("a?.csv", "a.csv"), desenUyar("*.xlsx", "a.xlsx.exe")]).toEqual([false, false, false]);
    expect(desenUyar("*a".repeat(50) + "b", "a".repeat(200))).toBe(false);
  });
  it("CSV: ayraç, tırnak, Türkçe karakter, baştaki sıfır", () => {
    expect(csvCoz(Buffer.from('\ufeffSicil;Ad;Not\r\n0012;"Şule ""A""; B";"iki\nsatır"\r\n;;\r\n'))).toEqual([["Sicil", "Ad", "Not"], ["0012", 'Şule "A"; B', "iki\nsatır"]]);
    expect(csvCoz(Buffer.from([0x41, 0x64, 0x2c, 0x42, 0x0a, 0xde, 0xfd, 0x2c, 0x31]))).toEqual([["Ad", "B"], ["Şı", "1"]]);
  });
});

describe("bağlayıcı kuralları", () => {
  it("JSON içinde dizi bulunur", () => {
    expect(jsonDizisi({ data: [1] })).toEqual([1]);
    expect(jsonDizisi({ a: { b: [{ c: [7] }] } }, "a.b[0].c")).toEqual([7]);
    expect(() => jsonDizisi({ a: 1 }, "constructor.name")).toThrow(/bulunamadı/);
  });
  it("Google Sheets adresi", () => {
    const url = "https://docs.google.com/spreadsheets/d/abcdefghijkl/edit#gid=42";
    expect(sheetsAdresi({ url })).toBe("https://docs.google.com/spreadsheets/d/abcdefghijkl/export?format=csv&gid=42");
    expect(sheetsAdresi({ url, sayfaAdi: "Kasım 2026" })).toContain("sheet=Kas%C4%B1m%202026");
  });
  it("hata metninde parola görünmez", () => expect(hataMetni(new Error("giriş: gizli123 olmadı"), "gizli123")).toBe("giriş: ••• olmadı"));
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("veri kaynakları", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", okur = "", isler = "", baska = "", yetkisiz = "", kok = "", dis = "";
  const sema = `t_vk_${Date.now().toString(36)}`, eskiKok = process.env.TT_VERI_KLASOR;
  let fA = 0, fB = 0, api: Server | undefined;
  const istek = async (yontem: string, yol: string, bearer?: string, govde?: unknown) => fetch(`${taban}${yol}`, { method: yontem, headers: { ...(govde === undefined ? {} : { "content-type": "application/json" }), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) });
  const http = async (...a: Parameters<typeof istek>) => { const r = await istek(...a), m = await r.text(); return { durum: r.status, json: m ? JSON.parse(m) : null }; };
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const liste = async (b = admin) => { const r = await rpc(b, "vk:liste"); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc; };
  const kaynak = async (id: number, b = admin) => (await liste(b)).kaynaklar.find((k: any) => k.id === id);
  const koy = (yol: string, icerik: string | Buffer, once = 60) => { const y = join(kok, yol); writeFileSync(y, icerik); const t = new Date(Date.now() - once * 1000); utimesSync(y, t, t); };
  const tanim = (ek = {}) => ({ ad: "Aylık PDKS", hedef: "excel", klasor: "PDKS", desen: "*", firmaId: null, aciklama: null, aktif: true, ...ek });
  const ekle = async (ek = {}) => { const r = await rpc(admin, "vk:kaydet", tanim(ek)); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc as number; };
  async function kullanici(ad: string, rol: string, izinler: string[], firmalar: number[]): Promise<string> {
    await havuz.query("INSERT INTO rol (kod, ad) VALUES ($1, $1) ON CONFLICT DO NOTHING", [rol]);
    await rolIzinleri(havuz, rol, izinler);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    kok = mkdtempSync(join(tmpdir(), "vk-")); dis = mkdtempSync(join(tmpdir(), "vkdis-"));
    process.env.TT_VERI_KLASOR = kok; process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(dis, "anahtar");
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const ayar = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar, isci: { cagir: async () => ({}), durdur: () => undefined } as never });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const firma = async (kod: string) => Number((await havuz.query("INSERT INTO firma (kod, unvan) VALUES ($1, 'Örnek ' || $1) RETURNING id", [kod])).rows[0].id);
    fA = await firma("KA"); fB = await firma("KB");
    const ilk = (await ilkYoneticiOlustur(havuz, ayar))!, g = await http("POST", "/api/oturum", undefined, ilk);
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    okur = await kullanici("okur", "VKOKUR", ["kaynak.oku"], [fA]);
    isler = await kullanici("isler", "VKISLER", ["kaynak.oku", "kaynak.isle"], [fA]);
    baska = await kullanici("baska", "VKISLER", ["kaynak.oku", "kaynak.isle"], [fB]);
    yetkisiz = await kullanici("yetkisiz", "VKYOK", [], [fA]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    kaynakIscisi().durdur(); api?.close(); delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
    if (eskiKok === undefined) delete process.env.TT_VERI_KLASOR; else process.env.TT_VERI_KLASOR = eskiKok;
    for (const k of [kok, dis]) if (k) rmSync(k, { recursive: true, force: true });
  });

  it("klasör açılır; uygun dosyalar listelenir, geçici ve kopyalanan dosya listelenmez", async () => {
    const id = await ekle({ desen: "*kasım*" });
    koy("PDKS/Kasım.csv", "Sicil;Ad\n0012;Personel A\n"); koy("PDKS/~$Kasım.xlsx", "x"); koy("PDKS/ekim.csv", "x"); koy("PDKS/kasım.exe", "x"); koy("PDKS/kasım yeni.csv", "x", 0);
    expect((await kaynak(id)).dosyalar.map((d: any) => [d.ad, d.durum])).toEqual([["Kasım.csv", "YENI"]]);
    await liste();
    expect((await havuz.query("SELECT count(*)::int AS n FROM veri_kaynagi_dosya")).rows[0].n).toBe(1);
    expect(await rpc(admin, "vk:kaydet", tanim({ ad: "aylık pdks" }))).toMatchObject({ durum: 409, json: { hata: "ad-var" } });
    expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Kaçak", klasor: "../dis" }))).durum).toBe(422);
    expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Kaçak", desen: "../*" }))).durum).toBe(422);
  });
  it("CSV açılınca metin hücreli xlsx gelir, durum ve denetim yazılır; değişen dosya yeniden Yeni olur", async () => {
    const k = (await liste()).kaynaklar[0], r = await istek("GET", `/api/veri-kaynagi/dosya/${k.dosyalar[0].id}`, admin);
    expect(r.status).toBe(200);
    expect(decodeURIComponent(r.headers.get("content-disposition")!)).toContain("Kasım.xlsx");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await r.arrayBuffer());
    expect(wb.worksheets[0]!.getRow(2).getCell(1).value).toBe("0012");
    expect((await kaynak(k.id)).dosyalar[0]).toMatchObject({ durum: "ACILDI", durumKullanici: "admin" });
    expect((await rpc(admin, "vk:durum", k.dosyalar[0].id, "ISLENDI")).durum).toBe(200);
    expect((await kaynak(k.id)).dosyalar[0].durum).toBe("ISLENDI");
    expect((await havuz.query("SELECT count(*)::int AS n FROM denetim_izi WHERE tablo = 'veri_kaynagi_dosya'")).rows[0].n).toBe(2);
    koy("PDKS/Kasım.csv", "Sicil;Ad\n0013;Personel B\n", 30);
    expect((await istek("GET", `/api/veri-kaynagi/dosya/${k.dosyalar[0].id}`, admin)).status).toBe(409);
    expect((await kaynak(k.id)).dosyalar.map((d: any) => d.durum)).toEqual(["YENI"]);
  });
  it("bağlantıyla kök dışına çıkılamaz", async () => {
    writeFileSync(join(dis, "gizli.csv"), "a;b\n1;2\n"); utimesSync(join(dis, "gizli.csv"), 1e9, 1e9);
    symlinkSync(dis, join(kok, "Kacak"));
    expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Kaçak", klasor: "Kacak" }))).durum).toBe(422);
    const id = await ekle({ ad: "Sonradan", klasor: "Sonra" });
    rmSync(join(kok, "Sonra"), { recursive: true }); symlinkSync(dis, join(kok, "Sonra"));
    expect(await kaynak(id)).toMatchObject({ dosyalar: [], sonHata: expect.stringMatching(/kökün dışında/) });
    unlinkSync(join(kok, "Sonra")); mkdirSync(join(kok, "Sonra"));
    symlinkSync(join(dis, "gizli.csv"), join(kok, "Sonra", "gizli.csv"));
    expect((await kaynak(id)).dosyalar).toEqual([]);
  });
  it("kök dışındaki tam yola bağlanılır; programın kendi, gizli ve anahtar klasörleri kapalıdır", async () => {
    const yer = mkdtempSync(join(tmpdir(), "vkyer-")), yaz = (ad: string, b: string | Buffer) => { writeFileSync(join(yer, ad), b); utimesSync(join(yer, ad), 1e9, 1e9); };
    try {
      yaz("Kasım (son).csv", "Sicil;Ad\n0012;Personel A\n");
      const id = await ekle({ ad: "Tam yol", tur: "EXCEL_DOSYA", klasor: yer, desen: "Kasım (son).csv" });
      await rpc(admin, "vk:cek", id);
      expect(await kaynak(id)).toMatchObject({ klasor: yer, durum: "BAGLI", satir: 1 });
      expect((await rpc(admin, "vk:gozat", yer)).json.sonuc).toEqual([{ ad: "Kasım (son).csv", yol: join(yer, "Kasım (son).csv"), klasor: false }]);
      const disk = parse(yer).root;
      expect((await rpc(admin, "vk:gozat", "")).json.sonuc).toContainEqual({ ad: disk, yol: disk, klasor: true });
      expect((await rpc(okur, "vk:gozat", yer)).durum).toBe(403);
      mkdirSync(join(yer, ".gizli")); symlinkSync(dis, join(yer, "anahtarlar"), process.platform === "win32" ? "junction" : undefined);
      const depo = DEPO;
      for (const klasor of [join(yer, ".gizli"), join(yer, "anahtarlar"), dis, depo, join(depo, "apps")]) {
        expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Kapalı", klasor }))).durum, klasor).toBe(422);
        expect((await rpc(admin, "vk:gozat", klasor)).durum, klasor).toBe(422);
      }
      expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Yok", klasor: join(yer, "yok") }))).json.mesaj).toMatch(/sunucu bilgisayarında bulunamadı/);
      await rpc(admin, "vk:sil", id);
    } finally { rmSync(yer, { recursive: true, force: true }); }
  });
  it("sayfa ve sütun seçilir; gizlenen sütun ne ekranda ne aktarımda görünür", async () => {
    const w = new ExcelJS.Workbook(); w.addWorksheet("Özet").addRows([["Not"], ["x"]]); w.addWorksheet("Kasım").addRows([["Liste"], ["Sicil", "Ad", "Tutar"], ["0012", "Personel A", 5]]);
    const t = { ...tanim(), ad: "Seçimli", tur: "EXCEL_DOSYA", klasor: "Secim", desen: "a.xlsx", ayar: { sayfa: "Kasım", baslikSatiri: 2, gizliSutunlar: ["Tutar"] } };
    const id = (await rpc(admin, "vk:kaydet", t)).json.sonuc;
    koy("Secim/a.xlsx", Buffer.from(await w.xlsx.writeBuffer()));
    expect((await rpc(admin, "vk:yapi", t, id)).json.sonuc).toMatchObject({ dosyalar: [{ ad: "a.xlsx" }], sayfalar: ["Özet", "Kasım"], sayfa: "Kasım", sutunlar: ["Sicil", "Ad", "Tutar"] });
    await rpc(admin, "vk:cek", id);
    expect((await rpc(admin, "vk:detay", id)).json.sonuc.veri).toMatchObject({ sutunlar: ["Sicil", "Ad"], satirlar: [["0012", "Personel A"]] });
    const r = await istek("GET", `/api/veri-kaynagi/dosya/${(await kaynak(id)).dosyalar[0].id}`, admin), g = new ExcelJS.Workbook(); await g.xlsx.load(await r.arrayBuffer());
    expect(g.worksheets.map((s) => s.getSheetValues().slice(1).map((x: any) => x.slice(1)))).toEqual([[["Sicil", "Ad"], ["0012", "Personel A"]]]);
    for (const [ek, hata] of [[{ sayfa: "Aralık" }, /sayfası yok/], [{ gizliSutunlar: ["Sicil", "Ad", "Tutar"] }, /en az birini/]] as const) {
      expect((await rpc(admin, "vk:test", { ...t, ayar: { ...t.ayar, ...ek } }, id)).json.sonuc).toMatchObject({ tamam: false, mesaj: expect.stringMatching(hata) });
    }
    await rpc(admin, "vk:sil", id);
  });
  it("klasörde yalnız işaretlenen dosyalar okunur, alt alta birleşir; eksik dosya söylenir", async () => {
    const t = { ...tanim(), ad: "İşaretli", klasor: "Isaret", ayar: { dosyalar: ["b.csv", "a.csv"], gizliSutunlar: ["Gizli"] } }, id = (await rpc(admin, "vk:kaydet", t)).json.sonuc;
    koy("Isaret/a.csv", "Sicil;Ad;Gizli\n1;A;x\n"); koy("Isaret/b.csv", "Sicil;Tutar\n2;7\n", 30); koy("Isaret/c.csv", "Sicil;Ad\n3;C\n", 10);
    await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ cokDosya: true, satir: 2, bilgi: "2 dosya" });
    expect((await kaynak(id)).dosyalar.map((d: any) => d.ad)).toEqual(["b.csv", "a.csv"]);
    expect((await rpc(admin, "vk:detay", id)).json.sonuc.veri).toMatchObject({ sutunlar: ["Dosya", "Sicil", "Ad", "Tutar"], satirlar: [["a.csv", "1", "A", null], ["b.csv", "2", null, "7"]] });
    expect((await rpc(admin, "vk:yapi", t, id)).json.sonuc.dosyalar.map((d: any) => d.ad)).toEqual(["c.csv", "b.csv", "a.csv"]);
    unlinkSync(join(kok, "Isaret/b.csv")); await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ satir: 1, bilgi: "a.csv · klasörde bulunamayan: b.csv" });
    unlinkSync(join(kok, "Isaret/a.csv")); await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ durum: "HATA", hata: expect.stringMatching(/klasörde yok/) });
    expect((await rpc(admin, "vk:kaydet", { ...t, ayar: { dosyalar: [] } }, id)).json.mesaj).toMatch(/en az bir dosya/);
    await rpc(admin, "vk:sil", id);
  });
  it("LibreOffice dosyası okunur ve aktarım ekranına .xlsx olarak verilir", async () => {
    const id = await ekle({ ad: "Ods", klasor: "Ods" });
    koy("Ods/liste.ods", readFileSync(new URL("./veri/liste.ods", import.meta.url)));
    await rpc(admin, "vk:cek", id);
    expect((await rpc(admin, "vk:detay", id)).json.sonuc.veri).toMatchObject({ sutunlar: ["Sicil", "Ad", "Tarih", "Tutar"], satirlar: [["0012", "Personel A", "2026-11-02", 1250.5], ["0013", "Personel B", "2026-11-03", 900]] });
    const r = await istek("GET", `/api/veri-kaynagi/dosya/${(await kaynak(id)).dosyalar[0].id}`, admin), wb = new ExcelJS.Workbook();
    expect(decodeURIComponent(r.headers.get("content-disposition")!)).toContain("liste.xlsx");
    await wb.xlsx.load(await r.arrayBuffer());
    expect([1, 3, 4].map((s) => wb.worksheets[0]!.getRow(2).getCell(s).value)).toEqual(["0012", new Date("2026-11-02T00:00:00Z"), 1250.5]);
    await rpc(admin, "vk:sil", id);
  });
  it("izin ve firma kapsamı", async () => {
    const id = await ekle({ ad: "Yalnız A", klasor: "A", firmaId: fA });
    koy("A/dosya.csv", "a;b\n1;2\n");
    const dosya = (await kaynak(id)).dosyalar[0].id;
    expect(await kaynak(id, okur)).toMatchObject({ acabilir: false });
    expect((await liste(okur)).kok).toBeNull();
    expect(await kaynak(id, baska)).toBeUndefined();
    expect((await rpc(yetkisiz, "vk:liste")).durum).toBe(403);
    expect((await rpc(okur, "vk:kaydet", tanim({ ad: "Olmaz" }))).durum).toBe(403);
    expect((await rpc(okur, "vk:sil", id)).durum).toBe(403);
    for (const b of [okur, isler]) {   // isler: hedef ekranın yazma izni (personel.yaz) yok
      expect((await istek("GET", `/api/veri-kaynagi/dosya/${dosya}`, b)).status).toBe(403);
      expect((await rpc(b, "vk:durum", dosya, "ISLENDI")).durum).toBe(403);
    }
    expect((await rpc(admin, "vk:durum", "x")).durum).toBe(422);
    expect((await istek("GET", `/api/veri-kaynagi/dosya/${dosya}`, baska)).status).toBe(404);
    expect((await istek("GET", `/api/veri-kaynagi/dosya/${dosya}`)).status).toBe(401);
    expect((await rpc(admin, "vk:sil", id)).durum).toBe(200);
    expect((await havuz.query("SELECT count(*)::int AS n FROM veri_kaynagi_dosya WHERE kaynak_id = $1", [id])).rows[0].n).toBe(0);
  });

  // ---- canlı bağlantı (göç 0041) ----
  const uzak = (tur: string, ayar: unknown, ek = {}) => tanim({ tur, klasor: null, ayar, siklikDk: 5, ...ek });
  const hepsiniVadesizYap = () => havuz.query("UPDATE veri_kaynagi SET son_deneme = now() - interval '1 day'");
  let apiYanit: { kod: number; govde: unknown; baslik?: Record<string, string> } = { kod: 200, govde: { data: [{ Sicil: "0012", Net: 100.5 }, { Sicil: "0013", Net: 200 }] } }, sonYetki: string | undefined, apiUrl = "";

  it("klasör: bağlanınca BAGLI olur, yeni dosya gelince zamanlayıcı kendisi çeker", async () => {
    const id = await ekle({ ad: "Canlı klasör", klasor: "Canli" });
    expect((await kaynak(id)).durum).toBe("BEKLIYOR");
    expect((await rpc(admin, "vk:cek", id)).durum).toBe(200);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", hata: null, sonDegisim: null, bilgi: expect.stringMatching(/henüz uygun dosya yok/) });
    koy("Canli/a.csv", "Sicil;Ad\n0012;Personel A\n");
    await havuz.query("UPDATE veri_kaynagi SET son_deneme = now() WHERE id = $1", [id]);
    await bekleyenleriCek(havuz);                                   // sırası gelmedi
    expect((await kaynak(id)).satir).toBe(0);
    await havuz.query("UPDATE veri_kaynagi SET son_deneme = now() - interval '1 minute' WHERE id = $1", [id]);
    await bekleyenleriCek(havuz);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", satir: 1, bilgi: "a.csv" });
    expect((await rpc(admin, "vk:detay", id)).json.sonuc).toMatchObject({ veri: { sutunlar: ["Sicil", "Ad"], satirlar: [["0012", "Personel A"]], toplam: 1 }, gecmis: [{ sonuc: "DEGISTI", satir: 1 }, { sonuc: "AYNI" }] });
    await rpc(admin, "vk:cek", id);
    expect((await rpc(admin, "vk:detay", id)).json.sonuc.gecmis).toHaveLength(2);   // aynı veri geçmişe yazılmaz
  });
  it("Excel dosyası: adıyla bağlanılır; dosya yoksa hata, gelince yeşil", async () => {
    for (const desen of ["*.xlsx", "a.exe"]) expect((await rpc(admin, "vk:kaydet", tanim({ ad: "Dosya", tur: "EXCEL_DOSYA", klasor: "Tek", desen }))).durum).toBe(422);
    const id = await ekle({ ad: "Tek dosya", tur: "EXCEL_DOSYA", klasor: "Tek", desen: "liste.xlsx", ayar: { sayfa: null, baslikSatiri: 2 } });
    await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ durum: "HATA", hata: "Dosya bulunamadı: Tek/liste.xlsx" });
    const w = new ExcelJS.Workbook(), s = w.addWorksheet("Sayfa1"); s.addRows([["Başlık"], ["Sicil", "Tarih"], ["0012", new Date(Date.UTC(2026, 10, 2))]]);
    koy("Tek/liste.xlsx", Buffer.from(await w.xlsx.writeBuffer())); koy("Tek/baska.xlsx", "x");
    await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", hata: null, satir: 1 });
    expect((await rpc(admin, "vk:detay", id)).json.sonuc.veri).toMatchObject({ sutunlar: ["Sicil", "Tarih"], satirlar: [["0012", "2026-11-02"]] });
    expect((await rpc(admin, "vk:gozat", "Tek")).json.sonuc.map((o: any) => o.yol)).toEqual(["Tek/baska.xlsx", "Tek/liste.xlsx"]);
    expect((await rpc(admin, "vk:gozat", "../..")).durum).toBe(422);
  });
  it("veritabanı: SQLite tablosu okunur, yazan sorgu reddedilir, kök dışı açılmaz", async () => {
    mkdirSync(join(kok, "Vt"));
    const py = process.env.TT_PYTHON?.trim() || venvPython();
    expect(py, "Test için Python sanal ortamı kurulmalı (uv sync)").toBeTruthy();
    execFileSync(py!, ["-c", "import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('create table satis(kod text, ciro int)');c.execute(\"insert into satis values('007',5)\");c.commit()", join(kok, "Vt/s.db")]);
    const ayar = (ek = {}) => ({ motor: "SQLITE", veritabani: "Vt/s.db", sorgu: "SELECT kod, ciro FROM satis", ...ek });
    expect((await rpc(admin, "vk:test", uzak("HARICI_SQL", ayar(), { ad: "Deneme" }))).json.sonuc).toEqual({ tamam: true, mesaj: null, sutunlar: ["kod", "ciro"], satir: 1 });
    expect((await rpc(admin, "vk:gozat", "", uzak("HARICI_SQL", ayar(), { ad: "Deneme" }))).json.sonuc).toEqual([{ ad: "satis", yol: "satis", klasor: false }]);
    for (const sorgu of ["DELETE FROM satis", "SELECT 1; DROP TABLE satis"]) expect((await rpc(admin, "vk:test", uzak("HARICI_SQL", ayar({ sorgu }), { ad: "Deneme" }))).json.sonuc.tamam).toBe(false);
    expect((await rpc(admin, "vk:test", uzak("HARICI_SQL", ayar({ veritabani: "../x/s.db" }), { ad: "Deneme" }))).json.sonuc.tamam).toBe(false);
    const id = (await rpc(admin, "vk:kaydet", uzak("HARICI_SQL", ayar(), { ad: "SQL kaynağı" }))).json.sonuc;
    await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", satir: 1 });
    const r = await istek("GET", `/api/veri-kaynagi/veri/${id}`, admin), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await r.arrayBuffer());
    expect([wb.worksheets[0]!.getRow(1).getCell(1).value, wb.worksheets[0]!.getRow(2).getCell(1).value, wb.worksheets[0]!.getRow(2).getCell(2).value]).toEqual(["kod", "007", 5]);
  });
  it.skipIf(!process.env.TT_DB_PASSWORD)("veritabanı: PostgreSQL'e parolayla bağlanılır, salt okunurdur", async () => {
    const c = pgYapilandirmasi() as { host: string; port: number; user: string; database: string };
    const ayar = (sorgu: string) => ({ motor: "POSTGRESQL", sunucu: c.host, port: c.port, veritabani: c.database, kullanici: c.user, sorgu });
    const dene = async (sorgu: string, gizli = process.env.TT_DB_PASSWORD) => (await rpc(admin, "vk:test", { ...uzak("HARICI_SQL", ayar(sorgu), { ad: "PG" }), gizli })).json.sonuc;
    expect(await dene("SELECT '0012' AS sicil, 12.50::numeric AS net, DATE '2026-11-02' AS gun")).toMatchObject({ tamam: true, sutunlar: ["sicil", "net", "gun"], satir: 1 });
    expect((await dene("SELECT nextval('pg_temp.yok')")).tamam).toBe(false);
  });
  it("REST: anahtar şifreli saklanır, hiçbir yanıtta dönmez; adres değişince yeniden istenir; hata ve düzelme", async () => {
    api = createServer((q, y) => { sonYetki = q.headers["x-api-key"] as string; y.writeHead(apiYanit.kod, { "content-type": "application/json", ...apiYanit.baslik }); y.end(JSON.stringify(apiYanit.govde)); });
    await new Promise<void>((r) => api!.listen(0, "127.0.0.1", r)); apiUrl = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
    const ayar = { url: `${apiUrl}/v1`, yetki: "API_KEY", baslikAdi: null, kullanici: null, yontem: "GET", jsonYolu: null };
    const t = uzak("REST_API", ayar, { ad: "Servis" });
    const id = (await rpc(admin, "vk:kaydet", { ...t, gizli: "cok-gizli-anahtar" })).json.sonuc;
    await rpc(admin, "vk:cek", id);
    expect(sonYetki).toBe("cok-gizli-anahtar");
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", satir: 2 });
    const saklanan = (await havuz.query("SELECT gizli FROM veri_kaynagi_baglanti WHERE kaynak_id = $1", [id])).rows[0].gizli;
    expect(saklanan).toMatch(/^v1:/); expect(saklanan).not.toContain("cok-gizli");
    expect(readFileSync(join(dis, "anahtar"), "utf8")).toHaveLength(44);
    const gorunen = JSON.stringify([await liste(), (await rpc(admin, "vk:ayar", id)).json, (await rpc(admin, "vk:detay", id)).json, (await havuz.query("SELECT * FROM denetim_izi")).rows]);
    expect(gorunen).not.toContain("cok-gizli"); expect(gorunen).not.toContain(saklanan);
    expect((await rpc(admin, "vk:ayar", id)).json.sonuc.gizliVar).toBe(true);

    sonYetki = undefined;   // kayıtlı parola başka adrese gönderilemez
    for (const kanal of ["vk:test", "vk:kaydet"]) expect((await rpc(admin, kanal, { ...t, ayar: { ...ayar, url: "http://localhost:1/x" } }, id)).durum).toBe(422);
    expect((await rpc(admin, "vk:test", t, id)).json.sonuc.tamam).toBe(true); expect(sonYetki).toBe("cok-gizli-anahtar");
    await rpc(admin, "vk:kaydet", { ...t, aciklama: "not" }, id);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", satir: 2 });    // bağlantı değişmedi: durum korunur

    apiYanit = { kod: 302, govde: {}, baslik: { location: "http://baska.example/" } }; await rpc(admin, "vk:cek", id);
    expect(await kaynak(id)).toMatchObject({ durum: "HATA", hata: expect.stringMatching(/yönlendiriyor/), satir: 2 });
    apiYanit = { kod: 401, govde: {} }; await rpc(admin, "vk:cek", id); await rpc(admin, "vk:cek", id);
    expect((await rpc(admin, "vk:detay", id)).json.sonuc).toMatchObject({ veri: { toplam: 2 }, gecmis: [{ sonuc: "HATA" }, { sonuc: "HATA" }, { sonuc: "DEGISTI" }] });   // son iyi veri durur, aynı hata yinelenmez
    await havuz.query("UPDATE veri_kaynagi SET son_deneme = now() - interval '6 minutes' WHERE id = $1", [id]); sonYetki = undefined;
    await bekleyenleriCek(havuz); expect(sonYetki).toBeUndefined();          // üst üste hatada ara açılır
    apiYanit = { kod: 200, govde: [{ Sicil: "0099", Net: 1 }] }; await hepsiniVadesizYap(); await bekleyenleriCek(havuz);
    expect(await kaynak(id)).toMatchObject({ durum: "BAGLI", hata: null, satir: 1 });
  }, 60_000);
  it("çekim sürerken düzenlenen kaynağa eski sonuç yazılmaz; duraklatılan çekilmez", async () => {
    let birak!: () => void; const bekle = new Promise<void>((r) => { birak = r; }); let geldi!: () => void; const ulasti = new Promise<void>((r) => { geldi = r; });
    const yavas = createServer((_q, y) => { geldi(); void bekle.then(() => { y.writeHead(200, { "content-type": "application/json" }); y.end('[{"a":1}]'); }); });
    await new Promise<void>((r) => yavas.listen(0, "127.0.0.1", r));
    const t = uzak("REST_API", { url: `http://127.0.0.1:${(yavas.address() as { port: number }).port}/` }, { ad: "Yavaş" }), id = (await rpc(admin, "vk:kaydet", t)).json.sonuc;
    const cekim = rpc(admin, "vk:cek", id); await ulasti;
    expect((await kaynak(id)).durum).toBe("CEKIYOR");
    await rpc(admin, "vk:kaydet", { ...t, ayar: { url: `${apiUrl}/yeni` }, aktif: false }, id);
    birak(); await cekim; yavas.close();
    expect(await kaynak(id)).toMatchObject({ durum: "PASIF", satir: 0, sonBasari: null });
    expect((await rpc(admin, "vk:cek", id)).durum).toBe(409);
  });
  it("çekilen veriyi görme: alan izinleri, firma kapsamı, firmasız kaynak", async () => {
    const tam = await kullanici("tam", "VKTAM", ["kaynak.oku", "kaynak.isle", "alan.tc", "alan.ucret", "personel.yaz"], [fA]);
    const ayar = { url: `${apiUrl}/v1` };
    const a = (await rpc(admin, "vk:kaydet", uzak("REST_API", ayar, { ad: "Firma A", firmaId: fA }))).json.sonuc, genel = (await rpc(admin, "vk:kaydet", uzak("REST_API", ayar, { ad: "Genel" }))).json.sonuc;
    for (const id of [a, genel]) await rpc(admin, "vk:cek", id);
    expect((await rpc(tam, "vk:detay", a)).durum).toBe(200); expect((await istek("GET", `/api/veri-kaynagi/veri/${a}`, tam)).status).toBe(200);
    expect((await rpc(tam, "vk:detay", genel)).durum).toBe(403); expect((await istek("GET", `/api/veri-kaynagi/veri/${genel}`, tam)).status).toBe(403);
    for (const b of [okur, isler]) { expect((await rpc(b, "vk:detay", a)).durum).toBe(403); expect((await istek("GET", `/api/veri-kaynagi/veri/${a}`, b)).status).toBe(403); expect(await kaynak(a, b)).toMatchObject({ gorebilir: false, satir: 1 }); }
    expect((await rpc(okur, "vk:cek", a)).durum).toBe(403); expect((await rpc(baska, "vk:cek", a)).durum).toBe(404); expect((await rpc(isler, "vk:cek", a)).durum).toBe(200);
    expect((await rpc(admin, "vk:suruculer")).json.sonuc).toEqual([]);
    for (const kanal of ["vk:ayar", "vk:test", "vk:gozat", "vk:suruculer", "vk:yapi"]) expect((await rpc(isler, kanal, a)).durum, kanal).toBe(403);
    await rpc(admin, "vk:sil", a);
    expect((await havuz.query("SELECT (SELECT count(*) FROM veri_kaynagi_veri WHERE kaynak_id=$1)::int + (SELECT count(*) FROM veri_kaynagi_baglanti WHERE kaynak_id=$1)::int AS n", [a])).rows[0].n).toBe(0);
  }, 30_000);

  // ---- dosya seçtiren ekranların kaynak menüsü ----
  const secim = (id: number, sorgu: Record<string, string>, b = admin) => istek("GET", `/api/veri-kaynagi/secim/${id}?${new URLSearchParams(sorgu)}`, b);
  const secimListe = (id: number, alt = "", uzantilar = ["xlsx"], b = admin) => rpc(b, "vk:secimDosyalari", id, alt, uzantilar);
  const dosyaAdi = (r: Response) => decodeURIComponent(/''(.+)$/.exec(r.headers.get("content-disposition")!)![1]!);

  it("kaynak menüsü: klasörden ekranın aldığı dosya seçilir, alt klasöre inilir, dışarı çıkılamaz", async () => {
    const id = await ekle({ ad: "Menü", klasor: "Menu", hedef: null });
    mkdirSync(join(kok, "Menu/Alt")); symlinkSync(dis, join(kok, "Menu/Kacak")); symlinkSync(join(dis, "gizli.csv"), join(kok, "Menu/kisayol.csv"));
    koy("Menu/a.csv", "Sicil;Ad\n0012;Personel A\n"); koy("Menu/b.pdf", "%PDF-1.4 x", 30); koy("Menu/c.exe", "x"); koy("Menu/~$d.xlsx", "x"); koy("Menu/Alt/e.pdf", "%PDF-1.4 y");
    expect((await rpc(admin, "vk:secilebilir")).json.sonuc).toContainEqual({ id, ad: "Menü", tur: "KLASOR", durum: "BEKLIYOR", dosyali: true, sonVeri: null });
    expect((await secimListe(id)).json.sonuc).toMatchObject({ klasorler: ["Alt"], dosyalar: [{ ad: "a.csv" }], kisaltildi: false });
    expect((await secimListe(id, "", ["pdf"])).json.sonuc.dosyalar.map((d: any) => d.ad)).toEqual(["b.pdf"]);
    expect((await secimListe(id, "", [])).json.sonuc.dosyalar.map((d: any) => d.ad)).toEqual(["b.pdf", "a.csv"]);
    expect((await secimListe(id, "Alt", ["pdf"])).json.sonuc).toMatchObject({ klasorler: [], dosyalar: [{ ad: "e.pdf" }] });

    const x = await secim(id, { yol: "a.csv", uzantilar: "xlsx" }), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await x.arrayBuffer());
    expect([dosyaAdi(x), wb.worksheets[0]!.getRow(2).getCell(1).value]).toEqual(["a.xlsx", "0012"]);
    expect(await (await secim(id, { yol: "a.csv", uzantilar: "xlsx,csv" })).text()).toContain("0012;Personel A");
    expect(await (await secim(id, { yol: "Alt/e.pdf", uzantilar: "pdf" })).text()).toBe("%PDF-1.4 y");
    for (const yol of ["", "../dis/gizli.csv", "Alt/../a.csv", "Kacak/gizli.csv", "kisayol.csv", "c.exe", "~$d.xlsx", "yok.csv", "b.pdf", "Alt\\e.pdf", "/etc/passwd"]) expect((await secim(id, { yol, uzantilar: "xlsx" })).status, yol).toBe(422);
    for (const alt of ["..", "Kacak", ".gizli"]) expect((await secimListe(id, alt)).durum, alt).toBe(422);
    const iz = (await havuz.query("SELECT * FROM denetim_izi WHERE tablo = 'veri_kaynagi' AND olay = 'DOSYA_ACILDI' AND kayit_id::text = $1", [String(id)])).rows;
    expect(iz).toHaveLength(3); expect(JSON.stringify(iz)).not.toContain("a.csv");
    await rpc(admin, "vk:sil", id);
  });
  it("kaynak menüsü: işaretli dosya, gizli sütun ve desen buradan da aşılamaz", async () => {
    const id = await ekle({ ad: "Kısıtlı", klasor: "Kisit", desen: "l*", ayar: { dosyalar: ["liste.csv"], gizliSutunlar: ["Tutar"] } });
    mkdirSync(join(kok, "Kisit/Alt")); koy("Kisit/liste.csv", "Sicil;Tutar\n0012;5\n"); koy("Kisit/lale.csv", "a;b\n1;2\n"); koy("Kisit/Alt/liste.csv", "a;b\n1;2\n");
    expect((await secimListe(id)).json.sonuc).toMatchObject({ klasorler: [], dosyalar: [{ ad: "liste.csv" }] });
    for (const yol of ["lale.csv", "Alt/liste.csv"]) expect((await secim(id, { yol, uzantilar: "xlsx" })).status, yol).toBe(422);
    expect((await secim(id, { yol: "liste.csv", uzantilar: "csv" })).status).toBe(422);
    for (const uzantilar of ["xlsx", "xlsx,csv", ""]) {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await (await secim(id, { yol: "liste.csv", uzantilar })).arrayBuffer());
      expect(wb.worksheets[0]!.getSheetValues().slice(1).map((r: any) => r.slice(1))).toEqual([["Sicil"], ["0012"]]);
    }
    await rpc(admin, "vk:sil", id);
  });
  it("kaynak menüsü: tablo kaynağının son verisi, izin ve firma kapsamı", async () => {
    const tam = await kullanici("secen", "VKSECEN", ["kaynak.oku", "kaynak.isle", "alan.tc", "alan.ucret", "personel.yaz"], [fA]);
    apiYanit = { kod: 200, govde: [{ Sicil: "0012", Net: 7 }] };
    const a = await ekle({ ad: "Seç A", tur: "REST_API", klasor: null, hedef: null, firmaId: fA, ayar: { url: `${apiUrl}/v1` } });
    const genel = await ekle({ ad: "Seç genel", klasor: "SecGenel" }), firmali = await ekle({ ad: "Seç klasör", klasor: "SecA", firmaId: fA });
    mkdirSync(join(kok, "SecA/Alt")); koy("SecA/x.csv", "a;b\n1;2\n");
    expect((await secim(a, {})).status).toBe(409);
    await rpc(admin, "vk:cek", a);
    const r = await secim(a, {}, tam), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await r.arrayBuffer());
    expect([dosyaAdi(r), wb.worksheets[0]!.getRow(2).getCell(1).value]).toEqual(["Seç A.xlsx", "0012"]);
    expect((await rpc(tam, "vk:secilebilir")).json.sonuc.map((k: any) => k.id).sort()).toEqual([a, firmali].sort());
    expect((await secimListe(firmali, "", ["xlsx"], tam)).json.sonuc).toMatchObject({ klasorler: [], dosyalar: [{ ad: "x.csv" }] });   // kaynak.yaz yok: alt klasör kapalı
    expect((await secimListe(firmali, "Alt", ["xlsx"], tam)).durum).toBe(422);
    expect([(await secimListe(genel, "", ["xlsx"], tam)).durum, (await secim(genel, { yol: "x.csv" }, tam)).status]).toEqual([403, 403]);
    for (const b of [okur, isler, yetkisiz]) expect([(await rpc(b, "vk:secilebilir")).durum, (await secimListe(firmali, "", ["xlsx"], b)).durum, (await secim(a, {}, b)).status]).toEqual([403, 403, 403]);
    await rpc(admin, "vk:kaydet", tanim({ ad: "Seç klasör", klasor: "SecA", firmaId: fA, aktif: false }), firmali);
    expect((await secim(firmali, { yol: "x.csv", uzantilar: "xlsx" })).status).toBe(409);
    for (const id of [a, genel, firmali]) await rpc(admin, "vk:sil", id);
  }, 30_000);
  it("kaynak menüsü: gizli sütunlu kaynakta tablo olmayan dosya verilmez; .ods çevrilir, seçilen sayfa dışındaki sayfa görünmez", async () => {
    const gizli = await ekle({ ad: "Gizli sütunlu", klasor: "Gizli", hedef: null, ayar: { gizliSutunlar: ["Tutar"] } });
    koy("Gizli/a.csv", "Sicil;Tutar\n0012;5\n"); koy("Gizli/a.txt", "0012;5"); koy("Gizli/a.pdf", "%PDF-1.4 x");
    expect((await secimListe(gizli, "", [])).json.sonuc.dosyalar.map((d: any) => d.ad)).toEqual(["a.csv"]);
    for (const yol of ["a.txt", "a.pdf"]) expect((await secim(gizli, { yol, uzantilar: "" })).status, yol).toBe(422);
    const ods = await ekle({ ad: "Seç ods", klasor: "SecOds", hedef: null }); koy("SecOds/liste.ods", readFileSync(new URL("./veri/liste.ods", import.meta.url)));
    const r = await secim(ods, { yol: "liste.ods", uzantilar: "xlsx" }), o = new ExcelJS.Workbook(); await o.xlsx.load(await r.arrayBuffer());
    expect([dosyaAdi(r), o.worksheets[0]!.getRow(2).getCell(1).value]).toEqual(["liste.xlsx", "0012"]);
    const iki = new ExcelJS.Workbook(); iki.addWorksheet("Açık").addRows([["Sicil"], ["0012"]]); iki.addWorksheet("Ücretler").addRows([["Tutar"], ["99999"]]);
    const sayfa = await ekle({ ad: "Seç sayfa", klasor: "SecSayfa", ayar: { sayfa: "Açık" } }); koy("SecSayfa/iki.xlsx", Buffer.from(await iki.xlsx.writeBuffer()));
    const w = new ExcelJS.Workbook(); await w.xlsx.load(await (await secim(sayfa, { yol: "iki.xlsx", uzantilar: "xlsx" })).arrayBuffer());
    expect(w.worksheets.map((x) => x.getRow(1).getCell(1).value)).toEqual(["Sicil"]);
    for (const id of [gizli, ods, sayfa]) await rpc(admin, "vk:sil", id);
  }, 30_000);
  it("kaynak menüsü: kaynağın bağlı olduğu ekranın izni yoksa kaynak ne görünür ne açılır", async () => {
    const VERI = ["kaynak.oku", "kaynak.isle", "alan.tc", "alan.ucret"], idler: Record<string, number> = {};
    for (const hedef of ["excel", "pdks", "zirve", "sgk_rapor", "belge", null]) { idler[String(hedef)] = await ekle({ ad: `İzin ${hedef}`, klasor: `Izin${hedef}`, hedef, firmaId: fA }); koy(`Izin${hedef}/a.pdf`, "%PDF-1.4 x"); }
    const dene = async (b: string) => {
      const gorunen = (await rpc(b, "vk:secilebilir")).json.sonuc.map((k: any) => k.id), acik: string[] = [];
      for (const [h, id] of Object.entries(idler)) {
        const d = [(await secimListe(id, "", ["pdf"], b)).durum, (await secim(id, { yol: "a.pdf", uzantilar: "pdf" }, b)).status];
        expect(d, h).toEqual(gorunen.includes(id) ? [200, 200] : [403, 403]);
        if (gorunen.includes(id)) acik.push(h);
      }
      return acik.sort();
    };
    expect(await dene(await kullanici("yalin", "VKYALIN", VERI, [fA]))).toEqual(["null"]);
    expect(await dene(await kullanici("hedefli", "VKHEDEFLI", [...VERI, "personel.yaz", "puantaj.yaz", "bordro.yaz", "belgeoku.oku", "sgkrapor.oku"], [fA]))).toEqual(["belge", "excel", "null", "pdks", "zirve"]);   // SGK raporu tüm firmalar ister
    expect(await dene(admin)).toEqual(["belge", "excel", "null", "pdks", "sgk_rapor", "zirve"]);
    for (const id of Object.values(idler)) await rpc(admin, "vk:sil", id);
  }, 30_000);
  it("kaynak menüsü: Synology klasöründe gezilir ve dosya alınır; parola yanıtta görünmez", async () => {
    const dsm = createServer((q, y) => {
      let govde = ""; q.on("data", (p) => { govde += p; }).on("end", () => {
        const s = new URLSearchParams(govde || new URL(q.url!, "http://x").search), json = (data: unknown) => y.end(JSON.stringify({ success: true, data }));
        if (s.get("api") === "SYNO.API.Auth") return json({ sid: "S" });
        if (s.get("method") === "list") return json({ files: s.get("folder_path") === "/ortak/ik" ? [{ name: "Kasım", path: "/ortak/ik/Kasım", isdir: true }, { name: "a.pdf", path: "/ortak/ik/a.pdf", isdir: false, additional: { size: 3, time: { mtime: 1e9 } } }]
          : s.get("folder_path") === "/ortak/ik/Kasım" ? [{ name: "liste.csv", path: "/ortak/ik/Kasım/liste.csv", isdir: false, additional: { size: 20, time: { mtime: 1e9 } } }] : [] });
        if (s.get("path") === "/ortak/ik/Kasım/liste.csv") return y.end("Sicil;Ad\n0012;Personel A\n");
        y.statusCode = 500; y.end();
      });
    });
    await new Promise<void>((r) => dsm.listen(0, "127.0.0.1", r));
    try {
      const id = await ekle({ ad: "NAS", tur: "SYNOLOGY_DSM", klasor: null, hedef: null, ayar: { url: `http://127.0.0.1:${(dsm.address() as { port: number }).port}`, kullanici: "u", yol: "/ortak/ik" }, gizli: "nas-parolasi" });
      expect((await secimListe(id)).json.sonuc).toEqual({ klasorler: ["Kasım"], dosyalar: [], kisaltildi: false });
      expect((await secimListe(id, "Kasım")).json.sonuc.dosyalar).toEqual([{ ad: "liste.csv", boyut: 20, degisim: new Date(1e12).toISOString() }]);
      const r = await secim(id, { yol: "Kasım/liste.csv", uzantilar: "xlsx" }), wb = new ExcelJS.Workbook(); expect(r.status).toBe(200); await wb.xlsx.load(await r.arrayBuffer());
      expect(wb.worksheets[0]!.getRow(2).getCell(1).value).toBe("0012");
      const yok = await secim(id, { yol: "Kasım/yok.csv", uzantilar: "xlsx" }); expect(yok.status).toBe(422); expect(await yok.text()).not.toContain("nas-parolasi");
      await rpc(admin, "vk:sil", id);
    } finally { dsm.close(); }
  }, 30_000);
});
