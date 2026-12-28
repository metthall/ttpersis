/**
 * Muhasebe konsolide / yıllık / reel maliyet EŞİTLİĞİ: aynı uydurma veri masaüstünde (SQLite) ve sunucuda (PostgreSQL) aynı çıktıyı vermeli — kuruşu kuruşuna.
 * Veri SQLite'ta masaüstü koduyla kurulur, `tasimaCalistir` ile PostgreSQL'e taşınır (kimlik numaraları korunur); sonra her rapor iki yoldan alınıp karşılaştırılır.
 * Fark çıkarsa test kırılır; farkı kapatmak için SUNUCU kodu düzeltilir (test gevşetilmez).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { aylikKapanisExcel as masaustuAylik, yillikMaliyetExcel as masaustuYillik } from "../../desktop/src/main/cikti/muhasebe.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, bordroGetir as sqliteGetir, donemKilitle as sqliteKilitle, cikisKaydet as sqliteCikis,
  konsolideMaliyet, yillikMaliyet, reelMaliyet, maliyetYanHakKaydet, maliyetTicariKaydet, izinGunuOner, type PuantajGirdi,
} from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { tasimaCalistir, uydurmaTc } from "../src/tasima/tasima.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const pt = (o: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...o });
/** Karşılaştırmada yalnız zaman damgaları yok sayılır (iki veritabanı aynı anda yazmaz). */
const temiz = (v: unknown): unknown => JSON.parse(JSON.stringify(v), (k, x) => (/^(olusturma|guncelleme|olusturmaZamani|guncellemeZamani|kilitZamani|zaman)$/.test(k) ? undefined : x));

