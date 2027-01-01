import { describe, expect, it } from "vitest";
import { duzenSema } from "../src/rpc/ana-widget.js";

describe("ana-widget duzenSema (serbest 2D koordinat doğrulaması)", () => {
  it("adlandırılmış boş tuvalleri korur; geçersiz adları ve tekrarlı kimlikleri reddeder", () => {
    const tuval = { id: "a".repeat(32), ad: "Kontrol panom", duzen: [], notMetin: "" };
    const kayit = { profil: `tuval:${tuval.id}`, duzen: [], notMetin: "", tuvaller: [tuval] };
    const sonuc = duzenSema.parse([kayit]);
    expect(sonuc[0]).toMatchObject({ tuvaller: [tuval] });
    expect(duzenSema.safeParse([{ ...kayit, tuvaller: [{ ...tuval, ad: "   " }] }]).success).toBe(false);
    expect(duzenSema.safeParse([{ ...kayit, tuvaller: [tuval, tuval] }]).success).toBe(false);
    expect(duzenSema.safeParse([{ ...kayit, tuvaller: [{ ...tuval, ad: "a".repeat(61) }] }]).success).toBe(false);
    expect(duzenSema.safeParse([{ ...kayit, tuvaller: [{ ...tuval, duzen: [{ oid: "w", wid: "hizli-not", w: 4, h: 2, x: 10, y: 1 }] }] }]).success).toBe(false);
  });

  it("serbest (x, y) koordinatlı yerleşimi kabul eder", () => {
    const sonuc = duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [
        { oid: "w1", wid: "kpi-maliyet", w: 3, h: 1, x: 1, y: 1, ayar: {} },
        { oid: "w2", wid: "prim-kota", w: 4, h: 2, x: 9, y: 1, ayar: { baslik: "Prim & Kota Nabzı" } },
      ],
      notMetin: "Örnek not",
    }]);
    expect(sonuc.success).toBe(true);
  });

  it("x ve y olmayan eski kayıtlarla geriye dönük uyumludur", () => {
    const sonuc = duzenSema.safeParse([{
      profil: "bordro",
      duzen: [{ oid: "w1", wid: "kpi-personel", w: 3, h: 1, ayar: {} }],
      notMetin: "",
    }]);
    expect(sonuc.success).toBe(true);
  });

  it("sınır dışı x/y, taşan genişlik, aşırı boyut ve aşırı notu reddeder", () => {
    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [{ oid: "w1", wid: "prim-kota", w: 4, h: 2, x: 10, y: 1, ayar: {} }],
      notMetin: "",
    }]).success).toBe(false);

    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [{ oid: "w1", wid: "prim-kota", w: 4, h: 2, x: 0, y: 1, ayar: {} }],
      notMetin: "",
    }]).success).toBe(false);

    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [{ oid: "w1", wid: "prim-kota", w: 4, h: 2, x: 1, y: 0, ayar: {} }],
      notMetin: "",
    }]).success).toBe(false);

    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [{ oid: "w1", wid: "prim-kota", w: 4, h: 2, x: 1, y: 201, ayar: {} }],
      notMetin: "",
    }]).success).toBe(false);

    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [{ oid: "big", wid: "hizli-not", w: 4, h: 2, ayar: { dev: "a".repeat(70000) } }],
      notMetin: "",
    }]).success).toBe(false);

    expect(duzenSema.safeParse([{
      profil: "yonetici",
      duzen: [],
      notMetin: "x".repeat(4001),
    }]).success).toBe(false);
  });
});
