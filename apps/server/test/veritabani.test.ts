import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Havuz } from "@bordro/db-pg";
import { boyutYazisi, denetimler, provaDenetimi, type Prova } from "../src/rotalar/veritabani.js";
import { denetimZamani, sorguIzle, sorguTemizle } from "../src/vt-izleme.js";

describe("Veritabanı izleme", () => {
  it("sorgu metninden değerler silinir, yapı ve yer tutucu kalır", () => {
    expect(sorguTemizle("SELECT ad FROM personel WHERE id = $1 AND tutar > 12500.50")).toBe("SELECT ad FROM personel WHERE id = $1 AND tutar > ?");
    for (const s of ["SELECT 'SIR'", "SELECT 'a''SIR'", "SELECT E'a\\'SIR'", "SELECT $$SIR$$", "SELECT $x$ a $$ SIR $x$", "SELECT 1 AS \"SIR\"", "SELECT a LIKE 'b' ESCAPE '\\' AND ad = 'SIR'", "SELECT a LIKE'\\' AND ad = 'SIR'", "SELECT 1 -- SIR\n+ 1", "SELECT 1 /* SIR */", "SELECT 'yarım SIR", "SELECT /* yarım SIR"])
      expect(sorguTemizle(s), s).not.toContain("SIR");
    expect(sorguTemizle(`SELECT '${"a".repeat(5_000_000)}'`)).toBe("SELECT ?");
    expect(sorguTemizle("SELECT 12_345_678")).toBe("SELECT ?");
    expect(sorguTemizle("SELECT 11111111110")).toBe("SELECT ?");
    expect(sorguTemizle(`SELECT ${"a, ".repeat(1000)}`).length).toBeLessThanOrEqual(600);
  });

  it("bütünlük denetimi gece çalışır; gece kapalı sunucuda gündüze kalır", () => {
    const son = (saat: number, simdi: Date) => new Date(simdi.getTime() - saat * 3_600_000);
    const gece = new Date("2026-12-30T00:30:00Z"), gunduz = new Date("2026-12-30T10:00:00Z"), geceyarisi = new Date("2026-12-29T21:30:00Z"); // 03:30, 13:00, 00:30
    expect(denetimZamani(gunduz, null)).toBe(true);
    expect(denetimZamani(gece, son(24, gece))).toBe(true);
    expect(denetimZamani(gece, son(5, gece))).toBe(false);
    expect(denetimZamani(gunduz, son(24, gunduz))).toBe(false);
    expect(denetimZamani(gunduz, son(37, gunduz))).toBe(true);
    expect(denetimZamani(geceyarisi, son(24, geceyarisi))).toBe(false);
  });

  it("geri yükleme denemesi: yok, başarısız, eski, taze", () => {
    const simdi = new Date("2026-12-30T10:00:00Z"), p = (gun: number, tamam = true) => ({ tamam, zaman: new Date(simdi.getTime() - gun * 86_400_000).toISOString(), sonBasari: null, sureSn: 42 });
    expect(provaDenetimi(null, true, simdi).durum).toBe("dikkat");
    expect(provaDenetimi(null, false, simdi).durum).toBe("bilgi");
    expect(provaDenetimi(p(1, false), true, simdi).durum).toBe("kotu");
    expect(provaDenetimi({ tamam: true } as Prova, true, simdi).deger).toBe("Kayıt yok");
    expect(provaDenetimi(p(36), true, simdi).durum).toBe("dikkat");
    expect(provaDenetimi(p(35), true, simdi)).toMatchObject({ durum: "iyi", deger: "35 gün önce başarılı" });
  });

  const olcum = (s: object = {}, tahmin: number | null = null) => ({
    s: { baglanti: 1, enCok: 100, bekleyen: 0, uzun: 0, gizli: 0, kilitlenme: 0, onbellek: null, saglamaHatasi: null, saglama: "on", xid: 1, mxid: 1, boyut: 1, autovacuum: "on", bellek: "128MB", superMi: false, superSayisi: 1, dinlenen: "localhost", tetik: 2, gecersiz: [], ...s },
    yavas: [], tablolar: [], taranan: [], gocler: [], silmeler: [], butunluk: undefined, tahmin: { gun: tahmin, olcumGunu: 20 }, isler: [], havuzBekleyen: 0,
  }) as unknown as Parameters<typeof denetimler>[0];
  const durum = (kod: string, s: object = {}, bosMb = 100_000, tahmin: number | null = null) => denetimler(olcum(s, tahmin), { bosMb }, null, false, new Date()).find((x) => x.kod === kod)!.durum;

  it("görülemeyen bağlantı iyi sayılmaz", () => {
    expect([durum("uzun"), durum("kilit")]).toEqual(["iyi", "iyi"]);
    expect([durum("uzun", { gizli: 1 }), durum("kilit", { gizli: 1 }), durum("uzun", { gizli: 1, uzun: 1 })]).toEqual(["bilinmiyor", "bilinmiyor", "dikkat"]);
  });

  it("uyarı eşikleri", () => {
    expect([69, 70, 89, 90].map((baglanti) => durum("baglanti", { baglanti }))).toEqual(["iyi", "dikkat", "dikkat", "kotu"]);
    expect([5119, 5120, 20479, 20480].map((mb) => durum("disk", {}, mb))).toEqual(["kotu", "dikkat", "dikkat", "iyi"]);
    expect([29, 30, 89, 90].map((gun) => durum("disk", {}, 100_000, gun))).toEqual(["kotu", "dikkat", "dikkat", "iyi"]);
    expect([499e6, 500e6, 1e9].map((xid) => durum("xid", { xid }))).toEqual(["iyi", "dikkat", "kotu"]);
  });

  it("boyut yazısı", () => {
    expect([boyutYazisi(1), boyutYazisi(1.5 * 1024 ** 2), boyutYazisi(2 * 1024 ** 3)]).toEqual(["1 KB", "1,5 MB", "2 GB"]);
  });

  it("izleme sorgunun üç çağrı biçimini ve hatayı değiştirmez", async () => {
    const havuz = new EventEmitter(), hata = new Error("x");
    const query = vi.fn((...a: unknown[]) => {
      const geri = a.at(-1);
      if (typeof geri === "function") { (geri as (h: null, s: string) => void)(null, "geri"); return undefined; }
      if (typeof a[0] === "object" && a[0] && "submit" in a[0]) return a[0];
      return a[0] === "bozuk" ? Promise.reject(hata) : Promise.resolve("söz");
    });
    const istemci = { query };
    sorguIzle(havuz as unknown as Havuz); sorguIzle(havuz as unknown as Havuz); // ikinci kez sarmaz
    havuz.emit("connect", istemci);
    expect(istemci.query).not.toBe(query);
    await expect(istemci.query("a", [1])).resolves.toBe("söz");
    await expect(istemci.query("bozuk")).rejects.toBe(hata);
    const gc = vi.fn(); istemci.query("a", [1], gc);
    expect(gc).toHaveBeenCalledWith(null, "geri");
    const hazir = { text: "a", submit: () => undefined };
    expect(istemci.query(hazir)).toBe(hazir);
    expect(query).toHaveBeenCalledTimes(4);
  });
});
