import { maliyetiTazele } from "../src/bordro-saf.js";
import { describe, expect, it } from "vitest";
import { bordroKodu, siraAta } from "../src/index.js";

describe("BRD bordro kodu", () => {
  it("Firma-Şube-AAYY-Sicil-Sıra biçimi, alfanumerik sicil ve büyük harf", () => {
    expect(bordroKodu({ firmaKod: "tt", subeKod: "01", yil: 2026, ay: 11, sicil: "v002", sira: 1 })).toBe("TT-01-1126-V002");
    expect(bordroKodu({ firmaKod: "Valm", subeKod: "KT100", yil: 2027, ay: 3, sicil: " 125 ", sira: 2 })).toBe("VALM-KT100-0327-125/2");
  });

  it("aynı kişi ve şubedeki ikinci dönem sıra 2 alır, farklı şube ayrı sayılır", () => {
    const sira = siraAta([
      { anahtar: "5", personelId: 5, subeId: 1, iseGiris: "2026-11-20" },
      { anahtar: "5-9", personelId: 5, subeId: 1, iseGiris: "2026-11-01" },
      { anahtar: "6", personelId: 6, subeId: 1, iseGiris: "2020-01-01" },
      { anahtar: "7", personelId: 7, subeId: 2, iseGiris: "2020-01-01" },
    ]);
    expect([...sira.entries()]).toEqual([["5-9", 1], ["5", 2], ["6", 1], ["7", 1]]);
  });
});

describe("kayıtlı sonucun maliyeti", () => {
  it("eski kilitli kayıtta işveren işsizliği eklenir, SGK istisnası düşülür; eksik kayda dokunulmaz", () => {
    const eski = { brutToplam: "89954.81", isverenSgk: "19565.17", isverenIssizlik: "1799.10", isverenIstisna: "4497.74", toplamMaliyet: "109519.98" };
    expect(maliyetiTazele(eski)).toEqual({ ...eski, toplamMaliyet: "106821.34" });
    expect(maliyetiTazele({ toplamMaliyet: "1" })).toEqual({ toplamMaliyet: "1" });
    expect(maliyetiTazele(null)).toBeNull();
  });
});
