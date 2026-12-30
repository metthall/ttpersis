/**
 * Yönetim sayfası (public/index.html + betikler) yapısal denetimi: tarayıcıda "null" hatasıyla ekranın bozulmasını önler.
 * - Betiklerin $("...") ile aradığı her kimlik index.html'de bulunmalı (kimlikler tekil olmalı).
 * - Her sol menü düğmesinin bir sekme kutusu, her sekme kutusunun bir düğmesi olmalı.
 * - Betikler tarafından sunulması gereken dosyalar sunucunun statik listesinde olmalı.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const klasor = fileURLToPath(new URL("../public/", import.meta.url));
const oku = (d: string) => readFileSync(`${klasor}${d}`, "utf8");
const html = oku("index.html");
const betikler = ["uygulama.js", "yetki.js", "genel.js", "sunucu.js", "kayitlar.js", "ayarlar.js", "isler.js", "moduller.js", "baglantilar.js", "cihazlar.js", "veritabani.js", "duzen.js"];

describe("yönetim sayfası yapısı", () => {
  it("betiklerin aradığı her kimlik index.html'de var; kimlikler tekil", () => {
    const kimlikler = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(kimlikler).size, "yinelenen kimlik").toBe(kimlikler.length);
    const var_ = new Set(kimlikler);
    const eksik: string[] = [];
    for (const b of betikler) for (const m of oku(b).matchAll(/\$\("([^"]+)"\)/g)) if (!var_.has(m[1]!)) eksik.push(`${b}: ${m[1]}`);
    expect([...new Set(eksik)]).toEqual([]);
  });

  it("sol menü düğmeleri ile sekme kutuları birebir eşleşir; sekmeler hazır (gizli) başlar", () => {
    const dugmeler = [...html.matchAll(/<button[^>]*data-sekme="(\w+)"/g)].map((m) => m[1]!).sort();
    const kutular = [...html.matchAll(/<div class="sekme" data-sekme="(\w+)" hidden>/g)].map((m) => m[1]!).sort();
    expect(dugmeler).toEqual(kutular);
    expect(dugmeler).toEqual(["ayarlar", "baglantilar", "cihazlar", "denetim", "firmalar", "genel", "isler", "kayitlar", "kullanicilar", "moduller", "parametre", "roller", "sistem", "sunucu", "veritabani"]);
  });

  it("etiketler dengeli (section/div/details)", () => {
    for (const e of ["section", "div", "details", "form", "table"]) {
      expect((html.match(new RegExp(`<${e}[\\s>]`, "g")) ?? []).length, e).toBe((html.match(new RegExp(`</${e}>`, "g")) ?? []).length);
    }
  });

  it("betik dosyaları sunucunun statik listesinde", () => {
    const sunucu = readFileSync(fileURLToPath(new URL("../src/sunucu.ts", import.meta.url)), "utf8");
    for (const b of betikler) expect(sunucu, b).toContain(`"/${b}"`);
    for (const b of betikler) expect(html, b).toContain(`<script src="/${b}"></script>`);
  });
});
