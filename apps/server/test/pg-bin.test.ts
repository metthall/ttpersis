import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-ignore — tipsiz .mjs
import { enYeniPgBin, kayitliKurulumlar, pgBin } from "../scripts/yedek-ortak.mjs";
// @ts-ignore — tipsiz .mjs
import { aracSurumu } from "../scripts/eve-ortak.mjs";

describe("PostgreSQL araçlarını bulma", () => {
  it("kayıt defteri çıktısından kurulum klasörlerini okur (boşluklu yol dahil)", () => {
    const c = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\PostgreSQL\\Installations\\postgresql-x64-19\r\n    Base Directory    REG_SZ    C:\\Program Files\\PostgreSQL\\19\r\n\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\PostgreSQL\\Installations\\postgresql-x64-17\r\n    Base Directory    REG_SZ    D:\\PostgreSQL\\17\r\n\r\nEnd of search: 2 match(es) found.\r\n";
    expect(kayitliKurulumlar(c)).toEqual(["C:\\Program Files\\PostgreSQL\\19", "D:\\PostgreSQL\\17"]);
  });
  it("aracı içeren en yeni sürümü seçer", () => {
    const k = ["/pg/9", "/pg/17", "/pg/19", "/pg/20"];
    const olan = new Set(["/pg/9", "/pg/17", "/pg/19"].map((x) => join(x, "bin", "pg_restore.exe")));
    expect(enYeniPgBin(k, "pg_restore.exe", (y: string) => olan.has(y))).toBe(join("/pg/19", "bin"));
    expect(enYeniPgBin(k, "pg_restore.exe", () => false)).toBeNull();
  });
  it("TT_PG_BIN her zaman önce gelir; araç yoksa ne yazılacağını söyler", () => {
    expect(pgBin({ TT_PG_BIN: "/ozel" }, "pg_dump")).toContain("ozel");
    expect(() => aracSurumu({ TT_PG_BIN: "/olmayan" }, "pg_restore")).toThrow(/TT_PG_BIN=/);
  });
});
