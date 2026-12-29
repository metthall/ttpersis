import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COKME_ILETISI, gunlukKlasoru, gunlukOku, gunlukTemizle } from "../src/gunluk.js";
import { logSatiri } from "../src/log.js";

const once = (dk: number): string => new Date(Date.now() - dk * 60_000).toISOString();
const satir = (dk: number, seviye: string, ileti: string, ek: object = {}): string => JSON.stringify({ zaman: once(dk), seviye, ileti, ...ek });

describe("sunucu günlüğü okuyucusu", () => {
  let klasor: string;
  const yaz = (ad: string, ...satirlar: string[]): void => writeFileSync(join(klasor, ad), `${satirlar.join("\r\n")}\r\n`);
  beforeEach(() => { klasor = mkdtempSync(join(tmpdir(), "gunluk-")); });
  afterEach(() => { rmSync(klasor, { recursive: true, force: true }); });

  it("hizmetin yazdığı klasörü okur: TT_LOG_DIR, yoksa TT_ROOT/logs", () => {
    expect(gunlukKlasoru({ TT_LOG_DIR: join(klasor, "g") })).toBe(join(klasor, "g", "server"));
    expect(gunlukKlasoru({ TT_ROOT: klasor })).toBe(join(klasor, "logs", "server"));
  });

  it("out, err ve dönen dosyalar birleşir, en yenisi başta; olağan istek atlanır, wrapper ve başka dosyalar okunmaz", async () => {
    yaz("TTPersis.0.out.log", satir(300, "bilgi", "eski olay"));
    yaz("TTPersis.out.log", satir(60, "bilgi", "istek", { istekId: "a", yol: "/api/ben", durum: 200, ms: 3 }), satir(50, "bilgi", "sunucu dinliyor"), satir(20, "uyari", "yavaş"));
    yaz("TTPersis.err.log", satir(30, "hata", "yedek başlatılamadı"));
    yaz("TTPersis.wrapper.log", "2026-12-29 10:00:00 INFO - Starting");
    mkdirSync(join(klasor, "alt"));
    const g = await gunlukOku(1, klasor);
    expect(g.bulundu).toBe(true);
    expect(g.kayitlar.map((k) => [k.seviye, k.ileti])).toEqual([["uyari", "yavaş"], ["hata", "yedek başlatılamadı"], ["bilgi", "sunucu dinliyor"], ["bilgi", "eski olay"]]);
    expect(Math.round((Date.now() - Date.parse(g.enEski!)) / 60_000)).toBe(300);
  });

  it("5xx istek hata sayılır; işlenmeyen hatanın kendi isteği iki kez görünmez", async () => {
    yaz("TTPersis.out.log", satir(10, "bilgi", "istek", { istekId: "x", yol: "/api/a", durum: 500 }), satir(8, "bilgi", "istek", { istekId: "y", yol: "/api/b", durum: 503 }));
    yaz("TTPersis.err.log", satir(10, "hata", "işlenmeyen hata", { istekId: "x", hata: "bozuk" }));
    const k = (await gunlukOku(1, klasor)).kayitlar;
    expect(k.map((x) => x.ileti)).toEqual(["istek başarısız", "işlenmeyen hata"]);
    expect(k[0]).toMatchObject({ seviye: "hata", alanlar: [["yol", "/api/b"], ["durum", "503"]] });
  });

  it("art arda aynı kayıt tek satır olur", async () => {
    yaz("TTPersis.err.log", ...[9, 8, 7].map((d) => satir(d, "hata", "veri kaynakları okunamadı", { hata: "aynı" })), satir(6, "hata", "başka"));
    const k = (await gunlukOku(1, klasor)).kayitlar;
    expect(k.map((x) => [x.ileti, x.adet])).toEqual([["başka", 1], ["veri kaynakları okunamadı", 3]]);
    expect(Date.parse(k[1]!.zaman) - Date.parse(k[1]!.ilkZaman)).toBeGreaterThan(100_000);
  });

  it("aralık dışı kayıt ve dosya okunmaz", async () => {
    yaz("TTPersis.out.log", satir(3 * 1440, "bilgi", "üç gün önce"), satir(5, "bilgi", "bugün"));
    yaz("TTPersis.0.out.log", satir(5, "bilgi", "tarihi eski dosya"));
    utimesSync(join(klasor, "TTPersis.0.out.log"), new Date(Date.now() - 9e8), new Date(Date.now() - 9e8));
    expect((await gunlukOku(1, klasor)).kayitlar.map((k) => k.ileti)).toEqual(["bugün"]);
    expect((await gunlukOku(7, klasor)).kayitlar).toHaveLength(2);
  });

  it("çökme çıktısından yalnız hata cümlesi ve kod yeri alınır; saati en geç olarak verilir", async () => {
    yaz("TTPersis.err.log", satir(12, "hata", "başka hata"),
      "file:///C:/Servers/TTPersis_Server/app/apps/server/src/x.ts:12", "    throw new Error(ad)", "          ^", "",
      "error: duplicate key value violates unique constraint \"kisi_uk\"", "    at sorgu (C:\\Servers\\TTPersis_Server\\app\\apps\\server\\src\\x.ts:12:9)", "    at async file:///C:/Servers/TTPersis_Server/app/y.ts:3:1", "  detail: 'Key (ad)=(Ayşe Uydurma) already exists.',", "}", "Node.js v24.0.0", satir(4, "bilgi", "sonraki"),
      "(node:1) DeprecationWarning: eski kullanım", satir(2, "bilgi", "son"));
    const k = (await gunlukOku(1, klasor)).kayitlar.find((x) => x.ileti === "programın hata çıktısı")!;
    expect(Math.round((Date.now() - Date.parse(k.zaman)) / 60_000)).toBe(4);
    expect(Object.fromEntries(k.alanlar)).toEqual({ hata: 'error: duplicate key value violates unique constraint "kisi_uk"', yer: "sorgu (x.ts:12:9) < async (y.ts:3:1)", saat: "yazılmamış; en geç bu saatte" });
    expect((await gunlukOku(1, klasor)).kayitlar.find((x) => x.seviye === "uyari")).toMatchObject({ ileti: "programın uyarı çıktısı" });
  });

  it("sunucunun yazdığı çökme kaydı ile çıktısı tek satırda birleşir", async () => {
    yaz("TTPersis.err.log", satir(12, "hata", COKME_ILETISI, { hata: "port dolu" }), "Error: port dolu", "    at listen (node:net:2390:16)", "Node.js v24.0.0");
    const k = (await gunlukOku(1, klasor)).kayitlar;
    expect(k).toHaveLength(1);
    expect(Object.fromEntries(k[0]!.alanlar)).toEqual({ hata: "port dolu", yer: "listen (node:net:2390:16)" });
  });

  it("gizli ve kişisel değerler silinir", async () => {
    yaz("TTPersis.err.log", satir(1, "hata", "deneme", {
      hata: 'invalid input syntax for type integer: "Ayşe Uydurma" ENOENT, open \'C:\\Belgeler\\Ayşe Uydurma.pdf\'', kullanici: "ayse.uydurma", belirtec: "abc", ip: "10.1.2.3",
      ayrinti: { a: "0532 123 45 67 +905321234567 10000000146 a.b@ornek.com parola=Gizli123" }, yol: "/api/x?ad=Uydurma",
    }));
    const m = JSON.stringify((await gunlukOku(1, klasor)).kayitlar);
    for (const gizli of ["Uydurma", "ayse", "abc", "10.1.2.3", "532", "10000000146", "ornek.com", "Gizli123", "Belgeler"]) expect(m, gizli).not.toContain(gizli);
    expect(m).toContain("invalid input syntax for type integer");
    expect(gunlukTemizle(satir(1, "bilgi", "x", { ms: 5321234 }))).toContain("5321234");
  });

  it("liste okunur yazılır; yol silinirken hata kodu kalır", async () => {
    yaz("TTPersis.out.log", satir(1, "bilgi", "x", { saatler: ["20:00", "21:00"], hata: "spawnSync C:\\olmayan\\pg_dump.exe ENOENT" }));
    expect((await gunlukOku(1, klasor)).kayitlar[0]!.alanlar).toEqual([["saatler", "20:00, 21:00"], ["hata", "spawnSync … ENOENT"]]);
  });

  it("klasör yoksa ya da boşsa bulunamadı döner", async () => {
    expect(await gunlukOku(1, join(klasor, "yok"))).toEqual({ bulundu: false, enEski: null, kayitlar: [] });
    expect((await gunlukOku(1, klasor)).bulundu).toBe(false);
  });
});

it("günlük satırı: liste liste kalır, gizli alan basılmaz", () => {
  expect(JSON.parse(logSatiri("bilgi", "x", { saatler: ["20:00"], ic: [{ parola: "gizli" }] }))).toMatchObject({ saatler: ["20:00"], ic: [{ parola: "***" }] });
});
