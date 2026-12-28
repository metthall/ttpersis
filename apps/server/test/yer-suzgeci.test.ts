import { describe, expect, it } from "vitest";
import { YERSIZ, yerSecenekleri } from "../../desktop/src/renderer/src/lib/yer.js";

describe("lokasyon süzgeci seçenekleri", () => {
  const yerler = [{ sgk: "Şube 10", kadro: "Mağaza B" }, { sgk: "Şube 2", kadro: "Mağaza A" }, { sgk: "Şube 2", kadro: null }];
  it("Gösterim'e göre tekil ve sıralı; yeri olmayanlar ayrı seçenek", () => {
    expect(yerSecenekleri(yerler, "sgk").map((x) => x.etiket)).toEqual(["Şube 2", "Şube 10"]);
    expect(yerSecenekleri(yerler, "kadro").map((x) => x.deger)).toEqual(["Mağaza A", "Mağaza B", YERSIZ]);
  });
  it("hiç yer yoksa seçenek yok", () => expect(yerSecenekleri([{ kadro: null }], "kadro")).toEqual([]));
});
