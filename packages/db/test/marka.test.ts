import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Veritabani, ekle, logoKaydet, markaGetir, markaKaydet, sil } from "../src/index.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("firma marka kiti", () => {
  let vt: Veritabani;
  let firma: number;
  beforeEach(() => {
    vt = new Veritabani(":memory:");
    vt.migrasyonUygula();
    firma = ekle(vt, "firma", { kod: "A", unvan: "A Ltd." });
  });
  afterEach(() => vt.kapat());

  it("kayıt yokken boş döner", () => {
    expect(markaGetir(vt, firma)).toEqual({ renk: null, altBilgi: null, logo: null, logoTuru: null });
  });

  it("renk, altbilgi ve logoyu saklar; biri diğerini silmez", () => {
    logoKaydet(vt, firma, PNG);
    markaKaydet(vt, firma, { renk: "#1e5b84", altBilgi: " Adres satırı\r\nTelefon " });
    const m = markaGetir(vt, firma);
    expect(m.renk).toBe("#1E5B84");
    expect(m.altBilgi).toBe("Adres satırı\nTelefon");
    expect(m.logoTuru).toBe("png");
    expect(m.logo).toEqual(PNG);
    logoKaydet(vt, firma, null);
    expect(markaGetir(vt, firma)).toMatchObject({ renk: "#1E5B84", logo: null });
  });

  it("geçersiz değerleri reddeder", () => {
    expect(() => markaKaydet(vt, firma, { renk: "mavi", altBilgi: null })).toThrow(/RRGGBB/);
    expect(() => logoKaydet(vt, firma, new Uint8Array([1, 2, 3, 4]))).toThrow(/PNG/);
    expect(() => logoKaydet(vt, firma, new Uint8Array(1024 * 1024 + 1))).toThrow(/1 MB/);
    expect(() => markaKaydet(vt, 999, { renk: null, altBilgi: null })).toThrow(/Firma/);
  });

  it("denetim izine logo içeriği yazılmaz; firma silinince marka da silinir", () => {
    logoKaydet(vt, firma, PNG);
    const iz = vt.tek<{ yeni: string }>("SELECT yeni FROM denetim_izi WHERE tablo = 'firma_marka'")!;
    expect(JSON.parse(iz.yeni).logo).toBe("png, 11 bayt");
    sil(vt, "firma", firma);
    expect(vt.tek("SELECT 1 FROM firma_marka")).toBeUndefined();
  });
});
