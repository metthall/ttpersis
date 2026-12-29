// Cihaz onayı uçtan uca: kapı, istek, onay, kaldırma, sınırlar. Uzak bilgisayar, bağlantının uzak adresi değiştirilerek taklit edilir.
import { request } from "node:http";
import type { Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { cihazOnayla, sinirAyarla } from "../src/cihaz.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, KONSOL_YAPAN, sha256, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471", SUNUCU = "127.0.0.1", PC1 = "192.0.2.20", PC2 = "192.0.2.21";

describe.skipIf(!process.env.TT_DB_PASSWORD)("cihaz onayı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, port = 0, uzak = SUNUCU, admin = "";
  const sema = `t_cih_${Date.now().toString(36)}`;

  type Yanit = { durum: number; json: any; metin: string; cerez: Record<string, string>; ham: string[] };
  type Secenek = { ip?: string; govde?: unknown; bearer?: string; cerez?: Record<string, string>; csrf?: string; baslik?: Record<string, string> };
  const http = (yontem: string, yol: string, o: Secenek = {}): Promise<Yanit> => new Promise((coz, red) => {
    uzak = o.ip ?? SUNUCU;
    const veri = o.govde === undefined ? undefined : JSON.stringify(o.govde);
    const r = request({ host: "127.0.0.1", port, method: yontem, path: yol, agent: false, headers: {
      ...(veri ? { "content-type": "application/json", "content-length": Buffer.byteLength(veri) } : {}),
      ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}), ...(o.csrf ? { "x-csrf-token": o.csrf } : {}),
      ...(o.cerez ? { cookie: Object.entries(o.cerez).map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...o.baslik } }, (y) => {
      let metin = "";
      y.setEncoding("utf8").on("data", (d) => (metin += d)).on("end", () => {
        let json: any = null;
        try { json = JSON.parse(metin); } catch { /* sayfa */ }
        const ham = y.headers["set-cookie"] ?? [];
        coz({ durum: y.statusCode!, json, metin, ham, cerez: Object.fromEntries(ham.map((x) => x.split(";")[0]!.split("=") as [string, string])) });
      });
    });
    r.on("error", red); r.end(veri);
  });
  const giris = (o: Secenek = {}) => http("POST", "/api/oturum", { ...o, govde: { kullaniciAdi: "admin", parola: PAROLA } });
  const liste = async () => (await http("GET", "/api/cihazlar", { bearer: admin })).json.liste as { id: number; ad: string; durum: string; kod: string | null }[];
  const SAYFA = { accept: "text/html,application/xhtml+xml" };

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    s.server.prependListener("connection", (c: Socket) => { Object.defineProperty(c, "remoteAddress", { value: uzak }); });
    durdur = s.durdur;
    port = (await s.baslat()).port;
    const ilk = (await ilkYoneticiOlustur(havuz, AYAR))!;
    const g = await http("POST", "/api/oturum", { govde: { kullaniciAdi: ilk.kullaniciAdi, parola: ilk.parola } });
    await http("POST", "/api/ben/parola", { bearer: g.json.belirtec, govde: { eski: ilk.parola, yeni: PAROLA } });
    admin = (await giris()).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  let pc1: Record<string, string> = {}, oturum1: Record<string, string> = {}, csrf1 = "";

  it("kapalıyken herkes giriş sayfasına ulaşır; istek kaydı açılmaz", async () => {
    expect((await http("GET", "/admin/", { ip: PC1, baslik: SAYFA })).metin).toContain("Sunucu Yönetimi");
    expect((await http("POST", "/api/cihaz/istek", { ip: PC1, govde: { ad: "x" } })).json).toEqual({ durum: "onayli" });
    expect(await liste()).toEqual([]);
  });

  it("onayı başka bilgisayardan açan kişi kilitlenmez: tarayıcısı aynı anda onaylanır", async () => {
    const g = await giris({ ip: PC1 });
    oturum1 = g.cerez; csrf1 = g.json.csrf;
    expect((await http("PUT", "/api/cihazlar/ayar", { ip: PC1, cerez: oturum1, csrf: csrf1, govde: { acik: true } })).durum).toBe(422); // ad gerekir
    const r = await http("PUT", "/api/cihazlar/ayar", { ip: PC1, cerez: oturum1, csrf: csrf1, govde: { acik: true, ad: " Metin  ofis " } });
    expect(r.durum, r.metin).toBe(200);
    expect(r.json).toMatchObject({ acik: true, sunucuda: false, liste: [{ ad: "Metin ofis", durum: "ONAYLI", bu: true }] });
    expect(r.ham[0]).toMatch(/^tt_cihaz=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=34560000$/);
    pc1 = r.cerez;
    expect((await http("GET", "/api/ben", { ip: PC1, cerez: { ...oturum1, ...pc1 } })).durum).toBe(200);
    expect((await http("GET", "/api/ben", { ip: "192.0.2.99", cerez: { ...oturum1, ...pc1 } })).durum).toBe(200); // IP değişse de tanınır
    expect((await havuz.query("SELECT anahtar_ozeti FROM cihaz")).rows).toEqual([{ anahtar_ozeti: sha256(pc1.tt_cihaz!) }]);
  });

  it("onaysız bilgisayara her yol kapalı: sayfa, giriş, program uçları, dış API, sağlık; başlıkla ya da çalınmış oturumla geçilmez", async () => {
    for (const yol of ["/", "/admin/", "/admin", "/uygulama/", "/olmayan"]) {
      const r = await http("GET", yol, { ip: PC2, baslik: SAYFA });
      expect(r.durum, yol).toBe(403); expect(r.metin, yol).toContain("Bu bilgisayar onaylı değil"); expect(r.metin, yol).not.toContain("Yönetici olarak gir");
    }
    for (const b of [{}, { "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", host: "localhost" }] as Record<string, string>[]) {
      for (const [y, yol] of [["POST", "/api/oturum"], ["GET", "/api/ben"], ["GET", "/api/saglik"], ["GET", "/api/v1"], ["GET", "/api/v1/personel"], ["POST", "/api/rpc/kayit:liste"], ["GET", "/api/cihazlar"], ["PUT", "/api/cihazlar/ayar"], ["GET", "/uygulama.js"], ["GET", "/assets/x.js"], ["GET", "/api/google/donus"], ["GET", "//api/ben"], ["GET", "/api/cihaz/durum/"]] as const) {
        const r = await http(y, yol, { ip: PC2, bearer: admin, cerez: { ...oturum1, tt_cihaz: "uydurma" }, baslik: b, govde: y === "GET" ? undefined : { kullaniciAdi: "admin", parola: PAROLA, acik: false } });
        expect([r.durum, r.json?.hata], `${y} ${yol}`).toEqual([403, "cihaz-onaysiz"]);
      }
    }
    for (const yol of ["/cihaz.js", "/stil.css", "/logo.svg"]) expect((await http("GET", yol, { ip: PC2 })).durum, yol).toBe(200);
  });

  it("istek → kod → onay → giriş; aynı tarayıcı aynı kodu alır, onaydan önce giremez", async () => {
    expect((await http("GET", "/api/cihaz/durum", { ip: PC2 })).json).toEqual({ durum: "yok" });
    expect((await http("POST", "/api/cihaz/istek", { ip: PC2, govde: { ad: " " } })).durum).toBe(422);
    const r = await http("POST", "/api/cihaz/istek", { ip: PC2, govde: { ad: "Muhasebe" } });
    expect(r.durum, r.metin).toBe(201);
    expect(r.json).toEqual({ durum: "bekliyor", ad: "Muhasebe", kod: expect.stringMatching(/^[A-HJKMNP-Z2-9]{6}$/) });
    const pc2 = r.cerez;
    expect((await http("POST", "/api/cihaz/istek", { ip: PC2, cerez: pc2, govde: { ad: "Başka" } })).json).toEqual(r.json);
    expect((await giris({ ip: PC2, cerez: pc2 })).json.hata).toBe("cihaz-onaysiz");
    const c = (await liste()).find((x) => x.durum === "BEKLIYOR")!;
    expect(c.kod).toBe(r.json.kod);
    expect((await http("POST", `/api/cihazlar/${c.id}/onayla`, { bearer: admin, govde: {} })).durum).toBe(200);
    expect((await http("POST", `/api/cihazlar/${c.id}/onayla`, { bearer: admin, govde: {} })).durum).toBe(404); // ikinci kez onaylanmaz
    expect((await http("GET", "/api/cihaz/durum", { ip: PC2, cerez: pc2 })).json).toEqual({ durum: "onayli" });
    const sayfa = await http("GET", "/admin/", { ip: PC2, cerez: pc2, baslik: SAYFA });
    expect(sayfa.metin).toContain("Yönetici olarak gir"); expect(sayfa.cerez.tt_cihaz).toBe(pc2.tt_cihaz); // süre yenilenir
    const g = await giris({ ip: PC2, cerez: pc2 });
    expect(g.durum).toBe(200);

    // Kaldırılınca: oturum kapanır, kapı da kapanır; aynı çerez yeniden tanınmaz.
    expect((await http("POST", `/api/cihazlar/${c.id}/kaldir`, { bearer: admin, govde: {} })).durum).toBe(200);
    expect((await http("GET", "/api/ben", { ip: PC2, cerez: { ...pc2, ...g.cerez } })).json.hata).toBe("cihaz-onaysiz");
    expect((await http("GET", "/api/ben", { cerez: g.cerez })).durum).toBe(401); // sunucu bilgisayarından bile oturum geçersiz
    expect((await http("GET", "/api/cihaz/durum", { ip: PC2, cerez: pc2 })).json).toEqual({ durum: "yok" });
  });

  it("kendi bilgisayarını kaldırmak ek onay ister; sunucu bilgisayarı her zaman girer", async () => {
    const id = (await liste())[0]!.id, o = { ip: PC1, cerez: { ...oturum1, ...pc1 }, csrf: csrf1 };
    expect((await http("POST", `/api/cihazlar/${id}/kaldir`, { ...o, govde: {} })).json.hata).toBe("kendi-cihazi");
    expect((await http("POST", `/api/cihazlar/${id}/kaldir`, { ...o, govde: { onay: true } })).durum).toBe(200);
    expect((await http("GET", "/api/ben", o)).json.hata).toBe("cihaz-onaysiz");
    expect((await giris()).durum).toBe(200);
  });

  it("istek sayısı sınırlı, eski istek düşer; konsoldan onay ve kapatma çalışır", async () => {
    let son!: Yanit;
    for (let i = 0; i < 5; i++) { son = await http("POST", "/api/cihaz/istek", { ip: PC2, govde: { ad: `PC ${i}` } }); expect(son.durum).toBe(201); }
    expect((await http("POST", "/api/cihaz/istek", { ip: PC2, govde: { ad: "fazla" } })).durum).toBe(429);
    await havuz.query("INSERT INTO cihaz (ad, anahtar_ozeti, ip) SELECT 'd', 'o' || i, '198.51.100.' || i FROM generate_series(1, 45) i");
    expect((await http("POST", "/api/cihaz/istek", { ip: PC1, govde: { ad: "fazla" } })).durum).toBe(429); // toplam sınır
    await havuz.query("DELETE FROM cihaz WHERE anahtar_ozeti LIKE 'o%'");

    await cihazOnayla(havuz, { kod: son.json.kod }, KONSOL_YAPAN, null);
    expect((await http("GET", "/api/cihaz/durum", { ip: PC2, cerez: son.cerez })).json).toEqual({ durum: "onayli" }); // sunucu haberdar olur
    expect((await giris({ ip: PC2, cerez: son.cerez })).durum).toBe(200);

    await havuz.query("UPDATE cihaz SET istek_zamani = now() - interval '25 hours' WHERE durum = 'BEKLIYOR'");
    const eskiler = (await havuz.query("SELECT kod FROM cihaz WHERE durum = 'BEKLIYOR'")).rows;
    await expect(cihazOnayla(havuz, { kod: eskiler[0].kod }, KONSOL_YAPAN, null)).rejects.toMatchObject({ durum: 404 });
    expect((await liste()).map((x) => x.ad)).toEqual(["PC 4"]);
    expect((await http("POST", "/api/cihaz/istek", { ip: PC2, govde: { ad: "yeni" } })).durum).toBe(201);

    await sinirAyarla(havuz, false, KONSOL_YAPAN, null);
    expect((await http("PUT", "/api/cihazlar/ayar", { bearer: admin, govde: { acik: false } })).json.acik).toBe(false);
    expect((await http("GET", "/admin/", { ip: PC1, baslik: SAYFA })).durum).toBe(200);
  });

  it("her değişiklik denetim izinde; anahtar ve kod yazılmaz", async () => {
    const iz = (await havuz.query("SELECT kullanici, olay, eski, yeni FROM denetim_izi WHERE olay LIKE 'CIHAZ%' ORDER BY id")).rows;
    expect(iz.map((x) => [x.olay, x.kullanici === KONSOL_YAPAN])).toEqual([
      ["CIHAZ_ONAYLANDI", false], ["CIHAZ_ONAYI_DEGISTI", false], ["CIHAZ_ONAYLANDI", false], ["CIHAZ_KALDIRILDI", false], ["CIHAZ_KALDIRILDI", false],
      ["CIHAZ_ONAYLANDI", true], ["CIHAZ_ONAYI_DEGISTI", true]]);
    expect(Object.keys(iz[2].yeni).sort()).toEqual(["ad", "ip"]);
  });
});
