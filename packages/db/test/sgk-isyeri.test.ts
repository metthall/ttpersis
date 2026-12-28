import { describe, expect, it } from "vitest";
import { Veritabani, ekle, sgkIsyeriEslestir } from "../src/index.js";

describe("SGK işyeri eşleştirme", () => {
  it("şube sgk_sicil_no yazar, tekrarında aynı sayar, dolu alanı korur", () => {
    const vt = new Veritabani(":memory:", { kullanici: "test" });
    vt.migrasyonUygula();
    const f = ekle(vt, "firma", { kod: "FX", unvan: "Örnek Firma A.Ş." });
    ekle(vt, "sube", { firma_id: f, kod: "S1", ad: "Şube 1" });
    const sicil = "24772020211069030341201000";
    expect(sgkIsyeriEslestir(vt, [{ firmaId: f, subeKod: "S1", sgkSicil: sicil }, { firmaId: f, subeKod: "YOK", sgkSicil: sicil }]))
      .toEqual({ yazilan: 1, ayni: 0, atlanan: 0, bulunamayan: [`${f}/YOK`] });
    expect(sgkIsyeriEslestir(vt, [{ firmaId: f, subeKod: "S1", sgkSicil: sicil }]).ayni).toBe(1);
    expect(sgkIsyeriEslestir(vt, [{ firmaId: f, subeKod: "S1", sgkSicil: "24772020211069030341201999" }]).atlanan).toBe(1);
    expect(vt.tek<{ s: string }>("SELECT sgk_sicil_no s FROM sube WHERE kod = 'S1'")!.s).toBe(sicil);
  });
});
