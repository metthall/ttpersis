import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const DOCX = (s: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(s)]);
const PDF = Buffer.from("%PDF-1.4 deneme");

describe.skipIf(!process.env.TT_PG_PASSWORD)("Ofis Araçları > Dokümanlar (sürümlü saklama) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_dokuman_${Date.now().toString(36)}`;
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
  async function yukle(bearer: string, ad: string, icerik: Buffer): Promise<string> {
    const r = await fetch(`${taban}/api/yukle?amac=dokuman&ad=${encodeURIComponent(ad)}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: new Uint8Array(icerik) });
    expect(r.status, await r.clone().text()).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  let A = "", B = "", OKUR = "";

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
    const yazar = await http("POST", "/api/izin-gruplari", admin, { ad: "Doküman yazar", izinler: { "firma.oku": "ver", "dokuman.oku": "ver", "dokuman.yaz": "ver" } });
    const okur = await http("POST", "/api/izin-gruplari", admin, { ad: "Doküman okur", izinler: { "firma.oku": "ver", "dokuman.oku": "ver" } });
    expect((await http("POST", "/api/roller", admin, { kod: "DOKYAZ", ad: "Dok yazar", gruplar: [yazar.json.id] })).durum).toBe(201);
    expect((await http("POST", "/api/roller", admin, { kod: "DOKOKU", ad: "Dok okur", gruplar: [okur.json.id] })).durum).toBe(201);
    A = await kullanici("dok.a", "DOKYAZ", [fA]);
    B = await kullanici("dok.b", "DOKYAZ", [fB]);
    OKUR = await kullanici("dok.okur", "DOKOKU", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("her dokuman:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("dokuman:"))).toHaveLength(7);
  });

  it("ekle, sürüm ekle, eski sürüme dön: geçmiş korunur, dönüş yeni sürüm olur", async () => {
    const e = await rpc(A, "dokuman:ekle", fA, { ad: "Mesai Aralık", klasor: "Puantaj/2026", aciklama: "ilk" }, await yukle(A, "mesai.docx", DOCX("v1")));
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const id = e.json.sonuc as number;
    expect((await rpc(A, "dokuman:surumEkle", id, await yukle(A, "mesai2.docx", DOCX("v2")), "saat güncellendi")).json.sonuc).toBe(2);
    expect((await rpc(A, "dokuman:surumEkle", id, await yukle(A, "mesai3.docx", DOCX("v3")), null)).json.sonuc).toBe(3);
    const geri = await rpc(A, "dokuman:geriAl", id, 2);
    expect(geri.json.sonuc).toBe(4);
    const s = (await rpc(A, "dokuman:surumler", id)).json.sonuc;
    expect(s.map((x: any) => x.no)).toEqual([4, 3, 2, 1]);
    expect(s[0]).toMatchObject({ guncel: true, aciklama: "v2 sürümüne dönüldü" });
    const l = (await rpc(A, "dokuman:liste", fA)).json.sonuc;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ ad: "Mesai Aralık", klasor: "Puantaj/2026", tur: "DOCX", guncel_no: 4 });
    const ind = await fetch(`${taban}/api/dokuman/${id}/4`, { headers: { authorization: `Bearer ${A}` } });
    expect(ind.status).toBe(200);
    expect((await ind.arrayBuffer()).byteLength).toBe(DOCX("v2").length);
    expect((await rpc(A, "dokuman:geriAl", id, 4)).durum).toBe(422);
  });

  it("tür değişemez, yalnız Word/Excel/PDF saklanır", async () => {
    const id = (await rpc(A, "dokuman:ekle", fA, {}, await yukle(A, "kural.pdf", PDF))).json.sonuc as number;
    expect((await rpc(A, "dokuman:surumEkle", id, await yukle(A, "x.docx", DOCX("x")), null)).durum).toBe(422);
    const r = await fetch(`${taban}/api/yukle?amac=dokuman&ad=virus.exe`, { method: "POST", headers: { authorization: `Bearer ${A}`, "content-length": "3" }, body: Buffer.from("abc") });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("firma kapsamı: B firmasının dokümanını A göremez, genel doküman herkese görünür, okur yazamaz", async () => {
    const bId = (await rpc(B, "dokuman:ekle", fB, { ad: "B yönetmeliği" }, await yukle(B, "b.docx", DOCX("b")))).json.sonuc as number;
    expect((await rpc(A, "dokuman:surumler", bId)).durum).toBe(403);
    expect((await fetch(`${taban}/api/dokuman/${bId}/1`, { headers: { authorization: `Bearer ${A}` } })).status).toBe(403);
    expect((await rpc(A, "dokuman:liste", fB)).durum).toBe(403);
    const hepsi = JSON.stringify((await rpc(A, "dokuman:liste", null)).json.sonuc);
    expect(hepsi).not.toContain("B yönetmeliği");
    expect((await rpc(A, "dokuman:ekle", fB, {}, await yukle(A, "z.docx", DOCX("z")))).durum).toBe(403);
    const gId = (await rpc(admin, "dokuman:ekle", null, { ad: "Genel el kitabı" }, await yukle(admin, "g.docx", DOCX("g")))).json.sonuc as number;
    expect(JSON.stringify((await rpc(OKUR, "dokuman:liste", fA)).json.sonuc)).toContain("Genel el kitabı");
    expect((await rpc(OKUR, "dokuman:surumler", gId)).durum).toBe(200);
    expect((await rpc(OKUR, "dokuman:sil", gId)).durum).toBe(403);
    expect((await rpc(OKUR, "dokuman:ekle", fA, {}, await yukle(A, "o.docx", DOCX("o")))).durum).toBe(403);
  });

  it("yeniden adlandırma/taşıma ve silme denetim izine yazılır, sürümler birlikte silinir", async () => {
    const id = (await rpc(A, "dokuman:ekle", fA, { ad: "Silinecek" }, await yukle(A, "s.xlsx", Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from("xl")])))).json.sonuc as number;
    expect((await rpc(A, "dokuman:guncelle", id, { ad: "Yeni ad", klasor: "Arşiv" })).durum).toBe(200);
    expect((await rpc(A, "dokuman:sil", id)).durum).toBe(200);
    expect(await sql("SELECT 1 FROM dokuman_surum WHERE dokuman_id = $1", [id])).toHaveLength(0);
    const izler = await sql("SELECT islem FROM denetim_izi WHERE tablo = 'dokuman' AND kayit_id = $1 ORDER BY id", [id]);
    expect(izler.map((x: any) => x.islem)).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
    expect(JSON.stringify(await sql("SELECT yeni FROM denetim_izi WHERE tablo = 'dokuman'"))).not.toContain("PK");
  });
});
