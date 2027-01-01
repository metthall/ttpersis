// Yedeklerin Google Drive kopyası (ops/ttpersis.ps1 `_drive-kopya`): uydurma dosyalarla, Drive yerine geçici klasör. Yalnız Windows'ta çalışır.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { driveDurumuOku } from "../src/yedek-zamanlayici.js";

const BETIK = fileURLToPath(new URL("../../../ops/ttpersis.ps1", import.meta.url));

describe.skipIf(process.platform !== "win32")("Google Drive kopyası", { timeout: 60_000 }, () => {
  let kok: string, kaynak: string, drive: string, hedef: string;
  beforeEach(() => {
    kok = mkdtempSync(join(tmpdir(), "drive kopya-"));
    kaynak = join(kok, "yedek"); drive = join(kok, "Drive'ım"); hedef = join(drive, "db_backup", "PG_Db");
    mkdirSync(kaynak); mkdirSync(join(drive, "db_backup"), { recursive: true });
  });
  afterEach(() => rmSync(kok, { recursive: true, force: true }));

  const yaz = (klasor: string, gun: string, saat = "200000", icerik = `sifreli ${gun} ${saat}`): string => {
    const ad = `hrstudio-${gun}-${saat}.hryedek`;
    writeFileSync(join(klasor, ad), icerik); writeFileSync(join(klasor, `${ad}.sha256`), "ozet");
    return ad;
  };
  // PowerShell 7'den gelen modül yolu, Windows PowerShell 5.1'de Get-FileHash'i
  // gizleyebilir. Alt süreç kendi sürümünün varsayılan modüllerini bulsun.
  const kopyala = (...ek: string[]) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", BETIK, "_drive-kopya", "-Kaynak", kaynak, "-Hedef", hedef, ...ek], {
    encoding: "utf8",
    env: Object.fromEntries(Object.entries(process.env).filter(([ad]) => ad.toLowerCase() !== "psmodulepath")),
  });
  const yedekler = (): string[] => readdirSync(hedef).filter((f) => f.endsWith(".hryedek")).sort();

  it("yalnız yedek ve özetini kopyalar; içerik aynıdır, ikinci çalışma bir şey bozmaz", () => {
    const a = yaz(kaynak, "20261228"), b = yaz(kaynak, "20261229");
    writeFileSync(join(kaynak, "backup-password"), "gizli"); writeFileSync(join(kaynak, "yedek-durum.json"), "{}");
    expect(kopyala("-Deneme").status).toBe(0);
    const beklenen = [a, `${a}.sha256`, b, `${b}.sha256`].sort();
    expect(readdirSync(hedef).sort()).toEqual(beklenen);
    expect(readFileSync(join(hedef, b))).toEqual(readFileSync(join(kaynak, b)));
    expect(driveDurumuOku(kaynak)).toMatchObject({ tamam: true, sonYedek: b, adet: 2, hata: null });
    expect(kopyala("-Deneme").status).toBe(0);
    expect(readdirSync(hedef).sort()).toEqual(beklenen);
  });

  it("yarım kalmış kopyayı yeniden alır, artığı temizler", () => {
    const a = yaz(kaynak, "20261229");
    mkdirSync(hedef); writeFileSync(join(hedef, a), "yar"); writeFileSync(join(hedef, "ttpersis-hrstudio-20261229-200000.parca"), "yar");
    expect(kopyala("-Deneme").status).toBe(0);
    expect(readFileSync(join(hedef, a), "utf8")).toBe("sifreli 20261229 200000");
    expect(readdirSync(hedef).some((f) => f.endsWith(".parca"))).toBe(false);
  });

  it("14 günlük + 8 haftalık saklar, günde en yenisi kalır, yabancı dosyaya dokunmaz", () => {
    mkdirSync(hedef);
    // 2026-12-29 Salı'dan geriye 100 gün
    const gun = (n: number): string => new Date(Date.UTC(2026, 11, 29 - n)).toISOString().slice(0, 10).replaceAll("-", "");
    for (let i = 1; i < 100; i++) yaz(hedef, gun(i));
    const kopyalar = yedekler();
    writeFileSync(join(kaynak, "drive-durum.json"), JSON.stringify({ tamam: true, hedef, kopyalar }));
    writeFileSync(join(hedef, "notlarim.txt"), "x");
    yaz(kaynak, gun(0), "100000"); const son = yaz(kaynak, gun(0), "200000");
    expect(kopyala("-Deneme").status).toBe(0);
    const y = yedekler();
    expect(y).toContain(son); expect(y).not.toContain(`hrstudio-${gun(0)}-100000.hryedek`);
    // 14 gün 29-16 Aralık; haftaların en yenisi: 29, 27, 20 Aralık (günlüklerin içinde) + 13, 6 Aralık, 29, 22, 15 Kasım
    expect(y.length).toBe(19);
    expect(y.slice(0, 5).map((f) => f.slice(9, 17))).toEqual(["20261115", "20261122", "20261129", "20261206", "20261213"]);
    expect(existsSync(join(hedef, "notlarim.txt"))).toBe(true);
    expect(readdirSync(hedef).filter((f) => f.endsWith(".sha256")).length).toBe(19);
  });

  it("klasördeki eski sistem yedeklerine (aynı ad biçimi) dokunmaz, onları saklama sayısına katmaz", () => {
    mkdirSync(hedef);
    const eski = ["20250101", "20250102", "20261227", "20261229"].map((g) => yaz(hedef, g, "090000"));
    writeFileSync(join(hedef, "hrstudio-20261229-090100.parca"), "eski sistemin süren kopyası");
    const a = yaz(kaynak, "20261228"), b = yaz(kaynak, "20261229");
    for (let i = 0; i < 2; i++) {
      expect(kopyala("-Deneme").status).toBe(0);
      expect(yedekler()).toEqual([...eski, a, b].sort());
    }
    expect(existsSync(join(hedef, "hrstudio-20261229-090100.parca"))).toBe(true);
    expect(driveDurumuOku(kaynak)).toMatchObject({ adet: 2, kopyalar: [a, b] });
  });

  it("Drive bir süre kapalı kalınca kendi kopyalarının listesini unutmaz", () => {
    const a = yaz(kaynak, "20261229", "100000");
    expect(kopyala("-Deneme").status).toBe(0);
    renameSync(drive, `${drive}-kapali`);
    expect(kopyala("-Deneme").status).toBe(1);
    renameSync(`${drive}-kapali`, drive);
    rmSync(join(kaynak, a)); const b = yaz(kaynak, "20261229", "200000");
    expect(kopyala("-Deneme").status).toBe(0);
    expect(yedekler()).toEqual([b]); // aynı günün eski kopyası bizimdi, silindi
  });

  it("Drive kapalıysa klasör uydurmaz, hata yazar ve son başarıyı korur", () => {
    yaz(kaynak, "20261229");
    expect(kopyala("-Deneme").status).toBe(0);
    const once = driveDurumuOku(kaynak)!.sonBasari;
    rmSync(drive, { recursive: true });
    expect(kopyala("-Deneme").status).toBe(1);
    expect(existsSync(drive)).toBe(false);
    expect(driveDurumuOku(kaynak)).toMatchObject({ tamam: false, sonBasari: once });
  });

  it("kaynakta yedek yoksa Drive'dakilere dokunmaz", () => {
    mkdirSync(hedef); yaz(hedef, "20261201");
    expect(kopyala("-Deneme").status).toBe(1);
    expect(yedekler().length).toBe(1);
  });
});
