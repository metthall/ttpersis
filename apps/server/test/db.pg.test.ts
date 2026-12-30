/**
 * Database ekranı (`db:*`): izin matrisi, ayrı salt okunur rol, korunan tablolar, tek ifade/yalnız SELECT, yasak işlev, satır sınırı,
 * zaman aşımı, parametre, denetim izi, şablonlar. Yönetici (CREATEROLE) bağlantısı gerekir: TT_DB_ADMIN_USER (+ _PASSWORD); yoksa atlanır.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ARACLAR, aracCalistir } from "../src/ai/araclar.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { okumaRoluKaldir, okumaRoluKur } from "../src/db-okuma-rol.js";
import { dbOkumaHavuzunuKapat, sqlTara } from "../src/rpc/db.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const YONETICI = process.env.TT_DB_ADMIN_USER;

describe("sqlTara (saf)", () => {
  it("parametre, tek ifade, yorum/metin içindeki ; ve yasak işlev", () => {
    const a = sqlTara("SELECT * FROM v_bordro WHERE yil = :yil AND ay = :ay AND x = ':degil' -- :yorum\n;");
    expect(a.parametreler).toEqual(["yil", "ay"]);
    expect(a.metin).toContain("yil = $1");
    expect(a.metin).toContain("':degil'");
    expect(a.ifadeSayisi).toBe(1);
    expect(sqlTara("SELECT 1; SELECT 2").ifadeSayisi).toBe(2);
    expect(sqlTara("SELECT 'a;b', $$x;y$$, \"c;d\"").ifadeSayisi).toBe(1);
    expect(sqlTara("SELECT now()::date, '{1}'::int[]").parametreler).toEqual([]);
    expect(sqlTara("SELECT pg_read_file('/etc/passwd')").yasak).toBe("pg_read_file");
    expect(sqlTara('SELECT "pg_sleep"(5)').yasak).toBe("pg_sleep");
    expect(sqlTara("SELECT lo_import('x')").yasak).toBe("lo_import");
    expect(sqlTara("DELETE FROM firma").ilkKelime).toBe("delete");
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD || !YONETICI)("Database ekranı — ayrı salt okunur rol, izin ve güvenlik", () => {
  let yonetim: Havuz, havuz: Havuz, yoneticiHavuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", sorumlu = "", sadeceSql = "";
  const isci = { cagir: async () => null, durdur: () => undefined } as never;
  const sema = `t_db_${Date.now().toString(36)}`;
  const rol = `hr_okuma_t${Date.now().toString(36)}`;
  let fA = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sorgu = (b: string, sql: string, p?: Record<string, string>, sinir?: number) => rpc(b, "db:sorgu", sql, p, sinir);
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function kullanici(ad: string, rolKod: string, tum: boolean): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol: rolKod, firmalar: tum ? [] : [fA], tumFirmalar: tum });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  const rolParola = `p${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    yoneticiHavuz = havuzOlustur({ ...cfg, user: YONETICI!, password: process.env.TT_DB_ADMIN_PASSWORD ?? "", max: 1 }, { sema });
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('DA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    sorumlu = await kullanici("db.sorumlu", "BORDRO_SORUMLUSU", false);
    // yalnız sql.calistir izni olan özel rol, tüm firmalar (alan.* izinleri YOK)
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SQLSADECE','Yalnız SQL',FALSE)");
    const gr = (await sql("INSERT INTO izin_grubu (kod, ad) VALUES ('SQLSADECE','Yalnız SQL') RETURNING id"))[0].id;
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'sql.calistir','ver')", [gr]);
    await sql("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('SQLSADECE',$1)", [gr]);
    sadeceSql = await kullanici("db.sadece", "SQLSADECE", true);
    // veri: iki personel + bir bordro dönemi yok (görünümler boş da olsa geçerli olmalı)
    const sb = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Şube 1') RETURNING id", [fA]))[0].id;
    for (let i = 1; i <= 3; i++) await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek',$4,'2026-01-01',3303000)", [fA, sb, `Personel ${i}`, `1000000014${i}`]);
  }, 90_000);
  afterAll(async () => {
    await durdur?.();
    if (havuz) await dbOkumaHavuzunuKapat(havuz);
    await okumaRoluKaldir(yoneticiHavuz, rol).catch(() => undefined);
    await havuz?.end(); await yoneticiHavuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("rol kurulu değilken ekran kapalı (503 db-kapali); yetkisiz ve eksik izinli kullanıcılar reddedilir", async () => {
    delete process.env.TT_DB_READONLY_USER; delete process.env.TT_DB_READONLY_PASSWORD;
    const k = await sorgu(admin, "SELECT 1");
    expect(k.durum).toBe(503);
    expect(k.json.hata).toBe("db-kapali");
    expect((await rpc(admin, "db:sema")).durum).toBe(503);
    expect((await sorgu(sorumlu, "SELECT 1")).durum).toBe(403);               // sql.calistir yok
    const a = await sorgu(sadeceSql, "SELECT 1");                             // sql.calistir var, tüm firmalar, ama alan.* yok
    expect(a.durum).toBe(403);
    expect(a.json.hata).toBe("db-alan-izni");
    expect((await sorgu("", "SELECT 1")).durum).toBe(401);
    expect((await rpc(admin, "kayit:liste", "sorgu_sablonu")).durum).toBe(200); // şablon listesi rol gerektirmez
    expect((await rpc(sorumlu, "kayit:liste", "sorgu_sablonu")).durum).toBe(403);
  });

  it("rol kurulunca: okuma çalışır; yazma, çoklu ifade, korunan tablolar, yasak işlev ve zaman aşımı engellenir; denetim izine yazılır", async () => {
    const kurulum = await okumaRoluKur(yoneticiHavuz, rol, rolParola, sema);
    expect(kurulum.dislanan).toEqual(expect.arrayContaining(["kullanici", "oturum", "ayar", "maas_calisma"]));
    expect(kurulum.verilen).toEqual(expect.arrayContaining(["personel", "v_personel", "denetim_izi"]));
    expect(kurulum.verilen).not.toContain("kullanici");
    process.env.TT_DB_READONLY_USER = rol; process.env.TT_DB_READONLY_PASSWORD = rolParola;
    process.env.TT_DB_SORGU_ZAMAN_ASIMI_MS = "1500";
    // 1) çalışır + kimlik sütun adları + sınır
    const r = await sorgu(admin, "SELECT firma_kod, COUNT(*) AS n FROM v_personel GROUP BY firma_kod");
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.kolonlar).toEqual(["firma_kod", "n"]);
    expect(r.json.sonuc.satirlar).toEqual([["DA", 3]]);
    const lim = await sorgu(admin, "SELECT generate_series(1, 10) AS x", undefined, 4);
    expect(lim.json.sonuc.satirlar.length).toBe(4);
    expect(lim.json.sonuc.kesildi).toBe(true);
    expect((await sorgu(admin, "SELECT generate_series(1, 6000)")).json.sonuc.satirlar.length).toBe(5000);
    // 1b) asistanın veritabanı araçları aynı kapıdan geçer; TC gitmez, kuruş TL olur
    const izinler = new Set((await http("GET", "/api/ben", admin)).json.izinler as string[]);
    const ctx = { db: havuz, kimlik: { kullaniciId: 1, kullaniciAdi: "admin", izinler, tumFirmalar: true, firmalar: new Set() }, ip: null, log: sessizLog } as never;
    const ai = (ad: string, girdi: object) => aracCalistir(ctx, ARACLAR[ad]!, [], { ad, girdi });
    const aiSema = await ai("veritabani_semasi", { metin: "personel" });
    expect(aiSema.hata, aiSema.metin).toBe(false);
    expect(aiSema.metin).toContain("ucret_kurus"); expect(aiSema.metin).not.toMatch(/tc_kimlik_no|iban/);
    expect(JSON.parse((await ai("sql_sorgula", { sql: "SELECT ad, ucret_kurus FROM personel ORDER BY ad", sinir: 2 })).metin)).toEqual({ kesildi: true, toplam: 2, kolonlar: ["ad", "ucret_tl"], satirlar: [["Personel 1", "33030.00"], ["Personel 2", "33030.00"]] });
    for (const q of ["SELECT * FROM personel", "SELECT p::text AS x FROM personel p", "SELECT to_jsonb(p) AS x FROM personel p"]) { const y = await ai("sql_sorgula", { sql: q }); expect(y.hata, y.metin).toBe(false); expect(y.metin).not.toMatch(/1000000014/); }
    expect((await ai("sql_sorgula", { sql: 'SELECT reverse("tc_kimlik_no") AS x FROM personel' })).hata).toBe(true);
    expect((await ai("sql_sorgula", { sql: "DELETE FROM personel" })).hata).toBe(true);
    // 2) parametre; eksik parametre
    const p = await sorgu(admin, "SELECT ad FROM personel WHERE ad = :ad ORDER BY ad", { ad: "Personel 2" });
    expect(p.json.sonuc.satirlar).toEqual([["Personel 2"]]);
    expect((await sorgu(admin, "SELECT :x")).json.hata).toBe("parametre-eksik");
    // 3) yazma / DDL / çoklu ifade / yasak işlev: hiçbiri çalışmaz, veri değişmez
    const kotu: [string, string][] = [
      ["DELETE FROM personel", "sorgu-salt-okunur"], ["UPDATE personel SET ad = 'x'", "sorgu-salt-okunur"], ["DROP TABLE personel", "sorgu-salt-okunur"],
      ["INSERT INTO firma (kod, unvan) VALUES ('Z','Z')", "sorgu-salt-okunur"], ["SELECT 1; DELETE FROM personel", "sorgu-tek-ifade"],
      ["WITH x AS (DELETE FROM personel RETURNING 1) SELECT * FROM x", "sorgu-hatasi"], ["SELECT pg_read_file('/etc/passwd')", "sorgu-yasak-islev"],
      ["SELECT pg_sleep(5)", "sorgu-yasak-islev"], ["SELECT set_config('default_transaction_read_only','off',false)", "sorgu-yasak-islev"],
      ["SELECT nextval('olmayan')", "sorgu-yasak-islev"], ["COPY personel TO STDOUT", "sorgu-salt-okunur"], ["SELECT lo_import('/x')", "sorgu-yasak-islev"],
    ];
    for (const [q, hata] of kotu) {
      const s = await sorgu(admin, q);
      expect(s.durum, q).toBe(400);
      if (hata !== "sorgu-hatasi") expect(s.json.hata, q).toBe(hata);
    }
    expect((await sql("SELECT count(*)::int n FROM personel"))[0].n).toBe(3);
    // 4) korunan tablolar: parola özeti, oturum, yetki ve sır tabloları okunamaz
    for (const q of ["SELECT * FROM kullanici", "SELECT parola_ozeti FROM kullanici", "SELECT * FROM oturum", "SELECT * FROM ayar", "SELECT * FROM izin_grubu_izin",
      "SELECT * FROM maas_calisma", "SELECT * FROM giris_denemesi", "SELECT rolpassword FROM pg_authid", "SELECT passwd FROM pg_shadow"]) {
      const s = await sorgu(admin, q);
      expect(s.durum, q).toBe(403);
      expect(s.json.hata, q).toBe("sorgu-erisim-yok");
    }
    // denetim izi/diğer tablolar okunur; denetim izinde parola özeti ya da belirteç yok
    const iz = await sorgu(admin, "SELECT count(*) AS n FROM denetim_izi WHERE tablo <> 'db_sorgu' AND (yeni::text ILIKE '%parola_ozeti%' OR yeni::text ILIKE '%scrypt%' OR yeni::text ILIKE '%belirtec%')");
    expect(iz.json.sonuc.satirlar).toEqual([[0]]);
    // 5) zaman aşımı (pg_sleep yasak olduğundan ağır bir birleştirme)
    const t0 = Date.now();
    const yavas = await sorgu(admin, "SELECT count(*) FROM generate_series(1, 400000000) a");
    expect(yavas.durum).toBe(408);
    expect(yavas.json.hata).toBe("sorgu-zaman-asimi");
    expect(Date.now() - t0).toBeLessThan(8000);
    // 6) şema: korunan tablolar görünmez, görünümler var, ilişki ve indeksler dolu
    const sm = (await rpc(admin, "db:sema")).json.sonuc;
    const adlar = sm.tablolar.map((t: { ad: string }) => t.ad);
    expect(adlar).toEqual(expect.arrayContaining(["personel", "firma", "v_personel", "v_bordro", "denetim_izi"]));
    for (const yok of ["kullanici", "oturum", "ayar", "izin_grubu_izin", "maas_calisma", "giris_denemesi"]) expect(adlar).not.toContain(yok);
    const per = sm.tablolar.find((t: { ad: string }) => t.ad === "personel");
    expect(per.tur).toBe("TABLO");
    expect(per.iliskiler.some((i: { hedefTablo: string }) => i.hedefTablo === "firma")).toBe(true);
    expect(per.kolonlar.find((c: { ad: string }) => c.ad === "id").birincilAnahtar).toBe(true);
    expect(per.indeksler.length).toBeGreaterThan(0);
    expect(sm.tablolar.find((t: { ad: string }) => t.ad === "v_personel").tur).toBe("GÖRÜNÜM");
    expect(sm.surum).toBeGreaterThanOrEqual(23);
    // 7) denetim izi: başarılı, hatalı ve reddedilen sorgular yazıldı; parametre DEĞERİ yazılmaz
    const d = await sql("SELECT olay, kullanici, yeni::text AS yeni FROM denetim_izi WHERE tablo = 'db_sorgu' ORDER BY id");
    expect(d.some((x: any) => x.olay === "SQL_SORGU" && x.kullanici === "admin")).toBe(true);
    expect(d.some((x: any) => x.olay === "SQL_REDDEDILDI")).toBe(true);
    expect(d.some((x: any) => x.olay === "SQL_HATA")).toBe(true);
    expect(d.every((x: any) => !x.yeni.includes("Personel 2") || x.yeni.includes("WHERE ad"))).toBe(true);
  }, 60_000);

  it("kayıtlı şablonlar PostgreSQL'de çalışır; ekle/güncelle/sil ve çakışma; yetkisiz kullanıcı erişemez", async () => {
    const l = (await rpc(admin, "kayit:liste", "sorgu_sablonu", undefined, ["klasor", "ad"])).json.sonuc as { id: number; ad: string; sql: string }[];
    expect(l.length).toBeGreaterThanOrEqual(10);
    for (const s of l) {
      const r = await sorgu(admin, s.sql, { yil: "2026", ay: "11", sicil: "TEST-001" });
      expect(r.durum, `${s.ad}: ${JSON.stringify(r.json)}`).toBe(200);
    }
    const e = await rpc(admin, "kayit:ekle", "sorgu_sablonu", { klasor: "Deneme", ad: "Benim", aciklama: null, sql: "SELECT 1 AS bir" });
    expect(e.durum).toBe(200);
    const id = e.json.sonuc as number;
    expect((await rpc(admin, "kayit:ekle", "sorgu_sablonu", { klasor: "Deneme", ad: "Benim", sql: "SELECT 2" })).durum).toBe(409);
    expect((await rpc(admin, "kayit:guncelle", "sorgu_sablonu", id, { sql: "SELECT 3 AS uc" })).durum).toBe(200);
    expect(((await rpc(admin, "kayit:liste", "sorgu_sablonu")).json.sonuc as { id: number; sql: string }[]).find((x) => x.id === id)?.sql).toBe("SELECT 3 AS uc");
    expect((await rpc(sorumlu, "kayit:ekle", "sorgu_sablonu", { klasor: "x", ad: "y", sql: "SELECT 1" })).durum).toBe(403);
    expect((await rpc(sadeceSql, "kayit:sil", "sorgu_sablonu", id)).durum).toBe(403);
    expect((await rpc(admin, "kayit:sil", "sorgu_sablonu", id)).durum).toBe(200);
    expect((await rpc(admin, "kayit:sil", "sorgu_sablonu", id)).durum).toBe(404);
    const iz = await sql("SELECT islem FROM denetim_izi WHERE tablo = 'sorgu_sablonu' ORDER BY id");
    expect(iz.map((x: any) => x.islem)).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
  });
});
