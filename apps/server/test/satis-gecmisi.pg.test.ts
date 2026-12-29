/** Satış geçmişi (göç 0033): bekleyen yükleme → onay, tekrar yükleme, ay ayırma, mağaza adları, elle kota, performans, silme, yetki, okuma rolü görünümleri. Veriler UYDURMADIR. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, islem, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { addanDonem, birlestir, dosyalar, dosyaMagazalari, gecmiseYaz, kisiAylari, kisiGunleri, onayla, performans, sil, urunler, type GecmisDosyasi, type GunlukSatis, type UrunSatisi } from "../src/satis/gecmis.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const y = { kullanici: "test", ip: null }, tl = (n: number) => n * 100;

describe("addanDonem", () => {
  it("dosya adından ay", () => {
    expect(["Kasım 2025.xlsx", "prim 2025-11.xlsx", "11.2025 kota.xlsx", "Kota Ağustos_2026.xlsx", "2025 kotalar.xlsx", "kota.xlsx", "rapor 20251.xlsx"].map(addanDonem)).toEqual(["2025-11", "2025-11", "2025-11", "2026-08", null, null, null]);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("satış geçmişi", () => {
  let yonetim: Havuz, havuz: Havuz;
  const sema = `t_sts_${Date.now().toString(36)}`;
  const g = (gun: string, sicil: string, ad: string, mag: string, net: number, iade = 0): GunlukSatis => [gun, sicil, ad, mag, 2, 1, tl(net + iade), tl(iade), tl(net)];
  const yaz = (d: GecmisDosyasi, donem: string | null = null, durum: "BEKLİYOR" | "ONAYLI" = "BEKLİYOR") => islem(havuz, (q) => gecmiseYaz(q, d, "dosya.xlsx", donem, durum, y));
  const EKIM: GecmisDosyasi = {
    gunluk: [g("2026-10-03", "1001", "Personel A", "Mağaza 1 Satış", 600, 100), g("2026-10-04", "1001", "Personel A", "Mağaza 1 Satış", 300), g("2026-10-04", "1001", "Personel A", "Mağaza 2", 50), g("2026-11-01", "", "Genel Kasa", "Mağaza 2", 40), g("", "1002", "Personel B", "Mağaza 2", 10)],
    satisOzeti: { satir: 40, okunamayan: 1, aylar: { "2026-10": 38, "2026-11": 1 } },
    kotalar: [{ donem: "", sicil: "1001", ad: "Personel A", magaza: "Mağaza 1", gorev: "Satış", kotaKurus: tl(1_000) }],
    magazaKotalari: [{ ad: "Mağaza 1 Satış", adlar: ["Mağaza 1"], kotaKurus: tl(3_000) }],
  };
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('KA','Örnek Firma A A.Ş.')");
    await havuz.query("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) SELECT id, '01', 'Merkez', '1' FROM firma");
    await havuz.query("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no) SELECT f.id, s.id, x.ad, 'Örnek', '2025-01-05', x.c::date, 100, x.n FROM firma f, sube s, (VALUES ('A', NULL, '1001'), ('B', '2026-10-20', '1002')) x(ad, c, n)");
  }, 60_000);
  afterAll(async () => { await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("yükleme bekler, onaylanınca girer; tek tük dış tarih ve tarihsiz satır aya sayılır", async () => {
    const idler = await yaz(EKIM);
    const l = await dosyalar(havuz, idler);
    expect(l.map((d) => [d.donem, d.tur, d.durum, d.toplamKurus, d.kisi, d.magaza, d.oncekiKurus]).sort()).toEqual([["2026-10", "kota", "BEKLİYOR", tl(1_000), 1, 1, null], ["2026-10", "magaza", "BEKLİYOR", tl(3_000), 0, 1, null], ["2026-10", "satis", "BEKLİYOR", tl(1_000), 3, 2, null]]);
    expect(l.find((d) => d.tur === "satis")!.uyari).toMatch(/dışında kalan 1 .*okunamayan 1 kayıt.*1 satırın/);
    expect((await performans(havuz, null, null)).tumAylar).toEqual([]);
    expect(await dosyaMagazalari(havuz, l.find((d) => d.tur === "satis")!.id)).toEqual([{ magaza: "Mağaza 1 Satış", kisi: 1, toplamKurus: tl(900) }, { magaza: "Mağaza 2", kisi: 3, toplamKurus: tl(100) }]);
    await islem(havuz, (q) => onayla(q, idler, y));
    await expect(islem(havuz, (q) => onayla(q, idler, y))).rejects.toMatchObject({ kod: "degismis" });
    const p = await performans(havuz, null, null);
    expect(p.kisiler.map((k) => [k.ad, k.calisiyor, k.personelId !== null, k.magaza, k.net[0], k.kota[0], k.kotaliNet[0]])).toEqual([["A Örnek", true, true, "Mağaza 1 Satış", tl(950), tl(1_000), tl(900)], ["B Örnek", false, true, "Mağaza 2", tl(10), 0, 0], ["Genel Kasa", false, false, "Mağaza 2", tl(40), 0, 0]]);
    expect(p.magazalar).toMatchObject([{ ad: "Mağaza 1 Satış", net: [tl(900)], kota: [tl(3_000)], satici: 1 }, { ad: "Mağaza 2", net: [tl(100)], kota: [0], satici: 3 }]);
    expect((await kisiAylari(havuz, "1001"))[0]).toMatchObject({ donem: "2026-10", magaza: "Mağaza 1 Satış", satisKurus: tl(1_000), iadeKurus: tl(100), netKurus: tl(900), kotaKurus: tl(1_000), basari: "0.9000", urun: 4, belge: 2 });
  });
  it("aynı ay yeniden yüklenince çoğalmaz, onaylanana kadar eskisi geçerlidir", async () => {
    await yaz(EKIM);
    const idler = await yaz({ ...EKIM, gunluk: [g("2026-10-03", "1001", "Personel A", "Mağaza 1", 700)] });
    const satis = (await dosyalar(havuz, idler)).find((d) => d.tur === "satis")!;
    expect([satis.toplamKurus, satis.oncekiKurus]).toEqual([tl(700), tl(1_000)]);
    expect(topla(await performans(havuz, null, null))).toBe(tl(1_000));
    await islem(havuz, (q) => onayla(q, idler, y));
    expect(topla(await performans(havuz, null, null))).toBe(tl(700));
    expect(await dosyalar(havuz)).toHaveLength(3);
  });
  it("birden çok ay taşıyan kota dosyası aylara ayrılır; ayı bilinmeyen dosya reddedilir", async () => {
    const k = (donem: string, kota: number) => ({ donem, sicil: "1002", ad: "Personel B", magaza: "Mağaza 2", kotaKurus: tl(kota) });
    await yaz({ kotalar: [k("2025-12", 500), k("2026-01", 600), k("", 1)] }, null, "ONAYLI");
    expect((await dosyalar(havuz)).filter((d) => d.tur === "kota").map((d) => [d.donem, d.toplamKurus, d.uyari !== ""])).toEqual([["2026-10", tl(1_000), false], ["2026-01", tl(600), true], ["2025-12", tl(500), true]]);
    await expect(yaz({ kotalar: [k("", 5)] })).rejects.toMatchObject({ kod: "ay-gerekli" });
    await expect(yaz({ gunluk: [], kotalar: [] })).rejects.toMatchObject({ kod: "bos-dosya" });
    expect((await performans(havuz, "2026-01", "2026-09")).aylar).toEqual(["2026-01"]);
  });
  it("mağaza dosyada iki satırsa kotası iki kat olmaz; sonradan birleşen iki yazılışta da olmaz", async () => {
    const m = (ad: string, adlar: string[], kota: number) => ({ ad, adlar, kotaKurus: tl(kota) });
    const satis = { gunluk: [g("2023-11-02", "1001", "Personel A", "Tekrar A", 100), g("2023-11-02", "1001", "Personel A", "Tekrar B", 50), g("2023-11-02", "1001", "Personel A", "Tekrar C", 50)] };
    const idler = await yaz({ ...satis, magazaKotalari: [m("Tekrar A", ["TKR-A"], 3_000), m("TKR-A", [], 3_000), m("Tekrar B", [], 500), m("Tekrar C", [], 500)] }, "2023-11", "ONAYLI");
    const kota = async () => { const d = (await dosyalar(havuz, idler)).find((x) => x.tur === "magaza")!; return { toplam: d.toplamKurus, uyari: d.uyari, magazalar: (await dosyaMagazalari(havuz, d.id)).map((x) => [x.magaza, x.toplamKurus]), performans: (await performans(havuz, "2023-11", "2023-11")).magazalar.map((x) => [x.ad, x.kota[0]]) }; };
    const once = await kota(), beklenen = [["Tekrar A", tl(3_000)], ["Tekrar B", tl(500)], ["Tekrar C", tl(500)]];
    expect(once).toMatchObject({ toplam: tl(4_000), magazalar: beklenen, performans: beklenen });
    expect(once.uyari).toMatch(/bir kez sayıldı: TKR-A/);
    const id = async (ad: string) => Number((await havuz.query("SELECT id FROM satis_magaza WHERE ad = $1", [ad])).rows[0].id);
    const [b, c] = [await id("Tekrar B"), await id("Tekrar C")];
    await islem(havuz, (q) => birlestir(q, c, b, y));
    expect(await kota()).toMatchObject({ toplam: tl(3_500), magazalar: beklenen.slice(0, 2), performans: beklenen.slice(0, 2) });
    for (const i of idler) await islem(havuz, (q) => sil(q, i, y));
  });
  it("dosyada iki ay satış varsa ikisi de yazılır", async () => {
    const idler = await yaz({ gunluk: [g("2024-05-02", "1001", "Personel A", "Mağaza 1", 10), g("2024-06-02", "1001", "Personel A", "Mağaza 1", 20)], satisOzeti: { satir: 90, okunamayan: 0, aylar: { "2024-05": 40, "2024-06": 50 } } }, null, "ONAYLI");
    expect((await dosyalar(havuz, idler)).map((d) => [d.donem, d.satir, d.toplamKurus])).toEqual([["2024-06", 50, tl(20)], ["2024-05", 40, tl(10)]]);
    for (const i of idler) await islem(havuz, (q) => sil(q, i, y));
    expect((await havuz.query("SELECT count(*)::int AS n FROM satis_gunluk WHERE tarih < '2025-01-01'")).rows[0].n).toBe(0);
  });
  it("mağaza birleştirme: toplam asıl mağazaya geçer, sonraki dosyada da aynı sayılır", async () => {
    await yaz({ gunluk: [g("2026-09-02", "1001", "Personel A", "Magaza-Bir", 25)], satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2026-09": 1 } } }, null, "ONAYLI");
    const m = (await performans(havuz, null, null)).magazalar, id = (ad: string) => m.find((x) => x.ad === ad)!.id;
    await islem(havuz, (q) => birlestir(q, id("Magaza-Bir"), id("Mağaza 1 Satış"), y));
    await yaz({ gunluk: [g("2026-08-02", "1001", "Personel A", "Magaza-Bir", 5)], satisOzeti: { satir: 1, okunamayan: 0, aylar: { "2026-08": 1 } } }, null, "ONAYLI");
    expect((await performans(havuz, null, null)).magazalar.find((x) => x.ad === "Mağaza 1 Satış")!.net).toEqual([0, 0, tl(5), tl(25), tl(700)]);
    await expect(islem(havuz, (q) => birlestir(q, id("Magaza-Bir"), id("Mağaza 2"), y))).rejects.toMatchObject({ kod: "gecersiz-girdi" });
  });
  it("ürün kırılımı: gün gün kişi, ay ay grup; birleşen mağaza ve onay kuralı aynı, silinince gider", async () => {
    const u = (gun: string, grup: string, cins: string, adet: number, net: number, iade = 0, kod = ""): UrunSatisi => [gun, "1001", "Personel A", "Magaza-Bir", grup, cins, kod, "", adet, tl(net + iade), tl(iade), tl(net)];
    const dosya = (urun: UrunSatisi[]): GecmisDosyasi => ({ gunluk: [g("2026-09-02", "1001", "Personel A", "Magaza-Bir", 23), g("", "1001", "Personel A", "Magaza-Bir", 2)], urunler: urun, satisOzeti: { satir: 4, okunamayan: 0, aylar: { "2026-09": 4 } } });
    const eski = (await dosyalar(havuz, await yaz(dosya([u("2026-09-02", "Çanta", "Kadın", 9, 9)]), null, "ONAYLI")))[0]!.id;
    const idler = await yaz(dosya([u("2026-09-02", "Ayakkabı", "Erkek", 1, 20, 5), u("2026-09-02", "Ayakkabı", "Erkek", 1, 3), u("", "Çanta", "Kadın", 1, 2, 0, "AB-1")]));
    expect((await kisiGunleri(havuz, "1001", "2026-09")).map((x) => x.adet)).toEqual([9]);   // onaya kadar eskisi
    await islem(havuz, (q) => onayla(q, idler, y));
    expect(await kisiGunleri(havuz, "1001", "2026-09")).toEqual([
      { tarih: "2026-09-01", magaza: "Mağaza 1 Satış", grup: "Çanta", cinsiyet: "Kadın", urun: "AB-1", adet: 1, iadeKurus: 0, netKurus: tl(2) },
      { tarih: "2026-09-02", magaza: "Mağaza 1 Satış", grup: "Ayakkabı", cinsiyet: "Erkek", urun: "", adet: 2, iadeKurus: tl(5), netKurus: tl(23) }]);
    expect(await urunler(havuz, "2026-09", null)).toEqual({ aylar: ["2026-09"], gruplar: [{ grup: "Ayakkabı", cinsiyet: "Erkek", adet: [2], net: [tl(23)] }, { grup: "Çanta", cinsiyet: "Kadın", adet: [1], net: [tl(2)] }] });
    expect((await havuz.query("SELECT count(*)::int AS n FROM satis_gunluk_urun WHERE dosya_id = $1", [eski])).rows[0].n).toBe(0);
    expect((await havuz.query("SELECT DISTINCT ad FROM v_satis_urun")).rows).toEqual([{ ad: "Personel A" }, ]);
  });
  it("Primler'de elle verilen kota dosyadakinin yerine geçer; sorgu görünümü ve şablonlar çalışır", async () => {
    const c = (await havuz.query("INSERT INTO prim_calisma (yil, ay, olusturan) VALUES (2026, 10, 't') RETURNING id")).rows[0].id;
    const m = (await havuz.query("INSERT INTO prim_magaza (calisma_id, ad) VALUES ($1, 'Mağaza 1') RETURNING id", [c])).rows[0].id;
    await havuz.query("INSERT INTO prim_degisiklik (calisma_id, personel_id, hucre, magaza_id, verilen, kaydeden) SELECT $1, id, 'kot', $2, '140000', 't' FROM personel WHERE sicil_no = '1001'", [c, m]);
    expect((await havuz.query("SELECT net_tl::float AS net, kota_tl::float AS kota, basari::float AS b FROM v_satis_performans WHERE sicil = '1001' AND ay = 10 AND kota_tl > 0")).rows).toEqual([{ net: 700, kota: 1400, b: 0.5 }]);
    for (const s of (await havuz.query("SELECT sql FROM sorgu_sablonu WHERE klasor = 'Satış'")).rows) expect((await havuz.query(s.sql.replace(":yil", "2026").replace(":ay", "9").replace(":sicil", "'1001'"))).rowCount, s.sql).toBeGreaterThan(0);
  });
  it("geçmiş yüklemesi: 12 aylık kitapta her ay ayrı ay; otomatik kuralda küçük paylı aylar en kalabalık aya katılır", async () => {
    const aylar = Array.from({ length: 12 }, (_, i) => `2021-${String(i + 1).padStart(2, "0")}`);
    const kitap = (): GecmisDosyasi => ({ gunluk: aylar.map((a, i) => g(`${a}-10`, "1001", "Personel A", "Mağaza 1", 100 + i)), satisOzeti: { satir: 12, okunamayan: 0, aylar: Object.fromEntries(aylar.map((a) => [a, 1])) } });
    const idler = await islem(havuz, (q) => gecmiseYaz(q, kitap(), "yil.xlsx", null, "BEKLİYOR", y, { gecmis: { izi: "kitap-yil" } }));
    expect((await dosyalar(havuz, idler)).map((d) => [d.donem, d.toplamKurus]).sort()).toEqual(aylar.map((a, i) => [a, tl(100 + i)]));
    for (const i of idler) await islem(havuz, (q) => sil(q, i, y));
    const otomatik = await yaz(kitap());                       // eski kural: 12 eşit ay %10'un altında kalır, hepsi tek aya yazılır
    expect(await dosyalar(havuz, otomatik)).toHaveLength(1);
    for (const i of otomatik) await islem(havuz, (q) => sil(q, i, y));
  });
  it("geçmiş yüklemesi: ay iki kitaba bölünmüşse parçalar toplanır, aynı kitap ikinci kez sayılmaz, onaylı ay uyarılır", async () => {
    const yazG = (d: GecmisDosyasi, ad: string, izi: string) => islem(havuz, (q) => gecmiseYaz(q, d, ad, null, "BEKLİYOR", y, { gecmis: { izi } }));
    const ozet = (n: number) => ({ satir: n, okunamayan: 0, aylar: { "2022-03": n } });
    const u = (gun: string, adet: number, net: number): UrunSatisi => [gun, "1001", "Personel A", "Mağaza 1", "Çanta", "Kadın", "K1", "Ürün", adet, tl(net), 0, tl(net)];
    const A: GecmisDosyasi = { gunluk: [g("2022-03-30", "1001", "Personel A", "Mağaza 1", 100), g("2022-03-31", "1001", "Personel B".replace("B", "A"), "Mağaza 1", 10)], urunler: [u("2022-03-30", 2, 100), u("2022-03-31", 1, 10)], satisBelgeleri: [{ magaza: "Mağaza 1", faturaAdedi: 2, urunAdedi: 3, donem: "2022-03" }], satisOzeti: ozet(5) };
    const B: GecmisDosyasi = { gunluk: [g("2022-03-31", "1001", "Personel A", "Mağaza 1", 5), g("2022-03-31", "1002", "Personel B", "Mağaza 2", 7)], urunler: [u("2022-03-31", 1, 5)], satisBelgeleri: [{ magaza: "Mağaza 1", faturaAdedi: 1, urunAdedi: 1, donem: "2022-03" }], satisOzeti: ozet(3) };
    const a = await yazG(A, "ilk.xlsx", "izi-A"), b = await yazG(B, "ikinci.xlsx", "izi-B");
    expect(b).toEqual(a);                                       // aynı bekleyen küme
    const k = (await dosyalar(havuz, a))[0]!;
    expect([k.donem, k.durum, k.satir, k.toplamKurus, k.dosyaAdi]).toEqual(["2022-03", "BEKLİYOR", 8, tl(122), "ilk.xlsx + ikinci.xlsx"]);
    expect((await havuz.query("SELECT tarih::text, net_kurus::int AS n FROM satis_gunluk WHERE dosya_id = $1 AND kisi = '1001' ORDER BY tarih", [a[0]])).rows).toEqual([{ tarih: "2022-03-30", n: tl(100) }, { tarih: "2022-03-31", n: tl(15) }]);
    expect((await havuz.query("SELECT fatura_adedi, urun_adedi FROM satis_magaza_belge WHERE dosya_id = $1", [a[0]])).rows).toEqual([{ fatura_adedi: 3, urun_adedi: 4 }]);
    // aynı kitabı ikinci kez eklemek hiçbir şeyi değiştirmez
    await expect(yazG(B, "ikinci.xlsx", "izi-B")).rejects.toMatchObject({ kod: "zaten-yuklu" });
    expect((await dosyalar(havuz, a))[0]!.toplamKurus).toBe(tl(122));
    expect((await havuz.query("SELECT SUM(net_kurus)::int AS n FROM satis_ay_kisi WHERE dosya_id = $1", [a[0]])).rows[0].n).toBe(tl(122));
    expect((await havuz.query("SELECT adet::int, net_kurus::int AS n FROM satis_ay_urun_grubu WHERE dosya_id = $1", [a[0]])).rows).toEqual([{ adet: 4, n: tl(115) }]);
    await islem(havuz, (q) => onayla(q, a, y));
    await expect(yazG(B, "ikinci.xlsx", "izi-B")).rejects.toMatchObject({ kod: "zaten-yuklu" });   // onaydan sonra da sayılmaz
    expect((await havuz.query("SELECT COUNT(*)::int AS n FROM satis_dosya WHERE yil = 2022 AND ay = 3")).rows[0].n).toBe(1);
    // onaylı ayın yeni parçası onayın yerine geçeceği için uyarı ile gelir
    const c = await yazG({ gunluk: [g("2022-03-15", "1001", "Personel A", "Mağaza 1", 1)], satisOzeti: ozet(1) }, "ucuncu.xlsx", "izi-C");
    expect((await dosyalar(havuz, c))[0]!.uyari).toMatch(/zaten onaylı \(ilk\.xlsx \+ ikinci\.xlsx\).*YERİNE/);
    for (const i of [...a, ...c]) await islem(havuz, (q) => sil(q, i, y));
  });
  it("aylık özet ayrıntıyla birebir tutar (kişi × mağaza, ürün grubu)", async () => {
    const fark = async (sql: string) => (await havuz.query(sql)).rows;
    expect(await fark(`SELECT dosya_id, kisi, magaza_id, SUM(urun_adedi)::bigint AS u, SUM(belge_adedi)::bigint AS b, SUM(satis_kurus)::bigint AS s, SUM(iade_kurus)::bigint AS i, SUM(net_kurus)::bigint AS n FROM satis_gunluk GROUP BY 1,2,3
      EXCEPT SELECT dosya_id, kisi, magaza_id, urun_adedi, belge_adedi, satis_kurus, iade_kurus, net_kurus FROM satis_ay_kisi`)).toEqual([]);
    expect(await fark(`SELECT dosya_id, kisi, magaza_id, urun_adedi, belge_adedi, satis_kurus, iade_kurus, net_kurus FROM satis_ay_kisi
      EXCEPT SELECT dosya_id, kisi, magaza_id, SUM(urun_adedi)::bigint, SUM(belge_adedi)::bigint, SUM(satis_kurus)::bigint, SUM(iade_kurus)::bigint, SUM(net_kurus)::bigint FROM satis_gunluk GROUP BY 1,2,3`)).toEqual([]);
    expect(await fark(`SELECT x.dosya_id, u.grup, u.cinsiyet, SUM(x.adet)::bigint, SUM(x.satis_kurus)::bigint, SUM(x.iade_kurus)::bigint, SUM(x.net_kurus)::bigint FROM satis_gunluk_urun x JOIN satis_urun u ON u.id = x.urun_id GROUP BY 1,2,3
      EXCEPT SELECT dosya_id, grup, cinsiyet, adet, satis_kurus, iade_kurus, net_kurus FROM satis_ay_urun_grubu`)).toEqual([]);
    expect((await havuz.query("SELECT COUNT(*)::int AS n FROM satis_ay_urun_grubu WHERE dosya_id NOT IN (SELECT dosya_id FROM satis_gunluk_urun)")).rows[0].n).toBe(0);
  });
  it("kanallar: okuma prim.oku, yazma prim.yaz ister", () => {
    const l = Object.entries(KANAL_IZIN).filter(([k]) => k.startsWith("satis:"));
    expect(l).toHaveLength(10);
    expect(JSON.stringify(Object.fromEntries(l)["satis:onayla"])).toContain("prim.yaz");
  });
});
const topla = (p: Awaited<ReturnType<typeof performans>>) => p.magazalar.reduce((t, m) => t + m.net.reduce((a, b) => a + b, 0), 0);
