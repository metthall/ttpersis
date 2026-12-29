import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { acilisAyarlari, sunucuYapilandirmasi, SunucuYapilandirmaHatasi } from "../src/yapilandirma.js";

describe("sunucuYapilandirmasi", () => {
  it("TLS yoksa ve geliştirme izni yoksa başlamaz", () => {
    expect(() => sunucuYapilandirmasi({})).toThrow(/TLS gerekli/);
  });
  it("TT_DEV_HTTP yalnız loopback'te kabul edilir", () => {
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1" })).toMatchObject({ host: "127.0.0.1", port: 8443, tls: null });
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "localhost" }).tls).toBeNull();
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "0.0.0.0" })).toThrow(SunucuYapilandirmaHatasi);
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "192.168.1.20" })).toThrow(/loopback/);
  });
  it("sertifika ve anahtar birlikte verilmeli; okunamazsa hata", () => {
    expect(() => sunucuYapilandirmasi({ TT_TLS_CERT: "a.pem" })).toThrow(/birlikte/);
    expect(() => sunucuYapilandirmasi({ TT_TLS_CERT: "yok.pem", TT_TLS_KEY: "yok.key" })).toThrow(/okunamadı/);
  });
  it("port doğrulanır", () => {
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_PORT: "99999" })).toThrow(/PORT/);
  });
  it("TT_ENV doğrulanır; production'da şifresiz HTTP reddedilir", () => {
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_ENV: "canli" })).toThrow(/TT_ENV geçersiz/);
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_ENV: "production" })).toThrow(/production/);
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_ENV: "development", TT_AUTO_MIGRATE: "true" }).otoMigrasyon).toBe(true);
  });
});

describe("acilisAyarlari", () => {
  const tam = { TT_DEV_HTTP: "1", TT_DB_NAME: "d", TT_DB_USER: "u", TT_DB_PASSWORD: "uydurma" };
  it("bütün sorunları tek seferde bildirir", () => {
    expect(() => acilisAyarlari({ TT_PORT: "abc" })).toThrow(/TT_DB_NAME.*TT_PORT/);
    expect(() => acilisAyarlari({ ...tam, TT_DB_USER: "postgres" })).toThrow(/süper kullanıcı/);
    expect(acilisAyarlari(tam)).toMatchObject({ pg: { database: "d" }, sunucu: { port: 8443 } });
  });
  it("yarım yedek ayarı ve açılamayan yedek klasörü reddedilir", () => {
    const yer = mkdtempSync(join(tmpdir(), "acilis-"));
    try {
      expect(() => acilisAyarlari({ ...tam, TT_BACKUP_DIR: yer })).toThrow(/backup-password/);
      expect(() => acilisAyarlari({ ...tam, TT_BACKUP_DIR: yer, TT_BACKUP_PASSWORD: "kisa" })).toThrow(/16 karakter/);
      expect(() => acilisAyarlari({ ...tam, TT_BACKUP_PASSWORD: "u".repeat(16) })).toThrow(/TT_BACKUP_DIR/);
      writeFileSync(join(yer, "dosya"), "");
      expect(() => acilisAyarlari({ ...tam, TT_BACKUP_DIR: join(yer, "dosya", "alt"), TT_BACKUP_PASSWORD: "u".repeat(16) })).toThrow(/klasörü açılamadı/);
      expect(() => acilisAyarlari({ ...tam, TT_BACKUP_DIR: yer, TT_BACKUP_PASSWORD: "u".repeat(16), TT_YEDEK_SAATLER: "20.00" })).toThrow(/TT_YEDEK_SAATLER geçersiz/);
      expect(acilisAyarlari({ ...tam, TT_BACKUP_DIR: yer, TT_BACKUP_PASSWORD: "u".repeat(16) }).pg.user).toBe("u");
    } finally { rmSync(yer, { recursive: true, force: true }); }
  });
});
