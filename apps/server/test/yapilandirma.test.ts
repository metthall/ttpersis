import { describe, expect, it } from "vitest";
import { sunucuYapilandirmasi, SunucuYapilandirmaHatasi } from "../src/yapilandirma.js";

describe("sunucuYapilandirmasi", () => {
  it("TLS yoksa ve geliştirme izni yoksa başlamaz", () => {
    expect(() => sunucuYapilandirmasi({})).toThrow(/TLS gerekli/);
  });
  it("TT_DEV_HTTP yalnız loopback'te kabul edilir", () => {
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1" })).toMatchObject({ host: "127.0.0.1", port: 8443, tls: null });
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_SERVER_HOST: "localhost" }).tls).toBeNull();
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_SERVER_HOST: "0.0.0.0" })).toThrow(SunucuYapilandirmaHatasi);
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_SERVER_HOST: "192.168.1.20" })).toThrow(/loopback/);
  });
  it("sertifika ve anahtar birlikte verilmeli; okunamazsa hata", () => {
    expect(() => sunucuYapilandirmasi({ TT_TLS_CERT: "a.pem" })).toThrow(/birlikte/);
    expect(() => sunucuYapilandirmasi({ TT_TLS_CERT: "yok.pem", TT_TLS_KEY: "yok.key" })).toThrow(/okunamadı/);
  });
  it("port doğrulanır", () => {
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_SERVER_PORT: "99999" })).toThrow(/PORT/);
  });
});
