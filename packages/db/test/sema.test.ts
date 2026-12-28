import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRASYONLAR, Veritabani, ekle, semaBilgisi, sorguCalistir, sqlCozumle } from "../src/index.js";

const SON = MIGRASYONLAR.at(-1)!.surum;

let klasor: string;
let vt: Veritabani;
beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-sema-"));
  vt = new Veritabani(join(klasor, "t.db"));
  vt.migrasyonUygula();
  ekle(vt, "firma", { kod: "DENEME", unvan: "Deneme AŞ" });
});
afterEach(() => {
  vt.db.close();
  rmSync(klasor, { recursive: true, force: true });
});

describe("Database bölümü", () => {
  it("şema: tablolar, görünümler, ilişkiler, satır sayısı", () => {
    const s = semaBilgisi(vt);
    const ad = (a: string) => s.tablolar.find((t) => t.ad === a)!;
    expect(s.surum).toBe(SON);
    expect(ad("firma").satirSayisi).toBe(1);
    expect(ad("personel").iliskiler.map((r) => `${r.kolon}->${r.hedefTablo}`)).toEqual(expect.arrayContaining(["firma_id->firma", "sube_id->sube"]));
    expect(ad("personel").kolonlar.find((k) => k.ad === "id")!.birincilAnahtar).toBe(true);
    expect(ad("v_personel").tur).toBe("GÖRÜNÜM");
    expect(ad("sorgu_sablonu").satirSayisi).toBeGreaterThanOrEqual(3);
  });

  it("sorgu: okuma, parametre, sınır", () => {
    const r = sorguCalistir(vt.yol, "SELECT kod, unvan FROM firma WHERE kod = :kod", { kod: "DENEME" });
    expect(r.kolonlar).toEqual(["kod", "unvan"]);
    expect(r.satirlar).toEqual([["DENEME", "Deneme AŞ"]]);
    const s = sorguCalistir(vt.yol, "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 50) SELECT x FROM n", {}, 10);
    expect([s.satirlar.length, s.kesildi]).toEqual([10, true]);
    expect(sorguCalistir(vt.yol, "SELECT ';' AS a; -- yorum").satirlar).toEqual([[";"]]);
    // örnek şablonlar: aşağıdaki 'hazır sorgu şablonları' testinde
  });

  it("sorgu: yazma ve çoklu ifade reddedilir", () => {
    expect(() => sorguCalistir(vt.yol, "DELETE FROM firma")).toThrow(/yalnız okuma/);
    expect(() => sorguCalistir(vt.yol, "UPDATE firma SET unvan = 'x'")).toThrow();
    expect(() => sorguCalistir(vt.yol, "CREATE TABLE x (a)")).toThrow();
    expect(() => sorguCalistir(vt.yol, "PRAGMA user_version = 99")).toThrow();
    expect(() => sorguCalistir(vt.yol, `ATTACH '${join(klasor, "x.db")}' AS x`)).toThrow();
    expect(() => sorguCalistir(vt.yol, "SELECT 1; DELETE FROM firma")).toThrow(/tek ifade/);
    expect(() => sorguCalistir(vt.yol, "SELECT :a")).toThrow(/Parametre/);
    expect(vt.tek<{ n: number }>("SELECT COUNT(*) AS n FROM firma")!.n).toBe(1);
    expect(vt.surum).toBe(SON);
    expect(sorguCalistir(vt.yol, "PRAGMA user_version").satirlar).toEqual([[SON]]);
  });

  it("sqlCozumle: metin ve yorumdaki ; ve : sayılmaz", () => {
    expect(sqlCozumle("SELECT ':x;' -- :y ;\n FROM t WHERE a = :yil AND b = :ay AND c = :yil;")).toEqual({ ifadeSayisi: 1, parametreler: ["yil", "ay"] });
    expect(sqlCozumle("SELECT 1; SELECT 2").ifadeSayisi).toBe(2);
  });
});

describe("hazır sorgu şablonları (v38)", () => {
  it("tüm şablonlar boş veritabanında hatasız çalışır ve gruplanmıştır", () => {
    const k = mkdtempSync(join(tmpdir(), "bordro-sablon-"));
    const vt = new Veritabani(join(k, "t.db"), { kullanici: "test" });
    vt.migrasyonUygula();
    const liste = vt.tum<{ klasor: string; ad: string; sql: string }>("SELECT klasor, ad, sql FROM sorgu_sablonu");
    expect(liste.length).toBeGreaterThanOrEqual(50);
    expect(new Set(liste.map((s) => s.klasor)).size).toBeGreaterThanOrEqual(6);
    const degerler: Record<string, string> = { yil: "2026", ay: "11", bas: "2026-01-01", bit: "2026-12-31", donem: "2026-11", tablo: "personel", kayit_id: "1" };
    for (const s of liste) {
      const p = Object.fromEntries(sqlCozumle(s.sql).parametreler.map((x) => [x, degerler[x] ?? "1"]));
      expect(() => sorguCalistir(vt.yol, s.sql, p), `${s.klasor} / ${s.ad}`).not.toThrow();
    }
    vt.kapat();
    rmSync(k, { recursive: true, force: true });
  });
});
