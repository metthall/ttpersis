import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { bordroGetir, kilitliMaliyetSatirlari } from "../src/bordro/servis.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const N = Number(process.env.TT_MALIYET_KISI ?? 400);

/** Kilitli aylarda maliyet raporunun hızlı yolu, bordroGetir'in kilitli sonucuyla aynı alanları vermeli (uydurma veri). */
describe.skipIf(!process.env.TT_PG_PASSWORD)("Maliyet raporu: kilitli ay hızlı yolu = bordroGetir", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", fA = 0;
  const sema = `t_mlk_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = async (kanal: string, ...a: unknown[]) => {
    const r = await http("POST", `/api/rpc/${kanal}`, admin, { a });
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200);
    return r.json.sonuc;
  };
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('MA','Örnek Firma M A.Ş.') RETURNING id"))[0].id;
    const sube = [] as number[];
    for (const [kod, ad] of [["01", "Merkez"], ["02", "Şube İki"], ["03", "Şube Üç"]]) sube.push((await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,$2,$3,$2) RETURNING id", [fA, kod, ad]))[0].id);
    const lok = [] as number[];
    for (const [kod, ad] of [["L1", "Mağaza Bir"], ["L2", "Mağaza İki"]]) lok.push((await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,$2,$3) RETURNING id", [fA, kod, ad]))[0].id);
    for (let g = 1; g <= N; g++) {
      await sql(`INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,$3,$4,$5,'2025-01-05',$6,$7)`,
        [fA, sube[g % 3], g % 4 === 0 ? null : lok[g % 2], `Personel ${g}`, `Örnek${g % 17}`, 3303000 + (g % 7) * 100000, String(30000000000 + g)]);
    }
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const gi = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", gi.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    // 3 ay kilitli (devir zinciri sırayla), 4. ay taslak
    for (const ay of [1, 2, 3, 4]) {
      expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay })).durum).toBe(200);
      const b = await rpc("bordro:getir", fA, 2026, ay);
      const kayit = b.satirlar.map((s: any, i: number) => ({ personelId: s.personelId, puantaj: { ...s.puantaj, primGunu: i % 5 === 0 ? 24 : s.puantaj.primGunu } }));
      await rpc("bordro:puantajKaydet", fA, 2026, ay, kayit);
      if (ay < 4) await rpc("bordro:kilitle", fA, 2026, ay);
    }
  }, 300_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("kilitli aylarda alanlar birebir aynı; taslak ayda null; süre karşılaştırması", async () => {
    let eski = 0, yeni = 0;
    for (const ay of [1, 2, 3]) {
      const t0 = performance.now();
      const b = await bordroGetir(havuz, fA, 2026, ay);
      const t1 = performance.now();
      const k = await kilitliMaliyetSatirlari(havuz, fA, 2026, ay);
      const t2 = performance.now();
      eski += t1 - t0; yeni += t2 - t1;
      expect(b.durum).toBe("KİLİTLİ");
      const beklenen = b.satirlar.filter((x) => x.sonuc).map((x) => ({ personelId: x.personelId, ad: x.ad, soyad: x.soyad, subeId: x.subeId, subeAdi: x.subeAdi, lokasyonId: x.lokasyonId, lokasyonAdi: x.lokasyonAdi, puantaj: { primGunu: x.puantaj.primGunu }, sonuc: x.sonuc }));
      expect(k).toEqual(beklenen);
      expect(k!.length).toBe(N);
    }
    expect(await kilitliMaliyetSatirlari(havuz, fA, 2026, 4)).toBeNull();
    console.log(`maliyet-kilitli: ${N} kişi × 3 ay — bordroGetir ${eski.toFixed(0)} ms, hızlı yol ${yeni.toFixed(0)} ms`);
  }, 120_000);

  it("rapor:getir (4 gruplama, kilitli + taslak karışık) süresi ve isteğe bağlı önce/sonra karşılaştırması", async () => {
    const sonuc: Record<string, unknown> = {};
    const t0 = performance.now();
    for (const grup of ["AY", "SUBE", "LOKASYON", "PERSONEL"]) sonuc[grup] = await rpc("rapor:getir", fA, { tur: "maliyet", bas: "2026-01", son: "2026-04", grup });
    console.log(`maliyet raporu (4 gruplama, 4 ay, ${N} kişi): ${(performance.now() - t0).toFixed(0)} ms`);
    const dosya = process.env.TT_RAPOR_SNAP;
    if (dosya) {
      if (process.env.TT_RAPOR_SNAP_KARSILASTIR && existsSync(dosya)) expect(JSON.parse(JSON.stringify(sonuc))).toEqual(JSON.parse(readFileSync(dosya, "utf8")));
      else writeFileSync(dosya, JSON.stringify(sonuc));
    }
  }, 120_000);
});
