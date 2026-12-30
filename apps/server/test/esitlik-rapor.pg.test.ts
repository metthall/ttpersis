/**
 * Rapor / muhasebe / finans EŞİTLİĞİ: aynı uydurma veri masaüstünde (SQLite) ve sunucuda (PostgreSQL) aynı çıktıyı vermeli — kuruşu kuruşuna.
 * Veri SQLite'ta masaüstü koduyla kurulur, `tasimaCalistir` ile PostgreSQL'e taşınır (kimlik numaraları korunur); sonra her rapor iki yoldan alınıp karşılaştırılır.
 * Fark çıkarsa test kırılır; farkı kapatmak için SUNUCU kodu düzeltilir (test gevşetilmez).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, bordroGetir as sqliteGetir, donemKilitle as sqliteKilitle, cikisKaydet as sqliteCikis,
  maliyetRaporu, personelListesi, ucretGecmisi, izinDokumu, avansDokumu, bankaListesi, muhasebeFisi,
  bordroKarsilastirma, turnoverRaporu, kidemIzinKarsiligi, tazminatBordrosu, demografiRaporu, tesvikRaporu, kalemAnalizi, mesaiDevamsizlikRaporu, personelBordroKarnesi,
  tahakkukIcmali, finansSenkronize, finansOzeti, maasListesi, izinGunuOner, type PuantajGirdi,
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

describe.skipIf(!process.env.TT_DB_PASSWORD)("Rapor, muhasebe, finans eşitliği: SQLite (masaüstü) ↔ PostgreSQL (sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_esr_${Date.now().toString(36)}`;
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
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "admin" });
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

  const raporlar = (f: number | null, p: number): Array<[string, unknown, () => unknown]> => [
    ["maliyet AY", { tur: "maliyet", bas: "2026-01", son: "2026-03", grup: "AY" }, () => maliyetRaporu(vt, f, "2026-01", "2026-03", "AY")],
    ["maliyet SUBE", { tur: "maliyet", bas: "2026-01", son: "2026-03", grup: "SUBE" }, () => maliyetRaporu(vt, f, "2026-01", "2026-03", "SUBE")],
    ["maliyet LOKASYON", { tur: "maliyet", bas: "2026-01", son: "2026-03", grup: "LOKASYON" }, () => maliyetRaporu(vt, f, "2026-01", "2026-03", "LOKASYON")],
    ["maliyet PERSONEL", { tur: "maliyet", bas: "2026-01", son: "2026-03", grup: "PERSONEL" }, () => maliyetRaporu(vt, f, "2026-01", "2026-03", "PERSONEL")],
    ["personel", { tur: "personel", tarih: "2026-03-31" }, () => personelListesi(vt, f, "2026-03-31")],
    ["ücret geçmişi", { tur: "ucret", bas: null, son: null }, () => ucretGecmisi(vt, f, null, null)],
    ["izin", { tur: "izin", bas: "2026-01-01", son: "2026-12-31" }, () => izinDokumu(vt, f, "2026-01-01", "2026-12-31")],
    ["avans", { tur: "avans", bas: "2026-01-01", son: "2026-12-31" }, () => avansDokumu(vt, f, "2026-01-01", "2026-12-31")],
    ["banka (Şubat)", { tur: "banka", yil: 2026, ay: 2 }, () => bankaListesi(vt, f, 2026, 2)],
    ["muhasebe fişi (Şubat)", { tur: "fis", yil: 2026, ay: 2 }, () => muhasebeFisi(vt, f, 2026, 2)],
    ["karşılaştırma", { tur: "karsilastirma", yil1: 2026, ay1: 1, yil2: 2026, ay2: 3 }, () => bordroKarsilastirma(vt, f, 2026, 1, 2026, 3)],
    ["turnover AY", { tur: "turnover", bas: "2026-01", son: "2026-03", grup: "AY" }, () => turnoverRaporu(vt, f, "2026-01", "2026-03", "AY")],
    ["turnover SUBE", { tur: "turnover", bas: "2026-01", son: "2026-03", grup: "SUBE" }, () => turnoverRaporu(vt, f, "2026-01", "2026-03", "SUBE")],
    ["turnover NEDEN", { tur: "turnover", bas: "2026-01", son: "2026-03", grup: "NEDEN" }, () => turnoverRaporu(vt, f, "2026-01", "2026-03", "NEDEN")],
    ["turnover DETAY", { tur: "turnover", bas: "2026-01", son: "2026-03", grup: "DETAY" }, () => turnoverRaporu(vt, f, "2026-01", "2026-03", "DETAY")],
    ["tazminat bordrosu (Mart)", { tur: "tazminat", yil: 2026, ay: 3 }, () => tazminatBordrosu(vt, f, 2026, 3)],
    ["kıdem/izin karşılığı", { tur: "karsilik", tarih: "2026-03-31" }, () => kidemIzinKarsiligi(vt, f, "2026-03-31")],
    ["demografi", { tur: "demografi", tarih: "2026-03-31" }, () => demografiRaporu(vt, f, "2026-03-31")],
    ["teşvik KANUN", { tur: "tesvik", bas: "2026-01", son: "2026-03", grup: "KANUN" }, () => tesvikRaporu(vt, f, "2026-01", "2026-03", "KANUN")],
    ["teşvik SUBE", { tur: "tesvik", bas: "2026-01", son: "2026-03", grup: "SUBE" }, () => tesvikRaporu(vt, f, "2026-01", "2026-03", "SUBE")],
    ["teşvik AY", { tur: "tesvik", bas: "2026-01", son: "2026-03", grup: "AY" }, () => tesvikRaporu(vt, f, "2026-01", "2026-03", "AY")],
    ["kalem ÖDEME", { tur: "kalem", bas: "2026-01", son: "2026-03", altTur: "ODEME" }, () => kalemAnalizi(vt, f, "2026-01", "2026-03", "ODEME")],
    ["kalem KESİNTİ", { tur: "kalem", bas: "2026-01", son: "2026-03", altTur: "KESINTI" }, () => kalemAnalizi(vt, f, "2026-01", "2026-03", "KESINTI")],
    ["mesai/devamsızlık", { tur: "mesaiDevamsizlik", yil: 2026, basAy: 1, sonAy: 3 }, () => mesaiDevamsizlikRaporu(vt, f, 2026, 1, 3)],
    ["karne", { tur: "karne", personelId: p, yil: 2026 }, () => personelBordroKarnesi(vt, p, 2026)],
  ];

  for (const [ad, fi] of [["TÜM FİRMALAR", null], ["FİRMA A", 0], ["FİRMA B", 1]] as const) {
    it(`RAPORLAR (${ad}): her rapor SQLite ile PostgreSQL'de satır satır, kuruşu kuruşuna aynı`, async () => {
      const f = fi === null ? null : fIdler[fi]!;
      const p = pIdler[fi === 1 ? 4 : 0]!;
      const farklar: string[] = [];
      for (const [rad, istek, yerel] of raporlar(f, p)) {
        // karne tek firmaya bağlı: yalnız ilgili firma görünümünde
        if (rad === "karne" && fi === null) continue;
        const beklenen = temiz(yerel());
        const gelen = temiz(await rpc("rapor:getir", f, istek));
        if (rad === "izin") {
          // Form numarası yalnız sunucuda var: yıllık izinde dolu olduğu doğrulanır, kalan her şey masaüstüyle aynı olmalı
          const g = gelen as { kolonlar: Array<Record<string, unknown>>; satirlar: Array<Record<string, unknown>> };
          for (const s of g.satirlar) { if (s.tur === "YILLIK") expect(s.form_no).toMatch(/^FRM-YI-[A-Z0-9]+-\d{5}$/); delete s.form_no; }
          g.kolonlar = g.kolonlar.filter((k) => !Object.values(k).includes("form_no"));
        }
        // boş = boş eşitliğine güvenme: bu veride anlamlı raporlar satır içermeli
        if (["maliyet PERSONEL", "personel", "izin", "avans", "kalem ÖDEME", "kalem KESİNTİ", "karşılaştırma", "teşvik KANUN", "demografi", "turnover DETAY"].includes(rad) && !(fi === 1 && ["izin", "avans", "kalem ÖDEME", "kalem KESİNTİ", "turnover DETAY", "karşılaştırma"].includes(rad))) {
          expect((gelen as { satirlar: unknown[] }).satirlar.length, `${rad} boş: veri kurulumu eksik`).toBeGreaterThan(0);
        }
        try { expect(gelen, rad).toEqual(beklenen); } catch (e) { farklar.push(`${rad}: ${(e as Error).message.split("\n").slice(0, 14).join("\n")}`); }
      }
      expect(farklar, farklar.join("\n----\n")).toEqual([]);
    }, 120_000);
  }

  it("MUHASEBE tahakkuk icmali, FİNANS özeti ve MAAŞ LİSTESİ: SQLite ile aynı", async () => {
    const farklar: string[] = [];
    const dene = (ad: string, gelen: unknown, beklenen: unknown) => { try { expect(temiz(gelen), ad).toEqual(temiz(beklenen)); } catch (e) { farklar.push(`${ad}: ${(e as Error).message.split("\n").slice(0, 14).join("\n")}`); } };
    for (const [f, ad] of [[null, "tüm"], [fIdler[0]!, "A"], [fIdler[1]!, "B"]] as const) {
      for (const ay of [1, 2, 3]) dene(`tahakkuk ${ad} ${ay}`, await rpc("muhasebe:tahakkuk", f, 2026, ay), tahakkukIcmali(vt, f, 2026, ay));
    }
    for (const ay of [1, 2, 3]) {
      finansSenkronize(vt, null, 2026, ay);
      await rpc("finans:senkronize", null, 2026, ay);
    }
    const filtre = { firmaId: null, bugun: "2026-03-15" };
    dene("finans özeti", await rpc("finans:ozet", filtre), finansOzeti(vt, filtre));
    for (const f of fIdler) {
      const flt = { firmaId: f, bugun: "2026-03-15" };
      dene(`finans özeti firma ${f}`, await rpc("finans:ozet", flt), finansOzeti(vt, flt));
      for (const ay of [1, 2, 3]) for (const o of ["BIRINCI", "TUMU"] as const) dene(`maaş listesi ${f}/${ay}/${o}`, await rpc("finans:maasListesi", f, 2026, ay, o), maasListesi(vt, f, 2026, ay, o));
    }
    expect(farklar, farklar.join("\n----\n")).toEqual([]);
  }, 120_000);
});
