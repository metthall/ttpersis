import { rolIzinleri } from "./yetki-yardimci.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("RPC kayıt kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_rpc_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, sA = 0, sB = 0, pA = 0, pB = 0;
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

  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar });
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('RA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('RB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    sA = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez A') RETURNING id", [fA]))[0].id;
    sB = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez B') RETURNING id", [fB]))[0].id;
    const ekle = async (f: number, s: number, ad: string, tc: string) => (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, iban, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek',$4,'TR000000000000000000000001','2026-01-01',3303000) RETURNING id`, [f, s, ad, tc]))[0].id;
    pA = await ekle(fA, sA, "Personel A", "10000000146");
    pB = await ekle(fB, sB, "Personel B", "20000000046");
    await sql("INSERT INTO odeme_tanimi (firma_id, ad, baslangic) VALUES (NULL,'GENEL PRİM','2026-01'), ($1,'A ÖZEL','2026-01'), ($2,'B ÖZEL','2026-01')", [fA, fB]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("2027 kıdem tavanı eksikken önizleme Türkçe 422 verir; kayıt yazmaz", async () => {
    const r = await rpc(admin, "cikis:onizle", pA, {
      cikisTarihi: "2027-01-15", cikisKodu: "04", kidemHak: true, ihbarHak: false,
      giydirilmisBrutKurus: 5000000, izinGun: "0",
    });
    expect(r.durum).toBe(422);
    expect(r.json.hata).toBe("parametre-eksik");
    expect(r.json.mesaj).toContain("kıdem tavanı açıklanmadı");
    const p = (await sql("SELECT isten_cikis FROM personel WHERE id=$1", [pA]))[0];
    expect(p.isten_cikis).toBeNull();
  });

  it("oturumsuz 401; bilinmeyen kanal 404; bilinmeyen tablo 400; geçersiz girdi 422", async () => {
    expect((await http("POST", "/api/rpc/kayit:liste", undefined, { a: ["firma"] })).durum).toBe(401);
    expect((await rpc(admin, "kayit:yok")).durum).toBe(404);
    expect((await rpc(admin, "kayit:liste", "denetim_izi")).durum).toBe(400);
    expect((await rpc(admin, "kayit:liste", "kullanici")).durum).toBe(400);
    expect((await rpc(admin, "kayit:liste", "personel", { "x;DROP TABLE firma": 1 })).json.hata).toBe("gecersiz-filtre");
    expect((await rpc(admin, "kayit:liste", "personel", {}, ["id; DROP TABLE firma"])).json.hata).toBe("gecersiz-siralama");
    expect((await rpc(admin, "kayit:getir", "personel", "abc")).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "kayit:ekle", "firma", { kod: { x: 1 } })).json.hata).toBe("gecersiz-girdi");
    expect((await http("POST", "/api/rpc/kayit:liste", admin, { a: "firma" })).durum).toBe(400);
    expect((await sql("SELECT count(*)::int n FROM firma"))[0].n).toBe(2);
  });

  it("yönetici: CRUD (firma, şube, lokasyon, personel) + denetim izi eski/yeni/kullanıcı/IP", async () => {
    const id = (await rpc(admin, "kayit:ekle", "firma", { kod: "RC", unvan: "Örnek Firma C A.Ş.", aktif: 1 })).json.sonuc;
    expect(id).toBeGreaterThan(0);
    const f = (await rpc(admin, "kayit:getir", "firma", id)).json.sonuc;
    expect(f).toMatchObject({ kod: "RC", aktif: 1, surum: 1 });
    expect(typeof f.olusturma).toBe("string");
    const g = await rpc(admin, "kayit:guncelle", "firma", id, { surum: 1, unvan: "Örnek Firma C Yeni A.Ş." });
    expect(g.json.sonuc).toEqual({ surum: 2 });
    const sb = (await rpc(admin, "kayit:ekle", "sube", { firma_id: id, kod: "1", ad: "Şube C" })).json.sonuc;
    const lk = (await rpc(admin, "kayit:ekle", "lokasyon", { firma_id: id, kod: "L1", ad: "Lokasyon C" })).json;
    expect(lk.sonuc).toBeGreaterThan(0);
    const p = (await rpc(admin, "kayit:ekle", "personel", { firma_id: id, sube_id: sb, ad: "Personel C", soyad: "Örnek", tc_kimlik_no: "30000000046", ise_giris: "2026-02-01", ucret_kurus: 5000000 })).json.sonuc;
    expect((await rpc(admin, "kayit:liste", "personel", { firma_id: id })).json.sonuc).toHaveLength(1);
    expect((await rpc(admin, "kayit:sil", "personel", p)).durum).toBe(200);
    expect((await rpc(admin, "kayit:getir", "personel", p)).durum).toBe(404);
    const iz = await sql("SELECT islem, kullanici, eski, yeni, ip FROM denetim_izi WHERE tablo='firma' AND kayit_id=$1 ORDER BY id", [id]);
    expect(iz.map((x) => x.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    expect(iz[1]).toMatchObject({ kullanici: "admin", eski: { unvan: "Örnek Firma C A.Ş." }, yeni: { unvan: "Örnek Firma C Yeni A.Ş." } });
    expect(iz[1].ip).toBeTruthy();
    const silIz = await sql("SELECT eski FROM denetim_izi WHERE tablo='personel' AND islem='SİL' AND kayit_id=$1", [p]);
    expect(silIz[0].eski.ad).toBe("Personel C");
  });

  it("sürüm: yanlış surum 409 + güncelSurum; surum eksik 400; salt-okunur alanlar yazılamaz", async () => {
    const f = (await rpc(admin, "kayit:getir", "firma", fA)).json.sonuc;
    const ok = await rpc(admin, "kayit:guncelle", "firma", fA, { surum: f.surum, notlar: "Birinci" });
    expect(ok.durum).toBe(200);
    const c = await rpc(admin, "kayit:guncelle", "firma", fA, { surum: f.surum, notlar: "İkinci" });
    expect(c.durum).toBe(409); expect(c.json).toMatchObject({ hata: "surum-cakismasi", guncelSurum: f.surum + 1 });
    expect((await rpc(admin, "kayit:getir", "firma", fA)).json.sonuc.notlar).toBe("Birinci");
    expect((await rpc(admin, "kayit:guncelle", "firma", fA, { notlar: "x" })).json.hata).toBe("surum-gerekli");
    expect((await rpc(admin, "kayit:guncelle", "firma", fA, { surum: f.surum + 1, id: 99 })).json.hata).toBe("gecersiz-alan");
    expect((await rpc(admin, "kayit:guncelle", "firma", fA, { surum: f.surum + 1, olusturma: "2000-01-01" })).durum).toBe(422);
  });

  it("tekrar eden kayıt 409 `tekrar-kayit`; geçersiz değer 422; ham SQL iletisi sızmaz", async () => {
    const r = await rpc(admin, "kayit:ekle", "firma", { kod: "RA", unvan: "Çakışan" });
    expect(r.durum).toBe(409); expect(r.json.hata).toBe("tekrar-kayit");
    const n = await rpc(admin, "kayit:ekle", "firma", { kod: "RZ" });
    expect(n.durum).toBe(422); expect(JSON.stringify(n.json)).not.toMatch(/violates|constraint|relation/i);
    const d = await rpc(admin, "kayit:ekle", "personel", { firma_id: fA, sube_id: sA, ad: "X", soyad: "Y", tc_kimlik_no: "40000000046", ise_giris: "tarih-degil" });
    expect(d.durum).toBe(422);
  });

  it("FİRMA YALITIMI (RPC): A kullanıcısı B'nin kaydını liste/süzgeç/tekil/yazma/silme ile göremez; tekil erişim 404 (varlık sızmaz) + denetim", async () => {
    const a = await kullanici("rpc.a", "BORDRO_SORUMLUSU", [fA]);
    expect((await rpc(a, "kayit:liste", "firma")).json.sonuc.map((x: any) => x.kod)).toEqual(["RA"]);
    expect((await rpc(a, "kayit:liste", "sube")).json.sonuc.map((x: any) => x.id)).toEqual([sA]);
    expect((await rpc(a, "kayit:liste", "personel")).json.sonuc.map((x: any) => x.id)).toEqual([pA]);
    expect((await rpc(a, "kayit:liste", "personel", { firma_id: fB })).json.sonuc).toEqual([]);
    expect((await rpc(a, "kayit:liste", "personel", { ad: "Personel B" })).json.sonuc).toEqual([]);
    expect((await rpc(a, "kayit:liste", "kisi")).json.sonuc).toEqual([]);
    // genel (firma_id NULL) + kendi firmasının tanımı görünür; B'ninki görünmez
    expect((await rpc(a, "kayit:liste", "odeme_tanimi")).json.sonuc.map((x: any) => x.ad).filter((a: string) => /^(A|B) ÖZEL$|^GENEL PRİM$/.test(a)).sort()).toEqual(["A ÖZEL", "GENEL PRİM"]); // varsayılan genel tanımlar (migration 0005) de görünür; B'ye özel olan görünmez
    for (const [k, t, id] of [["kayit:getir", "personel", pB], ["kayit:getir", "firma", fB], ["kayit:getir", "sube", sB]] as const) {
      const r = await rpc(a, k, t, id);
      expect(r.durum, `${k} ${t}`).toBe(404); expect(r.json.hata).toBe("bulunamadi");
    }
    const yok = await rpc(a, "kayit:getir", "personel", 9999999);
    expect(yok.durum).toBe(404); // var olmayan ile başka firmanın kaydı ayırt edilemez
    expect((await rpc(a, "kayit:guncelle", "personel", pB, { surum: 1, departman: "Hack" })).durum).toBe(404);
    expect((await rpc(a, "kayit:sil", "personel", pB)).durum).toBe(404);
    expect((await sql("SELECT departman FROM personel WHERE id=$1", [pB]))[0].departman).toBeNull();
    // B firmasına yazma (hedef firma) reddedilir
    expect((await rpc(a, "kayit:ekle", "sube", { firma_id: fB, kod: "9", ad: "Sızma" })).durum).toBe(403);
    expect((await rpc(a, "kayit:ekle", "personel", { firma_id: fB, sube_id: sB, ad: "S", soyad: "S", tc_kimlik_no: "50000000046", ise_giris: "2026-03-01" })).durum).toBe(403);
    // kendi personelini B firmasına taşıyamaz
    expect((await rpc(a, "kayit:guncelle", "personel", pA, { surum: 1, firma_id: fB })).durum).toBe(403);
    // genel tanımı ve firma eklemeyi yalnız tüm-firma yetkilisi yapar
    const genel = (await sql("SELECT id FROM odeme_tanimi WHERE firma_id IS NULL"))[0].id;
    expect((await rpc(a, "kayit:guncelle", "odeme_tanimi", genel, { surum: 1, ad: "X" })).durum).toBe(403);
    const bTanim = (await sql("SELECT id FROM odeme_tanimi WHERE firma_id=$1", [fB]))[0].id;
    expect((await rpc(a, "kayit:getir", "odeme_tanimi", bTanim)).durum).toBe(404);
    const iz = await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='IZIN_YOK' AND kullanici='rpc.a'");
    expect(iz[0].n).toBeGreaterThanOrEqual(8);
  });

  it("ters yön ve çok firmalı kullanıcı", async () => {
    const b = await kullanici("rpc.b", "GORUNTULEYICI", [fB]);
    expect((await rpc(b, "kayit:getir", "personel", pA)).durum).toBe(404);
    expect((await rpc(b, "kayit:liste", "personel")).json.sonuc.map((x: any) => x.id)).toEqual([pB]);
    const ab = await kullanici("rpc.ab", "GORUNTULEYICI", [fA, fB]);
    expect((await rpc(ab, "kayit:liste", "personel")).json.sonuc).toHaveLength(2);
  });

  it("rol izni: görüntüleyici yazamaz (403 izin-yok); hukuk bordro tanımlarını okuyamaz", async () => {
    const g = await kullanici("rpc.g", "GORUNTULEYICI", [fA]);
    expect((await rpc(g, "kayit:guncelle", "personel", pA, { surum: 1, departman: "X" })).json.hata).toBe("izin-yok");
    expect((await rpc(g, "kayit:ekle", "sube", { firma_id: fA, kod: "7", ad: "X" })).durum).toBe(403);
    expect((await rpc(g, "kayit:sil", "personel", pA)).durum).toBe(403);
    const h = await kullanici("rpc.h", "HUKUK", [fA]);
    expect((await rpc(h, "kayit:liste", "odeme_tanimi")).durum).toBe(403);
  });

  it("alan maskeleme: ücret/IBAN/TC yetkisizde yanıttan çıkar, süzgeç/sıralama olamaz, yazılamaz", async () => {
    const g = await kullanici("rpc.m1", "GORUNTULEYICI", [fA]); // ücret var, IBAN/TC yok
    const p = (await rpc(g, "kayit:getir", "personel", pA)).json.sonuc;
    expect(p).toHaveProperty("ucret_kurus"); expect(p).not.toHaveProperty("iban"); expect(p).not.toHaveProperty("tc_kimlik_no");
    const l = (await rpc(g, "kayit:liste", "personel")).json.sonuc[0];
    expect(l).not.toHaveProperty("tc_kimlik_no"); expect(l).not.toHaveProperty("iban");
    // maskeli alanla arama/sıralama ile bilgi çıkarılamaz
    expect((await rpc(g, "kayit:liste", "personel", { tc_kimlik_no: "10000000146" })).json.hata).toBe("gecersiz-filtre");
    expect((await rpc(g, "kayit:liste", "personel", {}, ["tc_kimlik_no"])).json.hata).toBe("gecersiz-siralama");
    const h = await kullanici("rpc.m2", "HUKUK", [fA]); // TC var, ücret/IBAN yok
    const ph = (await rpc(h, "kayit:getir", "personel", pA)).json.sonuc;
    expect(ph).toHaveProperty("tc_kimlik_no"); expect(ph).not.toHaveProperty("ucret_kurus"); expect(ph).not.toHaveProperty("iban");
    // yazma: alan izni olmayan, yazma yetkili rol IBAN/TC/ücret yazamaz (test için özel rol)
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('YAZAR','Test yazar',FALSE)");
    await rolIzinleri(havuz, "YAZAR", ["firma.oku", "personel.oku", "personel.yaz"]);
    const y = await kullanici("rpc.m3", "YAZAR", [fA]);
    for (const alan of [{ iban: "TR000000000000000000000009" }, { tc_kimlik_no: "10000000147" }, { ucret_kurus: 1 }]) {
      const w = await rpc(y, "kayit:guncelle", "personel", pA, { surum: 1, ...alan });
      expect(w.durum, JSON.stringify(alan)).toBe(403); expect(w.json.hata).toBe("alan-izni-yok");
    }
    expect((await rpc(y, "kayit:guncelle", "personel", pA, { surum: 1, departman: "Satış" })).durum).toBe(200);
    expect((await sql("SELECT iban, ucret_kurus FROM personel WHERE id=$1", [pA]))[0]).toMatchObject({ iban: "TR000000000000000000000001", ucret_kurus: 3303000 });
    const my = await kullanici("rpc.m4", "MUHASEBE", [fA]);
    expect((await rpc(my, "kayit:getir", "personel", pA)).json.sonuc).toHaveProperty("iban");
    // yönetici hepsini görür
    expect((await rpc(admin, "kayit:getir", "personel", pA)).json.sonuc).toMatchObject({ tc_kimlik_no: "10000000146", ucret_kurus: 3303000 });
  });

  it("güvenlik: audit kayıtlarında ham parola/özet yok; rpc kayit:* kullanıcı/oturum tablosuna dokunamaz", async () => {
    for (const t of ["kullanici", "oturum", "donem_kilidi", "giris_denemesi", "rol", "rol_izin", "izin_grubu", "izin_grubu_izin", "rol_grup", "kullanici_grup"]) {
      expect((await rpc(admin, "kayit:liste", t)).durum, t).toBe(400);
    }
    expect(JSON.stringify(await sql("SELECT eski, yeni FROM denetim_izi"))).not.toContain("scrypt$");
  });
});
