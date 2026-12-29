import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yönetim sayfası > Kayıtlar — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", klasor: string;
  const sema = `t_kyt_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const giris = async (ad: string, eski: string) => {
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: eski });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
  };

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "kayitlar-"));
    mkdirSync(join(klasor, "server"));
    const zaman = new Date().toISOString();
    writeFileSync(join(klasor, "server", "TTPersis.out.log"), `${JSON.stringify({ zaman, seviye: "bilgi", ileti: "sunucu dinliyor" })}\n`);
    writeFileSync(join(klasor, "server", "TTPersis.err.log"), `${JSON.stringify({ zaman, seviye: "hata", ileti: "yedek bitti", cikisKodu: 1 })}\n`);
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await giris("admin", (await ilkYoneticiOlustur(havuz, AYAR))!.parola);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "gor.untule", adSoyad: "Personel A", rol: "GORUNTULEYICI", firmalar: [], tumFirmalar: true });
    goruntuleyici = await giris("gor.untule", o.json.geciciParola);
    vi.stubEnv("TT_LOG_DIR", klasor);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    rmSync(klasor, { recursive: true, force: true });
  });

  it("sorunlar ve tümü; okuma denetim izine yazılır", async () => {
    const r = await http("GET", "/api/sunucu-kayitlari", admin);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ bulundu: true, kesildi: false, sayilar: { hata: 1, uyari: 0, bilgi: 1 }, kayitlar: [{ seviye: "hata", ileti: "yedek bitti", alanlar: [["cikisKodu", "1"]] }] });
    expect((await http("GET", "/api/sunucu-kayitlari?gun=30&tur=tumu", admin)).json.kayitlar).toHaveLength(2);
    expect((await havuz.query("SELECT count(*)::int n FROM denetim_izi WHERE olay='SUNUCU_GUNLUGU_GORULDU'")).rows[0].n).toBe(2);
  });

  it("programdaki Sunucu günlüğü aynı dosyaları okur", async () => {
    const r = await http("POST", "/api/rpc/uygulama:gunluk", admin, { a: [1000] });
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.satirlar.join("\n")).toMatch(/"seviye":"hata","ileti":"yedek bitti","cikisKodu":"1"/);
  });

  it("yalnız yönetici oturumu; geçersiz süzgeç reddedilir", async () => {
    expect((await http("GET", "/api/sunucu-kayitlari")).durum).toBe(401);
    expect((await http("GET", "/api/sunucu-kayitlari", goruntuleyici)).durum).toBe(403);
    for (const q of ["gun=2", "gun=abc", "tur=x"]) expect((await http("GET", `/api/sunucu-kayitlari?${q}`, admin)).durum, q).toBe(422);
  });
});
