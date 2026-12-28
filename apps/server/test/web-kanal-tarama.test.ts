/**
 * Statik tarama: arayüzün (renderer) çağırdığı her kanal adı ve `kayit:*` tablo adı sunucuda karşılık bulmalı.
 * "izin" (masaüstü) ↔ "personel_izni" (PostgreSQL) gibi ad farkı arayüzü web'de sessizce bozuyordu; artık derleme sonrası değil test sırasında yakalanır.
 * Yalnız masaüstüne özgü kanallar (aşağıdaki liste) sunucuda olmayabilir; adaptör onlar için "henüz sunucuda yok" der.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { TABLOLAR } from "../src/rpc/kayit.js";
import { donemAdi } from "../../desktop/src/renderer/src/lib/donem.js";
import { TABLO_ESLEME } from "../../desktop/src/renderer/src/web/api-istemci.js";

const KOK = fileURLToPath(new URL("../../desktop/src/renderer/src", import.meta.url));
const MASAUSTUNE_OZGU = new Set([
  "ayar:kaydet", "dosya:klasorSec", "python:betikBicimle", "python:betikCalistir", "python:ping",
  "uygulama:geriYukle", "uygulama:gunlukGoster", "uygulama:kopyaAl",
]);

function dosyalar(d: string): string[] {
  return readdirSync(d).flatMap((a) => {
    const y = join(d, a);
    return statSync(y).isDirectory() ? dosyalar(y) : /\.tsx?$/.test(a) ? [y] : [];
  });
}
const web = join(KOK, "web").replace(/\\/g, "/");
const metin = dosyalar(KOK).filter((f) => !f.replace(/\\/g, "/").startsWith(web)).map((f) => readFileSync(f, "utf8"));
const adaptor = readFileSync(join(KOK, "web", "api-istemci.ts"), "utf8");
const adaptorYerel = new Set([...adaptor.matchAll(/case "([a-zA-Z]+:[a-zA-Z0-9]+)"/g)].map((m) => m[1]!));

describe("arayüz ↔ sunucu kanal/tablo sözleşmesi", () => {
  it("arayüzdeki her kanal adının sunucuda (ya da adaptörde) karşılığı var", () => {
    const kanallar = new Set(metin.flatMap((t) => [...t.matchAll(/api\[\s*"([a-zA-Z]+:[a-zA-Z0-9]+)"\s*\]/g)].map((m) => m[1]!)));
    expect(kanallar.size).toBeGreaterThan(150); // tarama gerçekten çalışıyor
    const eksik = [...kanallar].filter((k) => !(k in KANALLAR) && !adaptorYerel.has(k) && !MASAUSTUNE_OZGU.has(k)).sort();
    expect(eksik).toEqual([]);
  });

  it("kayit:* çağrılarındaki her tablo adı (eşlemeden sonra) sunucuda tanımlı", () => {
    const tablolar = new Set(metin.flatMap((t) => [...t.matchAll(/api\["kayit:(?:liste|getir|ekle|guncelle|sil)"\]\(\s*"([a-z_]+)"/g)].map((m) => m[1]!)));
    expect(tablolar.size).toBeGreaterThan(5);
    const eksik = [...tablolar].map((t) => TABLO_ESLEME[t] ?? t).filter((t) => !(t in TABLOLAR) && t !== "sorgu_sablonu").sort();
    expect(eksik).toEqual([]);
  });

  it("avans listesi: TOPLAM satırında dönem yok → donemAdi boş döner, çökmez (Avanslar listesi boş görünüyordu)", () => {
    expect(donemAdi(undefined)).toBe("");
    expect(donemAdi(null)).toBe("");
    expect(donemAdi("2026-03")).toBe("Mart 2026");
    expect(donemAdi("2026-12-15")).toBe("Aralık 2026");
  });
});
