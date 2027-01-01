import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

const goc = readFileSync(new URL("../migrations/0104_belge_sablonu_turkce_ad.sql", import.meta.url), "utf8");
const eski = readFileSync(new URL("../migrations/0088_belge_okuyucu.sql", import.meta.url), "utf8");

describe.skipIf(!pgVarMi())("Belge şablonu Türkçe ad göçü — yalnız geçici PostgreSQL", () => {
  let db: Havuz, temizle: () => Promise<void>;
  beforeEach(async () => {
    ({ havuz: db, temizle } = await izoleSema());
    // İndeksin kullandığı eski kolonlar ve yayımlanmış 0088'in aynen alınan indeksi.
    await db.query("CREATE TABLE belge_okuma_sablonu (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ad text NOT NULL)");
    await db.query(eski.match(/CREATE UNIQUE INDEX ux_belge_okuma_sablonu_ad[^;]+;/)![0]);
  });
  afterEach(async () => { await temizle?.(); });
  const satirlar = async () => (await db.query("SELECT id::int, ad FROM belge_okuma_sablonu ORDER BY id")).rows;

  it("dolu eski tabloda ilk kurulumu ve tekrarı kayıtları değiştirmez", async () => {
    await db.query("INSERT INTO belge_okuma_sablonu (ad) VALUES ('Şablon A'), ('Şablon B')");
    const once = await satirlar();
    await db.query(goc);
    expect(await satirlar()).toEqual(once);
    await db.query(goc);
    expect(await satirlar()).toEqual(once);
    await expect(db.query("INSERT INTO belge_okuma_sablonu (ad) VALUES ('şablon a')")).rejects.toMatchObject({ code: "23505" });
  });

  it("eski Türkçe çift adlarda kurulumu reddeder; kayıtları ve eski indeksi korur", async () => {
    await db.query("INSERT INTO belge_okuma_sablonu (ad) VALUES ('İzin'), ('izin')");
    const once = await satirlar();
    await expect(db.query(goc)).rejects.toMatchObject({ code: "23505" });
    expect(await satirlar()).toEqual(once);
    const indeks = (await db.query("SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='belge_okuma_sablonu' ORDER BY indexname")).rows.map((r) => r.indexname);
    expect(indeks).toContain("ux_belge_okuma_sablonu_ad");
    expect(indeks).not.toContain("ux_belge_okuma_sablonu_ad_tr");
  });

  it("NFC eşdeğeri birleşik ve ayrık Unicode adlar aynı kabul edilir", async () => {
    await db.query(goc);
    await db.query("INSERT INTO belge_okuma_sablonu (ad) VALUES ($1)", ["Örnek Çizelge"]);
    await expect(db.query("INSERT INTO belge_okuma_sablonu (ad) VALUES ($1)", ["O\u0308rnek C\u0327izelge"])).rejects.toMatchObject({ code: "23505" });
    expect(await satirlar()).toHaveLength(1);
  });
});
