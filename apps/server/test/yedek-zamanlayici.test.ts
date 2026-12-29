import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { yedekZamanlayiciBaslat } from "../src/yedek-zamanlayici.js";
// @ts-expect-error düz .mjs yardımcı (tip dosyası yok)
import { silinecekYedekler } from "../scripts/yedek-ortak.mjs";

describe("yedek zamanlayıcı", () => {
  let klasor: string;
  let z: ReturnType<typeof yedekZamanlayiciBaslat> = null;
  const basariYaz = () => writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ tamam: true, sonBasari: new Date().toISOString() }));
  beforeEach(() => { klasor = mkdtempSync(join(tmpdir(), "yedek-z-")); vi.useFakeTimers(); });
  afterEach(() => { z?.durdur(); vi.useRealTimers(); rmSync(klasor, { recursive: true, force: true }); });
  const baslat = (calistir: () => Promise<number>) => { z = yedekZamanlayiciBaslat(() => {}, { TT_BACKUP_DIR: klasor, TT_BACKUP_PASSWORD: "u".repeat(16) }, calistir); };

  it("açık kalan sunucu üç günde yalnız 20:00'lerde birer yedek alır", async () => {
    vi.setSystemTime(new Date("2026-12-18T21:00:00")); basariYaz(); // Cuma
    const alinan: string[] = [];
    baslat(async () => { const d = new Date(); alinan.push(`${d.getDate()} ${d.getHours()}:${d.getMinutes()}`); basariYaz(); return 0; });
    await vi.advanceTimersByTimeAsync(72 * 3_600_000);
    expect(alinan).toEqual(["19 20:0", "20 20:0", "21 20:0"]);
  });

  it("açılışta 12 saatten eski yedek telafi edilir", async () => {
    vi.setSystemTime(new Date("2026-12-20T20:01:00")); basariYaz();
    vi.setSystemTime(new Date("2026-12-21T08:35:00"));
    const calistir = vi.fn(async () => { basariYaz(); return 0; });
    baslat(calistir);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calistir).toHaveBeenCalledTimes(1);
  });

  it("başarısız yedek 15 dakikada bir yeniden denenir", async () => {
    vi.setSystemTime(new Date("2026-12-21T19:59:30"));
    const calistir = vi.fn(async () => 1);
    baslat(calistir);
    await vi.advanceTimersByTimeAsync(46 * 60_000);
    expect(calistir.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(calistir.mock.calls.length).toBeLessThanOrEqual(4);
  });
});

describe("eski yedekleri silme", () => {
  const ad = (g: number, saat = "200000") => `hrstudio-202612${String(g).padStart(2, "0")}-${saat}.hryedek`;
  const simdi = new Date("2026-12-21T20:01:00");
  it("7 günden eskiler silinir; gün içindeki ek yedekler eski günleri erken sildirmez", () => {
    const gunluk = Array.from({ length: 10 }, (_, i) => ad(12 + i));
    const ek = Array.from({ length: 12 }, (_, i) => ad(21, `1${String(i).padStart(2, "0")}000`.slice(0, 6)));
    expect(silinecekYedekler([...gunluk, ...ek], simdi, 7).sort()).toEqual([ad(12), ad(13), ad(14)]);
  });
  it("uzun aradan sonra en yeni 7 dosya yaşına bakılmadan kalır; yabancı dosyaya dokunulmaz", () => {
    const eski = Array.from({ length: 9 }, (_, i) => ad(1 + i));
    expect(silinecekYedekler([...eski, "not.txt", "hrstudio-x.hryedek"], new Date("2027-03-01T20:00:00"), 7).sort()).toEqual([ad(1), ad(2)]);
  });
  it("geçersiz gün sayısı varsayılana (7) döner, hepsini silmez", () => {
    expect(silinecekYedekler([ad(20), ad(21)], simdi, Number("abc"))).toEqual([]);
  });
});
