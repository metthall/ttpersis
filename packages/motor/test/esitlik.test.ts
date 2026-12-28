/**
 * TS motoru == Python referans motoru (kuruşu kuruşuna), altın kümenin tüm satırlarında.
 * Fikstür: python/tools/motor_fikstur.py -> data/motor-fikstur.json (kişisel veri yok, gitignore'da).
 * Python motoru Zirve'ye karşı test_golden.py eşiklerini geçtiği için eşitlik, TS'nin de geçtiğini gösterir.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hesapla, type BordroGirdi } from "../src/index.js";

const FIKSTUR = fileURLToPath(new URL("../../../data/motor-fikstur.json", import.meta.url));

type Duz = Record<string, unknown>;

function duzle(sonuc: object): Duz {
  return JSON.parse(JSON.stringify(sonuc, (_k, v) => (v && typeof v === "object" && "toFixed" in v ? String(v) : v)));
}

/** "80795.0" ile "80795" aynı sayıdır: sayısal alanları normalize et. */
function normal(v: unknown): unknown {
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) return String(Number(v) === 0 ? "0" : v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
  if (Array.isArray(v)) return v.map(normal);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normal(x)]));
  return v;
}

describe.skipIf(!existsSync(FIKSTUR))("Python eşitliği (altın küme)", () => {
  it("tüm vakalarda tüm alanlar aynı", () => {
    const vakalar: Array<{ girdi: BordroGirdi; sonuc: Duz }> = JSON.parse(readFileSync(FIKSTUR, "utf8"));
    expect(vakalar.length).toBe(14252);
    const farklar: string[] = [];
    vakalar.forEach((v, i) => {
      const ts = normal(duzle(hesapla(v.girdi))) as Duz;
      const py = normal(v.sonuc) as Duz;
      for (const k of Object.keys(py)) {
        if (JSON.stringify(ts[k]) !== JSON.stringify(py[k])) farklar.push(`#${i} ${k}: ts=${JSON.stringify(ts[k])} py=${JSON.stringify(py[k])}`);
      }
    });
    expect(farklar.slice(0, 10)).toEqual([]);
  }, 600_000);
});

const BAYRAK = FIKSTUR.replace(/\.json$/, "-bayrak.json");
describe.skipIf(!existsSync(BAYRAK))("Python eşitliği (tanım bayrakları, sentetik)", () => {
  it("GV'siz / damgasız ödeme ve matrah indiren kesinti vakalarında tüm alanlar aynı", () => {
    const vakalar: Array<{ girdi: BordroGirdi; sonuc: Duz }> = JSON.parse(readFileSync(BAYRAK, "utf8"));
    expect(vakalar.length).toBeGreaterThan(500);
    const farklar: string[] = [];
    vakalar.forEach((v, i) => {
      const ts = normal(duzle(hesapla(v.girdi))) as Duz;
      const py = normal(v.sonuc) as Duz;
      for (const k of Object.keys(py)) {
        if (JSON.stringify(ts[k]) !== JSON.stringify(py[k])) farklar.push(`#${i} ${k}: ts=${JSON.stringify(ts[k])} py=${JSON.stringify(py[k])}`);
      }
    });
    expect(farklar.slice(0, 10)).toEqual([]);
  }, 600_000);
});
