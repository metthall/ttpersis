import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD || !process.env.TT_YUK)("Yük ve hız ölçümü — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_yuk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, pA = 0, pB = 0;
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
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146') RETURNING id", [fA, sube]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const N = Number(process.env.TT_YUK_KISI ?? 1200);
  const sure = async <T>(f: () => Promise<T>): Promise<[T, number]> => { const t = performance.now(); const r = await f(); return [r, Math.round(performance.now() - t)]; };
  const yuzde = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;

  it(`YÜK: ${N} personelli firmada ağır bordro okuması sürerken hafif istekler ne kadar bekler`, async () => {
    await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no)
      SELECT $1, (SELECT id FROM sube WHERE firma_id = $1 LIMIT 1), 'Personel ' || g, 'Örnek', '2025-01-05', 3303000 + (g % 7) * 100000, (30000000000 + g)::text
      FROM generate_series(1, $2) g`, [fA, N]);
    const kullanicilar = [admin];
    for (let i = 0; i < 4; i++) kullanicilar.push(await kullanici(`yuk.k${i}`, "BORDRO_SORUMLUSU", [fA]));

    const [ilk, ilkMs] = await sure(() => rpc(admin, "bordro:getir", fA, 2026, 10));
    expect(ilk.json.sonuc.satirlar.length).toBeGreaterThanOrEqual(N);
    const [, ikinciMs] = await sure(() => rpc(admin, "bordro:getir", fA, 2026, 10));

    // Hafif istek ölçümü: ağır okuma sürerken her 50 ms'de bir "personel listesi" ve "finans özeti".
    const hafif: number[] = [];
    let bitti = false;
    const olcer = (async () => {
      while (!bitti) {
        const [, ms] = await sure(() => rpc(kullanicilar[1]!, "finans:ozet", { firmaId: fA }));
        hafif.push(ms);
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const [, es5Ms] = await sure(() => Promise.all(kullanicilar.map((k) => rpc(k, "bordro:getir", fA, 2026, 10))));
    bitti = true;
    await olcer;

    // Yazma: 20 kişilik puantaj kaydı (kilit al + yaz), ağır okuma yokken
    const [, yazMs] = await sure(async () => {
      expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
      const satirlar = ilk.json.sonuc.satirlar.slice(0, 20);
      return rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, satirlar.map((s: any) => ({ personelId: s.personelId, puantaj: { ...s.puantaj, primGunu: 25 } })));
    });

    const rapor = {
      personel: N, ilkBordroOkumaMs: ilkMs, ikinciBordroOkumaMs: ikinciMs, besEsZamanliOkumaMs: es5Ms, hafifIstekSayisi: hafif.length,
      hafifIstekP50Ms: yuzde(hafif, 0.5), hafifIstekP95Ms: yuzde(hafif, 0.95), hafifIstekEnBuyukMs: Math.max(0, ...hafif), puantaj20KisiYazMs: yazMs,
    };
    console.log("YUK_RAPORU " + JSON.stringify(rapor));
    expect(hafif.length).toBeGreaterThan(0);
  }, 600_000);
});
