import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-ignore — tipsiz .mjs
import { gittenAdaylar, opensslBul } from "../scripts/openssl-bul.mjs";

describe("openssl'i bulma", () => {
  it("git.exe hangi alt klasörde olursa olsun Git kökündeki openssl aday olur", () => {
    const beklenen = join("/Git", "usr", "bin", "openssl.exe");
    for (const g of [["cmd"], ["bin"], ["mingw64", "bin"]]) expect(gittenAdaylar(join("/Git", ...g, "git.exe"))).toContain(beklenen);
  });
  it("çalışmayan OPENSSL_EXE atlanır", () => {
    expect(opensslBul({ OPENSSL_EXE: "/olmayan/openssl" })).not.toBe("/olmayan/openssl");
  });
});
