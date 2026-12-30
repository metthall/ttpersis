/** Otomasyon motoru, kanalları ve onay kutusu — gerçek PostgreSQL, uydurma deneme verisi. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKIS_SABLONLARI, baglantiIslemi, DUGUMLER, OLAYLAR, TARIH_KONULARI, varsayilanAyar, type AkisCizimi, type AkisOnerisi, type AkisOzeti, type CalismaDetayi, type DenemeSonucu, type HataAyari } from "@bordro/db/akis";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { DENEME_PAROLASI, denemeVerisiYukle } from "../src/deneme-veri.js";
import { VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { KAYNAK_KODLARI } from "../src/otomasyon/kaynaklar.js";
import { IZLEMELER } from "../src/otomasyon/olaylar.js";
import { OtomasyonMotoru } from "../src/otomasyon/motor.js";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PAROLA = "Sifre-Deneme-4471";

type Adim = [id: string, tur: string, ayar?: Record<string, unknown>, ek?: { hata?: HataAyari; kapali?: boolean }];
/** Kısa yazım: adımlar + "a>b" ya da "a:cikis>b" bağları */
const ciz = (adimlar: Adim[], baglar: string[]): AkisCizimi => ({
  nodes: adimlar.map(([id, tur, ayar, ek]) => ({ id, data: { tur, ayar: { ...varsayilanAyar(tur), ...ayar }, ...ek } })),
  edges: baglar.map((b) => { const [s, target] = b.split(">") as [string, string], [source, h] = s.split(":") as [string, string?]; return { id: b, source, target, sourceHandle: h ?? "cikis" }; }),
});
const kosul = (alan: string, op: string, deger: string) => ({ kosullar: { bagla: "ve", satirlar: [{ alan, op, deger }] } });

