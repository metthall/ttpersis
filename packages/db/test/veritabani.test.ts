import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRASYONLAR, Veritabani, ekle, getir, guncelle, kurusa, kurustan, listele, sil } from "../src/index.js";

let klasor: string;
let vt: Veritabani;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-db-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const firmaVeSube = () => {
  const firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.05" });
  return { firma, sube };
};

describe("migration", () => {
  it("sürüm ilerler ve tekrar uygulanmaz", () => {
    expect(vt.surum).toBe(MIGRASYONLAR.at(-1)!.surum);
    expect(vt.migrasyonUygula()).toEqual([]);
  });
});

describe("kayıt + denetim izi", () => {
  it("ekle/güncelle/sil izi eski-yeni değerle yazılır", () => {
    const { firma } = firmaVeSube();
    guncelle(vt, "firma", firma, { unvan: "Acme A.Ş." });
    sil(vt, "sube", vt.tek<{ id: number }>("SELECT id FROM sube")!.id);
    const iz = vt.tum<{ tablo: string; islem: string; kullanici: string; eski: string | null; yeni: string | null }>(
      "SELECT tablo, islem, kullanici, eski, yeni FROM denetim_izi ORDER BY id");
    expect(iz.map((x) => `${x.tablo}:${x.islem}`)).toEqual(["firma:EKLE", "sube:EKLE", "firma:GÜNCELLE", "sube:SİL"]);
    expect(JSON.parse(iz[2]!.eski!)).toEqual({ unvan: "Acme Ltd." });
    expect(JSON.parse(iz[2]!.yeni!)).toEqual({ unvan: "Acme A.Ş." });
    expect(iz.every((x) => x.kullanici === "test")).toBe(true);
  });

  it("şemada olmayan alan reddedilir (enjeksiyon koruması)", () => {
    expect(() => ekle(vt, "firma", { kod: "X", unvan: "Y", "unvan) VALUES (1,2); --": 1 })).toThrow(/geçersiz alan/);
    expect(() => guncelle(vt, "firma", 1, { id: 5 })).toThrow(/geçersiz alan/);
  });

  it("hata olursa işlem geri alınır", () => {
    const { firma, sube } = firmaVeSube();
    const once = vt.tek<{ n: number }>("SELECT count(*) n FROM denetim_izi")!.n;
    expect(() => ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "A", soyad: "B", ise_giris: "2026-01-01", cinsiyet: "X" })).toThrow();
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM denetim_izi")!.n).toBe(once);
  });

  it("personel ücret kuruş olarak saklanır", () => {
    const { firma, sube } = firmaVeSube();
    const id = ekle(vt, "personel", {
      firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2026-11-01", ucret_kurus: kurusa("28076.00"),
    });
    const p = getir<{ ucret_kurus: number; grup: string }>(vt, "personel", id)!;
    expect(p.ucret_kurus).toBe(2807600);
    expect(kurustan(p.ucret_kurus).toString()).toBe("28076");
    expect(p.grup).toBe("NORMAL");
  });
});

describe("salt okunur kopya", () => {
  it("kopya alınır, görüntüleme modunda yazma engellenir", async () => {
    firmaVeSube();
    const kopya = join(klasor, "kopya.db");
    await vt.kopyala(kopya);
    const okuyucu = new Veritabani(kopya, { saltOkunur: true });
    try {
      expect(okuyucu.tek<{ n: number }>("SELECT count(*) n FROM firma")!.n).toBe(1);
      expect(() => ekle(okuyucu, "firma", { kod: "Z", unvan: "Z" })).toThrow(/Görüntüleme modunda/);
    } finally {
      okuyucu.kapat();
    }
  });
});

describe("para", () => {
  it("kuruş dönüşümü ROUND_HALF_UP", () => {
    expect(kurusa("0.005")).toBe(1);
    expect(kurusa("36237.285")).toBe(3623729);
    expect(kurusa(2.675)).toBe(268);
  });
});

describe("şema v2", () => {
  it("varsayılan ödeme ve kesinti tanımları yüklenir", () => {
    const odemeler = listele<{ ad: string; sgk_li: number }>(vt, "odeme_tanimi", { firma_id: null }, ["sira"]);
    expect(odemeler).toHaveLength(22);
    expect(odemeler.slice(2, 5).map((o) => o.ad)).toEqual(["EK ÖDEME", "FAZLA MESAİ", "GEÇMİŞ DÖNEM FAZLA MESAİ"]);
    expect(odemeler.filter((o) => o.sgk_li === 0).map((o) => o.ad)).toEqual(["HUZUR HAKKI", "KASA TAZMİNATI", "İHBAR TAZMİNATI"]);
    expect(listele(vt, "kesinti_tanimi", { firma_id: null })).toHaveLength(4);
  });

  it("genel tanım tekrarlanamaz, firmaya özel aynı ad eklenebilir", () => {
    const { firma } = firmaVeSube();
    expect(() => ekle(vt, "odeme_tanimi", { firma_id: null, baslangic: "2026-01", ad: "KASA TAZMİNATI" })).toThrow();
    expect(ekle(vt, "odeme_tanimi", { firma_id: firma, baslangic: "2026-01", ad: "KASA TAZMİNATI", sgk_li: 1 })).toBeGreaterThan(0);
  });

  it("listele filtre ve sıralama kolonlarını doğrular", () => {
    expect(() => listele(vt, "firma", { "1=1; --": 1 })).toThrow(/geçersiz filtre/);
    expect(() => listele(vt, "firma", {}, ["unvan; DROP TABLE firma"])).toThrow(/geçersiz sıralama/);
    firmaVeSube();
    ekle(vt, "firma", { kod: "BBB", unvan: "B" });
    expect(listele<{ kod: string }>(vt, "firma", {}, ["-kod"]).map((f) => f.kod)).toEqual(["BBB", "ACME"]);
  });

  it("personel kartı yeni alanları ve sözleşme türü kontrolü", () => {
    const { firma, sube } = firmaVeSube();
    const temel = { firma_id: firma, sube_id: sube, ad: "A", soyad: "B", ise_giris: "2026-01-01" };
    const id = ekle(vt, "personel", { ...temel, baba_adi: "C", sozlesme_turu: "BELİRLİ" });
    expect(getir<{ baba_adi: string }>(vt, "personel", id)!.baba_adi).toBe("C");
    expect(() => ekle(vt, "personel", { ...temel, sozlesme_turu: "GEÇİCİ" })).toThrow();
  });
});
