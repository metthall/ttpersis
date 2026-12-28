import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { PythonIsci } from "../src/cikti/isci.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
describe.skipIf(!process.env.TT_PG_PASSWORD)("Otomasyon — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", sorumluA = "", sorumluB = "";
  const sema = `t_oto_${Date.now().toString(36)}`;
  const isci = new PythonIsci();
  let fA = 0, fB = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sonuc = (j: any) => j?.sonuc ?? j;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    const rol = async (kod: string, izinler: string[]) => {
      const grup = await http("POST", "/api/izin-gruplari", admin, { ad: `Grup ${kod}`, izinler: Object.fromEntries(izinler.map((i) => [i, "ver"])) });
      expect((await http("POST", "/api/roller", admin, { kod, ad: kod, gruplar: [grup.json.id] })).durum).toBe(201);
    };
    await rol("OTOOKU", ["firma.oku", "otomasyon.oku", "personel.oku"]);
    await rol("OTOYAZ", ["firma.oku", "otomasyon.oku", "otomasyon.yaz", "otomasyon.onayla", "personel.oku"]);
    goruntuleyici = await kullanici("oto.goruntule", "OTOOKU", [fA]);
    sorumluA = await kullanici("oto.sorumluA", "OTOYAZ", [fA]);
    sorumluB = await kullanici("oto.sorumluB", "OTOYAZ", [fB]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await isci.durdur(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  let sube = 0, personel = 0;
  const akisIzin = (metinSablon = "{adSoyad} izni: {izinGunu} gün", eylem: Record<string, unknown> = { tur: "gorev", metin: metinSablon, gun: 2 }) => ({
    nodes: [
      { id: "t", data: { tur: "tetik", tetik: "izin" } },
      { id: "k", data: { tur: "kosul", kosul: { degisken: "izinTuru", op: "=", deger: "YILLIK" } } },
      { id: "e", data: { tur: "eylem", eylem } },
    ],
    edges: [{ id: "e1", source: "t", target: "k" }, { id: "e2", source: "k", target: "e", sourceHandle: "evet" }],
  });
  const izinEkle = async (bas: string, bit: string) => {
    const [y, a] = bas.split("-").map(Number);
    await http("POST", "/api/kilit", admin, { firmaId: fA, yil: y, ay: a });
    return izinEkleAsil(bas, bit);
  };
  const izinEkleAsil = async (bas: string, bit: string) => rpc(admin, "kayit:ekle", "personel_izni", { personel_id: personel, tur: "YILLIK", baslangic: bas, bitis: bit, gun: 3 });

  it("her otomasyon:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("otomasyon:")).sort()).toEqual([
      "otomasyon:acikSayisi", "otomasyon:karar", "otomasyon:kuralKaydet", "otomasyon:kuralSil", "otomasyon:kurallar", "otomasyon:oneriler", "otomasyon:ornekDegerler",
    ]);
  });

  it("kural kaydı: sorunlu aktif kural, yetkisiz kullanıcı ve başka firmanın kuralı reddedilir; denetim izi yazılır", async () => {
    sube = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [fA]))[0].id;
    personel = (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, ucret_kurus, departman, gorev)
      VALUES ($1,$2,'Deniz','Örnek','10000000146','2025-01-05',4000000,'Mağaza','Satış danışmanı') RETURNING id`, [fA, sube]))[0].id;
    const bos = await rpc(admin, "otomasyon:kuralKaydet", { firmaId: fA, ad: "Boş", aktif: true, akis: { nodes: [], edges: [] } });
    expect(bos.durum).toBe(422);
    const yetkisiz = await rpc(goruntuleyici, "otomasyon:kuralKaydet", { firmaId: fA, ad: "x", aktif: false, akis: akisIzin() });
    expect(yetkisiz.durum).toBe(403);
    const baskaFirma = await rpc(sorumluB, "otomasyon:kuralKaydet", { firmaId: fA, ad: "x", aktif: false, akis: akisIzin() });
    expect(baskaFirma.durum).toBe(403);
    const ok = await rpc(admin, "otomasyon:kuralKaydet", { firmaId: fA, ad: "Yıllık izin hatırlatması", aktif: true, akis: akisIzin() });
    expect(ok.durum, JSON.stringify(ok.json)).toBe(200);
    const liste = sonuc((await rpc(admin, "otomasyon:kurallar", fA)).json);
    expect(liste.map((k: any) => k.ad)).toContain("Yıllık izin hatırlatması");
    expect((await sql("SELECT 1 FROM denetim_izi WHERE tablo = 'otomasyon_kurali' AND islem = 'EKLE'")).length).toBeGreaterThan(0);
    expect((await rpc(sorumluB, "otomasyon:kurallar", fA)).durum).toBe(403);
  });

  it("olayda yalnız ÖNERİ üretir; kayda/bordroya kendiliğinden yazmaz; aynı olay ikinci öneri üretmez", async () => {
    const gorevOnce = (await sql("SELECT count(*)::int AS n FROM calisma_gorev"))[0].n;
    const ekle = await izinEkle("2027-03-10", "2027-03-12");
    expect(ekle.durum, JSON.stringify(ekle.json)).toBe(200);
    const o = sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ durum: "BEKLİYOR", personelAdi: "Deniz Örnek", vade: "2027-03-12" });
    expect(o[0].eylem.metin).toBe("Deniz Örnek izni: 3 gün");
    expect((await sql("SELECT count(*)::int AS n FROM calisma_gorev"))[0].n).toBe(gorevOnce);
    expect(sonuc((await rpc(admin, "otomasyon:acikSayisi", fA)).json)).toEqual({ bekliyor: 1, yapilacak: 0 });
    // koşul tutmayan olay öneri üretmez
    await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2027, ay: 4 });
    const r = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: personel, tur: "RAPOR", baslangic: "2027-04-01", bitis: "2027-04-02", gun: 2 });
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json)).toHaveLength(1);
  });

  it("onay: görev çalışma alanı panosuna yazılır; onay yetkisi olmayan karar veremez; ikinci karar reddedilir", async () => {
    expect((await rpc(admin, "alan:olustur", { tur: "KISISEL", ad: "Kişisel alanım" })).durum).toBe(200);
    const o = sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json)[0];
    expect((await rpc(goruntuleyici, "otomasyon:karar", o.id, "onayla")).durum).toBe(403);
    const k = await rpc(admin, "otomasyon:karar", o.id, "onayla");
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    expect(sonuc(k.json)).toMatchObject({ durum: "UYGULANDI" });
    const g = await sql("SELECT g.baslik, g.durum, g.son_tarih::text AS son, a.tur FROM calisma_gorev g JOIN calisma_alani a ON a.id = g.alan_id WHERE g.baslik = $1", ["Deniz Örnek izni: 3 gün"]);
    expect(g).toEqual([{ baslik: "Deniz Örnek izni: 3 gün", durum: "YAPILACAK", son: "2027-03-12", tur: "KISISEL" }]);
    expect((await rpc(admin, "otomasyon:karar", o.id, "onayla")).durum).toBe(422);
    expect((await sql("SELECT 1 FROM denetim_izi WHERE tablo = 'otomasyon_onerisi' AND yeni::text LIKE '%UYGULANDI%'")).length).toBeGreaterThan(0);
  });

  it("ödeme önerisi onayda Finans planına PLANLANDI olarak yazılır; reddet / geri al çalışır", async () => {
    const f = await rpc(admin, "otomasyon:kuralKaydet", { firmaId: fA, ad: "İzin ödemesi", aktif: true, akis: akisIzin("x", { tur: "finans", metin: "İzin primi", tutarDegiskeni: "izinGunu", gun: 1 }) });
    // izinGunu sayı alanı değil tutar olarak kullanılabilir (3 TL) — yalnız akış doğrulaması için
    expect(f.durum, JSON.stringify(f.json)).toBe(200);
    await izinEkle("2027-05-10", "2027-05-12");
    const acik = sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json);
    const odeme = acik.find((x: any) => x.eylem.tur === "finans");
    expect(odeme).toBeTruthy();
    const k = await rpc(admin, "otomasyon:karar", odeme.id, "onayla");
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    const fo = await sql("SELECT tur, durum, tutar_kurus::int AS t, kaynak_turu FROM finans_odeme WHERE baslik = 'İzin primi'");
    expect(fo).toEqual([{ tur: "DIGER", durum: "PLANLANDI", t: 300, kaynak_turu: "ELLE" }]);
    const yeni = sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json).find((x: any) => x.eylem.tur === "gorev");
    expect((await rpc(admin, "otomasyon:karar", yeni.id, "reddet")).durum).toBe(200);
    expect(sonuc((await rpc(admin, "otomasyon:karar", yeni.id, "geriAl")).json).durum).toBe("BEKLİYOR");
  });

  it("metinde tarihler GG.AA.YYYY görünür; doldurulamayan {alan} kalırsa onay hiçbir şey yazmaz, öneri HATA olur", async () => {
    await rpc(admin, "otomasyon:kuralKaydet", { firmaId: fA, ad: "Tarihli", aktif: true, akis: akisIzin("{adSoyad}: {baslangic} - {bitis} izni", { tur: "gorev", metin: "{adSoyad}: {baslangic} - {bitis} izni", gun: 0 }) });
    await rpc(admin, "otomasyon:kuralKaydet", { firmaId: fA, ad: "Yanlış alan", aktif: true, akis: akisIzin("x", { tur: "finans", metin: "{adSoyad} {olmayanAlan}", tutarDegiskeni: "izinGunu", gun: 0 }) });
    const finansOnce = (await sql("SELECT count(*)::int AS n FROM finans_odeme"))[0].n;
    await izinEkle("2027-08-03", "2027-08-05");
    const liste = sonuc((await rpc(admin, "otomasyon:oneriler", fA, true)).json);
    const tarihli = liste.find((x: any) => x.kuralAdi === "Tarihli");
    expect(tarihli.eylem.metin).toBe("Deniz Örnek: 03.08.2027 - 05.08.2027 izni");
    const yanlis = liste.find((x: any) => x.kuralAdi === "Yanlış alan");
    const k = await rpc(admin, "otomasyon:karar", yanlis.id, "onayla");
    expect(k.durum).toBe(422);
    expect(k.json.mesaj).toContain("{olmayanAlan}");
    expect((await sql("SELECT count(*)::int AS n FROM finans_odeme"))[0].n).toBe(finansOnce);
    const o = sonuc((await rpc(admin, "otomasyon:oneriler", fA, false)).json).find((x: any) => x.id === yanlis.id);
    expect(o.durum).toBe("HATA");
    expect(o.sonuc).toContain("{olmayanAlan}");
  });

  it("bozuk kural asıl işlemi bozmaz (kanca hatayı yutar)", async () => {
    await sql("INSERT INTO otomasyon_kurali (firma_id, ad, tetik, aktif, akis) VALUES ($1,'Bozuk','izin',true,'{\"nodes\":5}'::jsonb)", [fA]);
    const r = await izinEkle("2027-06-01", "2027-06-02");
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect((await sql("SELECT 1 FROM personel_izni WHERE baslangic = '2027-06-01'")).length).toBe(1);
  });

  it("ücret alanları alan.ucret izni olmayana gösterilmez; kural silme yetkisi denetlenir", async () => {
    const gorenAdmin = sonuc((await rpc(admin, "otomasyon:oneriler", fA, false)).json);
    const gorenOkur = sonuc((await rpc(goruntuleyici, "otomasyon:oneriler", fA, false)).json);
    expect(gorenAdmin[0].degerler.ucret).toBe("40000.00");
    expect(gorenOkur[0].degerler.ucret).toBeUndefined();
    expect(gorenOkur[0].degerler.adSoyad).toBe("Deniz Örnek");
    const firmaKural = sonuc((await rpc(admin, "otomasyon:kurallar", fA)).json)[0];
    expect((await rpc(sorumluB, "otomasyon:kuralSil", firmaKural.id)).durum).toBe(403);
    expect((await rpc(goruntuleyici, "otomasyon:kuralSil", firmaKural.id)).durum).toBe(403);
    const s = await rpc(admin, "otomasyon:kuralSil", firmaKural.id);
    expect(s.durum).toBe(200);
    // önerilerin kural bağı düşer, öneri kalır
    expect((await sql("SELECT count(*)::int AS n FROM otomasyon_onerisi"))[0].n).toBeGreaterThan(0);
  });
});
