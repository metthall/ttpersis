import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Veritabani, bordroGetir, ekle, guncelle, puantajKaydet } from "../src/index.js";

let klasor: string;
let vt: Veritabani;
beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-onbellek-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("hesap önbelleği", () => {
  it("aynı ay aynı sonucu verir; kart ve puantaj değişince sonuç da değişir", () => {
    const firma = ekle(vt, "firma", { kod: "A", unvan: "A Ltd." });
    const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const p = ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "P", soyad: "Bir", ise_giris: "2026-01-01", ucret_kurus: 4000000 });
    const oku = () => bordroGetir(vt, firma, 2026, 1).satirlar[0]!;
    const ilk = oku();
    expect(oku().sonuc).toEqual(ilk.sonuc);

    guncelle(vt, "personel", p, { ucret_kurus: 5000000 });
    expect(Number(oku().sonuc!.netOdenecek)).toBeCloseTo(50000, 2);
    guncelle(vt, "personel", p, { ucret_kurus: 4000000 });
    expect(oku().sonuc).toEqual(ilk.sonuc);

    puantajKaydet(vt, firma, 2026, 1, [{ personelId: p, puantaj: { ...ilk.puantaj, primGunu: 15, primGunuElle: true } }]);
    expect(Number(oku().sonuc!.netOdenecek)).toBeCloseTo(20000, 2);
  });
});
