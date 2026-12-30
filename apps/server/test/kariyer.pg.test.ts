import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

// Bugün sabit: bant, süre ve not beklentileri takvim ilerledikçe değişmesin.
vi.mock("../src/rpc/gorev-anahtar.js", async (asil) => ({ ...(await asil<object>()), bugun: () => "2026-12-15" }));

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Kademe, performans, kariyer ve yedekleme — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", ikX = "";
  const sema = `t_kariyer_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0, pA = 0, pB = 0, pC = 0, pM = 0, pY = 0, pK = 0, muhasebe = "", ucretsiz = "";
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
    const kisi = async (f: number, s: number, ad: string, giris: string, ucret: number, gorev: string, ek: { cikis?: string; neden?: string; kisiId?: number } = {}) =>
      Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, ucret_kurus, gorev, kisi_id) VALUES ($1,$2,$3,'Örnek',$4,$5,$6,$7,$8,$9) RETURNING id", [f, s, ad, giris, ek.cikis ?? null, ek.neden ?? null, ucret, gorev, ek.kisiId ?? null]))[0].id);
    pA = await kisi(fX, sX, "Personel A", "2020-01-05", 3_000_000, "Satış Danışmanı");
    pB = await kisi(fX, sX, "Personel B", "2020-01-05", 4_000_000, " satış  danışmanı");
    pC = await kisi(fX, sX, "Personel C", "2025-11-15", 4_000_000, "Satış Danışmanı");
    pM = await kisi(fX, sX, "Müdür M", "2019-01-05", 7_000_000, "Mağaza Müdürü");
    pY = await kisi(fY, sY, "Personel Y", "2020-01-05", 5_000_000, "Satış Danışmanı");
    pK = await kisi(fY, sY, "Yarım K", "2020-01-05", 2_000_000, "Satış Danışmanı");
    await sql("UPDATE personel SET sozlesme_turu = 'KISMİ SÜRELİ' WHERE id = $1", [pK]);
    await kisi(fX, sX, "Ayrılan I", "2026-02-01", 3_000_000, "Satış Danışmanı", { cikis: "2026-03-15", neden: "03" });
    await kisi(fX, sX, "Ayrılan J", "2020-02-01", 3_000_000, "Satış Danışmanı", { cikis: "2026-04-15", neden: "4" });
    await kisi(fX, sX, "Ayrılan K", "2020-02-01", 3_000_000, "Mağaza Müdürü", { cikis: "2026-04-20", neden: "08" });
    await kisi(fX, sX, "Nakil N", "2020-02-01", 3_000_000, "Satış Danışmanı", { cikis: "2026-05-10", neden: "16" });
    await sql("INSERT INTO personel_gecmis (personel_id, tarih, tur, eski_deger, yeni_deger, kaynak, kullanici) VALUES ($1,'2026-06-01','GÖREV','Satış / Stajyer','Satış / Satış Danışmanı','SİSTEM','test'), ($2,'2026-11-01','GÖREV','Depo / Satış Danışmanı','Satış / Satış Danışmanı','SİSTEM','test'), ($2,'2026-11-05','GÖREV','Satış / SATIŞ  DANIŞMANI','Satış / Satış Danışmanı','SİSTEM','test')", [pB, pA]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    ikX = await kullanici("kariyer.x", "BORDRO_SORUMLUSU", [fX]);
    // Kariyeri görür, ücreti görmez
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('UCRETSIZ','Ücretsiz',FALSE)");
    const grup = (await sql("INSERT INTO izin_grubu (kod, ad) VALUES ('G_UCRETSIZ','Ücretsiz') RETURNING id"))[0].id;
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT $1, k, 'ver' FROM unnest(ARRAY['firma.oku','personel.oku','kariyer.oku','denetim.oku']) k", [grup]);
    await sql("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('UCRETSIZ',$1)", [grup]);
    ucretsiz = await kullanici("kariyer.u", "UCRETSIZ", [fX]);
    muhasebe = await kullanici("kariyer.m", "GORUNTULEYICI", [fX]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });
  let g1 = 0, g2 = 0, kritik = 0;
  const BANT = { altKurus: 3_200_000, ortaKurus: 4_000_000, ustKurus: 4_800_000 };

  it("kademe ve bant: kayıt, eşleme, silme kuralları, denetim izi", async () => {
    g1 = (await tamam(admin, "ucret:kademeKaydet", { kod: "G1", ad: "Satış Danışmanı", sira: 1 })).id;
    g2 = (await tamam(admin, "ucret:kademeKaydet", { kod: "G5", ad: "Mağaza Müdürü", sira: 5 })).id;
    await hata(admin, "ucret:kademeKaydet", 409, { kod: "G1", ad: "Başka", sira: 2 });
    await hata(admin, "ucret:bantKaydet", 422, g1, "2026-01-01", "NET", { ...BANT, altKurus: 9_000_000 });
    await hata(admin, "ucret:bantKaydet", 422, g1, "2026-01-15", "NET", BANT);
    await tamam(admin, "ucret:bantKaydet", g1, "2026-01-01", "NET", BANT);
    await tamam(admin, "ucret:bantKaydet", g1, "2027-01-01", "NET", { altKurus: 4_000_000, ortaKurus: 5_000_000, ustKurus: 6_000_000 });
    await tamam(admin, "ucret:bantKaydet", g2, "2026-01-01", "NET", { altKurus: 8_000_000, ortaKurus: 9_000_000, ustKurus: 10_000_000 });
    await tamam(admin, "ucret:bantKaydet", g2, "2028-01-01", "NET", BANT);
    await tamam(admin, "ucret:bantKaydet", g2, "2028-01-01", "NET", null);
    await tamam(admin, "ucret:gorevKademe", "satış danışmanı", g1);
    await tamam(admin, "ucret:gorevKademe", "Mağaza Müdürü", g2);
    await hata(admin, "ucret:gorevKademe", 422, "Olmayan Görev", g1);
    await hata(admin, "ucret:kademeSil", 409, g1);
    for (const x of ["ucret:kademeKaydet", "ucret:bantKaydet", "ucret:gorevKademe", "ucret:kademeSil", "kariyer:notKaydet", "kariyer:adimKaydet", "kariyer:kritikKaydet", "kariyer:adayKaydet"]) await hata(muhasebe, x, 403, 1);
    // Bütün firmaları etkileyen kayıt, tek firmaya yetkili kullanıcıya kapalıdır.
    for (const [x, ...a] of [["ucret:kademeKaydet", { kod: "G9", ad: "x", sira: 9 }], ["ucret:bantKaydet", g1, "2026-01-01", "NET", null], ["ucret:gorevKademe", "Mağaza Müdürü", null], ["ucret:kademeSil", g1], ["kariyer:adimKaydet", { kaynak: "Satış Danışmanı", hedef: "Mağaza Müdürü", minAy: 1, minHarf: null, sart: null }], ["kariyer:adimSil", 1]] as [string, ...unknown[]][])
      expect((await hata(ikX, x, 403, ...a)).hata?.kod ?? "firma-izni-yok", x).toBe("firma-izni-yok");
    const y = await tamam(admin, "ucret:yapi");
    expect(y.kademeler.map((k: any) => [k.kod, k.bantlar.length])).toEqual([["G1", 2], ["G5", 1]]);
    expect(y.gorevler).toEqual([{ anahtar: "SATIŞ DANIŞMANI", ad: expect.any(String), kisi: 5, kademeId: g1 }, { anahtar: "MAĞAZA MÜDÜRÜ", ad: "Mağaza Müdürü", kisi: 1, kademeId: g2 }]);
    expect((await tamam(ikX, "ucret:yapi")).gorevler[0].kisi).toBe(3);
    expect(Number((await sql("SELECT count(*) n FROM denetim_izi WHERE tablo IN ('ucret_kademesi','ucret_bandi','gorev_kademesi')"))[0].n)).toBe(9);
  });

  it("performans notu: kayıt, silme, firma kapsamı, denetim izi", async () => {
    expect((await tamam(admin, "kariyer:notKaydet", 2026, [{ personelId: pA, harf: "A", aciklama: null }, { personelId: pB, harf: "C", aciklama: "x" }, { personelId: pC, harf: "D", aciklama: null }])).degisen).toBe(3);
    expect((await tamam(admin, "kariyer:notKaydet", 2026, [{ personelId: pA, harf: "A", aciklama: null }, { personelId: pC, harf: null, aciklama: null }])).degisen).toBe(1);
    await hata(ikX, "kariyer:notKaydet", 404, 2026, [{ personelId: pB, harf: "A", aciklama: null }, { personelId: pY, harf: "A", aciklama: null }]);
    await hata(admin, "kariyer:notKaydet", 422, 2026, [{ personelId: pA, harf: "E", aciklama: null }]);
    const l = await tamam(ikX, "kariyer:notlar", 2026);
    expect(Object.fromEntries(l.map((x: any) => [x.personelId, x.harf]))).toEqual({ [pA]: "A", [pB]: "C", [pC]: null, [pM]: null });
    expect((await tamam(admin, "kariyer:notlar", 2027)).find((x: any) => x.personelId === pA)).toMatchObject({ harf: null, oncekiHarf: "A" });
    expect((await tamam(admin, "kariyer:notlar", 2024)).map((x: any) => x.personelId)).not.toContain(pC);
  });

  it("nota göre zam: oranı not ve eski bant belirler, zamlı ücret yeni bantla karşılaştırılır", async () => {
    const satir = (o: string) => ({ ALT: String(Number(o) + 5), ORTA: o, UST: o });
    const girdi = { ayar: { yururluk: "2027-01-01", oran: "20", matris: { A: satir("30"), B: satir("25"), C: satir("22"), D: satir("0") }, tabanNetKurus: 2_900_000, tabanBrutKurus: 3_500_000, tamTl: false, sikismaYuzde: 0, kidemAy: 12, sikismaDuzelt: false }, kapsam: { firmaId: fX, departman: null, gorev: null }, elle: {}, haric: [] };
    expect((await tamam(admin, "ucret:personel", "2027-01-01")).kisiler.find((x: any) => x.personelId === pA)).toMatchObject({ kademeKod: "G1", harf: "A", bantOnce: BANT, bant: { altKurus: 4_000_000 } });
    const t = await tamam(admin, "ucret:kararKaydet", "Nota göre", girdi), k = await tamam(admin, "ucret:karar", t.id);
    expect(Object.fromEntries(k.satirlar.map((s: any) => [s.personelId, s.yeniKurus]))).toEqual({ [pA]: 4_050_000, [pB]: 4_880_000, [pC]: 4_800_000, [pM]: 8_400_000 });
    expect(k.satirlar.find((s: any) => s.personelId === pM).uyarilar).toContain("NOT_YOK");
    expect(k.girdi.ayar.matris.A.ALT).toBe("35");
    await hata(admin, "ucret:kararKaydet", 422, "Bozuk", { ...girdi, ayar: { ...girdi.ayar, matris: { A: satir("30") } } });
  });

  it("nota göre taslak: not izni olmayan ayrıntıyı görmez, not değişince uygulanmaz", async () => {
    const [t] = (await tamam(admin, "ucret:kararlar")) as any[];
    expect((await tamam(ikX, "ucret:karar", t.id)).satirlar).toHaveLength(4);
    await hata(muhasebe, "ucret:karar", 403, t.id);
    expect((await tamam(muhasebe, "ucret:personel", "2027-01-01")).kisiler.every((x: any) => !x.harf)).toBe(true);
    await tamam(admin, "kariyer:notKaydet", 2026, [{ personelId: pA, harf: "D", aciklama: null }]);
    expect(JSON.stringify(await hata(admin, "ucret:kararUygula", 409, t.id, t.surum))).toContain("Personel A Örnek");
    await tamam(admin, "kariyer:notKaydet", 2026, [{ personelId: pA, harf: "A", aciklama: null }]);
  });

  it("görevi kalmayan kademe bağı görünür ve kaldırılır", async () => {
    const g = (await tamam(admin, "ucret:kademeKaydet", { kod: "GX", ad: "Eski", sira: 9 })).id;
    const id = Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, gorev) VALUES ($1,$2,'Geçici','Örnek','2026-12-01',3000000,'Eski Görev') RETURNING id", [fX, sX]))[0].id);
    await tamam(admin, "ucret:gorevKademe", "Eski Görev", g);
    await sql("DELETE FROM personel WHERE id = $1", [id]);
    expect((await tamam(admin, "ucret:yapi")).gorevler.find((x: any) => x.kademeId === g)).toMatchObject({ ad: "Eski Görev", kisi: 0 });
    await tamam(admin, "ucret:gorevKademe", "Eski Görev", null);
    await tamam(admin, "ucret:kademeSil", g);
  });

  it("kariyer basamağı ve adaylar: süre, not, hedef bant; ücret izni olmayan tutar görmez", async () => {
    await hata(admin, "kariyer:adimKaydet", 422, { kaynak: "Satış Danışmanı", hedef: "SATIŞ danışmanı", minAy: 1, minHarf: null, sart: null });
    const adim = await tamam(admin, "kariyer:adimKaydet", { kaynak: "Satış Danışmanı", hedef: "Mağaza Müdürü", minAy: 36, minHarf: "B", sart: "Eğitim" });
    await hata(admin, "kariyer:adimKaydet", 409, { kaynak: "Satış Danışmanı", hedef: "Mağaza Müdürü", minAy: 1, minHarf: null, sart: null });
    const l = await tamam(ikX, "kariyer:adaylar"), al = (id: number) => l.find((x: any) => x.personelId === id);
    expect(l.map((x: any) => x.personelId).sort()).toEqual([pA, pB, pC].sort());
    // A: yalnız departmanı değişmiş, görevde 2020'den beri
    expect(al(pA)).toMatchObject({ gorevBaslangic: "2020-01-05", eksikler: [], risk: true, sart: "Eğitim", ucret: { aylikKurus: 3_000_000, hedefAltKurus: 8_000_000, oneriKurus: 8_000_000, bantOrani: 0.75 } });
    expect(al(pB)).toMatchObject({ gorevBaslangic: "2026-06-01", eksikler: ["SURE", "NOT_DUSUK"], risk: false });
    expect(al(pC).eksikler).toEqual(["SURE", "NOT_YOK"]);
    // Kısmi süreli: tam zamanlı bant kullanılmaz (hedef bant altı 80.000 önerilmez, risk çıkmaz)
    expect((await tamam(admin, "kariyer:adaylar")).find((x: any) => x.personelId === pK)).toMatchObject({ kismi: true, risk: false, ucret: { hedefAltKurus: null, oneriKurus: 2_300_000, bantOrani: null } });
    const u = await tamam(ucretsiz, "kariyer:adaylar");
    expect(u).toHaveLength(3);
    expect(u.every((x: any) => x.ucret === null && x.risk === false)).toBe(true);
    await tamam(admin, "kariyer:adimSil", adim.id);
    expect(await tamam(admin, "kariyer:adimlar")).toEqual([]);
  });

  it("yedekleme: kritik görev, adaylar, başka firmadaki adayın gizlenmesi", async () => {
    await hata(ikX, "kariyer:kritikKaydet", 403, { firmaId: fY, lokasyonId: null, gorev: "Mağaza Müdürü", aciklama: null });
    kritik = (await tamam(admin, "kariyer:kritikKaydet", { firmaId: fX, lokasyonId: null, gorev: "mağaza müdürü", aciklama: null })).id;
    await hata(admin, "kariyer:kritikKaydet", 409, { firmaId: fX, lokasyonId: null, gorev: "Mağaza Müdürü", aciklama: null });
    await tamam(ikX, "kariyer:adayKaydet", kritik, pA, "GELISIYOR", "2027 eğitim");
    await hata(ikX, "kariyer:adayKaydet", 404, kritik, pY, "HAZIR");
    await hata(admin, "kariyer:adayKaydet", 422, kritik, pM, "HAZIR");
    await tamam(admin, "kariyer:adayKaydet", kritik, pY, "HAZIR", "gizli not");
    const [x] = await tamam(ikX, "kariyer:yedekler");
    expect(x).toMatchObject({ gorevAd: "Mağaza Müdürü", gorevdekiler: ["Müdür M Örnek"] });
    expect(x.adaylar.map((a: any) => [a.ad, a.hazirlik, a.aciklama, a.harf])).toEqual([["Başka firmadan aday", "HAZIR", null, null], ["Personel A Örnek", "GELISIYOR", "2027 eğitim", "A"]]);
    expect((await tamam(admin, "kariyer:yedekler"))[0].adaylar[0]).toMatchObject({ ad: "Personel Y Örnek", aciklama: "gizli not", ayrildi: false });
    await tamam(admin, "kariyer:adayKaydet", kritik, pY, null);
    // Aday terfi edince kendine yedek sayılmaz
    await tamam(ikX, "kariyer:adayKaydet", kritik, pA, "HAZIR");
    await sql("UPDATE personel SET gorev = 'Mağaza Müdürü' WHERE id = $1", [pA]);
    expect((await tamam(ikX, "kariyer:yedekler"))[0].adaylar[0]).toMatchObject({ hazirlik: "HAZIR", gorevde: true });
    await sql("UPDATE personel SET gorev = 'Satış Danışmanı' WHERE id = $1", [pA]);
    await tamam(admin, "kariyer:kritikSil", kritik);
    expect(await tamam(admin, "kariyer:yedekler")).toEqual([]);
  });

  it("denetim izinde not ve bant, izni olmayandan gizlenir", async () => {
    await tamam(admin, "kariyer:notKaydet", 2026, [{ personelId: pB, harf: "C", aciklama: "yazılı değerlendirme" }]);
    const izi = async (kim: string, tablo: string, id: number) => JSON.stringify(await tamam(kim, "denetim:kayit", tablo, id));
    expect(await izi(admin, "performans_notu", pB)).toContain("yazılı değerlendirme");
    expect(await izi(admin, "ucret_bandi", g1)).toContain("ortaKurus");
    expect(await izi(ucretsiz, "ucret_bandi", g1)).not.toMatch(/(alt|orta|ust)Kurus/);
    await sql("DELETE FROM izin_grubu_izin WHERE izin_kod = 'kariyer.oku' AND grup_id = (SELECT id FROM izin_grubu WHERE kod = 'G_UCRETSIZ')");
    const yeni = await kullanici("kariyer.d", "UCRETSIZ", [fX]);
    expect(await izi(yeni, "performans_notu", pB)).not.toMatch(/yazılı değerlendirme|harf/);
  });

  it("işten ayrılma oranı: nakil sayılmaz, nedenler ve ilk 90 gün ayrılır", async () => {
    const l = await tamam(ikX, "kariyer:ayrilma", "2026-10"), al = (tur: string, ad?: string) => l.find((x: any) => x.tur === tur && (!ad || x.ad === ad));
    // Kasım 2025 başı: A, B, M, J, K, N = 6; Ekim 2026 sonu: A, B, C, M = 4
    expect(al("TOPLAM")).toMatchObject({ bas: 6, son: 4, ayrilan: 3, kendi: 1, isveren: 1, diger: 1, ilk90: 1, ilkYil: 1, nakil: 1 });
    expect(l.filter((x: any) => x.tur === "AY").map((x: any) => x.ad)).toHaveLength(12);
    expect(al("AY", "2026-04")).toMatchObject({ ayrilan: 2, bas: 7 });
    expect(l.filter((x: any) => x.tur === "GOREV").map((x: any) => [x.ad.trim().toLocaleLowerCase("tr").replace(/\s+/g, " "), x.ayrilan])).toEqual([["satış danışmanı", 2], ["mağaza müdürü", 1]]);
    expect(al("LOKASYON")).toMatchObject({ ad: "Lokasyonu yok", firmaKod: "UX" });
    expect((await tamam(admin, "kariyer:ayrilma", "2026-10", fY)).find((x: any) => x.tur === "TOPLAM")).toMatchObject({ bas: 2, son: 2, ayrilan: 0 });
    await hata(ikX, "kariyer:ayrilma", 403, "2026-10", fY);
    await hata(admin, "kariyer:ayrilma", 422, "2026-13");
  });

  it("nakilden sonra not yeni karta da geçerlidir, kod büyük küçük harfe bakmadan tekildir", async () => {
    const kisiId = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('00000000000','Nakilli Z','Örnek') RETURNING id"))[0].id;
    const kart = async (f: number, s: number, giris: string, cikis: string | null) => Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, kidem_baslangic, ucret_kurus, gorev, kisi_id) VALUES ($1,$2,'Nakilli Z','Örnek',$3,$4,$5,'2020-01-05',4000000,'Satış Danışmanı',$6) RETURNING id", [f, s, giris, cikis, cikis && "16", kisiId]))[0].id);
    const eski = await kart(fY, sY, "2020-01-05", "2026-11-30"), yeni = await kart(fX, sX, "2026-12-01", null);
    await sql("INSERT INTO performans_notu (personel_id, yil, harf, not_aciklamasi, kaydeden) VALUES ($1,2026,'A','eski kart yazısı','test')", [eski]);
    const not = async (kim: string) => (await tamam(kim, "kariyer:notlar", 2026)).find((x: any) => x.personelId === yeni);
    const zam = async () => (await tamam(admin, "ucret:personel", "2027-01-01")).kisiler.find((x: any) => x.personelId === yeni);
    expect(await not(admin)).toMatchObject({ harf: "A", aciklama: "eski kart yazısı" });
    expect(await not(ikX)).toMatchObject({ harf: "A", aciklama: null });   // eski firmaya yetkisi yok: yazı gizli
    expect((await zam()).harf).toBe("A");
    expect((await hata(ikX, "kariyer:notKaydet", 409, 2026, [{ personelId: yeni, harf: null, aciklama: null }])).hata).toBe("not-eski-kartta");
    await tamam(ikX, "kariyer:notKaydet", 2026, [{ personelId: yeni, harf: "C", aciklama: null }]);
    expect((await zam()).harf).toBe("C");
    await tamam(admin, "ucret:kademeKaydet", { kod: "zz1", ad: "Deneme", sira: 9 });
    expect((await hata(admin, "ucret:kademeKaydet", 409, { kod: "ZZ1", ad: "Deneme 2", sira: 9 })).hata).toBe("kod-var");
  });

  it("organizasyonda görev adı değişince kademe, basamak ve kritik görev bağı taşınır", async () => {
    const birimId = await tamam(admin, "org:birimKaydet", { firmaId: null, kisaltma: "DNM", ad: "Deneme" });
    const gorev = (ad: string, kisaltma: string) => ({ birimId, ad, kisaltma });
    const id = await tamam(admin, "org:gorevKaydet", gorev("Kasa Sorumlusu", "KS")), ikinci = await tamam(admin, "org:gorevKaydet", gorev("KASA  sorumlusu", "K2"));
    await tamam(admin, "org:gorevKaydet", gorev("Kasa Şefi", "KF"));
    const kademe = (await sql("SELECT id FROM ucret_kademesi ORDER BY id LIMIT 1"))[0].id;
    await tamam(admin, "ucret:gorevKademe", "Kasa Sorumlusu", kademe);
    await tamam(admin, "kariyer:adimKaydet", { kaynak: "Kasa Sorumlusu", hedef: "Kasa Şefi", minAy: 12, minHarf: null, sart: null });
    await tamam(admin, "kariyer:kritikKaydet", { firmaId: fX, lokasyonId: null, gorev: "Kasa Sorumlusu", aciklama: null });
    const durum = async () => ({
      kademe: (await sql("SELECT gorev_anahtar a FROM gorev_kademesi WHERE gorev_anahtar LIKE 'KASA %' ORDER BY 1")).map((x: any) => x.a),
      adim: (await sql("SELECT kaynak_anahtar a FROM kariyer_adimi WHERE hedef_anahtar = 'KASA ŞEFİ' ORDER BY 1")).map((x: any) => x.a),
      kritik: (await sql("SELECT gorev_ad a FROM kritik_gorev")).map((x: any) => x.a) });
    // Aynı adı başka görev de kullanıyor: eski bağ kalır, yeni ad da bağlanır
    await tamam(admin, "org:gorevKaydet", gorev("Kasa Uzmanı", "KS"), id);
    expect(await durum()).toEqual({ kademe: ["KASA SORUMLUSU", "KASA UZMANI"], adim: ["KASA SORUMLUSU", "KASA UZMANI"], kritik: ["Kasa Sorumlusu"] });
    // Son kullanan da değişince eski ad boşta kalmaz
    await tamam(admin, "org:gorevKaydet", gorev("Kasa Uzmanı", "K2"), ikinci);
    expect(await durum()).toEqual({ kademe: ["KASA UZMANI"], adim: ["KASA UZMANI"], kritik: ["Kasa Uzmanı"] });
    expect(Number((await sql("SELECT count(*) n FROM denetim_izi WHERE olay = 'GOREV_BAGLARI_TASINDI'"))[0].n)).toBe(2);
  });
});
