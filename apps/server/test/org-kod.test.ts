import { describe, expect, it } from "vitest";
import { belgeKodu, birimKodu, departmanKodu, gorevKodu, kisaltmaGecerli, kodTemizle, maddeKodu, metinNormal, revizyonEtiketi, sgkMeslekKoduGecerli, tanimSurumKodu } from "../src/rpc/org-kod.js";

describe("organizasyon kod kuralları (uydurma örnekler)", () => {
  it("kod zinciri departmandan göreve tutarlı", () => {
    const d = departmanKodu("LD"), b = birimKodu(d, "TT"), g = gorevKodu(d, "MK");
    expect([d, b, g]).toEqual(["D-LD", "D-LD-TT", "LD-MK"]);
    expect(maddeKodu(g, 1)).toBe("G-LD-MK-01");
    expect(maddeKodu(g, 12)).toBe("G-LD-MK-12");
    expect(tanimSurumKodu(g, 2)).toBe("GT-LD-MK/v2");
    expect(belgeKodu(1)).toBe("İK-GT-001");
    expect(revizyonEtiketi(3)).toBe("Rev 03");
  });
  it("kısaltma Türkçe harfleri ASCII'ye çevirir ve doğrular", () => {
    expect(kodTemizle(" ğüşi ")).toBe("GUSI");
    expect(kodTemizle("ç-ö")).toBe("CO");
    expect(kisaltmaGecerli("LD")).toBe(true);
    expect(kisaltmaGecerli("L")).toBe(false);
    expect(kisaltmaGecerli("LDXYZ")).toBe(false);
  });
  it("SGK meslek kodu biçimi NNNN.NN", () => {
    expect(sgkMeslekKoduGecerli("5223.03")).toBe(true);
    expect(sgkMeslekKoduGecerli("5223")).toBe(false);
    expect(sgkMeslekKoduGecerli("5223.3")).toBe(false);
  });
  it("görev metni büyük/küçük harf ve işaret farkını yok sayar", () => {
    expect(metinNormal("Depo/Satış")).toBe(metinNormal("DEPO / SATIŞ"));
    expect(metinNormal("Satış  Temsilcisi")).toBe("SATIS TEMSILCISI");
  });
});
