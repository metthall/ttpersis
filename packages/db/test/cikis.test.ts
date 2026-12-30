import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bordroGetir, cikisGetir, cikisKaydet, cikisOnizle, cikisSil, donemKilitle, ekle, puantajKaydet, type PuantajGirdi,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-cikis-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const personel = (alanlar: Record<string, string | number | null> = {}) =>
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2023-03-15", ucret_kurus: 5000000, ...alanlar });
const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });

describe("işten çıkış (Faz 7)", () => {
  it("varsayılanlar: kod 04 kıdem+ihbar, brüt son aydan, izin kalanı kayıtlardan", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 4, [{ personelId: id, puantaj: puantaj() }]);
    const h = cikisOnizle(vt, id, { cikisTarihi: "2026-05-10", cikisKodu: "04" });
    expect(h.girdi.kidemHak).toBe(true);
    expect(h.girdi.ihbarHak).toBe(true);
    expect(h.brutKaynagi).toContain("2026-04 bordrosu");
    expect(h.hizmet).toEqual({ yil: 3, ay: 1, gun: 26 });
    expect(h.ihbar!.gun).toBe(56);
    expect(h.kidem!.tavan).toBe("64948.77");
    // 3 yıldönümü: 14 × 3 = 42 gün hak, kullanılmadı
    expect(h.izin!.gun).toBe("42");
    expect(h.izin!.tanim).toBe("YILLIK İZİN ÜCRETİ");
    expect(h.izin!.tutar).toBe("70000.00");
    expect(cikisOnizle(vt, id, { cikisTarihi: "2026-05-10", cikisKodu: "03" }).kidem).toBeNull();
  });

  it("kayıt: kart güncellenir, çıkış ayı bordrosuna ihbar ve izin ücreti girer; elle değişiklik korunur; geri alma", () => {
    const id = personel();
    const h = cikisKaydet(vt, id, { cikisTarihi: "2026-05-10", cikisKodu: "04", giydirilmisBrutKurus: 6000000, izinGun: "5" });
    const p = vt.tek<{ isten_cikis: string; cikis_nedeni: string }>("SELECT isten_cikis, cikis_nedeni FROM personel WHERE id = :id", { id })!;
    expect(p).toEqual({ isten_cikis: "2026-05-10", cikis_nedeni: "04" });
    expect(h.ihbar!.brut).toBe("112000.00");
    const s = bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.personelId === id)!;
    expect(s.puantaj.primGunu).toBe(10);
    expect(s.puantaj.odemeler["İHBAR TAZMİNATI"]).toBe(11200000);
    expect(s.puantaj.odemeler["YILLIK İZİN ÜCRETİ"]).toBe(833333);
    const kal = (s.sonuc!.kalemler as { ad: string; brut: string; sgkLi: boolean }[]).find((k) => k.ad === "İHBAR TAZMİNATI")!;
    expect(kal.brut).toBe("112000");
    expect(kal.sgkLi).toBe(false);
    expect(h.bordro!.donem).toBe("2026-05");
    const g = cikisGetir(vt, id)!;
    expect(g.bordro!.donem).toBe("2026-05");
    expect(Number(g.toplamOdenecek)).toBeCloseTo(Number(g.kidem!.net) + Number(g.bordro!.netOdenecek), 2);
    // elle değişiklik
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: puantaj({ primGunu: 10, odemeler: { "İHBAR TAZMİNATI": 100 }, cikisElle: true }) }]);
    expect(bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.personelId === id)!.puantaj.odemeler["İHBAR TAZMİNATI"]).toBe(100);
    vt.calistir("DELETE FROM bordro_satiri");
    cikisSil(vt, id);
    expect(cikisGetir(vt, id)).toBeNull();
    expect(vt.tek<{ isten_cikis: string | null }>("SELECT isten_cikis FROM personel WHERE id = :id", { id })!.isten_cikis).toBeNull();
  });

  it("bordroya yaz: seçilmezse tutar bordroya girmez; geri alınınca kayıtlı satırda kalan tutar silinir", () => {
    const id = personel();
    const satir = () => bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.personelId === id)!;
    const g = { cikisTarihi: "2026-05-10", cikisKodu: "04", giydirilmisBrutKurus: 6000000, izinGun: "5" };
    const h = cikisKaydet(vt, id, { ...g, bordroyaYaz: false });
    expect(h.ihbar!.brut).toBe("112000.00");
    expect(h.uyarilar.join(" ")).toContain("bordroya yazılmıyor");
    expect(satir().puantaj.odemeler).toEqual({});
    // yazılır; satır başka bir düzeltmeyle kaydedilir (tutarlar satıra işlenir), sonra geri alınır
    cikisKaydet(vt, id, { ...g, bordroyaYaz: true });
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: { ...satir().puantaj, fm1Saat: "2" } }]);
    expect(satir().puantaj.odemeler["İHBAR TAZMİNATI"]).toBe(11200000);
    cikisSil(vt, id);
    expect(satir().puantaj.odemeler).toEqual({});
    expect(satir().puantaj.fm1Saat).toBe("2");
  });

  it("ihbar elle silinmişken: geri alma, bordroya yazmama ve ay değişikliği izin ücretini de kaldırır; elle yazılan farklı tutar kalır", () => {
    const odemeler = (id: number, ay: number) => bordroGetir(vt, firma, 2026, ay).satirlar.find((x) => x.personelId === id)?.puantaj.odemeler ?? {};
    const g = { cikisTarihi: "2026-05-10", cikisKodu: "04", giydirilmisBrutKurus: 6000000, izinGun: "5" };
    const hazirla = (degis: Record<string, number>) => {
      const id = personel({ ad: `Personel ${Math.random()}` });
      cikisKaydet(vt, id, { ...g, bordroyaYaz: true });
      const p = bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.personelId === id)!.puantaj;
      puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: { ...p, cikisElle: true, odemeler: { ...p.odemeler, ...degis } } }]);
      return id;
    };
    const sil = { "İHBAR TAZMİNATI": 0 };
    let id = hazirla(sil);
    expect(odemeler(id, 5)).toEqual({ "YILLIK İZİN ÜCRETİ": 833333 });
    cikisSil(vt, id);
    expect(odemeler(id, 5)).toEqual({});
    id = hazirla(sil);
    cikisKaydet(vt, id, { ...g, bordroyaYaz: false });
    expect(odemeler(id, 5)).toEqual({});
    id = hazirla(sil);
    cikisKaydet(vt, id, { ...g, cikisTarihi: "2026-06-10", bordroyaYaz: true });
    expect(odemeler(id, 5)).toEqual({});
    expect(odemeler(id, 6)["YILLIK İZİN ÜCRETİ"]).toBe(833333);
    id = hazirla({ "İHBAR TAZMİNATI": 100 });
    cikisSil(vt, id);
    expect(odemeler(id, 5)).toEqual({ "İHBAR TAZMİNATI": 100 });
  });

  it("kilitli ayda çıkış değiştirilemez; 1 yıldan kısa hizmette kıdem yok", () => {
    const id = personel({ ise_giris: "2026-01-01" });
    puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj() }]);
    donemKilitle(vt, firma, 2026, 1);
    expect(() => cikisKaydet(vt, id, { cikisTarihi: "2026-01-20", cikisKodu: "04" })).toThrow(/kilitli/);
    const h = cikisOnizle(vt, id, { cikisTarihi: "2026-03-20", cikisKodu: "04" });
    expect(h.kidem).toBeNull();
    expect(h.uyarilar.join(" ")).toContain("1 yıldan az");
    expect(h.ihbar!.gun).toBe(14);
  });
});
