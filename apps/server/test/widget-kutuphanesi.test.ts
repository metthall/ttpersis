import { describe, expect, it } from "vitest";
import { yeniTasarim, widgetTasarimId } from "../../desktop/src/shared/widget-tasarim";
import { kutuphaneTemizle, kutuphanedenOge, tasarimKullanimlari } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/kutuphane";

describe("kişisel widget kimliği", () => {
  it("kütüphaneden eklenen kullanımlara farklı yerleşim ve aynı tasarım kimliğini verir", () => {
    const k = { id: "tasarim", w: 6, h: 4, tasarim: yeniTasarim() };
    const a = kutuphanedenOge(k), b = kutuphanedenOge(k);
    expect(a.oid).not.toBe(b.oid);
    expect(widgetTasarimId(a)).toBe("tasarim");
    expect(widgetTasarimId(b)).toBe("tasarim");
    expect(widgetTasarimId({ oid: "eski", ayar: {} })).toBe("eski");
    expect(a.ayar.tasarim).not.toBe(k.tasarim);
    expect(kutuphaneTemizle([k, { ...k, w: 25 }, { ...k, tasarim: {} }])).toEqual([k]);
  });
  it("aktif tuvalin üst kayıt kopyasını ikinci kullanım olarak saymaz; bağımsız tasarımları ayırır", () => {
    const k = { id: "tasarim", w: 6, h: 4, tasarim: yeniTasarim() };
    const a = kutuphanedenOge(k), b = kutuphanedenOge(k), bagimsiz = kutuphanedenOge({ ...k, id: "bagimsiz" });
    const tuvaller = [{ id: "a", ad: "A", duzen: [a], notMetin: "" }, { id: "b", ad: "B", duzen: [b, bagimsiz], notMetin: "" }];
    expect(tasarimKullanimlari(k.id, "tuval:a", [a], tuvaller)).toEqual({ kartSayisi: 2, tuvalSayisi: 2 });
    expect(tasarimKullanimlari(k.id, "yonetici", [a], tuvaller)).toEqual({ kartSayisi: 3, tuvalSayisi: 3 });
  });
});
