import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRASYON_KLASORU, migrasyonUygula, type Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

describe.skipIf(!pgVarMi())("migration çalıştırıcı", () => {
  let havuz: Havuz;
  let temizle: () => Promise<void>;
  const klasor = mkdtempSync(join(tmpdir(), "mig-"));
  beforeAll(async () => { ({ havuz, temizle } = await izoleSema()); });
  afterAll(async () => { await temizle?.(); });

  it("başarısız migration tümüyle geri alınır; sonra düzeltilince uygulanır", async () => {
    writeFileSync(join(klasor, "0001_a.sql"), "CREATE TABLE a (x int); INSERT INTO a VALUES (1);");
    writeFileSync(join(klasor, "0002_b.sql"), "CREATE TABLE b (x int); SELECT 1/0;");
    await expect(migrasyonUygula(havuz, klasor)).rejects.toThrow(/Migration 2 \(b\) başarısız/);
    expect((await havuz.query("SELECT to_regclass('b') IS NULL AS yok")).rows[0].yok).toBe(true);
    writeFileSync(join(klasor, "0002_b.sql"), "CREATE TABLE b (x int);");
    expect(await migrasyonUygula(havuz, klasor)).toEqual([2]);
  });

  it("uygulanmış migration değiştirilirse reddedilir", async () => {
    writeFileSync(join(klasor, "0001_a.sql"), "CREATE TABLE a (x int); -- değişti");
    await expect(migrasyonUygula(havuz, klasor)).rejects.toThrow(/değiştirilmiş/);
  });
});

describe.skipIf(process.env.TT_IZOLE_DENEME !== '1')("106 özgün sağlama ve 107 veri koruması", () => {
  it("uygulanmış 106 ve kayıtlar korunur; yalnız 107 eklenir", async () => {
    const {havuz, temizle} = await izoleSema();
    const klasor = mkdtempSync(join(tmpdir(), 'mig-106-'));
    try {
      await havuz.query(`CREATE TABLE personel(id BIGINT PRIMARY KEY);
        CREATE TABLE cikis_kaydi(id BIGINT PRIMARY KEY);
        CREATE TABLE finans_hareket(id BIGINT PRIMARY KEY);`);
      copyFileSync(join(MIGRASYON_KLASORU,'0106_tazminat_bordrosu.sql'),join(klasor,'0106_tazminat_bordrosu.sql'));
      expect(await migrasyonUygula(havuz,klasor)).toEqual([106]);
      const once = (await havuz.query('SELECT saglama FROM sema_surumu WHERE surum=106')).rows[0].saglama;
      expect(once).toBe('3a3e8aef7ad817398c42d9308f22e7d7b89277f8e53a7189b51b7834df24c7d9');
      await havuz.query(`INSERT INTO personel VALUES(1);
        INSERT INTO tazminat_bordrosu(personel_id,cikis_tarihi,girdi,hesap,kidem_brut_kurus,kidem_damga_kurus,ihbar_kurus,net_kurus)
        VALUES(1,'2026-12-15','{}','{}',10000,75,0,9925)`);
      const kayit = (await havuz.query('SELECT * FROM tazminat_bordrosu')).rows;
      copyFileSync(join(MIGRASYON_KLASORU,'0107_tazminat_kisi_ay_tekilligi.sql'),join(klasor,'0107_tazminat_kisi_ay_tekilligi.sql'));
      expect(await migrasyonUygula(havuz,klasor)).toEqual([107]);
      expect((await havuz.query('SELECT * FROM tazminat_bordrosu')).rows).toEqual(kayit);
      expect((await havuz.query('SELECT saglama FROM sema_surumu WHERE surum=106')).rows[0].saglama).toBe(once);
      expect(await migrasyonUygula(havuz,klasor)).toEqual([]);
      await expect(havuz.query(`INSERT INTO tazminat_bordrosu(personel_id,cikis_tarihi,girdi,hesap,kidem_brut_kurus,kidem_damga_kurus,ihbar_kurus,net_kurus)
        VALUES(1,'2026-12-16','{}','{}',10000,75,0,9925)`)).rejects.toMatchObject({code:'23505'});
    } finally { await temizle(); }
  });
});
