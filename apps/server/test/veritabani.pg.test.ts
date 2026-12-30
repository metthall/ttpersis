import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import type { Denetim } from "../src/rotalar/veritabani.js";
import { diskTahmini } from "../src/rotalar/veritabani.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { boyutYaz, sorguIzle, yavasSorguYaz } from "../src/vt-izleme.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yönetim sayfası > Veritabanı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", klasor: string;
  const sema = `t_vt_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null, metin: m };
  }
  const giris = async (ad: string, eski: string) => {
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: eski });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
  };
  const oku = async () => { const r = await http("GET", "/api/veritabani?taze=1", admin); expect(r.durum, r.metin).toBe(200); return r.json; };
  const satir = (d: { denetimler: Denetim[] }, kod: string) => d.denetimler.find((x) => x.kod === kod)!;

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "vt-SIR-"));
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    sorguIzle(havuz);
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await giris("admin", (await ilkYoneticiOlustur(havuz, AYAR))!.parola);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "gor.untule", adSoyad: "Personel A", rol: "GORUNTULEYICI", firmalar: [], tumFirmalar: true });
    goruntuleyici = await giris("gor.untule", o.json.geciciParola);
    vi.stubEnv("TT_BACKUP_DIR", klasor);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    rmSync(klasor, { recursive: true, force: true });
  });

  it("yalnız yönetici; her alan döner; parola ve klasör yolu yanıtta yok", async () => {
    for (const [y, u, g] of [["GET", "/api/veritabani"], ["GET", "/api/veritabani/ozet"], ["POST", "/api/veritabani/denetim", {}], ["POST", "/api/veritabani/bakim", { tablo: "firma" }]] as const) {
      expect((await http(y, u, undefined, g)).durum, u).toBe(401);
      expect((await http(y, u, goruntuleyici, g)).durum, u).toBe(403);
    }
    const r = await http("GET", "/api/veritabani?taze=1", admin);
    expect(r.durum, r.metin).toBe(200);
    expect(new Set(r.json.denetimler.map((x: Denetim) => x.alan))).toEqual(new Set(["performans", "kapasite", "bakim", "yedek", "butunluk", "guvenlik", "yapi"]));
    expect(r.metin).not.toContain("SIR"); expect(r.metin).not.toContain(process.env.TT_DB_PASSWORD!.length > 3 ? process.env.TT_DB_PASSWORD! : "SIR");
    expect(satir(r.json, "surum").durum).toBe("iyi");
    expect(satir(r.json, "denetim-izi").durum).toBe("iyi");
    const ozet = await http("GET", "/api/veritabani/ozet", admin);
    expect(ozet.json).toEqual({ sorun: r.json.sorun, kotu: r.json.kotu, okunamayan: r.json.okunamayan });
  });

  it("geri yükleme denemesinin sonucu görünür", async () => {
    writeFileSync(join(klasor, "prova-durum.json"), JSON.stringify({ tamam: false, zaman: new Date().toISOString(), sonBasari: null, sureSn: null }));
    expect(satir(await oku(), "prova").durum).toBe("kotu");
    writeFileSync(join(klasor, "prova-durum.json"), JSON.stringify({ tamam: true, zaman: new Date().toISOString(), sonBasari: null, sureSn: 12 }));
    expect(satir(await oku(), "prova")).toMatchObject({ durum: "iyi", deger: "Bugün başarılı" });
  });

  it("yavaş sorgu değersiz yazılır, ikinci yazım üstüne eklenir", async () => {
    for (let i = 0; i < 2; i++) { await havuz.query("SELECT pg_sleep(0.55), $1::text AS a, 'SIR-sabit' AS b", ["SIR-parametre"]); await yavasSorguYaz(havuz); }
    const d = await oku(), y = d.yavas.filter((x: { sorgu: string }) => x.sorgu.includes("pg_sleep"));
    expect(y).toHaveLength(1);
    expect(y[0]).toMatchObject({ sorgu: "SELECT pg_sleep(?), $1::text AS a, ? AS b", adet: 2 });
    expect(satir(d, "yavas").durum).toBe("iyi"); // iki kez: henüz uyarı değil
  });

  it("bir tablo kilitliyken sayfa açılır; okunamayan satır bilinmiyor olur, iyi sayılmaz", async () => {
    const q = await havuz.connect();
    try {
      await q.query("BEGIN; LOCK TABLE vt_yavas_sorgu, firma IN ACCESS EXCLUSIVE MODE");
      const d = await oku();
      expect(satir(d, "yavas").durum).toBe("bilinmiyor");
      expect(satir(d, "olu").durum).toBe("bilinmiyor");
      expect(d).toMatchObject({ yavas: null, tablolar: null }); expect(d.okunamayan).toBeGreaterThanOrEqual(3);
      expect(satir(d, "surum").durum).toBe("iyi");
    } finally { await q.query("ROLLBACK"); q.release(); }
  });

  it("zamanı geçmiş yedek yolunda görünmez", async () => {
    vi.stubEnv("TT_BACKUP_PASSWORD", "uydurma-yedek-parolasi-1"); vi.stubEnv("TT_YEDEK_ZAMANLAYICI", ""); vi.stubEnv("TT_YEDEK_UYARI_BEKLEME_DK", "0");
    const yaz = (gun: number) => writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ tamam: true, zaman: new Date(Date.now() - gun * 86_400_000).toISOString() }));
    expect(satir(await oku(), "yedek").durum).toBe("dikkat"); // açık ama hiç alınmamış
    yaz(3); expect(satir(await oku(), "yedek").durum).toBe("dikkat");
    yaz(0); expect(satir(await oku(), "yedek").durum).toBe("iyi");
  });

  it("boyut günde bir yazılır; büyüme, indeks adayı ve disk tahmini buradan çıkar", async () => {
    expect(await boyutYaz(havuz)).toBe(true);
    expect(await boyutYaz(havuz)).toBe(false);
    await havuz.query("INSERT INTO vt_boyut (gun, tablo, satir, boyut, tarama) SELECT current_date - g, 'satis_gunluk', 500000, 0, (10 - g) * 60 * 500000::bigint FROM generate_series(1, 5) g");
    const d = await oku();
    expect(satir(d, "tarama")).toMatchObject({ durum: "dikkat", deger: "satis_gunluk" });
    expect(satir(d, "buyume").deger).toContain("5 günde +");
    expect((await diskTahmini(havuz)).gun).toBeNull();
    await havuz.query("INSERT INTO metrics (zaman, acilis, db_ms, bellek_mb, bos_bellek_mb, bos_disk_mb) SELECT now() - make_interval(days => g), now(), 1, 1, 1, 10000 + g * 100 FROM generate_series(0, 19) g");
    expect(await diskTahmini(havuz)).toEqual({ gun: 100, olcumGunu: 20 });
  });

  it("bütünlük denetimi çalışır, sonucu saklanır, bozuk satış özeti yakalanır", async () => {
    expect(satir(await oku(), "denetim").durum).toBe("bilgi");
    const r = await http("POST", "/api/veritabani/denetim", admin, {});
    expect(r.durum, r.metin).toBe(200);
    expect(r.json.hatali).toBe(0);
    expect(satir(await oku(), "denetim").durum).toBe("iyi");
    expect((await havuz.query("SELECT 1 FROM denetim_izi WHERE olay = 'VERI_KONTROLU'")).rowCount).toBe(1);
    await havuz.query("INSERT INTO satis_magaza (id, ad) VALUES (1, 'Mağaza A')");
    await havuz.query("INSERT INTO satis_dosya (id, yil, ay, tur, durum, dosya_adi, satir, kaydeden) VALUES (1, 2026, 1, 'satis', 'ONAYLI', 'a', 1, 'admin')");
    await havuz.query("INSERT INTO satis_gunluk VALUES (1, '2026-01-05', 'S1', 'S1', 'Personel A', 1, 1, 1, 100, 0, 100)");
    expect((await http("POST", "/api/veritabani/denetim", admin, {})).json.hatali).toBe(1);
    const d = await oku();
    expect(satir(d, "denetim").durum).toBe("kotu");
    expect(d.butunluk.sonuc).toMatchObject([{ kod: "satis-ozet", adet: 1, ornekler: ["satis_dosya #1"] }]);
  });

  it("bakım: tablo adı doğrulanır, arka planda biter, denetim izine yazılır", async () => {
    expect((await http("POST", "/api/veritabani/bakim", admin, { tablo: "yok\"; DROP TABLE firma; --" })).durum).toBe(404);
    expect((await http("POST", "/api/veritabani/bakim", admin, { tablo: 5 })).durum).toBe(422);
    expect((await http("POST", "/api/veritabani/bakim", admin, { tablo: "firma" })).durum).toBe(202);
    await vi.waitFor(async () => expect((await oku()).bakim).toMatchObject({ tablo: "firma", tamam: true }), { timeout: 10_000 });
    expect((await havuz.query("SELECT yeni FROM denetim_izi WHERE olay = 'VERITABANI_BAKIMI'")).rows).toEqual([{ yeni: { tablo: "firma" } }]);
  });
});
