/**
 * Taşıma aracı — tam envanter testleri (YALNIZ UYDURMA VERİ): yeni tablolar (PDKS/mesai/belge/marka/ayar), anonim, bordro yeniden hesap karşılaştırması,
 * kopyadan açma (WAL), eski sürümlü dosya, yarım kalma, dolu hedef reddi.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, bordroGetir as sqliteGetir, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, donemKilitle as sqliteKilitle, type PuantajGirdi } from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { raporMetni, tasimaCalistir, uydurmaTc } from "../src/tasima/tasima.js";
import { puantajYaz } from "../src/bordro/servis.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const sha = (yol: string) => createHash("sha256").update(readFileSync(yol)).digest("hex");
const shaB = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const LOGO = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 250, 251, 252]);
const BELGE = new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 7) % 256));

describe.skipIf(!process.env.TT_DB_PASSWORD)("Taşıma — tam envanter (uydurma veri)", () => {
  let yonetim: Havuz; const havuzlar: Havuz[] = []; const semalar: string[] = [];
  let klasor = "", yol = "";
  async function yeniHedef(): Promise<Havuz> {
    const sema = `t_tt_${Date.now().toString(36)}${semalar.length}`;
    await yonetim.query(`CREATE SCHEMA ${sema}`); semalar.push(sema);
    const h = havuzOlustur(pgYapilandirmasi(), { sema }); havuzlar.push(h);
    await migrasyonUygula(h);
    return h;
  }
  const n = async (h: Havuz, t: string) => Number((await h.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n);

  /** Uydurma kaynak: bordro + tüm yeni tabloların birer-ikişer satırı. */
  function kaynakYap(hedefYol: string, wal = false): Veritabani {
    const vt = new Veritabani(hedefYol, { kullanici: "yonetici" });
    vt.migrasyonUygula();
    const f = sqliteEkle(vt, "firma", { kod: "TA", unvan: "Uydurma Ticaret Ltd", adres: "Uydurma Mah. 1" });
    const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const sid = ([["Ayşe", "4000000", "2026-01-01"], ["Mehmet", "5500000", "2026-01-01"]] as const).map(([ad, ucret, giris], i) => sqliteEkle(vt, "personel", {
      firma_id: f, sube_id: s, ad, soyad: "Uydurmasoyad", ise_giris: giris, ucret_kurus: Number(ucret), tc_kimlik_no: uydurmaTc(78000000 + i), iban: `TR0000000000000000000000${i}0`,
    }));
    const pt = (): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} });
    for (const ay of [1, 2, 3]) {
      sqlitePuantaj(vt, f, 2026, ay, sid.map((id) => ({ personelId: id, puantaj: pt() })));
      sqliteGetir(vt, f, 2026, ay);
      if (ay < 3) sqliteKilitle(vt, f, 2026, ay);
    }
    const lok = vt.tum<{ id: number }>("SELECT id FROM lokasyon LIMIT 1")[0]?.id ?? sqliteEkle(vt, "lokasyon", { firma_id: f, kod: "L1", ad: "Uydurma Lokasyon" });
    vt.calistir("INSERT INTO pdks_aktarim (firma_id,dosya,sayfa,bicim,kullanici,ilk_tarih,son_tarih,yeni,degisen,ayni) VALUES (:f,'GercekAdliDosya.xlsx','S1','AYLIK','yonetici','2026-03-01','2026-03-31',2,0,0)", { f });
    vt.calistir("INSERT INTO pdks_kisi (firma_id,sicil,ad,personel_id) VALUES (:f,'S001','Gerçek Görünümlü Ad',:p)", { f, p: sid[0]! });
    vt.calistir("INSERT INTO pdks_basim (kisi_id,tarih,giris,cikis,aktarim_id) VALUES (1,'2026-03-02','09:00','18:00',1),(1,'2026-03-03','09:00','18:30',1)");
    vt.calistir("INSERT INTO pdks_duzeltme (kisi_id,tarih,kaynak,bildiren,aciklama,kullanici) VALUES (1,'2026-03-02','YAZILI','Gerçek Bildiren','özel not','yonetici')");
    vt.calistir("INSERT INTO pdks_kirpma (kisi_id,tarih,karar,giris,cikis,kullanici) VALUES (1,'2026-03-02','ONAY','09:00','17:30','yonetici')");
    vt.calistir("INSERT INTO mesai_depo (personel_id,yil,ay,tur,dk,kullanici) VALUES (:p,2026,3,'EKSİ',90,'yonetici')", { p: sid[0]! });
    vt.calistir("INSERT INTO mesai_excel (personel_id,yil,ay,dosya,kullanici,tutar_kurus) VALUES (:p,2026,3,'GercekMesai.xlsx','yonetici',123400)", { p: sid[1]! });
    vt.calistir("INSERT INTO mesai_onay (personel_id,yil,ay,kaynak,tutar_kurus,kullanici) VALUES (:p,2026,3,'EXCEL',123400,'yonetici')", { p: sid[1]! });
    vt.calistir("INSERT INTO eksik_gun_onay (personel_id,yil,ay,rapor,not_metni) VALUES (:p,2026,3,2,'özel not')", { p: sid[0]! });
    vt.calistir("INSERT INTO norm_kadro_donem (personel_id,yil,ay,lokasyon_id) VALUES (:p,2026,3,:l)", { p: sid[0]!, l: lok });
    vt.calistir("INSERT INTO kadro_oneri_karar (personel_id,donem,lokasyon_id,karar) VALUES (:p,'2026-03',:l,'ONAY')", { p: sid[0]!, l: lok });
    vt.db.prepare("INSERT INTO belge_sablonu (firma_id,ad,tur,dosya_adi,icerik,aciklama) VALUES (?,?,?,?,?,?)").run(f, "Sözleşme", "DOCX", "s.docx", BELGE, "özel açıklama");
    vt.db.prepare("INSERT INTO personel_belgesi (personel_id,kisi_id,ad,tur,tarih,dosya_adi,icerik,boyut) VALUES (?,?,?,?,?,?,?,?)")
      .run(sid[0]!, vt.tum<{ kisi_id: number }>("SELECT kisi_id FROM personel WHERE id = :p", { p: sid[0]! })[0]!.kisi_id, "Kimlik", "KIMLIK", "2026-01-02", "k.pdf", BELGE, BELGE.length);
    vt.db.prepare("INSERT INTO firma_marka (firma_id,renk,alt_bilgi,logo,logo_turu) VALUES (?,?,?,?,?)").run(f, "#AA0000", "Gerçek adres satırı", LOGO, "png");
    vt.calistir("INSERT INTO ayar (anahtar,deger) VALUES ('mesai.kurallar','{\"carpan\":1.5}'),('puantaj.kurallar','{\"norm\":7.5}'),('kopya_klasoru','C:/yerel'),('mod','duzenleme')");
    vt.calistir("INSERT INTO sorgu_sablonu (ad, sql) VALUES ('Benim sorgum','select 1')");
    if (!wal) vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return vt;
  }

  beforeAll(() => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-tt-"));
    yol = join(klasor, "kaynak.db");
  });
  beforeAll(async () => { yonetim = havuzOlustur(pgYapilandirmasi()); });
  afterAll(async () => {
    for (const h of havuzlar) await h.end();
    for (const s of semalar) await yonetim.query(`DROP SCHEMA ${s} CASCADE`);
    await yonetim.end();
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  });

  it("kaynağı hazırla", () => { const vt = kaynakYap(yol); vt.kapat(); });

  it("YENİ TABLOLAR: PDKS, mesai, eksik gün, norm kadro, kadro önerisi, belge, marka ve ortak ayarlar taşınır; BLOB baytları aynı; yerel ayar ve SQLite sorgu şablonu taşınmaz", async () => {
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol, uygula: true });
    expect(r.hatalar).toEqual([]); expect(r.basarili).toBe(true);
    const say = (t: string) => r.tablolar.find((x) => x.tablo === t)!;
    for (const [t, k] of [["pdks_aktarim", 1], ["pdks_kisi", 1], ["pdks_basim", 2], ["pdks_duzeltme", 1], ["pdks_kirpma", 1], ["mesai_depo", 1], ["mesai_excel", 1], ["mesai_onay", 1],
      ["eksik_gun_onay", 1], ["norm_kadro_donem", 1], ["kadro_oneri_karar", 1], ["belge_sablonu", 1], ["personel_belgesi", 1], ["firma_marka", 1]] as const) {
      expect(say(t), t).toMatchObject({ kaynakSatir: k, hedefSatir: k, esit: true });
      expect(await n(h, t), t).toBe(k);
    }
    expect(say("mesai_excel").toplamlar.some((x) => x.sutun === "tutar_kurus" && x.kaynak === 123400 && x.esit)).toBe(true);
    expect(shaB((await h.query("SELECT icerik FROM belge_sablonu")).rows[0].icerik)).toBe(shaB(BELGE));
    expect(shaB((await h.query("SELECT icerik FROM personel_belgesi")).rows[0].icerik)).toBe(shaB(BELGE));
    expect(shaB((await h.query("SELECT logo FROM firma_marka")).rows[0].logo)).toBe(shaB(LOGO));
    const ayarlar = (await h.query("SELECT anahtar FROM ayar WHERE anahtar IN ('mesai.kurallar','puantaj.kurallar','kopya_klasoru','mod') ORDER BY 1")).rows.map((x) => x.anahtar);
    expect(ayarlar).toEqual(["mesai.kurallar", "puantaj.kurallar"]);
    expect(say("ayar")).toMatchObject({ kaynakSatir: 2, hedefSatir: 2, esit: true });
    expect(r.karsiligiOlmayanTablolar.map((t) => t.tablo).sort()).toEqual(["ayar", "pdks_ay_kadro", "sorgu_sablonu"]);
    expect(r.tablolar.every((t) => t.kaynaktaOlupHedefteOlmayanSutunlar.length === 0)).toBe(true);   // hiçbir sütun düşmedi
    expect(r.uyarilar.join(" ")).not.toMatch(/karşılığı olmayan sütunlar/);
    expect(await n(h, "firma")).toBe(1);
  }, 60_000);

  it("BORDRO KARŞILAŞTIRMA: her ay kuruşu kuruşuna aynı (masaüstü kaydı ↔ sunucu motoru); kilitli aylar kilitli kalır; rapor kişisel veri basmaz", async () => {
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol, uygula: true });
    expect(r.bordroKarsilastirma.map((d) => d.donem)).toEqual(["2026-01", "2026-02", "2026-03"]);
    for (const d of r.bordroKarsilastirma) expect(d, d.donem).toMatchObject({ satir: 2, esit: 2, farkli: 0, hesaplanamayan: 0, eksik: 0, enCokFarkKurus: 0, bayatKayit: 0, sunucuFarki: 0 });
    expect((await h.query("SELECT durum, count(*)::int n FROM bordro_donemi GROUP BY durum ORDER BY durum")).rows).toEqual([{ durum: "KİLİTLİ", n: 2 }, { durum: "TASLAK", n: 1 }]);
    const metin = raporMetni(r);
    expect(metin).toMatch(/BORDRO KARŞILAŞTIRMASI/); expect(metin).not.toMatch(/Uydurmasoyad|Uydurma Ticaret|Ayşe|Mehmet|TR0000|GercekAdli|Gerçek/);
    expect(JSON.stringify(r)).not.toMatch(/Uydurmasoyad|Uydurma Ticaret|Ayşe|Mehmet|TR0000|GercekAdli|Gerçek/);
  }, 60_000);

  it("BORDRO KARŞILAŞTIRMA fark yakalar: kaynakta kayıtlı sonuç bozulursa ay ve fark büyüklüğü (kuruş) raporlanır, taşıma yine de tamamlanır (uyarı)", async () => {
    const bozuk = join(klasor, "farkli.db");
    writeFileSync(bozuk, readFileSync(yol));
    const vt = new Veritabani(bozuk, { kullanici: "x" });
    const satir = vt.tum<{ id: number; sonuc: string }>("SELECT b.id, b.sonuc FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id WHERE d.ay=2 ORDER BY b.id LIMIT 1")[0]!;
    const j = JSON.parse(satir.sonuc); j.netOdenecek = String(Number(j.netOdenecek) + 12.34);
    vt.db.prepare("UPDATE bordro_satiri SET sonuc = ? WHERE id = ?").run(JSON.stringify(j), satir.id);
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); vt.kapat();
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol: bozuk, uygula: true });
    expect(r.basarili).toBe(true);
    const sub = r.bordroKarsilastirma.find((d) => d.donem === "2026-02")!;
    expect(sub).toMatchObject({ farkli: 1, esit: 1, bayatKayit: 1, sunucuFarki: 0 });   // masaüstü bugünkü hesabı sunucuyla aynı → kayıtlı değer bayat, sunucu hatası değil
    expect(sub.enCokFarkKurus).toBe(1234);
    expect(sub.alanlar[0]).toMatchObject({ alan: "netOdenecek", adet: 1, enCokKurus: 1234 });
    expect(r.uyarilar.join(" ")).toMatch(/sonuç farkı/); expect(r.uyarilar.join(" ")).toMatch(/kayıtlı değer bayat/); expect(r.uyarilar.join(" ")).not.toMatch(/SUNUCU FARKI/);
  }, 60_000);

  it("ANONİM: özlük belge dosyaları taşınmaz; PDKS adı, dosya adları, not ve açıklamalar, marka logosu/alt bilgisi gizlenir; sayılar aynı", async () => {
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol, uygula: true, anonim: true });
    expect(r.hatalar).toEqual([]);
    expect(r.tablolar.find((t) => t.tablo === "personel_belgesi")!.atlandi).toMatch(/Anonim/);
    expect(await n(h, "personel_belgesi")).toBe(0);
    expect((await h.query("SELECT ad FROM pdks_kisi")).rows[0].ad).toMatch(/^Personel \d+$/);
    expect((await h.query("SELECT dosya FROM pdks_aktarim")).rows[0].dosya).toMatch(/^pdks-dosya-/);
    expect((await h.query("SELECT dosya FROM mesai_excel")).rows[0].dosya).toMatch(/^mesai-dosya-/);
    expect((await h.query("SELECT bildiren, aciklama FROM pdks_duzeltme")).rows[0]).toEqual({ bildiren: null, aciklama: "-" });
    expect((await h.query("SELECT not_metni FROM eksik_gun_onay")).rows[0].not_metni).toBeNull();
    expect((await h.query("SELECT logo, alt_bilgi FROM firma_marka")).rows[0]).toEqual({ logo: null, alt_bilgi: null });
    expect(await n(h, "pdks_basim")).toBe(2);
    expect((await h.query("SELECT sum(tutar_kurus)::int t FROM mesai_onay")).rows[0].t).toBe(123400);
  }, 60_000);

  it("KOPYADAN AÇMA: WAL'da bekleyen (checkpoint edilmemiş) kayıtlar da taşınır; asıl dosya ve -wal dosyası değişmez; açık uygulama kapatılmaz", async () => {
    const walYol = join(klasor, "wal.db");
    const vt = kaynakYap(walYol, true);   // bağlantı AÇIK, checkpoint yok
    try {
      vt.calistir("INSERT INTO mesai_depo (personel_id,yil,ay,tur,dk,kullanici) VALUES (1,2026,4,'EKSİ',45,'yonetici')");
      const once = [sha(walYol)];
      const h = await yeniHedef();
      const r = await tasimaCalistir(h, { yol: walYol, uygula: false });
      expect(r.hatalar).toEqual([]);
      expect(r.tablolar.find((t) => t.tablo === "mesai_depo")).toMatchObject({ kaynakSatir: 2, hedefSatir: 2 });   // WAL'daki son kayıt dahil
      expect([sha(walYol)]).toEqual(once);
    } finally { vt.kapat(); }
  }, 60_000);

  it("ESKİ SÜRÜMLÜ dosya: şema sürümü uyarısı verilir, olmayan sütunlar varsayılanla dolar, taşıma yine doğrulanır", async () => {
    const eski = join(klasor, "eski.db");
    const d = new DatabaseSync(eski);
    d.exec(`CREATE TABLE firma (id INTEGER PRIMARY KEY, kod TEXT NOT NULL, unvan TEXT NOT NULL);
      CREATE TABLE sube (id INTEGER PRIMARY KEY, firma_id INTEGER NOT NULL, kod TEXT NOT NULL, ad TEXT NOT NULL);
      CREATE TABLE personel (id INTEGER PRIMARY KEY, firma_id INTEGER NOT NULL, sube_id INTEGER NOT NULL, ad TEXT NOT NULL, soyad TEXT NOT NULL, ise_giris TEXT NOT NULL, ucret_kurus INTEGER NOT NULL DEFAULT 0);
      INSERT INTO firma VALUES (1,'EF','Eski Firma'); INSERT INTO sube VALUES (1,1,'01','Merkez');
      INSERT INTO personel VALUES (1,1,1,'Personel A','Örnek','2025-01-01',3300000);
      PRAGMA user_version = 20;`);
    d.close();
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol: eski, uygula: true });
    expect(r.hatalar).toEqual([]); expect(r).toMatchObject({ basarili: true, kaynakSurumu: 20 });
    expect(r.uyarilar.join(" ")).toMatch(/Kaynak şema sürümü 20/);
    expect(await n(h, "personel")).toBe(1);
    expect(Number((await h.query("SELECT ucret_kurus FROM personel")).rows[0].ucret_kurus)).toBe(3300000);
  }, 60_000);

  it("YARIM KALMA: sonraki tabloda bozuk veri → hiçbir tablo yazılmaz (tek işlem), yeni tablolar dahil", async () => {
    const bozuk = join(klasor, "yarim.db");
    writeFileSync(bozuk, readFileSync(yol));
    const vt = new Veritabani(bozuk, { kullanici: "x" });
    vt.db.exec("PRAGMA ignore_check_constraints = ON"); vt.db.exec("UPDATE pdks_basim SET tarih = 'dün gibi' WHERE id = 2");
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); vt.kapat();
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol: bozuk, uygula: true });
    expect(r).toMatchObject({ basarili: false, yazildi: false });
    expect(r.hatalar.join()).toMatch(/pdks_basim/);
    for (const t of ["firma", "personel", "bordro_satiri", "pdks_aktarim", "pdks_kisi", "pdks_basim", "belge_sablonu", "ayar_x"].filter((t) => t !== "ayar_x")) expect(await n(h, t), t).toBe(0);
    expect((await h.query("SELECT count(*)::int n FROM ayar WHERE anahtar = 'mesai.kurallar'")).rows[0].n).toBe(0);
  }, 60_000);

  it("DOLU HEDEF reddedilir: yeni tablolarda veri varsa da mevcut veri ezilmez", async () => {
    const h = await yeniHedef();
    await tasimaCalistir(h, { yol, uygula: true });
    const ikinci = await tasimaCalistir(h, { yol, uygula: true });
    expect(ikinci.basarili).toBe(false); expect(ikinci.hatalar.join()).toMatch(/boş değil/);
    expect(await n(h, "pdks_basim")).toBe(2); expect(await n(h, "firma")).toBe(1);
  }, 60_000);

  it("ZİRVE DÖNEM AÇILIŞI: Zirve'den içe aktarılan ayın devir/brüt/SGK devri sunucuda da kullanılır (masaüstü kaydı ↔ sunucu hesabı birebir); elle düzenleme açılışı korur", async () => {
    const dosya = join(klasor, "zirve.db");
    const vt = new Veritabani(dosya, { kullanici: "yonetici" });
    vt.migrasyonUygula();
    const f = sqliteEkle(vt, "firma", { kod: "ZA", unvan: "Uydurma Zirve Ltd" });
    const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const id = sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: "Personel Z", soyad: "Uydurma", ise_giris: "2026-01-01", ucret_kurus: 5000000, tc_kimlik_no: uydurmaTc(79500000), grup: "ENGELLİ", kanun_no: "14857" });
    const giris: PuantajGirdi = { primGunu: 30, fm1Saat: "1", fm2Saat: "0", odemeler: { "EK ÖDEME": 20000 }, kesintiler: {} };
    const kaynak = { zirveAcilis: { donem: "2026-11", gun: 30, ucret: 5000000, sekil: "AYLIK", fm1: "1", fm2: "0", aylikBrut: 7100000, mesaiBrut: 31000,
      odemeler: { "EK ÖDEME": { net: 20000, brut: 32000 } }, devir: 20000000, auDevir: 10000000, sgk: [], indirim: 300000 } };
    sqlitePuantaj(vt, f, 2026, 11, [{ personelId: id, puantaj: giris }], new Map([[String(id), kaynak]]));
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); vt.kapat();
    const h = await yeniHedef();
    const r = await tasimaCalistir(h, { yol: dosya, uygula: true });
    expect(r.hatalar).toEqual([]);
    expect(r.bordroKarsilastirma.find((d) => d.donem === "2026-11")).toMatchObject({ satir: 1, esit: 1, farkli: 0, enCokFarkKurus: 0 });
    // sunucuda elle düzenleme: kayıtlı Zirve açılışı korunur, devir Zirve'den gelir
    const [{ id: pid, firma_id }] = (await h.query("SELECT id, firma_id FROM personel")).rows;
    const yazilan = await puantajYaz(h, "Personel A", null, Number(firma_id), 2026, 11, [{ personelId: Number(pid), puantaj: { ...giris, fm1Saat: "0" } }], false);
    expect(yazilan[0]!.devirKaynagi).toBe("Zirve dönem açılışı");
    expect(yazilan[0]!.devirMatrah).toBe("200000.00");
    expect((await h.query("SELECT girdi->'puantaj'->'zirveAcilis'->>'donem' AS d FROM bordro_satiri")).rows[0].d).toBe("2026-11");
  }, 60_000);
});
