/**
 * Maaş Çalışmaları (`maas:*`): çalışma alanı kullanıcıya ait; başkası göremez; geçersiz/büyük içerik reddedilir; izin ve firma kapsamı; denetim izine içerik yazılmaz.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Maaş Çalışmaları — sunucuda kullanıcıya ait çalışma alanı", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", sorumlu = "", baska = "";
  const isci = { cagir: async () => null, durdur: () => undefined } as never;
  const sema = `t_maas_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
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
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('MA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('MB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    sorumlu = await kullanici("maas.sorumlu", "BORDRO_SORUMLUSU", [fA]);
    baska = await kullanici("maas.baska", "BORDRO_SORUMLUSU", [fA]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("kullanıcıya ait: kaydet, oku, güncelle; başka kullanıcı kendi (boş) alanını görür; içerik denetim izine yazılmaz", async () => {
    expect((await rpc(sorumlu, "maas:oku")).json.sonuc).toBeNull();
    const belge = JSON.stringify({ surum: 1, alanlar: [{ id: "a1", ad: "Kasım maaş çalışması", yapitlar: [], durum: {} }] });
    expect((await rpc(sorumlu, "maas:yaz", belge)).durum).toBe(200);
    expect((await rpc(sorumlu, "maas:oku")).json.sonuc).toBe(belge);
    expect((await rpc(baska, "maas:oku")).json.sonuc).toBeNull();           // aynı rol, aynı firma: yine de başkasının belgesini görmez
    expect((await rpc(admin, "maas:oku")).json.sonuc).toBeNull();           // yönetici de sahibi değil
    const belge2 = JSON.stringify({ surum: 1, alanlar: [] });
    expect((await rpc(sorumlu, "maas:yaz", belge2)).durum).toBe(200);
    expect((await rpc(sorumlu, "maas:oku")).json.sonuc).toBe(belge2);
    expect((await sql("SELECT count(*)::int n FROM maas_calisma"))[0].n).toBe(1);
    const iz = await sql("SELECT islem, yeni::text AS yeni FROM denetim_izi WHERE tablo = 'maas_calisma' ORDER BY id");
    expect(iz.map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    expect(JSON.stringify(iz)).not.toContain("Kasım maaş");
  });

  it("geçersiz içerik, aşırı büyük içerik, yetki ve firma kapsamı", async () => {
    expect((await rpc(sorumlu, "maas:yaz", "{bozuk")).durum).toBe(422);
    expect((await rpc(sorumlu, "maas:yaz", JSON.stringify({ x: 1 }))).durum).toBe(422);
    expect((await rpc(sorumlu, "maas:yaz", 5)).durum).toBe(422);
    const buyuk = JSON.stringify({ surum: 1, alanlar: [{ d: "x".repeat(750_000) }] });
    const r = await rpc(sorumlu, "maas:yaz", buyuk);
    expect(r.durum).toBe(413);
    // maaş verisini görme izni olmayan kullanıcı ne okur ne yazar
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('YOKIZIN','İzinsiz',FALSE) ON CONFLICT DO NOTHING");
    const yok = await kullanici("maas.yok", "YOKIZIN", [fA]);
    expect((await rpc(yok, "maas:oku")).durum).toBe(403);
    expect((await rpc(yok, "maas:yaz", JSON.stringify({ surum: 1, alanlar: [] }))).durum).toBe(403);
    expect((await rpc(yok, "maas:modulVeri", "maasListesi", fA, 2026, 11, "BIRINCI")).durum).toBe(403);
    expect((await rpc("", "maas:oku")).durum).toBe(401);
    // modül verisi: biçim + firma kapsamı + bilinmeyen tür
    expect((await rpc(sorumlu, "maas:modulVeri", "maasListesi", fA, 2026, 11, "BIRINCI")).durum).toBe(403); // finans.oku yok
    const dar = await kullanici("maas.dar", "MUHASEBE", [fA]);                                            // muhasebe rolü, yalnız A firması
    const v = await rpc(dar, "maas:modulVeri", "maasListesi", fA, 2026, 11, "BIRINCI");
    expect(v.durum, JSON.stringify(v.json)).toBe(200);
    expect(v.json.sonuc.basliklar).toEqual(["Sicil", "Ad Soyad", "Şube", "Lokasyon", "Departman", "Banka", "Toplam net", "1. ödeme", "2. ödeme", "Ödenecek", "Durum", "Not"]);
    expect(Array.isArray(v.json.sonuc.satirlar)).toBe(true);
    expect((await rpc(dar, "maas:modulVeri", "maasListesi", fB, 2026, 11, "BIRINCI")).json.hata).toBe("firma-izni-yok");
    expect((await rpc(dar, "maas:modulVeri", "baska", fA, 2026, 11, "BIRINCI")).durum).toBe(422);
  });
});
