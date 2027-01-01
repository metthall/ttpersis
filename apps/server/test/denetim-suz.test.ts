import { describe, expect, it } from "vitest";
import { denetimSuz } from "../src/rpc/kayit.js";
import type { Kimlik } from "../src/kimlik.js";

const kimlik = (...izinler: string[]) => ({ kullaniciId: 1, kullaniciAdi: "x", izinler: new Set(izinler), tumFirmalar: true, firmalar: [] }) as unknown as Kimlik;
const satir = { id: 1, eski: null, yeni: { ad: "Yıl sonu", sabitKurus: 100, kisiler: [{ personelId: 5, ucret_kurus: 300, elle_kurus: 7, notu: "n" }] } };

describe("denetim izi süzgeci", () => {
  it("prim ayının kaynak ve borç kopyası ücret izni ve tüm firma kapsamı olmadan görünmez", () => {
    const prim = { eski: { hesaplar: { borclar: [["p1", 100]], ucretler: [[1, { ucretKurus: 300 }]] } }, yeni: { yil: 2026, ay: 12, hesaplar: { borclar: [["p1", 50]], lokasyonAdlari: [["Mağaza A", 1]] } } };
    expect(JSON.stringify(denetimSuz(kimlik("denetim.oku"), [prim]))).not.toContain("hesaplar");
    expect(JSON.stringify(denetimSuz({ ...kimlik("denetim.oku", "alan.ucret"), tumFirmalar: false, firmalar: new Set([1]) }, [prim]))).not.toContain("hesaplar");
    expect(denetimSuz(kimlik("denetim.oku", "alan.ucret"), [prim])[0]).toEqual(prim);
  });
  it("ücret izni yoksa iç içe listedeki tutarlar da çıkar; öbür alanlar kalır", () => {
    expect(denetimSuz(kimlik("denetim.oku"), [satir])[0]!.yeni).toEqual({ ad: "Yıl sonu", kisiler: [{ personelId: 5, notu: "n" }] });
  });
  it("ücret izni olan tutarları görür", () => {
    expect(denetimSuz(kimlik("denetim.oku", "alan.ucret"), [satir])[0]!.yeni).toMatchObject({ sabitKurus: 100, kisiler: [{ ucret_kurus: 300, elle_kurus: 7 }] });
  });
  const kilitIzi = { id: 2, eski: { firmaId: 7, kilitli: false, hesaplar: [{ girdi: { ucretKurus: 12345 }, sonuc: { netOdenecek: "123.45" } }] }, yeni: { firmaId: 7, kilitli: true, hesaplar: [{ girdi: { devirMatrah: "42.00" }, sonuc: { brutToplam: "150.00" } }] } };
  it("kilit hesabı ücret izni yoksa bütün olarak kaldırılır", () => {
    expect(denetimSuz(kimlik("denetim.oku"), [kilitIzi])[0]).toMatchObject({ eski: { firmaId: 7, kilitli: false }, yeni: { firmaId: 7, kilitli: true } });
    expect(JSON.stringify(denetimSuz(kimlik("denetim.oku"), [kilitIzi]))).not.toContain("hesaplar");
  });
  it("ücret izni olsa da başka firmanın kilit hesabı gösterilmez; izinli firmanınki korunur", () => {
    const k = { ...kimlik("denetim.oku", "alan.ucret"), tumFirmalar: false, firmalar: new Set([8]) };
    expect(JSON.stringify(denetimSuz(k, [kilitIzi]))).not.toContain("hesaplar");
    k.firmalar.add(7);
    expect(denetimSuz(k, [kilitIzi])[0]!.yeni).toEqual(kilitIzi.yeni);
  });
});
