/** Tarayıcıda "İptal": istek kopunca sunucudaki işçi çağrısı bırakılır (gerçek HTTP + PostgreSQL, sahte işçi). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "../../../packages/db-pg/src/index.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { IptalEdildi, type Isci } from "../src/cikti/isci.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Okuma iptali (HTTP)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban = "", admin = "";
  const sema = `t_ipt_${Date.now().toString(36)}`;
  const olaylar: string[] = [];
  let yavas = true; let firmaId = 0;
  const isci: Isci = {
    cagir: (y, _p, _t, s) => new Promise((coz, red) => {
      olaylar.push(`basla:${y}`);
      if (!yavas) return coz({ sayfalar: [], basliklar: [], ornekler: [], gunGruplari: [], satirSayisi: 0, baslikSatiri: 1, sayfa: null, algilananBicim: null, dosya: "x" } as never);
      const z = setTimeout(() => coz({} as never), 20_000);
      s?.signal?.addEventListener("abort", () => { clearTimeout(z); olaylar.push(`iptal:${y}`); red(new IptalEdildi()); }, { once: true });
    }),
    durdur: () => undefined,
  };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown, signal?: AbortSignal) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde), signal });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg); await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema }); await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    firmaId = (await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('IP','Örnek Firma A.Ş.') RETURNING id")).rows[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  async function yukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64)]);
    const r = await fetch(`${taban}/api/yukle?amac=pdks&firmaId=${firmaId}&ad=x.xlsx`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length), "content-type": "application/octet-stream" }, body: icerik });
    const j = await r.json() as { id?: number; hata?: string };
    expect(r.status, JSON.stringify(j)).toBe(201);
    return `yukleme:${j.id}`;
  }

  it("istemci isteği keserse işçi çağrısı bırakılır; sunucu çökmez, sonraki okuma normal çalışır", async () => {
    const yol = await yukle();
    const ac = new AbortController();
    const bekleyen = http("POST", "/api/rpc/pdks%3AdosyaOku", admin, { a: [yol] }, ac.signal).catch((e: Error) => e.name);
    for (let i = 0; i < 50 && !olaylar.includes("basla:pdks.dosyaOku"); i++) await new Promise((x) => setTimeout(x, 50));
    expect(olaylar).toContain("basla:pdks.dosyaOku");
    ac.abort();
    expect(await bekleyen).toBe("AbortError");
    for (let i = 0; i < 50 && !olaylar.includes("iptal:pdks.dosyaOku"); i++) await new Promise((x) => setTimeout(x, 50));
    expect(olaylar).toContain("iptal:pdks.dosyaOku");          // işçi çağrısı gerçekten bırakıldı (20 sn beklenmedi)
    // sonraki okuma bloklanmaz
    yavas = false;
    const yol2 = await yukle();
    const r = await http("POST", "/api/rpc/pdks%3AdosyaOku", admin, { a: [yol2] });
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
  }, 30_000);
});