describe.skipIf(!process.env.TT_PG_PASSWORD)("Rapor, muhasebe, finans eşitliği: SQLite (masaüstü) ↔ PostgreSQL (sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_esm_${Date.now().toString(36)}`;
  let klasor = "", vt: Veritabani;
  let fIdler: number[] = [], pIdler: number[] = [];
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

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-esr-"));
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "yonetici" });
    vt.migrasyonUygula();
    // ---- uydurma veri (masaüstü kodu ile) ----
    const f1 = sqliteEkle(vt, "firma", { kod: "EA", unvan: "Örnek Firma A A.Ş." });
    const f2 = sqliteEkle(vt, "firma", { kod: "EB", unvan: "Örnek Firma B Ltd." });
    fIdler = [f1, f2];
    const s1 = sqliteEkle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const s2 = sqliteEkle(vt, "sube", { firma_id: f1, kod: "02", ad: "Şube İki", isveren_istisna_orani: "0.05" });
    const s3 = sqliteEkle(vt, "sube", { firma_id: f2, kod: "01", ad: "Merkez B", isveren_istisna_orani: "0.02" });
    sqliteEkle(vt, "odeme_tanimi", { firma_id: f1, baslangic: "2026-01", ad: "ÖZEL PRİM" });
    sqliteEkle(vt, "kesinti_tanimi", { firma_id: f1, baslangic: "2026-01", ad: "ÖZEL KESİNTİ" });
    const l1 = sqliteEkle(vt, "lokasyon", { firma_id: f1, kod: "M1", ad: "Örnek Mağaza 1", birim: "MAĞAZA", norm_kadro: 3 });
    const l2 = sqliteEkle(vt, "lokasyon", { firma_id: f1, kod: "D1", ad: "Örnek Depo", birim: "DEPO" });
    const l3 = sqliteEkle(vt, "lokasyon", { firma_id: f2, kod: "M2", ad: "Örnek Mağaza B", birim: "MAĞAZA", norm_kadro: 2 });
    const kisiler = [
      { f: f1, s: s1, ad: "Personel A", ucret: 3303000, giris: "2025-03-01", dogum: "1990-04-10", iban: "TR330006100519786457841326" },
      { f: f1, s: s1, ad: "Personel B", ucret: 5000000, giris: "2026-01-01", dogum: "1985-07-21", iban: "TR560006100519786457841327" },
      { f: f1, s: s2, ad: "Personel C", ucret: 4200000, giris: "2026-02-10", dogum: "1998-12-02", iban: "bozuk-iban" },
      { f: f1, s: s2, ad: "Personel D", ucret: 3500000, giris: "2022-05-01", dogum: "1979-01-30", iban: "TR330006100519786457841326" },
      { f: f2, s: s3, ad: "Personel E", ucret: 6100000, giris: "2026-01-01", dogum: "1992-09-09", iban: "TR560006100519786457841327" },
      { f: f2, s: s3, ad: "Personel F", ucret: 3303000, giris: "2026-01-15", dogum: "2000-02-29", iban: null },
    ];
    pIdler = kisiler.map((k, i) => sqliteEkle(vt, "personel", {
      firma_id: k.f, sube_id: k.s, ad: k.ad, soyad: "Örnek", ise_giris: k.giris, ucret_kurus: k.ucret, dogum_tarihi: k.dogum,
      tc_kimlik_no: uydurmaTc(66000000 + i), iban: k.iban, kanun_no: i === 2 ? "14857" : "05510",
      lokasyon_id: [l1, l1, l2, l2, l3, l3][i]!, departman: i % 2 ? "Satış" : "Depo", gorev: ["Mağaza Müdürü", "Satış Danışmanı", "Depo Görevlisi", "Kasa Görevlisi", "Satış Danışmanı", "Satış Danışmanı"][i]!,
    }));
    const puantajlar: Record<number, Record<number, Partial<PuantajGirdi>>> = {
      1: { 0: {}, 1: { fm1Saat: "10", odemeler: { "ÖZEL PRİM": 150000 } }, 2: {}, 3: {}, 4: {}, 5: { primGunu: 16 } },
      2: { 0: { primGunu: 28 }, 1: { kesintiler: { "ÖZEL KESİNTİ": 25000 } }, 2: { primGunu: 19 }, 3: { fm2Saat: "3" }, 4: {}, 5: {} },
      3: { 0: { odemeler: { "ÖZEL PRİM": 50000 }, fm2Saat: "4" }, 1: { fm1Saat: "6.5" }, 2: {}, 3: {}, 4: { primGunu: 25 }, 5: {} },
    };
    for (const ay of [1, 2, 3]) {
      for (const f of [f1, f2]) {
        const ids = pIdler.filter((_, i) => kisiler[i]!.f === f);
        const idx = pIdler.map((id, i) => [id, i] as const).filter(([id]) => ids.includes(id));
        sqlitePuantaj(vt, f, 2026, ay, idx.map(([id, i]) => ({ personelId: id, puantaj: pt(puantajlar[ay]![i] ?? {}) })));
        sqliteGetir(vt, f, 2026, ay);
        if (ay < 3) sqliteKilitle(vt, f, 2026, ay);   // Mart taslak kalır
      }
    }
    // izin ve avans (Şubat); işten çıkış (Personel D, Mart)
    for (const z of [{ i: 0, tur: "ÜCRETSİZ", b: "2026-02-03", s: "2026-02-05" }, { i: 1, tur: "RAPOR", b: "2026-02-10", s: "2026-02-11" }, { i: 3, tur: "YILLIK", b: "2026-02-16", s: "2026-02-20" }]) {
      sqliteEkle(vt, "izin", { personel_id: pIdler[z.i]!, tur: z.tur, baslangic: z.b, bitis: z.s, gun: izinGunuOner(z.tur, z.b, z.s) });
    }
    sqliteEkle(vt, "avans", { personel_id: pIdler[2]!, tarih: "2026-02-05", tutar_kurus: 100000, kesinti_donemi: "2026-02" });
    sqliteCikis(vt, pIdler[3]!, { cikisTarihi: "2026-03-20", cikisKodu: "04" } as never);
    for (const ay of [1, 2, 3]) {
      maliyetYanHakKaydet(vt, { firmaId: f1, yil: 2026, ay, tur: "MULTINET", birim: "MAĞAZA", toplamKurus: 500000 * ay, indirimKurus: 10000 });
      maliyetYanHakKaydet(vt, { firmaId: f1, yil: 2026, ay, tur: "MULTINET", birim: "MERKEZ", toplamKurus: 120000 });
      maliyetTicariKaydet(vt, { firmaId: f1, yil: 2026, ay, lokasyonId: l1, kanal: "MAGAZA", ciroKurus: 90000000 + ay * 1000000, kotaKurus: 100000000, adet: 400 });
      maliyetTicariKaydet(vt, { firmaId: f1, yil: 2026, ay, kanal: "ONLINE", ciroKurus: 25000000, adet: 90 });
      maliyetTicariKaydet(vt, { firmaId: f2, yil: 2026, ay, lokasyonId: l3, kanal: "MAGAZA", ciroKurus: 60000000, kotaKurus: 50000000, adet: 200 });
    }
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    // ---- PostgreSQL'e taşı ----
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const t = await tasimaCalistir(havuz, { yol: join(klasor, "k.db"), uygula: true });
    expect(t.hatalar).toEqual([]);
    expect(t.basarili).toBe(true);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = (await ilkYoneticiOlustur(havuz, AYAR))!;
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: ilk.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: PAROLA })).json.belirtec;
  }, 120_000);

  afterAll(async () => {
    await durdur?.();
    await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`);
    await yonetim?.end();
    vt?.kapat();
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  });

  for (const [ad, fi] of [["TÜM FİRMALAR", null], ["FİRMA A", 0], ["FİRMA B", 1]] as const) {
    it(`KONSOLİDE / YILLIK / REEL (${ad}): masaüstü ile sunucu satır satır, kuruşu kuruşuna aynı`, async () => {
      const f = fi === null ? null : fIdler[fi]!;
      const farklar: string[] = [];
      const dene = (adi: string, gelen: unknown, beklenen: unknown) => { try { expect(temiz(gelen), adi).toEqual(temiz(beklenen)); } catch (e) { farklar.push(`${adi}: ${(e as Error).message.split("\n").slice(0, 16).join("\n")}`); } };
      for (const ay of [1, 2, 3]) {
        const g = await rpc("muhasebe:konsolide", f, 2026, ay);
        expect(g.toplam.toplamMaliyetKurus, `konsolide ${ay} boş: veri kurulumu eksik`).toBeGreaterThan(0);
        dene(`konsolide ${ay}`, g, konsolideMaliyet(vt, f, 2026, ay));
        for (const d of ["FIILI", "KADRO"] as const) {
          const r = await rpc("muhasebe:reel", f, 2026, ay, d);
          expect(r.satirlar.length, `reel ${ay} boş`).toBeGreaterThan(0);
          dene(`reel ${ay} ${d}`, r, reelMaliyet(vt, f, 2026, ay, d));
        }
      }
      const y = await rpc("muhasebe:yillik", f, 2026);
      expect(y.toplam.toplamMaliyetKurus, "yıllık boş").toBeGreaterThan(0);
      dene("yıllık", y, yillikMaliyet(vt, f, 2026));
      expect(farklar, farklar.join("\n----\n")).toEqual([]);
    }, 120_000);
  }

  /** Çalışma kitabını sekme adı + hücre değeri (formüller dahil) listesine çevirir. */
  async function kitapOzeti(bayt: Buffer | Uint8Array): Promise<unknown> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bayt as never);
    return wb.worksheets.map((ws) => ({ ad: ws.name, satirlar: (ws.getSheetValues() as unknown[]).map((r) => JSON.stringify(r)) }));
  }

  it("EXCEL paketleri: sunucunun aylık (6 sekme) ve yıllık (2 sekme) Excel'i masaüstününkiyle hücre hücre aynı; yetki ve denetim", async () => {
    const farklar: string[] = [];
    for (const [f, ad] of [[null, "tüm"], [fIdler[0]!, "A"]] as const) {
      const a = await rpc("muhasebe:aylikExcel", f, 2026, 2);
      expect(a.dosyaAdi).toMatch(/Aylik Kapanis\.xlsx$/);
      const sunucu = await kitapOzeti(Buffer.from(a.veri, "base64"));
      expect((sunucu as unknown[]).length).toBe(6);
      const yerel = await kitapOzeti(await masaustuAylik(vt, f, 2026, 2));
      try { expect(sunucu, `aylık ${ad}`).toEqual(yerel); } catch (e) { farklar.push((e as Error).message.split("\n").slice(0, 16).join("\n")); }
      const y = await rpc("muhasebe:yillikExcel", f, 2026);
      const ys = await kitapOzeti(Buffer.from(y.veri, "base64"));
      expect((ys as unknown[]).length).toBe(2);
      try { expect(ys, `yıllık ${ad}`).toEqual(await kitapOzeti(await masaustuYillik(vt, f, 2026))); } catch (e) { farklar.push((e as Error).message.split("\n").slice(0, 16).join("\n")); }
    }
    expect(farklar, farklar.join("\n----\n")).toEqual([]);
    expect(Number((await havuz.query("SELECT count(*) FROM denetim_izi WHERE olay IN ('MUHASEBE_AYLIK_EXCEL','MUHASEBE_YILLIK_EXCEL')")).rows[0].count)).toBe(4);
  }, 120_000);
});
