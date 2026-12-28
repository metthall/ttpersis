import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { envYukle, migrasyonDosyalari, pgOzet, pgYapilandirmasi, YapilandirmaHatasi } from "../src/index.js";

const tam = { TT_PG_DATABASE: "d", TT_PG_USER: "u", TT_PG_PASSWORD: "gizli-parola" };

describe("pgYapilandirmasi", () => {
  it("varsayılanları uygular ve parolayı özete sokmaz", () => {
    const c = pgYapilandirmasi(tam);
    expect(c).toMatchObject({ host: "127.0.0.1", port: 5432, max: 10, ssl: "kapali" });
    expect(pgOzet(c)).toBe("u@127.0.0.1:5432/d");
    expect(pgOzet(c)).not.toContain("gizli");
  });
  it("eksik değişkenleri adıyla bildirir", () => {
    expect(() => pgYapilandirmasi({})).toThrow(/TT_PG_DATABASE.*TT_PG_USER.*TT_PG_PASSWORD/);
  });
  it("postgres süper kullanıcısını reddeder", () => {
    expect(() => pgYapilandirmasi({ ...tam, TT_PG_USER: "Postgres" })).toThrow(YapilandirmaHatasi);
  });
  it("geçersiz port ve havuz boyutunu reddeder", () => {
    expect(() => pgYapilandirmasi({ ...tam, TT_PG_PORT: "abc" })).toThrow(/PORT/);
    expect(() => pgYapilandirmasi({ ...tam, TT_PG_POOL_MAX: "0" })).toThrow(/POOL_MAX/);
  });
});

describe("envYukle", () => {
  it("boşluk içeren klasörde yüzde-kodlu (.pathname) yolu çözer", () => {
    const dir = mkdtempSync(join(tmpdir(), "env test "));
    const anahtar = "TT_TEST_ENVYUKLE_BOSLUK";
    delete process.env[anahtar];
    try {
      writeFileSync(join(dir, ".env.local"), `${anahtar}=ok\n`);
      const kodlu = pathToFileURL(dir).pathname.replace(/^\/([A-Za-z]:)/, "$1");
      expect(envYukle(kodlu)).toEqual([".env.local"]);
      expect(process.env[anahtar]).toBe("ok");
    } finally {
      delete process.env[anahtar];
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("migrasyon dosyaları", () => {
  it("numaralar 1'den kesintisiz artar", () => {
    const l = migrasyonDosyalari();
    expect(l.length).toBeGreaterThan(0);
    l.forEach((m, i) => expect(m.surum).toBe(i + 1));
  });
});
