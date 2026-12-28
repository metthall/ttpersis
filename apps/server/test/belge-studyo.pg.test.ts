import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { PythonIsci } from "../src/cikti/isci.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const alan = (ad: string) => ({ type: "alan", attrs: { ad } });
const metin = (t: string) => ({ type: "text", text: t });
const KAYNAK = { type: "doc", content: [
  { type: "heading", attrs: { level: 1, textAlign: "center" }, content: [metin("ÇALIŞMA BELGESİ")] },
  { type: "paragraph", content: [metin("Sayın "), alan("personel.ad_soyad"), metin(" — "), alan("firma.unvan")] },
] };

describe.skipIf(!process.env.TT_PG_PASSWORD)("Belge Stüdyosu — gerçek PostgreSQL ve Python işçisi", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", sorumluA = "", sorumluB = "";
  const sema = `t_stu_${Date.now().toString(36)}`;
  const isci = new PythonIsci();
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
  const sonuc = (j: any) => j?.sonuc ?? j;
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
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("stu.goruntule", "GORUNTULEYICI", [fA]);
    sorumluA = await kullanici("stu.sorumluA", "BORDRO_SORUMLUSU", [fA]);
    sorumluB = await kullanici("stu.sorumluB", "BORDRO_SORUMLUSU", [fB]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await isci.durdur(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("her studyo:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("studyo:")).sort()).toEqual(["studyo:ac", "studyo:kaydet"]);
  });

  let id = 0;
  it("kaynak Word şablonuna çevrilip kaydedilir; listede 'stüdyo' işaretli, kaynak geri açılır", async () => {
    const o = await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "Çalışma belgesi", tur: "DİĞER", kaynak: KAYNAK });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    id = sonuc(o.json).id;
    expect(sonuc(o.json).degiskenler.sort()).toEqual(["firma", "personel"]);
    expect(sonuc(o.json).bilinmeyen).toEqual([]);
    const liste = sonuc((await rpc(sorumluA, "sablon:liste", fA)).json) as Array<{ id: number; studyo: boolean }>;
    expect(liste.find((x) => x.id === id)?.studyo).toBe(true);
    const ac = sonuc((await rpc(sorumluA, "studyo:ac", id)).json);
    expect(ac.kaynak).toEqual(KAYNAK);
    const [r] = await sql("SELECT octet_length(icerik)::int AS n, left(encode(icerik,'hex'),8) AS ba FROM belge_sablonu WHERE id=$1", [id]);
    expect(r.n).toBeGreaterThan(2000);
    expect(r.ba).toBe("504b0304");                       // geçerli .docx (zip)
    expect(sonuc((await rpc(sorumluA, "sablon:alanlar", id)).json).hata).toBeNull();
  });

  it("aynı şablonu yeniden kaydetmek günceller (yeni kayıt açmaz) ve bilinmeyen alanı uyarır", async () => {
    const k2 = { type: "doc", content: [{ type: "paragraph", content: [alan("personel.ad"), alan("uydurma.alan")] }] };
    const o = await rpc(admin, "studyo:kaydet", { id, firmaId: fA, ad: "Çalışma belgesi v2", tur: "İZİN FORMU", kaynak: k2 });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    expect(sonuc(o.json).id).toBe(id);
    expect(sonuc(o.json).bilinmeyen).toEqual(["uydurma"]);
    expect((await sql("SELECT count(*)::int AS n FROM belge_sablonu WHERE ad LIKE 'Çalışma belgesi%'"))[0].n).toBe(1);
  });

  it("yetki: şablon yazma izni olmayan kaydedemez ama açar; başka firmanın kullanıcısı açamaz", async () => {
    expect((await rpc(sorumluA, "studyo:kaydet", { firmaId: fA, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(goruntuleyici, "studyo:ac", id)).durum).toBe(200);
    expect((await rpc(sorumluB, "studyo:kaydet", { firmaId: fA, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(sorumluB, "studyo:kaydet", { id, firmaId: fB, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(sorumluB, "studyo:ac", id)).durum).toBe(403);
  });

  it("geçersiz girdiler reddedilir (alan adı enjeksiyonu, bozuk belge)", async () => {
    const kotu = { type: "doc", content: [{ type: "paragraph", content: [alan("x }} {% import os")] }] };
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "DİĞER", kaynak: kotu })).durum).toBe(422);
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "DİĞER", kaynak: { type: "x" } })).durum).toBe(422);
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "YOK", kaynak: KAYNAK })).durum).toBe(422);
    expect((await sql("SELECT count(*)::int AS n FROM belge_sablonu WHERE ad = 'kötü'"))[0].n).toBe(0);
  });

  it("kaynağı olmayan (Word) şablonda ac kaynak: null döner", async () => {
    await sql("UPDATE belge_sablonu SET studyo_kaynak = NULL WHERE id=$1", [id]);
    expect(sonuc((await rpc(sorumluA, "studyo:ac", id)).json).kaynak).toBeNull();
  });
});
