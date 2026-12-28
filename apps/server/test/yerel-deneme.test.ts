import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ayarDogrula, denemeOrtami, surecKomutuUyuyor } from "../scripts/yerel-deneme.mjs";
import { ortam } from "../scripts/yedek-ortak.mjs";
import { envYukle } from "@bordro/db-pg";

afterEach(() => vi.unstubAllEnvs());
describe("bağımsız yerel deneme", () => {
  const kok = resolve("deneme-deposu");
  const ayar = { isaret: "tt-persis-yerel-deneme-v1", veri: join(kok, ".araclar/yerel-deneme/data"), port: 15444, parola: "a".repeat(64), bin: "ornek-bin" };
  it("yalnız işaretli ve bu depoya ait veri klasörü kabul edilir", () => {
    expect(ayarDogrula(ayar, kok)).toBe(ayar);
    for (const ek of [{ isaret: "" }, { veri: resolve("baska-veri") }, { veri: "goreli/data" }, { port: 543 }, { port: 65536 }, { parola: "yanlis" }]) {
      expect(() => ayarDogrula({ ...ayar, ...ek }, kok)).toThrow(/geçersiz/);
    }
  });
  it("gerçek HR/PG ayarları devralınmaz; yalnız loopback ve deneme kullanılır", () => {
    const env = denemeOrtami(ayar, { PATH: "ornek-path", TT_PG_HOST: "uzak.invalid", TT_PG_DATABASE: "ornek_canli", TT_PG_PASSWORD: "ornek-parola", TT_PG_OKUMA_PASSWORD: "ornek", TT_VERI_KLASOR: "ornek-klasor", PGHOST: "uzak.invalid", TT_YEDEK_KLASOR: "ornek-yedek" });
    expect(env).toMatchObject({ PATH: "ornek-path", TT_IZOLE_DENEME: "1", TT_PG_HOST: "127.0.0.1", TT_PG_USER: "tt_deneme_app", TT_DENEME_DB: "hrstudio_deneme", TT_YEDEK_ZAMANLAYICI: "0", TT_KAYNAK_ZAMANLAYICI: "0", TT_YEDEK_KLASOR: "" });
    expect(env.TT_PG_DATABASE).not.toBe("ornek_canli");
    expect(env.TT_PG_OKUMA_USER).toBe("tt_deneme_okuma");
    expect(env.TT_PG_OKUMA_PASSWORD).toBe(ayar.parola);
    for (const ad of ["PGHOST", "TT_VERI_KLASOR"]) expect(env).not.toHaveProperty(ad);
  });
  it("kapatmada yalnız tam deneme betiğinin süreç komutu eşleşir", () => {
    const betik = join(kok, "apps/server/scripts/deneme-baslat.mjs");
    expect(surecKomutuUyuyor(`node "${betik}"`, betik)).toBe(true);
    expect(surecKomutuUyuyor(`node "${betik}.baska"`, betik)).toBe(false);
    expect(surecKomutuUyuyor("node baska-depo/deneme-baslat.mjs", betik)).toBe(false);
    expect(surecKomutuUyuyor("", betik)).toBe(false);
  });
  it("yalıtılmış denemede .env.local iki ayar okuyucusundan da yüklenmez", () => {
    const yer = mkdtempSync(join(tmpdir(), "yerel-deneme-env-"));
    try {
      writeFileSync(join(yer, ".env.local"), "TT_DENEME_ENV_SINAMA=ornek\n");
      vi.stubEnv("TT_IZOLE_DENEME", "1");
      expect(envYukle(yer)).toEqual([]);
      expect(ortam(yer)).not.toHaveProperty("TT_DENEME_ENV_SINAMA");
      vi.stubEnv("TT_IZOLE_DENEME", "0");
      expect(ortam(yer).TT_DENEME_ENV_SINAMA).toBe("ornek");
    } finally { rmSync(yer, { recursive: true, force: true }); }
  });
});
