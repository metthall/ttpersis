import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

/** Uydurma ama algoritmaya uyan TC üretir (gerçek kişi değildir). */
function tcUret(n: number): string {
  const d = [1, ...String(n).padStart(8, "0").split("").map(Number)];
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
  d.push(((tek * 7 - cift) % 10 + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}

describe.skipIf(!process.env.TT_PG_PASSWORD)("Parametre çift onayı ve denetim ekranı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_prm_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("parametre_seti doğrudan yazılamaz; çift onay: talep eden onaylayamaz, farklı yönetici onaylar, uygulanır, denetlenir", async () => {
    const yon2 = await kullanici("prm.yon2", "YONETICI", []);
    const yeniVeri = { asgariBrut: 3400000, not: "Deneme seti (uydurma)" };
    // doğrudan yazma: kayit kanalı reddeder
    const d1 = await rpc(admin, "kayit:ekle", "parametre_seti", { baslangic: "2027-01", veri: "{}" });
    expect(d1.durum).toBe(403); expect(d1.json.hata).toBe("cift-onay-gerekli");
    expect((await rpc(admin, "kayit:guncelle", "parametre_seti", 1, 1, { aciklama: "x" })).json.hata).toBe("cift-onay-gerekli");
    expect((await rpc(admin, "kayit:sil", "parametre_seti", 1, 1)).json.hata).toBe("cift-onay-gerekli");
    // geçersiz talepler
    expect((await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-13", firmaId: null, veri: { a: 1 }, aciklama: "Deneme açıklama" })).durum).toBe(422);
    expect((await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-01", firmaId: null, veri: {}, aciklama: "Deneme açıklama" })).durum).toBe(422);
    expect((await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-01", firmaId: null, veri: { a: 1 }, aciklama: "ab" })).durum).toBe(422);
    expect((await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-01", firmaId: null, veri: { a: 1 }, aciklama: "Deneme açıklama", fazla: 1 })).durum).toBe(422);
    expect((await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-01", firmaId: 999999, veri: { a: 1 }, aciklama: "Deneme açıklama" })).durum).toBe(404);
    // talep aç
    const t = await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-01", firmaId: null, veri: yeniVeri, aciklama: "2027 Ocak deneme parametreleri" });
    expect(t.durum, JSON.stringify(t.json)).toBe(201);
    const id = t.json.id;
    expect((await sql("SELECT count(*)::int n FROM parametre_seti WHERE baslangic = '2027-01'"))[0].n).toBe(0);
    // kendi talebini onaylayamaz
    const k = await http("POST", `/api/parametre-talepleri/${id}/onayla`, admin, {});
    expect(k.durum).toBe(403); expect(k.json.hata).toBe("kendi-talebi");
    expect((await sql("SELECT count(*)::int n FROM parametre_seti WHERE baslangic = '2027-01'"))[0].n).toBe(0);
    // veritabanı da kendi onayını reddeder (savunma derinliği)
    await expect(sql("UPDATE parametre_talebi SET durum='ONAYLANDI', karar_veren=talep_eden WHERE id=$1", [id])).rejects.toThrow();
    // yetkisiz roller göremez / açamaz
    const gor = await kullanici("prm.gor", "FIRMA_GORUNTULEYICI", [fX]);
    expect((await http("GET", "/api/parametre-talepleri", gor)).durum).toBe(403);
    expect((await http("POST", `/api/parametre-talepleri/${id}/onayla`, gor, {})).durum).toBe(403);
    expect((await http("POST", "/api/parametre-talepleri", undefined, { baslangic: "2027-01", firmaId: null, veri: { a: 1 }, aciklama: "Deneme açıklama" })).durum).toBe(401);
    // ikinci yönetici onaylar
    const o = await http("POST", `/api/parametre-talepleri/${id}/onayla`, yon2, { not: "Kontrol edildi" });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const set = (await sql("SELECT veri, aciklama FROM parametre_seti WHERE baslangic = '2027-01' AND firma_id IS NULL"))[0];
    expect(set.veri).toEqual(yeniVeri);
    // tekrar karar verilemez
    expect((await http("POST", `/api/parametre-talepleri/${id}/onayla`, yon2, {})).json.hata).toBe("talep-kapali");
    expect((await http("POST", `/api/parametre-talepleri/${id}/reddet`, yon2, {})).json.hata).toBe("talep-kapali");
    // güncelleme (aynı başlangıç) ikinci kez: set güncellenir, çoğalmaz; reddet/iptal yolları
    const t2 = (await http("POST", "/api/parametre-talepleri", yon2, { baslangic: "2027-01", firmaId: null, veri: { asgariBrut: 3500000 }, aciklama: "Düzeltme talebi" })).json.id;
    expect((await http("POST", `/api/parametre-talepleri/${t2}/onayla`, admin, {})).durum).toBe(200);
    expect((await sql("SELECT veri FROM parametre_seti WHERE baslangic = '2027-01' AND firma_id IS NULL")).length).toBe(1);
    const t3 = (await http("POST", "/api/parametre-talepleri", yon2, { baslangic: "2027-02", firmaId: null, veri: { x: 1 }, aciklama: "Reddedilecek talep" })).json.id;
    expect((await http("POST", `/api/parametre-talepleri/${t3}/reddet`, admin, { not: "Hayır" })).durum).toBe(200);
    expect((await sql("SELECT durum FROM parametre_talebi WHERE id=$1", [t3]))[0].durum).toBe("REDDEDILDI");
    const t4 = (await http("POST", "/api/parametre-talepleri", admin, { baslangic: "2027-03", firmaId: null, veri: { x: 1 }, aciklama: "Geri çekilecek talep" })).json.id;
    expect((await http("POST", `/api/parametre-talepleri/${t4}/reddet`, admin, {})).durum).toBe(200);
    expect((await sql("SELECT durum FROM parametre_talebi WHERE id=$1", [t4]))[0].durum).toBe("IPTAL");
    expect((await sql("SELECT count(*)::int n FROM parametre_seti WHERE baslangic IN ('2027-02','2027-03')"))[0].n).toBe(0);
    // liste
    const lst = (await http("GET", "/api/parametre-talepleri", admin)).json.talepler;
    expect(lst.length).toBe(4);
    // denetim: olaylar yazıldı, kullanıcı süzgeci çalışır
    const den = (await http("GET", "/api/denetim?olay=PARAMETRE_ONAYLANDI", admin)).json.kayitlar;
    expect(den.length).toBe(2); expect(den[0].kullanici).toBeTruthy();
  });

  it("denetim izi görüntüleme: süzgeçler (kullanıcı/tablo/olay/tarih), sayfalama, yalnız denetim.oku, geçersiz girdi", async () => {
    const hepsi = (await http("GET", "/api/denetim?limit=500", admin)).json.kayitlar as any[];
    expect(hepsi.length).toBeGreaterThan(3);
    const kul = hepsi.find((x) => x.kullanici)!.kullanici;
    const sKul = (await http("GET", `/api/denetim?kullanici=${encodeURIComponent(kul)}&limit=500`, admin)).json.kayitlar as any[];
    expect(sKul.length).toBeGreaterThan(0); expect(sKul.every((x) => x.kullanici === kul)).toBe(true);
    const sTab = (await http("GET", "/api/denetim?tablo=parametre_seti&limit=500", admin)).json.kayitlar as any[];
    expect(sTab.length).toBeGreaterThan(0); expect(sTab.every((x) => x.tablo === "parametre_seti")).toBe(true);
    const gun = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    expect(((await http("GET", `/api/denetim?baslangic=${gun(-1)}&bitis=${gun(1)}&limit=500`, admin)).json.kayitlar as any[]).length).toBe(hepsi.length);
    expect(((await http("GET", "/api/denetim?bitis=2000-01-01", admin)).json.kayitlar as any[]).length).toBe(0);
    // sayfalama
    const s1 = (await http("GET", "/api/denetim?limit=2", admin)).json.kayitlar as any[];
    const s2 = (await http("GET", `/api/denetim?limit=2&once=${s1[1].id}`, admin)).json.kayitlar as any[];
    expect(s1).toHaveLength(2); expect(s2.every((x) => x.id < s1[1].id)).toBe(true);
    // gizli alan sızmaz
    expect(JSON.stringify(hepsi)).not.toMatch(/parola_ozeti|belirtec_ozeti/);
    // geçersiz girdi / SQL enjeksiyonu denemesi parametreli: hata ya da boş, 500 asla
    expect((await http("GET", "/api/denetim?baslangic=2026-1-1", admin)).durum).toBe(422);
    expect((await http("GET", "/api/denetim?once=abc", admin)).durum).toBe(422);
    const enj = await http("GET", `/api/denetim?kullanici=${encodeURIComponent("x' OR '1'='1")}`, admin);
    expect(enj.durum).toBe(200); expect(enj.json.kayitlar).toHaveLength(0);
    // yetki: denetim.oku olmayan rol
    const gor = await kullanici("den.gor", "FIRMA_GORUNTULEYICI", [fX]);
    expect((await http("GET", "/api/denetim", gor)).durum).toBe(403);
    expect((await http("GET", "/api/denetim", undefined)).durum).toBe(401);
  });

  it("yedek durumu: klasör yoksa/dosya yoksa/başarısızsa/eskiyse uyarı; sağlıklıyken boş; yetkisiz 403", async () => {
    const eski = process.env.TT_YEDEK_KLASOR;
    process.env.TT_YEDEK_UYARI_BEKLEME_DK = "0";
    const klasor = mkdtempSync(join(tmpdir(), "bordro-yedek-"));
    try {
      delete process.env.TT_YEDEK_KLASOR;
      let r = await http("GET", "/api/yedek-durum", admin);
      expect(r.durum).toBe(200); expect(r.json.tamam).toBe(false); expect(r.json.uyari).toMatch(/tanımlı değil/);
      process.env.TT_YEDEK_KLASOR = klasor;
      r = await http("GET", "/api/yedek-durum", admin);
      expect(r.json.tamam).toBe(false); expect(r.json.uyari).toMatch(/henüz yedek/);
      const yaz = (d: object) => writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify(d));
      yaz({ zaman: new Date().toISOString(), tamam: true, kopyaVar: true, hata: null });
      r = await http("GET", "/api/yedek-durum", admin);
      expect(r.json).toMatchObject({ tamam: true, uyari: null });
      yaz({ zaman: new Date().toISOString(), tamam: false, kopyaVar: true, hata: "İkinci kopya yazılamadı" });
      expect((await http("GET", "/api/yedek-durum", admin)).json.uyari).toMatch(/tamamlanamadı/);
      // Yaş/mesai günü kuralları gün-saate bağlı olduğundan yedek-plan.test.ts'de sabit tarihlerle sınanır.
      yaz({ zaman: new Date().toISOString(), tamam: true, kopyaVar: false, hata: null });
      expect((await http("GET", "/api/yedek-durum", admin)).json.uyari).toMatch(/İkinci kopya/);
      const gor = await kullanici("yed.gor", "FIRMA_GORUNTULEYICI", [fX]);
      expect((await http("GET", "/api/yedek-durum", gor)).durum).toBe(403);
      expect((await http("GET", "/api/yedek-durum", undefined)).durum).toBe(401);
    } finally { delete process.env.TT_YEDEK_UYARI_BEKLEME_DK; if (eski === undefined) delete process.env.TT_YEDEK_KLASOR; else process.env.TT_YEDEK_KLASOR = eski; rmSync(klasor, { recursive: true, force: true }); }
  });
});
