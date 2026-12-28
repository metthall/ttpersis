import { describe, expect, it } from "vitest";
import { aktarimFirmasiBul, type FirmaAdayi, type KartOzeti } from "../src/aktarim-saf.js";

const sube = (id: number, kod: string) => ({ id, kod, ad: `Şube ${kod}`, isveren_istisna_orani: "0.02" });
const A: FirmaAdayi = { id: 1, kod: "A", subeler: [sube(11, "1"), sube(12, "5")] };
const B: FirmaAdayi = { id: 2, kod: "B", subeler: [sube(21, "1"), sube(22, "7")] };
const p = (sube_kod: string) => ({ tc_kimlik_no: "x", sube_kod, son_donem: "2026-12" });

describe("aktarimFirmasiBul: Tüm firmalar satır firması", () => {
  it("şube kodu yalnız bir firmada varsa o firma (kart bakılmaz)", () => {
    expect(aktarimFirmasiBul(p("5"), [A, B], [])).toMatchObject({ firmaId: 1, kaynak: "şube eşlemesi" });
    expect(aktarimFirmasiBul(p("7"), [A, B], [{ firmaId: 1, ise_giris: "2020-01-01", isten_cikis: null }])).toMatchObject({ firmaId: 2 });
  });
  it("şube kodu iki firmada da varsa o ay açık kartı olan tek firma", () => {
    const kartlar: KartOzeti[] = [{ firmaId: 1, ise_giris: "2020-03-01", isten_cikis: "2026-06-30" }, { firmaId: 2, ise_giris: "2026-07-01", isten_cikis: null }];
    expect(aktarimFirmasiBul(p("1"), [A, B], kartlar)).toMatchObject({ firmaId: 2, kaynak: "o ay açık kart" });
  });
  it("şube iki firmada da var ve açık kart ayıramıyorsa tahmin yok: seçenekler döner", () => {
    const iki: KartOzeti[] = [{ firmaId: 1, ise_giris: "2020-03-01", isten_cikis: null }, { firmaId: 2, ise_giris: "2026-07-01", isten_cikis: null }];
    expect(aktarimFirmasiBul(p("1"), [A, B], iki)).toEqual({ firmaId: null, kaynak: null, secenekler: [{ id: 1, kod: "A" }, { id: 2, kod: "B" }] });
    expect(aktarimFirmasiBul(p("1"), [A, B], []).firmaId).toBeNull();
  });
  it("kullanıcı seçimi her şeyden önce gelir", () => {
    expect(aktarimFirmasiBul(p("1"), [A, B], [], 1)).toMatchObject({ firmaId: 1, kaynak: "kullanıcı seçimi" });
  });
  it("şube hiçbir firmada yoksa: açık kartı olan tek firma, yoksa kartı olan tek firma, yoksa seçenekler", () => {
    expect(aktarimFirmasiBul(p("9"), [A, B], [{ firmaId: 2, ise_giris: "2026-07-01", isten_cikis: null }])).toMatchObject({ firmaId: 2 });
    expect(aktarimFirmasiBul(p("9"), [A, B], [{ firmaId: 1, ise_giris: "2020-01-01", isten_cikis: "2020-12-31" }])).toMatchObject({ firmaId: 1, kaynak: "kart" });
    expect(aktarimFirmasiBul(p("9"), [A, B], []).secenekler).toHaveLength(2);
  });
});
