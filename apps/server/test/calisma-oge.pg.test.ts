import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Çalışma alanı genel öğeleri — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_oge_${Date.now().toString(36)}`;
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
  it("öğe: tür doğrulaması, durum listesi, DUZENLE/GORUNTULE/yabancı, sürüm çakışması 409", async () => {
    const alan = sonuc(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "Ekip" })).id;
    const adminId = (await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'yonetici'"))[0].id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: alan, uyeler: [{ kullaniciId: adminId, yetki: "DUZENLE" }, { kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "GORUNTULE" }] })).durum).toBe(200);
    const e = await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "EVRAK", baslik: "Vekâletname", tarih: "2026-12-20", veri: { taraf: "Noter" } });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const evrak = sonuc(e);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "EVRAK", baslik: "x", durum: "UYDURMA", veri: {} })).durum).toBe(422);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "ADAY", baslik: "Aday", veri: { puan: 9 } })).durum).toBe(422);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "SEMA", baslik: "Şema", veri: { dugumler: [{ id: "a", x: 1, y: 2, tip: "islem", metin: "İşlem" }], oklar: [] } })).durum).toBe(200);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "SEMA", baslik: "Kötü", veri: { dugumler: [{ id: "a", x: 1, y: 2, tip: "uydurma", metin: "" }], oklar: [] } })).durum).toBe(422);
    const adaylar = sonuc(await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "ADAY", baslik: "Aday Bir", veri: { pozisyon: "Satış", puan: 4 } }));
    const liste = sonuc(await rpc(B.belirtec, "alan:ogeListe", { alanId: alan, tur: "ADAY" })) as Array<{ durum: string; veri: { puan: number } }>;
    expect(liste[0]).toMatchObject({ durum: "BASVURU", veri: { puan: 4 } });
    // görüntüleyen yazamaz; yabancı 404; tür karıştırılamaz
    expect((await rpc(B.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "EVRAK", baslik: "y", veri: {} })).durum).toBe(403);
    expect((await rpc(C.belirtec, "alan:ogeListe", { alanId: alan, tur: "EVRAK" })).durum).toBe(404);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, id: evrak.id, tur: "ADAY", baslik: "tür", surum: 1, veri: {} })).durum).toBe(404);
    // aşama değiştir + sürüm çakışması
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, id: adaylar.id, tur: "ADAY", baslik: "Aday Bir", durum: "GORUSME", surum: 1, veri: { pozisyon: "Satış" } })).durum).toBe(200);
    expect((await rpc(admin, "alan:ogeKaydet", { alanId: alan, id: adaylar.id, tur: "ADAY", baslik: "Aday Bir", durum: "TEKLIF", surum: 1, veri: {} })).durum).toBe(409);
    expect((await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, id: adaylar.id, tur: "ADAY", baslik: "Aday Bir" , veri: {} })).durum).toBe(422); // sürüm şart
    // sil
    expect((await rpc(B.belirtec, "alan:ogeSil", { alanId: alan, id: adaylar.id })).durum).toBe(403);
    expect((await rpc(A.belirtec, "alan:ogeSil", { alanId: alan, id: adaylar.id })).durum).toBe(200);
    expect((await sql("SELECT count(*)::int AS n FROM calisma_oge WHERE tur = 'ADAY'"))[0].n).toBe(0);
  });
});
