/** Sol menü düzeni: kayıtlı her modül menüde tam bir kez yer alır (gruplama değişirken ekran kaybolmasın). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const kaynak = readFileSync(new URL("../../desktop/src/renderer/src/moduller.ts", import.meta.url), "utf8");

describe("sol menü düzeni", () => {
  it("her modül tam bir grupta", () => {
    const kayitli = [...kaynak.matchAll(/\{ id: "(\w+)", baslik:/g)].map((m) => m[1]!).concat("db").sort();
    const blok = /export const MENU[^=]*= \[([\s\S]*?)\n\];/.exec(kaynak)![1]!;
    const tekler = [...blok.matchAll(/tek\("(\w+)"\)/g)].map((m) => m[1]!);
    const gruplu = [...blok.matchAll(/moduller: \[([^\]]*)\]/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim().replace(/"/g, "").replace(/^DB$/, "db")));
    expect(kayitli.length).toBeGreaterThan(35);
    expect([...tekler, ...gruplu].sort()).toEqual(kayitli);
  });
});
