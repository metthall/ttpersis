import { describe, expect, it } from "vitest";
import { saatleriCoz, sonGecenSaat, yedekKarari, yedekUyarilari } from "../src/yedek-plan.js";

const S = saatleriCoz(undefined);                       // 20:00
const t = (g: string, s: string) => new Date(`${g}T${s}:00`);   // yerel saat
// 2026-12-21 Pazartesi, 2026-12-19 Cumartesi, 2026-12-20 Pazar

describe("yedek zamanlama kuralları", () => {
  it("varsayılan her gün 20:00; geçersiz saat reddedilir, birden çok saat sıralanır", () => {
    expect(S).toEqual([{ saat: 20, dk: 0 }]);
    expect(() => saatleriCoz("25:00")).toThrow(); expect(() => saatleriCoz("abc")).toThrow();
    expect(saatleriCoz("17:30, 09:00").map((x) => x.saat)).toEqual([9, 17]);
  });
  it("son yedek saati: bugünkü geçmediyse dünkü (ay başında da)", () => {
    expect(sonGecenSaat(t("2026-12-21", "20:00"), S)).toEqual(t("2026-12-21", "20:00"));
    expect(sonGecenSaat(t("2026-12-21", "19:59"), S)).toEqual(t("2026-12-20", "20:00"));
    expect(sonGecenSaat(t("2027-01-01", "08:00"), S)).toEqual(t("2026-12-31", "20:00"));
  });
  it("hiç yedek yoksa hemen alınır", () => {
    expect(yedekKarari(t("2026-12-21", "09:00"), null, S)).toEqual({ al: true, neden: "ilk-yedek" });
  });
  it("20:00'de alınır, bir kez alınır; sunucu açık kaldıkça ertesi 20:00'ye kadar yenisi alınmaz", () => {
    expect(yedekKarari(t("2026-12-21", "19:59"), t("2026-12-20", "20:01"), S)).toEqual({ al: false });
    expect(yedekKarari(t("2026-12-21", "20:00"), t("2026-12-20", "20:01"), S)).toEqual({ al: true, neden: "saat-geldi" });
    expect(yedekKarari(t("2026-12-21", "20:05"), t("2026-12-21", "20:01"), S)).toEqual({ al: false });
    expect(yedekKarari(t("2026-12-22", "10:00"), t("2026-12-21", "20:01"), S)).toEqual({ al: false });
  });
  it("gündüz elle alınan yedek 20:00 yedeğinin yerine geçmez", () => {
    expect(yedekKarari(t("2026-12-21", "20:00"), t("2026-12-21", "15:00"), S)).toEqual({ al: true, neden: "saat-geldi" });
  });
  it("hafta sonu da alınır", () => {
    expect(yedekKarari(t("2026-12-19", "20:00"), t("2026-12-18", "20:01"), S)).toEqual({ al: true, neden: "saat-geldi" });
    expect(yedekKarari(t("2026-12-20", "20:00"), t("2026-12-19", "20:01"), S)).toEqual({ al: true, neden: "saat-geldi" });
  });
  it("20:00'de kapalıysa sonraki açılışta telafi edilir", () => {
    expect(yedekKarari(t("2026-12-22", "08:35"), t("2026-12-21", "18:00"), S)).toEqual({ al: true, neden: "saat-geldi" });
  });
  it("açılışta son yedek 12 saatten eskiyse saat beklenmez; açılış dışında bu kural çalışmaz", () => {
    expect(yedekKarari(t("2026-12-22", "08:35"), t("2026-12-21", "20:01"), S, 12)).toEqual({ al: true, neden: "telafi-eski" });
    expect(yedekKarari(t("2026-12-22", "07:35"), t("2026-12-21", "20:01"), S, 12)).toEqual({ al: false });
  });
});

describe("yedek uyarıları", () => {
  const acik = t("2026-12-14", "08:00");
  const d = (sonBasari: string, extra = {}) => ({ sonBasari: new Date(sonBasari).toISOString(), zaman: new Date(sonBasari).toISOString(), tamam: true, kopyaVar: true, ...extra });
  it("dün 20:00 yedeği varsa ertesi gün boyunca uyarı yok", () => {
    expect(yedekUyarilari(d("2026-12-20T20:01:00"), t("2026-12-21", "09:30"), acik)).toEqual([]);
    expect(yedekUyarilari(d("2026-12-20T20:01:00"), t("2026-12-21", "19:59"), acik)).toEqual([]);
  });
  it("20:00 yedeği alınmadıysa süre tanınır, sonra beklenen zamanıyla uyarır; hafta sonu da", () => {
    expect(yedekUyarilari(d("2026-12-20T20:01:00"), t("2026-12-21", "20:10"), acik)).toEqual([]);
    expect(yedekUyarilari(d("2026-12-20T20:01:00"), t("2026-12-21", "20:20"), acik).join()).toMatch(/21\.12\.2026 20:00/);
    expect(yedekUyarilari(d("2026-12-18T20:01:00"), t("2026-12-20", "10:00"), acik).join()).toMatch(/19\.12\.2026 20:00/);
  });
  it("sunucu yeni açıldıysa telafi yedeğine süre tanınır", () => {
    expect(yedekUyarilari(d("2026-12-18T20:01:00"), t("2026-12-21", "08:40"), t("2026-12-21", "08:35"))).toEqual([]);
  });
  it("Drive kopyası açıksa ikinci kopya uyarısı kalkar; 2 gün yenilenmezse ya da hiç yapılamadıysa uyarır", () => {
    const y = d("2026-12-20T20:01:00", { kopyaVar: false }), simdi = t("2026-12-21", "09:30");
    const drive = (g: string, s: string) => ({ tamam: true, sonBasari: t(g, s).toISOString() });
    expect(yedekUyarilari(y, simdi, acik, { drive: drive("2026-12-21", "09:10") })).toEqual([]);
    expect(yedekUyarilari(y, simdi, acik, { drive: drive("2026-12-19", "09:29") }).join()).toMatch(/Google Drive/);
    expect(yedekUyarilari(y, simdi, acik, { drive: { tamam: null } }).join()).toMatch(/Google Drive/);
  });
  it("başarısız yedek, ikinci kopya yokluğu ve durum dosyası yokluğu uyarır", () => {
    expect(yedekUyarilari(d("2026-12-20T20:01:00", { tamam: false, hata: "x" }), t("2026-12-21", "18:30"), acik).join()).toMatch(/tamamlanamadı/);
    expect(yedekUyarilari(d("2026-12-20T20:01:00", { kopyaVar: false }), t("2026-12-21", "09:30"), acik).join()).toMatch(/İkinci kopya/);
    expect(yedekUyarilari(null, t("2026-12-21", "09:30"), acik)[0]).toMatch(/durum dosyası yok/);
  });
});
