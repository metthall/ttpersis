import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Çalışma alanı takvimi — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_takvim_${Date.now().toString(36)}`;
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
  let alan = 0;
  it("etkinlik: DUZENLE üye ekler, GORUNTULE üye yalnız görür, yabancı 404; görev tarihi ve tatil salt okunur gelir", async () => {
    alan = sonuc(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "İşe alım" })).id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: alan, uyeler: [{ kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "GORUNTULE" }] })).durum).toBe(200);
    const e = await rpc(A.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "Mülakat", baslangic: "2026-12-29T10:00", bitis: "2026-12-29T11:00", tumGun: false, renk: "#0ea5e9" });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const tg = sonuc(await rpc(A.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "Teklif toplantısı", baslangic: "2026-12-30", tumGun: true }));
    expect((await rpc(A.belirtec, "alan:gorevKaydet", { alanId: alan, baslik: "Teklif hazırla", sonTarih: "2026-12-30" })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "Yetkisiz", baslangic: "2026-12-31", tumGun: true })).durum).toBe(403);
    expect((await rpc(C.belirtec, "alan:takvim", { alanId: alan, bas: "2026-12-01", son: "2026-12-31" })).durum).toBe(404);
    const l = sonuc(await rpc(B.belirtec, "alan:takvim", { alanId: alan, bas: "2026-12-01", son: "2027-01-02" })) as Array<{ id: string; kaynak: string; baslik: string; duzenlenebilir: boolean }>;
    expect(l.filter((o) => o.kaynak === "etkinlik").map((o) => o.baslik).sort()).toEqual(["Mülakat", "Teklif toplantısı"]);
    expect(l.find((o) => o.kaynak === "gorev")).toMatchObject({ baslik: "Görev: Teklif hazırla", duzenlenebilir: false });
    expect(l.find((o) => o.id === "tatil:2027-01-01")).toBeTruthy();           // yılbaşı
    // evrak son tarihi salt okunur gelir; tamamlanan evrak gelmez
    const e1 = sonuc(await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "EVRAK", baslik: "Sağlık raporu", tarih: "2026-12-28", veri: {} }));
    await rpc(A.belirtec, "alan:ogeKaydet", { alanId: alan, tur: "EVRAK", baslik: "Biten evrak", tarih: "2026-12-29", durum: "TAMAM", veri: {} });
    const l2 = sonuc(await rpc(B.belirtec, "alan:takvim", { alanId: alan, bas: "2026-12-01", son: "2027-01-02" })) as Array<{ id: string; kaynak: string; baslik: string; duzenlenebilir: boolean }>;
    expect(l2.filter((o) => o.kaynak === "evrak")).toEqual([expect.objectContaining({ id: `evrak:${e1.id}`, baslik: "Evrak: Sağlık raporu", duzenlenebilir: false })]);
    // güncelle + sil
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { id: tg.id, alanId: alan, baslik: "Teklif toplantısı (ertelendi)", baslangic: "2026-12-31", tumGun: true })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:takvimSil", { alanId: alan, id: tg.id })).durum).toBe(403);
    expect((await rpc(A.belirtec, "alan:takvimSil", { alanId: alan, id: tg.id })).durum).toBe(200);
    expect((await sql("SELECT count(*)::int AS n FROM takvim_etkinligi"))[0].n).toBe(1);
  });

  it("doğrulama: tüm gün/saat uyumu, bitiş sırası, aralık sınırı; kişisel alanın takvimi yalnız sahibine", async () => {
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "x", baslangic: "2026-12-29T10:00", tumGun: true })).durum).toBe(422);
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "x", baslangic: "2026-12-29", tumGun: false })).durum).toBe(422);
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId: alan, baslik: "x", baslangic: "2026-12-29", bitis: "2026-12-28", tumGun: true })).durum).toBe(422);
    expect((await rpc(A.belirtec, "alan:takvim", { alanId: alan, bas: "2026-01-01", son: "2028-01-01" })).durum).toBe(422);
    const k = sonuc(await rpc(A.belirtec, "alan:olustur", { tur: "KISISEL", ad: "Özel" })).id;
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId: k, baslik: "Kişisel", baslangic: "2026-12-29", tumGun: true })).durum).toBe(200);
    expect((await rpc(admin, "alan:takvim", { alanId: k, bas: "2026-12-01", son: "2026-12-31" })).durum).toBe(404);
  });
});
