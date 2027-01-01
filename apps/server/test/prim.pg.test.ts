/**
 * Prim Modülü (migration 0029) uçtan uca: dosya aktarımı (tekrar yükleme, eşleşmeyen satır, ay uyuşmazlığı), kadro, elle değişiklik ve sebep, parametre dönemi,
 * gönderim öncesi kontrol, bordro onayı, sayım borcunun onayda düşüp geri almada dönmesi, yeni sürüm, yetki. Kişi, mağaza ve tutarlar UYDURMADIR.
 */
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, islem, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { PrimAyi } from "@bordro/db/tipler";
import { PRIM_BASLANGIC } from "@bordro/motor";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { dosyaYaz, type PrimDosyasi } from "../src/prim/aktar.js";
import { ayGorevleriniCoz, gorevBul } from "../src/prim/servis.js";
import { gecmiseYaz } from "../src/satis/gecmis.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471", KALEM = "TEŞVİK PRİMİ", tl = (n: number) => n * 100;

describe("gorevBul", () => {
  it("unvandan görev; merkez deposu ve müdür yardımcısı prim görevi sayılmaz", () => {
    expect([gorevBul("Mağaza Müdürü", true), gorevBul("SATIŞ DANIŞMANI", true), gorevBul("Kasiyer", true), gorevBul("Depo Sorumlusu", true), gorevBul("Depo Personeli", false), gorevBul("Bölge Müdürü", false), gorevBul("Mağaza Müdür Yardımcısı", true), gorevBul("Alan Müdürü", false), gorevBul("Muhasebe Müdürü", false)])
      .toEqual(["MUDUR", "SATIS", "KASA", "DEPO", "DIGER", "BOLGE", "DIGER", "DIGER", "DIGER"]);
  });
});

