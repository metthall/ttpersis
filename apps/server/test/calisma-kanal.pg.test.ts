import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Çalışma alanı kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_kanal_${Date.now().toString(36)}`;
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
    A = await kullanici("kn.a", "ALANCI", [fA]);
    B = await kullanici("kn.b", "ALANCI", [fB]);
    C = await kullanici("kn.c", "ALANCI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const sonuc = (r: { json: any }) => r.json.sonuc ?? r.json;
  let alan = 0, genel = 0, ozel = 0;
  it("ekip alanı #genel ile açılır; kanalı yalnız yönetici açar; kişisel alanda kanal yok", async () => {
    alan = sonuc(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "İşe alım" })).id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: alan, uyeler: [{ kullaniciId: 1, yetki: "DUZENLE" }, { kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "GORUNTULE" }] })).durum).toBe(200);
    const l = sonuc(await rpc(A.belirtec, "alan:kanalListe", { alanId: alan }));
    expect(l.map((c: { ad: string }) => c.ad)).toEqual(["genel"]);
    genel = l[0].id;
    expect((await rpc(A.belirtec, "alan:kanalKaydet", { alanId: alan, ad: "mulakat" })).durum).toBe(403);
    expect((await rpc(admin, "alan:kanalKaydet", { alanId: alan, ad: "Mülakat Planı" })).durum).toBe(422);   // boşluk yok
    expect((await rpc(admin, "alan:kanalKaydet", { alanId: alan, ad: "genel" })).durum).toBe(409);            // aynı ad
    const kid = sonuc(await rpc(admin, "alan:olustur", { tur: "KISISEL", ad: "Özel" })).id;
    expect((await rpc(admin, "alan:kanalKaydet", { alanId: kid, ad: "x" })).durum).toBe(422);
  });

  it("mesaj: DUZENLE yazar, GORUNTULE okur ama yazamaz, okunmamış sayısı ve yenisini alma", async () => {
    expect((await rpc(A.belirtec, "alan:mesajGonder", { kanalId: genel, metin: "Merhaba ekip" })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:mesajGonder", { kanalId: genel, metin: "Yetkisiz" })).durum).toBe(403);
    expect((await rpc(C.belirtec, "alan:mesajListe", { kanalId: genel })).durum).toBe(404);              // alan üyesi değil
    expect(sonuc(await rpc(B.belirtec, "alan:kanalListe", { alanId: alan }))[0].okunmamis).toBe(1);
    const m = sonuc(await rpc(B.belirtec, "alan:mesajListe", { kanalId: genel }));
    expect(m.mesajlar).toHaveLength(1);
    expect(m.mesajlar[0]).toMatchObject({ metin: "Merhaba ekip" });
    expect(sonuc(await rpc(B.belirtec, "alan:kanalListe", { alanId: alan }))[0].okunmamis).toBe(0);
    await rpc(A.belirtec, "alan:mesajGonder", { kanalId: genel, metin: "İkinci" });
    const yeni = sonuc(await rpc(B.belirtec, "alan:mesajListe", { kanalId: genel, sonra: m.mesajlar[0].id }));
    expect(yeni.mesajlar.map((x: { metin: string }) => x.metin)).toEqual(["İkinci"]);
    expect(sonuc(await rpc(A.belirtec, "alan:kanalListe", { alanId: alan }))[0].okunmamis).toBe(0);        // kendi mesajı sayılmaz
    expect((await rpc(A.belirtec, "alan:mesajGonder", { kanalId: genel, metin: "   " })).durum).toBe(422);
  });

  it("özel kanal: yalnız listelenen üye görür, yönetici de üye değilse göremez; arşivdeki kanala yazılmaz", async () => {
    expect((await rpc(admin, "alan:kanalKaydet", { alanId: alan, ad: "ucret-gorusmesi", ozel: true, uyeler: [C.id] })).durum).toBe(422);   // C alan üyesi değil
    const r = await rpc(admin, "alan:kanalKaydet", { alanId: alan, ad: "ucret-gorusmesi", ozel: true, uyeler: [A.id] });
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    ozel = sonuc(r).id;
    expect((await rpc(A.belirtec, "alan:mesajGonder", { kanalId: ozel, metin: "Gizli konu" })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:mesajListe", { kanalId: ozel })).durum).toBe(404);
    expect((await rpc(admin, "alan:mesajListe", { kanalId: ozel })).durum).toBe(404);                       // yönetici üye değil
    expect(sonuc(await rpc(B.belirtec, "alan:kanalListe", { alanId: alan })).map((c: { ad: string }) => c.ad)).toEqual(["genel"]);
    expect(sonuc(await rpc(A.belirtec, "alan:kanalListe", { alanId: alan })).map((c: { ad: string }) => c.ad).sort()).toEqual(["genel", "ucret-gorusmesi"]);
    expect((await rpc(admin, "alan:kanalKaydet", { id: genel, alanId: alan, ad: "genel", arsivde: true })).durum).toBe(200);
    expect((await rpc(A.belirtec, "alan:mesajGonder", { kanalId: genel, metin: "Arşivde" })).durum).toBe(409);
  });
});
