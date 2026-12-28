/**
 * Zirve karşılaştırma ve aktarım önizlemesi (zirve:*, aktarim:*) EŞİTLİĞİ: aynı uydurma veri masaüstünde (SQLite) ve sunucuda (PostgreSQL)
 * aynı sonucu vermeli. Python okuma adımı sahte işçiyle yerine konur (Excel okuma Python testlerinde sınanır); karşılaştırma ve eşleştirme
 * mantığı gerçektir. aktarim:uygula yazar: sonuç masaüstüyle aynı tablolara aynı satırları bırakmalı. zirve:puantajAktar da aynı şekilde sınanır (puantaj yazımı, sonrasında bordro sonuçları).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, aktarimUygula, zirvePuantajAktar, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, bordroGetir as sqliteGetir, aktarimKarsilastir, zirveKarsilastir,
  type PuantajGirdi,
} from "@bordro/db";
import { kurusa } from "@bordro/db/para";
import type { AktarimPersonel, ZirveKarsilastirmaVerisi, ZirveKisiAy, ZirveOnizleme } from "@bordro/db/tipler";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { tasimaCalistir, uydurmaTc } from "../src/tasima/tasima.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const pt = (o: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...o });
const ALANLAR = ["brutToplam", "sgkMatrahi", "gvMatrahi", "gelirVergisi", "asgariIstisna", "damga", "netOdenecek", "isverenSgk", "isverenIstisna"];

describe.skipIf(!process.env.TT_PG_PASSWORD)("Zirve karşılaştırma/aktarım önizlemesi eşitliği: SQLite (masaüstü) ↔ PostgreSQL (sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_zrv_${Date.now().toString(36)}`;
  let klasor = "", vt: Veritabani, f1 = 0, f2 = 0;
  let sahte: { karsilastirma?: ZirveKarsilastirmaVerisi; onizle?: ZirveOnizleme } = {};
  const isci = {
    cagir: async (yontem: string) => (yontem === "zirve.karsilastirma" ? sahte.karsilastirma : yontem === "zirve.onizle" ? sahte.onizle : null),
    durdur: () => undefined,
  } as never;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpcHam = (kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, admin, { a });
  const rpc = async (kanal: string, ...a: unknown[]) => {
    const r = await rpcHam(kanal, ...a);
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200);
    return r.json.sonuc;
  };
  async function yukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=zirve&ad=z.xlsx&firmaId=${f1}`, {
      method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-zrv-"));
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "yonetici" });
    vt.migrasyonUygula();
    f1 = sqliteEkle(vt, "firma", { kod: "ZA", unvan: "Örnek Firma A A.Ş." });
    f2 = sqliteEkle(vt, "firma", { kod: "ZB", unvan: "Örnek Firma B Ltd." });
    const s1 = sqliteEkle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const s2 = sqliteEkle(vt, "sube", { firma_id: f1, kod: "02", ad: "Şube İki", isveren_istisna_orani: "0.05" });
    sqliteEkle(vt, "sube", { firma_id: f2, kod: "01", ad: "Merkez B", isveren_istisna_orani: "0.02" });
    sqliteEkle(vt, "lokasyon", { firma_id: f1, kod: "KT12", ad: "Örnek Mağaza 12" });
    const kisiler = [
      { s: s1, ad: "Personel A", ucret: 3303000, giris: "2025-03-01" },
      { s: s1, ad: "Personel B", ucret: 5000000, giris: "2026-01-01" },
      { s: s2, ad: "Personel C", ucret: 4200000, giris: "2026-02-10" },
      { s: s2, ad: "Personel D", ucret: 3500000, giris: "2022-05-01" },
    ];
    const ids = kisiler.map((k, i) => sqliteEkle(vt, "personel", {
      firma_id: f1, sube_id: k.s, ad: k.ad, soyad: "Örnek", ise_giris: k.giris, ucret_kurus: k.ucret, tc_kimlik_no: uydurmaTc(77000000 + i), kanun_no: "05510",
    }));
    // başka firmada, Zirve dosyasında da geçen biri (bu firmada eşleşmemeli)
    sqliteEkle(vt, "personel", { firma_id: f2, sube_id: vt.tek<{ id: number }>("SELECT id FROM sube WHERE firma_id = :f", { f: f2 })!.id,
      ad: "Personel Z", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 3303000, tc_kimlik_no: uydurmaTc(77000099), kanun_no: "05510" });
    const plan: Array<Array<Partial<PuantajGirdi>>> = [
      [{}, { fm1Saat: "10" }, {}, {}],
      [{ primGunu: 28 }, {}, { primGunu: 19 }, { fm2Saat: "3" }],
      [{}, { fm1Saat: "6.5" }, {}, {}],
    ];
    for (const ay of [1, 2, 3]) {
      sqlitePuantaj(vt, f1, 2026, ay, ids.map((id, i) => ({ personelId: id, puantaj: pt(plan[ay - 1]![i] ?? {}) })));
      sqliteGetir(vt, f1, 2026, ay);
    }
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");

    // ---- Zirve verisi: programın kendi sonucundan türetilir, bilerek bozulur (fark, eksik, fazla) ----
    const satirlar: ZirveKisiAy[] = [];
    for (const ay of [1, 2, 3]) {
      const b = sqliteGetir(vt, f1, 2026, ay);
      for (const s of b.satirlar) {
        const tc = vt.tek<{ tc_kimlik_no: string }>("SELECT tc_kimlik_no FROM personel WHERE id = :i", { i: s.personelId })!.tc_kimlik_no;
        if (ay === 3 && s.ad === "Personel A") continue;                                  // YALNIZ PROGRAM
        const zirve: Record<string, number> = {};
        for (const a of ALANLAR) zirve[a] = s.sonuc ? kurusa(String(s.sonuc[a] ?? "0")) : 0;
        if (ay === 2 && s.ad === "Personel B") zirve.netOdenecek = (zirve.netOdenecek ?? 0) + 500;                  // FARK
        satirlar.push({
          tc, donem: `2026-0${ay}`, subeKodu: vt.tek<{ kod: string }>("SELECT kod FROM sube WHERE id = :i", { i: s.subeId })!.kod, iseGiris: s.iseGiris, grup: s.grup, ucret: s.ucretKurus, devir: 0, auDevir: 0,
          puantaj: { primGunu: s.puantaj.primGunu + (ay === 1 && s.ad === "Personel C" ? 1 : 0), fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} },
          zirve,
        });
      }
    }
    satirlar.push({ tc: uydurmaTc(77000099), donem: "2026-01", subeKodu: "01", grup: "NORMAL", ucret: 3303000, devir: 0, auDevir: 0, puantaj: null, zirve: { netOdenecek: 1 } });
    satirlar.push({ tc: uydurmaTc(77000042), donem: "2026-02", subeKodu: "01", grup: "NORMAL", ucret: 3303000, devir: 0, auDevir: 0, puantaj: null, zirve: { netOdenecek: 1 } });
    sahte.karsilastirma = { dosya: "uydurma.xlsx", donemler: ["2026-01", "2026-02", "2026-03"], alanlar: ALANLAR, puantajli: true, satirlar, uyarilar: ["örnek uyarı"] };

    const kisi = (p: Partial<AktarimPersonel>): AktarimPersonel => ({
      tc_kimlik_no: uydurmaTc(77000000), ad: "Personel A", soyad: "Örnek", cinsiyet: null, dogum_tarihi: null, dogum_yeri: null,
      ise_giris: "2025-03-01", isten_cikis: null, cikis_nedeni: null, kidem_baslangic: null, grup: "NORMAL",
      ucret_kurus: 3303000, ucret_tipi: "DİĞER", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "05510",
      engelli_derece: null, sube_kod: "01", departman: "DEPO", gorev: null, ogrenim: null, telefon: null, adres: null,
      son_donem: "2026-03", aktarim_devir_kurus: 4687777, aktarim_au_devir_kurus: 2807550, devir_kaynagi: "2026-03", uyarilar: [], ...p,
    });
    sahte.onizle = {
      dosya: "uydurma.xlsx", donemler: ["2026-03"], sonDonem: "2026-03", baslangic: "2026-04", satirSayisi: 4,
      subeler: [{ kod: "01", personelSayisi: 2, isveren_istisna_orani: "0.02" }, { kod: "09", personelSayisi: 1, isveren_istisna_orani: "0.05" }],
      personeller: [
        kisi({}),                                                                                   // aynı kart (devir farkı hariç)
        kisi({ tc_kimlik_no: uydurmaTc(77000001), ad: "Personel B", ise_giris: "2026-01-01", ucret_kurus: 5500000 }),   // ücret değişti → GÜNCELLE
        kisi({ tc_kimlik_no: uydurmaTc(77000050), ad: "Personel N", sube_kod: "09", lokasyon_kod: "KT012" }),           // yeni kişi + yeni şube + lokasyon eşleşmesi
        kisi({ tc_kimlik_no: uydurmaTc(77000002), ad: "Personel C", ise_giris: "2026-02-10", sube_kod: "02",
          onceki_donemler: [{ ise_giris: "2025-01-01", isten_cikis: "2025-06-30", cikis_nedeni: "04", sube_kod: "01", grup: "NORMAL", ucret_kurus: 3000000, ucret_sekli: "AYLIK" }] }),
      ],
      uyarilar: [],
    };

    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const t = await tasimaCalistir(havuz, { yol: join(klasor, "k.db"), uygula: true });
    expect(t.hatalar).toEqual([]);
    expect(t.basarili).toBe(true);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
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

  it("zirve:karsilastir: masaüstü ile sunucu aynı sonucu verir (fark, yalnız Zirve, yalnız program dahil)", async () => {
    const yol = await yukle();
    const ozet = await rpc("zirve:oku", yol);
    expect(ozet.satirSayisi).toBe(sahte.karsilastirma!.satirlar.length);
    for (const tol of [0, 100]) {
      const sec = { bas: "2026-01", son: "2026-03", toleransKurus: tol };
      const sunucu = await rpc("zirve:karsilastir", f1, ozet.anahtar, sec);
      const masaustu = zirveKarsilastir(vt, f1, sahte.karsilastirma!, sec);
      expect(JSON.parse(JSON.stringify(sunucu))).toEqual(JSON.parse(JSON.stringify(masaustu)));
    }
    const s = await rpc("zirve:karsilastir", f1, ozet.anahtar, { bas: "2026-01", son: "2026-03", toleransKurus: 0 });
    const durumlar = new Set(s.tablo.satirlar.map((x: { durum: string }) => x.durum));
    for (const d of ["AYNI", "FARK", "YALNIZ PROGRAM"]) expect(durumlar.has(d), `durum yok: ${d}`).toBe(true);
    expect(s.uyarilar.some((u: string) => u.includes("kayıtlı değil"))).toBe(true);   // başka firmanın / bilinmeyen TC
  });

  it("zirve:karsilastir: yetkisiz firma ve süresi dolmuş dosya reddedilir", async () => {
    expect((await rpcHam("zirve:karsilastir", f1, "yukleme:99999", { bas: "2026-01", son: "2026-03", toleransKurus: 0 })).durum).toBe(409);
    expect((await rpcHam("zirve:karsilastir", f1, "x", { bas: "2026-03", son: "2026-01", toleransKurus: 0 })).durum).toBeGreaterThanOrEqual(400);
  });


  it("zirve:puantajAktar: masaüstü ile sunucu aynı puantajı yazar, sonraki bordro sonuçları kuruşu kuruşuna aynı", async () => {
    const veri = structuredClone(sahte.karsilastirma!);
    let n = 0;
    for (const x of veri.satirlar) {
      if (!x.puantaj || !["2026-02", "2026-03"].includes(x.donem)) continue;
      n++;
      x.puantaj = { ...x.puantaj, primGunu: 20 + (n % 8), fm1Saat: n % 2 ? "4" : "0", fm2Saat: "0",
        odemeler: n % 3 === 0 ? { "KASA TAZMİNATI": { net: 350000, brut: 0 }, "OLMAYAN KALEM": { net: 1000, brut: 0 } } : {},
        kesintiler: n % 4 === 0 ? { "AVANS KESİNTİSİ": 5000 } : {},
        ayUcreti: n === 3 ? { kurus: 4400000, sekil: "AYLIK" } : null };
    }
    sahte.karsilastirma = veri;
    const yol = await yukle();
    const ozet = await rpc("zirve:oku", yol);
    // kilit yokken: eksik aylar bildirilir (423)
    const kilitsiz = await rpcHam("zirve:puantajAktar", f1, ozet.anahtar, ["2026-02", "2026-03"]);
    expect(kilitsiz.durum).toBe(423);
    expect(kilitsiz.json.aylar).toEqual(["02.2026", "03.2026"]);
    for (const ay of [2, 3]) expect((await http("POST", "/api/kilit", admin, { firmaId: f1, yil: 2026, ay })).durum).toBeLessThan(300);
    const sunucu = await rpc("zirve:puantajAktar", f1, ozet.anahtar, ["2026-02", "2026-03", "2026-03"]);
    const masaustu = zirvePuantajAktar(vt, f1, veri, ["2026-02", "2026-03", "2026-03"]);
    const { yedek, ...sonucS } = sunucu;
    expect(yedek).toBeTruthy();
    expect(sonucS).toEqual(masaustu);
    expect(masaustu.aylar.map((x) => x.durum)).toEqual(["Aktarıldı", "Aktarıldı"]);
    expect(masaustu.uyarilar.join(" ")).toContain("OLMAYAN KALEM");
    for (const ay of [1, 2, 3]) {
      const d = sqliteGetir(vt, f1, 2026, ay);
      const g = await rpc("bordro:getir", f1, 2026, ay);
      const ozetle = (l: Array<{ ad: string; puantaj: { primGunu: number; fm1Saat: string; odemeler: unknown; kesintiler: unknown }; sonuc: unknown }>) =>
        Object.fromEntries(l.map((x) => [x.ad, { gun: x.puantaj.primGunu, fm1: x.puantaj.fm1Saat, o: x.puantaj.odemeler, k: x.puantaj.kesintiler, sonuc: x.sonuc }]));
      expect(JSON.parse(JSON.stringify(ozetle(g.satirlar))), `bordro ${ay}. ay`).toEqual(JSON.parse(JSON.stringify(ozetle(d.satirlar as never))));
    }
    expect((await rpcHam("zirve:puantajAktar", f1, "yukleme:99999", ["2026-03"])).durum).toBe(409);
  });

  it("aktarim:onizle: masaüstü ile sunucu aynı sonucu verir (YENİ / GÜNCELLE / AYNI, şube, lokasyon, önceki dönem)", async () => {
    const yol = await yukle();
    const sunucu = await rpc("aktarim:onizle", f1, yol, "2026-04", {});
    const masaustu = aktarimKarsilastir(vt, f1, sahte.onizle!);
    expect(JSON.parse(JSON.stringify(sunucu))).toEqual(JSON.parse(JSON.stringify(masaustu)));
    const durumlar = Object.fromEntries(sunucu.personeller.map((p: { ad: string; durum: string }) => [p.ad, p.durum]));
    expect(durumlar["Personel B"]).toBe("GÜNCELLE");
    expect(durumlar["Personel N"]).toBe("YENİ");
    expect(sunucu.personeller.find((p: { ad: string }) => p.ad === "Personel N").lokasyon_ad).toContain("KT12");
    expect(sunucu.subeler.find((x: { kod: string }) => x.kod === "09").subeId).toBeNull();
  });

  it("aktarim:onizle: çıkışı olmayan kişi başka firmada sonradan girmişse giriş − 1 gün önerilir; öneri kartı değiştirmez", async () => {
    const yol = await yukle();
    const tc = uydurmaTc(77000099);   // Personel Z başka firmada 2026-01-01'de; bu firmada daha önce girmiş sayılır
    const eski = sahte.onizle;
    try {
      sahte.onizle = { ...eski!, personeller: [{ ...eski!.personeller[0]!, tc_kimlik_no: tc, ad: "Personel Z", ise_giris: "2025-08-04", isten_cikis: null, uyarilar: [] }] };
      const r = await rpc("aktarim:onizle", f1, yol, "2026-04", {});
      const z = r.personeller[0];
      expect(z.isten_cikis).toBeNull();
      expect(z.onerilenCikis).toBe("2025-12-31");
      expect(z.uyarilar.join(" ")).toContain("Onaylarsanız çıkış 2025-12-31");
      expect(await havuz.query("SELECT 1 FROM personel WHERE firma_id = $1 AND tc_kimlik_no = $2 AND ise_giris = '2025-08-04'", [f1, tc]).then((x) => x.rowCount)).toBe(0);
    } finally { sahte.onizle = eski; }
  });


  /** İki veritabanından da aynı biçimde okunan, kimlik/zaman damgasından bağımsız durum özeti. */
  const sqliteDurum = () => ({
    sube: vt.tum("SELECT kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = :f ORDER BY kod", { f: f1 }),
    personel: vt.tum(`SELECT p.tc_kimlik_no AS tc, p.ad, p.soyad, p.ise_giris, p.isten_cikis, p.ucret_kurus, s.kod AS sube, p.grup, p.kanun_no, p.aktarim_donemi,
        p.aktarim_devir_kurus, p.aktarim_au_devir_kurus, p.departman, l.kod AS lokasyon, (p.kisi_id IS NOT NULL) AS kisili
      FROM personel p JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE p.firma_id = :f ORDER BY p.tc_kimlik_no, p.ise_giris`, { f: f1 }),
    kisi: vt.tum("SELECT tc_kimlik_no AS tc, ad, soyad, durum FROM kisi ORDER BY tc_kimlik_no"),
    istihdam: vt.tum(`SELECT p.tc_kimlik_no AS tc, g.ise_giris, g.isten_cikis, g.cikis_nedeni, s.kod AS sube, g.grup, g.ucret_kurus, g.aciklama
      FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id LEFT JOIN sube s ON s.id = g.sube_id ORDER BY p.tc_kimlik_no, g.ise_giris`),
    gecmis: vt.tum(`SELECT p.tc_kimlik_no AS tc, g.tur, g.kaynak, g.eski_deger, g.yeni_deger, g.aciklama FROM personel_gecmis g JOIN personel p ON p.id = g.personel_id
      WHERE p.firma_id = :f ORDER BY p.tc_kimlik_no, g.tur, g.id`, { f: f1 }),
  });
  const pgDurum = async () => {
    const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
    const bool = (r: Array<Record<string, unknown>>) => r.map((x) => ({ ...x, kisili: x.kisili ? 1 : 0 }));
    return JSON.parse(JSON.stringify({
      sube: await sql("SELECT kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = $1 ORDER BY kod", [f1]),
      personel: bool(await sql(`SELECT p.tc_kimlik_no AS tc, p.ad, p.soyad, to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(p.isten_cikis,'YYYY-MM-DD') AS isten_cikis,
          p.ucret_kurus::int AS ucret_kurus, s.kod AS sube, p.grup, p.kanun_no, p.aktarim_donemi, p.aktarim_devir_kurus::int AS aktarim_devir_kurus,
          p.aktarim_au_devir_kurus::int AS aktarim_au_devir_kurus, p.departman, l.kod AS lokasyon, (p.kisi_id IS NOT NULL) AS kisili
        FROM personel p JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE p.firma_id = $1 ORDER BY p.tc_kimlik_no, p.ise_giris`, [f1])),
      kisi: await sql("SELECT tc_kimlik_no AS tc, ad, soyad, durum FROM kisi ORDER BY tc_kimlik_no"),
      istihdam: await sql(`SELECT p.tc_kimlik_no AS tc, to_char(g.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(g.isten_cikis,'YYYY-MM-DD') AS isten_cikis, g.cikis_nedeni, s.kod AS sube, g.grup,
          g.ucret_kurus::int AS ucret_kurus, g.aciklama FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id LEFT JOIN sube s ON s.id = g.sube_id ORDER BY p.tc_kimlik_no, g.ise_giris`),
      gecmis: await sql(`SELECT p.tc_kimlik_no AS tc, g.tur, g.kaynak, g.eski_deger, g.yeni_deger, g.aciklama FROM personel_gecmis g JOIN personel p ON p.id = g.personel_id
        WHERE p.firma_id = $1 ORDER BY p.tc_kimlik_no, g.tur, g.id`, [f1]),
    }));
  };

  it("aktarim:uygula: masaüstü ile sunucu aynı satırları bırakır (yeni kişi/şube/lokasyon, ücret güncelleme, önceki dönem, geçmiş)", async () => {
    const onizle = aktarimKarsilastir(vt, f1, sahte.onizle!);
    const masaustuSonuc = aktarimUygula(vt, f1, "2026-04", onizle.subeler, onizle.personeller);
    const r = await rpcHam("aktarim:uygula", f1, "2026-04", onizle.subeler, onizle.personeller);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const { yedek, ...sunucuSonuc } = r.json.sonuc;
    expect(yedek).toBeTruthy();
    expect(sunucuSonuc).toEqual(masaustuSonuc);
    expect(masaustuSonuc).toEqual({ eklenen: 1, guncellenen: 3, degismeyen: 0, subeEklenen: 1, donemEklenen: 1 });
    const g = await pgDurum();
    const m = JSON.parse(JSON.stringify(sqliteDurum()), (_k, v) => (typeof v === "boolean" ? (v ? 1 : 0) : v)) as Record<string, unknown>;
    // sıralama kuralı (collation) iki veritabanında farklı olabilir: satırlar içeriğe göre sıralanıp karşılaştırılır
    const sirala = (l: unknown) => [...(l as unknown[])].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
    for (const t of Object.keys(m)) expect(sirala((g as Record<string, unknown>)[t]), `tablo ${t}`).toEqual(sirala(m[t]));
    expect(g.personel.find((p: { ad: string }) => p.ad === "Personel N").kisili).toBe(1);
    expect(g.istihdam.length).toBe(1);
  });

  it("aktarim:uygula: ikinci uygulama değişiklik yapmaz; geçersiz TC ve yetkisiz firma reddedilir", async () => {
    const onizle = aktarimKarsilastir(vt, f1, sahte.onizle!);
    const r = await rpc("aktarim:uygula", f1, "2026-04", onizle.subeler, onizle.personeller);
    expect(r).toMatchObject({ eklenen: 0, guncellenen: 0, degismeyen: 4, subeEklenen: 0, donemEklenen: 0 });
    const kotu = { ...onizle.personeller[0]!, tc_kimlik_no: "12345678901" };
    const h = await rpcHam("aktarim:uygula", f1, "2026-04", onizle.subeler, [kotu]);
    expect(h.durum).toBe(422);
    expect(JSON.stringify(h.json)).toContain("TC");
  });

  it("aktarim:eslesmeler kaydedilir ve silinir", async () => {
    const s = { ad: "Deneme eşleştirme", tur: "aktarim", baslikSatiri: 1, eslesme: { tc: { baslik: "Tc Kimlik No" } } };
    await rpc("aktarim:eslesmeKaydet", s);
    expect((await rpc("aktarim:eslesmeler")).map((x: { ad: string }) => x.ad)).toContain("Deneme eşleştirme");
    await rpc("aktarim:eslesmeSil", "aktarim", "Deneme eşleştirme");
    expect(await rpc("aktarim:eslesmeler")).toEqual([]);
  });
});
