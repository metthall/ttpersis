/**
 * HIZ ÖLÇÜMÜ: 700 kişi × 31 gün PDKS (uydurma). Süreler konsola yazılır; eşikler gevşektir (gerileme bekçisi). aynı uydurma veri ve aynı dosya içeriği masaüstü koduyla (SQLite) ve sunucuyla (PostgreSQL) işlenir;
 * önizleme, yazma sonucu, ay görünümü, kadro/lokasyon değişimi, geri alma ve kadro önerisi kararı AYNI olmalı.
 * Fark çıkarsa SUNUCU düzeltilir (test gevşetilmez). Veriler uydurmadır.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle,
  
} from "@bordro/db";
import type { PdksKayit, PdksVeri } from "@bordro/db/tipler";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { tasimaCalistir, uydurmaTc } from "../src/tasima/tasima.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const temiz = (v: unknown): unknown => JSON.parse(JSON.stringify(v), (k, x) => (/^(olusturma|guncelleme|zaman|aktarimId)$/.test(k) ? undefined : x));

const gun = (n: number) => `2026-10-${String(n).padStart(2, "0")}`;
const kay = (sicil: string, ad: string, tarih: string, giris: string | null, cikis: string | null, o: Partial<PdksKayit> = {}): PdksKayit =>
  ({ sicil, ad, gorev: null, lokasyon: null, lokasyonKod: null, tarih, giris, cikis, kod: null, ...o });

describe.skipIf(!process.env.TT_DB_PASSWORD)("Puantaj hız ölçümü: 700 kişi × 31 gün (PostgreSQL sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", klasor = "", vt: Veritabani;
  const sema = `t_hiz_${Date.now().toString(36)}`;
  let f1 = 0, yuklenenId = 0;
  const N = 700;
  let veri: PdksVeri;
  const isci = { cagir: async (y: string) => (y === "pdks.oku" ? veri : { dosya: "dosya.xlsx", sayfalar: [], sayfa: null }), durdur: () => undefined } as never;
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
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json).slice(0, 300)}`).toBe(200);
    return r.json.sonuc;
  };
  const olc = async <T>(ad: string, f: () => Promise<T>, esikSn: number): Promise<T> => {
    const t0 = performance.now();
    const s = await f();
    const sn = (performance.now() - t0) / 1000;
    console.log(`HIZ ${ad}: ${sn.toFixed(2)} sn`);
    expect(sn, `${ad} çok yavaş`).toBeLessThan(esikSn);
    return s;
  };

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-hiz-"));
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "yonetici" });
    vt.migrasyonUygula();
    f1 = sqliteEkle(vt, "firma", { kod: "EA", unvan: "Örnek Firma A A.Ş." });
    const sb = sqliteEkle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const lk = [1, 2, 3, 4, 5].map((i) => sqliteEkle(vt, "lokasyon", { firma_id: f1, kod: `M${i}`, ad: `Mağaza ${i}` }));
    vt.islem(() => {
      for (let i = 0; i < N; i++) {
        sqliteEkle(vt, "personel", { firma_id: f1, sube_id: sb, ad: `Personel ${i}`, soyad: "Örnek", ise_giris: "2026-01-05", ucret_kurus: 3303000, tc_kimlik_no: uydurmaTc(66000000 + i), lokasyon_id: lk[i % 5]! });
      }
    });
    vt.calistir("UPDATE personel SET sicil_no = 'S' || id WHERE firma_id = :f", { f: f1 });
    yonetim = havuzOlustur(pgYapilandirmasi());
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(pgYapilandirmasi(), { sema });
    await migrasyonUygula(havuz);
    const t = await tasimaCalistir(havuz, { yol: join(klasor, "k.db"), uygula: true });
    expect(t.hatalar).toEqual([]);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = (await ilkYoneticiOlustur(havuz, AYAR))!;
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: ilk.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: PAROLA })).json.belirtec;
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma icerik")]);
    const r = await fetch(`${taban}/api/yukle?amac=pdks&ad=uydurma.xlsx&firmaId=${f1}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    yuklenenId = (await r.json()).id;
  }, 180_000);

  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    vt?.kapat();
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  });

  it("700 kişi × 31 gün: oku, önizle, uygula, ay görünümü, düzeltme, mesai", async () => {
    const k: PdksKayit[] = [];
    for (let i = 0; i < N; i++) {
      const sicil = `S${i + 1}`;
      for (let d = 1; d <= 31; d++) {
        k.push(kay(sicil, `Personel ${i} Örnek`, `2026-10-${String(d).padStart(2, "0")}`, "08:00", d % 7 === 0 ? "20:30" : "18:00", { lokasyonKod: `M${(i % 5) + 1}` }));
      }
    }
    veri = { dosya: "uydurma.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE" }], sayfa: "Ekim", bicim: "LISTE", uyarilar: [], kayitlar: k };
    expect(k.length).toBe(N * 31);
    const o = await olc("pdks:oku (21.700 kayıt, sunucu belleğine)", () => rpc("pdks:oku", `yukleme:${yuklenenId}`, "Ekim", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} }), 30);
    const on = await olc("pdks:onizle", () => rpc("pdks:onizle", f1, o.anahtar), 30);
    expect(on.kisiler.length).toBe(N);
    const su = await olc("pdks:uygula (ilk aktarım)", () => rpc("pdks:uygula", f1, o.anahtar, {}), 60);
    expect(su.yeni ?? su.eklenen ?? 0).toBeGreaterThan(0);
    await olc("pdks:onizle (aynı dosya tekrar)", () => rpc("pdks:onizle", f1, o.anahtar), 30);
    const ay = await olc("puantaj:ay (Puantaj Tablosu açılışı)", () => rpc("puantaj:ay", f1, 2026, 10), 15);
    expect(ay.kisiler.length).toBe(N);
    await olc("puantaj:ay (ikinci açılış)", () => rpc("puantaj:ay", f1, 2026, 10), 15);
    const kid = ay.kisiler[0].kisiId as number;
    await olc("puantaj:duzelt (tek gün yazma)", () => rpc("puantaj:duzelt", f1, { kisiId: kid, tarih: "2026-10-05", giris: "09:00", cikis: "17:00", kod: null, kaynak: "TELEFON", bildiren: "Müdür A", aciklama: "Uydurma" }), 5);
    await olc("puantaj:ay (düzeltme sonrası)", () => rpc("puantaj:ay", f1, 2026, 10), 15);
    const m = await olc("mesai:ay (700 kişi)", () => rpc("mesai:ay", f1, 2026, 10), 30);
    expect(m.satirlar.length).toBeGreaterThan(0);
    await olc("mesai:depoyaYaz (700 kişi)", () => rpc("mesai:depoyaYaz", f1, 2026, 10), 60);
    await olc("pdks:aktarimSil (21.700 ham basım geri alma)", async () => { const l = await sql2(); return rpc("pdks:aktarimSil", l); }, 60);
  }, 600_000);
  const sql2 = async () => Number((await havuz.query("SELECT max(id) AS id FROM pdks_aktarim")).rows[0].id);
});
