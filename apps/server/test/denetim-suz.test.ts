import { describe, expect, it } from "vitest";
import { denetimSuz } from "../src/rpc/kayit.js";
import type { Kimlik } from "../src/kimlik-servisi.js";

const kimlik = (...izinler: string[]) => ({ kullaniciId: 1, kullaniciAdi: "x", izinler: new Set(izinler), tumFirmalar: true, firmalar: [] }) as unknown as Kimlik;
const satir = { id: 1, eski: null, yeni: { ad: "Yıl sonu", sabitKurus: 100, kisiler: [{ personelId: 5, ucret_kurus: 300, elle_kurus: 7, notu: "n" }] } };

describe("denetim izi süzgeci", () => {
  it("ücret izni yoksa iç içe listedeki tutarlar da çıkar; öbür alanlar kalır", () => {
    expect(denetimSuz(kimlik("denetim.oku"), [satir])[0]!.yeni).toEqual({ ad: "Yıl sonu", kisiler: [{ personelId: 5, notu: "n" }] });
  });
  it("ücret izni olan tutarları görür", () => {
    expect(denetimSuz(kimlik("denetim.oku", "alan.ucret"), [satir])[0]!.yeni).toMatchObject({ sabitKurus: 100, kisiler: [{ ucret_kurus: 300, elle_kurus: 7 }] });
  });
});