describe.skipIf(!process.env.TT_DB_PASSWORD)("Otomasyon — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, s: ReturnType<typeof sunucuOlustur>, taban = "", admin = "", okur = "", onayci = "", sorumlu = "", fA = 0, fB = 0, p1 = 0, adminId = 0;
  const sema = `t_oto_${Date.now().toString(36)}`, isci = new PythonIsci();
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const ok = async <T>(b: string, kanal: string, ...a: unknown[]): Promise<T> => { const r = await rpc(b, kanal, ...a); expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200); return (r.json?.sonuc ?? null) as T; };
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const giris = async (kullaniciAdi: string, parola: string): Promise<string> => (await http("POST", "/api/oturum", undefined, { kullaniciAdi, parola })).json.belirtec;
  async function kullanici(ad: string, izinler: string[], firmalar: number[]): Promise<string> {
    const grup = await http("POST", "/api/izin-gruplari", admin, { ad: `Grup ${ad}`, izinler: Object.fromEntries(izinler.map((i) => [i, "ver"])) }), rol = ad.toUpperCase().replace(".", "");
    const rl = await http("POST", "/api/roller", admin, { kod: rol, ad, gruplar: [grup.json.id] }); expect(rl.durum, JSON.stringify([grup.json, rl.json])).toBe(201);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await giris(ad, o.json.geciciParola);
    await http("POST", "/api/ben/parola", g, { eski: o.json.geciciParola, yeni: PAROLA });
    return giris(ad, PAROLA);
  }
  /** Akışı kaydedip yayımlar. */
  async function kur(ad: string, taslak: AkisCizimi, firmaId: number | null = null, b = admin): Promise<number> {
    const id = await ok<number>(b, "otomasyon:akisKaydet", { ad, firmaId, taslak });
    await ok(b, "otomasyon:akisYayimla", id);
    return id;
  }
  const calistir = async (id: number, girdiler?: Record<string, unknown>): Promise<number> => { const n = await ok<number>(admin, "otomasyon:calistir", id, girdiler ?? {}); await s.otomasyon.sakinles(); return n; };
  const calisma = (id: number) => ok<CalismaDetayi>(admin, "otomasyon:calisma", id);
  const sonCalisma = async (akisId: number): Promise<CalismaDetayi> => { await s.otomasyon.sakinles(); return calisma(Number((await sql("SELECT max(id) AS id FROM otomasyon_calismasi WHERE akis_id = $1", [akisId]))[0].id)); };
  const acik = async (akisId: number, b = admin) => (await ok<AkisOnerisi[]>(b, "otomasyon:oneriler", true)).filter((o) => o.akisId === akisId);
  const izinEkle = async (bas: string, bit: string, tur = "YILLIK") => {
    await http("POST", "/api/kilit", admin, { firmaId: fA, yil: Number(bas.slice(0, 4)), ay: Number(bas.slice(5, 7)) });
    const r = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: p1, tur, baslangic: bas, bitis: bit, gun: 3 });
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    await s.otomasyon.sakinles();
  };

  beforeAll(async () => {
    process.env.TT_OTOMASYON_ZAMANLAYICI = "0"; // zamanlayıcı elle sürülür (s.otomasyon.tik)
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    await denemeVerisiYukle(havuz);
    [fA, fB] = (await sql("SELECT id FROM firma ORDER BY kod")).map((x) => Number(x.id)) as [number, number];
    p1 = Number((await sql("SELECT id FROM personel WHERE firma_id = $1 AND isten_cikis IS NULL ORDER BY id LIMIT 1", [fA]))[0].id);
    adminId = Number((await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'deneme.yonetici'"))[0].id);
    // Eski kurallar sunucu açılırken akışa çevrilir
    const eski = { nodes: [{ id: "t", data: { tur: "tetik", tetik: "izin" } }, { id: "k", data: { tur: "kosul", kosul: { degisken: "izinTuru", op: "=", deger: "YILLIK" } } }, { id: "e", data: { tur: "eylem", eylem: { tur: "gorev", metin: "{adSoyad} izni: {izinGunu} gün, {baslangic}", gun: 2 } } }],
      edges: [{ id: "e1", source: "t", target: "k" }, { id: "e2", source: "k", target: "e", sourceHandle: "evet" }] };
    await sql("INSERT INTO otomasyon_kurali (firma_id, ad, tetik, aktif, akis, olusturan_id) VALUES ($1,'Eski izin kuralı','izin',TRUE,$2,$3), ($1,'Bozuk','izin',TRUE,'{\"nodes\":5}',$3), ($1,'Kapalı kural','izin',FALSE,$2,$3)", [fA, JSON.stringify(eski), adminId]);
    s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 }, isci });
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await giris("deneme.yonetici", DENEME_PAROLASI);
    okur = await kullanici("oto.okur", ["firma.oku", "otomasyon.oku", "personel.oku"], [fA]);
    onayci = await kullanici("oto.onayci", ["firma.oku", "otomasyon.oku", "otomasyon.onayla", "personel.oku"], [fA]);
    sorumlu = await kullanici("oto.sorumlu", ["firma.oku", "otomasyon.oku", "otomasyon.yaz", "otomasyon.onayla", "personel.oku", "izin.oku", "calisma.oku"], [fB]);
  }, 180_000);
  afterAll(async () => {
    delete process.env.TT_OTOMASYON_ZAMANLAYICI;
    await s?.durdur(); await isci.durdur(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("her otomasyon:* kanalının izin kaydı var; katalogdaki her adımın sunucuda karşılığı var", () => {
    const l = (o: object) => Object.keys(o).filter((k) => k.startsWith("otomasyon:")).sort();
    expect(l(KANAL_IZIN)).toEqual(l(KANALLAR));
    expect(l(KANALLAR).length).toBe(19);
    expect([...KAYNAK_KODLARI].sort()).toEqual(DUGUMLER.filter((d) => d.grup === "veri").map((d) => d.kod).sort());
    expect(Object.keys(IZLEMELER).sort()).toEqual(OLAYLAR.filter((o) => o.izlenir).map((o) => o.kod).sort());
  });

  it("eski kural akışa çevrilir, olayda aynı öneriyi üretir, onayda görev açılır; bozuk kural hiçbir şeyi bozmaz", async () => {
    const akislar = await ok<AkisOzeti[]>(admin, "otomasyon:akislar"), a = akislar.find((x) => x.ad === "Eski izin kuralı")!;
    expect(a).toMatchObject({ acik: true, surum: 1, tetik: "olay", olay: "izin", firmaId: fA, benim: true });
    expect(akislar.find((x) => x.ad === "Kapalı kural")).toMatchObject({ acik: false, surum: null });
    expect(akislar.some((x) => x.ad === "Bozuk")).toBe(false);
    expect(await sql("SELECT aktif FROM otomasyon_kurali WHERE ad = 'Eski izin kuralı'")).toEqual([{ aktif: false }]);
    await izinEkle("2027-03-10", "2027-03-12");
    const o = await acik(a.id);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ durum: "BEKLİYOR", vade: "2027-03-12", yanitlayabilir: true });
    expect(o[0]!.eylem.metin).toMatch(/^Deneme Personel \d+ izni: \d+ gün, 10\.03\.2027$/);
    await izinEkle("2027-04-01", "2027-04-02", "RAPOR"); // koşul tutmaz
    expect(await acik(a.id)).toHaveLength(1);
    // Okur yanıtlayamaz ve tutarları görmez
    const g = (await acik(a.id, okur))[0]!;
    expect(g.yanitlayabilir).toBe(false); expect(g.degerler.ucret).toBeUndefined(); expect(o[0]!.degerler.ucret).toMatch(/^\d+\.\d{2}$/);
    expect((await rpc(okur, "otomasyon:karar", o[0]!.id, "onayla")).durum).toBe(403);
    expect(await ok(admin, "otomasyon:karar", o[0]!.id, "onayla")).toMatchObject({ durum: "UYGULANDI" });
    expect(await sql("SELECT g.durum, g.son_tarih::text AS son, a.tur FROM calisma_gorev g JOIN calisma_alani a ON a.id = g.alan_id WHERE g.baslik = $1", [o[0]!.eylem.metin])).toEqual([{ durum: "YAPILACAK", son: "2027-03-12", tur: "KISISEL" }]);
    expect((await rpc(admin, "otomasyon:karar", o[0]!.id, "onayla")).durum).toBe(422);
    expect((await sonCalisma(a.id)).durum).toBe("BİTTİ");
    await ok(admin, "otomasyon:akisSil", a.id);
  });

  it("taslak ve yayın: eksik taslak kaydedilir ama yayımlanmaz; izin ve firma sınırı; çalışan sürüm taslaktan etkilenmez", async () => {
    const eksik = await ok<number>(admin, "otomasyon:akisKaydet", { ad: "Eksik", firmaId: null, taslak: ciz([["t", "olay", { olay: "izin" }]], []) });
    const y = await rpc(admin, "otomasyon:akisYayimla", eksik);
    expect(y.durum).toBe(422); expect(y.json.mesaj).toContain("Tetikleyiciden sonra adım yok");
    expect((await rpc(okur, "otomasyon:akisKaydet", { ad: "x", firmaId: fA, taslak: ciz([], []) })).durum).toBe(403);
    expect((await rpc(sorumlu, "otomasyon:akisKaydet", { ad: "x", firmaId: fA, taslak: ciz([], []) })).durum).toBe(403);
    expect((await rpc(sorumlu, "otomasyon:akis", eksik)).durum).toBe(403);
    // Sorumlunun bordro izni yok: akış onun yetkisiyle çalışacağından yayımlayamaz
    const b = await ok<number>(sorumlu, "otomasyon:akisKaydet", { ad: "Bordrolu", firmaId: fB, taslak: ciz([["t", "zaman"], ["b", "bordrolar", { kimin: "hepsi", firma: "tumu" }], ["u", "uyari", { metin: "{adSoyad}" }]], ["t>b", "b>u"]) });
    const r = await rpc(sorumlu, "otomasyon:akisYayimla", b);
    expect(r.durum).toBe(403); expect(r.json.mesaj).toContain("bordro.oku");
    const id = await kur("Sürümlü", ciz([["t", "elle"], ["u", "uyari", { metin: "birinci" }]], ["t>u"]));
    await ok(admin, "otomasyon:akisKaydet", { id, ad: "Sürümlü", firmaId: null, taslak: ciz([["t", "elle"], ["u", "uyari", { metin: "ikinci" }]], ["t>u"]) });
    expect((await ok<AkisOzeti[]>(admin, "otomasyon:akislar")).find((x) => x.id === id)!.taslakFarkli).toBe(true);
    await calistir(id);
    expect((await acik(id)).map((o) => o.eylem.metin)).toEqual(["birinci"]);
    expect(await ok(admin, "otomasyon:akisYayimla", id)).toEqual({ surum: 2 });
    await calistir(id);
    expect((await acik(id)).map((o) => o.eylem.metin).sort()).toEqual(["birinci", "ikinci"]);
    expect((await ok<AkisCizimi>(admin, "otomasyon:akisSurum", id, 1)).nodes[1]!.data.ayar.metin).toBe("birinci");
    // Toplu karar
    const t = await ok<{ tamam: number; hatalar: unknown[] }>(admin, "otomasyon:topluKarar", (await acik(id)).map((o) => o.id), "onayla");
    expect(t).toMatchObject({ tamam: 2, hatalar: [] });
    expect((await sql("SELECT 1 FROM denetim_izi WHERE tablo = 'otomasyon_akisi' AND olay = 'OTOMASYON_YAYIM'")).length).toBeGreaterThan(1);
  });

  it("onay ve soru: akış bekler, karara göre yol ayrılır; yöneltilen kişi yanıtlar; süre dolunca kendi yolundan gider; birleştir hepsini bekler", async () => {
    const onayciId = Number((await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'oto.onayci'"))[0].id);
    const id = await kur("Sorulu", ciz([["t", "elle", { girdiler: [{ ad: "konu", etiket: "Konu", tip: "metin", zorunlu: true }] }], ["o", "onay", { baslik: "{konu} uygun mu?", atanan: onayciId }], ["s", "sor", { baslik: "Hangisi?", secenekler: ["A", "B"], sureGun: 2 }],
      ["b", "birlestir"], ["u", "uyari", { metin: "{konu} / {yanitlayan} / {cevap}" }], ["r", "uyari", { metin: "red: {yanitNotu}" }], ["z", "uyari", { metin: "süre doldu" }]],
    ["t>o", "t>s", "o:onaylandi>b", "s:s1>b", "b>u", "o:reddedildi>r", "s:sureDoldu>z"]));
    expect((await rpc(admin, "otomasyon:calistir", id, {})).json.mesaj).toBe("Konu boş");
    const c1 = await calistir(id, { konu: "Tatil" });
    expect((await calisma(c1)).durum).toBe("BEKLİYOR");
    let l = await acik(id);
    const onay = l.find((o) => o.eylem.tur === "onay")!, soru = l.find((o) => o.eylem.tur === "sor")!;
    expect(onay.eylem.metin).toBe("Tatil uygun mu?");
    // Yöneltilen kişi: yalnız otomasyon.oku yeter
    await ok(onayci, "otomasyon:karar", onay.id, "onayla", { not: "olur" });
    await s.otomasyon.sakinles();
    expect((await calisma(c1)).durum).toBe("BEKLİYOR"); // birleştir soruyu bekliyor
    expect((await rpc(admin, "otomasyon:karar", soru.id, "onayla")).durum).toBe(422);
    await ok(admin, "otomasyon:karar", soru.id, "onayla", { secenek: 1 });
    expect((await sonCalisma(id)).durum).toBe("BİTTİ");
    expect((await acik(id)).map((o) => o.eylem.metin)).toEqual(["Tatil / Deneme Yönetici / B".replace("Deneme Yönetici", (await sql("SELECT ad_soyad FROM kullanici WHERE id = $1", [adminId]))[0].ad_soyad)]);
    await ok(admin, "otomasyon:topluKarar", (await acik(id)).map((o) => o.id), "onayla");
    // Süre dolar, onay reddedilir
    const c2 = await calistir(id, { konu: "İkinci" });
    await sql("UPDATE otomasyon_onerisi SET son_zaman = now() - interval '1 minute' WHERE calisma_id = $1 AND son_zaman IS NOT NULL", [c2]);
    l = await acik(id);
    expect((await rpc(admin, "otomasyon:karar", l.find((o) => o.eylem.tur === "sor")!.id, "onayla", { secenek: 0 })).json.mesaj).toContain("süresi dolmuş");
    await ok(onayci, "otomasyon:karar", l.find((o) => o.eylem.tur === "onay")!.id, "reddet", { not: "hayır" });
    expect((await sonCalisma(id)).durum).toBe("BİTTİ");
    expect((await acik(id)).map((o) => o.eylem.metin).sort()).toEqual(["red: hayır", "süre doldu"]);
    // İlerlemiş karar geri alınmaz
    expect((await rpc(onayci, "otomasyon:karar", l.find((o) => o.eylem.tur === "onay")!.id, "geriAl")).durum).toBe(422);
    // Durdurulan çalışmanın soruları düşer
    const c3 = await calistir(id, { konu: "Üçüncü" });
    await ok(admin, "otomasyon:calismaDurdur", c3);
    expect((await calisma(c3)).durum).toBe("DURDURULDU");
    expect(await sql("SELECT DISTINCT durum FROM otomasyon_onerisi WHERE calisma_id = $1", [c3])).toEqual([{ durum: "DÜŞTÜ" }]);
  });

  it("onaysız eylem sahibin yetkisiyle hemen yapılır; onaylı ödeme, izin, avans ve bordro önerisi ancak onayla yazılır", async () => {
    const say = async (t: string) => Number((await sql(`SELECT count(*)::int AS n FROM ${t}`))[0].n);
    const id = await kur("Eylemler", ciz([["t", "elle", { girdiler: [{ ad: "personelId", etiket: "Personel", tip: "sayi" }, { ad: "tutar", etiket: "Tutar", tip: "para" }, { ad: "bas", etiket: "Baş", tip: "tarih" }] }], ["k", "personelKarti"],
      ["g", "gorev", { metin: "Ara: {adSoyad}" }], ["n", "not", { metin: "Not", aciklama: "{adSoyad}" }], ["v", "takvim", { metin: "Toplantı {adSoyad}", tarih: "bas" }],
      ["o", "odeme", { metin: "Prim {adSoyad}", tutar: "tutar" }], ["i", "izinKaydi", { tur: "MAZERET", baslangic: "bas", bitis: "bas" }], ["a", "avansKaydi", { tutar: "tutar" }], ["b", "bordroKalemi", { kalem: "Otomasyon Primi", tutar: "tutar" }], ["u", "uyari", { metin: "tamam: {sonuc}" }]],
    ["t>k", "k>g", "g>n", "n>v", "k>o", "k>i", "k>a", "k>b", "o>u"]));
    const once = { odeme: await say("finans_odeme"), izin: await say("personel_izni"), avans: await say("avans"), oneri: await say("modul_onerisi") };
    const c = await calistir(id, { personelId: p1, tutar: "1.250,50", bas: "2027-02-08" }), d = await calisma(c);
    expect(d.durum, JSON.stringify(d.hata)).toBe("BEKLİYOR");
    expect(await sql("SELECT u.kullanici_adi FROM calisma_gorev g JOIN kullanici u ON u.id = g.atanan_id WHERE g.baslik LIKE 'Ara: Deneme%'")).toEqual([{ kullanici_adi: "deneme.yonetici" }]);
    expect(d.adimlar.find((x) => x.dugum === "g")!.cikanOrnek.cikis![0]!.sonuc).toMatch(/^Görev #\d+$/);
    expect({ odeme: await say("finans_odeme"), izin: await say("personel_izni"), avans: await say("avans"), oneri: await say("modul_onerisi") }).toEqual(once);
    await sql("INSERT INTO odeme_tanimi (ad, baslangic) VALUES ('Otomasyon Primi', '2026-01')");
    const l = await acik(id), ver = (tur: string) => l.find((o) => o.eylem.tur === tur)!;
    expect(ver("odeme").eylem.ozet).toContainEqual(["Tutar", "1.250,50 TL"]);
    for (const tur of ["odeme", "izinKaydi", "avansKaydi", "bordroKalemi"]) { const r = await rpc(admin, "otomasyon:karar", ver(tur).id, "onayla"); expect(r.durum, `${tur}: ${JSON.stringify(r.json)}`).toBe(200); }
    expect(await sql("SELECT tur, durum, tutar_kurus::int AS t FROM finans_odeme WHERE baslik LIKE 'Prim Deneme%'")).toEqual([{ tur: "DIGER", durum: "PLANLANDI", t: 125050 }]);
    expect(await sql("SELECT tur FROM personel_izni WHERE baslangic = '2027-02-08'")).toEqual([{ tur: "MAZERET" }]);
    expect(await sql("SELECT tutar_kurus::int AS t FROM avans WHERE aciklama LIKE '%Otomasyon: Eylemler%'")).toEqual([{ t: 125050 }]);
    expect(await sql("SELECT durum, net_kurus::int AS t FROM modul_onerisi WHERE kaynak_modul = 'otomasyon'")).toEqual([{ durum: "onerildi", t: 125050 }]);
    // Onay için alınan ay kilidi bırakılmıştır
    expect(await sql("SELECT 1 FROM donem_kilidi WHERE yil = 2027 AND ay = 2")).toEqual([]);
    expect((await sonCalisma(id)).durum).toBe("BİTTİ");
    expect((await acik(id)).map((o) => o.eylem.metin)[0]).toMatch(/^tamam: Ödeme planı #\d+$/);
  });

  it("hata: yeniden dener, hata yolundan gider, atlar ya da durur; sürdürünce yalnız hatalı kayıt yapılır; sahibine haber verilir", async () => {
    const adimlar = (hata?: HataAyari): Adim[] => [["t", "elle"], ["p", "personeller", { firma: "tumu" }], ["i", "sinirla", { adet: 3 }], ["h", "hesapla", { alanlar: [{ ad: "x", tip: "sayi", formul: "100 / ({personelId} - ref)".replace("ref", String(p1)) }] }, { hata }], ["u", "uyari", { metin: "iyi {adSoyad}" }], ["e", "uyari", { metin: "hata {hataMesaji}" }]];
    const bag = ["t>p", "p>i", "i>h", "h>u"];
    const dal = await kur("Hata dalı", ciz(adimlar({ deneme: 0, bekleDk: 1, sonra: "dal" }), [...bag, "h:hata>e"]));
    await calistir(dal);
    expect((await acik(dal)).map((o) => o.eylem.metin.slice(0, 4)).sort()).toEqual(["hata", "iyi ", "iyi "]);
    const atla = await kur("Atla", ciz(adimlar({ deneme: 0, bekleDk: 1, sonra: "devam" }).slice(0, 5), bag));
    expect((await calisma(await calistir(atla))).durum).toBe("BİTTİ");
    expect(await acik(atla)).toHaveLength(2);
    const dur = await kur("Dur", ciz(adimlar({ deneme: 1, bekleDk: 1, sonra: "dur" }).slice(0, 5), bag)), c = await calistir(dur);
    let d = await calisma(c);
    expect(d.durum).toBe("BEKLİYOR"); expect(d.bekleyenler).toMatchObject([{ dugum: "h", adet: 1, tur: "sure" }]); // yeniden deneme
    const simdiyeAl = () => sql("UPDATE otomasyon_calismasi SET uyanma = now(), durum_verisi = replace(durum_verisi::text, durum_verisi->'bekleyen'->0->>'uyanma', '2020-01-01T00:00:00Z')::jsonb WHERE id = $1", [c]);
    await simdiyeAl(); s.otomasyon.pompala(); await s.otomasyon.sakinles();
    d = await calisma(c);
    expect(d).toMatchObject({ durum: "HATA", hataDugumu: "h" }); expect(d.hata).toMatch(/sıfır/i);
    expect((await acik(dur)).map((o) => o.eylem.metin).filter((m) => m.startsWith("iyi"))).toHaveLength(2);
    expect((await acik(dur)).some((o) => o.eylem.metin === "“Dur” akışı durdu")).toBe(true);
    expect((await ok<{ hatali: number }>(admin, "otomasyon:acikSayisi")).hatali).toBeGreaterThan(0);
    await ok(admin, "otomasyon:surdur", c); await s.otomasyon.sakinles();
    d = await calisma(c);
    expect(d.adimlar.at(-1)).toMatchObject({ dugum: "h", giren: 1 }); // yalnız hatalı kayıt yeniden denendi
    expect((await rpc(admin, "otomasyon:surdur", dal)).durum).not.toBe(200);
  });

  it("sunucu kapanırsa: bekleyen akış sürer; yazan adım yarıda kaldıysa yapılanlar korunur ve insan sürdürür", async () => {
    const id = await kur("Kapanma", ciz([["t", "elle"], ["p", "personeller", { firma: "tumu" }], ["i", "sinirla", { adet: 3 }], ["g", "gorev", { metin: "Kapanma {adSoyad}" }], ["l", "liste"], ["u", "uyari", { metin: "{kayitSayisi} görev" }]], ["t>p", "p>i", "i>g", "g>l", "l>u"]));
    const c = await calistir(id);
    expect((await calisma(c)).durum).toBe("BİTTİ");
    // Üç kayıttan biri yapılmışken kapanmış gibi göster
    const a = (await sql("SELECT id, giren_ornek, cikan_ornek FROM otomasyon_adimi WHERE calisma_id = $1 AND dugum_id = 'g'", [c]))[0];
    await sql("DELETE FROM otomasyon_adimi WHERE calisma_id = $1 AND id > $2", [c, a.id]);
    await sql("UPDATE otomasyon_adimi SET durum = 'ÇALIŞIYOR', bitis = NULL, biten = $2 WHERE id = $1", [a.id, JSON.stringify(a.cikan_ornek.cikis.slice(0, 1))]);
    await sql("UPDATE otomasyon_calismasi SET durum = 'ÇALIŞIYOR', bitis = NULL, durum_verisi = $2 WHERE id = $1", [c, JSON.stringify({ kuyruk: [{ dugum: "g", ogeler: a.giren_ornek }], bekleyen: [] })]);
    await sql("DELETE FROM calisma_gorev WHERE baslik LIKE 'Kapanma%' AND id <> (SELECT min(id) FROM calisma_gorev WHERE baslik LIKE 'Kapanma%')");
    const t = (s.otomasyon as unknown as { baglam: OtomasyonMotoru["baglam"] }).baglam({} as never, []), yeni = new OtomasyonMotoru(t);
    await yeni.baslat({ TT_OTOMASYON_ZAMANLAYICI: "0" }); await yeni.sakinles();
    let d = await calisma(c);
    expect(d.durum).toBe("HATA"); expect(d.hata).toContain("1 kayıt yapıldı, 2 kayıt kaldı");
    await ok(admin, "otomasyon:surdur", c); await s.otomasyon.sakinles();
    d = await calisma(c);
    expect(d.durum).toBe("BİTTİ");
    expect(await sql("SELECT count(*)::int AS n FROM calisma_gorev WHERE baslik LIKE 'Kapanma%'")).toEqual([{ n: 3 }]);
    // Yazmayan adımda kapanan çalışma kendiliğinden sürer
    await sql("UPDATE otomasyon_calismasi SET durum = 'ÇALIŞIYOR', bitis = NULL, durum_verisi = $2 WHERE id = $1", [c, JSON.stringify({ kuyruk: [{ dugum: "l", ogeler: [{ adSoyad: "Personel A" }] }], bekleyen: [] })]);
    await yeni.baslat({ TT_OTOMASYON_ZAMANLAYICI: "0" }); await yeni.sakinles();
    expect((await calisma(c)).durum).toBe("BİTTİ");
    await yeni.durdur();
  });

  it("zaman, yaklaşan tarih ve izlenen olay: bir kez çalışır, aynı kayıt ikinci kez işlenmez, kapalı akış çalışmaz", async () => {
    const z = await kur("Zamanlı", ciz([["t", "zaman", { siklik: "gunluk", saat: "07:00", kacan: "atla" }], ["u", "uyari", { metin: "{oncekiDonem}" }]], ["t>u"]));
    const [{ sonraki }] = await sql("SELECT sonraki FROM otomasyon_akisi WHERE id = $1", [z]);
    await s.otomasyon.tik(new Date(sonraki.getTime() - 1000)); expect(await sql("SELECT 1 FROM otomasyon_calismasi WHERE akis_id = $1", [z])).toHaveLength(0);
    await s.otomasyon.tik(new Date(sonraki.getTime() + 1000)); await s.otomasyon.sakinles(); await s.otomasyon.tik(new Date(sonraki.getTime() + 2000));
    expect(await sql("SELECT baslatan, durum FROM otomasyon_calismasi WHERE akis_id = $1", [z])).toEqual([{ baslatan: "zaman", durum: "BİTTİ" }]);
    await s.otomasyon.tik(new Date(sonraki.getTime() + 86_400_000 + 3_600_000)); // bir saat gecikmiş, "atla"
    expect(await sql("SELECT 1 FROM otomasyon_calismasi WHERE akis_id = $1", [z])).toHaveLength(1);
    const y = await kur("Yıl dönümü", ciz([["t", "yaklasan", { konu: "yildonumu", gun: 366, saat: "07:00" }], ["l", "liste"], ["u", "uyari", { metin: "{kayitSayisi} kişi" }]], ["t>l", "l>u"]));
    const n = await calistir(y); expect((await calisma(n)).kayitSayisi).toBeGreaterThan(20);
    expect(await ok(admin, "otomasyon:calistir", y)).toBeNull(); // hepsi işlendi
    const av = await kur("Avans izle", ciz([["t", "olay", { olay: "avans" }], ["u", "uyari", { metin: "{adSoyad} {avansTutari}" }]], ["t>u"]), fA);
    await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi) VALUES ($1,'2027-01-05',150000,'2027-01'), ((SELECT id FROM personel WHERE firma_id = $2 ORDER BY id LIMIT 1),'2027-01-05',99900,'2027-01')", [p1, fB]);
    await s.otomasyon.tik(); await s.otomasyon.tik(); await s.otomasyon.sakinles();
    expect((await acik(av)).map((o) => o.eylem.metin)).toEqual([expect.stringMatching(/1\.500,00|1500[.,]00/)]); // yalnız akışın firması, bir kez
    await ok(admin, "otomasyon:akisAc", av, false);
    await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi) VALUES ($1,'2027-01-06',250000,'2027-01')", [p1]);
    await s.otomasyon.tik(); await s.otomasyon.sakinles();
    expect(await acik(av)).toHaveLength(1);
  });

  it("alt akış: bekleyip sürer, hatası üste yansır, döngü engellenir; hata akışı başlar", async () => {
    const alt = await kur("Alt", ciz([["t", "elle"], ["k", "kosul", kosul("adSoyad", "dolu", "")], ["u", "uyari", { metin: "alt {adSoyad}" }], ["d", "dur", { mesaj: "Ad yok" }]], ["t>k", "k:evet>u", "k:hayir>d"]));
    const ust = await kur("Üst", ciz([["t", "elle"], ["p", "personeller", { firma: "tumu" }], ["i", "sinirla", { adet: 2 }], ["a", "altAkis", { akisId: alt, bicim: "ayri" }], ["l", "liste"], ["u", "uyari", { metin: "üst {kayitSayisi}" }]], ["t>p", "p>i", "i>a", "a>l", "l>u"]));
    expect((await calisma(await calistir(ust))).durum).toBe("BİTTİ");
    expect(await acik(alt)).toHaveLength(2);
    const bildir = await kur("Hata olunca", ciz([["t", "hata", { akisId: null }], ["u", "uyari", { metin: "{akisAdi} | {adim} | {hata}" }]], ["t>u"]));
    const ust2 = await kur("Üst hatalı", ciz([["t", "elle"], ["a", "altAkis", { akisId: alt }]], ["t>a"]));
    const d = await calisma(await calistir(ust2));
    expect(d).toMatchObject({ durum: "HATA", hataDugumu: "a" }); expect(d.hata).toContain("Ad yok");
    await s.otomasyon.sakinles();
    expect((await acik(bildir)).map((o) => o.eylem.metin).sort()).toEqual(["Alt | Hata ver ve dur | Ad yok", expect.stringContaining("Üst hatalı | Başka akışı çalıştır")]);
    await ok(admin, "otomasyon:akisAc", bildir, false);
    const kendi = await ok<number>(admin, "otomasyon:akisKaydet", { ad: "Döngü", firmaId: null, taslak: ciz([["t", "elle"], ["u", "uyari", { metin: "x" }]], ["t>u"]) });
    await ok(admin, "otomasyon:akisKaydet", { id: kendi, ad: "Döngü", firmaId: null, taslak: ciz([["t", "elle"], ["a", "altAkis", { akisId: kendi }]], ["t>a"]) });
    await ok(admin, "otomasyon:akisYayimla", kendi);
    expect((await calisma(await calistir(kendi))).hata).toContain("döngüde");
  });

  it("deneme hiçbir yere yazmaz; bütün hazır şablonlar, veri adımları, olaylar ve tarihler hatasız çalışır ve yalnız tanımlı alanları verir", async () => {
    await sql("INSERT INTO arabuluculuk (firma_id, personel_id, basvuru_tarihi, toplanti_tarihi, durum) VALUES ($1,$2,'2026-12-01','2027-01-10','BAŞVURU')", [fA, p1]);
    await sql("INSERT INTO finans_odeme (firma_id, tur, baslik, vade_tarihi, tutar_kurus, kaynak_turu) VALUES ($1,'DIGER','Kira',current_date + 2,500000,'ELLE')", [fA]);
    const parmak = async () => (await sql("SELECT (SELECT count(*) FROM otomasyon_calismasi) || '/' || (SELECT count(*) FROM otomasyon_onerisi) || '/' || (SELECT count(*) FROM calisma_gorev) || '/' || (SELECT count(*) FROM finans_odeme) || '/' || (SELECT count(*) FROM calisma_not) || '/' || (SELECT count(*) FROM personel_izni) || '/' || (SELECT count(*) FROM avans) AS p"))[0].p;
    const once = await parmak(), dene = (cizim: AkisCizimi) => ok<DenemeSonucu>(admin, "otomasyon:dene", { cizim, firmaId: null });
    for (const t of AKIS_SABLONLARI) {
      const r = await dene(t.cizim), yanlis = r.adimlar.filter((x) => x.durum === "HATA" && !r.sorunlar.some((y) => y.dugum === x.dugum));
      expect(yanlis.map((x) => `${t.kod} / ${x.ad}: ${x.mesaj}`)).toEqual([]);
      expect(r.adimlar.length, t.kod).toBeGreaterThan(1);
    }
    const satirli = new Set<string>();
    // Dış bağlantı okuyan adımlar sahte servislerle baglanti.pg.test.ts'te denenir
    for (const d of DUGUMLER.filter((x) => x.grup === "veri" && x.kod !== "sorgu" && !baglantiIslemi(x.kod))) {
      const ayar: Record<string, unknown> = { firma: "tumu", kimin: "hepsi", donem: "2026-12", belge: "rapor", gun: d.kod === "sgkRaporlari" ? 3650 : 400, yalnizFark: false, hangi: "bekleyen" };
      const r = await dene(ciz([["t", "zaman"], ["p", "personeller", { firma: "tumu" }], ["i", "sinirla", { adet: 1 }], ["v", d.kod, ayar], ["u", "uyari", { metin: "x" }]], ["t>p", "p>i", "i>v", "v>u"])), x = r.adimlar.find((y) => y.dugum === "v")!;
      expect(x.durum, `${d.kod}: ${x.mesaj}`).toBe("TAMAM");
      if (x.cikan.cikis) satirli.add(d.kod);
      const bilinen = new Set([...(d.alanlar ?? []).map((y) => y.ad), ...DUGUMLER.find((y) => y.kod === "zaman")!.alanlar!.map((y) => y.ad), ...DUGUMLER.find((y) => y.kod === "personeller")!.alanlar!.map((y) => y.ad)]);
      if (d.kod !== "rapor") for (const o of x.cikanOrnek.cikis ?? []) { expect(Object.keys(o).filter((y) => !bilinen.has(y)), d.kod).toEqual([]); expect((d.alanlar ?? []).filter((y) => !(y.ad in o)).map((y) => y.ad), `${d.kod} eksik alan`).toEqual([]); }
    }
    expect([...satirli].sort()).toEqual(expect.arrayContaining(["arabuluculuklar", "avanslar", "ayOzeti", "belgeKontrol", "bordrolar", "eksikGun", "gorevler", "icraDosyalari", "izinBakiyesi", "izinler", "odemeler", "pdksDurumu", "personelKarti", "personeller", "rapor"]));
    for (const o of OLAYLAR) { const r = await dene(ciz([["t", "olay", { olay: o.kod }], ["u", "uyari", { metin: "x" }]], ["t>u"])); expect(r.adimlar.map((x) => x.durum), o.kod).toEqual(["TAMAM", "TAMAM"]); const g = Object.keys(r.adimlar[0]!.girenOrnek[0]!); expect(o.alanlar.filter((x) => !g.includes(x.ad)).map((x) => x.ad), `${o.kod} eksik alan`).toEqual([]); }
    for (const k of TARIH_KONULARI) { const r = await dene(ciz([["t", "yaklasan", { konu: k.kod, gun: 30 }], ["u", "uyari", { metin: "x" }]], ["t>u"])); expect(r.adimlar.map((x) => x.durum), k.kod).toEqual(["TAMAM", "TAMAM"]); }
    expect(await parmak()).toBe(once);
    expect((await ok<Array<{ ad: string }>>(admin, "otomasyon:alanBul", { tur: "rapor", ayar: { rapor: "personel", firma: "tumu", donem: "2026-12" }, firmaId: null })).length).toBeGreaterThan(3);
    // Deneme deneyenin yetkisiyle çalışır
    const yetkisiz = await ok<DenemeSonucu>(sorumlu, "otomasyon:dene", { cizim: ciz([["t", "zaman"], ["b", "bordrolar", { kimin: "hepsi", firma: "tumu" }], ["u", "uyari", { metin: "x" }]], ["t>b", "b>u"]), firmaId: null });
    expect(yetkisiz.adimlar.at(-1)!.mesaj).toContain("izniniz yok");
    expect(Object.values(await ok<object>(admin, "otomasyon:listeler")).every(Array.isArray)).toBe(true);
  }, 120_000);
});
