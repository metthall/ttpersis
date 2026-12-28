import { describe, expect, it } from "vitest";
import { mesaiCoz, saatleriCoz, yedekKarari, yedekUyarilari } from "../src/yedek-plan.js";

const S = saatleriCoz(undefined);                       // 12:30, 17:30
const t = (g: string, s: string) => new Date(`${g}T${s}:00`);   // yerel saat
// 2026-12-21 Pazartesi, 2026-12-19 Cumartesi, 2026-12-20 Pazar

describe("yedek zamanlama kuralları", () => {
  it("saatler çözülür, geçersiz reddedilir", () => {
    expect(S.map((x) => x.saat * 60 + x.dk)).toEqual([750, 1050]);
    expect(() => saatleriCoz("25:00")).toThrow(); expect(() => saatleriCoz("abc")).toThrow();
    expect(saatleriCoz("17:30, 09:00").map((x) => x.saat)).toEqual([9, 17]);
  });
  it("ilk yedek hemen; saat gelmeden yeni yedek yok", () => {
    expect(yedekKarari(t("2026-12-21", "09:00"), null, S)).toEqual({ al: true, neden: "ilk-yedek" });
    expect(yedekKarari(t("2026-12-21", "12:00"), t("2026-12-21", "08:50"), S)).toEqual({ al: false });
  });
  it("saat gelince alınır; alındıktan sonra tekrar alınmaz", () => {
    expect(yedekKarari(t("2026-12-21", "12:31"), t("2026-12-21", "08:50"), S)).toEqual({ al: true, neden: "saat-geldi" });
    expect(yedekKarari(t("2026-12-21", "12:45"), t("2026-12-21", "12:32"), S)).toEqual({ al: false });
  });
  it("KAÇAN SAAT atlanmış sayılmaz: sunucu 12:30'dan sonra açılırsa o saatin yedeği telafi edilir", () => {
    expect(yedekKarari(t("2026-12-21", "14:10"), t("2026-12-21", "08:40"), S)).toEqual({ al: true, neden: "saat-geldi" });
  });
  it("17:30'dan sonra girilenler ertesi sabah açılışta yedeklenir (12 saat eşiği)", () => {
    expect(yedekKarari(t("2026-12-22", "08:35"), t("2026-12-21", "17:31"), S)).toEqual({ al: true, neden: "telafi-eski" });
    expect(yedekKarari(t("2026-12-21", "20:00"), t("2026-12-21", "17:31"), S)).toEqual({ al: false });
  });
  it("hafta sonu zamanlanmış saat tetiklemez (mesai günü değil), ama 12 saatten eskiyse açılışta telafi eder", () => {
    expect(yedekKarari(t("2026-12-19", "13:00"), t("2026-12-19", "09:00"), S)).toEqual({ al: false });
    expect(yedekKarari(t("2026-12-19", "10:00"), t("2026-12-18", "17:31"), S)).toEqual({ al: true, neden: "telafi-eski" });
  });
  it("mesai günleri/saatleri ayarlanır ve doğrulanır", () => {
    const cts = mesaiCoz("1,2,3,4,5,6", "09:00-13:00");
    expect(cts.gunler.has(6)).toBe(true);
    expect(yedekKarari(t("2026-12-19", "13:00"), t("2026-12-19", "09:00"), S, 12, cts)).toEqual({ al: true, neden: "saat-geldi" });
    expect(() => mesaiCoz("8", undefined)).toThrow(); expect(() => mesaiCoz(undefined, "18:00-08:30")).toThrow();
  });
});

describe("eski yedek uyarısı yalnız mesai günlerine göre", () => {
  const acik = t("2026-12-21", "08:00");
  const d = (sonBasari: string, extra = {}) => ({ sonBasari: new Date(sonBasari).toISOString(), zaman: new Date(sonBasari).toISOString(), tamam: true, kopyaVar: true, ...extra });
  it("hafta sonu (Pazar) hiç yedek olmasa da yaş uyarısı yok", () => {
    const pazarAcik = t("2026-12-20", "10:00");
    expect(yedekUyarilari(d("2026-12-18T17:31:00"), t("2026-12-20", "15:00"), pazarAcik)).toEqual([]);
  });
  it("Pazartesi sabahı açılışta telafiye süre tanınır; süre geçince bugün yedek yoksa uyarır", () => {
    expect(yedekUyarilari(d("2026-12-18T17:31:00"), t("2026-12-21", "08:40"), t("2026-12-21", "08:35"))).toEqual([]);
    expect(yedekUyarilari(d("2026-12-18T17:31:00"), t("2026-12-21", "09:30"), acik).join()).toMatch(/Bugün henüz başarılı yedek/);
    expect(yedekUyarilari(d("2026-12-21T08:40:00"), t("2026-12-21", "09:30"), acik)).toEqual([]);
  });
  it("sunucu mesai saati dışında kapalıyken (gece) uyarı üretmez; başarısız yedek ve ikinci kopya yoksa uyarır", () => {
    expect(yedekUyarilari(d("2026-12-21T17:31:00"), t("2026-12-22", "07:00"), t("2026-12-22", "06:30"))).toEqual([]);
    expect(yedekUyarilari(d("2026-12-21T17:31:00", { tamam: false, hata: "x" }), t("2026-12-21", "18:30"), acik).join()).toMatch(/tamamlanamadı/);
    expect(yedekUyarilari(d("2026-12-21T08:40:00", { kopyaVar: false }), t("2026-12-21", "09:30"), acik).join()).toMatch(/İkinci kopya/);
    expect(yedekUyarilari(null, t("2026-12-21", "09:30"), acik)[0]).toMatch(/durum dosyası yok/);
  });
});
