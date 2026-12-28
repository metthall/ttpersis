import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Veritabani, anaOzet, anaOzetAyrinti, donemKilitle, ekle, puantajKaydet, bordroGetir } from "../src/index.js";

let klasor: string;
let vt: Veritabani;
beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-ozet-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("ana sayfa ay özeti", () => {
  it("başlanmadı → taslak → kilitli; ay dışı personel sayılmaz", () => {
    const firma = ekle(vt, "firma", { kod: "A", unvan: "A Ltd." });
    const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const p = ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "P", soyad: "Bir", ise_giris: "2026-01-05", ucret_kurus: 3303000 });
    ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "P", soyad: "Eski", ise_giris: "2025-01-01", isten_cikis: "2025-12-31", ucret_kurus: 3303000 });
    const oku = () => anaOzet(vt, 2026, 1).firmalar[0]!;
    expect(oku()).toMatchObject({ sube: 1, kisi: 1, kayitli: 0, giris: 1, cikis: 0, ibanEksik: 1, durum: "BAŞLANMADI" });
    puantajKaydet(vt, firma, 2026, 1, [{ personelId: p, puantaj: bordroGetir(vt, firma, 2026, 1).satirlar[0]!.puantaj }]);
    expect(oku()).toMatchObject({ kayitli: 1, durum: "TASLAK" });
    donemKilitle(vt, firma, 2026, 1);
    expect(oku().durum).toBe("KİLİTLİ");
  });

  it("ayrıntılı özet: şube, trend ve hareketler", () => {
    const firma = ekle(vt, "firma", { kod: "B", unvan: "B Ltd." });
    const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const p = ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ayşe", soyad: "Test", ise_giris: "2026-03-05", ucret_kurus: 3303000 });
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: p, puantaj: bordroGetir(vt, firma, 2026, 3).satirlar[0]!.puantaj }]);

    const a = anaOzetAyrinti(vt, 2026, 3, firma);
    expect(a.trend).toHaveLength(6);
    expect(a.trend[5]).toMatchObject({ yil: 2026, ay: 3, kisi: 1 });
    expect(a.subeler).toHaveLength(1);
    expect(a.subeler[0]).toMatchObject({ subeId: sube, kisi: 1, kayitli: 1, durum: "TASLAK" });
    expect(a.hareketler.girisler).toHaveLength(1);
    expect(a.hareketler.girisler[0]!.adSoyad).toBe("Ayşe Test");
    expect(a.maliyet!.kayitSayisi).toBe(1);
  });
});
