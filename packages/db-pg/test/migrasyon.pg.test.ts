import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrasyonUygula, type Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

describe.skipIf(!pgVarMi())("migration çalıştırıcı", () => {
  let havuz: Havuz;
  let temizle: () => Promise<void>;
  const klasor = mkdtempSync(join(tmpdir(), "mig-"));
  beforeAll(async () => { ({ havuz, temizle } = await izoleSema()); });
  afterAll(async () => { await temizle?.(); });

  it("başarısız migration tümüyle geri alınır; sonra düzeltilince uygulanır", async () => {
    writeFileSync(join(klasor, "0001_a.sql"), "CREATE TABLE a (x int); INSERT INTO a VALUES (1);");
    writeFileSync(join(klasor, "0002_b.sql"), "CREATE TABLE b (x int); SELECT 1/0;");
    await expect(migrasyonUygula(havuz, klasor)).rejects.toThrow(/Migration 2 \(b\) başarısız/);
    expect((await havuz.query("SELECT to_regclass('b') IS NULL AS yok")).rows[0].yok).toBe(true);
    writeFileSync(join(klasor, "0002_b.sql"), "CREATE TABLE b (x int);");
    expect(await migrasyonUygula(havuz, klasor)).toEqual([2]);
  });

  it("uygulanmış migration değiştirilirse reddedilir", async () => {
    writeFileSync(join(klasor, "0001_a.sql"), "CREATE TABLE a (x int); -- değişti");
    await expect(migrasyonUygula(havuz, klasor)).rejects.toThrow(/değiştirilmiş/);
  });
});
