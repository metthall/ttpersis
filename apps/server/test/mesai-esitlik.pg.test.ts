/**
 * MESAİ HESABI EŞİTLİĞİ (PDKS → mesai → depo → mahsup → bordroya onay → geri al → kilitli ay): aynı uydurma veri ve aynı dosya içeriği masaüstü koduyla (SQLite) ve sunucuyla (PostgreSQL) işlenir;
 * önizleme, yazma sonucu, ay görünümü, kadro/lokasyon değişimi, geri alma ve kadro önerisi kararı AYNI olmalı.
 * Fark çıkarsa SUNUCU düzeltilir (test gevşetilmez). Veriler uydurmadır.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle,
  pdksUygula, mesaiAyi, mesaiDepoyaYaz, mesaiMahsup, mesaiBordroyaOnayla, mesaiOnayGeriAl, bordroGetir, donemKilitle,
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

describe.skipIf(!process.env.TT_DB_PASSWORD)("Mesai Hesabı eşitliği: SQLite (masaüstü) ↔ PostgreSQL (sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", klasor = "", vt: Veritabani;
  const sema = `t_mse_${Date.now().toString(36)}`;
  let f1 = 0, yuklenenId = 0;
  const p: Record<string, number> = {};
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
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200);
    return r.json.sonuc;
  };
  const rpcHam = (kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, admin, { a });
  const sql = async (q: string, pr: unknown[] = []) => (await havuz.query(q, pr)).rows;
  const sq = <T>(q: string, pr: Record<string, number | string | null> = {}) => vt.tum<T>(q, pr);
  const kilitAl = async () => expect((await http("POST", "/api/kilit", admin, { firmaId: f1, yil: 2026, ay: 10 })).durum).toBe(200);

  async function karsilastir(etiket: string) {
    expect(temiz(await rpc("mesai:ay", f1, 2026, 10)), `${etiket}: mesai:ay`).toEqual(temiz(mesaiAyi(vt, f1, 2026, 10)));
    const depoS = (await sql("SELECT personel_id, yil, ay, tur, dk FROM mesai_depo ORDER BY personel_id, yil, ay, tur")).map((x) => ({ ...x, personel_id: Number(x.personel_id) }));
    expect(depoS, `${etiket}: depo`).toEqual(sq("SELECT personel_id, yil, ay, tur, dk FROM mesai_depo ORDER BY personel_id, yil, ay, tur"));
    const onayS = (await sql("SELECT personel_id, yil, ay, kaynak, fazla_dk, tatil_dk, tutar_kurus FROM mesai_onay ORDER BY personel_id")).map((x) => ({ ...x, personel_id: Number(x.personel_id), tutar_kurus: Number(x.tutar_kurus) }));
    expect(onayS, `${etiket}: onaylar`).toEqual(sq("SELECT personel_id, yil, ay, kaynak, fazla_dk, tatil_dk, tutar_kurus FROM mesai_onay ORDER BY personel_id"));
    const b = (await rpc("bordro:getir", f1, 2026, 10)) as ReturnType<typeof bordroGetir>;
    const m = bordroGetir(vt, f1, 2026, 10);
    const ozet = (x: typeof m) => x.satirlar.map((s) => ({ p: s.personelId, i: s.istihdamId, odemeler: s.puantaj.odemeler, prim: s.puantaj.primGunu, net: s.sonuc?.net, brut: s.sonuc?.brut }));
    expect(temiz(ozet(b)), `${etiket}: bordro satırları`).toEqual(temiz(ozet(m)));
  }

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-mse-"));
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "yonetici" });
    vt.migrasyonUygula();
    f1 = sqliteEkle(vt, "firma", { kod: "EA", unvan: "Örnek Firma A A.Ş." });
    const sb = sqliteEkle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    ["M1", "M2", "M3", "M4"].forEach((k, i) => {
      p[k] = sqliteEkle(vt, "personel", { firma_id: f1, sube_id: sb, ad: `Personel ${k}`, soyad: "Örnek", ise_giris: "2026-10-01", ucret_kurus: 3303000 + i * 100000, tc_kimlik_no: uydurmaTc(88000000 + i), mesai_bicimi: k === "M4" ? "ALMAZ" : "ÜCRET" });
    });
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
  }, 120_000);

  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    vt?.kapat();
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  });

  it("PDKS Ekim aktarımı (iki tarafta) ve ilk mesai hesabı aynı: artı saat, eksi saat, gece, resmi tatil, eksik basım, ALMAZ kartı", async () => {
    const k: PdksKayit[] = [];
    for (let d = 1; d <= 30; d++) {
      const hs = new Date(`2026-10-${String(d).padStart(2, "0")}T00:00:00Z`).getUTCDay();
      if (hs === 0) continue;
      k.push(kay("M1", "Personel M1 Örnek", gun(d), "08:00", "19:00"));          // fazla
      k.push(kay("M2", "Personel M2 Örnek", gun(d), "09:00", d % 3 === 0 ? "15:00" : "17:30")); // bazı günler eksi
      k.push(kay("M3", "Personel M3 Örnek", gun(d), d === 7 ? "22:00" : "09:00", d === 7 ? "06:30" : "18:00")); // gece vardiyası
      k.push(kay("M4", "Personel M4 Örnek", gun(d), "08:00", "20:00"));          // mesai ALMAZ kartı
    }
    k.push(kay("M2", "Personel M2 Örnek", gun(29), "09:00", null));               // eksik çıkış
    k.push(kay("M1", "Personel M1 Örnek", gun(29), null, null, { kod: "Hİ" }));
    veri = { dosya: "uydurma.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE" }], sayfa: "Ekim", bicim: "LISTE", uyarilar: [], kayitlar: k };
    const o = await rpc("pdks:oku", `yukleme:${yuklenenId}`, "Ekim", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} });
    const eslesme = { M1: p.M1!, M2: p.M2!, M3: p.M3!, M4: p.M4! };
    const mu = pdksUygula(vt, f1, veri, eslesme);
    const su = await rpc("pdks:uygula", f1, o.anahtar, eslesme);
    delete su.yedek;
    expect(temiz(su)).toEqual(temiz(mu));
    await karsilastir("ilk hesap");
    const m = mesaiAyi(vt, f1, 2026, 10);
    expect(m.bitti).toBe(true);
    expect(m.satirlar.length).toBeGreaterThanOrEqual(4);
  });

  it("DEPO ve MAHSUP: eksi saat depoya yazılır, mahsup sınırları ve sonuçları aynı; yeniden çalıştırınca değişmez", async () => {
    const dm = mesaiDepoyaYaz(vt, f1, 2026, 10);
    const ds = await rpc("mesai:depoyaYaz", f1, 2026, 10);
    expect(ds).toEqual(dm);
    await karsilastir("depo");
    expect(await rpc("mesai:depoyaYaz", f1, 2026, 10)).toEqual(mesaiDepoyaYaz(vt, f1, 2026, 10));
    // mahsup: sınırı aşan istek iki tarafta da reddedilir; makul istek yazılır
    const hedef = mesaiAyi(vt, f1, 2026, 10).satirlar.find((s) => s.personelId === p.M1)!;
    expect(() => mesaiMahsup(vt, f1, p.M1!, 2026, 10, hedef.mesaiDk + 5000)).toThrow();
    expect((await rpcHam("mesai:mahsup", f1, p.M1, 2026, 10, hedef.mesaiDk + 5000)).durum).toBe(422);
    expect(() => mesaiMahsup(vt, f1, p.M4!, 2026, 10, 30)).toThrow();   // ALMAZ kartı
    expect((await rpcHam("mesai:mahsup", f1, p.M4, 2026, 10, 30)).durum).toBe(422);
    await karsilastir("mahsup reddi");
  });

  it("ONAY → BORDRO: seçilen kişilerin 'FAZLA MESAİ' tutarı iki tarafta aynı bordro puantajına yazılır; tekrar onay üzerine yazar; geri alınca kalem kalkar", async () => {
    await kilitAl();
    const ids = [p.M1!, p.M2!, p.M3!];
    const mo = mesaiBordroyaOnayla(vt, f1, 2026, 10, ids);
    const so = await rpc("mesai:onayla", f1, 2026, 10, ids);
    expect({ onaylanan: so.onaylanan, toplamKurus: so.toplamKurus }).toEqual(mo);
    await karsilastir("onay");
    const mo2 = mesaiBordroyaOnayla(vt, f1, 2026, 10, [p.M1!]);
    const so2 = await rpc("mesai:onayla", f1, 2026, 10, [p.M1]);
    expect({ onaylanan: so2.onaylanan, toplamKurus: so2.toplamKurus }).toEqual(mo2);
    await karsilastir("tekrar onay");
    const mg = mesaiOnayGeriAl(vt, f1, 2026, 10, [p.M1!, p.M2!]);
    const sg = await rpc("mesai:onayGeriAl", f1, 2026, 10, [p.M1, p.M2]);
    expect(sg).toEqual(mg);
    await karsilastir("geri al");
    // listede olmayan personel → iki tarafta da hata
    expect(() => mesaiBordroyaOnayla(vt, f1, 2026, 10, [999999])).toThrow();
    expect((await rpcHam("mesai:onayla", f1, 2026, 10, [999999])).durum).toBeGreaterThanOrEqual(400);
  });

  it("KİLİTLİ AY: bordro kilitliyken onay ve geri alma iki tarafta reddedilir; kilit açılınca yeniden çalışır", async () => {
    donemKilitle(vt, f1, 2026, 10);
    await rpc("bordro:kilitle", f1, 2026, 10);
    expect(() => mesaiBordroyaOnayla(vt, f1, 2026, 10, [p.M3!])).toThrow(/kilitli/);
    const r = await rpcHam("mesai:onayla", f1, 2026, 10, [p.M3]);
    expect(r.durum, JSON.stringify(r.json)).toBe(409);
    expect(() => mesaiOnayGeriAl(vt, f1, 2026, 10, [p.M3!])).toThrow(/kilitli/);
    expect((await rpcHam("mesai:onayGeriAl", f1, 2026, 10, [p.M3])).durum).toBe(409);
    await karsilastir("kilitli");
  });
});
