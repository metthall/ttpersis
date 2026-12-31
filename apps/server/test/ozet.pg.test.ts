import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, anaOzet as sqliteOzet, ekle as sqliteEkle } from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Ana sayfa özeti — gerçek PostgreSQL", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_ozt_${Date.now().toString(36)}`;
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
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("EŞİTLİK: ay özeti SQLite ile aynı; kapsam dışı firma görünmez; izin ve doğrulama", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-ozt-"));
    const vt = new Veritabani(join(klasor, "p.db"), { kullanici: "admin" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KX", unvan: "Örnek Firma X A.Ş." });
      const s1 = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez" });
      const veri = [
        { ise_giris: "2026-12-03", isten_cikis: null, iban: null, ad: "Personel A" },
        { ise_giris: "2025-01-10", isten_cikis: "2026-12-15", iban: "TR000000000000000000000001", ad: "Personel B" },
        { ise_giris: "2025-01-10", isten_cikis: null, iban: "TR000000000000000000000002", ad: "Personel C" },
      ];
      let n = 0;
      for (const v of veri) {
        n++;
        const tc = `1${String(n).padStart(10, "0")}`;
        sqliteEkle(vt, "personel", { firma_id: f, sube_id: s1, ad: v.ad, soyad: "Örnek", tc_kimlik_no: tc, ise_giris: v.ise_giris, isten_cikis: v.isten_cikis, iban: v.iban, ucret_kurus: 4000000 } as never);
        await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, isten_cikis, iban, ucret_kurus) VALUES ($1,$2,$3,'Örnek',$4,$5,$6,$7,4000000)", [fX, sX, v.ad, tc, v.ise_giris, v.isten_cikis, v.iban]);
      }
      const norm = (o: any) => o.firmalar.filter((x: any) => x.kod === "KX" || x.firmaId === fX).map(({ firmaId, kod, unvan, ...r }: any) => r);
      for (const [y, a] of [[2026, 12], [2026, 11], [2025, 2]] as const) {
        const p = (await rpc(admin, "ozet:ana", y, a)).json.sonuc;
        const sq = sqliteOzet(vt, y, a);
        expect(p).toMatchObject({ yil: y, ay: a });
        const pf = p.firmalar.find((x: any) => x.firmaId === fX), sf = sq.firmalar.find((x) => x.kod === "KX")!;
        const { firmaId: _a, kod: _b, unvan: _c, ...pr } = pf; const { firmaId: _d, kod: _e, unvan: _f, ...sr } = sf as any;
        expect(pr, `${y}-${a}`).toEqual(sr);
      }
      void norm;
      expect((await rpc(admin, "ozet:ana", 2026, 12)).json.sonuc.firmalar.find((x: any) => x.firmaId === fX)).toMatchObject({ kisi: 3, giris: 1, cikis: 1, ibanEksik: 1 });
      // kapsam: yalnız Y firması yetkili kullanıcı X'i görmez
      const y = await kullanici("ozt.y", "FIRMA_GORUNTULEYICI", [fY]);
      const g = (await rpc(y, "ozet:ana", 2026, 12)).json.sonuc.firmalar.map((x: any) => x.firmaId);
      expect(g).toContain(fY); expect(g).not.toContain(fX);
      expect((await rpc(admin, "ozet:ana", "x", 1)).durum).toBe(422);
      expect((await rpc(admin, "ozet:ana", 2026)).durum).toBe(422);
      // ayrıntı özeti: kapsam dışı firma 403, yetkili firma dolu döner
      expect((await rpc(y, "ozet:ayrinti", 2026, 12, fX)).durum).toBe(403);
      const ayr = (await rpc(admin, "ozet:ayrinti", 2026, 12, fX)).json.sonuc;
      expect(ayr.trend).toHaveLength(6);
      expect(ayr.subeler).toHaveLength(1);
      expect(ayr.hareketler.girisler).toHaveLength(1);
      expect(ayr.hareketler.cikislar).toHaveLength(1);
    } finally { vt.kapat(); try { rmSync(klasor, { recursive: true, force: true }); } catch { /* kilit */ } }
  });

  it("Ana sayfa widget düzeni ve tembel veri: kullanıcı izolasyonu, doğrulama, izin süzmesi, DB_DISLANAN", async () => {
    expect(DB_DISLANAN).toContain("kullanici_ana_duzen");
    expect((await rpc(admin, "ozet:duzenGetir")).json.sonuc).toBeNull();
    const ornekDuzen = {
      profil: "bordro",
      duzen: [{ oid: "w1", wid: "kpi-personel", w: 3, h: 1, x: 9, y: 2, ayar: { baslik: "Ekip" } }],
      notMetin: "Örnek kontrol notu",
    };
    const kayit = await rpc(admin, "ozet:duzenKaydet", ornekDuzen);
    expect(kayit.durum).toBe(200);
    expect((await rpc(admin, "ozet:duzenGetir")).json.sonuc).toMatchObject({
      profil: "bordro",
      notMetin: "Örnek kontrol notu",
      duzen: [{ oid: "w1", wid: "kpi-personel", w: 3, h: 1, x: 9, y: 2, ayar: { baslik: "Ekip" } }],
    });
    expect((await rpc(admin, "ozet:duzenKaydet", { profil: "yonetici", duzen: [{ oid: "w1", wid: "prim-kota", w: 4, h: 2, x: 10, y: 1, ayar: {} }], notMetin: "" })).durum).toBe(422);
    expect((await rpc(admin, "ozet:duzenKaydet", { profil: "", duzen: [], notMetin: "" })).durum).toBe(422);
    expect((await rpc(admin, "ozet:duzenKaydet", { profil: "yonetici", duzen: [], notMetin: "x".repeat(4001) })).durum).toBe(422);
    expect((await rpc(admin, "ozet:duzenKaydet", { profil: "yonetici", duzen: [{ oid: "big", wid: "hizli-not", w: 4, h: 2, ayar: { dev: "a".repeat(70000) } }], notMetin: "" })).durum).toBe(422);

    const gizli = await kullanici("ozt.gizli", "HAZIR_YALNIZ_GORUNTULE_GIZLI", [fX]);
    expect((await rpc(gizli, "ozet:duzenGetir")).json.sonuc).toBeNull(); // kullanıcı izolasyonu
    expect((await rpc(gizli, "ozet:widgetVeri", 2026, 12, fY, ["takvim"])).durum).toBe(403);
    const vGizli = (await rpc(gizli, "ozet:widgetVeri", 2026, 12, fX, ["tesvik", "aydanAyaFark", "primKota", "magazaReel", "demografi", "takvim"])).json.sonuc;
    expect(vGizli.tesvik).toBeNull();
    expect(vGizli.aydanAyaFark).toBeNull();
    expect(vGizli.primKota).toBeNull();
    expect(vGizli.magazaReel).toBeNull();
    expect(Array.isArray(vGizli.takvim)).toBe(true);
    expect(vGizli.demografi).toBeTruthy();

    const vAdmin = (await rpc(admin, "ozet:widgetVeri", 2026, 12, fX, ["puantajIsi", "subelerTumu", "sunucuNabiz", "onayKuyrugu", "belgeStudyo", "veriModeli", "trendUzun"])).json.sonuc;
    expect(vAdmin.puantajIsi).toHaveLength(31);
    expect(vAdmin.subelerTumu.length).toBeGreaterThanOrEqual(1);
    expect(vAdmin.sunucuNabiz.dbMs).toBeGreaterThanOrEqual(0);
    expect(vAdmin.onayKuyrugu).toBeTruthy();
    expect(vAdmin.belgeStudyo).toBeTruthy();
    expect(vAdmin.veriModeli).toBeTruthy();
    expect(vAdmin.trendUzun).toHaveLength(12);
    expect("tesvik" in vAdmin).toBe(false); // istenmeyen anahtar yüklenmedi
  });
});
