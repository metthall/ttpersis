import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sqlEkraniErisimi, type Kimlik } from "../src/kimlik.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("kimlik ve yetki — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string;
  const sema = `t_kim_${Date.now().toString(36)}`;
  let firmaA = 0, firmaB = 0, subeA = 0, subeB = 0, perA = 0, perB = 0, donemA = 0;
  let admin = "";
  let adminGeciciParola = "";

  type Yanit = { durum: number; json: any; basliklar: Headers };
  async function istek(yontem: string, yol: string, o: { govde?: unknown; bearer?: string; cerez?: string; csrf?: string } = {}): Promise<Yanit> {
    const baslik: Record<string, string> = {};
    if (o.govde !== undefined) baslik["content-type"] = "application/json";
    if (o.bearer) baslik.authorization = `Bearer ${o.bearer}`;
    if (o.cerez) baslik.cookie = `tt_oturum=${o.cerez}`;
    if (o.csrf) baslik["x-csrf-token"] = o.csrf;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: baslik, body: o.govde === undefined ? undefined : JSON.stringify(o.govde) });
    const metin = await r.text();
    return { durum: r.status, json: metin ? JSON.parse(metin) : null, basliklar: r.headers };
  }
  const giris = (kullaniciAdi: string, parola: string) => istek("POST", "/api/oturum", { govde: { kullaniciAdi, parola } });
  async function sql(q: string, p: unknown[] = []) { return (await havuz.query(q, p)).rows; }

  /** Yönetici ile kullanıcı üretir, geçici parolayı değiştirir, kalıcı oturum belirteci döndürür. */
  async function kullanici(ad: string, rol: string, firmalar: number[], tum = false): Promise<string> {
    const o = await istek("POST", "/api/kullanicilar", { bearer: admin, govde: { kullaniciAdi: ad, adSoyad: `Kullanıcı ${ad.toUpperCase()}`, rol, firmalar, tumFirmalar: tum } });
    expect(o.durum).toBe(201);
    const g = await giris(ad, o.json.geciciParola);
    expect(g.durum).toBe(200);
    expect(g.json.parolaDegistirmeli).toBe(true);
    const d = await istek("POST", "/api/ben/parola", { bearer: g.json.belirtec, govde: { eski: o.json.geciciParola, yeni: PAROLA } });
    expect(d.durum).toBe(200);
    const g2 = await giris(ad, PAROLA);
    expect(g2.json.parolaDegistirmeli).toBe(false);
    return g2.json.belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;

    firmaA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OF-A','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    firmaB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OF-B','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    subeA = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez A') RETURNING id", [firmaA]))[0].id;
    subeB = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez B') RETURNING id", [firmaB]))[0].id;
    const ekle = async (f: number, s: number, ad: string, soyad: string, tc: string, ucret: number) =>
      (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, iban, ise_giris, ucret_kurus, departman)
                  VALUES ($1,$2,$3,$4,$5,'TR000000000000000000000001','2026-01-01',$6,'Satış') RETURNING id`, [f, s, ad, soyad, tc, ucret]))[0].id;
    perA = await ekle(firmaA, subeA, "Personel", "Ayşe-A", "10000000146", 3303000);
    perB = await ekle(firmaB, subeB, "Personel", "Bora-B", "20000000046", 4500000);
    donemA = (await sql("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1,2026,1) RETURNING id", [subeA]))[0].id;
    await sql("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1,2026,1)", [subeB]);

    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    expect(ilk).not.toBeNull();
    adminGeciciParola = ilk!.parola;
    const g = await giris(ilk!.kullaniciAdi, adminGeciciParola);
    const d = await istek("POST", "/api/ben/parola", { bearer: g.json.belirtec, govde: { eski: adminGeciciParola, yeni: PAROLA } });
    expect(d.durum).toBe(200);
    admin = (await giris("admin", PAROLA)).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("ilk yönetici yalnız boş tabloda üretilir; parola düz saklanmaz", async () => {
    expect(await ilkYoneticiOlustur(havuz, AYAR)).toBeNull();
    const k = (await sql("SELECT parola_ozeti FROM kullanici WHERE kullanici_adi='admin'"))[0];
    expect(k.parola_ozeti).toMatch(/^scrypt\$1024\$8\$1\$/);
    expect(k.parola_ozeti).not.toContain(PAROLA);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='ILK_YONETICI'"))[0].n).toBe(1);
  });

  it("oturumsuz ve geçersiz belirteçli istekler 401", async () => {
    for (const yol of ["/api/ben", "/api/firmalar", "/api/personel", "/api/rapor/personel-ozet", "/api/kullanicilar", "/api/bordro-donemleri"]) {
      expect((await istek("GET", yol)).durum).toBe(401);
      expect((await istek("GET", yol, { bearer: "uydurma-belirtec" })).durum).toBe(401);
    }
  });

  it("yanlış parola ve bilinmeyen kullanıcı aynı yanıtı verir; 5 hatadan sonra hesap kilitlenir", async () => {
    await istek("POST", "/api/kullanicilar", { bearer: admin, govde: { kullaniciAdi: "kilit.test", adSoyad: "K", rol: "GORUNTULEYICI", tumFirmalar: true } })
      .then(async (o) => { await sql("UPDATE kullanici SET parola_degistirmeli=FALSE WHERE kullanici_adi='kilit.test'"); return o; });
    const yok = await giris("yok.kullanici", "Herhangi-Parola-1234");
    const yanlis = await giris("kilit.test", "Yanlis-Parola-1234");
    expect(yok.durum).toBe(401); expect(yanlis.durum).toBe(401);
    expect(yok.json).toEqual(yanlis.json);
    for (let i = 0; i < 4; i++) await giris("kilit.test", "Yanlis-Parola-1234");
    expect((await sql("SELECT kilit_bitis FROM kullanici WHERE kullanici_adi='kilit.test'"))[0].kilit_bitis).not.toBeNull();
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='HESAP_KILITLENDI'"))[0].n).toBe(1);
    // Kilitliyken doğru parola da girmez: parolayı admin sıfırlamadan bilmiyoruz → sıfırla, kilit kalkar
    const id = (await sql("SELECT id FROM kullanici WHERE kullanici_adi='kilit.test'"))[0].id;
    const s = await istek("POST", `/api/kullanicilar/${id}/parola-sifirla`, { bearer: admin, govde: {} });
    expect(s.durum).toBe(200);
    expect((await giris("kilit.test", s.json.geciciParola)).durum).toBe(200);
  });

  it("kilit süresi dolunca doğru parolayla girilir; kilitliyken girilemez", async () => {
    const o = await istek("POST", "/api/kullanicilar", { bearer: admin, govde: { kullaniciAdi: "kilit2", adSoyad: "K2", rol: "GORUNTULEYICI", tumFirmalar: true } });
    for (let i = 0; i < 5; i++) await giris("kilit2", "Yanlis-Parola-1234");
    expect((await giris("kilit2", o.json.geciciParola)).durum).toBe(401); // doğru parola, hesap kilitli
    await sql("UPDATE kullanici SET kilit_bitis = now() - interval '1 minute' WHERE kullanici_adi='kilit2'");
    expect((await giris("kilit2", o.json.geciciParola)).durum).toBe(200);
  });

  it("aynı IP'den çok başarısız deneme 429 (hız sınırı)", async () => {
    const s2 = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: { ...AYAR, ipLimit: 3 } });
    const t = `http://127.0.0.1:${(await s2.baslat()).port}`;
    await sql("DELETE FROM giris_denemesi");
    const dene = () => fetch(`${t}/api/oturum`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kullaniciAdi: "x.y.z", parola: "Yanlis-Parola-1234" }) });
    const durumlar: number[] = [];
    for (let i = 0; i < 5; i++) durumlar.push((await dene()).status);
    await s2.durdur();
    expect(durumlar).toEqual([401, 401, 401, 429, 429]);
  });

  it("parola kuralı, zorunlu parola değişimi ve değişimde diğer oturumların düşmesi", async () => {
    const o = await istek("POST", "/api/kullanicilar", { bearer: admin, govde: { kullaniciAdi: "yeni.k", adSoyad: "Y", rol: "GORUNTULEYICI", firmalar: [firmaA] } });
    const g = await giris("yeni.k", o.json.geciciParola);
    const b = g.json.belirtec;
    expect((await istek("GET", "/api/firmalar", { bearer: b })).json.hata).toBe("parola-degistir");
    expect((await istek("GET", "/api/ben", { bearer: b })).durum).toBe(200);
    expect((await istek("POST", "/api/ben/parola", { bearer: b, govde: { eski: o.json.geciciParola, yeni: "kisa1" } })).durum).toBe(422);
    expect((await istek("POST", "/api/ben/parola", { bearer: b, govde: { eski: o.json.geciciParola, yeni: "yalnizharfler-uzun" } })).durum).toBe(422);
    expect((await istek("POST", "/api/ben/parola", { bearer: b, govde: { eski: o.json.geciciParola, yeni: "yeni.k-parola-123" } })).durum).toBe(422); // kullanıcı adını içeriyor
    expect((await istek("POST", "/api/ben/parola", { bearer: b, govde: { eski: "yanlis-eski-123456", yeni: PAROLA } })).durum).toBe(401);
    const diger = (await giris("yeni.k", o.json.geciciParola)).json.belirtec;
    expect((await istek("POST", "/api/ben/parola", { bearer: b, govde: { eski: o.json.geciciParola, yeni: PAROLA } })).durum).toBe(200);
    expect((await istek("GET", "/api/ben", { bearer: diger })).durum).toBe(401); // diğer oturum düştü
    expect((await istek("GET", "/api/firmalar", { bearer: b })).durum).toBe(200);
  });

  it("oturum: boşta zaman aşımı, mutlak süre, çıkış ve yönetici sonlandırması", async () => {
    const b = await kullanici("oturum.t", "GORUNTULEYICI", [firmaA]);
    expect((await istek("GET", "/api/ben", { bearer: b })).durum).toBe(200);
    await sql("UPDATE oturum SET son_etkinlik = now() - interval '31 minutes' WHERE kullanici_id=(SELECT id FROM kullanici WHERE kullanici_adi='oturum.t')");
    expect((await istek("GET", "/api/ben", { bearer: b })).durum).toBe(401);

    const b2 = (await giris("oturum.t", PAROLA)).json.belirtec;
    await sql("UPDATE oturum SET bitis = now() - interval '1 second' WHERE kullanici_id=(SELECT id FROM kullanici WHERE kullanici_adi='oturum.t') AND sonlandirma IS NULL");
    expect((await istek("GET", "/api/ben", { bearer: b2 })).durum).toBe(401);

    const b3 = (await giris("oturum.t", PAROLA)).json.belirtec;
    expect((await istek("DELETE", "/api/oturum", { bearer: b3, govde: undefined })).durum).toBe(200);
    expect((await istek("GET", "/api/ben", { bearer: b3 })).durum).toBe(401);

    const b4 = (await giris("oturum.t", PAROLA)).json.belirtec;
    const liste = await istek("GET", "/api/oturumlar", { bearer: admin });
    const o = liste.json.oturumlar.find((x: any) => x.kullanici_adi === "oturum.t");
    expect((await istek("DELETE", `/api/oturumlar/${o.id}`, { bearer: admin })).durum).toBe(200);
    expect((await istek("GET", "/api/ben", { bearer: b4 })).durum).toBe(401);
    expect((await istek("GET", "/api/oturumlar", { bearer: b3 })).durum).toBe(401);
  });

  it("çerez + CSRF: HttpOnly/SameSite=Strict; CSRF belirteci olmadan yazma 403; Bearer'da CSRF gerekmez", async () => {
    const g = await giris("admin", PAROLA);
    const set = (await fetch(`${taban}/api/oturum`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kullaniciAdi: "admin", parola: PAROLA }) })).headers.get("set-cookie")!;
    expect(set).toMatch(/tt_oturum=/); expect(set).toContain("HttpOnly"); expect(set).toContain("SameSite=Strict"); expect(set).not.toContain("Secure"); // düz HTTP (yerel geliştirme)
    const cerez = decodeURIComponent(/tt_oturum=([^;]+)/.exec(set)![1]!);
    expect((await istek("GET", "/api/ben", { cerez })).durum).toBe(200);
    const ben = (await istek("GET", "/api/ben", { cerez })).json;
    const yaz = (csrf?: string) => istek("PUT", `/api/kilit`, { cerez, csrf, govde: { firmaId: firmaA, yil: 2026, ay: 2 } });
    expect((await yaz()).json.hata).toBe("csrf-hatali");
    expect((await yaz("yanlis")).durum).toBe(403);
    expect((await yaz(ben.csrf)).durum).toBe(409); // CSRF geçti; yenilenecek kilit yok (iş kuralı yanıtı)
    // yabancı Origin
    const r = await fetch(`${taban}/api/kilit`, { method: "PUT", headers: { "content-type": "application/json", cookie: `tt_oturum=${cerez}`, "x-csrf-token": ben.csrf, origin: "https://kotu.example" }, body: "{}" });
    expect(r.status).toBe(403);
    expect(g.durum).toBe(200);
  });

  it("FİRMA YALITIMI: A firmasına atanmış kullanıcı B firmasının verisini göremez (liste, arama, rapor, tekil kayıt, yazma)", async () => {
    const a = await kullanici("a.kullanici", "BORDRO_SORUMLUSU", [firmaA]);

    const firmalar = await istek("GET", "/api/firmalar", { bearer: a });
    expect(firmalar.json.firmalar.map((f: any) => f.kod)).toEqual(["OF-A"]);
    expect((await istek("GET", `/api/firmalar/${firmaB}`, { bearer: a })).durum).toBe(403);
    expect((await istek("GET", `/api/firmalar/${firmaA}`, { bearer: a })).durum).toBe(200);

    const liste = await istek("GET", "/api/personel", { bearer: a });
    expect(liste.json.personel.map((p: any) => p.id)).toEqual([perA]);
    // arama: B'nin personelini ad, soyad ve TC ile aramak sonuç vermez
    for (const q of ["Bora-B", "Bora", "20000000046"]) expect((await istek("GET", `/api/personel?q=${q}`, { bearer: a })).json.personel).toEqual([]);
    expect((await istek("GET", "/api/personel?q=Personel", { bearer: a })).json.personel.map((p: any) => p.id)).toEqual([perA]);
    expect((await istek("GET", `/api/personel?firmaId=${firmaB}`, { bearer: a })).durum).toBe(403);

    expect((await istek("GET", `/api/personel/${perB}`, { bearer: a })).durum).toBe(403);
    expect((await istek("GET", `/api/personel/${perA}`, { bearer: a })).durum).toBe(200);
    expect((await istek("PUT", `/api/personel/${perB}`, { bearer: a, govde: { surum: 1, alanlar: { gorev: "Hack" } } })).durum).toBe(403);
    expect((await sql("SELECT gorev FROM personel WHERE id=$1", [perB]))[0].gorev).toBeNull();

    const rapor = await istek("GET", "/api/rapor/personel-ozet", { bearer: a });
    expect(rapor.json.firmalar.map((f: any) => f.kod)).toEqual(["OF-A"]);
    expect(rapor.json.firmalar[0].ucret_toplam_kurus).toBe(3303000);

    const donemler = await istek("GET", "/api/bordro-donemleri", { bearer: a });
    expect(donemler.json.donemler.map((d: any) => d.firma_id)).toEqual([firmaA]);

    // izinsiz erişim denemeleri denetim izine yazıldı
    const iz = await sql("SELECT kullanici, yeni FROM denetim_izi WHERE olay='IZIN_YOK' AND kullanici='a.kullanici'");
    expect(iz.length).toBeGreaterThanOrEqual(4);
    expect(iz.some((x) => x.yeni.neden === "firma-izni-yok" && x.yeni.firmaId === firmaB)).toBe(true);
  });

  it("ters yön: yalnız B firmasına atanmış kullanıcı A'yı göremez; çok firmalı kullanıcı ikisini de görür", async () => {
    const b = await kullanici("b.kullanici", "GORUNTULEYICI", [firmaB]);
    expect((await istek("GET", "/api/firmalar", { bearer: b })).json.firmalar.map((f: any) => f.kod)).toEqual(["OF-B"]);
    expect((await istek("GET", `/api/personel/${perA}`, { bearer: b })).durum).toBe(403);
    const ikisi = await kullanici("ab.kullanici", "GORUNTULEYICI", [firmaA, firmaB]);
    expect((await istek("GET", "/api/firmalar", { bearer: ikisi })).json.firmalar).toHaveLength(2);
  });

  it("alan düzeyi izin: ücret/IBAN/TC yetkisi olmayan bu alanları hiç görmez", async () => {
    const gor = await kullanici("gor.k", "GORUNTULEYICI", [firmaA]);
    const p1 = (await istek("GET", `/api/personel/${perA}`, { bearer: gor })).json;
    expect(p1).toHaveProperty("ucret_kurus"); expect(p1).not.toHaveProperty("iban"); expect(p1).not.toHaveProperty("tc_kimlik_no");
    const hukuk = await kullanici("hukuk.k", "HUKUK", [firmaA]);
    const p2 = (await istek("GET", `/api/personel/${perA}`, { bearer: hukuk })).json;
    expect(p2).toHaveProperty("tc_kimlik_no"); expect(p2).not.toHaveProperty("ucret_kurus"); expect(p2).not.toHaveProperty("iban");
    expect((await istek("GET", "/api/rapor/personel-ozet", { bearer: hukuk })).json.firmalar[0]).not.toHaveProperty("ucret_toplam_kurus");
    // TC alanını göremeyen TC ile arayarak kişiyi bulamaz
    expect((await istek("GET", "/api/personel?q=10000000146", { bearer: gor })).json.personel).toEqual([]);
    expect((await istek("GET", "/api/personel?q=10000000146", { bearer: hukuk })).json.personel).toHaveLength(1);
    const muh = await kullanici("muh.k", "MUHASEBE", [firmaA]);
    const p3 = (await istek("GET", `/api/personel/${perA}`, { bearer: muh })).json;
    expect(p3).toHaveProperty("iban"); expect(p3).toHaveProperty("ucret_kurus"); expect(p3).not.toHaveProperty("tc_kimlik_no");
  });

  it("rol izinleri: görüntüleyici yazamaz; yönetim, denetim, ay kilitleme yalnız yöneticide; SQL ekranı firma süzgecini atlatamaz", async () => {
    const gor = await kullanici("gor2.k", "GORUNTULEYICI", [firmaA]);
    expect((await istek("PUT", `/api/personel/${perA}`, { bearer: gor, govde: { surum: 1, alanlar: { gorev: "X" } } })).durum).toBe(403);
    const bordro = await kullanici("bordro.k", "BORDRO_SORUMLUSU", [firmaA]);
    for (const [y, yol, g] of [["GET", "/api/kullanicilar", undefined], ["POST", "/api/kullanicilar", {}], ["GET", "/api/denetim", undefined], ["GET", "/api/oturumlar", undefined],
      ["PUT", `/api/bordro-donemleri/${donemA}`, { surum: 1, durum: "KİLİTLİ" }]] as const) {
      expect((await istek(y, yol, { bearer: bordro, govde: g })).durum, `${y} ${yol}`).toBe(403);
    }
    const kimlik = (izinler: string[], tum: boolean): Kimlik => ({ kullaniciId: 1, kullaniciAdi: "x", adSoyad: "x", rol: "x", izinler: new Set(izinler), tumFirmalar: tum, firmalar: new Set(), oturumId: 1, csrf: "", parolaDegistirmeli: false });
    expect(sqlEkraniErisimi(kimlik(["sql.calistir"], false))).toBe(false); // firma süzgeci uygulanamaz → kapalı
    expect(sqlEkraniErisimi(kimlik(["sql.calistir"], true))).toBe(true);
    expect(sqlEkraniErisimi(kimlik([], true))).toBe(false);
    const me = (await istek("GET", "/api/ben", { bearer: admin })).json;
    expect(me.izinler).toContain("sql.calistir");
    expect((await istek("GET", "/api/ben", { bearer: bordro })).json.izinler).not.toContain("sql.calistir");
  });

  it("kayıt sürümü: eşzamanlı ikinci yazma 409 alır, ilk yazma korunur", async () => {
    const a1 = await kullanici("surum.1", "BORDRO_SORUMLUSU", [firmaA]);
    const a2 = await kullanici("surum.2", "BORDRO_SORUMLUSU", [firmaA]);
    const oku = async (b: string) => (await istek("GET", `/api/personel/${perA}`, { bearer: b })).json;
    const p1 = await oku(a1), p2 = await oku(a2);
    expect(p1.surum).toBe(p2.surum);
    const y1 = await istek("PUT", `/api/personel/${perA}`, { bearer: a1, govde: { surum: p1.surum, alanlar: { gorev: "Birinci" } } });
    expect(y1.durum).toBe(200); expect(y1.json.surum).toBe(p1.surum + 1);
    const y2 = await istek("PUT", `/api/personel/${perA}`, { bearer: a2, govde: { surum: p2.surum, alanlar: { gorev: "İkinci" } } });
    expect(y2.durum).toBe(409); expect(y2.json.hata).toBe("surum-cakismasi"); expect(y2.json.guncelSurum).toBe(p1.surum + 1);
    expect((await oku(a2)).gorev).toBe("Birinci");
    // güncel sürümle yazılabilir; izinsiz alan reddedilir
    expect((await istek("PUT", `/api/personel/${perA}`, { bearer: a2, govde: { surum: p1.surum + 1, alanlar: { gorev: "İkinci" } } })).durum).toBe(200);
    expect((await istek("PUT", `/api/personel/${perA}`, { bearer: a2, govde: { surum: p1.surum + 2, alanlar: { ucret_kurus: 1 } } })).durum).toBe(422);
    const iz = await sql("SELECT eski, yeni FROM denetim_izi WHERE tablo='personel' AND kayit_id=$1 AND islem='GÜNCELLE' ORDER BY id", [perA]);
    expect(iz[0]).toMatchObject({ eski: { gorev: null }, yeni: { gorev: "Birinci" } });
  });

  it("dönem kilidi: tek düzenleyici, ikinci kullanıcı 409 (salt okunur), süre dolunca düşer, kilitsiz ay kapatılamaz", async () => {
    const k1 = await kullanici("kilit.a", "BORDRO_SORUMLUSU", [firmaA]);
    const k2 = await kullanici("kilit.b", "BORDRO_SORUMLUSU", [firmaA]);
    const d = { firmaId: firmaA, yil: 2026, ay: 1 };
    const al1 = await istek("POST", "/api/kilit", { bearer: k1, govde: d });
    expect(al1.durum).toBe(200);
    const al2 = await istek("POST", "/api/kilit", { bearer: k2, govde: d });
    expect(al2.durum).toBe(409); expect(al2.json).toMatchObject({ hata: "donem-kilitli", sahip: "kilit.a" });
    expect((await istek("POST", "/api/kilit", { bearer: k1, govde: d })).durum).toBe(200); // aynı kişi yeniler
    expect((await istek("PUT", "/api/kilit", { bearer: k1, govde: d })).durum).toBe(200);
    expect((await istek("PUT", "/api/kilit", { bearer: k2, govde: d })).durum).toBe(409);
    // başka dönem serbest
    expect((await istek("POST", "/api/kilit", { bearer: k2, govde: { ...d, ay: 2 } })).durum).toBe(200);
    // süre dolunca ikinci kullanıcı alır; birincinin yenilemesi artık reddedilir
    await sql("UPDATE donem_kilidi SET bitis = now() - interval '1 second' WHERE firma_id=$1 AND yil=2026 AND ay=1", [firmaA]);
    expect((await istek("PUT", "/api/kilit", { bearer: k1, govde: d })).durum).toBe(409);
    expect((await istek("POST", "/api/kilit", { bearer: k2, govde: d })).durum).toBe(200);
    expect((await istek("POST", "/api/kilit", { bearer: k1, govde: d })).durum).toBe(409);
    // firma yetkisi olmayan kilit alamaz
    expect((await istek("POST", "/api/kilit", { bearer: k1, govde: { ...d, firmaId: firmaB } })).durum).toBe(403);
    // bırakma
    expect((await istek("DELETE", `/api/kilit?firmaId=${firmaA}&yil=2026&ay=1`, { bearer: k2 })).json.birakildi).toBe(true);
    expect((await istek("POST", "/api/kilit", { bearer: k1, govde: d })).durum).toBe(200);
    await istek("DELETE", `/api/kilit?firmaId=${firmaA}&yil=2026&ay=1`, { bearer: k1 });

    // ay kapatma: yönetici, kilidi tutmadan 423; tutunca 200; eski sürümle 409
    const donem = (await istek("GET", "/api/bordro-donemleri", { bearer: admin })).json.donemler.find((x: any) => x.id === donemA);
    expect((await istek("PUT", `/api/bordro-donemleri/${donemA}`, { bearer: admin, govde: { surum: donem.surum, durum: "KİLİTLİ" } })).durum).toBe(423);
    expect((await istek("POST", "/api/kilit", { bearer: admin, govde: d })).durum).toBe(200);
    const kapat = await istek("PUT", `/api/bordro-donemleri/${donemA}`, { bearer: admin, govde: { surum: donem.surum, durum: "KİLİTLİ" } });
    expect(kapat.durum).toBe(200);
    expect((await istek("PUT", `/api/bordro-donemleri/${donemA}`, { bearer: admin, govde: { surum: donem.surum, durum: "TASLAK" } })).durum).toBe(409);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='AY_KILITLENDI'"))[0].n).toBe(1);
    // Eski HTTP ucu da aynı kilidi açmalı; yalnız dönem etiketini değiştirmek yeterli değildir.
    expect((await sql("SELECT count(*)::int n FROM bordro_kisi_kilidi k JOIN personel p ON p.id=k.personel_id WHERE p.firma_id=$1 AND k.yil=2026 AND k.ay=1", [firmaA]))[0].n).toBeGreaterThan(0);
    const ac = await istek("PUT", `/api/bordro-donemleri/${donemA}`, { bearer: admin, govde: { surum: kapat.json.surum, durum: "TASLAK" } });
    expect(ac.durum).toBe(200);
    expect((await sql("SELECT count(*)::int n FROM bordro_kisi_kilidi k JOIN personel p ON p.id=k.personel_id WHERE p.firma_id=$1 AND k.yil=2026 AND k.ay=1", [firmaA]))[0].n).toBe(0);
    expect((await istek("PUT", `/api/bordro-donemleri/${donemA}`, { bearer: admin, govde: { surum: ac.json.surum, durum: "KİLİTLİ" } })).durum).toBe(200);
  });

  it("kilit modeli ayarlanabilir: desteklenmeyen model 501, süre ayardan okunur", async () => {
    const k = await kullanici("kilit.ayar", "BORDRO_SORUMLUSU", [firmaA]);
    await sql("INSERT INTO ayar VALUES ('kilit.sure_dk','3') ON CONFLICT (anahtar) DO UPDATE SET deger='3'");
    const r = await istek("POST", "/api/kilit", { bearer: k, govde: { firmaId: firmaA, yil: 2026, ay: 5 } });
    expect(r.json.sureDk).toBe(3);
    await sql("INSERT INTO ayar VALUES ('kilit.model','KAYIT')");
    expect((await istek("POST", "/api/kilit", { bearer: k, govde: { firmaId: firmaA, yil: 2026, ay: 6 } })).durum).toBe(501);
    await sql("DELETE FROM ayar WHERE anahtar IN ('kilit.model','kilit.sure_dk')");
  });

  it("yönetici: yetki değişikliği oturumu düşürür, sürüm çakışması 409, geçersiz rol/firma kuralları 422, kendi rolünü değiştiremez", async () => {
    const hedef = await kullanici("yetki.t", "GORUNTULEYICI", [firmaA, firmaB]);
    const liste = (await istek("GET", "/api/kullanicilar", { bearer: admin })).json.kullanicilar;
    const u = liste.find((x: any) => x.kullanici_adi === "yetki.t");
    expect(u.firmalar.map(Number)).toEqual([firmaA, firmaB]);
    expect(u).not.toHaveProperty("parola_ozeti");
    const put = (govde: object, id = u.id) => istek("PUT", `/api/kullanicilar/${id}`, { bearer: admin, govde });
    expect((await put({ surum: u.surum - 1, rol: "MUHASEBE" })).durum).toBe(409);
    expect((await put({ surum: u.surum, rol: "YOKROL" })).durum).toBe(422);
    expect((await put({ surum: u.surum, rol: "FIRMA_GORUNTULEYICI", tumFirmalar: true })).durum).toBe(422);
    expect((await put({ surum: u.surum, firmalar: [987654] })).durum).toBe(422);
    expect((await istek("GET", `/api/personel/${perB}`, { bearer: hedef })).durum).toBe(200);
    const d = await put({ surum: u.surum, firmalar: [firmaA] });
    expect(d.durum).toBe(200);
    expect((await istek("GET", `/api/personel/${perB}`, { bearer: hedef })).durum).toBe(401); // yetki küçüldü → oturum düştü
    const yeni = (await giris("yetki.t", PAROLA)).json.belirtec;
    expect((await istek("GET", `/api/personel/${perB}`, { bearer: yeni })).durum).toBe(403);
    const ben = liste.find((x: any) => x.kullanici_adi === "admin");
    expect((await put({ surum: ben.surum, rol: "GORUNTULEYICI" }, ben.id)).json.hata).toBe("kendi-yetkisi");
    // pasifleştirilen giremez
    const u2 = (await istek("GET", "/api/kullanicilar", { bearer: admin })).json.kullanicilar.find((x: any) => x.kullanici_adi === "yetki.t");
    expect((await put({ surum: u2.surum, aktif: false }, u2.id)).durum).toBe(200);
    expect((await giris("yetki.t", PAROLA)).durum).toBe(401);
  });

  it("parola sıfırlama yönetici onaylı: eski parola geçmez, geçici parola değişimi zorunlu kılar", async () => {
    await kullanici("sifirla.t", "GORUNTULEYICI", [firmaA]);
    const id = (await sql("SELECT id FROM kullanici WHERE kullanici_adi='sifirla.t'"))[0].id;
    const r = await istek("POST", `/api/kullanicilar/${id}/parola-sifirla`, { bearer: admin, govde: {} });
    expect(r.durum).toBe(200);
    expect((await giris("sifirla.t", PAROLA)).durum).toBe(401);
    const g = await giris("sifirla.t", r.json.geciciParola);
    expect(g.json.parolaDegistirmeli).toBe(true);
    const yetkisiz = await kullanici("sifirla.x", "BORDRO_SORUMLUSU", [firmaA]);
    expect((await istek("POST", `/api/kullanicilar/${id}/parola-sifirla`, { bearer: yetkisiz, govde: {} })).durum).toBe(403);
  });

  it("denetim izi: kimlik olayları kayıtlı, gizli alan yok; yalnız denetim.oku olan okur", async () => {
    const olaylar = (await sql("SELECT DISTINCT olay FROM denetim_izi WHERE olay IS NOT NULL")).map((x) => x.olay);
    for (const o of ["ILK_YONETICI", "GIRIS", "GIRIS_BASARISIZ", "HESAP_KILITLENDI", "KULLANICI_OLUSTURULDU", "PAROLA_DEGISTI", "PAROLA_SIFIRLANDI", "YETKI_DEGISTI", "IZIN_YOK",
      "CIKIS", "OTURUM_SONLANDIRILDI", "DONEM_KILIDI_ALINDI", "AY_KILITLENDI"]) expect(olaylar, o).toContain(o);
    const tum = JSON.stringify(await sql("SELECT eski, yeni, kullanici, olay FROM denetim_izi"));
    expect(tum).not.toContain("scrypt$");
    expect(tum).not.toContain(PAROLA);
    expect(tum).not.toContain(adminGeciciParola);
    const r = await istek("GET", "/api/denetim?olay=GIRIS_BASARISIZ&limit=5", { bearer: admin });
    expect(r.durum).toBe(200); expect(r.json.kayitlar.length).toBeGreaterThan(0);
    // denetim izi sunucu kullanıcısı için de değiştirilemez
    await expect(havuz.query("DELETE FROM denetim_izi")).rejects.toThrow(/yalnız eklemeye/);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("giriş sayfası", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string;
  const sema = `t_web_${Date.now().toString(36)}`;
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
  });
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("sayfa dosyaları sunulur, CSP satır içi script'e izin vermez, veri içermez", async () => {
    for (const [yol, tur] of [["/admin/", "text/html"], ["/stil.css", "text/css"], ["/uygulama.js", "text/javascript"], ["/sunucu-odasi.svg", "image/svg+xml"]] as const) {
      const r = await fetch(`${taban}${yol}`);
      expect(r.status, yol).toBe(200);
      expect(r.headers.get("content-type")).toContain(tur);
      expect(r.headers.get("content-security-policy")).toContain("script-src 'self'");
      expect(r.headers.get("content-security-policy")).not.toContain("unsafe-inline");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    }
    const html = await (await fetch(`${taban}/admin/`)).text();
    expect(html).toContain("Giriş");
    expect(html).not.toMatch(/<script>[^<]/); // satır içi script yok
    expect(html).not.toMatch(/\son[a-z]+=/); // satır içi olay işleyicisi yok
    const js = await (await fetch(`${taban}/uygulama.js`)).text();
    expect(js).not.toMatch(/innerHTML|outerHTML|document\.write|eval\(/); // XSS'e açık yazma yok
    expect((await fetch(`${taban}/..%2Fpackage.json`)).status).toBe(404); // yol gezintisi yok
    expect((await fetch(`${taban}/index.html`)).status).toBe(404);
    expect((await fetch(`${taban}/`, { method: "POST" })).status).toBe(404);
  });

  it("sayfanın kullandığı akış: giriş → parola değiştirme (oturum açık kalır) → firma listesi; yönetici uçları yetkisize kapalı", async () => {
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const j = (r: Response) => r.json() as Promise<any>;
    const post = (yol: string, govde: unknown, h: Record<string, string> = {}) =>
      fetch(`${taban}${yol}`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(govde) });
    const g = await post("/api/oturum", { kullaniciAdi: "admin", parola: ilk!.parola });
    expect(g.status).toBe(200);
    const cerez = /tt_oturum=([^;]+)/.exec(g.headers.get("set-cookie")!)![1]!;
    const h = { cookie: `tt_oturum=${cerez}` };
    const ben = await j(await fetch(`${taban}/api/ben`, { headers: h }));
    expect(ben).toMatchObject({ parolaDegistirmeli: true, rolAd: "Yönetici" });
    // parola değişmeden veri yok
    expect((await post("/api/rpc/kayit:liste", { a: ["firma"] }, h)).status).toBe(403);
    // CSRF'siz parola değişimi reddedilir; sayfa başlığı ekler
    expect((await post("/api/ben/parola", { eski: ilk!.parola, yeni: PAROLA }, h)).status).toBe(403);
    expect((await post("/api/ben/parola", { eski: ilk!.parola, yeni: PAROLA }, { ...h, "x-csrf-token": ben.csrf })).status).toBe(200);
    // aynı oturum açık kalır
    expect((await fetch(`${taban}/api/ben`, { headers: h })).status).toBe(200);
    const liste = await j(await post("/api/rpc/kayit:liste", { a: ["firma"] }, { ...h, "x-csrf-token": ben.csrf }));
    expect(liste.sonuc).toEqual([]);
    const ek = await j(await post("/api/rpc/kayit:ekle", { a: ["firma", { kod: "WEB", unvan: "Örnek Firma Web A.Ş." }] }, { ...h, "x-csrf-token": ben.csrf }));
    expect(ek.sonuc).toBeGreaterThan(0);
    expect((await j(await fetch(`${taban}/api/roller`, { headers: h }))).roller.map((r: any) => r.kod)).toContain("GORUNTULEYICI");
    expect((await j(await fetch(`${taban}/api/saglik`))).surum).toMatch(/^\d/);
    // yetkisiz kullanıcı yönetici uçlarına giremez
    const o = await j(await post("/api/kullanicilar", { kullaniciAdi: "goruntu", adSoyad: "G", rol: "GORUNTULEYICI", tumFirmalar: true }, { ...h, "x-csrf-token": ben.csrf }));
    const gg = await j(await post("/api/oturum", { kullaniciAdi: "goruntu", parola: o.geciciParola }));
    const b = { authorization: `Bearer ${gg.belirtec}` };
    await post("/api/ben/parola", { eski: o.geciciParola, yeni: PAROLA }, b);
    for (const yol of ["/api/kullanicilar", "/api/roller", "/api/oturumlar"]) expect((await fetch(`${taban}${yol}`, { headers: b })).status, yol).toBe(403);
    // oturumsuz veri yok
    expect((await fetch(`${taban}/api/ben`)).status).toBe(401);
    expect((await post("/api/rpc/kayit:liste", { a: ["firma"] })).status).toBe(401);
  });
});