describe("ayGorevleriniCoz", () => {
  it("primRolu metin tahmininin önüne geçer; ay ortası görev değişiminde prim gününü böler", () => {
    const tek = ayGorevleriniCoz(2026, 11, 30, true, { unvan: "Mağaza Müdür Yardımcısı", primRolu: "MUDUR" }, []);
    expect(tek).toEqual([{ gorev: "MUDUR", unvan: "Mağaza Müdür Yardımcısı", primGunu: 30 }]);

    const bolunmus = ayGorevleriniCoz(
      2026, 11, 30, true,
      { unvan: "Mağaza Müdürü", primRolu: "MUDUR" },
      [
        { tarih: "2026-01-01", tur: "GÖREV", orgGorevId: 1, orgGorevAd: "Satış Temsilcisi", primRolu: "SATIS", yeniDeger: "Satış Temsilcisi" },
        { tarih: "2026-11-16", tur: "GÖREV", orgGorevId: 2, orgGorevAd: "Mağaza Müdürü", primRolu: "MUDUR", yeniDeger: "Mağaza Müdürü" },
      ],
    );
    expect(bolunmus).toEqual([
      { gorev: "SATIS", unvan: "Satış Temsilcisi", primGunu: 15 },
      { gorev: "MUDUR", unvan: "Mağaza Müdürü", primGunu: 15 },
    ]);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("prim (uçtan uca)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", tekFirma = "";
  const sema = `t_prm_${Date.now().toString(36)}`;
  let firma = 0;
  const p: Record<string, number> = {};
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, admin, { a });
  const sql = async (q: string, pr: unknown[] = []) => (await havuz.query(q, pr)).rows;
  const ay = async (a = 11, yil = 2026): Promise<PrimAyi> => { const r = await rpc("prim:ay", yil, a); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc; };
  const kisi = async (ad: string, a = 11, yil = 2026) => (await ay(a, yil)).kisiler.find((k) => k.personelId === p[ad])!;
  const kontrol = (a: PrimAyi, kod: string) => a.ozet.kontroller.find((k) => k.kod === kod)!.adet;
  const aktar = (d: Partial<PrimDosyasi>, a = 11) => islem(havuz, (q) => dosyaYaz(q, 2026, a, { okunan: [], taninmayan: [], ...d }, "prim.xlsx", { kullanici: "test", ip: null }));
  const kalem = async (ad: string) => (await rpc("bordro:getir", firma, 2026, 11)).json.sonuc.satirlar.find((s: any) => s.personelId === p[ad])!.puantaj.odemeler[KALEM] ?? 0;
  const oneriler = async (durum: string) => (await rpc("oneri:liste", firma, 2026, 11)).json.sonuc.filter((o: any) => o.durum === durum);
  const borc = async (ad: string) => (await rpc("prim:sayim")).json.sonuc.bakiyeler.find((b: any) => b.personelId === p[ad])?.bakiyeKurus;

  const satis = (sicil: string, ad: string, magaza: string, net: number, iade = 0) => ({ sicil, ad, magaza, satisKurus: tl(net + iade), iadeKurus: tl(iade), netKurus: tl(net) });
  const DOSYA: Partial<PrimDosyasi> = {
    magazaKotalari: [{ kod: "M1", ad: "Mağaza 1 Satış", adlar: ["Mağaza 1"], belgeOrt: "1.8875", kotaKurus: tl(6_000_000) }, { kod: "M2", ad: "Mağaza 2", adlar: [], belgeOrt: "1.70", kotaKurus: tl(4_000_000) }],
    bolgeler: [{ bolge: "PERSONEL R Örnek", magaza: "Mağaza 1", ciroKurus: 0, kotaKurus: tl(6_000_000) }, { bolge: "PERSONEL R Örnek", magaza: "Mağaza 2", ciroKurus: 0, kotaKurus: tl(4_000_000) }],
    satisMagazalari: [{ ad: "Mağaza 1 Satış", kod: "M1", ciroKurus: tl(6_240_000) }, { ad: "Mağaza 2", kod: "M2", ciroKurus: tl(2_880_000) }, { ad: "Çadır Noktası", kod: "C1", ciroKurus: tl(140_000) }],
    satislar: [satis("1002", "Personel B", "Mağaza 1 Satış", 2_110_000, 96_000), satis("1002", "Personel B", "Mağaza 2", -20_000, 20_000), satis("1002", "Personel B", "Çadır Noktası", 140_000), satis("KASA1", "Genel", "Mağaza 2", 10_000)],
    kotalar: [{ sicil: "1002", ad: "Personel B", magaza: "Mağaza 1", kotaKurus: tl(2_000_000) }],
    satisOzeti: { satir: 10, okunamayan: 0, aylar: { "2026-11": 10 }, tipler: {} },
    sayim: [{ sicil: "1004", ad: "Personel D", borcKurus: tl(2_350) }],
  };

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci: { cagir: async () => ({}), durdur: () => undefined } as never });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    firma = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [firma]))[0].id;
    const lok = async (kod: string, ad: string) => (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,$2,$3,'MAĞAZA') RETURNING id", [firma, kod, ad]))[0].id as number;
    const l1 = await lok("M1", "Mağaza 1"), l2 = await lok("X2", "Mağaza 2");
    const ekle = async (ad: string, sicil: string, gorev: string, l: number | null, ucret: number, cikis: string | null = null) =>
      (p[ad] = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,$4,'Örnek','2025-01-05',$5,$6,$7,$8) RETURNING id", [firma, sube, l, `Personel ${ad}`, cikis, tl(ucret), sicil, gorev]))[0].id);
    await ekle("A", "1001", "Mağaza Müdürü", l1, 40_000);
    await ekle("B", "1002", "Satış Temsilcisi", l1, 30_000);
    await ekle("D", "1004", "Kasa Sorumlusu", l1, 30_000);
    await ekle("R", "1010", "Bölge Müdürü", null, 50_000);
    await ekle("X", "1020", "Satış Temsilcisi", l2, 30_000, "2026-09-30");
    await ekle("O", "1030", "Muhasebe Uzmanı", null, 30_000);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const gir = async (ad: string, eski: string) => {
      const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: eski });
      await http("POST", "/api/ben/parola", g.json.belirtec, { eski, yeni: PAROLA });
      return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
    };
    admin = await gir("admin", ilk!.parola);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "prm.tek", adSoyad: "prm", rol: "HAZIR_MUDUR", firmalar: [firma], tumFirmalar: false });
    tekFirma = await gir("prm.tek", o.json.geciciParola);
    expect((await http("POST", "/api/kilit", admin, { firmaId: firma, yil: 2026, ay: 11 })).durum).toBeLessThan(300);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("dosya: mağazalar ad/kod ile tekleşir, lokasyona bağlanır; tekrar yükleme çoğaltmaz; başka ayın dosyası reddedilir", async () => {
    const r = await aktar(DOSYA);
    expect(r.sayfalar.map((s) => [s.baslik.split(" ")[0], s.yeni])).toEqual([["Mağazalar", 3], ["Satış", 4], ["Kişisel", 1], ["Sayım", 1]]);
    const i = await aktar(DOSYA);
    expect(i.sayfalar.map((s) => [s.yeni, s.degisen, s.silinen])).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    const a = await ay();
    expect(a.magazalar.map((m) => [m.ad, m.tur, m.yuzde, m.belge, m.lokasyonId !== null]).sort()).toEqual([["Mağaza 1 Satış", "NORMAL", "1.04", "1.88", true], ["Mağaza 2", "NORMAL", "0.72", "1.7", true], ["Çadır Noktası", "CADIR", "0", null, false]]);
    await expect(aktar({ ...DOSYA, satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2026-10": 9 }, tipler: {} } })).rejects.toMatchObject({ kod: "ay-uyusmuyor" });
    expect(await borc("D")).toBe(tl(2_350));
  });
  it("eski aktarımda mağaza sanılan bölge özeti satırı, dosya yeniden alınınca silinir; kota iki kat kalmaz", async () => {
    const toplam = async () => (await ay()).magazalar.reduce((t, m) => t + m.kotaKurus, 0);
    const once = await toplam(), ozet = "SATIŞ - KOTA BAŞARI";
    await sql("INSERT INTO prim_magaza (calisma_id, ad, bolge, kota_kurus) SELECT id, $1, '2', $2 FROM prim_calisma WHERE yil = 2026 AND ay = 11", [ozet, once]);
    expect(await toplam()).toBe(once * 2);
    await aktar({ ...DOSYA, bolgeOzetleri: [ozet] });
    expect(await toplam()).toBe(once);
  });

  it("kadro bordrodan gelir; kurallar kişi toplamında birleşir", async () => {
    const r = await rpc("prim:kadroYenile", 2026, 11);
    expect(r.json.sonuc, JSON.stringify(r.json)).toEqual({ kisi: 5, korunan: 0, lokasyonGrupId: null });
    expect((await kisi("A")).sonuc.netKurus).toBe(tl(45_000));                              // 40.000 × 1 + belge 5.000
    const b = await kisi("B");
    expect(b.sonuc.satirlar.map((s) => [s.tur, s.kurus])).toEqual([["SATIS", tl(47_475)], ["CADIR", tl(2_800)]]);
    expect([b.iadeKendiKurus, b.iadeBaskaKurus]).toEqual([tl(96_000), tl(20_000)]);
    // Sayım kesintisi her ay seçilir: seçilmeden kesilmez ve borçlu varken gönderilemez
    const secimsiz = await ay();
    expect([secimsiz.ozet.sayimKesintisi, kontrol(secimsiz, "sayim-secimi"), (await kisi("D")).sonuc.sayimKurus]).toEqual([null, 1, 0]);
    expect((await rpc("prim:gonder", 2026, 11)).json.hata).toBe("eksik-veri");
    expect((await rpc("prim:sayimSecimi", 2026, 11, true)).durum).toBe(200);
    expect(kontrol(await ay(), "sayim-secimi")).toBe(0);
    expect((await kisi("D")).sonuc).toMatchObject({ toplamKurus: tl(7_500), sayimKurus: tl(500), netKurus: tl(7_000) });
    // Bölge: 9.120.000 / 10.000.000 = %91,2 → 0,60 × 50.000 + 4.000 fark + 1 mağaza × 1.000 (ortalama 1,79: sabit yok)
    expect((await kisi("R")).sonuc.netKurus).toBe(tl(35_000));
    expect((await ay()).digerKisiler.map((k) => k.id)).toEqual([p.O]);
  });
  it("eşleşmeyen satır gönderimi durdurur; eşleştirme sonraki yüklemede korunur, yok sayılabilir", async () => {
    let a = await ay();
    expect(a.eslesmeyenler).toMatchObject([{ tur: "satis", sicil: "KASA1", kisiYok: true, magazaYok: false }]);
    expect((await rpc("prim:gonder", 2026, 11)).json.hata).toBe("eksik-veri");
    expect((await rpc("prim:eslestir", 2026, 11, "satis", a.eslesmeyenler[0]!.id, { yoksay: true })).durum).toBe(200);
    await aktar(DOSYA);
    a = await ay();
    expect([a.eslesmeyenler.length, a.yoksayilan]).toEqual([0, 1]);
    await rpc("prim:yoksaymayiKaldir", 2026, 11);
    await rpc("prim:eslestir", 2026, 11, "satis", (await ay()).eslesmeyenler[0]!.id, { personelId: p.X });
    a = await ay();
    expect(kontrol(a, "bordroda-yok")).toBe(1);                                              // eylülde ayrılmış; rotasyon 100 TL
    await rpc("prim:eslestir", 2026, 11, "satis", (await sql("SELECT id FROM prim_satis WHERE sicil = 'KASA1'"))[0].id, { yoksay: true });
    expect(kontrol(await ay(), "bordroda-yok")).toBe(0);
    await aktar({ online: [{ sicil: "1004", ad: "Personel D", magaza: "Mağaza 1", urun: 264, kusurlu: 1, tutarKurus: null }] });
    expect((await kisi("D")).sonuc.netKurus).toBe(tl(12_180));                               // şartname testi 8
    expect((await kisi("B")).sonuc.netKurus).toBe(tl(50_275));                               // yalnız online yüklemek satışı silmez
  });
  it("elle değişiklik: kural saklanır, sebep zorunlu, boşaltınca kural döner, sınırlar", async () => {
    const yaz = (ad: string, h: string, d: string | null, m = 0) => rpc("prim:hucre", 2026, 11, p[ad], h, m, d);
    const r = (await yaz("A", "mud", "0.5")).json.sonuc;
    expect(r.kisi.sonuc.hucreler.mud).toEqual({ kural: "1", deger: "0.5", elle: true });
    expect(r.ozet.kontroller.find((k: any) => k.kod === "sebep").adet).toBe(1);
    expect((await rpc("prim:gonder", 2026, 11)).json.hata).toBe("eksik-veri");
    expect((await rpc("prim:sebep", 2026, 11, p.A, "Müdür aynı zamanda satış yaptı")).json.sonuc.kisi.degisiklikler[0]).toMatchObject({ hucre: "mud", kural: "1", verilen: "0.5", kuralDegisti: false, kaydeden: "admin" });
    expect((await yaz("A", "mud", null)).json.sonuc.kisi.degisiklikler).toEqual([]);
    expect((await yaz("A", "mud", "1.00")).json.sonuc.kisi.degisiklikler).toEqual([]);       // kurala eşit değer değişiklik sayılmaz
    expect((await yaz("A", "mud", "-1")).durum).toBe(422);
    expect((await yaz("A", "ek", String(tl(-50_000)))).json.hata).toBe("prim-eksi");
    expect((await yaz("D", "say", String(tl(3_000)))).json.hata).toBe("sayim-siniri");
    expect((await yaz("A", "sat", "1")).durum).toBe(422);                                     // satışı yok
    const cadir = (await ay()).magazalar.find((m) => m.tur === "CADIR")!.id;
    expect((await yaz("B", "yuz", "1.5", cadir)).json.sonuc.kisi.sonuc.satirlar[1]).toMatchObject({ tur: "CADIR", kuralKurus: tl(2_800), kurus: tl(2_100) });
    expect((await kisi("B")).degisiklikler[0]).toMatchObject({ hucre: "yuz", kural: "2" });
    await yaz("B", "yuz", null, cadir);
    expect((await kisi("B")).sonuc.netKurus).toBe(tl(50_275));
  });
  it("mağaza yüzdesi elle: mağazada sebepli, bölgeye yansımaz, dosya yeniden alınınca korunur; kişide yalnız ona", async () => {
    const m = (await ay()).magazalar.find((x) => x.ad === "Mağaza 1 Satış")!, bolge = (await kisi("R")).sonuc.netKurus;
    const girdi = (elleYuzde: string | null, elleYuzdeSebep: string) => ({ id: m.id, ad: m.ad, bolge: m.bolge, tur: m.tur, ciroKurus: m.ciroKurus, kotaKurus: m.kotaKurus, urunAdedi: m.urunAdedi, faturaAdedi: m.faturaAdedi, belgeOrt: m.belgeOrt, kotasizTablo: m.kotasizTablo, lokasyonId: m.lokasyonId, elleYuzde, elleYuzdeSebep });
    expect((await rpc("prim:magaza", 2026, 11, girdi("1.1", ""))).json.hata).toBe("sebep-gerekli");
    expect((await rpc("prim:magaza", 2026, 11, girdi("1.1", "Tadilat"))).durum).toBe(200);
    await sql("INSERT INTO prim_magaza (calisma_id, ad, kota_kurus) SELECT id, 'GENEL TOPLAM', $1 FROM prim_calisma WHERE yil = 2026 AND ay = 11", [tl(10_000_000)]);
    await aktar({ magazaKotalari: DOSYA.magazaKotalari });
    expect((await ay()).magazalar.map((m) => m.ad)).not.toContain("GENEL TOPLAM");
    expect((await ay()).magazalar.find((x) => x.id === m.id)).toMatchObject({ yuzde: "1.1", kuralYuzde: "1.04", elleYuzdeSebep: "Tadilat", elleYuzdeKaydeden: "admin" });
    expect([(await kisi("A")).sonuc.netKurus, (await kisi("R")).sonuc.netKurus]).toEqual([tl(65_000), bolge]);      // 40.000 × 1,5 + belge 5.000
    const r = (await rpc("prim:hucre", 2026, 11, p.A, "myz", m.id, "0.93")).json.sonuc.kisi;
    expect([r.sonuc.netKurus, r.degisiklikler[0].kural, r.degisiklikler[0].hucre]).toEqual([tl(29_000), "1.1", "myz"]);
    expect((await rpc("prim:hucre", 2026, 11, p.A, "myz", 0, "1")).durum).toBe(422);
    expect((await rpc("prim:hucre", 2026, 11, p.R, "myz", m.id, "1")).durum).toBe(422);
    await rpc("prim:hucre", 2026, 11, p.A, "myz", m.id, null);
    await rpc("prim:magaza", 2026, 11, girdi(null, "x"));
    expect((await kisi("A")).sonuc.netKurus).toBe(tl(45_000));
  });
  it("kişisel kota elle: satır ve başarı yeniden hesaplanır, dosya yeniden alınınca korunur, boşaltınca dosyadaki kota döner", async () => {
    const l = (await ay()).magazalar, m1 = l.find((x) => x.ad === "Mağaza 1 Satış")!.id, m2 = l.find((x) => x.ad === "Mağaza 2")!.id;
    const kot = async (ad: string, m: number, d: string | null) => rpc("prim:hucre", 2026, 11, p[ad], "kot", m, d);
    const once = await kisi("B");
    expect(once.magazalar.find((x) => x.magazaId === m1)).toEqual({ magazaId: m1, satisKurus: tl(2_206_000), iadeKurus: tl(96_000), netKurus: tl(2_110_000), kotaKurus: tl(2_000_000), dosyaKotaKurus: tl(2_000_000), yuzde: "1.06" });
    const r = (await kot("B", m1, String(tl(4_000_000)))).json.sonuc.kisi;
    expect(r.magazalar.find((x: any) => x.magazaId === m1)).toMatchObject({ kotaKurus: tl(4_000_000), dosyaKotaKurus: tl(2_000_000), yuzde: "0.53" });
    expect(r.degisiklikler).toMatchObject([{ hucre: "kot", magazaId: m1, kural: String(tl(2_000_000)), sebep: "" }]);
    expect([r.sonuc.netKurus < once.sonuc.netKurus, r.sonuc.kuralToplamKurus, r.sonuc.satirlar[0].kuralKurus]).toEqual([true, once.sonuc.toplamKurus, tl(47_475)]);
    expect((await rpc("prim:gonder", 2026, 11)).json.hata).toBe("eksik-veri");                // sebepsiz gönderilmez
    await aktar(DOSYA);
    expect((await kisi("B")).kotaKurus).toBe(tl(4_000_000));
    await aktar({ kotalar: [{ ...DOSYA.kotalar![0]!, kotaKurus: tl(2_100_000) }] });
    expect((await kisi("B")).degisiklikler[0]).toMatchObject({ kuralDegisti: true });
    await aktar({ kotalar: DOSYA.kotalar });
    // Dosyada kotası ve satışı olmayan kişiye de verilebilir
    expect((await kot("D", m1, String(tl(500_000)))).json.sonuc.kisi.magazalar).toMatchObject([{ magazaId: m1, netKurus: 0, kotaKurus: tl(500_000), dosyaKotaKurus: 0, yuzde: "0" }]);
    expect((await kot("D", 0, "100")).durum).toBe(422);
    expect((await kot("D", 999_999, "100")).durum).toBe(422);
    expect((await kot("D", m2, "-100")).durum).toBe(422);
    expect((await kot("D", m1, "0")).json.sonuc.kisi.degisiklikler).toEqual([]);
    const son = (await kot("B", m1, null)).json.sonuc.kisi;
    expect([son.degisiklikler, son.sonuc.netKurus, son.kotaKurus]).toEqual([[], once.sonuc.netKurus, tl(2_000_000)]);
  });
  it("iki mağazada müdür: çarpan hücreden değil mağaza satırından değişir", async () => {
    const m1 = "Mağaza 1 Satış", m2 = "Mağaza 2", l = (await ay()).magazalar, id = (ad: string) => l.find((x) => x.ad === ad)!.id;
    const g = (magazaId: number) => ({ gorev: "MUDUR", magazaId, bolge: null, ucretKurus: tl(40_000), primGunu: 15 });
    expect((await rpc("prim:gorev", 2026, 11, p.A, [g(id(m1)), g(id(m2))])).json.sonuc.kisi.sonuc.hucreler.mud.coklu).toBe(true);
    expect((await rpc("prim:hucre", 2026, 11, p.A, "mud", 0, "2")).json.hata).toBe("satir-secin");
    const r = (await rpc("prim:hucre", 2026, 11, p.A, "mud", id(m2), "2")).json.sonuc.kisi;
    expect(r.sonuc.satirlar.filter((s: any) => s.tur === "MUDUR").map((s: any) => s.kurus)).toEqual([tl(20_000), tl(40_000)]);
    await rpc("prim:hucre", 2026, 11, p.A, "mud", id(m2), null);
    expect((await rpc("prim:gorev", 2026, 11, p.A, null)).json.sonuc.kisi.sonuc.netKurus).toBe(tl(45_000));
  });
  it("görev elle yazılır, kadro yenilenince korunur", async () => {
    const m = (await ay()).magazalar.find((x) => x.ad === "Mağaza 1 Satış")!.id;
    const r = await rpc("prim:gorev", 2026, 11, p.A, [{ gorev: "MUDUR", magazaId: m, bolge: null, ucretKurus: tl(40_000), primGunu: 15 }]);
    expect(r.json.sonuc.kisi.sonuc.netKurus).toBe(tl(25_000));
    expect((await rpc("prim:kadroYenile", 2026, 11)).json.sonuc.korunan).toBe(1);
    expect((await kisi("A")).sonuc.netKurus).toBe(tl(25_000));
    expect((await rpc("prim:gorev", 2026, 11, p.A, null)).json.sonuc.kisi.sonuc.netKurus).toBe(tl(45_000));
  });
  it("gönderim → bordro onayı: tek tutar yazılır, sayım borcu onayda düşer, geri alınınca döner", async () => {
    const g = (await rpc("prim:gonder", 2026, 11)).json.sonuc;
    expect(g, JSON.stringify(g)).toMatchObject({ surum: 1, gonderilen: 4, toplamKurus: tl(45_000 + 50_275 + 12_180 + 35_000) });
    expect((await rpc("prim:gonder", 2026, 11)).durum).toBe(409);
    expect([await kalem("D"), await borc("D")]).toEqual([0, tl(2_350)]);
    const idler = (await oneriler("onerildi")).map((o: any) => o.id);
    expect((await rpc("oneri:onayla", firma, 2026, 11, idler)).json.sonuc.onaylanan).toBe(4);
    expect([await kalem("D"), await kalem("B"), await borc("D")]).toEqual([tl(12_180), tl(50_275), tl(1_850)]);
    expect((await kisi("D")).sonuc.netKurus).toBe(tl(12_180));                               // kendi kesintisi hesabı değiştirmez
    const d = (await oneriler("onaylandi")).find((o: any) => o.personelId === p.D);
    expect((await rpc("oneri:geriAl", firma, 2026, 11, [d.id])).json.sonuc.geriAlinan).toBe(1);
    expect([await kalem("D"), await borc("D"), await kalem("B")]).toEqual([0, tl(2_350), tl(50_275)]);
  });
  it("yeni sürüm: yalnız değişen kişi önerilir; onayda eskisinin yerine geçer, borç bir kez düşer", async () => {
    await rpc("prim:hucre", 2026, 11, p.B, "ek", 0, String(tl(1_000)));
    await rpc("prim:sebep", 2026, 11, p.B, "Vitrin yarışması");
    expect((await ay()).ozet.durum).toBe("TASLAK");
    expect((await rpc("prim:gonder", 2026, 11)).json.sonuc).toMatchObject({ surum: 2, gonderilen: 2, degismeyen: 2 });
    expect((await rpc("oneri:onayla", firma, 2026, 11, (await oneriler("onerildi")).map((o: any) => o.id))).json.sonuc).toMatchObject({ onaylanan: 2, cakisan: [] });
    expect([await kalem("B"), await kalem("D"), await borc("D")]).toEqual([tl(51_275), tl(12_180), tl(1_850)]);
  });
  it("sayım kesintisi ay için kapatılabilir; geri çekilen öneri bordroya işlenmez", async () => {
    await rpc("prim:sayimSecimi", 2026, 11, false);
    expect((await kisi("D")).sonuc.netKurus).toBe(tl(12_680));
    expect((await rpc("prim:gonder", 2026, 11)).json.sonuc.gonderilen).toBe(1);
    expect((await rpc("prim:geriCek", 2026, 11)).json.sonuc).toBe(1);
    expect([await kalem("D"), (await oneriler("onerildi")).length]).toEqual([tl(12_180), 0]);
    await rpc("prim:sayimSecimi", 2026, 11, true);
  });
  it("reddedilen öneri, çalışma değişmeden yeniden gönderilebilir; bekleyen varken ikinci gönderim olmaz", async () => {
    expect((await rpc("prim:hucre", 2026, 11, p.B, "ek", 0, String(tl(2_000)))).durum).toBe(200);
    expect((await rpc("prim:gonder", 2026, 11)).json.sonuc.gonderilen).toBe(1);
    expect((await rpc("prim:gonder", 2026, 11)).json.hata).toBe("gonderildi");
    const red = async () => rpc("oneri:reddet", firma, 2026, 11, (await oneriler("onerildi")).map((o: any) => o.id), "Tutar yanlış");
    expect((await red()).durum).toBe(200);
    expect((await ay()).ozet.oneri).toMatchObject({ bekleyen: 0, reddedilen: 1 });
    expect((await rpc("prim:gonder", 2026, 11)).json.sonuc.gonderilen).toBe(1);
    await red();
    await rpc("prim:hucre", 2026, 11, p.B, "ek", 0, String(tl(1_000)));
  });
  it("parametre: ödenmiş ayın değeri değişmez; Aralık'tan başlayan yeni dönem Kasım'ı etkilemez", async () => {
    const yeni = structuredClone(PRIM_BASLANGIC);
    yeni.basamaklar.find((b) => b.esik === "1")!.kasaKurus = tl(9_000);
    expect((await rpc("prim:parametreler")).json.sonuc).toMatchObject([{ gecerlilik: "2026-08", surum: 0, kilitli: true }]);
    expect((await rpc("prim:parametreKaydet", "2026-08", yeni, 0)).json.hata).toBe("donem-odendi");
    expect((await rpc("prim:parametreKaydet", "2026-08", PRIM_BASLANGIC, 0)).durum).toBe(200);  // aynı değerler engellenmez
    await aktar({ ...DOSYA, satisOzeti: undefined, sayim: [] }, 12);
    await rpc("prim:kadroYenile", 2026, 12);
    expect((await kisi("D", 12)).sonuc.toplamKurus).toBe(tl(7_500));
    expect((await rpc("prim:parametreKaydet", "2026-12", yeni, 0)).json.sonuc.etkilenen).toEqual(["2026-12"]);
    expect([(await kisi("D", 12)).sonuc.toplamKurus, (await kisi("D")).sonuc.toplamKurus]).toEqual([tl(9_000), tl(12_680)]);
    expect((await rpc("prim:parametreKaydet", "2026-12", yeni, 0)).json.hata).toBe("surum-cakismasi");
    yeni.bolge[3]!.esik = "0.1";
    expect((await rpc("prim:parametreKaydet", "2026-12", yeni, 1)).durum).toBe(422);
  });
  it("simülasyon (prim:onizle): yeni değerlerle hesaplar, hiçbir kaydı değiştirmez, geçersiz değeri reddeder", async () => {
    const once = await ay(), paramOnce = (await rpc("prim:parametreler")).json.sonuc;
    const sayac = async () => (await sql("SELECT (SELECT count(*) FROM prim_parametre) AS a, (SELECT count(*) FROM prim_degisiklik) AS b, (SELECT count(*) FROM modul_onerisi) AS c, (SELECT count(*) FROM denetim_izi) AS d")).map((r: any) => [r.a, r.b, r.c, r.d].join());
    const oncekiSayac = await sayac();
    const yeni = structuredClone(once.parametre);
    for (const b of yeni.basamaklar) b.satis = String(Number(b.satis) * 2);
    const r = await rpc("prim:onizle", 2026, 11, yeni);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.toplamKurus).not.toBe(once.ozet.toplamKurus);
    expect(r.json.sonuc.kisiler.length).toBe(once.kisiler.length);
    // aynı değerlerle önizleme mevcut hesapla aynıdır
    expect((await rpc("prim:onizle", 2026, 11, once.parametre)).json.sonuc.toplamKurus).toBe(once.ozet.toplamKurus);
    // hiçbir şey yazılmadı: ay, parametre dönemleri ve sayaçlar aynı
    expect((await ay()).ozet.toplamKurus).toBe(once.ozet.toplamKurus);
    expect((await rpc("prim:parametreler")).json.sonuc).toEqual(paramOnce);
    expect(await sayac()).toEqual(oncekiSayac);
    // kota denemesi: kotalar bütün mağazalarda %50 düşer, Mağaza 2 ayrı değerle aynı kalır
    const m1 = once.magazalar.find((m) => m.ad.startsWith("Mağaza 1"))!, m2 = once.magazalar.find((m) => m.ad === "Mağaza 2")!, b0 = once.kisiler.find((k) => k.personelId === p.B)!;
    const d = (await rpc("prim:onizle", 2026, 11, once.parametre, { yuzde: -50, magazalar: [{ magazaId: m2.id, yuzde: 0 }] })).json.sonuc;
    const y = (id: number) => Number(d.magazalar.find((m: any) => m.id === id).yuzde);
    expect(y(m1.id)).toBeCloseTo(Math.floor((m1.ciroKurus / m1.kotaKurus) * 200 + 1e-7) / 100, 6);
    expect(y(m2.id)).toBe(Number(m2.kuralYuzde));
    const kotali = b0.magazalar.filter((m) => m.kotaKurus > 0);
    expect(d.kisiler.find((k: any) => k.personelId === p.B).basari).toBeCloseTo((2 * kotali.reduce((t, m) => t + m.netKurus, 0)) / kotali.reduce((t, m) => t + m.kotaKurus, 0), 6);
    expect((await ay()).magazalar).toEqual(once.magazalar);
    expect((await rpc("prim:onizle", 2026, 11, once.parametre, { yuzde: -100, magazalar: [] })).durum).toBe(422);
    yeni.bolge[3]!.esik = "0.1";
    expect((await rpc("prim:onizle", 2026, 11, yeni)).durum).toBe(422);
    expect((await http("POST", "/api/rpc/prim:onizle", tekFirma, { a: [2026, 11, once.parametre] })).json.hata).toBe("firma-izni-yok");
  });
  it("sayım defteri: elle borç, bakiyeden büyük düzeltme yok; yetki: tek firmalı kullanıcı prim ekranını açamaz", async () => {
    expect((await rpc("prim:sayimEkle", p.B, tl(300), "Aralık sayımı")).json.sonuc).toBe(tl(300));
    expect((await rpc("prim:sayimEkle", p.B, tl(-301), "Hata")).durum).toBe(422);
    expect((await http("POST", "/api/rpc/prim:ay", tekFirma, { a: [2026, 11] })).json.hata).toBe("firma-izni-yok");
  });
  it("prim tablosu olmadan: satış ve belge ortalaması Satış Geçmişi'nden, kotalar listelerden, mağaza bilgisi önceki aydan gelir", async () => {
    const DOLU = { okunan: [], taninmayan: [] }, y = { kullanici: "test", ip: null };
    const mag = async () => (await ay(1, 2027)).magazalar.map((m) => [m.ad, m.bolge, m.kotaKurus, m.ciroKurus, m.belge]);
    const dosya = (d: Partial<PrimDosyasi>) => islem(havuz, (q) => dosyaYaz(q, 2027, 1, { ...DOLU, ...d }, "kota.xlsx", y));
    expect((await rpc("prim:gecmistenAl", 2027, 1)).json.hata).toBe("satis-yok");
    // Kota listeleri satıştan önce; mağaza diğer adıyla yazılmış
    await dosya({ kotalar: [{ sicil: "1002", ad: "Personel B", magaza: "Mağaza 1", kotaKurus: tl(2_000_000) }], magazaKotalari: [{ kod: "", ad: "Mağaza 1", adlar: [], belgeOrt: null, kotaKurus: tl(3_000_000) }] });
    expect(await mag()).toEqual([["Mağaza 1 Satış", "PERSONEL R Örnek", tl(3_000_000), 0, null]]);
    const gunluk = (gun: string, sicil: string, ad: string, m: string, net: number, iade = 0) => [gun, sicil, ad, m, 1, 1, tl(net + iade), tl(iade), tl(net)] as [string, string, string, string, number, number, number, number, number];
    await islem(havuz, (q) => gecmiseYaz(q, {
      gunluk: [gunluk("2027-01-05", "1002", "Personel B", "Mağaza 1 Satış", 2_000_000, 40_000), gunluk("2027-01-06", "1002", "Personel B", "Mağaza 1 Satış", 200_000), gunluk("2027-01-06", "1002", "Personel B", "Yeni Mağaza", 50_000)],
      satisOzeti: { satir: 3, okunamayan: 0, aylar: { "2027-01": 3 } }, satisBelgeleri: [{ magaza: "Mağaza 1 Satış", faturaAdedi: 1000, urunAdedi: 1859, donem: "2027-01" }],
    }, "rapor.xlsx", null, "ONAYLI", y));
    const r = await rpc("prim:gecmistenAl", 2027, 1);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.uyarilar).toEqual(["Bölgesi bilinmeyen yeni mağaza; Mağazalar sekmesinden seçin: Yeni Mağaza"]);
    expect(await mag()).toEqual([["Mağaza 1 Satış", "PERSONEL R Örnek", tl(3_000_000), tl(2_200_000), "1.85"], ["Yeni Mağaza", null, 0, tl(50_000), null]]);
    const a = await ay(1, 2027), k = (kod: string) => a.ozet.kontroller.find((x) => x.kod === kod)!.ayrinti;
    expect([k("magaza-kotasiz"), k("kota-toplami")]).toEqual([["Yeni Mağaza"], ["Mağaza 1 Satış"]]);   // mağaza kotası verilen listedendir, kişisel toplamdan türetilmez
    expect((await kisi("B", 1, 2027))).toMatchObject({ satisKurus: tl(2_290_000), kotaKurus: tl(2_000_000), iadeBaskaKurus: tl(40_000) });
    const ikinci = (await rpc("prim:gecmistenAl", 2027, 1)).json.sonuc.sayfalar;
    expect(ikinci.map((s: any) => [s.yeni, s.degisen, s.silinen])).toEqual(ikinci.map(() => [0, 0, 0]));   // yeniden almak çoğaltmaz
  });
  it("önceki üç ay: sicil bazında, kaydı olmayan ay dönmez, seçili ay girmez", async () => {
    const r = (await rpc("prim:gecmis", 2027, 2)).json.sonuc.filter((x: any) => x.sicil === "1002");
    expect(r[0]).toMatchObject({ donem: "2027-01", netKurus: tl(2_250_000), iadeKurus: tl(40_000), kotaKurus: tl(2_000_000), basari: 1.1, magazalar: ["Mağaza 1 Satış", "Yeni Mağaza"] });
    expect((await rpc("prim:gecmis", 2027, 5)).json.sonuc).toEqual([]);
    expect((await rpc("prim:gecmis", 2027, 1)).json.sonuc.map((x: any) => x.donem)).not.toContain("2027-01");
    expect((await http("POST", "/api/rpc/prim:gecmis", tekFirma, { a: [2027, 2] })).json.hata).toBe("firma-izni-yok");
  });
  it("yükleme şablonu: bilinen mağaza ve satıcılar yazılı, kotalar boş", async () => {
    const r = await rpc("prim:sablon", 2027, 2);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.json.sonuc.veri, "base64") as never);
    const satirlar = (ad: string) => { const l: unknown[][] = []; wb.getWorksheet(ad)!.eachRow((x) => l.push((x.values as unknown[]).slice(1))); return l; };
    expect(satirlar("Mağaza Kotası")).toEqual([["Kod", "Mağaza", "Kota"], ["M1", "Mağaza 1 Satış"], ["", "Yeni Mağaza"]]);
    expect(satirlar("Kişisel Kota")).toEqual([["Sicil No", "Ad Soyad", "Mağaza", "Kişisel Kota"], ["1002", "Personel B Örnek", expect.any(String)]]);
    expect(satirlar("Online Paket")).toHaveLength(1);
    const tek = await rpc("prim:sablon", 2027, 2, "kisisel"), wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(Buffer.from(tek.json.sonuc.veri, "base64") as never);
    expect([tek.json.sonuc.dosyaAdi, wb2.worksheets.map((w) => w.name)]).toEqual(["kisisel-kota-2027-02.xlsx", ["Kişisel Kota"]]);
  });

  it("kadroYenile: org_gorev.prim_rolu önceliklidir ve tarihli GÖREV geçmişi ay ortasında iki satır üretir", async () => {
    const dept = (await rpc("org:birimKaydet", { firmaId: null, kisaltma: "PR", ad: "Perakende" })).json.sonuc;
    const gOzel = (await rpc("org:gorevKaydet", { birimId: dept, kisaltma: "MY", ad: "Mağaza Müdür Yardımcısı", primRolu: "MUDUR" })).json.sonuc;
    const gSat = (await rpc("org:gorevKaydet", { birimId: dept, kisaltma: "SD", ad: "Satış Danışmanı", primRolu: "SATIS" })).json.sonuc;
    const l1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1'"))[0].id;
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id;
    const pid = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev, org_gorev_id) VALUES ($1,$2,$3,'Personel G','Tarihli','2025-01-01',$4,'1099','Mağaza Müdür Yardımcısı',$5) RETURNING id",
      [firma, sube, l1, tl(35_000), gOzel],
    ))[0].id;
    await sql("INSERT INTO personel_gecmis (personel_id, tarih, tur, eski_deger, yeni_deger, org_gorev_id, org_birim_id, kaynak, kullanici) VALUES ($1,'2026-01-01','GÖREV','Eski','Satış Danışmanı',$2,$3,'ELLE','test')", [pid, gSat, dept]);
    await sql("INSERT INTO personel_gecmis (personel_id, tarih, tur, eski_deger, yeni_deger, org_gorev_id, org_birim_id, kaynak, kullanici) VALUES ($1,'2026-11-16','GÖREV','Satış Danışmanı','Mağaza Müdür Yardımcısı',$2,$3,'ELLE','test')", [pid, gOzel, dept]);
    expect((await rpc("prim:kadroYenile", 2026, 11)).durum).toBe(200);
    const satirlar = await sql("SELECT gorev, prim_gunu FROM prim_gorev WHERE calisma_id = (SELECT id FROM prim_calisma WHERE yil = 2026 AND ay = 11) AND personel_id = $1 ORDER BY id", [pid]);
    expect(satirlar).toEqual([
      { gorev: "SATIS", prim_gunu: 15 },
      { gorev: "MUDUR", prim_gunu: 15 },
    ]);
  });

  it("operasyon kapsamı: yalnız seçili lokasyon grubundaki (ve bölge müdürü) personeli kadroya ve digerKisiler'e alır", async () => {
    const a0 = await ay(3, 2027);
    expect(a0.lokasyonGruplari.map((g) => g.kod)).toEqual(expect.arrayContaining(["MAGAZA_OP", "MERKEZ_OP", "LOJISTIK_OP", "DIGER_OP"]));
    const magazaGrup = a0.lokasyonGruplari.find((g) => g.kod === "MAGAZA_OP")!.id;
    const merkezGrup = a0.lokasyonGruplari.find((g) => g.kod === "MERKEZ_OP")!.id;
    const l1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1'"))[0].id;
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id;
    const lMerkez = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'MRK1','Merkez Ofis','MERKEZ') RETURNING id", [firma]))[0].id;
    const pMerkez = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel H','Merkez','2025-01-01',$4,'1100','Satış Temsilcisi') RETURNING id",
      [firma, sube, lMerkez, tl(30_000)],
    ))[0].id;
    const pMerkezDiger = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel I','Ofis','2025-01-01',$4,'1101','Muhasebe Uzmanı') RETURNING id",
      [firma, sube, lMerkez, tl(30_000)],
    ))[0].id;
    await sql("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [magazaGrup, l1]);
    await sql("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [merkezGrup, lMerkez]);

    // Üyesi olmayan boş operasyon grubu seçilemez (422)
    const bosGrup = a0.lokasyonGruplari.find((g) => g.kod === "LOJISTIK_OP")!.id;
    expect((await rpc("prim:kapsamSec", 2027, 3, bosGrup)).durum).toBe(422);

    expect((await rpc("prim:kapsamSec", 2027, 3, magazaGrup)).durum).toBe(200);
    const r1 = await rpc("prim:kadroYenile", 2027, 3);
    expect(r1.durum, JSON.stringify(r1.json)).toBe(200);
    expect(r1.json.sonuc.lokasyonGrupId).toBe(magazaGrup);

    // Merkez personeline prim_online kaydı olsa bile Mağaza Operasyonu kapsamındayken ayGetir'de görünmez
    const calisma3 = (await sql("SELECT id FROM prim_calisma WHERE yil = 2027 AND ay = 3"))[0].id as number;
    await sql(
      "INSERT INTO prim_online (calisma_id, personel_id, sicil, ad, magaza_ad, urun, kusurlu, tutar_kurus) VALUES ($1,$2,'1100','Personel H Merkez','',10,0,$3)",
      [calisma3, pMerkez, tl(200)],
    );

    const a1 = await ay(3, 2027);
    expect(a1.ozet.lokasyonGrupId).toBe(magazaGrup);
    expect(a1.kisiler.map((k) => k.personelId)).toContain(p.A);
    expect(a1.kisiler.map((k) => k.personelId)).toContain(p.R);
    expect(a1.kisiler.map((k) => k.personelId)).not.toContain(pMerkez);
    expect(a1.odemeTablosu.map((k) => k.kaynakPersonelId)).not.toContain(pMerkez);
    expect(a1.digerKisiler.map((k) => k.id)).not.toContain(pMerkezDiger);

    // Kapsam temizlenince (tüm lokasyonlar) merkez personeli tekrar gelir.
    const r2 = await rpc("prim:kadroYenile", 2027, 3, null);
    expect(r2.durum, JSON.stringify(r2.json)).toBe(200);
    expect(r2.json.sonuc.lokasyonGrupId).toBeNull();
    const a2 = await ay(3, 2027);
    expect(a2.kisiler.map((k) => k.personelId)).toContain(pMerkez);
    expect(a2.odemeTablosu.map((k) => k.kaynakPersonelId)).toContain(pMerkez);
    expect(a2.digerKisiler.map((k) => k.id)).toContain(pMerkezDiger);
  });

  it("prim:ozetler üç dikey blok için güncel özet döner; tek firmalı kullanıcı erişemez", async () => {
    const r = await rpc("prim:ozetler");
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.magaza).toMatchObject({
      sonDonem: { yil: 2027, ay: 3 },
      toplamCalisma: expect.any(Number),
      kisiSayisi: expect.any(Number),
    });
    expect(r.json.sonuc.magaza.toplamCalisma).toBeGreaterThanOrEqual(2);
    expect(r.json.sonuc.ikramiye).toMatchObject({ calismaSayisi: 0, sonDonem: null, toplamKurus: 0, kisiSayisi: 0 });
    expect(r.json.sonuc.merkezDepo.lokasyonSayisi).toBeGreaterThanOrEqual(1);
    expect(r.json.sonuc.merkezDepo.personelSayisi).toBeGreaterThanOrEqual(1);
    expect((await http("POST", "/api/rpc/prim:ozetler", tekFirma, { a: [] })).json.hata).toBe("firma-izni-yok");
  });

  it("Faz 4: kasa/depo %20 rotasyon uyarısı, kotalı kasa, kotalı müdür uyarısı ve müdürsüz mağazaya atama", async () => {
    const l1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1'"))[0].id;
    const l2 = (await sql("SELECT id FROM lokasyon WHERE kod = 'X2'"))[0].id;
    await islem(havuz, (q) => dosyaYaz(q, 2027, 4, {
      okunan: [], taninmayan: [],
      magazaKotalari: [
        { kod: "M1", ad: "Mağaza 1", adlar: [], belgeOrt: "1.90", kotaKurus: tl(5_000_000) },
        { kod: "X2", ad: "Mağaza 2", adlar: [], belgeOrt: "1.80", kotaKurus: tl(4_000_000) },
      ],
      satisMagazalari: [
        { ad: "Mağaza 1", kod: "M1", ciroKurus: tl(5_500_000) }, // %110
        { ad: "Mağaza 2", kod: "X2", ciroKurus: tl(3_600_000) }, // %90
      ],
      satislar: [
        satis("1004", "Personel D", "Mağaza 1", 100_000),
      ],
      kotalar: [
        { sicil: "1004", ad: "Personel D", magaza: "Mağaza 1", kotaKurus: tl(100_000) }, // Kotalı Kasa
        { sicil: "1001", ad: "Personel A", magaza: "Mağaza 1", kotaKurus: tl(500_000) }, // Kotalı Müdür
      ],
    }, "faz4.xlsx", { kullanici: "test", ip: null }));
    expect((await rpc("prim:kadroYenile", 2027, 4, null)).durum).toBe(200);

    // PDKS: Personel D (Kasa, kadro M1) 20 gün M1, 10 gün M2 (%33 ≥ %20) çalıştı
    const akt = (await sql(
      "INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'f.xlsx','s','LISTE','test','2027-04-01','2027-04-30',30,0,0) RETURNING id",
      [firma],
    ))[0].id;
    const pk = (await sql(
      "INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id, lokasyon_id) VALUES ($1,'1004','Personel D',$2,$3) RETURNING id",
      [firma, p.D, l1],
    ))[0].id;
    for (let g = 1; g <= 30; g++) {
      const tarih = `2027-04-${String(g).padStart(2, "0")}`;
      await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, lokasyon_id, aktarim_id) VALUES ($1,$2::date,'09:00','18:00',$3,$4)", [pk, tarih, g <= 20 ? l1 : l2, akt]);
    }

    const a1 = await ay(4, 2027);
    const m2Id = a1.magazalar.find((m) => m.kod === "X2")!.id;
    const m1Id = a1.magazalar.find((m) => m.kod === "M1")!.id;
    const d1 = a1.kisiler.find((k) => k.personelId === p.D)!;
    // Kotalı Kasa: kasaSatisKurus (%110 için 2.750 TL) satırı kullanılır
    expect(d1.sonuc.satirlar.find((s) => s.tur === "KASA_DEPO")?.kurus).toBe(tl(2_750));
    expect(d1.rotasyonUyarisi).toMatchObject({ toplamGun: 30, disGun: 10 });
    expect(d1.rotasyonUyarisi!.yerler.find((y) => y.magazaId === m2Id)?.magazaYuzde).toBe("0.9");
    expect(kontrol(a1, "kasa-rotasyon")).toBe(1);

    // Kotalı Müdür uyarısı
    const mud1 = a1.kisiler.find((k) => k.personelId === p.A)!;
    expect(mud1.kotaliMudurUyarisi).toBe(true);
    expect(mud1.sonuc.uyarilar).toContain("Bu müdürün kotası var, çarpanını kontrol edin");
    expect(kontrol(a1, "kotali-mudur")).toBe(1);

    // Müdürsüz mağaza uyarısı (M2)
    expect(a1.mudursuzMagazalar.map((m) => m.magazaId)).toEqual([m2Id]);
    expect(kontrol(a1, "mudursuz-magaza")).toBe(1);

    // Rotasyon gün oranlı bölünür → uyarı kapanır
    expect((await rpc("prim:gorev", 2027, 4, p.D, [
      { gorev: "KASA", magazaId: m1Id, bolge: null, ucretKurus: tl(30_000), primGunu: 20 },
      { gorev: "KASA", magazaId: m2Id, bolge: null, ucretKurus: tl(30_000), primGunu: 10 },
    ])).durum).toBe(200);
    // Kotalı müdür çarpanı elle düzenlenir → uyarı kapanır
    expect((await rpc("prim:hucre", 2027, 4, p.A, "mud", 0, "1.2")).durum).toBe(200);
    // Müdürsüz mağaza (M2) için Personel B geçici müdür atanır → uyarı kapanır
    const ata = await rpc("prim:mudurAta", 2027, 4, m2Id, p.B);
    expect(ata.durum, JSON.stringify(ata.json)).toBe(200);

    const a2 = await ay(4, 2027);
    expect(kontrol(a2, "kasa-rotasyon")).toBe(0);
    expect(kontrol(a2, "kotali-mudur")).toBe(0);
    expect(kontrol(a2, "mudursuz-magaza")).toBe(0);
    expect(a2.kisiler.find((k) => k.personelId === p.B)!.gorevler.some((g) => g.gorev === "MUDUR" && g.magazaId === m2Id)).toBe(true);
    // Gün oranlı Kasa/Satış primi: 20/30 × 2.750 + 10/30 × 1.250 = 1.833 + 417 = 2.250 TL (iki ayrı mağaza satırı)
    const kasaSatirlari = a2.kisiler.find((k) => k.personelId === p.D)!.sonuc.satirlar.filter((s) => s.tur === "KASA_DEPO");
    expect(kasaSatirlari.map((s) => s.kurus)).toEqual([tl(1_833), tl(417)]);
    expect(kasaSatirlari.reduce((t, s) => t + s.kurus, 0)).toBe(tl(2_250));
  });

  it("Faz 5: bölge reel/destek mağaza yönetimi ve alan müdürleri listesi", async () => {
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id;
    const pAlan = (await sql(
      "INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,'Personel J','Alan','2025-01-01',$3,'1105','Alan Müdürü') RETURNING id",
      [firma, sube, tl(45_000)],
    ))[0].id;
    const a0 = await ay(4, 2027);
    const m1 = a0.magazalar.find((m) => m.kod === "M1")!.id;
    const m2 = a0.magazalar.find((m) => m.kod === "X2")!.id;

    expect((await rpc("prim:bolgeReelGuncelle", 2027, 4, "Bölge X", [m1])).durum).toBe(200);
    expect((await rpc("prim:bolgeReelGuncelle", 2027, 4, "Bölge Y", [m2])).durum).toBe(200);
    // Kendi reel mağazasını destek eklemeye çalışınca 422 döner
    expect((await rpc("prim:bolgeDestekEkle", 2027, 4, "Bölge X", m1, "Hata")).durum).toBe(422);
    // Başka bölgenin mağazasını destek ekle (reel hesabı değişmez)
    expect((await rpc("prim:bolgeDestekEkle", 2027, 4, "Bölge X", m2, "Geçici destek")).durum).toBe(200);
    expect((await rpc("prim:kadroYenile", 2027, 4, null)).durum).toBe(200);

    const a1 = await ay(4, 2027);
    const bx = a1.bolgeler.find((b) => b.bolge === "Bölge X")!;
    expect(bx.magazaSayisi).toBe(1);
    expect(bx.ciroKurus).toBe(tl(5_500_000));
    expect(bx.reelMagazalar.map((m) => m.magazaId)).toEqual([m1]);
    expect(bx.destekMagazalar).toMatchObject([{ magazaId: m2, reelBolge: "Bölge Y", not: "Geçici destek" }]);
    expect(a1.alanMudurleri.map((a) => a.personelId)).toContain(pAlan);

    // Destek mağazasını kaldır
    expect((await rpc("prim:bolgeDestekSil", 2027, 4, "Bölge X", m2)).durum).toBe(200);
    expect((await ay(4, 2027)).bolgeler.find((b) => b.bolge === "Bölge X")!.destekMagazalar).toEqual([]);
  });

  it("Faz 6: ödeme tablosu, zorunlu çift bordro paylaşımı (aynı firma istihdam_gecmisi + firmalar arası kisi_id) ve tekil sayım kesintisi", async () => {
    const sube1 = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id as number;
    const lok1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1' LIMIT 1"))[0].id as number;
    const firma2 = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KB','Örnek Firma B A.Ş.') RETURNING id"))[0].id as number;
    const sube2 = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez B','2') RETURNING id", [firma2]))[0].id as number;

    // 1) Aynı firmada ay içi çıkış-giriş (istihdam_gecmisi): Personel K
    const pK = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel K','Donem','2027-05-16',$4,'1601','Kasiyer') RETURNING id",
      [firma, sube1, lok1, tl(30_000)],
    ))[0].id as number;
    const igK = (await sql(
      "INSERT INTO istihdam_gecmisi (personel_id, ise_giris, isten_cikis, sube_id, grup, ucret_kurus, ucret_sekli) VALUES ($1,'2025-01-01','2027-05-10',$2,'NORMAL',$3,'AYLIK') RETURNING id",
      [pK, sube1, tl(30_000)],
    ))[0].id as number;

    // 2) Firmalar arası aynı kişi (kisi_id): Personel L (firma1 + firma2)
    const kisiL = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('99999999990','Personel L','Cift') RETURNING id"))[0].id as number;
    const pL1 = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, kisi_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,$4,'Personel L','Cift','2026-01-01',$5,'1602','Kasiyer') RETURNING id",
      [firma, sube1, lok1, kisiL, tl(30_000)],
    ))[0].id as number;
    const pL2 = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, kisi_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,$4,'Personel L','Cift','2026-01-01',$5,'1602B','Kasiyer') RETURNING id",
      [firma2, sube2, lok1, kisiL, tl(30_000)],
    ))[0].id as number;

    // 2027-05 için tek mağaza (%100 üzeri → kasa primi doğar)
    await islem(havuz, (q) => dosyaYaz(q, 2027, 5, {
      okunan: [], taninmayan: [],
      magazaKotalari: [{ kod: "M1", ad: "Mağaza 1", adlar: [], belgeOrt: "1.50", kotaKurus: tl(5_000_000) }],
      satisMagazalari: [{ kod: "M1", ad: "Mağaza 1", ciroKurus: tl(5_500_000) }],
      satislar: [], kotalar: [], satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2027-05": 1 }, tipler: {} },
    }, "prim-2027-05.xlsx", { kullanici: "test", ip: null }));

    // Personel L'ye sayım borcu ekle (paylaşılmış iki hedef onaylandığında YALNIZ 1 kez düşmeli)
    const borcOnce = (await rpc("prim:sayimEkle", pL1, tl(1_000), "Test sayım borcu L")).json.sonuc as number;
    expect(borcOnce).toBe(tl(1_000));
    expect((await rpc("prim:sayimSecimi", 2027, 5, true)).durum).toBe(200);
    expect((await rpc("prim:kadroYenile", 2027, 5, null)).durum).toBe(200);
    // pL1'in günleri tek mağazada tam prim alsın
    expect((await rpc("prim:gorev", 2027, 5, pL1, [{ gorev: "KASA", magazaId: (await ay(5, 2027)).magazalar[0]!.id, bolge: null, ucretKurus: tl(30_000), primGunu: 30 }])).durum).toBe(200);
    expect((await rpc("prim:gorev", 2027, 5, pL2, [{ gorev: "DIGER", magazaId: null, bolge: null, ucretKurus: tl(30_000), primGunu: 30 }])).durum).toBe(200);
    expect((await rpc("prim:gorev", 2027, 5, pK, [{ gorev: "KASA", magazaId: (await ay(5, 2027)).magazalar[0]!.id, bolge: null, ucretKurus: tl(30_000), primGunu: 30 }])).durum).toBe(200);

    const a0 = await ay(5, 2027);
    const satK = a0.odemeTablosu.find((x) => x.kaynakPersonelId === pK)!;
    const satL = a0.odemeTablosu.find((x) => x.kaynakPersonelId === pL1)!;
    expect(satK.ciftBordro).toBe(true);
    expect(satK.paylasimTamam).toBe(false);
    expect(satK.hedefler.map((h) => h.hedefIstihdamId).sort()).toEqual([igK, null].sort());
    expect(satL.ciftBordro).toBe(true);
    expect(satL.paylasimTamam).toBe(false);
    expect(satL.hedefler.map((h) => h.hedefPersonelId).sort()).toEqual([pL1, pL2].sort());
    expect(kontrol(a0, "cift-bordro")).toBeGreaterThanOrEqual(2);

    // Çift bordro paylaşımı yapılmadan HİÇBİR kişi için gönderim yapılmaz
    const gBlok = await rpc("prim:gonder", 2027, 5);
    expect(gBlok.durum).toBe(422);
    expect(gBlok.json.hata).toBe("eksik-veri");

    // Hatalı toplam → 422
    expect((await rpc("prim:odemeDagitim", 2027, 5, pK, [
      { hedefPersonelId: pK, hedefIstihdamId: igK, tutarKurus: 100 },
      { hedefPersonelId: pK, hedefIstihdamId: null, tutarKurus: 100 },
    ])).durum).toBe(422);

    // Geçerli paylaşımları kaydet
    const kPay1 = tl(500), kPay2 = satK.netKurus - kPay1;
    expect((await rpc("prim:odemeDagitim", 2027, 5, pK, [
      { hedefPersonelId: pK, hedefIstihdamId: igK, tutarKurus: kPay1 },
      { hedefPersonelId: pK, hedefIstihdamId: null, tutarKurus: kPay2 },
    ])).durum).toBe(200);
    const lPay1 = tl(750), lPay2 = satL.netKurus - lPay1;
    expect((await rpc("prim:odemeDagitim", 2027, 5, pL1, [
      { hedefPersonelId: pL1, hedefIstihdamId: null, tutarKurus: lPay1 },
      { hedefPersonelId: pL2, hedefIstihdamId: null, tutarKurus: lPay2 },
    ])).durum).toBe(200);

    // Diğer olası çift bordrolu kişileri (varsa) kontrol edip tamamını paylaş
    const a1 = await ay(5, 2027);
    expect(a1.odemeTablosu.find((x) => x.kaynakPersonelId === pK)!.paylasimTamam).toBe(true);
    expect(a1.odemeTablosu.find((x) => x.kaynakPersonelId === pL1)!.paylasimTamam).toBe(true);
    expect(kontrol(a1, "cift-bordro")).toBe(0);

    // Gönderim başarılı
    const gOk = await rpc("prim:gonder", 2027, 5);
    expect(gOk.durum, JSON.stringify(gOk.json)).toBe(200);

    // Dönem düzenleme kilitlerini al ve Firma 1 / Firma 2 önerilerini onayla
    expect((await http("POST", "/api/kilit", admin, { firmaId: firma, yil: 2027, ay: 5 })).durum).toBeLessThan(300);
    expect((await http("POST", "/api/kilit", admin, { firmaId: firma2, yil: 2027, ay: 5 })).durum).toBeLessThan(300);
    const o1 = (await rpc("oneri:liste", firma, 2027, 5)).json.sonuc.filter((o: any) => o.durum === "onerildi");
    const o2 = (await rpc("oneri:liste", firma2, 2027, 5)).json.sonuc.filter((o: any) => o.durum === "onerildi");
    expect(o1.some((o: any) => o.personelId === pK && o.istihdamId === igK && o.netKurus === kPay1)).toBe(true);
    expect(o1.some((o: any) => o.personelId === pK && o.istihdamId === null && o.netKurus === kPay2)).toBe(true);
    expect(o1.some((o: any) => o.personelId === pL1 && o.netKurus === lPay1)).toBe(true);
    expect(o2.some((o: any) => o.personelId === pL2 && o.netKurus === lPay2)).toBe(true);

    const on1 = await rpc("oneri:onayla", firma, 2027, 5, o1.map((o: any) => o.id), true);
    expect(on1.durum, JSON.stringify(on1.json)).toBe(200);
    const on2 = await rpc("oneri:onayla", firma2, 2027, 5, o2.map((o: any) => o.id), true);
    expect(on2.durum, JSON.stringify(on2.json)).toBe(200);

    // Bordro satırları dağıtılan tutarları taşır
    const b1 = (await rpc("bordro:getir", firma, 2027, 5)).json.sonuc.satirlar;
    const b2 = (await rpc("bordro:getir", firma2, 2027, 5)).json.sonuc.satirlar;
    expect(b1.find((s: any) => s.personelId === pK && s.istihdamId === igK).puantaj.odemeler[KALEM]).toBe(kPay1);
    expect(b1.find((s: any) => s.personelId === pK && s.istihdamId === null).puantaj.odemeler[KALEM]).toBe(kPay2);
    expect(b1.find((s: any) => s.personelId === pL1).puantaj.odemeler[KALEM]).toBe(lPay1);
    expect(b2.find((s: any) => s.personelId === pL2).puantaj.odemeler[KALEM]).toBe(lPay2);

    // Sayım borcu (1.000 TL, aylık üst sınır 500 TL) iki onayda da YALNIZ 1 KEZ düşmeli → bakiye 500 TL
    expect(satL.sayimKurus).toBe(tl(500));
    const beklenenKalan = borcOnce - satL.sayimKurus;
    const bakiyeSonra = (await rpc("prim:sayim")).json.sonuc.bakiyeler.find((b: any) => b.personelId === pL1)?.bakiyeKurus ?? 0;
    expect(bakiyeSonra).toBe(beklenenKalan);

    // Tek hedef geri alınınca kardeş onaylı kaldığı için sayım borcu HENÜZ geri dönmemeli
    const lOneri1 = o1.find((o: any) => o.personelId === pL1);
    const lOneri2 = o2.find((o: any) => o.personelId === pL2);
    expect((await rpc("oneri:geriAl", firma, 2027, 5, [lOneri1.id])).durum).toBe(200);
    expect((await rpc("prim:sayim")).json.sonuc.bakiyeler.find((b: any) => b.personelId === pL1)?.bakiyeKurus ?? 0).toBe(beklenenKalan);

    // İkinci (son) hedef de geri alınınca sayım borcu 1 KEZ geri dönmeli → 1.000 TL
    expect((await rpc("oneri:geriAl", firma2, 2027, 5, [lOneri2.id])).durum).toBe(200);
    expect((await rpc("prim:sayim")).json.sonuc.bakiyeler.find((b: any) => b.personelId === pL1)?.bakiyeKurus ?? 0).toBe(borcOnce);
  });

  it("Korgün lokasyon eşleştirmesi prim mağazasına otomatik uygulanır", async () => {
    const lok = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'KRG1','Ornek Magaza Korgun','MAĞAZA') RETURNING id", [firma]))[0].id as number;
    const korgunKaynak = (await sql("SELECT id FROM lokasyon_kaynak WHERE lower(ad) LIKE 'korg%' LIMIT 1"))[0].id as number;
    await sql(
      "INSERT INTO lokasyon_eslesme (kaynak_id, lokasyon_id, harici_ad) VALUES ($1,$2,'HARICI KRG SATIS; BASKA AD') ON CONFLICT (kaynak_id, lokasyon_id) DO UPDATE SET harici_ad = EXCLUDED.harici_ad",
      [korgunKaynak, lok],
    );
    await islem(havuz, (q) => dosyaYaz(q, 2027, 6, {
      okunan: [], taninmayan: [],
      satisMagazalari: [{ kod: "Z99", ad: "HARICI KRG SATIS", ciroKurus: tl(1_000_000) }],
      satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2027-06": 1 }, tipler: {} },
    }, "prim-korgun.xlsx", { kullanici: "test", ip: null }));
    const a = await ay(6, 2027);
    expect(a.magazalar.find((m) => m.ad === "HARICI KRG SATIS")?.lokasyonId).toBe(lok);

    // lokasyon_id boş kalmış eski bir mağaza da ayGetir sırasında Korgün eşleşmesinden çözülür
    await sql("UPDATE prim_magaza SET lokasyon_id = NULL WHERE calisma_id = (SELECT id FROM prim_calisma WHERE yil = 2027 AND ay = 6) AND ad = 'HARICI KRG SATIS'");
    const a2 = await ay(6, 2027);
    expect(a2.magazalar.find((m) => m.ad === "HARICI KRG SATIS")?.lokasyonId).toBe(lok);
  });

  it("satici_kodu: sicil_no'dan farklı satıcı kodu satışla eşleşir; ice:kayitliListe çoklu kartları indirir", async () => {
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id as number;
    const lok = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1' LIMIT 1"))[0].id as number;
    const pSatici = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, tc_kimlik_no, ad, soyad, ise_giris, ucret_kurus, sicil_no, satici_kodu, gorev) VALUES ($1,$2,$3,'11111111110','Personel S','Kodu','2025-01-01',$4,'7701','SAT-7701','Satış Temsilcisi') RETURNING id",
      [firma, sube, lok, tl(30_000)],
    ))[0].id as number;
    // Aynı TC ile ikinci bir kart (ör. pasif eski kart) → ikisi de Kayıtlı Liste Excel'inde bulunmalı
    await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, tc_kimlik_no, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no, satici_kodu, gorev) VALUES ($1,$2,$3,'11111111110','Personel S','Kodu','2023-01-01','2024-12-31',$4,'7700','SAT-7700','Satış Temsilcisi')",
      [firma, sube, lok, tl(25_000)],
    );

    await islem(havuz, (q) => dosyaYaz(q, 2027, 7, {
      okunan: [], taninmayan: [],
      magazaKotalari: [{ kod: "M1", ad: "Mağaza 1", adlar: [], belgeOrt: "1.50", kotaKurus: tl(5_000_000) }],
      satisMagazalari: [{ kod: "M1", ad: "Mağaza 1", ciroKurus: tl(5_000_000) }],
      satislar: [{ sicil: "SAT-7701", ad: "Personel S Kodu", magaza: "Mağaza 1", satisKurus: tl(1_000_000), iadeKurus: 0, netKurus: tl(1_000_000) }],
      satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2027-07": 1 }, tipler: {} },
    }, "prim-satici-kodu.xlsx", { kullanici: "test", ip: null }));
    const a = await ay(7, 2027);
    expect(a.kisiler.find((k) => k.personelId === pSatici)?.satisKurus).toBe(tl(1_000_000));
    expect(a.eslesmeyenler.filter((e) => e.sicil === "SAT-7701")).toEqual([]);

    // ice:kayitliListe tüm kartları (aynı TC'ye ait 2 kart dahil) Excel olarak döndürür
    const indir = await rpc("ice:kayitliListe", null);
    expect(indir.durum, JSON.stringify(indir.json)).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(indir.json.sonuc.veri, "base64") as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet("Personel Listesi")!;
    const tcSatirlari: Array<{ tc: string; satici: string; durum: string }> = [];
    ws.eachRow((row, no) => {
      if (no === 1) return;
      tcSatirlari.push({ tc: String(row.getCell(4).value ?? ""), satici: String(row.getCell(8).value ?? ""), durum: String(row.getCell(14).value ?? "") });
    });
    const eslesenler = tcSatirlari.filter((x) => x.tc === "11111111110");
    expect(eslesenler).toHaveLength(2);
    expect(eslesenler.map((x) => x.satici).sort()).toEqual(["SAT-7700", "SAT-7701"]);

    // Daha önce personel_id = NULL ve baştaki sıfırlı sicil ("009876") ile eklenen satır,
    // satici_kodu güncellendikten sonra dosya yeniden yüklenmeden ayGetir'de otomatik eşleşir.
    const pCanli = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel C','Canli','2025-01-01',$4,'8801','Satış Temsilcisi') RETURNING id",
      [firma, sube, lok, tl(30_000)],
    ))[0].id as number;
    const calisma7 = (await sql("SELECT id FROM prim_calisma WHERE yil = 2027 AND ay = 7"))[0].id as number;
    const magaza7 = (await sql("SELECT id FROM prim_magaza WHERE calisma_id = $1 LIMIT 1", [calisma7]))[0].id as number;
    await sql(
      "INSERT INTO prim_satis (calisma_id, personel_id, magaza_id, sicil, ad, magaza_ad, satis_kurus, iade_kurus, net_kurus) VALUES ($1,NULL,$2,'009876','Personel C Canli','Mağaza 1',$3,0,$3)",
      [calisma7, magaza7, tl(500_000)],
    );
    expect((await ay(7, 2027)).eslesmeyenler.some((e) => e.sicil === "009876")).toBe(true);
    await sql("UPDATE personel SET satici_kodu = '9876' WHERE id = $1", [pCanli]);
    const aCanli = await ay(7, 2027);
    expect(aCanli.eslesmeyenler.some((e) => e.sicil === "009876")).toBe(false);
    expect(aCanli.kisiler.find((k) => k.personelId === pCanli)?.satisKurus).toBe(tl(500_000));
  });

  it("Online Satışlar, Franchise Mağaza ve aktif olmayan personel uyarısı ayrılır", async () => {
    await islem(havuz, (q) => dosyaYaz(q, 2027, 8, {
      okunan: [], taninmayan: [],
      satisMagazalari: [
        { kod: "M1", ad: "Mağaza 1", ciroKurus: tl(1_000_000) },
        { kod: "ON1", ad: "ONLINE SATIS", ciroKurus: tl(300_000) },
        { kod: "FR1", ad: "ERZINCAN CADDE", ciroKurus: tl(250_000) },
      ],
      satislar: [
        { sicil: "BYN", ad: "Byn BYN", magaza: "ONLINE SATIS", satisKurus: tl(120_000), iadeKurus: tl(20_000), netKurus: tl(100_000) },
        { sicil: "ONL", ad: "Onl ONLINE SATIS", magaza: "Mağaza 1", satisKurus: tl(50_000), iadeKurus: 0, netKurus: tl(50_000) },
        { sicil: "ER99", ad: "FRANCHISE KASA", magaza: "ERZINCAN CADDE", satisKurus: tl(250_000), iadeKurus: 0, netKurus: tl(250_000) },
        { sicil: "ESKI1", ad: "Eski Personel X", magaza: "Mağaza 1", satisKurus: tl(80_000), iadeKurus: 0, netKurus: tl(80_000) },
      ],
      satisOzeti: { satir: 4, okunamayan: 0, aylar: { "2027-08": 4 }, tipler: {} },
    }, "prim-ozel-bloklar.xlsx", { kullanici: "test", ip: null }));

    const a = await ay(8, 2027);
    // Online satışlar ayrı blokta, engelleyen eslesmeyenler dışında
    expect(a.onlineSatislar.map((x) => x.sicil).sort()).toEqual(["BYN", "ONL"]);
    expect(a.onlineSatislar.reduce((t, x) => t + x.netKurus, 0)).toBe(tl(150_000));
    expect(a.eslesmeyenler.some((e) => e.sicil === "BYN" || e.sicil === "ONL")).toBe(false);

    // Erzincan otomatik franchise işaretli, satışı ayrı blokta, müdürsüz/kotasız/eslesmeyenler dışında
    const erzincan = a.magazalar.find((m) => m.ad === "ERZINCAN CADDE");
    expect(erzincan?.franchise).toBe(true);
    expect(a.franchiseSatislar.map((x) => x.sicil)).toEqual(["ER99"]);
    expect(a.franchiseSatislar[0]?.netKurus).toBe(tl(250_000));
    expect(a.eslesmeyenler.some((e) => e.sicil === "ER99")).toBe(false);
    expect(a.mudursuzMagazalar.some((m) => m.ad === "ERZINCAN CADDE" || m.ad === "ONLINE SATIS")).toBe(false);
    const kotasiz = a.ozet.kontroller.find((k) => k.kod === "magaza-kotasiz")?.ayrinti ?? [];
    expect(kotasiz.some((ad) => ad === "ERZINCAN CADDE" || ad === "ONLINE SATIS")).toBe(false);

    // Listede olmayan / çıkmış kişi eşleştirmede açık uyarıyla görünür
    const eski = a.eslesmeyenler.find((e) => e.sicil === "ESKI1");
    expect(eski?.durumNotu).toBe("Mevcut ayda personel listesinde yok - aktif değil");

    // Franchise bayrağı Mağazalar ekranından güncellenebilir
    expect(erzincan).toBeTruthy();
    const kaydet = await rpc("prim:magaza", 2027, 8, {
      id: erzincan!.id, ad: erzincan!.ad, bolge: erzincan!.bolge, tur: erzincan!.tur,
      ciroKurus: erzincan!.ciroKurus, kotaKurus: erzincan!.kotaKurus, urunAdedi: erzincan!.urunAdedi,
      faturaAdedi: erzincan!.faturaAdedi, belgeOrt: erzincan!.belgeOrt, kotasizTablo: erzincan!.kotasizTablo,
      franchise: false, lokasyonId: erzincan!.lokasyonId, elleYuzde: null, elleYuzdeSebep: "",
    });
    expect(kaydet.durum, JSON.stringify(kaydet.json)).toBe(200);
    const a2 = await ay(8, 2027);
    expect(a2.magazalar.find((m) => m.id === erzincan!.id)?.franchise).toBe(false);
    expect(a2.franchiseSatislar).toEqual([]);
    expect(a2.eslesmeyenler.some((e) => e.sicil === "ER99")).toBe(true);
  });

  it("MKD: prim:mkdAta ile müdür yardımcısı/çoklu sorumlu atanır, prim:mkdKaldir ile kaldırılır", async () => {
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id as number;
    const lok = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1' LIMIT 1"))[0].id as number;
    const pMY = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel MY','Yrd','2025-01-01',$4,'9101','Mağaza Müdür Yardımcısı') RETURNING id",
      [firma, sube, lok, tl(40_000)],
    ))[0].id as number;
    const pD1 = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel D1','Depo','2025-01-01',$4,'9102','Depo Sorumlusu') RETURNING id",
      [firma, sube, lok, tl(25_000)],
    ))[0].id as number;
    const pD2 = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel D2','Depo','2025-01-01',$4,'9103','Depo Sorumlusu') RETURNING id",
      [firma, sube, lok, tl(25_000)],
    ))[0].id as number;

    await islem(havuz, (q) => dosyaYaz(q, 2027, 9, {
      okunan: [], taninmayan: [],
      magazaKotalari: [{ kod: "MKD1", ad: "Mağaza MKD 1", adlar: [], belgeOrt: "1.50", kotaKurus: tl(1_000_000) }],
      satisMagazalari: [{ kod: "MKD1", ad: "Mağaza MKD 1", ciroKurus: tl(1_000_000) }],
      satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2027-09": 1 }, tipler: {} },
    }, "prim-mkd.xlsx", { kullanici: "test", ip: null }));

    const a0 = await ay(9, 2027);
    const magaza1 = a0.magazalar.find((m) => m.ad === "Mağaza MKD 1")!;
    expect(a0.mudursuzMagazalar.some((m) => m.magazaId === magaza1.id)).toBe(true);

    // Müdür Yardımcısı bu ay Mağaza 1'e MUDUR olarak atanır (20 gün)
    const ataMY = await rpc("prim:mkdAta", 2027, 9, magaza1.id, pMY, "MUDUR", 20);
    expect(ataMY.durum, JSON.stringify(ataMY.json)).toBe(200);
    // Aynı mağazaya 2 depo sorumlusu atanır
    expect((await rpc("prim:mkdAta", 2027, 9, magaza1.id, pD1, "DEPO", 30)).durum).toBe(200);
    expect((await rpc("prim:mkdAta", 2027, 9, magaza1.id, pD2, "DEPO", 15)).durum).toBe(200);

    const a1 = await ay(9, 2027);
    expect(a1.mudursuzMagazalar.some((m) => m.magazaId === magaza1.id)).toBe(false);
    const mySatir = a1.kisiler.find((k) => k.personelId === pMY)!;
    expect(mySatir.gorevler.some((g) => g.gorev === "MUDUR" && g.magazaId === magaza1.id && g.primGunu === 20 && g.elle)).toBe(true);
    expect(mySatir.sonuc.netKurus).toBeGreaterThan(0);
    const depocular = a1.kisiler.filter((k) => k.gorevler.some((g) => g.gorev === "DEPO" && g.magazaId === magaza1.id));
    expect(depocular.map((x) => x.personelId).sort()).toEqual([pD1, pD2].sort());

    // Prim günü güncellenebilir
    expect((await rpc("prim:mkdAta", 2027, 9, magaza1.id, pMY, "MUDUR", 30)).durum).toBe(200);
    expect((await ay(9, 2027)).kisiler.find((k) => k.personelId === pMY)?.gorevler.find((g) => g.gorev === "MUDUR")?.primGunu).toBe(30);

    // Kaldırılınca müdürsüz mağazalara geri düşer ve satış/görev yoksa Prim Tablosu'ndan çıkar (digerKisiler'de kalır)
    const silMY = await rpc("prim:mkdKaldir", 2027, 9, magaza1.id, pMY, "MUDUR");
    expect(silMY.durum, JSON.stringify(silMY.json)).toBe(200);
    const a2 = await ay(9, 2027);
    expect(a2.mudursuzMagazalar.some((m) => m.magazaId === magaza1.id)).toBe(true);
    expect(a2.kisiler.some((k) => k.personelId === pMY)).toBe(false);
    expect(a2.digerKisiler.some((k) => k.id === pMY)).toBe(true);
  });

  it("eski kadroda aynı mağazada unvanla bölünmüş müdürlük: okumada ve MKD düzenlemede belge bir kez hesaplanır", async () => {
    await islem(havuz, q => dosyaYaz(q, 2028, 1, {
      okunan: [], taninmayan: [],
      magazaKotalari: [{ kod: "TEK", ad: "Tek Mağaza", adlar: [], belgeOrt: "1.88", kotaKurus: tl(1_000_000) }],
      satisMagazalari: [{ kod: "TEK", ad: "Tek Mağaza", ciroKurus: tl(1_000_000) }],
    }, "tek-magaza.xlsx", { kullanici: "test", ip: null }));
    const mid = (await ay(1, 2028)).magazalar[0]!.id;
    const cid = (await sql("SELECT id FROM prim_calisma WHERE yil=2028 AND ay=1"))[0].id;
    const lok = (await sql("SELECT id FROM lokasyon WHERE kod='M1'"))[0].id;
    await sql("UPDATE prim_magaza SET lokasyon_id=$1 WHERE id=$2", [lok, mid]);
    await sql(`INSERT INTO prim_gorev (calisma_id,personel_id,gorev,unvan,lokasyon_id,ucret_kurus,prim_gunu,elle)
      VALUES ($1,$2,'MUDUR','Mağaza Sorumlusu',$3,$4,15,FALSE), ($1,$2,'MUDUR','Mağaza Müdürü',$3,$4,15,FALSE)`, [cid, p.A, lok, tl(40_000)]);
    const sonuc = (await ay(1, 2028)).kisiler.find(k => k.personelId === p.A)!;
    expect(sonuc.gorevler).toHaveLength(1);
    expect(sonuc.gorevler[0]).toMatchObject({ magazaId: mid, primGunu: 30, elle: false });
    expect(sonuc.sonuc.hucreler.mud?.coklu).toBeUndefined();
    expect(sonuc.sonuc.netKurus).toBe(tl(45_000));
    // Okuma eski girdileri ve kayıtlı gönderimleri değiştirmez.
    expect((await sql("SELECT id FROM prim_gorev WHERE calisma_id=$1 AND personel_id=$2", [cid, p.A]))).toHaveLength(2);
    expect((await rpc("prim:hucre", 2028, 1, p.A, "mud", 0, "0.6")).durum).toBe(200);
    expect((await ay(1, 2028)).kisiler.find(k => k.personelId === p.A)!.sonuc.netKurus).toBe(tl(29_000));
    expect((await rpc("prim:mkdAta", 2028, 1, mid, p.A, "MUDUR", 30, 50)).durum).toBe(200);
    const duzenlenen = (await ay(1, 2028)).kisiler.find(k => k.personelId === p.A)!;
    expect(duzenlenen.gorevler).toHaveLength(1);
    expect(duzenlenen.sonuc.hucreler.mud?.coklu).toBeUndefined();
    expect(duzenlenen.sonuc.netKurus).toBe(tl(14_500)); // 40.000 × 0,6 × %50 + 5.000 × %50
    // Başka bir görev kaldırılırken eski otomatik parçalar elle kayda dönüşüp tekrar çoğalmamalı.
    await sql("DELETE FROM prim_gorev WHERE calisma_id=$1 AND personel_id=$2", [cid, p.A]);
    await sql(`INSERT INTO prim_gorev (calisma_id,personel_id,gorev,unvan,lokasyon_id,ucret_kurus,prim_gunu,elle)
      VALUES ($1,$2,'MUDUR','Mağaza Sorumlusu',$3,$4,10,FALSE),
             ($1,$2,'KASA','Kasa Sorumlusu',$3,$4,10,FALSE),
             ($1,$2,'MUDUR','Mağaza Müdürü',$3,$4,10,FALSE)`, [cid, p.A, lok, tl(40_000)]);
    expect((await rpc("prim:mkdKaldir", 2028, 1, mid, p.A, "KASA")).durum).toBe(200);
    const kalan = (await ay(1, 2028)).kisiler.find(k => k.personelId === p.A)!;
    expect(kalan.gorevler).toHaveLength(1);
    expect(kalan.gorevler[0]).toMatchObject({ gorev: "MUDUR", primGunu: 20, elle: true });
    expect(kalan.sonuc.hucreler.mud?.coklu).toBeUndefined();
    expect(kalan.sonuc.netKurus).toBe(tl(21_000)); // 40.000 × 0,6 × 20/30 + 5.000
  });

  it("MKD çoklu mağaza ve kök prim %: kadroYenile'den gelen müdür 2. mağazaya eklenince 1. mağaza korunur ve %50 uygulanır", async () => {
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [firma]))[0].id as number;
    const lok1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M1' LIMIT 1"))[0].id as number;
    const pMulti = (await sql(
      "INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, gorev) VALUES ($1,$2,$3,'Personel Cift','Mudur','2025-01-01',$4,'9201','Mağaza Müdürü') RETURNING id",
      [firma, sube, lok1, tl(40_000)],
    ))[0].id as number;

    await islem(havuz, (q) => dosyaYaz(q, 2027, 10, {
      okunan: [], taninmayan: [],
      magazaKotalari: [
        { kod: "MM1", ad: "Multi Mağaza 1", adlar: [], belgeOrt: "1.50", kotaKurus: tl(1_000_000) },
        { kod: "MM2", ad: "Multi Mağaza 2", adlar: [], belgeOrt: "1.50", kotaKurus: tl(1_000_000) },
      ],
      satisMagazalari: [
        { kod: "MM1", ad: "Multi Mağaza 1", ciroKurus: tl(1_000_000) },
        { kod: "MM2", ad: "Multi Mağaza 2", ciroKurus: tl(1_000_000) },
      ],
      satisOzeti: { satir: 2, okunamayan: 0, aylar: { "2027-10": 2 }, tipler: {} },
    }, "prim-mkd-multi.xlsx", { kullanici: "test", ip: null }));

    const a0 = await ay(10, 2027);
    const mm1 = a0.magazalar.find((m) => m.ad === "Multi Mağaza 1")!;
    const mm2 = a0.magazalar.find((m) => m.ad === "Multi Mağaza 2")!;
    const calisma10 = (await sql("SELECT id FROM prim_calisma WHERE yil = 2027 AND ay = 10"))[0].id as number;

    // mm1'i lok1'e bağla ve kadroYenile gibi magaza_id = NULL, lokasyon_id = lok1 satırı oluştur
    await sql("UPDATE prim_magaza SET lokasyon_id = $1 WHERE id = $2", [lok1, mm1.id]);
    await sql(
      "INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, magaza_id, lokasyon_id, ucret_kurus, prim_gunu, elle) VALUES ($1,$2,'MUDUR','Mağaza Müdürü',NULL,$3,$4,30,FALSE)",
      [calisma10, pMulti, lok1, tl(40_000)],
    );

    // 2. mağazaya %50 ile ekle -> mm1 korunmalı!
    const ata2 = await rpc("prim:mkdAta", 2027, 10, mm2.id, pMulti, "MUDUR", 30, 50);
    expect(ata2.durum, JSON.stringify(ata2.json)).toBe(200);
    const a1 = await ay(10, 2027);
    const mGorevler = a1.kisiler.find((k) => k.personelId === pMulti)!.gorevler.filter((g) => g.gorev === "MUDUR");
    expect(mGorevler.map((g) => [g.magazaId, g.primYuzdesi]).sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0))).toEqual([
      [mm1.id, 100],
      [mm2.id, 50],
    ]);
    // %100 -> 40.000 TL, %50 -> 20.000 TL => toplam 60.000 TL
    expect(a1.kisiler.find((k) => k.personelId === pMulti)!.sonuc.netKurus).toBe(tl(60_000));
  });
});
