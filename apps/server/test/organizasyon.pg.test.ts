import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Organizasyon — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_org_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0;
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
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("org.goruntule", "GORUNTULEYICI", [fY]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("kod zinciri, tekrar ve kod değişmezliği", async () => {
    const d = await tamam(admin, "org:birimKaydet", { firmaId: fX, kisaltma: "ld", ad: "Lojistik" });
    const b = await tamam(admin, "org:birimKaydet", { firmaId: fX, ustId: d, kisaltma: "tt", ad: "Tedarik ve Transfer" });
    await hata(admin, "org:birimKaydet", 409, { firmaId: fX, kisaltma: "LD", ad: "Lojistik 2" });
    await hata(admin, "org:birimKaydet", 422, { firmaId: fX, ustId: b, kisaltma: "XX", ad: "Birimin birimi olmaz" });
    await hata(admin, "org:birimKaydet", 422, { firmaId: fX, kisaltma: "L", ad: "Kısa" });
    const g = await tamam(admin, "org:gorevKaydet", { birimId: b, kisaltma: "mk", ad: "Mağaza Müdürü", sgkMeslekKodu: "5223.03", seviye: "MUDUR" });
    await hata(admin, "org:gorevKaydet", 422, { birimId: b, kisaltma: "ZZ", ad: "Hatalı SGK", sgkMeslekKodu: "5223" });
    await hata(admin, "org:gorevKaydet", 409, { birimId: b, kisaltma: "MK", ad: "Aynı kod" });
    const agac = await tamam(admin, "org:sema", fX);
    expect(agac.birimler.map((x: any) => x.kod)).toEqual(["D-LD", "D-LD-TT"]);
    expect(agac.gorevler.map((x: any) => x.kod)).toEqual(["LD-MK"]);
    // kısaltma sonradan değişmez, ad değişebilir
    await hata(admin, "org:gorevKaydet", 409, { birimId: b, kisaltma: "MX", ad: "Mağaza Müdürü" }, g);
    await tamam(admin, "org:gorevKaydet", { birimId: b, kisaltma: "MK", ad: "Mağaza Müdürü (Yeni Ad)", sgkMeslekKodu: "5223.03" }, g);
    await hata(admin, "org:birimKaydet", 409, { firmaId: fX, kisaltma: "LX", ad: "Lojistik" }, d);
    expect((await sql("SELECT kod FROM org_gorev WHERE id = $1", [g]))[0].kod).toBe("LD-MK");
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo = 'org_gorev' AND kayit_id = $1 ORDER BY id", [g])).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE"]);
  });

  it("görev tanımı: madde kodları yeniden kullanılmaz, onay akışı, belge kodu, yürürlük/arşiv", async () => {
    const g = (await sql("SELECT id FROM org_gorev WHERE kod = 'LD-MK'"))[0].id;
    const girdi = { gorevId: g, amac: "Mağaza operasyonunu yönetir", hazirlayan: "Hazırlayan A", maddeler: [{ tur: "GOREV", metin: "Günlük açılış kontrolü" }, { tur: "SORUMLULUK", metin: "Stok sayımı" }] };
    const t1 = await tamam(admin, "org:tanimKaydet", girdi);
    let liste = await tamam(admin, "org:tanimListe", g);
    expect(liste[0].maddeler.map((m: any) => m.kod)).toEqual(["G-LD-MK-01", "G-LD-MK-02"]);
    expect(liste[0].surum_kodu).toBe("GT-LD-MK/v1");
    // ikinci madde silinip yenisi eklenir: kod 03 olur (02 yeniden verilmez)
    await tamam(admin, "org:tanimKaydet", { ...girdi, maddeler: [{ kod: "G-LD-MK-01", tur: "GOREV", metin: "Günlük açılış kontrolü (güncel)" }, { tur: "YETKI", metin: "Vardiya değişikliği onayı" }] }, t1);
    liste = await tamam(admin, "org:tanimListe", g);
    expect(liste[0].maddeler.map((m: any) => m.kod)).toEqual(["G-LD-MK-01", "G-LD-MK-03"]);
    await hata(admin, "org:tanimDurum", 409, t1, "YURURLUKTE"); // önce onay
    await tamam(admin, "org:tanimDurum", t1, "ONAYLI");
    liste = await tamam(admin, "org:tanimListe", g);
    expect(liste[0]).toMatchObject({ durum: "ONAYLI", belge_kodu: "İK-GT-001", revizyon: "Rev 01", onaylayan: "yonetici" });
    await hata(admin, "org:tanimKaydet", 409, girdi, t1); // taslak değil
    await tamam(admin, "org:tanimDurum", t1, "YURURLUKTE");
    // yeni sürüm: v2
    const t2 = await tamam(admin, "org:tanimKaydet", { ...girdi, hazirlayan: "Hazırlayan B" });
    await tamam(admin, "org:tanimDurum", t2, "ONAYLI");
    await tamam(admin, "org:tanimDurum", t2, "YURURLUKTE");
    liste = await tamam(admin, "org:tanimListe", g);
    expect(liste.map((x: any) => [x.surum, x.durum, x.belge_kodu])).toEqual([[2, "YURURLUKTE", "İK-GT-002"], [1, "ARSIV", "İK-GT-001"]]);
    // hazırlayan kendi tanımını onaylayamaz
    const t3 = await tamam(admin, "org:tanimKaydet", { ...girdi, hazirlayan: "yonetici" });
    await hata(admin, "org:tanimDurum", 409, t3, "ONAYLI");
    await hata(admin, "org:tanimKaydet", 422, { ...girdi, maddeler: [{ tur: "GOREV", metin: "x" }] });
  });

  it("kontrol: serbest metin görev katalogla eşleşir; personele yazılmaz; silme koruması", async () => {
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, gorev) VALUES ($1,$2,'Personel A','X','2025-01-01','MAĞAZA MÜDÜRÜ (YENİ AD)')", [fX, sX]);
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, gorev) VALUES ($1,$2,'Personel B','X','2025-01-01','Kasiyer')", [fX, sX]);
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris) VALUES ($1,$2,'Personel C','X','2025-01-01')", [fX, sX]);
    const k = await tamam(admin, "org:kontrol", fX);
    expect(k.gorevsizPersonel).toBe(1);
    expect(k.eslesme.find((e: any) => e.gorev.startsWith("MAĞAZA"))).toMatchObject({ oneriKod: "LD-MK", personelSayisi: 1, bagli: 0 });
    expect(k.eslesme.find((e: any) => e.gorev === "Kasiyer").oneriKod).toBeNull();
    expect(k.tanimsizGorevler).toEqual([]);
    expect(k.sgkKodsuzGorevler).toEqual([]);
    expect((await sql("SELECT count(*)::int n FROM personel WHERE org_gorev_id IS NOT NULL"))[0].n).toBe(0);
    const g = (await sql("SELECT id, birim_id FROM org_gorev WHERE kod = 'LD-MK'"))[0];
    await hata(admin, "org:gorevSil", 409, g.id);
    await hata(admin, "org:birimSil", 409, g.birim_id);
    const bos = await tamam(admin, "org:gorevKaydet", { birimId: g.birim_id, kisaltma: "ST", ad: "Sevkiyat Temsilcisi" });
    expect((await tamam(admin, "org:kontrol", fX)).tanimsizGorevler.map((x: any) => x.kod)).toContain("LD-ST");
    await tamam(admin, "org:gorevSil", bos);
    expect((await sql("SELECT count(*)::int n FROM org_gorev WHERE id = $1", [bos]))[0].n).toBe(0);
  });

  it("yetki ve firma kapsamı: görüntüleyici yazamaz, başka firmayı göremez", async () => {
    await hata(goruntuleyici, "org:birimKaydet", 403, { firmaId: fY, kisaltma: "YN", ad: "Yönetim" });
    await hata(goruntuleyici, "org:tanimDurum", 403, 1, "ONAYLI");
    await hata(goruntuleyici, "org:sema", 404, fX);
    const d = await tamam(admin, "org:birimKaydet", { firmaId: fY, kisaltma: "YN", ad: "Yönetim" });
    expect((await tamam(goruntuleyici, "org:sema", fY)).birimler.map((b: any) => b.id)).toEqual([d]);
    expect((await tamam(admin, "org:sema", fX)).birimler.every((b: any) => b.firma_id === fX)).toBe(true);
  });

  it("grup geneli (firma bağımsız) yapı ve 10 kademeli seviye (OZEL dahil)", async () => {
    const sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const dGenel = await tamam(admin, "org:birimKaydet", { firmaId: null, kisaltma: "OZ", ad: "Özel Operasyonlar" });
    const bGenel = await tamam(admin, "org:birimKaydet", { firmaId: null, ustId: dGenel, kisaltma: "AC", ad: "Tesis A" });
    await hata(admin, "org:birimKaydet", 409, { firmaId: null, kisaltma: "OZ", ad: "Tekrar" });
    const gOzel = await tamam(admin, "org:gorevKaydet", { birimId: bGenel, kisaltma: "SY", ad: "Özel Görevli", seviye: "OZEL", sgkMeslekKodu: "4110.08" });
    const gUst = await tamam(admin, "org:gorevKaydet", { birimId: dGenel, kisaltma: "GM", ad: "Genel Müdür", seviye: "UST_YONETIM" });
    expect((await tamam(goruntuleyici, "org:sema", null)).gorevler.map((x: any) => [x.kod, x.seviye])).toEqual([["OZ-GM", "UST_YONETIM"], ["OZ-SY", "OZEL"]]);
    // Aynı görev iki ayrı firmadaki personelle eşleşir; grup geneli kontrol toplamı verir, firma yetkili görüntüleyici yalnız kendi firmasını sayar.
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, gorev, org_gorev_id) VALUES ($1,$2,'Personel D','X','2025-01-01','Özel Görevli',$3)", [fX, sX, gOzel]);
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, gorev, org_gorev_id) VALUES ($1,$2,'Personel E','Y','2025-01-01','Özel Görevli',$3)", [fY, sY, gOzel]);
    expect((await tamam(admin, "org:sema", null)).gorevler.find((x: any) => x.id === gOzel).personel_sayisi).toBe(2);
    expect((await tamam(goruntuleyici, "org:sema", null)).gorevler.find((x: any) => x.id === gOzel).personel_sayisi).toBe(1);
    const kg = await tamam(admin, "org:kontrol", null);
    expect(kg.eslesme.find((e: any) => e.gorev === "Özel Görevli")).toMatchObject({ oneriKod: "OZ-SY", personelSayisi: 2, bagli: 2 });
    const tg = await tamam(admin, "org:tanimKaydet", { gorevId: gUst, hazirlayan: "Hazırlayan A", maddeler: [{ tur: "GOREV", metin: "Grup yönetimi" }] });
    await tamam(admin, "org:tanimDurum", tg, "ONAYLI");
    expect((await tamam(admin, "org:tanimListe", gUst))[0]).toMatchObject({ belge_kodu: "İK-GT-001", durum: "ONAYLI" });
  });

  it("prim rolü kaydetme/güncelleme ve serbest metin görevleri personele toplu bağlama", async () => {
    const dPrim = await tamam(admin, "org:birimKaydet", { firmaId: null, kisaltma: "MG", ad: "Mağaza Operasyon" });
    const gSat = await tamam(admin, "org:gorevKaydet", { birimId: dPrim, kisaltma: "SD", ad: "Satış Uzmanı", primRolu: "SATIS" });
    expect((await tamam(admin, "org:sema", null)).gorevler.find((x: any) => x.id === gSat).prim_rolu).toBe("SATIS");
    await tamam(admin, "org:gorevKaydet", { birimId: dPrim, kisaltma: "SD", ad: "Satış Uzmanı", primRolu: "MUDUR" }, gSat);
    expect((await tamam(admin, "org:sema", null)).gorevler.find((x: any) => x.id === gSat).prim_rolu).toBe("MUDUR");

    const pId = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, gorev) VALUES ($1,$2,'Personel F','Test','2025-02-01','Satış Danışman') RETURNING id", [fX, sX]))[0].id;
    const esle = await tamam(admin, "org:personelEsle", [{ gorevMetni: "Satış Danışman", orgGorevId: gSat, tarih: "2026-11-01" }]);
    expect(esle).toEqual({ guncellenen: 1 });
    const pSonra = (await sql("SELECT org_gorev_id, org_birim_id, gorev, departman FROM personel WHERE id = $1", [pId]))[0];
    expect(pSonra).toMatchObject({ org_gorev_id: gSat, org_birim_id: dPrim, gorev: "Satış Uzmanı", departman: "Mağaza Operasyon" });
    const gecmis = await tamam(admin, "personel:gecmis", pId);
    expect(gecmis[0]).toMatchObject({ tur: "GÖREV", tarih: "2026-11-01", eski_deger: "Satış Danışman", yeni_deger: "Satış Uzmanı", org_gorev_id: gSat, org_gorev_kod: "MG-SD", kaynak: "AKTARIM" });

    // departman adı değişince kartlar yeni adı alır; elle farklı yazılmış departman metnine dokunulmaz
    const pDiger = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, departman, org_birim_id) VALUES ($1,$2,'Personel G','Test','2025-02-01','Elle Yazılmış',$3) RETURNING id", [fX, sX, dPrim]))[0].id;
    await tamam(admin, "org:birimKaydet", { firmaId: null, kisaltma: "MG", ad: "Mağaza İşletme" }, dPrim);
    expect((await sql("SELECT departman FROM personel WHERE id = $1", [pId]))[0].departman).toBe("Mağaza İşletme");
    expect((await sql("SELECT departman FROM personel WHERE id = $1", [pDiger]))[0].departman).toBe("Elle Yazılmış");
    expect((await sql("SELECT count(*)::int AS n FROM denetim_izi WHERE tablo = 'personel' AND kayit_id = $1 AND olay = 'ORG_DEPARTMAN_AD'", [pId]))[0].n).toBe(1);
  });
});
