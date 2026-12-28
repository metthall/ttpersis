import { describe, expect, it } from "vitest";
import { type GrupAtama, acikIzinler, izinleriCoz } from "../src/yetki/cozucu.js";

const kat = [{ kod: "a" }, { kod: "b" }, { kod: "x" }, { kod: "x.degistir", gerektirir: "x" }];
const g = (kaynak: "rol" | "kisi", ad: string, izinler: Array<[string, "ver" | "yasakla"]>): GrupAtama => ({ kaynak, grupKod: ad, grupAd: ad, izinler: izinler.map(([izin, durum]) => ({ izin, durum })) });

describe("yetki çözücü (saf)", () => {
  it("hiçbir grup belirtmezse KAPALI", () => {
    const k = izinleriCoz([g("rol", "G1", [["a", "ver"]])], kat);
    expect(k.get("b")).toMatchObject({ acik: false, neden: "Hiçbir grup vermiyor" });
    expect(izinleriCoz([], kat).get("a")?.acik).toBe(false);
  });
  it("en az bir grup verir ve yasak yoksa AÇIK; neden vereni söyler", () => {
    const k = izinleriCoz([g("rol", "G1", [["a", "ver"]]), g("kisi", "G2", [["a", "ver"]])], kat).get("a")!;
    expect(k.acik).toBe(true);
    expect(k.neden).toContain("G1"); expect(k.neden).toContain("G2 (kişiye özel)");
  });
  it("herhangi bir kaynaktan yasak KAPATIR; kişiye özel 'ver' rolün yasağını ezmez, rolün 'ver'i kişisel yasağı ezmez; sıra önemsiz", () => {
    const rolYasak = [g("rol", "R", [["a", "yasakla"]]), g("kisi", "K", [["a", "ver"]])];
    const kisiYasak = [g("rol", "R", [["a", "ver"]]), g("kisi", "K", [["a", "yasakla"]])];
    for (const liste of [rolYasak, kisiYasak, [...rolYasak].reverse(), [...kisiYasak].reverse()]) {
      const k = izinleriCoz(liste, kat).get("a")!;
      expect(k.acik).toBe(false); expect(k.neden).toContain("Yasaklayan grup");
    }
  });
  it("aynı kaynaktaki iki grup: biri verir biri yasaklar → KAPALI", () => {
    expect(izinleriCoz([g("rol", "A", [["a", "ver"]]), g("rol", "B", [["a", "yasakla"]])], kat).get("a")?.acik).toBe(false);
  });
  it("değiştirme izni, görme AÇIK değilse geçersiz; görme açıksa geçerli", () => {
    const yalnizDegistir = izinleriCoz([g("rol", "G", [["x.degistir", "ver"]])], kat);
    expect(yalnizDegistir.get("x.degistir")).toMatchObject({ acik: false });
    expect(yalnizDegistir.get("x.degistir")!.neden).toContain("görme");
    const ikisi = izinleriCoz([g("rol", "G", [["x.degistir", "ver"], ["x", "ver"]])], kat);
    expect(ikisi.get("x.degistir")?.acik).toBe(true);
    const gormeYasak = izinleriCoz([g("rol", "G", [["x.degistir", "ver"], ["x", "yasakla"]])], kat);
    expect(gormeYasak.get("x.degistir")?.acik).toBe(false);
  });
  it("katalogda olmayan anahtar sonuçta yer almaz (kapalı); acikIzinler yalnız açıkları verir", () => {
    const k = izinleriCoz([g("rol", "G", [["yok.boyle", "ver"], ["a", "ver"]])], kat);
    expect(k.has("yok.boyle")).toBe(false);
    expect([...acikIzinler(k)]).toEqual(["a"]);
  });
});
