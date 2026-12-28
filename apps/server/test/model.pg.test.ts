import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Veri Modeli — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_model_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<{ belirtec: string; id: number }> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return { belirtec: (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec, id: o.json.id };
  }
  let A = { belirtec: "", id: 0 }, B = { belirtec: "", id: 0 }, C = { belirtec: "", id: 0 };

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
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    const sube = async (f: number, kod: string) => (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,$2,$3) RETURNING id", [f, kod, `Şube ${kod}`]))[0].id as number;
    const sA = await sube(fA, "1"), sB = await sube(fB, "1");
    const personel = async (f: number, s: number, ad: string, ucret: number) => (await sql(
      "INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, departman) VALUES ($1,$2,$3,'Örnek','2026-01-02',$4,'Satış') RETURNING id", [f, s, ad, ucret]))[0].id as number;
    const pA = await personel(fA, sA, "Personel A", 3_303_000), pB = await personel(fB, sB, "Personel B", 5_000_000);
    const donem = async (s: number) => (await sql("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1,2026,11) RETURNING id", [s]))[0].id as number;
    const satir = (d: number, p: number, brut: number) => sql(
      "INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus) VALUES ($1,$2,'{}','{\"damga\":25.07}',$3,$4,0,0,0)", [d, p, brut, Math.round(brut * 0.8)]);
    await satir(await donem(sA), pA, 3_303_000); await satir(await donem(sB), pB, 5_000_000);
    await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi) VALUES ($1,'2026-11-05',100000,'2026-11')", [pA]);
    const izinli = await http("POST", "/api/izin-gruplari", admin, { ad: "Model tam", izinler: { "firma.oku": "ver", "personel.oku": "ver", "bordro.oku": "ver", "alan.ucret": "ver", "avans.oku": "ver", "izin.oku": "ver", "finans.oku": "ver", "model.oku": "ver", "model.yaz": "ver", "calisma.oku": "ver" } });
    const ucretsiz = await http("POST", "/api/izin-gruplari", admin, { ad: "Model ücretsiz", izinler: { "firma.oku": "ver", "personel.oku": "ver", "bordro.oku": "ver", "model.oku": "ver", "model.yaz": "ver", "calisma.oku": "ver" } });
    expect((await http("POST", "/api/roller", admin, { kod: "MODELCI", ad: "Modelci", gruplar: [izinli.json.id] })).durum).toBe(201);
    expect((await http("POST", "/api/roller", admin, { kod: "MODELCI_UCRETSIZ", ad: "Modelci ücretsiz", gruplar: [ucretsiz.json.id] })).durum).toBe(201);
    A = await kullanici("model.a", "MODELCI", [fA]);
    B = await kullanici("model.b", "MODELCI", [fB]);
    C = await kullanici("model.c", "MODELCI_UCRETSIZ", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const SONUC = (r: { json: { sonuc?: unknown } }) => (r.json.sonuc ?? r.json) as any;
  const BORDRO = { kaynak: "bordro", boyutlar: ["bordro.donem", "personel.departman"], olculer: [{ alan: "bordro.brut", toplama: "toplam" }, { alan: "bordro.kisi", toplama: "tekil" }] };

  it("her model:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("model:")).length).toBe(13);
  });

  it("model tanımı yetkiye göre süzülür: ücret izni olmayan ölçüyü görmez", async () => {
    const tam = SONUC(await rpc(A.belirtec, "model:tanim")).tablolar as Array<{ id: string; alanlar: string[] }>;
    const ucretsiz = SONUC(await rpc(C.belirtec, "model:tanim")).tablolar as typeof tam;
    expect(tam.find((t) => t.id === "bordro")!.alanlar).toContain("bordro.brut");
    expect(ucretsiz.find((t) => t.id === "bordro")!.alanlar).not.toContain("bordro.brut");
    expect(ucretsiz.find((t) => t.id === "bordro")!.alanlar).toContain("bordro.kisi");
    expect(ucretsiz.find((t) => t.id === "finans")).toBeUndefined();
  });

  it("sorgu yalnız kullanıcının firmasını döndürür; firma kapsamı atlatılamaz", async () => {
    const a = SONUC(await rpc(A.belirtec, "model:sorgula", null, BORDRO));
    expect(a.satirlar).toHaveLength(1);
    expect(a.satirlar[0].o0).toBe(33030);
    expect(a.satirlar[0].b1).toBe("Satış");
    const b = SONUC(await rpc(B.belirtec, "model:sorgula", null, BORDRO));
    expect(b.satirlar[0].o0).toBe(50000);
    expect((await rpc(A.belirtec, "model:sorgula", fB, BORDRO)).durum).toBe(403);
    const tum = SONUC(await rpc(admin, "model:sorgula", null, BORDRO));
    expect(tum.satirlar[0].o0).toBe(83030);
  });

  it("pivot sütunu, hesaplanan alan ve ölçü dili PostgreSQL'de çalışır", async () => {
    const r = SONUC(await rpc(admin, "model:sorgula", null, {
      kaynak: "bordro", boyutlar: ["personel.departman"], sutunlar: ["bordro.donem"], olculer: [{ alan: "bordro.brut", toplama: "toplam" }],
      hesaplananlar: [
        { ad: "Net payı", ifade: "YUVARLA(PAY(TOPLAM([bordro.net])); 1)", veriTuru: "yuzde" },
        { ad: "Kişi başı", ifade: "BÖL(TOPLAM([bordro.brut]); TEKİL([bordro.kisi]); 0)", veriTuru: "para" },
      ],
    }));
    expect(r.satirlar[0].o0).toBe(83030);
    expect(r.satirlar[0].h0).toBe(100);
    expect(r.satirlar[0].h1).toBe(41515);
    expect(SONUC(await rpc(A.belirtec, "model:sorgula", null, { kaynak: "bordro", boyutlar: [], olculer: [{ alan: "bordro.brut", toplama: "toplam" }] })).sql).toContain("= ANY(");
  });

  it("yetkisiz alan ve geçersiz girdi reddedilir; değerler parametredir", async () => {
    expect((await rpc(C.belirtec, "model:sorgula", null, BORDRO)).durum).toBe(422);
    expect((await rpc(A.belirtec, "model:sorgula", null, { ...BORDRO, kaynak: "icra" })).durum).toBe(422);
    expect((await rpc(A.belirtec, "model:sorgula", null, { ...BORDRO, boyutlar: ["personel.adSoyad; DROP TABLE personel"] })).durum).toBe(422);
    const s = await rpc(A.belirtec, "model:sorgula", null, { ...BORDRO, filtreler: [{ alan: "personel.departman", op: "esit", deger: "x' OR '1'='1" }] });
    expect(SONUC(s).satirlar).toHaveLength(0);
    expect((await sql("SELECT count(*)::int AS n FROM personel"))[0].n).toBe(2);
  });

  it("avans kaynağı ve süzgeç operatörleri; değer listesi", async () => {
    const r = SONUC(await rpc(A.belirtec, "model:sorgula", null, { kaynak: "avans", boyutlar: ["avans.donem"], olculer: [{ alan: "avans.tutar", toplama: "toplam" }],
      filtreler: [{ alan: "avans.yil", op: "arasinda", deger: [2026, 2026] }, { alan: "personel.departman", op: "icerir", deger: "Sat" }] }));
    expect(r.satirlar).toEqual([{ b0: "2026-11", o0: 1000 }]);
    expect(SONUC(await rpc(A.belirtec, "model:degerler", null, "bordro", "personel.departman"))).toEqual(["Satış"]);
  });

  it("ölçü kütüphanesi: kaydet, kullan, döngü/çakışma reddi; yazma izni gerekir", async () => {
    const f = await rpc(admin, "model:olcuKaydet", { firmaId: null, tur: "FONKSIYON", ad: "oran_yap", parametreler: ["a", "b"], ifade: "BÖL(a; b; 0) * 100", veriTuru: "yuzde", aciklama: null, kaynak: null });
    expect(f.durum, JSON.stringify(f.json)).toBe(200);
    const o = await rpc(admin, "model:olcuKaydet", { firmaId: null, tur: "OLCU", ad: "Brüt toplam", kaynak: "bordro", parametreler: [], ifade: "ORAN_YAP(TOPLAM([bordro.brut]); 2)", veriTuru: "sayi", aciklama: null });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const r = SONUC(await rpc(admin, "model:sorgula", null, { kaynak: "bordro", boyutlar: [], olculer: [], hesaplananlar: [{ ad: "x", ifade: "[Brüt toplam]", veriTuru: "sayi" }] }));
    expect(r.satirlar[0].h0).toBe(4151500);
    expect((await rpc(admin, "model:olcuKaydet", { firmaId: null, tur: "OLCU", ad: "brüt toplam", kaynak: "bordro", parametreler: [], ifade: "1", veriTuru: "sayi", aciklama: null })).durum).toBe(422);
    expect((await rpc(admin, "model:olcuKaydet", { firmaId: null, tur: "OLCU", ad: "Bozuk", kaynak: "bordro", parametreler: [], ifade: "TOPLAM([bordro.yok])", veriTuru: "sayi", aciklama: null })).durum).toBe(422);
    expect(SONUC(await rpc(A.belirtec, "model:olculer", null)).map((t: { ad: string }) => t.ad).sort()).toEqual(["Brüt toplam", "ORAN_YAP"].sort());
    expect((await rpc(admin, "model:olcuSil", SONUC(f))).durum).toBe(200);
  });

  it("kayıtlı sorgu: kişisel yalnız sahibine; alana bağlı üyeye, üyenin yetkisiyle çalışır", async () => {
    const k = await rpc(A.belirtec, "model:sorguKaydet", { ad: "Departman brüt", sorgu: BORDRO, gorunum: "bar", firmaId: null, klasor: "Raporlar" });
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    const kid = SONUC(k);
    expect(SONUC(await rpc(A.belirtec, "model:sorgular", null, null))).toHaveLength(1);
    expect(SONUC(await rpc(B.belirtec, "model:sorgular", null, null))).toHaveLength(0);
    expect((await rpc(B.belirtec, "model:sorguCalistir", kid)).durum).toBe(404);
    expect((await rpc(B.belirtec, "model:sorguSil", kid)).durum).toBe(404);
    expect((await rpc(C.belirtec, "model:sorguKaydet", { ad: "x", sorgu: BORDRO, gorunum: "tablo", firmaId: null })).durum).toBe(422);
    const alan = SONUC(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "Kasım kapanışı" })).id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: alan, uyeler: [{ kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: C.id, yetki: "GORUNTULE" }] })).durum).toBe(200);
    const g = await rpc(A.belirtec, "model:sorguKaydet", { ad: "Alan görünümü", sorgu: BORDRO, gorunum: "tablo", firmaId: null, alanId: alan });
    expect(g.durum, JSON.stringify(g.json)).toBe(200);
    const gid = SONUC(g);
    expect(SONUC(await rpc(C.belirtec, "model:sorgular", null, alan))).toHaveLength(1);
    expect((await rpc(C.belirtec, "model:sorguCalistir", gid)).durum).toBe(422);
    const ca = await rpc(A.belirtec, "model:sorguCalistir", gid);
    expect(SONUC(ca).sonuc.satirlar[0].o0).toBe(33030);
    expect((await rpc(C.belirtec, "model:sorguSil", gid)).durum).toBe(403);
    expect((await rpc(B.belirtec, "model:sorgular", null, alan)).durum).toBe(404);
    expect((await rpc(A.belirtec, "model:sorguSil", gid)).durum).toBe(200);
  });

  it("pano: kaydet, listele, geçersiz kart sorgusu reddi, sil", async () => {
    const pano = {
      firmaId: null, ad: "Örnek pano", aciklama: null, yil: 2026,
      ogeler: [
        { id: "k1", gorunum: "kpi", genislik: 1, yukseklik: 1, baslik: "Brüt", sorgu: { kaynak: "bordro", boyutlar: [], olculer: [{ alan: "bordro.brut", toplama: "toplam" }] } },
        { id: "k2", gorunum: "bar", genislik: 2, yukseklik: 2, baslik: "Departman", sorgu: BORDRO },
      ],
    };
    const p = await rpc(A.belirtec, "model:panoKaydet", pano);
    expect(p.durum, JSON.stringify(p.json)).toBe(200);
    const liste = SONUC(await rpc(A.belirtec, "model:panolar", null, null));
    expect(liste).toHaveLength(1);
    expect(liste[0].ogeler).toHaveLength(2);
    expect(SONUC(await rpc(B.belirtec, "model:panolar", null, null))).toHaveLength(0);
    const kotu = { ...pano, ad: "Kötü", ogeler: [{ ...pano.ogeler[0], sorgu: { kaynak: "bordro", boyutlar: ["bordro.yok"], olculer: [] } }] };
    expect((await rpc(A.belirtec, "model:panoKaydet", kotu)).durum).toBe(422);
    expect((await rpc(C.belirtec, "model:panoKaydet", { ...pano, ad: "Ücretli" })).durum).toBe(422);
    expect((await rpc(B.belirtec, "model:panoSil", SONUC(p))).durum).toBe(404);
    expect((await rpc(A.belirtec, "model:panoSil", SONUC(p))).durum).toBe(200);
  });
});
