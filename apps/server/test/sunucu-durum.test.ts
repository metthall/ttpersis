import { describe, expect, it, vi } from "vitest";
import { izlemeBaslat } from "../src/izleme.js";
import { durumUyarilari } from "../src/rotalar/sunucu-durum.js";

const simdi = new Date("2026-12-29T12:00:00Z");
const iyi = { yedekAcik: true, yedekUyarilari: [], driveAcik: true, bosDiskMb: 300 * 1024, sertifikaBitis: new Date("2028-01-01"), simdi };

describe("sunucu durumu uyarıları", () => {
  it("her şey yolundaysa uyarı yok", () => expect(durumUyarilari(iyi)).toEqual([]));
  it("yedek kapalıysa yalnız onu söyler, Drive'ı ayrıca saymaz", () => {
    expect(durumUyarilari({ ...iyi, yedekAcik: false, driveAcik: false, yedekUyarilari: ["x"] })).toEqual([expect.stringMatching(/Otomatik yedek kapalı/)]);
  });
  it("Drive kapalı, disk az ve sertifika bitiyor", () => {
    expect(durumUyarilari({ ...iyi, driveAcik: false, bosDiskMb: 19 * 1024 + 500, sertifikaBitis: new Date("2027-01-08T12:00:00Z") }))
      .toEqual([expect.stringMatching(/Drive kopyası kapalı/), "Diskte yer azalıyor: 19 GB boş.", expect.stringMatching(/10 gün sonra bitiyor/)]);
    expect(durumUyarilari({ ...iyi, sertifikaBitis: new Date("2026-12-28") })).toEqual([expect.stringMatching(/süresi doldu/)]);
  });
});

it("veritabanı kapalıyken izleme sunucuyu düşürmez ve günlüğe bir kez yazar", async () => {
  vi.useFakeTimers();
  const log = vi.fn();
  const z = izlemeBaslat({ query: () => Promise.reject(new Error("kapalı")) } as never, log);
  await vi.advanceTimersByTimeAsync(1); await vi.waitFor(() => expect(log).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(log).toHaveBeenCalledTimes(1);
  z.durdur(); vi.useRealTimers();
});
