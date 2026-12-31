/** Sol menü düzeni: kayıtlı her modül menüde tam bir kez yer alır (gruplama değişirken ekran kaybolmasın). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const kaynak = readFileSync(new URL("../../desktop/src/renderer/src/moduller.ts", import.meta.url), "utf8");

describe("sol menü ve Persis AI düzeni", () => {
  it("her modül ana menüde veya Persis AI listesinde tam bir kez yer alır", () => {
    const kayitli = [...kaynak.matchAll(/\{ id: "(\w+)", baslik:/g)].map((m) => m[1]!).concat("db").sort();
    const blok = /export const MENU[^=]*= \[([\s\S]*?)\n\];/.exec(kaynak)![1]!;
    const tekler = [...blok.matchAll(/tek\("(\w+)"\)/g)].map((m) => m[1]!);
    const gruplu = [...blok.matchAll(/moduller: \[([^\]]*)\]/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim().replace(/"/g, "").replace(/^DB$/, "db")));
    const aiBlok = /export const AI_MODUL_IDLERI = \[([^\]]*)\]/.exec(kaynak)?.[1] ?? "";
    const aiModuller = aiBlok.split(",").map((x) => x.trim().replace(/"/g, "")).filter(Boolean);
    expect(kayitli.length).toBeGreaterThan(35);
    expect(aiModuller.length).toBeGreaterThan(0);
    expect([...tekler, ...gruplu, ...aiModuller].sort()).toEqual(kayitli);
  });
});
