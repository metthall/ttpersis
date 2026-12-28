/**
 * PDKS / Puantaj EŞİTLİĞİ: aynı uydurma veri ve aynı dosya içeriği masaüstü koduyla (SQLite) ve sunucuyla (PostgreSQL) işlenir;
 * önizleme, yazma sonucu, ay görünümü, kadro/lokasyon değişimi, geri alma ve kadro önerisi kararı AYNI olmalı.
 * Fark çıkarsa SUNUCU düzeltilir (test gevşetilmez). Veriler uydurmadır.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Veritabani, ekle as sqliteEkle, bekleyenKadroOnerileri, kadroOneriKararVer, lokasyonEslesmeHucreKaydet, lokasyonKaynakKaydet,
  pdksAktarimSil, pdksOnizle, pdksUygula, puantajAyi, puantajDuzelt, puantajDuzeltmeSil, puantajKirpmaKarar, pdksEslestir,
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

describe.skipIf(!process.env.TT_PG_PASSWORD)("PDKS / Puantaj eşitliği: SQLite (masaüstü) ↔ PostgreSQL (sunucu)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", klasor = "", vt: Veritabani;
  const sema = `t_pde_${Date.now().toString(36)}`;
  let f1 = 0, f2 = 0, kaynakId = 0, yuklenenId = 0;
  const lok: Record<string, number> = {};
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
  const rpcHata = async (kanal: string, ...a: unknown[]) => (await http("POST", `/api/rpc/${kanal}`, admin, { a })).json?.mesaj as string | undefined;
  const sql = async (q: string, pr: unknown[] = []) => (await havuz.query(q, pr)).rows;
  const sq = <T>(q: string, pr: Record<string, number | string | null> = {}) => vt.tum<T>(q, pr);

  /** Aynı dosyayı iki tarafta okutur: masaüstü için PdksVeri, sunucu için oku → anahtar. */
  async function oku(v: PdksVeri, kaynak: number | null) {
    veri = { ...v, dosya: "uydurma.xlsx" };
    const o = await rpc("pdks:oku", `yukleme:${yuklenenId}`, v.sayfa, { bicim: v.bicim, baslikSatiri: 1, eslesme: {}, lokasyonKaynakId: kaynak });
    return { veri: { ...veri, dosya: "uydurma.xlsx" }, anahtar: o.anahtar as string };
  }
  const liste = (kayitlar: PdksKayit[]): PdksVeri => ({ dosya: "uydurma.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE" }], sayfa: "Ekim", bicim: "LISTE", uyarilar: [], kayitlar });
  const aylik = (kayitlar: PdksKayit[]): PdksVeri => ({ dosya: "uydurma.xlsx", sayfalar: [{ ad: "Ekim", bicim: "AYLIK" }], sayfa: "Ekim", bicim: "AYLIK", uyarilar: [], kayitlar });

  /** Bir aktarım senaryosu: önizleme + uygula + ay görünümü iki tarafta aynı. */
  async function adim(etiket: string, v: PdksVeri, kaynak: number | null, eslesme: Record<string, number | null> = {}) {
    const o = await oku(v, kaynak);
    const mon = pdksOnizle(vt, f1, o.veri, kaynak);
    const srv = await rpc("pdks:onizle", f1, o.anahtar);
    expect(temiz(srv), `${etiket}: önizleme`).toEqual(temiz(mon));
    const mu = pdksUygula(vt, f1, o.veri, eslesme, kaynak);
    const su = (await rpc("pdks:uygula", f1, o.anahtar, eslesme));
    delete su.yedek;
    expect(temiz(su), `${etiket}: uygula sonucu`).toEqual(temiz(mu));
    await karsilastir(etiket);
    return { mon, mu };
  }
  /** Veri tabanı durumu: personel kadro lokasyonu, geçmişi, ay kadro kayıtları, ay görünümleri. */
  async function karsilastir(etiket: string) {
    for (const ay of [10, 11]) {
      expect(temiz(await rpc("puantaj:ay", f1, 2026, ay)), `${etiket}: ay ${ay}`).toEqual(temiz(puantajAyi(vt, f1, 2026, ay)));
    }
    const kartS = (await sql("SELECT id, lokasyon_id FROM personel WHERE firma_id = $1 ORDER BY id", [f1])).map((x) => ({ id: Number(x.id), lokasyon_id: x.lokasyon_id === null ? null : Number(x.lokasyon_id) }));
    expect(kartS, `${etiket}: kart lokasyonları`).toEqual(sq<{ id: number; lokasyon_id: number | null }>("SELECT id, lokasyon_id FROM personel WHERE firma_id = :f ORDER BY id", { f: f1 }));
    const gecS = (await sql(`SELECT personel_id, to_char(tarih,'YYYY-MM-DD') AS tarih, tur, eski_deger, yeni_deger, lokasyon_id, kaynak, aciklama FROM personel_gecmis WHERE tur='LOKASYON' ORDER BY personel_id, tarih, id`))
      .map((x) => ({ ...x, personel_id: Number(x.personel_id), lokasyon_id: x.lokasyon_id === null ? null : Number(x.lokasyon_id) }));
    expect(gecS, `${etiket}: lokasyon geçmişi`).toEqual(sq(`SELECT personel_id, tarih, tur, eski_deger, yeni_deger, lokasyon_id, kaynak, aciklama FROM personel_gecmis WHERE tur='LOKASYON' ORDER BY personel_id, tarih, id`));
    const akS = (await sql(`SELECT k.sicil, to_char(a.tarih,'YYYY-MM-DD') AS tarih, a.lokasyon_id, a.lokasyon, a.eski_lokasyon_id, a.gecmis_id IS NOT NULL AS gecmisli FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id=a.kisi_id ORDER BY a.aktarim_id, k.sicil`))
      .map((x) => ({ ...x, lokasyon_id: x.lokasyon_id === null ? null : Number(x.lokasyon_id), eski_lokasyon_id: x.eski_lokasyon_id === null ? null : Number(x.eski_lokasyon_id), gecmisli: x.gecmisli ? 1 : 0 }));
    expect(akS, `${etiket}: aylık kadro`).toEqual(sq(`SELECT k.sicil, a.tarih, a.lokasyon_id, a.lokasyon, a.eski_lokasyon_id, a.gecmis_id IS NOT NULL AS gecmisli FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id=a.kisi_id ORDER BY a.aktarim_id, k.sicil`));
    const basS = (await sql(`SELECT k.sicil, to_char(b.tarih,'YYYY-MM-DD') AS tarih, b.giris, b.cikis, b.kod, b.lokasyon, b.lokasyon_kod, b.lokasyon_id FROM pdks_basim b JOIN pdks_kisi k ON k.id=b.kisi_id ORDER BY b.id`))
      .map((x) => ({ ...x, lokasyon_id: x.lokasyon_id === null ? null : Number(x.lokasyon_id) }));
    expect(basS, `${etiket}: ham basımlar`).toEqual(sq(`SELECT k.sicil, b.tarih, b.giris, b.cikis, b.kod, b.lokasyon, b.lokasyon_kod, b.lokasyon_id FROM pdks_basim b JOIN pdks_kisi k ON k.id=b.kisi_id ORDER BY b.id`));
    const kisiS = (await sql(`SELECT sicil, ad, lokasyon, lokasyon_kod, lokasyon_id, gorev, personel_id FROM pdks_kisi ORDER BY sicil`))
      .map((x) => ({ ...x, lokasyon_id: x.lokasyon_id === null ? null : Number(x.lokasyon_id), personel_id: x.personel_id === null ? null : Number(x.personel_id) }));
    expect(kisiS, `${etiket}: pdks kişileri`).toEqual(sq(`SELECT sicil, ad, lokasyon, lokasyon_kod, lokasyon_id, gorev, personel_id FROM pdks_kisi ORDER BY sicil`));
  }

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-pde-"));
    vt = new Veritabani(join(klasor, "k.db"), { kullanici: "yonetici" });
    vt.migrasyonUygula();
    f1 = sqliteEkle(vt, "firma", { kod: "EA", unvan: "Örnek Firma A A.Ş." });
    f2 = sqliteEkle(vt, "firma", { kod: "EB", unvan: "Örnek Firma B Ltd." });
    const sb = sqliteEkle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    for (const [k, ad, f] of [["KT10", "Mağaza On", f1], ["KT20", "Mağaza Yirmi", f1], ["MRKZ", "Merkez Ofis", f1], ["KT30", "Mağaza Otuz", f2], ["KT40", "Başka Firma Kırk", f2]] as const) {
      lok[`${f}:${k}`] = sqliteEkle(vt, "lokasyon", { firma_id: f, kod: k, ad });
    }
    kaynakId = lokasyonKaynakKaydet(vt, "Kaynak Deneme");
    lokasyonEslesmeHucreKaydet(vt, kaynakId, lok[`${f1}:KT10`]!, "Ankamall AVM");
    lokasyonEslesmeHucreKaydet(vt, kaynakId, lok[`${f1}:KT20`]!, "Metro Mall");
    lokasyonEslesmeHucreKaydet(vt, kaynakId, lok[`${f2}:KT30`]!, "Diger Firma Magazasi");
    const kisiler: Array<[string, string, string | null]> = [
      ["P1", "Personel Bir", "KT10"], ["P2", "Personel Iki", "KT10"], ["P3", "Personel Uc", "MRKZ"], ["P4", "Personel Dort", null], ["P5", "Personel Bes", "KT20"], ["P6", "Personel Alti", "KT10"],
    ];
    kisiler.forEach(([k, ad, lk], i) => {
      p[k] = sqliteEkle(vt, "personel", {
        firma_id: f1, sube_id: sb, ad, soyad: "Örnek", ise_giris: "2026-01-05", ucret_kurus: 3303000, tc_kimlik_no: uydurmaTc(77000000 + i),
        lokasyon_id: lk ? lok[`${f1}:${lk}`]! : null,
      });
    });
    vt.calistir("UPDATE personel SET sicil_no = :s WHERE id = :id", { s: "S1", id: p.P1! });
    vt.calistir("UPDATE personel SET sicil_no = :s WHERE id = :id", { s: "S2", id: p.P2! });
    vt.kapat; // yalnız bilgi: aşağıda taşıma için dosya yolu kullanılır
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

  it("taşınan başlangıç durumu aynı (firma, lokasyon kataloğu, personel, harici eşleştirme)", async () => {
    expect((await sql("SELECT count(*)::int AS n FROM lokasyon"))[0].n).toBe(5);
    expect((await sql("SELECT count(*)::int AS n FROM lokasyon_eslesme WHERE kaynak_id = $1", [kaynakId]))[0].n).toBe(3);
    expect((await sql("SELECT count(*)::int AS n FROM personel WHERE firma_id = $1", [f1]))[0].n).toBe(6);
  });

  it("LİSTE (Passgage): kod ile lokasyon, gece vardiyası, eksik giriş/çıkış, gün kodları, aynı gün iki mağaza, bilinmeyen lokasyon, ad/sicil eşleşmesi, kadro önerisi", async () => {
    const k: PdksKayit[] = [];
    for (let d = 1; d <= 20; d++) k.push(kay("S1", "Personel Bir Örnek", gun(d), "09:00", "18:00", { lokasyonKod: "KT20" })); // kartı KT10, 20 gün KT20 → öneri
    k.push(kay("S1", "Personel Bir Örnek", gun(21), "22:00", "06:00", { lokasyonKod: "KT20" })); // gece vardiyası
    k.push(kay("S1", "Personel Bir Örnek", gun(22), null, "18:00", { lokasyonKod: "KT20" })); // eksik giriş
    k.push(kay("S1", "Personel Bir Örnek", gun(23), "09:00", null, { lokasyonKod: "KT20" })); // eksik çıkış
    k.push(kay("S1", "Personel Bir Örnek", gun(24), null, null, { kod: "R", lokasyonKod: "KT20" }));
    k.push(kay("S1", "Personel Bir Örnek", gun(25), null, null, { kod: "Üİ" }));
    k.push(kay("S1", "Personel Bir Örnek", gun(26), null, null, { kod: "Hİ" }));
    k.push(kay("S2", "Personel Iki Örnek", gun(1), "08:00", "12:00", { lokasyonKod: "KT10" })); // aynı gün iki mağaza
    k.push(kay("S2", "Personel Iki Örnek", gun(1), "13:00", "18:00", { lokasyonKod: "KT20" }));
    k.push(kay("S2", "Personel Iki Örnek", gun(2), "08:00", "17:00", { lokasyonKod: "kt10 " })); // küçük harf + boşluk
    k.push(kay("9003", "Personel Uc Örnek", gun(1), "09:00", "18:00", { lokasyonKod: "KT30" })); // ad ile eşleşir; KT30 başka firmanın ortak kataloğu
    k.push(kay("9003", "Personel Uc Örnek", gun(2), "09:00", "18:00", { lokasyonKod: "KT40" })); // başka firmanın ortak katalog lokasyonu
    k.push(kay("7777", "Bilinmeyen Kişi", gun(1), "09:00", "18:00", { lokasyonKod: "YOK99" }));
    const { mon } = await adim("liste/kod", liste(k), null);
    expect(mon.kadroOnerileri.length).toBeGreaterThan(0);
    expect(mon.eslesmeyenLokasyonlar.map((x) => x.kod)).toEqual(["YOK99"]);
    expect(mon.kisiler.find((x) => x.sicil === "9003")?.kaynak).toBe("AD");
  });

  it("TEKRAR aktarım: aynı dosya 'aynı' sayılır; bir gün değişince yalnız o gün yeni satır", async () => {
    const k: PdksKayit[] = [kay("S2", "Personel Iki Örnek", gun(2), "08:00", "17:00", { lokasyonKod: "KT10" }), kay("S1", "Personel Bir Örnek", gun(1), "09:00", "19:30", { lokasyonKod: "KT20" })];
    const a = await adim("tekrar/değişen", liste(k), null);
    expect(a.mu).toMatchObject({ degisen: 1 });
  });

  it("LİSTE harici adla lokasyon eşleştirme (Lokasyon İsmiyle Eşleştirerek Al): harici ad → ortak lokasyon, eşleşmeyen ad raporlanır", async () => {
    const k = [
      kay("S2", "Personel Iki Örnek", gun(5), "09:00", "18:00", { lokasyon: "Ankamall AVM" }),
      kay("S2", "Personel Iki Örnek", gun(6), "09:00", "18:00", { lokasyon: "Metro Mall" }),
      kay("S2", "Personel Iki Örnek", gun(7), "09:00", "18:00", { lokasyon: "Merkez Ofis" }), // benzersiz ortak ad
      kay("S2", "Personel Iki Örnek", gun(8), "09:00", "18:00", { lokasyon: "Bilinmeyen AVM", lokasyonKod: "KT20" }),
      kay("S2", "Personel Iki Örnek", gun(9), "09:00", "18:00", { lokasyon: "Bilinmeyen AVM" }),
      kay("S2", "Personel Iki Örnek", gun(12), "09:00", "18:00", { lokasyonKod: "KT30" }),
    ];
    const a = await adim("liste/harici ad", liste(k), kaynakId);
    expect(a.mon.eslesmeyenLokasyonlar.some((x) => x.kaynak === "AD")).toBe(true);
    // ad öneki ("KT10 Mağaza On" → KT10) yalnız harici eşleştirme kapalıyken
    await adim("liste/ad öneki", liste([kay("S2", "Personel Iki Örnek", gun(13), "09:00", "18:00", { lokasyon: "KT10 Mağaza On" })]), null);
  });

  it("AYLIK: sabit kadro lokasyonu kartlara tarihli taşınır (kod / harici ad / bilinmeyen), eşleşmeyen raporlanır, tekrar aktarımda kayıt gerekmez", async () => {
    const k: PdksKayit[] = [];
    for (let d = 1; d <= 3; d++) {
      k.push(kay("S1", "Personel Bir Örnek", gun(d), "09:00", "18:00", { lokasyon: "KT20", lokasyonKod: "KT20", kadroLokasyon: "Mağaza Yirmi", kadroLokasyonKod: "KT20" }));
      k.push(kay("S2", "Personel Iki Örnek", gun(d), "09:00", "18:00", { lokasyonKod: "KT10", kadroLokasyon: "Metro Mall" }));
      k.push(kay("9003", "Personel Uc Örnek", gun(d), "09:00", "18:00", { lokasyonKod: "KT10", kadroLokasyon: "Hiç Yok Mağaza" }));
    }
    const a = await adim("aylık/kadro", aylik(k), kaynakId);
    expect(a.mon.kadroDegisen).toBeGreaterThan(0);
    expect(a.mon.kadroEslesmeyen).toContain("Hiç Yok Mağaza");
    const b = await adim("aylık/aynı dosya tekrar", aylik(k), kaynakId);
    expect(b.mon.kadroKaydiGerekli).toBe(false);
  });

  it("AYLIK: aynı sicil için dosyada iki farklı kadro lokasyonu → iki tarafta da reddedilir", async () => {
    const k = [kay("S1", "Personel Bir Örnek", gun(1), "09:00", "18:00", { kadroLokasyonKod: "KT10" }), kay("S1", "Personel Bir Örnek", gun(2), "09:00", "18:00", { kadroLokasyonKod: "KT20" })];
    const o = await oku(aylik(k), null);
    expect(() => pdksOnizle(vt, f1, o.veri, null)).toThrow(/farklı kadro lokasyonları/);
    expect(await rpcHata("pdks:onizle", f1, o.anahtar)).toMatch(/farklı kadro lokasyonları/);
  });

  it("DÜZELTME + KIRPMA: iki tarafta aynı ay görünümü; silince ham kayda döner", async () => {
    const d = { kisiId: (await sql("SELECT id FROM pdks_kisi WHERE sicil='S1'"))[0].id as number, tarih: gun(3), giris: "10:00", cikis: "17:00", kod: null, kaynak: "TELEFON" as const, bildiren: "Müdür A", aciklama: "Uydurma düzeltme" };
    d.kisiId = Number(d.kisiId);
    puantajDuzelt(vt, f1, d);
    await rpc("puantaj:duzelt", f1, d);
    await karsilastir("düzeltme");
    // kırpma: gün 1'de 09:00–19:30 (önceki adımda değişti) → kırpılacak süre var olabilir; karar iki tarafta da aynı sonucu vermeli
    let m: unknown, s: unknown;
    try { m = puantajKirpmaKarar(vt, f1, [{ kisiId: d.kisiId, tarih: gun(1) }], "ONAY"); } catch (e) { m = `HATA:${(e as Error).message}`; }
    const sr = await http("POST", "/api/rpc/puantaj:kirpmaKarar", admin, { a: [f1, [{ kisiId: d.kisiId, tarih: gun(1) }], "ONAY"] });
    s = sr.durum === 200 ? sr.json.sonuc : `HATA:${sr.json.mesaj}`;
    expect(s).toEqual(m);
    await karsilastir("kırpma");
    puantajDuzeltmeSil(vt, f1, d.kisiId, gun(3));
    await rpc("puantaj:duzeltmeSil", f1, d.kisiId, gun(3));
    await karsilastir("düzeltme silindi");
  });

  it("KADRO ÖNERİSİ: bekleyen liste ve ONAY/RET kararı iki tarafta aynı (kart, geçmiş, karar kaydı)", async () => {
    const kasim: PdksKayit[] = [];
    for (let d = 1; d <= 20; d++) kasim.push(kay("S6", "Personel Alti Örnek", `2026-11-${String(d).padStart(2, "0")}`, "09:00", "18:00", { lokasyonKod: "KT20" })); // kartı KT10
    for (let d = 1; d <= 18; d++) kasim.push(kay("S5", "Personel Bes Örnek", `2026-11-${String(d).padStart(2, "0")}`, "09:00", "18:00", { lokasyonKod: "KT10" })); // kartı KT20
    for (let d = 1; d <= 10; d++) kasim.push(kay("S4", "Personel Dort Örnek", `2026-11-${String(d).padStart(2, "0")}`, "09:00", "18:00", { lokasyonKod: "KT10" })); // eşik altı
    await adim("kasım/öneri", { ...liste(kasim), sayfalar: [{ ad: "Kasim", bicim: "LISTE" }], sayfa: "Kasim" }, null, { S6: p.P6 ?? null, S5: p.P5 ?? null, S4: p.P4 ?? null });
    const bm = bekleyenKadroOnerileri(vt);
    const bs = (await rpc("puantaj:kadroOnerileri")) as typeof bm;
    expect(temiz(bs)).toEqual(temiz(bm));
    const kararlar = bm.map((o, i) => ({ personelId: o.personelId, donem: o.donem, karar: i % 2 === 0 ? "ONAY" as const : "RET" as const }));
    expect(kararlar.length).toBeGreaterThan(0);
    const mk = kadroOneriKararVer(vt, kararlar);
    const sk = await rpc("puantaj:kadroKarar", kararlar);
    expect(sk).toEqual(mk);
    await karsilastir("kadro kararı");
    const kk = (await sql("SELECT personel_id, donem, lokasyon_id, karar FROM kadro_oneri_karar ORDER BY personel_id, donem")).map((x) => ({ ...x, personel_id: Number(x.personel_id), lokasyon_id: Number(x.lokasyon_id) }));
    expect(kk).toEqual(sq("SELECT personel_id, donem, lokasyon_id, karar FROM kadro_oneri_karar ORDER BY personel_id, donem"));
  });

  it("EŞLEŞTİRME: elle eşleştirme ve aynı personeli ikinci siciline eşleştirme reddi iki tarafta aynı", async () => {
    const kid = Number((await sql("SELECT id FROM pdks_kisi WHERE sicil='7777'"))[0].id);
    const kid2 = Number((await sql("SELECT id FROM pdks_kisi WHERE sicil='9003'"))[0].id);
    pdksEslestir(vt, kid, p.P3!);
    await rpc("pdks:eslestir", kid, p.P3);
    await karsilastir("eşleştir");
    expect(() => pdksEslestir(vt, kid2, p.P3!)).toThrow(/zaten/);
    expect(await rpcHata("pdks:eslestir", kid2, p.P3)).toMatch(/zaten|eşleştir/i);
    await karsilastir("eşleştir reddi");
  });

  it("GERİ AL: son aktarımlar sondan başa silinir; ham basım, kart lokasyonu ve kadro geçmişi iki tarafta aynı geri döner", async () => {
    const ids = sq<{ id: number }>("SELECT id FROM pdks_aktarim WHERE firma_id = :f ORDER BY id DESC", { f: f1 }).map((x) => x.id);
    const idsS = (await sql("SELECT id FROM pdks_aktarim WHERE firma_id = $1 ORDER BY id DESC", [f1])).map((x) => Number(x.id));
    expect(idsS.length).toBe(ids.length);
    for (let i = 0; i < ids.length; i++) {
      pdksAktarimSil(vt, ids[i]!);
      await rpc("pdks:aktarimSil", idsS[i]);
      await karsilastir(`geri al ${i + 1}/${ids.length}`);
    }
  });
});
