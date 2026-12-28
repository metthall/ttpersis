/** Satış aylık özeti (0062): göç öncesi yazılmış satışlar için özet kendiliğinden oluşur ve v_satis_performans göçten önceki çıktıyla birebir aynıdır. Veriler UYDURMADIR. */
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRASYON_KLASORU, migrasyonDosyalari, migrasyonUygula, type Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

describe.skipIf(!pgVarMi())("satış aylık özeti (0062)", () => {
  let havuz: Havuz;
  let temizle: () => Promise<void>;
  const performans = async () => (await havuz.query("SELECT * FROM v_satis_performans ORDER BY yil, ay, kisi, magaza_id")).rows.map((r) => JSON.stringify(Object.entries(r).map(([k, v]) => [k, v === null ? null : typeof v === "string" ? Number.isNaN(Number(v)) ? v : Number(v) : v])));
  let once: string[] = [];

  beforeAll(async () => {
    ({ havuz, temizle } = await izoleSema());
    const onceki = mkdtempSync(join(tmpdir(), "mig-satis-"));
    for (const d of migrasyonDosyalari().filter((x) => x.surum < 62)) copyFileSync(join(MIGRASYON_KLASORU, `${String(d.surum).padStart(4, "0")}_${d.ad}.sql`), join(onceki, `${String(d.surum).padStart(4, "0")}_${d.ad}.sql`));
    await migrasyonUygula(havuz, onceki);
    const m1 = (await havuz.query("INSERT INTO satis_magaza (ad) VALUES ('Mağaza 1') RETURNING id")).rows[0].id;
    const m2 = (await havuz.query("INSERT INTO satis_magaza (ad, birlesen_id) VALUES ('Mağaza 1 (eski ad)', $1) RETURNING id", [m1])).rows[0].id;
    const m3 = (await havuz.query("INSERT INTO satis_magaza (ad) VALUES ('Mağaza 3') RETURNING id")).rows[0].id;
    const u1 = (await havuz.query("INSERT INTO satis_urun (grup, cinsiyet, kod, ad) VALUES ('Çanta', 'Kadın', 'A1', 'Ürün A') RETURNING id")).rows[0].id;
    const u2 = (await havuz.query("INSERT INTO satis_urun (grup, cinsiyet, kod, ad) VALUES ('Çanta', 'Kadın', 'A2', 'Ürün B') RETURNING id")).rows[0].id;
    const u3 = (await havuz.query("INSERT INTO satis_urun (grup, cinsiyet, kod, ad) VALUES ('Ayakkabı', 'Erkek', 'B1', 'Ürün C') RETURNING id")).rows[0].id;
    const dosya = async (yil: number, ay: number, tur: string, durum: string) => (await havuz.query("INSERT INTO satis_dosya (yil, ay, tur, durum, dosya_adi, satir, kaydeden) VALUES ($1,$2,$3,$4,'x.xlsx',1,'t') RETURNING id", [yil, ay, tur, durum])).rows[0].id;
    const d1 = await dosya(2026, 9, "satis", "ONAYLI"), d2 = await dosya(2026, 10, "satis", "ONAYLI"), d3 = await dosya(2026, 10, "satis", "BEKLİYOR"), k2 = await dosya(2026, 10, "kota", "ONAYLI");
    const g = (d: number, tarih: string, kisi: string, ad: string, m: number, urun: number, belge: number, satis: number, iade: number) =>
      havuz.query("INSERT INTO satis_gunluk VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10)", [d, tarih, kisi, ad, m, urun, belge, satis, iade, satis - iade]);
    await g(d1, "2026-09-02", "1001", "Personel A", m1, 3, 2, 50_000, 5_000);
    await g(d1, "2026-09-03", "1001", "Personel A", m2, 1, 1, 12_345, 0);        // birleşen mağaza asıl mağazaya sayılır
    await g(d1, "2026-09-03", "1002", "Personel B", m3, 2, 1, 70_001, 1);
    await g(d2, "2026-10-04", "1001", "Personel A", m1, 5, 4, 99_999, 9_999);
    await g(d2, "2026-10-05", "1001", "Personel A", m1, 1, 1, 100, 0);
    await g(d3, "2026-10-04", "1001", "Personel A", m1, 9, 9, 1_000_000, 0);     // onaysız dosya hiçbir raporda görünmez
    const x = (d: number, tarih: string, kisi: string, m: number, u: number, adet: number, satis: number) =>
      havuz.query("INSERT INTO satis_gunluk_urun VALUES ($1,$2,$3,$4,$5,$6,$7,0,$7)", [d, kisi, tarih, m, u, adet, satis]);
    await x(d1, "2026-09-02", "1001", m1, u1, 2, 30_000); await x(d1, "2026-09-02", "1001", m1, u2, 1, 20_000); await x(d1, "2026-09-03", "1001", m2, u3, 1, 12_345);
    await x(d2, "2026-10-04", "1001", m1, u3, 5, 99_999);
    await havuz.query("INSERT INTO satis_kota VALUES ($1,'1001','1001','Personel A','Satış',$2,200000)", [k2, m1]);
    once = await performans();
    await migrasyonUygula(havuz);
  });
  afterAll(async () => { await temizle?.(); });

  it("v_satis_performans göçten önceki çıktıyla birebir aynı", async () => {
    expect(once.length).toBeGreaterThan(2);
    expect(await performans()).toEqual(once);
  });
  it("var olan dosyaların özeti göç sırasında yazılır ve ayrıntıyla tutar", async () => {
    const kisi = (await havuz.query("SELECT COUNT(*)::int AS n, SUM(net_kurus)::bigint AS net FROM satis_ay_kisi")).rows[0];
    const gun = (await havuz.query("SELECT COUNT(DISTINCT (dosya_id, kisi, magaza_id))::int AS n, SUM(net_kurus)::bigint AS net FROM satis_gunluk")).rows[0];
    expect(kisi).toEqual(gun);
    const grup = (await havuz.query("SELECT grup, cinsiyet, adet::int AS adet, net_kurus::int AS net FROM satis_ay_urun_grubu o JOIN satis_dosya d ON d.id = o.dosya_id WHERE d.ay = 9 ORDER BY grup")).rows;
    expect(grup).toEqual([{ grup: "Ayakkabı", cinsiyet: "Erkek", adet: 1, net: 12_345 }, { grup: "Çanta", cinsiyet: "Kadın", adet: 3, net: 50_000 }]);
  });
  it("dosya silinince özeti de gider", async () => {
    await havuz.query("DELETE FROM satis_dosya WHERE yil = 2026 AND ay = 10 AND durum = 'BEKLİYOR'");
    expect((await havuz.query("SELECT COUNT(*)::int AS n FROM satis_ay_kisi WHERE net_kurus = 1000000")).rows[0].n).toBe(0);
  });
});
