import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { havuzOlustur, migrasyonDosyalari, migrasyonUygula, pgYapilandirmasi, envYukle, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
describe.skipIf(!process.env.TT_DB_PASSWORD)("sağlık ucu — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string;
  const sema = `t_srv_${Date.now().toString(36)}`;
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("migration'dan önce 503, sonra 200", async () => {
    expect((await fetch(`${taban}/api/saglik`)).status).toBe(503);
    await migrasyonUygula(havuz);
    const r = await fetch(`${taban}/api/saglik`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ durum: "ok", sema: migrasyonDosyalari().length, beklenen: migrasyonDosyalari().length });
  }, 30_000);
});
