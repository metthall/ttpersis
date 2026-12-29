import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { DUSEN_YILLIK_SQL, DUSEN_YILLIK_TOPLU_SQL } from "../src/rpc/izin-avans.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

/** Toplu yıllık izin düşümü, kişi başına eski sorguyla aynı sonucu vermeli (uydurma veri). */
describe.skipIf(!process.env.TT_DB_PASSWORD)("Yıllık izin düşümü: toplu sorgu = kişi başına sorgu", () => {
  let yonetim: Havuz, havuz: Havuz;
  const sema = `t_izt_${Date.now().toString(36)}`;
  const N = 600;
  const ids: number[] = [], devirler: (string | null)[] = [];

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const f = (await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('KT','Örnek Firma T A.Ş.') RETURNING id")).rows[0].id;
    const s = (await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [f])).rows[0].id;
    const devirAday = [null, "2024-06-15", "2025-01-01", "2025-09-30", "2026-03-10"];
    for (let i = 0; i < N; i++) {
      const devir = devirAday[i % devirAday.length]!;
      devirler.push(devir);
      const id = (await havuz.query(
        `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, yillik_izin_devir_gun, yillik_izin_devir_tarihi) VALUES ($1,$2,$3,'Örnek','2022-02-01',100,$4,$5) RETURNING id`,
        [f, s, `Personel ${i}`, devir ? 3 : 0, devir])).rows[0].id;
      ids.push(Number(id));
      // her kişiye farklı tarihlerde yıllık izinler, bazılarına ödeme (ay bazlı) ve izin dışı tür
      for (let k = 0; k < 6; k++) {
        const ay = ((i + k * 2) % 12) + 1, yil = 2024 + ((i + k) % 3);
        const b = `${yil}-${String(ay).padStart(2, "0")}-${String(1 + ((i + k) % 20)).padStart(2, "0")}`;
        await havuz.query("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,$2,$3::date,$3::date + 2,3)", [id, k === 5 ? "RAPOR" : "YILLIK", b]);
      }
      if (i % 4 === 0) await havuz.query("INSERT INTO personel_izni (personel_id, tur, kullanim, odeme_donemi, gun) VALUES ($1,'YILLIK','ÖDEME',$2,2)", [id, `${2025 + (i % 2)}-${String(1 + (i % 12)).padStart(2, "0")}`]);
    }
  }, 120000);
  afterAll(async () => { await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("her kişi için toplu sonuç eski sorguyla birebir aynı; süre karşılaştırması", async () => {
    for (const tarih of ["2026-12-31", "2025-10-15", "2026-03-10"]) {
      const t0 = performance.now();
      const eski = new Map<number, { g: number; odenen: number }>();
      for (let i = 0; i < N; i++) {
        const r = (await havuz.query(DUSEN_YILLIK_SQL, [ids[i], tarih, devirler[i] ?? "0001-01-01"])).rows[0];
        eski.set(ids[i]!, { g: r.g, odenen: r.odenen });
      }
      const t1 = performance.now();
      const rows = (await havuz.query(DUSEN_YILLIK_TOPLU_SQL, [ids, tarih, devirler.map((d) => d ?? "0001-01-01")])).rows;
      const t2 = performance.now();
      const yeni = new Map(rows.map((r) => [Number(r.personel_id), { g: r.g, odenen: r.odenen }]));
      for (const id of ids) expect(yeni.get(id) ?? { g: 0, odenen: 0 }, `kişi ${id} @ ${tarih}`).toEqual(eski.get(id));
      console.log(`yillik-izin ${tarih}: ${N} kişi — eski ${(t1 - t0).toFixed(0)} ms (${N} sorgu), yeni ${(t2 - t1).toFixed(0)} ms (1 sorgu)`);
    }
  }, 120000);
});
