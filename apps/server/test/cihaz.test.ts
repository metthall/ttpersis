// Cihaz kapısının veritabanı gerektirmeyen kuralları.
import { describe, expect, it } from "vitest";
import type { Sorgulayici } from "@bordro/db-pg";
import { CihazKapisi, sunucununKendisi } from "../src/cihaz.js";
import { sha256 } from "../src/kimlik-servisi.js";

const vt = (ayar: string | null, bozuk = false) => ({
  query: async (s: string) => {
    if (bozuk) throw new Error("bağlantı yok");
    return { rows: s.includes("FROM ayar") ? (ayar === null ? [] : [{ deger: ayar }]) : [{ id: 7, anahtar_ozeti: sha256("anahtar") }] };
  },
}) as unknown as Sorgulayici;

describe("cihaz kapısı", () => {
  it("sunucu bilgisayarı: yerel döngü ya da iki ucu aynı bağlantı", () => {
    for (const [u, y] of [["127.0.0.1", "127.0.0.1"], ["::1", "::1"], ["::ffff:127.0.0.1", "x"], ["192.0.2.5", "::ffff:192.0.2.5"]]) expect(sunucununKendisi(u, y), u).toBe(true);
    for (const [u, y] of [["192.0.2.6", "192.0.2.5"], [undefined, undefined], ["", ""], ["1270.0.0.1", "192.0.2.5"]]) expect(sunucununKendisi(u, y), String(u)).toBe(false);
  });
  it("ayar okunamadan yalnız sunucu girer; kayıt yoksa ya da 0 ise herkes; başka her değer açık sayılır", async () => {
    const k = new CihazKapisi();
    expect([k.gecer(true, null), k.gecer(false, null)]).toEqual([true, false]);
    for (const [a, herkes] of [[null, true], ["0", true], ["1", false], ["", false], ["bozuk", false]] as const) {
      await k.yenile(vt(a));
      expect([k.gecer(false, null), k.gecer(false, 7), k.gecer(true, null)], String(a)).toEqual([herkes, true, true]);
    }
  });
  it("veritabanı kesilirse son bilinen durum geçerli kalır", async () => {
    const k = new CihazKapisi();
    await k.yenile(vt("1"));
    await expect(k.yenile(vt("0", true))).rejects.toThrow();
    expect(k.gecer(false, null)).toBe(false);
    expect([k.cihazId("anahtar"), k.cihazId("baska"), k.cihazId(null)]).toEqual([7, null, null]);
  });
});
