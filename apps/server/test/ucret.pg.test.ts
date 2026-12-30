import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Ücret kararı (zam ve sıkışma) — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", ikX = "";
  const sema = `t_ucret_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0, pA = 0, pB = 0, pC = 0, pY = 0;
  type Y = { durum: number; json: any };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const tamam = async (kim: string, kanal: string, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(200); return r.json.sonuc; };
  const hata = async (kim: string, kanal: string, durum: number, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(durum); return r.json; };
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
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
    durdur = async () => { isci.durdur(); await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('UX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('UY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const kisi = async (f: number, s: number, ad: string, giris: string, ucret: number, tip = "DİĞER", cikis: string | null = null) =>
      Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, ucret_tipi, gorev) VALUES ($1,$2,$3,'Örnek',$4,$5,$6,$7,'Kasiyer') RETURNING id", [f, s, ad, giris, cikis, ucret, tip]))[0].id);
    pA = await kisi(fX, sX, "Personel A", "2020-01-05", 4_000_000);
    pB = await kisi(fX, sX, "Personel B", "2019-01-05", 2_800_000, "ASGARİ");
    pC = await kisi(fX, sX, "Personel C", "2026-10-01", 2_800_000, "ASGARİ");
    await kisi(fX, sX, "Ayrılan D", "2020-01-05", 3_000_000, "DİĞER", "2026-06-30");
    pY = await kisi(fY, sY, "Personel Y", "2020-01-05", 5_000_000);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("ucret.goruntule", "GORUNTULEYICI", [fX]);
    ikX = await kullanici("ucret.x", "BORDRO_SORUMLUSU", [fX]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const girdi = (ek: object = {}, ayar: object = {}) => ({
    ayar: { yururluk: "2027-01-01", oran: "20", tabanNetKurus: 3_000_000, tabanBrutKurus: 3_500_000, tamTl: false, sikismaYuzde: 10, kidemAy: 12, sikismaDuzelt: true, ...ayar },
    kapsam: { firmaId: null, departman: null, gorev: null }, elle: {}, haric: [], ...ek,
  });
  const ucretler = async () => Object.fromEntries((await sql("SELECT id, ucret_kurus::bigint AS u, ucret_tipi AS t FROM personel WHERE isten_cikis IS NULL")).map((r) => [Number(r.id), [Number(r.u), r.t]]));
  const donem = (s: number, yil: number, ay: number, durum: string) => sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1,$2,$3,$4) ON CONFLICT (sube_id, yil, ay, puantaj_no) DO UPDATE SET durum = $4", [s, yil, ay, durum]);
  let karar = 0, ilkUcret: Record<number, unknown>;

  it("personel: yürürlükte çalışanlar gelir, firma kapsamı ve izinler uygulanır", async () => {
    const h = await tamam(admin, "ucret:personel", "2027-01-01");
    expect(h.kisiler.map((k: any) => k.personelId).sort()).toEqual([pA, pB, pC, pY].sort());
    expect((await tamam(ikX, "ucret:personel", "2027-01-01")).kisiler.map((k: any) => k.firmaKod)).toEqual(["UX", "UX", "UX"]);
    expect((await tamam(admin, "ucret:personel", "2026-07-01")).taban.netKurus).toBeGreaterThan(0);
    await hata(admin, "ucret:personel", 422, "2027-01-15");
    for (const kanal of ["ucret:kararKaydet", "ucret:kararUygula", "ucret:kararGeriAl", "ucret:kararSil"]) await hata(goruntuleyici, kanal, 403, 1);
  });

  it("taslak: tutarı sunucu hesaplar, sürüm çakışması ve firma kapsamı denetlenir, silinebilir", async () => {
    ilkUcret = await ucretler();
    await hata(admin, "ucret:kararKaydet", 422, "Ters", girdi({}, { tabanNetKurus: 9_000_000 }));
    await hata(admin, "ucret:kararKaydet", 422, "Boş", girdi({ haric: [pA, pB, pC, pY] }));
    await hata(ikX, "ucret:kararKaydet", 403, "Y firması", girdi({ kapsam: { firmaId: fY, departman: null, gorev: null } }));
    const t = await tamam(admin, "ucret:kararKaydet", "Ocak zammı", girdi());
    karar = t.id;
    const k = await tamam(admin, "ucret:karar", karar);
    expect(Object.fromEntries(k.satirlar.map((s: any) => [s.personelId, s.yeniKurus]))).toEqual({ [pA]: 4_800_000, [pB]: 3_300_000, [pC]: 3_000_000, [pY]: 6_000_000 });
    expect(k).toMatchObject({ durum: "TASLAK", yururluk: "2027-01-01", kisi: 4, farkNetKurus: 2_500_000, farkBrutKurus: 0 });
    // içinde Y firması olan kararı yalnız X'e yetkili kullanıcı göremez, silemez, uygulayamaz
    expect(await tamam(ikX, "ucret:kararlar")).toEqual([]);
    await hata(ikX, "ucret:karar", 404, karar);
    await hata(ikX, "ucret:kararSil", 404, karar);
    await hata(admin, "ucret:kararKaydet", 409, "Eski sürüm", girdi(), karar, 99);
    expect((await tamam(admin, "ucret:kararKaydet", "Ocak zammı", girdi(), karar, 1)).surum).toBe(2);
    const x = await tamam(ikX, "ucret:kararKaydet", "Yalnız X", girdi());
    expect((await tamam(ikX, "ucret:karar", x.id)).satirlar).toHaveLength(3);
    await tamam(ikX, "ucret:kararSil", x.id);
    expect(await ucretler()).toEqual(ilkUcret);
  });

  it("uygulama kapıları: açık ay, yapılmamış önceki ay, kilitli ay, taban altı, değişmiş kart", async () => {
    await donem(sX, 2026, 12, "TASLAK");
    expect((await hata(admin, "ucret:kararUygula", 409, karar, 2)).hata).toBe("onceki-ay-acik");
    await sql("DELETE FROM bordro_donemi"); await donem(sX, 2026, 11, "KİLİTLİ");
    expect((await hata(admin, "ucret:kararUygula", 409, karar, 2)).mesaj).toContain("12.2026");
    await donem(sX, 2026, 12, "KİLİTLİ"); await donem(sY, 2026, 12, "KİLİTLİ"); await donem(sY, 2027, 1, "KİLİTLİ");
    expect((await hata(admin, "ucret:kararUygula", 409, karar, 2)).hata).toBe("ay-kilitli");
    await donem(sY, 2027, 1, "TASLAK");
    const alt = await tamam(admin, "ucret:kararKaydet", "Taban altı", girdi({ elle: { [pA]: 2_500_000 } }));
    expect((await hata(admin, "ucret:kararUygula", 422, alt.id, 1)).hata).toBe("asgari-alti");
    await tamam(admin, "ucret:kararSil", alt.id);
    await sql("UPDATE personel SET ucret_kurus = 5100000 WHERE id = $1", [pY]);
    expect((await hata(admin, "ucret:kararUygula", 409, karar, 2)).hata).toBe("kart-degismis");
    await sql("UPDATE personel SET ucret_kurus = 5000000 WHERE id = $1", [pY]);
    await hata(admin, "ucret:kararUygula", 409, karar, 1);
    expect(await ucretler()).toEqual(ilkUcret);
  });

  it("uygula: kart, geçmiş ve denetim izi; ikinci kez uygulanmaz", async () => {
    expect((await tamam(admin, "ucret:kararUygula", karar, 2)).kisi).toBe(4);
    expect(await ucretler()).toEqual({ [pA]: [4_800_000, "DİĞER"], [pB]: [3_300_000, "DİĞER"], [pC]: [3_000_000, "ASGARİ"], [pY]: [6_000_000, "DİĞER"] });
    const g = await sql("SELECT tarih::text AS tarih, ucret_kurus::bigint AS u, kaynak, aciklama FROM personel_gecmis WHERE personel_id = $1 AND tur = 'ÜCRET'", [pA]);
    expect(g.map((r) => ({ ...r, tarih: String(r.tarih).slice(0, 10), u: Number(r.u) }))).toEqual([{ tarih: "2027-01-01", u: 4_800_000, kaynak: "SİSTEM", aciklama: "Ücret kararı: Ocak zammı" }]);
    const d = await sql("SELECT eski, yeni FROM denetim_izi WHERE tablo = 'personel' AND kayit_id = $1 AND islem = 'GÜNCELLE'", [pA]);
    expect(d).toHaveLength(1);
    expect([Number(d[0].eski.ucret_kurus), Number(d[0].yeni.ucret_kurus)]).toEqual([4_000_000, 4_800_000]);
    expect(await sql("SELECT 1 FROM denetim_izi WHERE olay = 'UCRET_KARARI_UYGULANDI'")).toHaveLength(1);
    await hata(admin, "ucret:kararUygula", 409, karar, 2);
    await hata(admin, "ucret:kararSil", 409, karar);
    await hata(admin, "ucret:kararKaydet", 409, "Ocak zammı", girdi(), karar, 2);
    expect((await tamam(admin, "ucret:personel", "2027-02-01")).kisiler.every((k: any) => k.sonKarar === "2027-01-01")).toBe(true);
  });

  it("geri al: kilitli ayda ve elle değişmiş kartta reddedilir; sonra eski tutar ve tip döner", async () => {
    await donem(sX, 2027, 1, "KİLİTLİ");
    expect((await hata(admin, "ucret:kararGeriAl", 409, karar)).hata).toBe("ay-kilitli");
    await donem(sX, 2027, 1, "TASLAK");
    await sql("UPDATE personel SET ucret_kurus = 4900000 WHERE id = $1", [pA]);
    expect((await hata(admin, "ucret:kararGeriAl", 409, karar)).hata).toBe("kart-degismis");
    await sql("UPDATE personel SET ucret_kurus = 4800000 WHERE id = $1", [pA]);
    expect((await tamam(admin, "ucret:kararGeriAl", karar)).kisi).toBe(4);
    expect(await ucretler()).toEqual(ilkUcret);
    await hata(admin, "ucret:kararGeriAl", 409, karar);
    expect((await tamam(admin, "ucret:kararlar"))[0]).toMatchObject({ id: karar, durum: "GERI_ALINDI", uygulayan: "admin", geriAlan: "admin" });
  });
});
