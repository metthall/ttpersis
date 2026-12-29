import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Çalışma alanları (kişisel / ekip) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_alan_${Date.now().toString(36)}`;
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
    const grup = await http("POST", "/api/izin-gruplari", admin, { ad: "Alan deneme", izinler: { "firma.oku": "ver", "calisma.oku": "ver" } });
    expect((await http("POST", "/api/roller", admin, { kod: "ALANCI", ad: "Alancı", gruplar: [grup.json.id] })).durum).toBe(201);
    A = await kullanici("alan.a", "ALANCI", [fA]);
    B = await kullanici("alan.b", "ALANCI", [fB]);
    C = await kullanici("alan.c", "ALANCI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("her alan:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("alan:")).length).toBe(36);
  });

  it("kişisel alanı herkes açar, yalnız sahibi görür (yönetici dahil)", async () => {
    const o = await rpc(A.belirtec, "alan:olustur", { tur: "KISISEL", ad: "Kasım kapanışı" });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const id = o.json.sonuc?.id ?? o.json.id;
    expect(id).toBeGreaterThan(0);
    expect((await rpc(A.belirtec, "alan:ac", id)).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:ac", id)).durum).toBe(404);
    expect((await rpc(admin, "alan:ac", id)).durum).toBe(404);
    const liste = await rpc(admin, "alan:liste");
    expect(JSON.stringify(liste.json)).not.toContain("Kasım kapanışı");
    expect((await rpc(B.belirtec, "alan:sil", id)).durum).toBe(404);
  });

  it("ekip alanını yalnız yönetici kurar; üyeler yetkisine göre görür ve yazar", async () => {
    expect((await rpc(A.belirtec, "alan:olustur", { tur: "EKIP", ad: "İşe alım" })).durum).toBe(403);
    const o = await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "Örnek Firma A.Ş.", firmaId: fA });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const id = o.json.sonuc?.id ?? o.json.id;
    expect((await rpc(A.belirtec, "alan:uyeleriBelirle", { alanId: id, uyeler: [] })).durum).toBe(403);
    const u = await rpc(admin, "alan:uyeleriBelirle", { alanId: id, uyeler: [
      { kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "GORUNTULE" }] });
    expect(u.durum, JSON.stringify(u.json)).toBe(200);
    const uy = (u.json.sonuc ?? u.json).uyarilar as Array<{ kullaniciId: number }>;
    expect(uy.map((x) => x.kullaniciId)).toEqual([B.id]);          // B bağlı firmaya yetkisiz → uyarı
    expect((await rpc(A.belirtec, "alan:gorevKaydet", { alanId: id, baslik: "Puantaj kontrolü", sonTarih: "2026-12-28", atananId: A.id })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:gorevKaydet", { alanId: id, baslik: "Yetkisiz" })).durum).toBe(403);
    expect((await rpc(C.belirtec, "alan:ac", id)).durum).toBe(404);
    const ic = (await rpc(B.belirtec, "alan:ac", id)).json;
    const gor = (ic.sonuc ?? ic);
    expect(gor.duzenle).toBe(false);
    expect(gor.gorevler).toHaveLength(1);
    expect((await rpc(A.belirtec, "alan:gorevKaydet", { alanId: id, baslik: "C'ye atama", atananId: C.id })).durum).toBe(422);
    expect(JSON.stringify((await rpc(C.belirtec, "alan:liste")).json)).not.toContain("Örnek Firma A.Ş.");
  });

  it("not ve dosya: boyut sınırı ve üye denetimi", async () => {
    const id = (await sql("SELECT id FROM calisma_alani WHERE tur = 'EKIP'"))[0].id;
    const n = await rpc(A.belirtec, "alan:notKaydet", { alanId: id, baslik: "Aralık notu", icerik: "Örnek metin" });
    expect(n.durum).toBe(200);
    const nid = (n.json.sonuc ?? n.json).id;
    expect(((await rpc(B.belirtec, "alan:notGetir", { alanId: id, id: nid })).json.sonuc ?? {}).icerik ?? (await rpc(B.belirtec, "alan:notGetir", { alanId: id, id: nid })).json.icerik).toBe("Örnek metin");
    const kucuk = Buffer.from("merhaba").toString("base64");
    const d = await rpc(A.belirtec, "alan:dosyaEkle", { alanId: id, ad: "not.txt", icerikB64: kucuk });
    expect(d.durum, JSON.stringify(d.json)).toBe(200);
    const did = (d.json.sonuc ?? d.json).id;
    const al = (await rpc(B.belirtec, "alan:dosyaAl", { alanId: id, id: did })).json;
    expect(Buffer.from((al.sonuc ?? al).icerikB64, "base64").toString()).toBe("merhaba");
    const buyuk = Buffer.alloc(600_000, 1).toString("base64");
    expect((await rpc(A.belirtec, "alan:dosyaEkle", { alanId: id, ad: "b.bin", icerikB64: buyuk })).durum).toBeGreaterThanOrEqual(400);
    expect((await rpc(C.belirtec, "alan:dosyaAl", { alanId: id, id: did })).durum).toBe(404);
  });
});
