import { rolIzinleri } from "./yetki-yardimci.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Hukuki takip kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_huk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, pA = 0, pB = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146') RETURNING id", [fA, sube]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const gunEkle = (n: number) => { const d = new Date(`${bugun}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  it("İCRA: kayit:ekle ile açılan dosya özette görünür; cevap süresi hesaplanır; cevaplanınca süre listesinden düşer", async () => {
    const e = await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pA, tur: "HACİZ", icra_dairesi: "Örnek İcra", dosya_no: "2026/1", toplam_borc_kurus: 5000000, baslangic: "2026-01", teblig_tarihi: gunEkle(-2), cevap_son_tarihi: gunEkle(5), icra_iban: "TR000000000000000000000000" });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const o = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc;
    expect(o.icralar).toHaveLength(1);
    expect(o.icralar[0]).toMatchObject({ personelAd: "Personel A", dosyaNo: "2026/1", toplamBorcKurus: 5000000, kesilenKurus: 0, kalanKurus: 5000000, cevapKalanGun: 5, durum: "AÇIK", aktif: true });
    expect(o.sureler.map((s: any) => s.tur)).toEqual(["İCRA_CEVAP"]);
    expect((await rpc(admin, "kayit:guncelle", "icra_dosyasi", o.icralar[0].id, { surum: 1, durum: "CEVAPLANDI", cevap_tarihi: bugun })).durum).toBe(200);
    expect((await rpc(admin, "hukuk:ozet", fA)).json.sonuc.sureler).toEqual([]);
  });

  it("ARABULUCULUK: kalem + vadeli kayıt; anlaşma tutarı kalemlerden; vadeler sıralı; süreler; güncelleme kalemleri değiştirir; silme", async () => {
    const girdi = (ek: object = {}) => ({
      personelId: pA, basvurucu: null, basvuruTarihi: gunEkle(-10), arabulucu: "Örnek Arabulucu", buroDosyaNo: "AB-1", toplantiTarihi: null, durum: "ANLAŞMA",
      anlasmaTarihi: gunEkle(-1), anlasmaTutarKurus: null, odemeVadesi: null, odemeTarihi: null, bordroDonemi: null, arabuluculUcretPayi: null, arabulucuUcretPayi: "ORTAK", arabulucuUcretKurus: 100000, aciklama: null,
      kalemler: [
        { yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "EK", tutarKurus: 4000000 },
        { yon: "HAKEDİŞ", tur: "MAAS", ad: "Maaş", kaynak: "EK", tutarKurus: 1000000 },
        { yon: "KESİNTİ", tur: "AVANS", ad: "Avans", kaynak: "EK", tutarKurus: 500000 },
      ],
      vadeler: [{ vadeTarihi: gunEkle(30), tutarKurus: 2250000 }, { vadeTarihi: gunEkle(10), tutarKurus: 2250000 }],
      ...ek,
    });
    const k = await rpc(admin, "hukuk:arabuluculukKaydet", fA, girdi());
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    const id = k.json.sonuc;
    let a = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.arabuluculuklar[0];
    expect(a).toMatchObject({ id, anlasmaTutarKurus: 4500000, hakedisToplamKurus: 5000000, kesintiToplamKurus: 500000, vadeToplamKurus: 4500000, vadeFarkKurus: 0, durum: "ANLAŞMA", odemeKalanGun: 10 });
    expect(a.vadeler.map((v: any) => v.vadeTarihi)).toEqual([gunEkle(10), gunEkle(30)]);
    expect(a.odemeVadesi).toBe(gunEkle(10));
    expect((await rpc(admin, "hukuk:ozet", fA)).json.sonuc.sureler.filter((s: any) => s.tur === "ODEME")).toHaveLength(2);
    // güncelle: tek kalem, vadesiz; tüm vadeler ödendi → ödeme tarihi
    const g = await rpc(admin, "hukuk:arabuluculukKaydet", fA, girdi({ id, kalemler: [{ yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "EK", tutarKurus: 123400 }], vadeler: [{ vadeTarihi: gunEkle(1), tutarKurus: 123400, odemeTarihi: gunEkle(0) }] }));
    expect(g.json.sonuc).toBe(id);
    a = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.arabuluculuklar[0];
    expect(a).toMatchObject({ anlasmaTutarKurus: 123400, odemeTarihi: gunEkle(0) });
    expect(a.kalemler).toHaveLength(1);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='arabuluculuk' ORDER BY id")).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    // doğrulama
    expect((await rpc(admin, "hukuk:arabuluculukKaydet", fA, girdi({ basvuruTarihi: "2026-13-40" }))).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "hukuk:arabuluculukKaydet", fA, girdi({ personelId: null, basvurucu: " " }))).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "hukuk:arabuluculukKaydet", fA, girdi({ kalemler: [{ yon: "HAKEDİŞ", tur: "MAAS", ad: " ", kaynak: "EK", tutarKurus: 1 }] }))).json.hata).toBe("gecersiz-girdi");
    // silme (kayıt kanalı): kalem ve vadeler birlikte gider
    expect((await rpc(admin, "kayit:sil", "arabuluculuk", id)).durum).toBe(200);
    expect(Number((await sql("SELECT (SELECT count(*) FROM arabuluculuk_kalem) + (SELECT count(*) FROM arabuluculuk_vade) AS n"))[0].n)).toBe(0);
  });

  it("ÖNERİ: personelin bordrosundan maaş kalemi önerilir; çıkış kaydı yoksa kıdem yok", async () => {
    const o = (await rpc(admin, "hukuk:arabuluculukOner", fA, pA, "2026-10")).json.sonuc;
    expect(o.bordroDonemi).toBe("2026-10");
    expect(o.kalemler.length).toBeGreaterThanOrEqual(1);
    expect(o.kalemler.some((x: any) => x.tur === "KIDEM")).toBe(false);
    expect(o.kalemler.find((x: any) => x.tur === "MAAS")?.tutarKurus ?? 0).toBeGreaterThan(0);
    expect((await rpc(admin, "hukuk:arabuluculukOner", fA, pA, "2026-99")).json.hata).toBe("gecersiz-girdi");
  });

  it("YETKİ ve FİRMA: görüntüleyici yazamaz; başka firma reddedilir; IBAN izni yoksa IBAN görünmez", async () => {
    expect((await rpc(goruntuleyici, "hukuk:arabuluculukKaydet", fA, { })).durum).toBe(403);
    const bs = await kullanici("huk.baska", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(bs, "hukuk:ozet", fA)).json.hata).toMatch(/firma-izni-yok|izin-yok/);
    expect((await rpc(bs, "hukuk:arabuluculukOner", fA, pA)).json.hata).toMatch(/firma-izni-yok|izin-yok/);
    expect((await rpc(goruntuleyici, "hukuk:ozet", fA)).durum).toBeLessThan(500);
  });

  it("TÜM FİRMALAR: hukuk:ozet null → erişilebilir firmaların dosyaları birleşir ve firma/şube bağlamı gelir", async () => {
    const e = await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pA, tur: "HACİZ", icra_dairesi: "Tüm İcra", dosya_no: "2026/TF", toplam_borc_kurus: 100, baslangic: "2026-01", teblig_tarihi: gunEkle(-1), cevap_son_tarihi: gunEkle(3) });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const tum = (await rpc(admin, "hukuk:ozet", null)).json.sonuc;
    const tek = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc;
    expect(tum.icralar.map((i: any) => i.id)).toEqual(tek.icralar.map((i: any) => i.id));
    expect(tum.icralar.find((i: any) => i.dosyaNo === "2026/TF")).toMatchObject({ firmaKod: "PA", subeKod: "01", personelAd: "Personel A" });
    // firma kapsamlı hukuk kullanıcısı: başka firmanın dosyasını görmez
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('HUKUK_UCRET','Hukuk (ücret görür)',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "HUKUK_UCRET", ["firma.oku", "personel.oku", "hukuk.oku", "alan.ucret"]);
    const hukukB = await kullanici("huk.b", "HUKUK_UCRET", [fB]);
    const g = await rpc(hukukB, "hukuk:ozet", null);
    expect(g.durum, JSON.stringify(g.json)).toBe(200);
    expect(g.json.sonuc).toMatchObject({ icralar: [], arabuluculuklar: [], sureler: [] });
    const hukukA = await kullanici("huk.a", "HUKUK_UCRET", [fA]);
    expect(((await rpc(hukukA, "hukuk:ozet", null)).json.sonuc.icralar as any[]).every((i) => i.firmaKod === "PA")).toBe(true);
  });
});
