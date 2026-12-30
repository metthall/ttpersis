import { describe, expect, it } from "vitest";
import { gizliAlan, IBAN_MASKE, metinSuz, TC_MASKE, veriSuz } from "../src/suzgec.js";

// Uydurma numaralar: 10000000146 denetim hanesi tutan sınama değeridir, 12345678901 tutmaz.
const TC = "10000000146", BOZUK_TC = "12345678901", IBAN = "TR330006100519786457841326";

describe("TC ve IBAN süzgeci", () => {
  it.each([
    [`TC ${TC} olan kişi`, `TC ${TC_MASKE} olan kişi`],
    [`tc:${BOZUK_TC},${TC}`, `tc:${TC_MASKE},${TC_MASKE}`],
    [`TC${TC}`, `TC${TC_MASKE}`],
    ["100 000 001 46", TC_MASKE],
    [`1.${TC}`, `1.${TC_MASKE}`],
    [IBAN, IBAN_MASKE],
    ["TR33 0006 1005 1978 6457 8413 26 numaralı", `${IBAN_MASKE} numaralı`],
    ["tr33-0006-1005-1978-6457-8413-26", IBAN_MASKE],
    ["33 0006 1005 1978 6457 8413 26", IBAN_MASKE],
    [IBAN.slice(2), IBAN_MASKE],
  ])("gizler: %s", (girdi, beklenen) => expect(metinSuz(girdi)).toBe(beklenen));

  it.each(["28076 30 2026 11", "05321234567", "2026-11-30 tarihinde 45.250,75 TL", "0.12345678901", "Personel A, 66.500 TL, 30 gün"])("dokunmaz: %s", (m) => expect(metinSuz(m)).toBe(m));

  it("alan adından tanır; ad ve ücret kalır, kuruş TL olur, sayaç kalır", () => {
    const s = veriSuz({
      ad: "Personel A", tc_kimlik_no: TC, tcKimlikNo: TC, sgk_sicil_no: "123", iban: IBAN, icra_iban: IBAN, ucret_kurus: 2807600, tutarKurus: "150", bos: null,
      ibanEksik: 3, notlar: `Hesap ${IBAN}`, alt: [{ tc: 5, x: Number(TC) }], tarih: new Date("2026-11-01T00:00:00Z"),
    });
    expect(s).toEqual({ ad: "Personel A", ucret_tl: "28076.00", tutar_tl: "1.50", ibanEksik: 3, notlar: `Hesap ${IBAN_MASKE}`, alt: [{ x: TC_MASKE }], tarih: "2026-11-01T00:00:00.000Z" });
    expect(["tc", "TCKN", "Tc_Kimlik_No", "iban", "icraIban"].every(gizliAlan)).toBe(true);
    expect(["ad", "ucret", "netTc2", "tcmb"].some(gizliAlan)).toBe(false);
  });

  it("kuruş taşıyan nesne ve dizi de TL olur", () => {
    expect(veriSuz({ fiyatlarKurus: { A: 12345, B: null }, aylikNetKurus: [100, 250], kurus: 500 })).toEqual({ fiyatlar_tl: { A: "123.45", B: null }, aylikNet_tl: ["1.00", "2.50"], tutar_tl: "5.00" });
  });
});
