import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { afterAll, describe, expect, it, vi } from "vitest";

const BETIK = fileURLToPath(new URL("../scripts/yedek.mjs", import.meta.url));
const PG_BIN = process.env.TT_PG_BIN ?? "";

describe.skipIf(!process.env.TT_DB_PASSWORD)("yedek betiği — yarım yedek korumalı, ikinci kopya yalnız şifreli", () => {
  const kok = mkdtempSync(join(tmpdir(), "bordro-yedek-"));
  const ana = join(kok, "ana"), kopya = join(kok, "drive");
  afterAll(() => { try { rmSync(kok, { recursive: true, force: true }); } catch { /* kilit */ } });
  const calistir = (ek: Record<string, string> = {}) => spawnSync(process.execPath, [BETIK], {
    env: { ...process.env, TT_PG_BIN: PG_BIN, TT_BACKUP_DIR: ana, TT_YEDEK_KOPYA_KLASOR: kopya, TT_BACKUP_PASSWORD: "test-yedek-parolasi-uydurma-1", ...ek }, encoding: "utf8",
  });
  const durum = () => JSON.parse(readFileSync(join(ana, "yedek-durum.json"), "utf8"));

  it("başarılı yedek: bütün dosya, ara dosya kalmaz, ikinci kopyada yalnız şifreli yedek + özet; parola hiçbir yere yazılmaz", () => {
    const r = calistir();
    expect(r.status, r.stderr).toBe(0);
    const dosyalar = readdirSync(ana).sort();
    expect(dosyalar.filter((f) => /\.(tmp|parca|dogrula)$/.test(f))).toEqual([]);
    expect(dosyalar.some((f) => f.endsWith(".hryedek"))).toBe(true);
    expect(dosyalar).not.toContain("yedek.kilit");
    const k = readdirSync(kopya).sort();
    expect(k.every((f) => /\.hryedek(\.sha256)?$/.test(f))).toBe(true);
    expect(k.length).toBe(2);
    for (const f of [...dosyalar.map((x) => join(ana, x)), ...k.map((x) => join(kopya, x))]) {
      if (/\.(hryedek|json|sha256)$/.test(f)) expect(readFileSync(f).includes("test-yedek-parolasi-uydurma-1")).toBe(false);
    }
    expect(durum()).toMatchObject({ tamam: true, kopyaVar: true });
    expect(durum().sonBasari).toBeTruthy();
  });

  it("kapanırken yarım kalan ara dosyalar sonraki çalışmada temizlenir; yarım dosya geçerli yedek sayılmaz", () => {
    writeFileSync(join(ana, "hrstudio-20200101-000000.parca"), "yarim");
    writeFileSync(join(ana, "hrstudio-20200101-000000.tmp"), "yarim");
    writeFileSync(join(kopya, "hrstudio-20200101-000000.parca"), "yarim");
    const onceki = readdirSync(ana).filter((f) => f.endsWith(".hryedek")).length;
    expect(calistir().status).toBe(0);
    expect(readdirSync(ana).filter((f) => /\.(tmp|parca)$/.test(f))).toEqual([]);
    expect(readdirSync(kopya).filter((f) => /\.parca$/.test(f))).toEqual([]);
    expect(readdirSync(ana).filter((f) => f.endsWith(".hryedek")).length).toBeGreaterThanOrEqual(onceki);
  });

  it("pg_dump başarısızsa: .hryedek oluşmaz, son BAŞARILI yedek zamanı korunur, durum başarısız yazar", () => {
    const sonBasari = durum().sonBasari;
    const sayi = readdirSync(ana).filter((f) => f.endsWith(".hryedek")).length;
    const r = calistir({ TT_DB_NAME: "olmayan_veritabani_uydurma" });
    expect(r.status).toBe(1);
    expect(readdirSync(ana).filter((f) => f.endsWith(".hryedek")).length).toBe(sayi);
    expect(readdirSync(ana).filter((f) => /\.(tmp|parca|dogrula)$/.test(f))).toEqual([]);
    expect(durum()).toMatchObject({ tamam: false, sonBasari });
  });

  it("kopya klasöründe anahtar/ortam dosyası varsa kopya yazılmaz (uyarı, çıkış kodu 3); asıl yedek geçerli kalır", () => {
    writeFileSync(join(kopya, ".env.local"), "TT_BACKUP_PASSWORD=x");
    const r = calistir();
    expect(r.status).toBe(3);
    expect(durum().hata).toMatch(/anahtar\/ortam/);
    rmSync(join(kopya, ".env.local"));
  });

  it("eşzamanlı çalışma engellenir (kilit); eski kilit (çöken bilgisayar) yok sayılır", () => {
    writeFileSync(join(ana, "yedek.kilit"), "1");
    expect(calistir().status).toBe(4);
    expect(existsSync(join(ana, "yedek.kilit"))).toBe(true);
    const eski = new Date(Date.now() - 4 * 3_600_000);
    // eski kilit: mtime 4 saat önce
    utimesSync(join(ana, "yedek.kilit"), eski, eski);
    expect(calistir().status).toBe(0);
    expect(existsSync(join(ana, "yedek.kilit"))).toBe(false);
  });

  it("saklama süresi veritabanından okunur; tablo okunamazsa hiçbir yedek silinmez", async () => {
    const { saklaGunuOku } = await import(/* @vite-ignore */ "../scripts/yedek-ortak.mjs");
    const h = havuzOlustur(pgYapilandirmasi()), sema = `t_skl_${Date.now().toString(36)}`;
    try {
      await h.query(`CREATE SCHEMA ${sema}`); await h.query(`CREATE TABLE ${sema}.ayar (anahtar TEXT PRIMARY KEY, deger TEXT NOT NULL)`);
      vi.stubEnv("PGOPTIONS", `-c search_path=${sema}`);
      const env = { ...process.env, TT_YEDEK_SAKLA: "9" };
      expect(await saklaGunuOku(env)).toBe(9);
      await h.query(`INSERT INTO ${sema}.ayar VALUES ('backup.keep_local_days', '30')`);
      expect(await saklaGunuOku(env)).toBe(30);
      await h.query(`UPDATE ${sema}.ayar SET deger = '1'`); // sınır dışı değer yok sayılır
      expect(await saklaGunuOku(env)).toBe(9);
      expect(await saklaGunuOku({ ...env, TT_DB_PASSWORD: "yanlis-uydurma", TT_DB_NAME: "olmayan_veritabani_uydurma" })).toBeNull();
    } finally { vi.unstubAllEnvs(); await h.query(`DROP SCHEMA IF EXISTS ${sema} CASCADE`); await h.end(); }
  });
});
