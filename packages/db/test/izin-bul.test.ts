import { describe, expect, it } from "vitest";
import { birlikteOlur, bosluklar, izinDonemleri, type PuantajGunu } from "../src/izin-bul";

/** Kasım 2026: 1'i Pazar. "ç" çalışma, "." kayıt yok, diğerleri gün kodu. */
function coz(dizi: string) {
  const g = new Map<string, PuantajGunu>();
  dizi.split(" ").forEach((x, i) => {
    if (x !== ".") g.set(`2026-11-${String(i + 1).padStart(2, "0")}`, x === "ç" ? { giris: "09:00", cikis: "18:00", kod: null } : { giris: null, cikis: null, kod: x });
  });
  const izin = [...g].filter(([, v]) => v.kod === "Yİ").map(([t]) => t);
  return izinDonemleri(izin, (t) => g.get(t)).map((d) => `${d.baslangic.slice(8)}-${d.bitis.slice(8)}:${d.gun}`);
}

describe("puantajdan izin dönemi", () => {
  it("arada tek gün varsa (çalışma, rapor, başka izin) bölünmez; gün sayısı yalnız Yİ günleridir", () => {
    expect(coz("Yİ Yİ ç Yİ")).toEqual(["01-04:3"]);
    expect(coz("Yİ R Yİ")).toEqual(["01-03:2"]);
    expect(coz("Yİ Aİ Yİ")).toEqual(["01-03:2"]);
  });
  it("iki gün ve üzeri boşlukta bölünür", () => {
    expect(coz("Yİ Yİ ç ç Yİ")).toEqual(["01-02:2", "05-05:1"]);
    expect(coz("Yİ R R Yİ")).toEqual(["01-01:1", "04-04:1"]);
    expect(coz("Yİ Hİ ç Yİ")).toEqual(["01-01:1", "04-04:1"]);
    expect(coz("Yİ . . Yİ")).toEqual(["01-01:1", "04-04:1"]);
  });
  it("boşluk yalnız hafta tatili / bayramsa bölünmez", () => {
    expect(coz("Yİ Yİ Hİ Gİ Yİ Yİ")).toEqual(["01-06:4"]);
    expect(coz("ç ç ç ç Yİ Yİ Hİ . Yİ")).toEqual(["05-09:3"]);   // 8 Kasım Pazar, kayıt yok
  });
  it("hafta tatilinde çalışılmışsa tatil sayılmaz", () => {
    const g = new Map<string, PuantajGunu>([["2026-11-02", { giris: "09:00", cikis: "18:00", kod: "Hİ" }], ["2026-11-03", { giris: null, cikis: null, kod: "Hİ" }]]);
    expect(izinDonemleri(["2026-11-01", "2026-11-04"], (t) => g.get(t))).toHaveLength(2);
  });
  it("ay ve yıl sınırını aşan izin tek dönemdir; kayıtlı izne ait gün dönemi keser", () => {
    expect(izinDonemleri(["2026-12-30", "2026-12-31", "2027-01-02"], () => null)).toMatchObject([{ baslangic: "2026-12-30", bitis: "2027-01-02", gun: 3, aradaki: [] }]);
    expect(izinDonemleri(["2026-11-02", "2026-11-04"], () => null, (t) => t === "2026-11-03")).toHaveLength(2);
    expect(bosluklar(["2026-11-02", "2026-11-04", "2026-11-05", "2026-12-20"])).toEqual([["2026-11-03", "2026-11-03"]]);
  });
  it("dönemin içindeki tek günlük başka izin, yalnız puantajdan gelen dönemle birlikte durur", () => {
    const y = { tur: "YILLIK", baslangic: "2026-11-02", bitis: "2026-11-04", puantajdan: true }, r = { tur: "RAPOR", baslangic: "2026-11-03", bitis: "2026-11-03" };
    expect(birlikteOlur(y, r)).toBe(true); expect(birlikteOlur(r, y)).toBe(true);
    expect(birlikteOlur({ ...y, puantajdan: false }, r)).toBe(false);
    expect(birlikteOlur(y, { ...r, tur: "YILLIK" })).toBe(false);
    expect(birlikteOlur(y, { ...r, bitis: "2026-11-04" })).toBe(false);
  });
});
