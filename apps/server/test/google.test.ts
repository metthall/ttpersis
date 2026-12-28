import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alanCoz, alanSifrele, gizliCoz, gizliSifrele } from "../src/kaynak/gizli.js";
import { mimeOlustur } from "../src/google/gmail.js";
import { redirectUriHesapla, sirTemizle } from "../src/google/oauth.js";
import { sheetKimligiCoz, sheetSutunHarfi } from "../src/google/sheets.js";
import { tumGunBitis } from "../src/google/takvim.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";

describe("Google Workspace birim testleri (PG gerekmez)", () => {
  let geciciKlasor = "";
  const eskiAnahtarYolu = process.env.TT_KAYNAK_ANAHTAR_DOSYASI;

  beforeAll(() => {
    geciciKlasor = mkdtempSync(join(tmpdir(), "hr-google-test-"));
    process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(geciciKlasor, "anahtar");
  });

  afterAll(() => {
    if (eskiAnahtarYolu === undefined) delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
    else process.env.TT_KAYNAK_ANAHTAR_DOSYASI = eskiAnahtarYolu;
    rmSync(geciciKlasor, { recursive: true, force: true });
  });

  it("alanSifrele / alanCoz bağlam korumalıdır ve gizliSifrele ile uyumludur", () => {
    const sifreli = alanSifrele("gizli-deger-123", "google:client_secret");
    expect(sifreli.startsWith("v1:")).toBe(true);
    expect(alanCoz(sifreli, "google:client_secret")).toBe("gizli-deger-123");
    expect(() => alanCoz(sifreli, "google:refresh_token")).toThrow();

    const vk = gizliSifrele("kaynak-parola", 42);
    expect(gizliCoz(vk, 42)).toBe("kaynak-parola");
    expect(alanCoz(vk, "vk:42")).toBe("kaynak-parola");
    expect(() => gizliCoz(vk, 43)).toThrow();
  });

  it("mimeOlustur: Türkçe RFC 2047 konu, multipart ek ve CRLF injection reddi", () => {
    const b64 = mimeOlustur({
      kime: ["ornek@sirketiniz.com"],
      cc: ["bilgi@sirketiniz.com"],
      konu: "Aylık Ücret Özeti — Şubat",
      metin: "Merhaba, özet ektedir.",
    });
    const metin = Buffer.from(b64, "base64url").toString("utf8");
    expect(metin).toContain("To: ornek@sirketiniz.com");
    expect(metin).toContain("Cc: bilgi@sirketiniz.com");
    expect(metin).toContain("Subject: =?UTF-8?B?");

    const ekliB64 = mimeOlustur({
      kime: ["ornek@sirketiniz.com"],
      konu: "Belge Eki",
      metin: "Ekte PDF var",
      ekler: [{ ad: "rapor-örnek.pdf", mimeType: "application/pdf", icerik: Buffer.from("%PDF-1.4") }],
    });
    const ekli = Buffer.from(ekliB64, "base64url").toString("utf8");
    expect(ekli).toContain("multipart/mixed");
    expect(ekli).toContain("filename*=UTF-8''");
    expect(ekli).toContain(Buffer.from("%PDF-1.4").toString("base64"));

    expect(() => mimeOlustur({ kime: ["ornek@sirketiniz.com\r\nBcc: kotu@evil.test"], konu: "x", metin: "y" })).toThrow();
    expect(() => mimeOlustur({ kime: ["ornek@sirketiniz.com"], konu: "x\nBcc: kotu@evil.test", metin: "y" })).toThrow();
  });

  it("sheetKimligiCoz ve sheetSutunHarfi doğru çalışır", () => {
    expect(sheetSutunHarfi(1)).toBe("A");
    expect(sheetSutunHarfi(26)).toBe("Z");
    expect(sheetSutunHarfi(27)).toBe("AA");
    expect(sheetSutunHarfi(702)).toBe("ZZ");
    expect(() => sheetSutunHarfi(0)).toThrow();

    expect(sheetKimligiCoz("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrSt/edit#gid=12345"))
      .toEqual({ spreadsheetId: "1AbCdEfGhIjKlMnOpQrSt", gid: "12345" });
    expect(sheetKimligiCoz("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrSt/edit?gid=99"))
      .toEqual({ spreadsheetId: "1AbCdEfGhIjKlMnOpQrSt", gid: "99" });
    expect(() => sheetKimligiCoz("https://evil.example/spreadsheets/d/1AbCdEfGhIjKlMnOpQrSt")).toThrow();
  });

  it("tumGunBitis ay ve yıl geçişlerini doğru hesaplar", () => {
    expect(tumGunBitis("2026-01-10")).toBe("2026-01-11");
    expect(tumGunBitis("2026-01-31")).toBe("2026-02-01");
    expect(tumGunBitis("2026-12-31")).toBe("2027-01-01");
  });

  it("redirectUriHesapla ortam değişkenini önceler ve geçersiz Host başlığını reddeder", () => {
    expect(redirectUriHesapla("evil.test", false, { TT_GOOGLE_REDIRECT_URI: "https://hr.sirketiniz.com/api/google/donus" }))
      .toBe("https://hr.sirketiniz.com/api/google/donus");
    expect(redirectUriHesapla("localhost:8443", false, {})).toBe("http://localhost:8443/api/google/donus");
    expect(redirectUriHesapla("hr.sirketiniz.com", true, {})).toBe("https://hr.sirketiniz.com/api/google/donus");
    expect(() => redirectUriHesapla("evil.test/path", true, {})).toThrow();
    expect(() => redirectUriHesapla(undefined, true, {})).toThrow();
  });

  it("sirTemizle gizli değerleri maskeler ve DB_DISLANAN tüm google tablolarını içerir", () => {
    expect(sirTemizle("hata: gizli-token-xyz oldu", ["gizli-token-xyz"])).toBe("hata: *** oldu");
    for (const t of ["google_baglanti", "google_oauth_durum", "google_takvim_eslesme", "google_islem_gunlugu"]) {
      expect(DB_DISLANAN).toContain(t);
    }
  });
});
