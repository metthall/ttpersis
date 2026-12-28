/**
 * Genel Excel'den PERSONEL aktarımı (ice personel türü): masaüstü (SQLite, packages/db) ile sunucu (PostgreSQL) AYNI dosyada aynı sonucu vermeli.
 * Karşılaştırılan: önizleme satırları (durum, özet, hatalar, uyarılar, gösterilen değerler), uygulamadan sonra kartlar (kuruş dahil),
 * kişi kartı ve işe giriş geçmişi. Ayrıca: yetki, firma kapsamı, ikinci uygulama çoğaltmaz, denetim izi.
 * Excel ile yeniden işe giriş: istihdam.pg.test.ts.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { Veritabani, ekle as sqliteEkle, iceDenetle, iceUygula } from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

const BASLIKLAR = ["TC", "Ad", "Soyad", "Giriş", "Şube", "Ücret", "Net/Brüt", "Çıkış"];
const SATIRLAR: Array<Array<string | number | null>> = [
  ["10000000214", "Personel N", "Örnek", "2026-03-02", "01", 40000.5, "NET", null],     // 2: yeni, tam
  ["10000000382", "Personel M", "Örnek", "2026-02-02", "1", null, null, null],           // 3: yeni, ücret boş → asgari ücret
  ["10000000146", "Personel A", "Örnek", "2026-01-05", "01", 45000, "NET", null],        // 4: var olan, ücret değişiyor
  ["123", "Personel Z", "Örnek", "2026-03-02", "01", 30000, "NET", null],                // 5: geçersiz TC
  ["10000000348", "Personel Q", "Örnek", "2026-03-02", "99", 30000, "NET", null],        // 6: böyle şube yok
  ["10000000214", "Personel N", "Örnek", "2026-03-02", "01", 40000.5, "NET", null],      // 7: aynı TC aynı şube tekrar
  ["10000000146", "Personel A", "Örnek", "2026-01-05", "01", 45000, "NET", null],        // 8: var olan, tekrar (ikinci kez)
];
const ESLESME = {
  tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 }, ise_giris: { sutun: 3 }, sube: { sutun: 4 }, ucret: { sutun: 5 },
  tahakkuk_sekli: { sutun: 6 }, isten_cikis: { sutun: 7 },
};
const kaynakOlustur = (satirlar = SATIRLAR) => ({
  dosya: "uydurma.xlsx", sayfalar: ["Sayfa1"], sayfa: "Sayfa1", baslikSatiri: 1, basliklar: BASLIKLAR,
  satirlar: satirlar.map((h, i) => ({ no: i + 2, h })),
});
const secim = (guncelle: boolean) => ({ tur: "personel" as const, guncelle, bosUcreteAsgari: true, eslesme: ESLESME });

describe.skipIf(!process.env.TT_PG_PASSWORD)("Excel personel aktarımı — masaüstü ve sunucu aynı sonucu verir", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", dar = "";
  let kaynak: unknown = null;
  const isci = { cagir: async () => kaynak, durdur: () => undefined } as never;
  const sema = `t_icp_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  const klasor = mkdtempSync(join(tmpdir(), "ice-personel-"));
  const vt = new Veritabani(join(klasor, "b.db"), { kullanici: "test" });
  let fS = 0;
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
  async function yukle(firmaId: number): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=excel&ad=ice.xlsx&firmaId=${firmaId}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  const oku = async (k: unknown, firmaId = fA) => { kaynak = k; return (await rpc(admin, "ice:oku", await yukle(firmaId))).json.sonuc; };
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    vt.migrasyonUygula();
    fS = sqliteEkle(vt, "firma", { kod: "PA", unvan: "Örnek Firma A A.Ş." });
    const sS = sqliteEkle(vt, "sube", { firma_id: fS, kod: "01", ad: "Merkez", sgk_sicil_no: "1", isveren_istisna_orani: "0.02" });
    sqliteEkle(vt, "personel", { firma_id: fS, sube_id: sS, ad: "Personel A", soyad: "Örnek", ise_giris: "2026-01-05", ucret_kurus: 4000000, tc_kimlik_no: "10000000146", tahakkuk_sekli: "NET" });

    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sA = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no, isveren_istisna_orani) VALUES ($1,'01','Merkez','1','0.02') RETURNING id", [fA]))[0].id;
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, tahakkuk_sekli) VALUES ($1,$2,'Personel A','Örnek','2026-01-05',4000000,'10000000146','NET')", [fA, sA]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    dar = await kullanici("icp.goruntule", "GORUNTULEYICI", [fA]);
  }, 60_000);
  afterAll(async () => {
    vt.kapat(); rmSync(klasor, { recursive: true, force: true });
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const sade = (d: any) => d.satirlar.map((x: any) => ({ id: x.id, durum: x.durum, ozet: x.ozet, hatalar: x.hatalar, uyarilar: x.uyarilar, degerler: x.degerler, kisi: x.kisi }));
  const kartlarSqlite = () => vt.tum<any>(
    `SELECT p.tc_kimlik_no AS tc, p.ad, p.soyad, p.ise_giris, s.kod AS sube, p.ucret_kurus, p.tahakkuk_sekli, p.ucret_sekli, p.ucret_tipi, p.grup,
            (SELECT count(*) FROM kisi k WHERE k.tc_kimlik_no = p.tc_kimlik_no) AS kisi,
            (SELECT count(*) FROM personel_gecmis g WHERE g.personel_id = p.id AND g.tur = 'GİRİŞ') AS giris
       FROM personel p JOIN sube s ON s.id = p.sube_id ORDER BY p.tc_kimlik_no`).map((r) => ({ ...r, ucret_kurus: Number(r.ucret_kurus), kisi: Number(r.kisi), giris: Number(r.giris) }));
  const kartlarPg = async () => (await sql(
    `SELECT p.tc_kimlik_no AS tc, p.ad, p.soyad, to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris, s.kod AS sube, p.ucret_kurus, p.tahakkuk_sekli, p.ucret_sekli, p.ucret_tipi, p.grup,
            (SELECT count(*) FROM kisi k WHERE k.tc_kimlik_no = p.tc_kimlik_no) AS kisi,
            (SELECT count(*) FROM personel_gecmis g WHERE g.personel_id = p.id AND g.tur = 'GİRİŞ') AS giris
       FROM personel p JOIN sube s ON s.id = p.sube_id ORDER BY p.tc_kimlik_no`)).map((r) => ({ ...r, ucret_kurus: Number(r.ucret_kurus), kisi: Number(r.kisi), giris: Number(r.giris) }));

  it("önizleme: 'güncelle' kapalı ve açık iki durumda satır satır aynı", async () => {
    const k = kaynakOlustur();
    const o = await oku(k);
    for (const g of [false, true]) {
      const m = sade(iceDenetle(vt, fS, k as never, secim(g)));
      const sv = (await rpc(admin, "ice:denetle", fA, o.anahtar, secim(g)));
      expect(sv.durum, JSON.stringify(sv.json)).toBe(200);
      const p = sade(sv.json.sonuc);
      expect(p, `güncelle=${g}`).toEqual(m);
      // durumlar beklenen gibi mi (testin kendisi boş geçmesin)
      const durum = (x: any[]) => x.map((r) => r.durum);
      expect(durum(m)).toEqual(g ? ["YENİ", "YENİ", "GÜNCELLE", "HATA", "HATA", "HATA", "HATA"] : ["YENİ", "YENİ", "AYNI", "HATA", "HATA", "HATA", "HATA"]);
    }
  });

  it("uygulama: kartlar, kuruşlar, kişi kartı ve işe giriş geçmişi aynı; ikinci uygulama çoğaltmaz; denetim izi var", async () => {
    const k = kaynakOlustur();
    const anahtar = (await oku(k)).anahtar;
    const idler = [2, 3, 4];
    const ms = iceUygula(vt, fS, k as never, secim(true), idler);
    const ps = await rpc(admin, "ice:uygula", fA, anahtar, secim(true), idler);
    expect(ps.durum, JSON.stringify(ps.json)).toBe(200);
    expect(ps.json.sonuc).toMatchObject({ eklenen: ms.eklenen, guncellenen: ms.guncellenen });
    expect(ms).toMatchObject({ eklenen: 2, guncellenen: 1 });
    const sk = kartlarSqlite(), pk = await kartlarPg();
    expect(pk).toEqual(sk);
    expect(pk.find((x: any) => x.tc === "10000000382")).toMatchObject({ ucret_tipi: "ASGARİ", kisi: 1, giris: 1 });   // asgari ücret önerisi
    expect(pk.find((x: any) => x.tc === "10000000146")!.ucret_kurus).toBe(4500000);                                  // güncellendi
    // ikinci uygulama çoğaltmaz
    const iki = await rpc(admin, "ice:uygula", fA, anahtar, secim(true), idler);
    expect(iki.json.sonuc).toMatchObject({ eklenen: 0, guncellenen: 0 });
    expect((await sql("SELECT count(*)::int n FROM personel"))[0].n).toBe(3);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo = 'personel'"))[0].n).toBeGreaterThanOrEqual(3);
  });

  it("yetki ve firma kapsamı; Excel ile yeniden işe giriş önizlemede görünür", async () => {
    const anahtar = (await oku(kaynakOlustur())).anahtar;
    expect((await rpc(dar, "ice:uygula", fA, anahtar, secim(true), [2])).durum).toBe(403);
    expect((await rpc(dar, "ice:denetle", fB, anahtar, secim(true))).json.hata).toBe("firma-izni-yok");
    // çıkışlı kişi + sonraki tarihli işe giriş
    await sql("UPDATE personel SET isten_cikis = '2026-02-01' WHERE tc_kimlik_no = '10000000382'");
    const k2 = kaynakOlustur([["10000000382", "Personel M", "Örnek", "2026-06-01", "01", 50000, "NET", null]]);
    const a2 = (await oku(k2)).anahtar;
    const d = (await rpc(admin, "ice:denetle", fA, a2, secim(true))).json.sonuc;
    expect(d.satirlar[0].durum).toBe("YENİDEN İŞE GİRİŞ");   // sunucuda da çalışır (ayrıntılı eşitlik: istihdam.pg.test.ts)
  });
});
