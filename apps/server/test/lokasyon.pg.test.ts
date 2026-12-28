import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle, lokasyonEslesmeHucreKaydet as sEslHucre, lokasyonEslesmeTablosu as sEslTablo, lokasyonEslesmeTopluKaydet as sToplu,
  lokasyonGrupKaydet as sGrupKaydet, lokasyonGrupListe as sGrupListe, lokasyonGrupSil as sGrupSil, lokasyonGrupUyeleriKaydet as sUye, lokasyonKatalogu as sKatalog,
  lokasyonKaynakKaydet as sKaynakKaydet, lokasyonKaynakListe as sKaynakListe, lokasyonKaynakSil as sKaynakSil, lokasyonTipKaydet as sTipKaydet,
  lokasyonTipListe as sTipListe, lokasyonTipSil as sTipSil,
} from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Lokasyon kataloğu — gerçek PostgreSQL", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_lok_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0;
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
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const yenile = (v: any): any => JSON.parse(JSON.stringify(v, (k, x) => (k === "olusturma" ? undefined : x)));
  const hata = async (kanal: string, kim: string, durum: number, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(durum); return r; };
  async function yukle(bearer: string, sorgu: string, govde: Buffer): Promise<Y> {
    const r = await fetch(`${taban}/api/yukle?${sorgu}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/octet-stream" }, body: new Uint8Array(govde) });
    return { durum: r.status, json: await r.json() };
  }
  let lP: number[] = [], lY = 0;

  it("EŞİTLİK: tip, grup (ağaç + döngü), üyelik (tekil üyelikte taşıma), kaynak, eşleştirme (hücre + toplu), katalog SQLite ile aynı", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-lok-"));
    const vt = new Veritabani(join(klasor, "p.db"), { kullanici: "yonetici" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KX", unvan: "Örnek Firma X A.Ş." });
      const kodlar = [["M01", "Mağaza Bir"], ["M02", "Mağaza İki"], ["M03", "Mağaza Üç"]] as const;
      const lS = kodlar.map(([kod, ad]) => sqliteEkle(vt, "lokasyon", { firma_id: f, kod, ad, il: "İstanbul" }));
      lP = [];
      for (const [kod, ad] of kodlar) lP.push((await sql("INSERT INTO lokasyon (firma_id, kod, ad, il) VALUES ($1,$2,$3,'İstanbul') RETURNING id", [fX, kod, ad]))[0].id);
      lY = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'Y01','Y Firması Mağaza') RETURNING id", [fY]))[0].id;
      expect(yenile((await rpc(admin, "lokasyon:tipListe")).json.sonuc)).toEqual(yenile(sTipListe(vt)));
      expect(yenile((await rpc(admin, "lokasyon:kaynakListe")).json.sonuc)).toEqual(yenile(sKaynakListe(vt)));
      // tip
      const tip = { kod: "marka", ad: "Marka", gruplamali: true, coklu_uyelik: false, aciklama: "  Marka grupları ", sira: 20 };
      const tP = (await hata("lokasyon:tipKaydet", admin, 200, tip)).json.sonuc as number, tS = sTipKaydet(vt, tip);
      await hata("lokasyon:tipKaydet", admin, 409, { ...tip, kod: "MARKA" });
      expect(() => sTipKaydet(vt, { ...tip, kod: "MARKA" })).toThrow();
      const sgk = (await rpc(admin, "lokasyon:tipListe")).json.sonuc.find((x: any) => x.kod === "SGK");
      await hata("lokasyon:tipKaydet", admin, 409, { kod: "BASKA", ad: "SGK", gruplamali: false }, sgk.id);
      await hata("lokasyon:tipSil", admin, 409, sgk.id);
      expect(() => sTipSil(vt, sgk.id)).toThrow();
      await hata("lokasyon:tipKaydet", admin, 422, { ...tip, ekstra: 1 });
      await hata("lokasyon:tipKaydet", admin, 422, { ...tip, kod: "  " });
      expect(yenile((await rpc(admin, "lokasyon:tipListe")).json.sonuc)).toEqual(yenile(sTipListe(vt)));
      // grup ağacı + döngü
      const g1 = { tip_id: tP, kod: "avrupa", ad: "Avrupa" };
      const gP1 = (await hata("lokasyon:grupKaydet", admin, 200, g1)).json.sonuc as number, gS1 = sGrupKaydet(vt, { ...g1, tip_id: tS });
      const g2 = { kod: "kuzey", ad: "Kuzey" };
      const gP2 = (await hata("lokasyon:grupKaydet", admin, 200, { ...g2, tip_id: tP, ust_id: gP1 })).json.sonuc as number, gS2 = sGrupKaydet(vt, { ...g2, tip_id: tS, ust_id: gS1 });
      await hata("lokasyon:grupKaydet", admin, 422, { ...g1, ust_id: gP2 }, gP1);
      expect(() => sGrupKaydet(vt, { ...g1, tip_id: tS, ust_id: gS2 }, gS1)).toThrow();
      await hata("lokasyon:grupKaydet", admin, 409, g1);
      await hata("lokasyon:grupKaydet", admin, 409, { tip_id: sgk.id, kod: "X", ad: "X" });
      // üyelik: tekil üyelikte taşıma
      const gP3 = (await hata("lokasyon:grupKaydet", admin, 200, { tip_id: tP, kod: "asya", ad: "Asya" })).json.sonuc as number, gS3 = sGrupKaydet(vt, { tip_id: tS, kod: "asya", ad: "Asya" });
      await hata("lokasyon:grupUyeleri", admin, 200, gP1, [lP[0], lP[1]]); sUye(vt, gS1, [lS[0]!, lS[1]!]);
      await hata("lokasyon:grupUyeleri", admin, 200, gP3, [lP[1]]); sUye(vt, gS3, [lS[1]!]);
      const uyeAd = (liste: any[], l: number[]) => liste.filter((g) => ["AVRUPA", "ASYA", "KUZEY"].includes(g.kod)).map((g) => [g.kod, g.ust_id === null ? null : "üst", g.uyeIds.map((id: number) => l.indexOf(id)).sort()]);
      expect(uyeAd((await rpc(admin, "lokasyon:grupListe")).json.sonuc, lP)).toEqual(uyeAd(sGrupListe(vt) as any[], lS));
      expect(uyeAd((await rpc(admin, "lokasyon:grupListe")).json.sonuc, lP).find((x: any) => x[0] === "ASYA")![2]).toEqual([1]);
      expect(uyeAd((await rpc(admin, "lokasyon:grupListe", tP)).json.sonuc, lP)).toEqual(uyeAd(sGrupListe(vt, tS) as any[], lS));
      // katalog
      const kat = (l: any[], idler: number[]) => l.filter((x) => x.kod.startsWith("M")).map((x) => ({ kod: x.kod, ad: x.ad, il: x.il, aktif: x.aktif, firmaKod: x.firmaKod, gruplar: x.gruplar.map((g: any) => [g.tipAd, g.grupKod]).sort(), grupSayi: x.gruplar.length, idIndex: idler.indexOf(x.id) }));
      expect(kat((await rpc(admin, "lokasyon:katalog")).json.sonuc, lP)).toEqual(kat(sKatalog(vt) as any[], lS));
      // kaynak + eşleştirme
      const kP = (await hata("lokasyon:kaynakKaydet", admin, 200, "Maliyet Merkezi")).json.sonuc as number, kS = sKaynakKaydet(vt, "Maliyet Merkezi");
      await hata("lokasyon:kaynakKaydet", admin, 409, " maliyet merkezi ");
      expect(() => sKaynakKaydet(vt, " maliyet merkezi ")).toThrow();
      await hata("lokasyon:eslesmeHucreKaydet", admin, 200, kP, lP[0], "  MG-1  "); sEslHucre(vt, kS, lS[0]!, "  MG-1  ");
      await hata("lokasyon:eslesmeHucreKaydet", admin, 200, kP, lP[0], "MG-1B"); sEslHucre(vt, kS, lS[0]!, "MG-1B");
      await hata("lokasyon:eslesmeHucreKaydet", admin, 200, kP, lP[2], "Aynı Ad"); sEslHucre(vt, kS, lS[2]!, "Aynı Ad");
      await hata("lokasyon:eslesmeHucreKaydet", admin, 200, kP, lP[2], null); sEslHucre(vt, kS, lS[2]!, null);
      const toplu = [{ kod: " m01 ", ad: "Bir Numara" }, { kod: "M02", ad: "bir  numara" }, { kod: "", ad: "boş" }, { kod: "ZZ9", ad: "yok" }, { kod: "M03", ad: "Üç" }];
      const tpP = (await hata("lokasyon:eslesmeTopluKaydet", admin, 200, "Yeni Kaynak", toplu)).json.sonuc, tpS = sToplu(vt, "Yeni Kaynak", toplu);
      expect({ ...tpP, kaynakId: 0 }).toEqual({ ...tpS, kaynakId: 0 });
      expect(tpP.bulunamayanKodlar).toEqual(["ZZ9"]); expect(tpP.cakisanAdlar.length).toBe(1);
      const esl = (t: any, l: number[]) => ({ kaynaklar: t.kaynaklar.map((x: any) => x.ad), satirlar: t.satirlar.filter((x: any) => x.kod.startsWith("M")).map((x: any) => [x.kod, x.ad, x.firmaKod, x.aktif, Object.values(x.degerler)]) });
      expect(esl((await rpc(admin, "lokasyon:eslesmeTablo")).json.sonuc, lP)).toEqual(esl(sEslTablo(vt), lS));
      await hata("lokasyon:kaynakSil", admin, 200, kP); sKaynakSil(vt, kS);
      await hata("lokasyon:grupSil", admin, 200, gP2); sGrupSil(vt, gS2);
      expect(esl((await rpc(admin, "lokasyon:eslesmeTablo")).json.sonuc, lP)).toEqual(esl(sEslTablo(vt), lS));
      expect(uyeAd((await rpc(admin, "lokasyon:grupListe")).json.sonuc, lP)).toEqual(uyeAd(sGrupListe(vt) as any[], lS));
      expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo LIKE 'lokasyon_%'"))[0].n).toBeGreaterThan(8);
    } finally { vt.kapat(); try { rmSync(klasor, { recursive: true, force: true }); } catch { /* kilit */ } }
  });

  it("YETKİ VE YALITIM: okuma firma.oku, yazma parametre.yaz; başka firmanın lokasyonu görünmez/değişmez", async () => {
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('LOKYAZ','Lokasyon yazar',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "LOKYAZ", ["firma.oku", "parametre.yaz"]);
    const yazar = await kullanici("lok.yazar", "LOKYAZ", [fX]);
    const okur = await kullanici("lok.okur", "FIRMA_GORUNTULEYICI", [fX]);
    const hic = await kullanici("lok.hic", "BORDRO_SORUMLUSU", [fX]);     // parametre.yaz yok
    // okuma: okur her şeyi okur ama Y firmasını görmez
    const kat = (await rpc(okur, "lokasyon:katalog")).json.sonuc as any[];
    expect(kat.map((x) => x.kod)).toEqual(expect.arrayContaining(["M01", "M02", "M03"])); expect(kat.map((x) => x.kod)).not.toContain("Y01");
    const tab = (await rpc(okur, "lokasyon:eslesmeTablo")).json.sonuc;
    expect(tab.satirlar.map((x: any) => x.kod)).not.toContain("Y01");
    // yazma: okur ve parametre.yaz olmayan reddedilir
    for (const kim of [okur, hic]) {
      for (const [kanal, ...a] of [["lokasyon:tipKaydet", { kod: "ZZ", ad: "Z", gruplamali: false }], ["lokasyon:tipSil", 1], ["lokasyon:grupKaydet", { tip_id: 1, kod: "Q", ad: "Q" }], ["lokasyon:grupSil", 1], ["lokasyon:grupUyeleri", 1, []], ["lokasyon:kaynakKaydet", "Yeni"], ["lokasyon:kaynakSil", 1], ["lokasyon:eslesmeHucreKaydet", 1, lP[0], "x"], ["lokasyon:eslesmeTopluKaydet", "Zirve", []], ["lokasyon:eslesmeExcelOku", 1]] as const) {
        expect((await rpc(kim, kanal, ...a)).json.hata, kanal).toBe("izin-yok");
      }
    }
    // yazar: kendi firmasında yazar; Y firmasının lokasyonuna dokunamaz
    const grupP = (await rpc(admin, "lokasyon:grupListe")).json.sonuc.find((g: any) => g.kod === "AVRUPA").id;
    expect((await rpc(yazar, "lokasyon:grupUyeleri", grupP, [lY])).durum).toBe(404);
    expect((await rpc(yazar, "lokasyon:eslesmeHucreKaydet", 1, lY, "Gizli")).durum).toBe(404);
    const tp = (await rpc(yazar, "lokasyon:eslesmeTopluKaydet", "Zirve", [{ kod: "Y01", ad: "Başka firma" }, { kod: "M03", ad: "Üç Numara" }])).json.sonuc;
    expect(tp).toMatchObject({ yazilan: 1, bulunamayanKodlar: ["Y01"] });
    expect((await sql("SELECT count(*)::int n FROM lokasyon_eslesme WHERE lokasyon_id = $1", [lY]))[0].n).toBe(0);
    // admin Y lokasyonunu gruba ekler; yazar grup üyelerini güncelleyince Y üyeliği KORUNUR ve yazar göremez
    expect((await rpc(admin, "lokasyon:grupUyeleri", grupP, [lP[0], lY])).durum).toBe(200);
    const goren = (await rpc(yazar, "lokasyon:grupListe")).json.sonuc.find((g: any) => g.id === grupP);
    expect(goren.uyeIds).toEqual([lP[0]]);
    expect((await rpc(yazar, "lokasyon:grupUyeleri", grupP, [lP[2]])).durum).toBe(200);
    expect((await sql("SELECT lokasyon_id FROM lokasyon_grup_uye WHERE grup_id = $1 ORDER BY lokasyon_id", [grupP])).map((r) => r.lokasyon_id)).toEqual([lP[2]!, lY].sort((a, b) => a - b));
    // doğrulama
    expect((await rpc(yazar, "lokasyon:grupUyeleri", "x", [])).durum).toBe(422);
    expect((await rpc(yazar, "lokasyon:eslesmeTopluKaydet", "Zirve", "değil-dizi")).durum).toBe(422);
    expect((await http("POST", "/api/rpc/lokasyon:katalog", undefined, { a: [] })).durum).toBe(401);
  });

  it("EXCEL ÖNİZLEME: yüklenen xlsx okunur, eşleşen/bulunamayan/çakışan doğru; yalnız yükleyen kullanabilir; dosya işlem sonunda temizlenir", async () => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Sayfa1");
    ws.addRow(["Kod", "Lokasyon İsmi"]); ws.addRow(["M01", "Birinci Mağaza"]); ws.addRow(["m02", "birinci mağaza"]); ws.addRow(["Y01", "Başka Firma"]); ws.addRow(["YOK1", "Bulunmaz"]); ws.addRow(["", "kodsuz"]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const yazar = await kullanici("lok.yazar2", "LOKYAZ", [fX]);
    const y = await yukle(yazar, "amac=lokasyon&ad=Zirve%20Magazalar.xlsx", xlsx);
    expect(y.durum, JSON.stringify(y.json)).toBe(201);
    const o = (await rpc(yazar, "lokasyon:eslesmeExcelOku", y.json.id)).json.sonuc;
    expect(o).toMatchObject({ dosya: "Zirve Magazalar.xlsx", onerilenAd: "Zirve Magazalar", toplamSatir: 5, atlananBos: 1 });
    expect(o.eslesen.map((e: any) => [e.kod, e.hariciAd])).toEqual([["M01", "Birinci Mağaza"], ["M02", "birinci mağaza"]]);
    expect(o.bulunamayanKodlar.sort()).toEqual(["Y01", "YOK1"]);                  // Y01: başka firma → yazar için "yok"
    expect(o.cakisanAdlar.length).toBe(1);
    expect((await sql("SELECT count(*)::int n FROM lokasyon_eslesme WHERE harici_ad = 'Birinci Mağaza'"))[0].n).toBe(0);   // önizleme yazmaz
    const baska = await kullanici("lok.yazar3", "LOKYAZ", [fX]);
    expect((await rpc(baska, "lokasyon:eslesmeExcelOku", y.json.id)).durum).toBe(404);
    expect((await rpc(yazar, "lokasyon:eslesmeExcelOku", 999999)).durum).toBe(404);
    const yanlisAmac = await yukle(admin, `amac=excel&firmaId=${fX}&ad=a.xlsx`, xlsx);
    expect((await rpc(admin, "lokasyon:eslesmeExcelOku", yanlisAmac.json.id)).durum).toBe(404);
    // tek sütunlu dosya → anlaşılır hata
    const wb2 = new ExcelJS.Workbook(); wb2.addWorksheet("s").addRow(["Sadece"]);
    const y2 = await yukle(yazar, "amac=lokasyon&ad=tek.xlsx", Buffer.from(await wb2.xlsx.writeBuffer()));
    expect((await rpc(yazar, "lokasyon:eslesmeExcelOku", y2.json.id)).durum).toBe(422);
    // toplu kayıt önizlemedeki satırlarla
    const kayit = await rpc(yazar, "lokasyon:eslesmeTopluKaydet", o.onerilenAd, o.eslesen.map((e: any) => ({ kod: e.kod, ad: e.hariciAd })));
    expect(kayit.json.sonuc).toMatchObject({ kaynakAd: "Zirve Magazalar", yazilan: 2 });
  });
});
