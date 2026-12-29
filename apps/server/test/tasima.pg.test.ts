import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, bordroGetir as sqliteGetir, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, donemKilitle as sqliteKilitle, type PuantajGirdi } from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { raporMetni, tasimaCalistir, uydurmaTc } from "../src/tasima/tasima.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const sha = (yol: string) => createHash("sha256").update(readFileSync(yol)).digest("hex");

describe.skipIf(!process.env.TT_DB_PASSWORD)("SQLite → PostgreSQL veri taşıma — gerçek PostgreSQL", () => {
  let yonetim: Havuz; const havuzlar: Havuz[] = []; const semalar: string[] = [];
  let klasor = "", yol = "";
  const cfg = () => pgYapilandirmasi();
  async function yeniHedef(): Promise<Havuz> {
    const sema = `t_tsm_${Date.now().toString(36)}${semalar.length}`;
    await yonetim.query(`CREATE SCHEMA ${sema}`); semalar.push(sema);
    const h = havuzOlustur(cfg(), { sema }); havuzlar.push(h);
    await migrasyonUygula(h);
    return h;
  }
  const n = async (h: Havuz, t: string) => Number((await h.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n);
  const sqliteSonuc: Record<string, { brut: number; net: number }> = {};

  beforeAll(async () => {
    yonetim = havuzOlustur(cfg());
    klasor = mkdtempSync(join(tmpdir(), "bordro-tsm-"));
    yol = join(klasor, "kaynak.db");
    const vt = new Veritabani(yol, { kullanici: "yonetici" });
    try {
    vt.migrasyonUygula();
    const f = sqliteEkle(vt, "firma", { kod: "TA", unvan: "Gerçek Görünümlü Ticaret Ltd", adres: "Uydurma Mah. 1", telefon: "5550000000" });
    const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    sqliteEkle(vt, "odeme_tanimi", { firma_id: f, baslangic: "2026-01", ad: "ÖZEL PRİM" });
    const kisiler = [["Ayşe", "4000000", "2026-01-01"], ["Mehmet", "5500000", "2026-01-01"], ["Zeynep", "3300000", "2026-02-01"]] as const;
    const sid = kisiler.map(([ad, ucret, giris], i) => sqliteEkle(vt, "personel", {
      firma_id: f, sube_id: s, ad, soyad: "Uydurmasoyad", ise_giris: giris, ucret_kurus: Number(ucret),
      tc_kimlik_no: uydurmaTc(77000000 + i), iban: `TR00000000000000000000000${i}`, telefon: "5551112233",
    }));
    vt.calistir("UPDATE yan_hak_tarife SET gunluk_kurus = 45000 WHERE kalem = 'YEMEK' AND grup = 'MAGAZA'");
    vt.calistir("INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, fiili_gun, yemek_kurus, yuklenecek_kurus, toplam_kurus, durum) VALUES (:f, :p, 2026, 2, 'MAGAZA', 20, 900000, 900000, 900000, 'ONAYLI')", { f, p: sid[0]! });
    vt.calistir("INSERT INTO yemek_bakiye_hareketi (personel_id, yil, ay, yuklenen_kurus) VALUES (:p, 2026, 2, 900000)", { p: sid[0]! });
    const pt = (o: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...o });
    for (const ay of [1, 2, 3]) {
      sqlitePuantaj(vt, f, 2026, ay, sid.map((id, i) => ({ personelId: id, puantaj: pt(ay === 3 && i === 0 ? { odemeler: { "ÖZEL PRİM": 150000 } } : {}) })));
      sqliteGetir(vt, f, 2026, ay);
      if (ay < 3) sqliteKilitle(vt, f, 2026, ay);
    }
    vt.calistir("INSERT INTO ayar (anahtar, deger) VALUES ('kopya_klasoru', 'C:/yerel')");
    for (const r of vt.tum<{ personel_id: number; brut: number; net: number }>("SELECT personel_id, SUM(brut_toplam_kurus) brut, SUM(net_odenecek_kurus) net FROM bordro_satiri GROUP BY personel_id")) sqliteSonuc[String(r.personel_id)] = { brut: r.brut, net: r.net };
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally { vt.kapat(); }
  });
  afterAll(async () => {
    for (const h of havuzlar) await h.end();
    for (const s of semalar) await yonetim.query(`DROP SCHEMA ${s} CASCADE`);
    await yonetim.end();
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  });

  it("DENEME modu: rapor doğru, hedefe hiçbir şey yazılmaz, kaynak dosya değişmez; karşılığı olmayan tablolar listelenir", async () => {
    const h = await yeniHedef();
    const once = sha(yol);
    const r = await tasimaCalistir(h, { yol });
    expect(r.hatalar).toEqual([]);
    expect(r).toMatchObject({ mod: "deneme", basarili: true, yazildi: false, anonim: false });
    expect(r.kaynakSurumu).toBeGreaterThanOrEqual(44);
    const personel = r.tablolar.find((t) => t.tablo === "personel")!;
    expect(personel).toMatchObject({ kaynakSatir: 3, hedefSatir: 3, esit: true });
    expect(r.tablolar.find((t) => t.tablo === "bordro_satiri")!.kaynakSatir).toBe(9);
    // Multinet: tarife (kurulum satırlarının yerine kaynaktaki geçer), yükleme ve bakiye defteri
    for (const [ad, satir] of [["yan_hak_tarife", 6], ["yemek_yukleme", 1], ["yemek_bakiye_hareketi", 1]] as const) expect(r.tablolar.find((t) => t.tablo === ad)).toMatchObject({ kaynakSatir: satir, hedefSatir: satir, esit: true });
    expect(r.tablolar.find((t) => t.tablo === "bordro_satiri")!.toplamlar.some((x) => x.sutun === "brut_toplam_kurus" && x.esit && x.kaynak > 0)).toBe(true);
    expect(r.karsiligiOlmayanTablolar.find((t) => t.tablo === "ayar")).toMatchObject({ satir: 1 });
    expect(r.karsiligiOlmayanTablolar.map((t) => t.tablo).sort()).toEqual(["ayar", "pdks_ay_kadro", "sorgu_sablonu"]);   // hepsi BİLEREK taşınmayan (AÇIK ‘karşılığı yok’ kalmadı)
    expect(r.karsiligiOlmayanTablolar.some((t) => /Sunucuda henüz karşılığı yok/.test(t.neden))).toBe(false);
    expect(await n(h, "firma")).toBe(0); expect(await n(h, "personel")).toBe(0); expect(await n(h, "bordro_satiri")).toBe(0);
    expect(sha(yol)).toBe(once);
    const metin = raporMetni(r);
    expect(metin).toMatch(/DENEME/); expect(metin).not.toMatch(/Uydurmasoyad|Gerçek Görünümlü|TR0000/);   // rapor kişisel veri basmaz
  }, 30_000);

  it("UYGULA: sayılar ve kuruş toplamları aynı, bordro sonuçları satır satır aynı, sıra numaraları devam eder, ikinci taşıma reddedilir", async () => {
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol, uygula: true });
    expect(r.hatalar).toEqual([]); expect(r).toMatchObject({ basarili: true, yazildi: true });
    expect(await n(h, "firma")).toBe(1); expect(await n(h, "personel")).toBe(3); expect(await n(h, "bordro_satiri")).toBe(9);
    const pg = (await h.query("SELECT personel_id, SUM(brut_toplam_kurus)::float8 brut, SUM(net_odenecek_kurus)::float8 net FROM bordro_satiri GROUP BY personel_id")).rows;
    expect(pg.length).toBe(3);
    for (const x of pg) expect({ brut: x.brut, net: x.net }).toEqual(sqliteSonuc[String(x.personel_id)]);
    expect(Number((await h.query("SELECT ucret_kurus FROM personel ORDER BY id LIMIT 1")).rows[0].ucret_kurus)).toBe(4000000);
    expect((await h.query("SELECT count(*)::int n FROM odeme_tanimi WHERE ad = 'ÖZEL PRİM'")).rows[0].n).toBe(1);
    expect((await h.query("SELECT olay FROM denetim_izi WHERE olay = 'VERI_TASIMA'")).rows.length).toBe(1);
    // yeni kayıt, taşınan numaralarla çakışmaz
    const yeni = (await h.query("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris) SELECT firma_id, sube_id, 'Personel Z', 'Örnek', '2026-05-01' FROM personel LIMIT 1 RETURNING id")).rows[0].id;
    expect(yeni).toBeGreaterThan(3);
    const ikinci = await tasimaCalistir(h, { yol, uygula: true });
    expect(ikinci.basarili).toBe(false); expect(ikinci.hatalar.join()).toMatch(/boş değil/);
    expect(await n(h, "personel")).toBe(4);
  }, 30_000);

  it("yerel zaman damgaları İstanbul saatinde gün değiştirmez; açık UTC bilgisi korunur", async () => {
    const kaynak = join(klasor, "saat-siniri.db");
    writeFileSync(kaynak, readFileSync(yol));
    const vt = new Veritabani(kaynak);
    try {
      vt.db.exec(`UPDATE denetim_izi SET zaman = CASE kayit_id
        WHEN 1 THEN '2026-01-31 23:30:12.123'
        WHEN 2 THEN '2026-02-01T00:30:12.123'
        ELSE '2026-01-31T23:30:12.123Z' END
        WHERE tablo = 'personel' AND islem = 'EKLE';
        PRAGMA wal_checkpoint(TRUNCATE);`);
    } finally { vt.kapat(); }
    const once = sha(kaynak), h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol: kaynak, uygula: true });
    expect(r.hatalar).toEqual([]);
    expect(r.basarili).toBe(true);
    const kayitlar = (await h.query(`SELECT zaman,
      to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI:SS.MS') AS yerel
      FROM denetim_izi WHERE tablo = 'personel' AND islem = 'EKLE' ORDER BY kayit_id`)).rows;
    expect(kayitlar.map((k) => ({ utc: k.zaman.toISOString(), yerel: k.yerel }))).toEqual([
      { utc: "2026-01-31T20:30:12.123Z", yerel: "2026-01-31 23:30:12.123" },
      { utc: "2026-01-31T21:30:12.123Z", yerel: "2026-02-01 00:30:12.123" },
      { utc: "2026-01-31T23:30:12.123Z", yerel: "2026-02-01 02:30:12.123" },
    ]);
    expect(sha(kaynak)).toBe(once);
  }, 30_000);

  it("ANONİM: ad, TC, IBAN, iletişim ve adres uydurma ile değişir; tutarlar aynı kalır; denetim izi taşınmaz", async () => {
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol, uygula: true, anonim: true });
    expect(r.hatalar).toEqual([]); expect(r.anonim).toBe(true);
    const k = (await h.query("SELECT ad, soyad, tc_kimlik_no, iban, telefon FROM personel ORDER BY id")).rows;
    expect(k.every((x) => /^Personel \d+$/.test(x.ad) && x.soyad === "Örnek" && x.iban === null && x.telefon === null)).toBe(true);
    expect(new Set(k.map((x) => x.tc_kimlik_no)).size).toBe(3);
    expect(k.map((x) => x.tc_kimlik_no)).not.toContain(uydurmaTc(77000000));
    const f = (await h.query("SELECT unvan, adres, telefon FROM firma")).rows[0];
    expect(f).toMatchObject({ adres: null, telefon: null }); expect(f.unvan).toMatch(/^Örnek Firma \d+ A\.Ş\.$/);
    expect(await n(h, "denetim_izi")).toBe(1);                                   // yalnız taşıma kaydı
    expect(r.tablolar.find((t) => t.tablo === "denetim_izi")!.atlandi).toMatch(/Anonim/);
    const json = JSON.stringify((await h.query("SELECT girdi, sonuc FROM bordro_satiri")).rows);
    expect(json).not.toMatch(/Uydurmasoyad|"tc|iban/i);
    const pg = (await h.query("SELECT personel_id, SUM(net_odenecek_kurus)::float8 net FROM bordro_satiri GROUP BY personel_id")).rows;
    for (const x of pg) expect(x.net).toBe(sqliteSonuc[String(x.personel_id)]!.net);
  }, 30_000);

  it("HATA: bozuk veri, eksik dosya ve yanlış dosya → hiçbir şey yazılmaz", async () => {
    const h = await yeniHedef();
    // bozuk kaynak: tarih sütununda tarih olmayan değer
    const bozuk = join(klasor, "bozuk.db");
    writeFileSync(bozuk, readFileSync(yol));
    const vt = new Veritabani(bozuk, { kullanici: "x" });
    vt.db.exec("UPDATE personel SET ise_giris = 'yarın gibi' WHERE id = 2");
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); vt.kapat();
    const r = await tasimaCalistir(h, { yol: bozuk, uygula: true });
    expect(r).toMatchObject({ basarili: false, yazildi: false });
    expect(r.hatalar.join()).toMatch(/personel/);
    for (const t of ["firma", "sube", "kisi", "personel", "bordro_satiri"]) expect(await n(h, t), t).toBe(0);
    // olmayan dosya
    const yok = await tasimaCalistir(h, { yol: join(klasor, "yok.db"), uygula: true });
    expect(yok.basarili).toBe(false); expect(yok.hatalar.join()).toMatch(/bulunamadı/);
    // bordro olmayan SQLite dosyası
    const baska = join(klasor, "baska.db");
    const v2 = new Veritabani(baska); v2.db.exec("CREATE TABLE x (a INTEGER)"); v2.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); v2.kapat();
    const b = await tasimaCalistir(h, { yol: baska, uygula: true });
    expect(b.basarili).toBe(false); expect(b.hatalar.join()).toMatch(/benzemiyor/);
    expect(await n(h, "firma")).toBe(0);
  }, 30_000);
});
