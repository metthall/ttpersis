import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ayarCoz, ayarDosyasi, ayarliOrtam, ayarOku, ayarYaz, satirYaz, sunucuKok } from "../src/ayar-dosyasi.mjs";

let kok: string;
const yaz = (ad: string, icerik: string) => { const y = join(kok, ad); mkdirSync(dirname(y), { recursive: true }); writeFileSync(y, icerik); };
beforeEach(() => { kok = mkdtempSync(join(tmpdir(), "ayar test ")); });
afterEach(() => rmSync(kok, { recursive: true, force: true }));

describe("ayar dosyaları", () => {
  it("server.env ile secrets birlikte okunur; ortam değişkeni üstündür", () => {
    yaz("config/server.env", "\uFEFF# yorum\r\nTT_DB_NAME=ornek\r\nTT_PORT = 8444 \r\nTT_PG_BIN=\"C:\\Ornek Klasor\\bin\"\r\n");
    yaz("config/secrets/db-password", "uydurma parola #1=\r\n");
    expect(ayarOku(kok, {}).dosyalar).toEqual(["config/server.env", "config/secrets/db-password"]);
    expect(ayarliOrtam(kok, { TT_PORT: "9000" })).toEqual({ TT_DB_NAME: "ornek", TT_PORT: "9000", TT_PG_BIN: "C:\\Ornek Klasor\\bin", TT_DB_PASSWORD: "uydurma parola #1=" });
    expect(ayarliOrtam(kok, { TT_DB_NAME: "" }).TT_DB_NAME).toBe("");
  });
  it(".env.local yalnız server.env yoksa okunur", () => {
    yaz(".env.local", "TT_DB_NAME=yerel\nTT_DB_PASSWORD=uydurma\n");
    expect(ayarOku(kok, {}).degerler).toEqual({ TT_DB_NAME: "yerel", TT_DB_PASSWORD: "uydurma" });
    yaz("config/server.env", "TT_DB_NAME=yeni\n");
    expect(ayarOku(kok, {}).degerler).toEqual({ TT_DB_NAME: "yeni" });
  });
  it("yalıtılmış denemede hiçbir dosya okunmaz", () => {
    yaz("config/server.env", "TT_DB_NAME=canli\n"); yaz("config/secrets/db-password", "uydurma");
    expect(ayarOku(kok, { TT_IZOLE_DENEME: "1" })).toEqual({ degerler: {}, dosyalar: [] });
  });
  it("eski ad, server.env içinde parola ve boş parola dosyası açık iletiyle reddedilir; değer iletiye girmez", () => {
    yaz("config/server.env", "TT_PG_DATABASE=x\n");
    expect(() => ayarOku(kok, {})).toThrow(/TT_PG_DATABASE → TT_DB_NAME/);
    yaz("config/server.env", "TT_DB_PASSWORD=cok-gizli\n");
    expect(() => ayarOku(kok, {})).toThrow(/config\/secrets\/db-password/);
    expect(() => ayarOku(kok, {})).not.toThrow(/cok-gizli/);
    yaz("config/server.env", "TT_DB_NAME=x\n"); yaz("config/secrets/backup-password", "\n");
    expect(() => ayarOku(kok, {})).toThrow(/backup-password dosyası boş/);
  });
  it("kök: TT_ROOT, 'app' klasörünün üstü ya da deponun kendisi; göreli yollar köke göre çözülür", () => {
    expect(sunucuKok(join(kok, "app"), {})).toBe(resolve(kok));
    expect(sunucuKok(kok, {})).toBe(resolve(kok));
    expect(sunucuKok(kok, { TT_ROOT: join(kok, "baska") })).toBe(join(kok, "baska"));
    yaz("config/server.env", "TT_TLS_CERT=config/tls/server.crt\nTT_BACKUP_DIR=backups\n");
    expect(ayarOku(join(kok, "app"), {}).degerler).toEqual({ TT_TLS_CERT: join(kok, "config", "tls", "server.crt"), TT_BACKUP_DIR: join(kok, "backups") });
  });
  it("ayarYaz: parola secrets'a, ad server.env'e; diğer satırlar korunur. .env.local düzeninde ikisi de oraya", () => {
    yaz("config/server.env", "# yorum\r\nTT_DB_READONLY_USER=eski\r\nTT_PORT=1\r\n");
    expect(ayarYaz(kok, { TT_DB_READONLY_USER: "rol", TT_DB_READONLY_PASSWORD: "uydurma" }, {})).toEqual(["config/secrets/db-readonly-password", "config/server.env"]);
    expect(readFileSync(join(kok, "config/server.env"), "utf8")).toBe("# yorum\r\nTT_DB_READONLY_USER=rol\r\nTT_PORT=1\r\n");
    expect(ayarOku(kok, {}).degerler).toEqual({ TT_DB_READONLY_USER: "rol", TT_DB_READONLY_PASSWORD: "uydurma", TT_PORT: "1" });
    rmSync(join(kok, "config"), { recursive: true }); yaz(".env.local", "TT_PORT=2\n");
    expect(ayarYaz(kok, { TT_DB_READONLY_PASSWORD: "uydurma" }, {})).toEqual([".env.local"]);
    expect(existsSync(join(kok, "config"))).toBe(false);
  });
  it("satirYaz boş metne de yazar", () => expect(satirYaz("", { A: "1" })).toBe("A=1\n"));
  it("repodaki örnek dosya geçerlidir: parola ve eski ad içermez", () => {
    const depo = fileURLToPath(new URL("../../..", import.meta.url));
    yaz("config/server.env", readFileSync(join(depo, "config/server.env.example"), "utf8"));
    expect(ayarDosyasi(kok, {})).toMatchObject({ yeni: true });
    expect(ayarOku(kok, {}).degerler).toMatchObject({ TT_ENV: "development", TT_DB_USER: "ttpersis_app" });
    expect(Object.keys(ayarCoz("# A=1\nB=2"))).toEqual(["B"]);
  });
});
