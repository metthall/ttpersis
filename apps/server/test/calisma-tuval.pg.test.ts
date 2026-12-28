import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Çalışma alanı çalışmaları (tuval) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_tuval_${Date.now().toString(36)}`;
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
    A = await kullanici("tk.a", "ALANCI", [fA]);
    B = await kullanici("tk.b", "ALANCI", [fB]);
    C = await kullanici("tk.c", "ALANCI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const sonuc = (r: { json: any }) => r.json.sonuc ?? r.json;
  it("çalışma: oluştur, kaydet, aç, listele, sil; yabancının kişisel alanı 404; denetim izinde içerik yok", async () => {
    const kisisel = sonuc(await rpc(admin, "alan:olustur", { tur: "KISISEL", ad: "Benim" })).id;
    const t = await rpc(admin, "alan:tuvalKaydet", { alanId: kisisel, ad: "Aralık maaşları", ikon: "cuzdan", renk: 2 });
    expect(t.durum, JSON.stringify(t.json)).toBe(200);
    const tid = sonuc(t).id;
    const icerik = JSON.stringify({ yapitlar: [{ id: "a1", tur: "veri", ad: "Veri", maas: false }, { id: "a2", tur: "sayfa", ad: "Sayfa", maas: false }], aktifId: "a1", durum: { a1: { satirlar: [[1, 2]] } } });
    const k1 = await rpc(admin, "alan:tuvalKaydet", { alanId: kisisel, id: tid, icerik, surum: 1 });
    expect(k1.durum, JSON.stringify(k1.json)).toBe(200); expect(sonuc(k1).surum).toBe(2);
    expect((await rpc(admin, "alan:tuvalKaydet", { alanId: kisisel, id: tid, icerik: "{bozuk", surum: 2 })).durum).toBe(422);
    expect((await rpc(admin, "alan:tuvalKaydet", { alanId: kisisel, id: tid, icerik: JSON.stringify({ x: 1 }), surum: 2 })).durum).toBe(422);
    expect((await rpc(admin, "alan:tuvalKaydet", { alanId: kisisel, id: tid, icerik })).durum).toBe(422); // sürüm şart
    const l = sonuc(await rpc(admin, "alan:tuvalListe", { alanId: kisisel })) as Array<{ ad: string; yapitSayisi: number }>;
    expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ ad: "Aralık maaşları", yapitSayisi: 2 });
    const a = sonuc(await rpc(admin, "alan:tuvalAc", { alanId: kisisel, id: tid }));
    expect(JSON.parse(a.icerik).aktifId).toBe("a1");
    expect((await rpc(A.belirtec, "alan:tuvalListe", { alanId: kisisel })).durum).toBe(404); // başkasının kişisel alanı
    // içerik denetim izine yazılmaz
    const d = await sql("SELECT yeni FROM denetim_izi WHERE tablo = 'calisma_tuval' AND islem = 'GÜNCELLE'");
    expect(JSON.stringify(d)).not.toContain("satirlar");
    expect((await rpc(admin, "alan:tuvalSil", { alanId: kisisel, id: tid })).durum).toBe(200);
    expect((await rpc(admin, "alan:tuvalAc", { alanId: kisisel, id: tid })).durum).toBe(404);
  });

  it("ekip alanı: ücret izni olmayan üye genel parçaları kullanır; maaş verisi bağlanan çalışma ona kilitli; sürüm çakışması 409", async () => {
    const ekip = sonuc(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "Ekip" })).id;
    const adminId = (await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'yonetici'"))[0].id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: ekip, uyeler: [{ kullaniciId: adminId, yetki: "DUZENLE" }, { kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "DUZENLE" }] })).durum).toBe(200);
    const genel = JSON.stringify({ yapitlar: [{ id: "t", tur: "beyaz", ad: "Tahta", maas: false }], aktifId: "t", durum: {} });
    const t = sonuc(await rpc(A.belirtec, "alan:tuvalKaydet", { alanId: ekip, ad: "Planlama", icerik: genel }));
    // genel parça: ücret izni gerekmez; başka üye de açar
    expect((await rpc(B.belirtec, "alan:tuvalAc", { alanId: ekip, id: t.id })).durum).toBe(200);
    // sürüm çakışması: A ve B aynı sürümden yazar; ikincisi 409
    expect((await rpc(A.belirtec, "alan:tuvalKaydet", { alanId: ekip, id: t.id, icerik: genel, surum: 1 })).durum).toBe(200);
    const c = await rpc(B.belirtec, "alan:tuvalKaydet", { alanId: ekip, id: t.id, icerik: genel, surum: 1 });
    expect(c.durum).toBe(409);
    // ücret izni olmayan maaş tablosu işaretleyemez ya da modül verisi bağlayamaz
    const maasli = JSON.stringify({ yapitlar: [{ id: "m", tur: "tablo", ad: "Maaşlar", maas: true }], aktifId: "m", durum: {} });
    expect((await rpc(A.belirtec, "alan:tuvalKaydet", { alanId: ekip, id: t.id, icerik: maasli, surum: 2 })).durum).toBe(403);
    const modul = JSON.stringify({ yapitlar: [], aktifId: null, durum: { _alan: { modul: [{ id: "x", ad: "M" }] } } });
    expect((await rpc(A.belirtec, "alan:tuvalKaydet", { alanId: ekip, id: t.id, icerik: modul, surum: 2 })).durum).toBe(403);
    // ücret izinli kullanıcı bağlar; çalışma maaşlı olur ve izinsiz üyeye kilitlenir
    expect((await rpc(admin, "alan:tuvalKaydet", { alanId: ekip, id: t.id, icerik: maasli, surum: 2 })).durum).toBe(200);
    const l = sonuc(await rpc(A.belirtec, "alan:tuvalListe", { alanId: ekip })) as Array<{ maasli: boolean; kilitli: boolean }>;
    expect(l[0]).toMatchObject({ maasli: true, kilitli: true });
    expect((await rpc(A.belirtec, "alan:tuvalAc", { alanId: ekip, id: t.id })).durum).toBe(403);
    expect((await rpc(A.belirtec, "alan:tuvalKaydet", { alanId: ekip, id: t.id, ad: "x", surum: 3 })).durum).toBe(403);
    expect((await rpc(A.belirtec, "alan:tuvalSil", { alanId: ekip, id: t.id })).durum).toBe(403);
    expect((await rpc(admin, "alan:tuvalAc", { alanId: ekip, id: t.id })).durum).toBe(200);
  });
});
