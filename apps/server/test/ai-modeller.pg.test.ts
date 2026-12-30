/** AI > Modeller: bağlantı kaydı, anahtarın gizliliği, model seçimi, ChatGPT üyeliğinin sahibi. Model servisi yerelde sahtedir. */
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AjanIstegi, ChatgptUyeligi } from "@bordro/ai";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 }, PAROLA = "Sifre-Deneme-4471", ANAHTAR = "sahte-anahtar-9137";

/** Ollama gibi davranan servis: araç ister, sonucu yanıta yazar. */
let baglam = 4096, aracsiz = false, gelenler: Array<{ yol: string; yetki: string | undefined; govde: any }> = [];
const yerelServis = (): Server => createServer(async (q, r) => {
  let g = ""; for await (const p of q) g += p;
  const govde = g ? JSON.parse(g) : null;
  gelenler.push({ yol: q.url!, yetki: q.headers.authorization, govde });
  const json = (o: object) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(o)); };
  if (q.url === "/api/ps") return json({ models: [{ name: "gemma4:12b", context_length: baglam }] });
  if (q.url === "/v1/models") return json({ object: "list", data: [{ id: "gemma4:12b" }, { id: "nomic-embed-text" }] });
  const sonuc = govde.messages.findLast((m: any) => m.role === "tool")?.content;
  const delta = sonuc || aracsiz ? { content: `Sözcük: ${sonuc ?? "bilmiyorum"}` } : { tool_calls: [{ index: 0, id: "x", function: { name: govde.tools[0].function.name, arguments: "{}" } }] };
  r.writeHead(200, { "content-type": "text/event-stream" });
  r.end([{ choices: [{ index: 0, delta }] }, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }].map((x) => `data: ${JSON.stringify(x)}\n\n`).join("") + "data: [DONE]\n\n");
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("AI > Modeller", () => {
  const sema = `t_aim_${Date.now().toString(36)}`, klasor = mkdtempSync(join(tmpdir(), "tt-aim-")), eskiDosya = process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
  const istekler: AjanIstegi[] = [];
  const chatgpt = {
    girisVar: false, sonGirisHatasi: null, durum: async () => ({ bagli: chatgpt.girisVar, eposta: null, plan: "plus" }),
    girisBaslat: async () => { chatgpt.girisVar = true; return { adres: "https://ornek.test/device", kod: "ABCD-1234" }; }, cikis: async () => { chatgpt.girisVar = false; },
    modeller: async () => [{ id: "gpt-6.2-sol", ad: "GPT-6.2 Sol" }], kapat() {},
    ajan: (model: string) => ({ calistir: async (i: AjanIstegi) => { istekler.push(i); i.metin("gpt yanıtı"); return { mesajlar: [{ role: "assistant" as const, content: [{ type: "text", text: "gpt yanıtı" }] }], durma: "bitti" as const, model, kullanim: { girdi: 1, cikti: 1, onbellek: 0 } }; } }),
  };
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban = "", admin = "", kisi = "", servis: Server, adres = "", id = 0;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, b?: string, govde?: unknown): Promise<{ durum: number; json: any }> {
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { ...(govde === undefined ? {} : { "content-type": "application/json" }), ...(b ? { authorization: `Bearer ${b}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: r.headers.get("content-type")?.includes("ndjson") ? m.trim().split("\n").map((s) => JSON.parse(s)) : m ? JSON.parse(m) : null };
  }
  const gir = async (ad: string, ilk: string) => {
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: ilk });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
  };
  beforeAll(async () => {
    process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(klasor, "anahtar");
    servis = yerelServis();
    await new Promise<void>((c) => servis.listen(0, "127.0.0.1", c));
    adres = `http://127.0.0.1:${(servis.address() as AddressInfo).port}`;
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, ai: null, chatgpt: chatgpt as unknown as ChatgptUyeligi });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await gir("admin", (await ilkYoneticiOlustur(havuz, AYAR))!.parola);
    const firma = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0]!.id);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "ai.kisi", adSoyad: "Personel A", rol: "FIRMA_GORUNTULEYICI", firmalar: [firma], tumFirmalar: false });
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT grup_id, 'ai.kullan', 'ver' FROM rol_grup WHERE rol_kod = 'FIRMA_GORUNTULEYICI' ON CONFLICT DO NOTHING");
    kisi = await gir("ai.kisi", o.json.geciciParola);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    servis?.closeAllConnections(); servis?.close(); rmSync(klasor, { recursive: true, force: true });
    if (eskiDosya === undefined) delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI; else process.env.TT_KAYNAK_ANAHTAR_DOSYASI = eskiDosya;
  });

  it("ekran ayrı izin ister", async () => {
    for (const [y, yol] of [["GET", "/api/ai/baglantilar"], ["POST", "/api/ai/baglantilar"], ["POST", "/api/ai/modeller"], ["GET", "/api/ai/chatgpt"], ["POST", "/api/ai/chatgpt"]] as const) {
      expect((await http(y, yol, kisi, y === "POST" ? {} : undefined)).durum).toBe(403);
    }
    expect((await http("GET", "/api/ai/durum", admin)).json).toMatchObject({ hazir: false, modeller: [] });
  });

  it("bağlantı eklenir; anahtar şifreli saklanır, hiçbir yanıtta ve denetim izinde görünmez", async () => {
    expect((await http("POST", "/api/ai/modeller", admin, { tur: "yerel", adres, anahtar: ANAHTAR })).json).toEqual({ modeller: ["gemma4:12b"] });
    const e = await http("POST", "/api/ai/baglantilar", admin, { tur: "yerel", ad: "Yerel", adres, anahtar: ANAHTAR, modeller: ["gemma4:12b"] });
    expect(e.durum).toBe(201); id = e.json.id;
    const l = await http("GET", "/api/ai/baglantilar", admin);
    expect(l.json).toMatchObject({ sahibi: true, uyelikSahibi: "admin", dosyadaki: null, liste: [{ id, tur: "yerel", ad: "Yerel", adres: `${adres}/v1`, modeller: ["gemma4:12b"], etkin: true, anahtarVar: true }] });
    const saklanan = JSON.stringify([l.json, await sql("SELECT * FROM ai_baglanti"), await sql("SELECT * FROM denetim_izi WHERE tablo = 'ai_baglanti'")]);
    expect(saklanan).not.toContain(ANAHTAR); expect(saklanan).toContain("v1:");
    expect(DB_DISLANAN).toContain("ai_baglanti");
  });

  it("geçersiz bilgi kaydedilmez", async () => {
    const dene = (g: object) => http("POST", "/api/ai/baglantilar", admin, { tur: "yerel", ad: "X", adres, modeller: ["a"], ...g }).then((r) => r.durum);
    expect(await Promise.all([dene({ adres: "file:///etc/passwd" }), dene({ adres: "http://a:b@ornek.test" }), dene({ adres: null }), dene({ modeller: [] }), dene({ ad: " " }), dene({ tur: "openai" }), dene({ tur: "claude", anahtar: "a b" })])).toEqual(Array(7).fill(422));
  });

  it("kayıtlı anahtar başka adrese gitmez; anahtar yazmadan yapılan düzenleme onu korur", async () => {
    const govde = { tur: "yerel", ad: "Yerel model", adres, modeller: ["gemma4:12b"], etkin: true };
    expect((await http("PUT", `/api/ai/baglantilar/${id}`, admin, { ...govde, adres: "http://ornek.test:1" })).json.hata).toBe("anahtar-gerekli");
    expect((await http("POST", "/api/ai/modeller", admin, { id, tur: "yerel", adres: "http://ornek.test:1" })).json.hata).toBe("anahtar-gerekli");
    expect((await http("PUT", `/api/ai/baglantilar/${id}`, admin, govde)).durum).toBe(200);
    gelenler = [];
    expect((await http("POST", "/api/ai/modeller", admin, { id, tur: "yerel", adres })).durum).toBe(200);
    expect(gelenler[0]!.yetki).toBe(`Bearer ${ANAHTAR}`);
  });

  it("deneme araç kullanımını ve okuma penceresini gerçekten sınar", async () => {
    const dene = () => http("POST", `/api/ai/baglantilar/${id}/dene`, admin, { model: "gemma4:12b" });
    expect((await dene()).json).toMatchObject({ uygun: false, uyarilar: [expect.stringContaining("OLLAMA_CONTEXT_LENGTH")] });
    baglam = 65536;
    expect((await dene()).json).toMatchObject({ uygun: true, uyarilar: [] });
    aracsiz = true;
    expect((await dene()).json).toMatchObject({ uygun: false, uyarilar: [expect.stringContaining("aracı çağırmadı")] });
    aracsiz = false;
  });

  it("seçilen model yanıtlar; bilinmeyen model başka modele düşmez", async () => {
    const d = await http("GET", "/api/ai/durum", kisi);
    expect(d.json).toMatchObject({ hazir: true, model: "gemma4:12b", modeller: [{ id: `${id}:gemma4:12b`, ad: "gemma4:12b", servis: "Yerel model", ajan: false, yalnizAjan: false, uyelikle: false }] });
    gelenler = [];
    const y = await http("POST", "/api/ai/sohbet", kisi, { metin: "soru 10000000146", model: `${id}:gemma4:12b` });
    expect(y.json.at(-1)).toEqual({ t: "bitti", durma: "bitti" });
    // Adres sunucunun kendisi: kısa düzen (birkaç araç, düşünmesiz, kısa yanıt).
    expect(d.json.modeller[0].hafif).toBe(true);
    expect(gelenler[0]!.govde).toMatchObject({ reasoning_effort: "none", max_tokens: expect.any(Number) });
    expect(gelenler[0]!.govde.tools.length).toBeLessThanOrEqual(5);
    expect(JSON.stringify(gelenler[0]!.govde).length).toBeLessThan(9_000);
    expect(JSON.stringify(gelenler)).not.toContain("10000000146");
    expect((await http("POST", "/api/ai/sohbet", kisi, { metin: "x", model: "99:yok" })).json.hata).toBe("model-yok");
    expect((await http("POST", "/api/ai/sohbet", kisi, { metin: "x", bicim: "ajan" })).json.hata).toBe("ajan-yok");
  });

  it("agent küçük modelle çalışır: verilen iş aracı kısa listede kalır; yazıyla kurma başka model ister", async () => {
    gelenler = [];
    const secili = ["bordro_ayi", "personel_ara", "izin_kayitlari", "avans_kayitlari", "mesai_ayi", "puantaj_tablosu", "prim_ayi", "multinet", "taseron", "hukuk", "finans_odemeleri", "gorev_ac"];
    const agent = { ad: "Kısa agent", aciklama: "Dener", yonerge: "Puantajı denetle", araclar: { yeni: false, liste: secili }, skiller: { yeni: false, liste: [] }, model: `${id}:gemma4:12b`, bicim: "hizli", serbestlik: "yap", enCokAdim: 20, herkes: false, takvim: null, gorev: "", acik: false };
    const b = await http("POST", "/api/ai/agentlar/dene", admin, { agent, gorev: "Dünkü puantaja bak ve görev aç" });
    expect(b.durum, JSON.stringify(b.json)).toBe(202);
    await expect.poll(async () => (await http("GET", `/api/ai/calismalar/${b.json.calismaId}`, admin)).json.durum, { timeout: 10_000 }).toBe("BİTTİ");
    const adlar = gelenler[0]!.govde.tools.map((t: any) => t.function.name);
    expect(adlar).toEqual(expect.arrayContaining(["puantaj_tablosu", "gorev_ac"]));
    expect(gelenler[0]!.govde.reasoning_effort).toBe("none");
    expect((await http("POST", "/api/ai/taslak", admin, { tur: "skill", istek: "bir şey", model: `${id}:gemma4:12b` })).json.hata).toBe("model-kucuk");
  });

  it("ChatGPT üyeliğini yalnız sahibi bağlar, görür ve kullanır; sohbet ortasında model değişir", async () => {
    expect((await http("POST", "/api/ai/chatgpt", admin)).json).toEqual({ adres: "https://ornek.test/device", kod: "ABCD-1234" });
    const kimlikler = async (b: string) => (await http("GET", "/api/ai/durum", b)).json.modeller.map((m: any) => m.id);
    expect(await kimlikler(admin)).toEqual(["chatgpt:gpt-6.2-sol", `${id}:gemma4:12b`]);
    expect(await kimlikler(kisi)).toEqual([`${id}:gemma4:12b`]);
    expect((await http("POST", "/api/ai/sohbet", kisi, { metin: "x", model: "chatgpt:gpt-6.2-sol" })).durum).toBe(422);
    const sohbetId = (await http("POST", "/api/ai/sohbet", admin, { metin: "bir", model: `${id}:gemma4:12b` })).json[0].id;
    const y = await http("POST", "/api/ai/sohbet", admin, { metin: "iki", sohbetId, model: "chatgpt:gpt-6.2-sol" });
    expect(y.json).toContainEqual({ t: "metin", p: "gpt yanıtı" });
    expect(istekler[0]!.onceki.map((m) => m.metin)[0]).toBe("bir");
    await http("POST", "/api/ai/sohbet", admin, { metin: "üç", sohbetId, model: `${id}:gemma4:12b` });
    expect(JSON.stringify(gelenler.at(-1)!.govde.messages)).toContain("gpt yanıtı");
    expect((await sql("SELECT model FROM ai_kayit WHERE sohbet_id = $1 ORDER BY id", [sohbetId])).map((r) => r.model)).toEqual(["gemma4:12b", "gpt-6.2-sol", "gemma4:12b"]);
    // Yönetim izni olan başka hesap da üyeliğe dokunamaz.
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT grup_id, 'ai.yonet', 'ver' FROM rol_grup WHERE rol_kod = 'FIRMA_GORUNTULEYICI' ON CONFLICT DO NOTHING");
    expect((await http("GET", "/api/ai/baglantilar", kisi)).json.sahibi).toBe(false);
    for (const m of ["GET", "POST", "DELETE"]) expect((await http(m, "/api/ai/chatgpt", kisi)).json.hata).toBe("uyelik-sahibi-degil");
    expect((await http("DELETE", "/api/ai/chatgpt", admin)).durum).toBe(200);
    expect(await kimlikler(admin)).toEqual([`${id}:gemma4:12b`]);
  });

  it("kapatılan bağlantı listeden düşer, silinen gider", async () => {
    await http("PUT", `/api/ai/baglantilar/${id}`, admin, { tur: "yerel", ad: "Yerel", adres, modeller: ["gemma4:12b"], etkin: false });
    expect((await http("GET", "/api/ai/durum", admin)).json.hazir).toBe(false);
    expect((await http("DELETE", `/api/ai/baglantilar/${id}`, admin)).durum).toBe(200);
    expect(await sql("SELECT 1 FROM ai_baglanti")).toEqual([]);
  });
});
