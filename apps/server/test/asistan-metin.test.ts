import { describe, expect, it } from "vitest";
import { metniCoz, parcala } from "../../desktop/src/renderer/src/lib/bicimli-metin";

describe("asistan yanıtının biçimi", () => {
  it("paragraf, başlık, liste ve tablo", () => {
    const b = metniCoz("Özet **1.234,56 TL**.\n\n## Kalemler\n- bir\n  - iki\n- üç\n\n| Kişi | Net |\n|---|---:|\n| Personel A | 1.000,00 |\n| Personel B | 2.000,00 TL |\nson");
    expect(b.map((x) => x.tur)).toEqual(["paragraf", "baslik", "liste", "tablo", "paragraf"]);
    expect(b[2]).toMatchObject({ sirali: false, ogeler: [{ girinti: 0 }, { girinti: 1 }, { girinti: 0 }] });
    expect(b[3]).toMatchObject({ sagda: [false, true], satirlar: [{ length: 2 }, { length: 2 }] });
  });
  it("yarım gelen metin (akış sürerken) hata vermez", () => {
    const tam = "a **b** `c`\n```\nkod\n```\n| x | y |\n|---|---|\n| 1 |";
    for (let i = 0; i <= tam.length; i++) expect(() => metniCoz(tam.slice(0, i))).not.toThrow();
  });
  it("HTML ve bağlantı düz metin kalır", () => {
    expect(parcala("<img src=x> [a](http://b)")).toEqual([{ tur: "metin", metin: "<img src=x> [a](http://b)" }]);
  });
});
