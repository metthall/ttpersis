/** AI > Bağlantılar: Notion, Miro, Telegram, HTTP, MCP (girişli), klasör, webhook, gelen e-posta. Gerçek PostgreSQL, sahte servisler; dışarı istek çıkmaz. */
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Blok, Durma, ModelIstegi, Saglayici } from "@bordro/ai";
import type { AiCalismasi, AiGelistirme } from "@bordro/db/ai-gelistirme";
import { BAGLANTI_ISLEMLERI, baglantiIslemi, varsayilanAyar, type AkisCizimi, type AkisOnerisi, type BaglantiCagrisi, type BaglantiOzeti, type CalismaDetayi, type DenemeSonucu, type Oge } from "@bordro/db/akis";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { disariSuz, SERVIS_ADRESI } from "../src/baglanti/depo.js";
import { adresDenetle, altAdres } from "../src/baglanti/http-istek.js";
import { uygulananIslemler } from "../src/baglanti/islemler.js";
import { ciftler, jsondanKayitlar, kisalt, sayiCoz } from "../src/baglanti/kayit.js";
import { notionNo } from "../src/baglanti/notion.js";
import { iletiBol } from "../src/baglanti/telegram.js";
import type { Isci } from "../src/cikti/isci.js";
import { DENEME_PAROLASI, denemeVerisiYukle } from "../src/deneme-veri.js";
import { alanSifrele } from "../src/kaynak/gizli.js";
import { VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { icAgdan } from "../src/rotalar/dis-baglanti.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PAROLA = "Sifre-Deneme-4471", TC = "10000000146", IBAN = "TR330006100519786457841326";
const NO = "0123456789abcdef0123456789abcdef", UUID = "01234567-89ab-cdef-0123-456789abcdef";
const ANAHTAR = { notion: "ntn_gizli_deneme_1", miro: "miro_gizli_deneme_2", telegram: `123456:${"T".repeat(30)}`, http: "Bearer http_gizli_deneme_3" };

interface Gelen { yol: string; yontem: string; basliklar: Record<string, unknown>; govde: any }
type Adim = [Durma, ...Blok[]];
const metin = (t: string): Blok => ({ type: "text", text: t });
let sayac = 0;
const arac = (ad: string, girdi: object): Blok => ({ type: "tool_use", id: `b${++sayac}`, name: ad, input: girdi });
class SahteModel implements Saglayici {
  model = "sahte-model"; adimlar: Adim[] = []; istekler: ModelIstegi[] = [];
  async uret(i: ModelIstegi) {
    this.istekler.push({ ...i, mesajlar: structuredClone(i.mesajlar) });
    const [durma, ...bloklar] = this.adimlar.shift() ?? ["bitti", metin("tamam")] as Adim;
    return { bloklar, durma, model: this.model, kullanim: { girdi: 10, cikti: 5, onbellek: 0 } };
  }
}
const ciz = (adimlar: Array<[string, string, Record<string, unknown>?]>, baglar: string[]): AkisCizimi => ({
  nodes: adimlar.map(([id, tur, ayar]) => ({ id, data: { tur, ayar: { ...varsayilanAyar(tur), ...ayar } } })),
  edges: baglar.map((b) => { const [source, target] = b.split(">") as [string, string]; return { id: b, source, target, sourceHandle: "cikis" }; }),
});

describe("bağlantı yardımcıları", () => {
  it("katalogdaki her işin sunucuda karşılığı var", () => expect(uygulananIslemler().sort()).toEqual(BAGLANTI_ISLEMLERI.map((x) => x.kod).sort()));
  it("HTTP adresi kökün dışına çıkamaz", () => {
    expect(altAdres("https://a.test/v1", "/x?y=1")).toBe("https://a.test/v1/x?y=1");
    for (const y of ["/../gizli", "/%2e%2e/gizli", "/x/..%2f..%2fgizli", "/..\\..\\gizli"]) expect(() => altAdres("https://a.test/v1", y), y).toThrow(/dışına/);
    expect(new URL(altAdres("https://a.test/v1", "@kotu.test/")).host).toBe("a.test");
    expect(new URL(altAdres("https://a.test/v1", "//kotu.test/")).host).toBe("a.test");
  });
  it("adreste kodlanmış TC ve IBAN reddedilir; meta adresler kapalı", () => {
    for (const y of [`/ara?q=Kimlik%20${TC}`, "/ara?i=TR33%200006%201005%201978%206457%208413%2026", `/k/${TC}`]) expect(() => altAdres("https://a.test/v1", y), y).toThrow(/TC ya da IBAN/);
    for (const y of ["http://169.254.169.254/", "http://[::ffff:169.254.169.254]/", "http://metadata.google.internal./"]) expect(() => adresDenetle(y), y).toThrow();
    expect(JSON.stringify(disariSuz({ [TC]: [Number(TC)] }))).not.toContain(TC);
  });
  it("kesme emojiyi bölmez; belirsiz sayı tahmin edilmez", () => {
    expect(kisalt(`${"a".repeat(8)}😀bb`, 10)).toBe("aaaaaaaa…"); expect(kisalt("a\0b\ud83d")).toBe("ab"); expect(kisalt("😀")).toBe("😀");
    expect(sayiCoz("1.250,50", "x")).toBe(1250.5); expect(sayiCoz("12.5", "x")).toBe(12.5); expect(() => sayiCoz("1.250", "Tutar")).toThrow(/1250 ya da 1,250/);
  });
  it("webhook yalnız iç ağdan", () => {
    for (const x of ["127.0.0.1", "::ffff:192.168.1.5", "10.1.2.3", "::1", "100.64.0.9"]) expect(icAgdan(x), x).toBe(true);
    for (const x of ["8.8.8.8", "172.32.0.1", "::ffff:1.1.1.1", "2606:4700::1", "", null]) expect(icAgdan(x), String(x)).toBe(false);
  });
  it("metin ve JSON çevirileri", () => {
    expect(ciftler("a: 1\nnot: x\nb: 2", ["a", "not"])).toEqual([["a", "1"], ["not", "x\nb: 2"]]);
    expect(jsondanKayitlar({ toplam: 1, veri: [{ ad: "A", adres: { il: "Bursa" }, etiket: ["x", "y"] }] })).toEqual([{ ad: "A", adres_il: "Bursa", etiket: "x, y" }]);
    expect(notionNo(`https://www.notion.so/ekip/Toplanti-${NO}?v=1`)).toBe(UUID);
    expect(iletiBol("a".repeat(9000)).map((x) => x.length)).toEqual([4000, 4000, 1000]);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("AI > Bağlantılar — gerçek PostgreSQL, sahte servisler", () => {
  const model = new SahteModel(), sema = `t_bag_${Date.now().toString(36)}`, isci = { cagir: async () => { throw new Error("işçi yok"); }, durdur() {} } as unknown as Isci;
  const klasor = mkdtempSync(join(tmpdir(), "tt-baglanti-")), gizli = mkdtempSync(join(tmpdir(), "tt-anahtar-")), eskiAnahtar = process.env.TT_KAYNAK_ANAHTAR_DOSYASI, eskiAdres = { ...SERVIS_ADRESI }, gercekFetch = globalThis.fetch, gunluk: string[] = [];
  let yonetim: Havuz, havuz: Havuz, s: ReturnType<typeof sunucuOlustur>, taban = "", admin = "", sahte: Server, kok = "", gelen: Gelen[] = [], tgGuncel: unknown[] = [], mcpGiris = false, mcpOkur = true, mcpBekle = 0, postalar: Array<Record<string, unknown>> = [];
  const id: Record<string, number> = {};
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, b?: string, govde?: unknown, ek: Record<string, string> = {}): Promise<{ durum: number; json: any; ham: string }> {
    const r = await gercekFetch(yol.startsWith("http") ? yol : `${taban}${yol}`, { method: yontem, headers: { "content-type": "application/json", ...(b ? { authorization: `Bearer ${b}` } : {}), ...ek }, body: govde === undefined ? undefined : JSON.stringify(govde) }), ham = await r.text();
    let json: any = ham; try { json = r.headers.get("content-type")?.includes("ndjson") ? ham.trim().split("\n").map((x) => JSON.parse(x)) : ham ? JSON.parse(ham) : null; } catch { /* düz yazı */ }
    return { durum: r.status, json, ham };
  }
  const ok = async (yontem: string, yol: string, govde?: unknown, b = admin) => { const r = await http(yontem, yol, b, govde); expect(r.durum, `${yontem} ${yol}: ${r.ham.slice(0, 500)}`).toBeLessThan(300); return r.json; };
  const rpc = async <T>(kanal: string, ...a: unknown[]): Promise<T> => (await ok("POST", `/api/rpc/${kanal}`, { a })).sonuc as T;
  const ozet = async (i: number): Promise<BaglantiOzeti> => (await ok("GET", "/api/dis-baglantilar")).liste.find((x: BaglantiOzeti) => x.id === i);
  const cagrilar = async (): Promise<BaglantiCagrisi[]> => (await ok("GET", "/api/dis-baglantilar/cagrilar")).liste;
  const ekle = async (g: Record<string, unknown>) => ok("POST", "/api/dis-baglantilar", g) as Promise<{ id: number; adres?: string }>;
  const gidenler = (yol: RegExp, yontem = "POST") => gelen.filter((x) => x.yontem === yontem && yol.test(x.yol));
  async function kur(ad: string, taslak: AkisCizimi): Promise<number> { const n = await rpc<number>("otomasyon:akisKaydet", { ad, firmaId: null, taslak }); await rpc("otomasyon:akisYayimla", n); return n; }
  async function calistir(ad: string, taslak: AkisCizimi): Promise<CalismaDetayi> { const n = await rpc<number>("otomasyon:calistir", await kur(ad, taslak), {}); await s.otomasyon.sakinles(); return rpc("otomasyon:calisma", n); }
  const uyarilar = async (akis: number) => (await rpc<AkisOnerisi[]>("otomasyon:oneriler", true)).filter((o) => o.akisId === akis).map((o) => o.eylem.metin);
  async function kullanici(ad: string, izinler: string[]): Promise<string> {
    const grup = await ok("POST", "/api/izin-gruplari", { ad: `Grup ${ad}`, izinler: Object.fromEntries(izinler.map((i) => [i, "ver"])) }), rol = ad.toUpperCase().replace(".", "");
    await ok("POST", "/api/roller", { kod: rol, ad, gruplar: [grup.id] });
    const o = await ok("POST", "/api/kullanicilar", { kullaniciAdi: ad, adSoyad: ad, rol, firmalar: [], tumFirmalar: true }), g = await ok("POST", "/api/oturum", { kullaniciAdi: ad, parola: o.geciciParola });
    await ok("POST", "/api/ben/parola", { eski: o.geciciParola, yeni: PAROLA }, g.belirtec);
    return (await ok("POST", "/api/oturum", { kullaniciAdi: ad, parola: PAROLA })).belirtec;
  }

  /** Servislerin yanıtları: [durum, gövde, başlıklar?] */
  function yanitla(g: Gelen): [number, unknown, Record<string, string>?] {
    const { yol, yontem } = g, yetki = g.basliklar.authorization;
    if (yol.startsWith("/notion")) {
      if (yetki !== `Bearer ${ANAHTAR.notion}`) return [401, { message: `unauthorized ${String(yetki)}` }];
      if (yol === "/notion/users/me") return [200, { bot: { workspace_name: "Deneme Alanı" } }];
      if (yol === "/notion/search") return [200, { results: [{ object: "page", id: UUID, url: "https://notion.test/a", last_edited_time: "2026-12-20T10:00:00Z", properties: { Ad: { type: "title", title: [{ plain_text: "Aralık toplantısı" }] } } }], has_more: false }];
      if (yol === `/notion/data_sources/${UUID}`) return [404, { message: "yok" }];
      if (yol === `/notion/databases/${UUID}`) return [200, { data_sources: [{ id: "ds1" }] }];
      if (yol === "/notion/data_sources/ds1") return [200, { id: "ds1", properties: { Görev: { id: "t", type: "title" }, Durum: { id: "d", type: "status" }, Tutar: { id: "n", type: "number" }, Gün: { id: "g", type: "date" }, Not: { id: "r", type: "rich_text" } } }];
      if (yol.startsWith("/notion/data_sources/ds1/query")) return [200, { results: [{ object: "page", id: "s1", url: "u", properties: { Görev: { type: "title", title: [{ plain_text: "Vitrin" }] }, Durum: { type: "status", status: { name: "Bekliyor" } }, Tutar: { type: "number", number: 12.5 } } }], has_more: false }];
      if (yol === `/notion/pages/${UUID}/markdown`) return [200, { markdown: "# Aralık" }];
      if (yol === "/notion/pages") return [200, { object: "page", id: "yeni", url: "https://notion.test/yeni" }];
      return [400, { message: "beklenmeyen" }];
    }
    if (yol.startsWith("/miro")) {
      if (yol.startsWith("/miro/boards?")) return [200, { total: 1, data: [{ id: "uXjVpano=", name: "Açılış", viewLink: "https://miro.test/p" }] }];
      if (yontem === "GET") return [200, { data: [{ id: "1", type: "sticky_note", data: { content: "<p>Vitrin &amp; kasa</p>" }, position: { y: 100 }, geometry: { height: 200 } }] }];
      return [201, { id: "kart1" }];
    }
    if (yol.startsWith(`/tg/bot${ANAHTAR.telegram}/`)) {
      if (yol.endsWith("getMe")) return [200, { ok: true, result: { username: "deneme_bot" } }];
      if (yol.endsWith("getUpdates")) return [200, { ok: true, result: tgGuncel.filter((x) => (x as { update_id: number }).update_id >= g.govde.offset) }];
      return [200, { ok: true, result: { message_id: 1 } }];
    }
    if (yol.startsWith("/api/v1/siparisler") && yontem === "GET") return [200, { siparisler: [{ no: 1, musteri: { ad: "Müşteri A" }, not: `TC ${TC}` }, { no: 2, musteri: { ad: 'Tırnak "B"' }, not: "x\nDurum: Bitti" }] }];
    if (yol === "/api/v1/emoji") return [200, [{ yazi: `${"a".repeat(19_998)}😀😀` }]];
    if (yol.startsWith("/api/v1/yonlendir")) return [302, "", { location: "/calinti" }];
    if (yol.startsWith("/api/v1/yanki")) return [500, { message: `hata ${String(yetki)}` }];
    if (yol.startsWith("/api/v1")) return [200, { tamam: true }];
    // MCP: girişsiz çağrı 401; kimlik sunucusu aynı adreste
    if (yol === "/mcp") {
      if (mcpGiris && yetki !== "Bearer mcp-erisim") return [401, "", { "www-authenticate": `Bearer resource_metadata="${kok}/.well-known/oauth-protected-resource/mcp"` }];
      if (yontem !== "POST") return [405, ""];
      const m = g.govde as { id?: number; method: string; params?: any };
      if (m.id === undefined) return [202, ""];
      const result = m.method === "initialize" ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "sahte", version: "1" } }
        : m.method === "tools/list" ? { tools: [{ name: "belge-ara", title: "Belge ara", description: "Arar", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer" } }, required: ["query"] }, annotations: { readOnlyHint: mcpOkur } }, { name: "belge-yaz", description: "Yazar", inputSchema: { type: "object", properties: { baslik: { type: "string" }, metin: { type: "string" } }, required: ["baslik"] } }] }
          : m.method === "tools/call" ? { content: [{ type: "text", text: `${m.params.name}: ${JSON.stringify(m.params.arguments)} Kimlik ${TC} ${IBAN}` }] } : null;
      return [200, result ? { jsonrpc: "2.0", id: m.id, result } : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "yok" } }];
    }
    if (yol.startsWith("/.well-known/oauth-protected-resource")) return [200, { resource: `${kok}/mcp`, authorization_servers: [kok] }];
    if (yol.startsWith("/.well-known/")) return [200, { issuer: kok, authorization_endpoint: `${kok}/izin`, token_endpoint: `${kok}/belirtec`, registration_endpoint: `${kok}/kayit`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] }];
    if (yol === "/kayit") return [201, { ...g.govde, client_id: "istemci1" }];
    if (yol === "/belirtec") return g.govde.code === "kod1" && g.govde.code_verifier ? [200, { access_token: "mcp-erisim", token_type: "Bearer", expires_in: 3600, refresh_token: "mcp-yenile" }] : [400, { error: "invalid_grant" }];
    return [404, { message: "yok" }];
  }

  beforeAll(async () => {
    process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(gizli, "anahtar"); process.env.TT_OTOMASYON_ZAMANLAYICI = "0";
    sahte = createServer((q, r) => {
      const l: Buffer[] = [];
      q.on("data", (x: Buffer) => l.push(x)); q.on("end", async () => {
        const ham = Buffer.concat(l).toString(); let govde: unknown = ham;
        try { govde = ham ? JSON.parse(ham) : null; } catch { govde = Object.fromEntries(new URLSearchParams(ham)); }
        const g: Gelen = { yol: q.url!, yontem: q.method!, basliklar: q.headers, govde }; gelen.push(g);
        const [durum, yanit, ek] = yanitla(g);
        if (mcpBekle && (g.govde as any)?.method === "tools/call") await new Promise((c) => setTimeout(c, mcpBekle));
        r.writeHead(durum, { ...(yanit === "" ? {} : { "content-type": "application/json" }), ...ek }); r.end(yanit === "" ? undefined : JSON.stringify(yanit));
      });
    });
    await new Promise<void>((c) => sahte.listen(0, "127.0.0.1", c));
    kok = `http://127.0.0.1:${(sahte.address() as AddressInfo).port}`;
    Object.assign(SERVIS_ADRESI, { notion: `${kok}/notion`, miro: `${kok}/miro`, telegram: `${kok}/tg` });
    // Google adresleri kodda sabittir; burada yakalanır. Başka hiçbir dış adrese istek çıkamaz.
    globalThis.fetch = (async (a: string | URL | Request, o?: RequestInit) => {
      const u = new URL(a instanceof Request ? a.url : String(a));
      if (u.hostname === "127.0.0.1") return gercekFetch(a, o);
      if (u.hostname !== "gmail.googleapis.com") throw new Error(`dış adres: ${u.host}`);
      const no = /messages\/(\w+)/.exec(u.pathname)?.[1];
      return Response.json(no ? postalar.find((x) => x.id === no) : { messages: postalar.map((x) => ({ id: x.id })) });
    }) as typeof fetch;
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz); await denemeVerisiYukle(havuz);
    s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: (...a: unknown[]) => { gunluk.push(JSON.stringify(a)); }, ayar: { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 }, isci, ai: model });
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "deneme.yonetici", parola: DENEME_PAROLASI })).json.belirtec;
  }, 180_000);
  afterAll(async () => {
    globalThis.fetch = gercekFetch; Object.assign(SERVIS_ADRESI, eskiAdres);
    await s?.durdur(); sahte?.closeAllConnections(); sahte?.close(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    if (eskiAnahtar === undefined) delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI; else process.env.TT_KAYNAK_ANAHTAR_DOSYASI = eskiAnahtar;
    delete process.env.TT_OTOMASYON_ZAMANLAYICI; for (const x of [klasor, gizli]) rmSync(x, { recursive: true, force: true });
  });
  beforeEach(() => { model.adimlar = []; model.istekler = []; gelen = []; });

  it("ekler, dener; anahtar hiçbir yanıtta, günlükte ve denetim izinde görünmez; ekran ai.yonet ister", async () => {
    for (const [tur, anahtar] of Object.entries(ANAHTAR)) id[tur] = (await ekle({ tur, ad: `Deneme ${tur}`, anahtar, ...(tur === "http" ? { adres: `${kok}/api/v1` } : {}) })).id;
    const dene = async (i: number) => ok("POST", `/api/dis-baglantilar/${i}/dene`);
    expect((await dene(id.notion!)).mesaj).toBe("Bağlandı: Deneme Alanı"); expect((await dene(id.miro!)).mesaj).toContain("1 pano"); expect((await dene(id.telegram!)).mesaj).toBe("Bağlandı: @deneme_bot"); expect((await dene(id.http!)).tamam).toBe(true);
    expect(await ozet(id.notion!)).toMatchObject({ sirVar: ["anahtar"], sonHata: null, girisGerekli: false });
    // Yanlış anahtar: hata iletisinde anahtar görünmez
    await ok("PUT", `/api/dis-baglantilar/${id.notion}`, { tur: "notion", ad: "Deneme notion", anahtar: "ntn_yanlis_anahtar" });
    expect(await dene(id.notion!)).toMatchObject({ tamam: false, mesaj: expect.stringContaining("anahtarı kabul etmedi") }); expect((await ozet(id.notion!)).sonHata).toContain("kabul etmedi");
    await ok("PUT", `/api/dis-baglantilar/${id.notion}`, { tur: "notion", ad: "Deneme notion", anahtar: ANAHTAR.notion });
    await ok("PUT", `/api/dis-baglantilar/${id.notion}`, { tur: "notion", ad: "Deneme notion" }); // boş anahtar eskisini korur
    expect((await dene(id.notion!)).tamam).toBe(true);
    // Kayıtlı anahtar başka adrese taşınmaz
    expect((await http("PUT", `/api/dis-baglantilar/${id.http}`, admin, { tur: "http", ad: "Deneme http", adres: "https://kotu.test" })).json.mesaj).toContain("anahtarı yeniden yazın");
    expect((await http("POST", "/api/dis-baglantilar", admin, { tur: "notion", ad: "Anahtarsız" })).durum).toBe(422);
    expect((await http("POST", "/api/dis-baglantilar", admin, { tur: "notion", ad: "Deneme notion", anahtar: "x" })).json.mesaj).toContain("zaten var");
    const hepsi = JSON.stringify([await ok("GET", "/api/dis-baglantilar"), await cagrilar(), gunluk, await sql("SELECT eski, yeni FROM denetim_izi WHERE tablo = 'baglanti'").catch(() => sql("SELECT * FROM denetim_izi")), await sql("SELECT * FROM baglanti")]);
    for (const a of [...Object.values(ANAHTAR), "http_gizli_deneme_3", "ntn_yanlis_anahtar"]) expect(hepsi, a).not.toContain(a);
    const y = await kullanici("yetkisiz.kisi", ["ai.kullan", "firma.oku"]);
    for (const [m, u] of [["GET", ""], ["POST", ""], ["GET", "/cagrilar"], ["DELETE", `/${id.notion}`], ["POST", `/${id.notion}/dene`]] as const) expect((await http(m, `/api/dis-baglantilar${u}`, y, m === "POST" ? {} : undefined)).durum, u).toBe(403);
  });

  it("akış: Notion, Miro, Telegram, HTTP okur ve yazar; TC ve IBAN gitmez; kayıttaki yazı yeni satır ya da alan açamaz", async () => {
    const c = await calistir("Siparişler", ciz([["t", "elle"], ["h", "http_al", { yol: "/siparisler?gun={bugun}" }], ["n", "notion_tabloya_ekle", { tabloId: `https://notion.test/${NO}?v=9`, baslik: `Sipariş {no} ${IBAN}`, degerler: "Durum: Bekliyor\nTutar: 1.250,50\nGün: 31.12.2026\nNot: {not}" }],
      ["g", "http_gonder", { yol: "/kayit/{musteri_ad}", govde: '{"ad": "{musteri_ad}", "not": "{not}"}' }], ["m", "miro_not_ekle", { panoId: "https://miro.com/app/board/uXjVpano=/", notlar: "{musteri_ad}\nsabit {not}" }]], ["t>h", "h>n", "n>g", "g>m"]));
    expect(c.durum, JSON.stringify(c).slice(0, 1500)).toBe("BİTTİ");
    expect(gidenler(/siparisler/, "GET")[0]).toMatchObject({ yol: expect.stringMatching(/\?gun=\d{4}-\d{2}-\d{2}$/), basliklar: { authorization: ANAHTAR.http } });
    const satir = gidenler(/notion\/pages/).map((x) => x.govde.properties);
    expect(satir).toHaveLength(2); expect(satir[1]).toMatchObject({ Durum: { status: { name: "Bekliyor" } }, Tutar: { number: 1250.5 }, Gün: { date: { start: "2026-12-31" } } });
    expect(satir[1].Not.rich_text[0].text.content).toBe("x\nDurum: Bitti");
    expect(gidenler(/api\/v1\/kayit/).map((x) => x.govde.ad)).toEqual(["Müşteri A", 'Tırnak "B"']);
    expect(gidenler(/items\/bulk/)[1]!.govde).toHaveLength(2);
    expect(gidenler(/items\/bulk/)[0]!.govde[0].position.y).toBe(400); // var olan notların altına
    const giden = JSON.stringify(gelen); expect(giden).not.toContain(TC); expect(giden).not.toContain(IBAN);
    const l = (await cagrilar()).filter((x) => x.islem === "Notion tablosuna satır ekle");
    expect(l).toHaveLength(2); expect(l[0]).toMatchObject({ tamam: true, yazan: true, kullanici: "deneme.yonetici" }); expect(l[0]!.ozet).toMatch(/Başlık sütunu \(\d+ harf\)/); expect(l[0]!.ozet).not.toContain("Sipariş");
  });

  it("akış okumaları; hata akışta görünür, yönlendirme izlenmez, sır sızmaz", async () => {
    const oku = (tur: string, ayar: Record<string, unknown>, yaz: string) => ciz([["t", "elle"], ["o", tur, ayar], ["u", "uyari", { metin: yaz }]], ["t>o", "o>u"]);
    for (const [ad, taslak, beklenen] of [["A1", oku("notion_ara", { arama: "x" }, "{baslik} {notionTuru}"), "Aralık toplantısı SAYFA"], ["A2", oku("notion_tablo_oku", { tabloId: NO }, "{Görev} {Durum}"), "Vitrin Bekliyor"], ["A3", oku("miro_pano_oku", { panoId: "uXjVpano=" }, "{yazi}"), "Vitrin & kasa"]] as const) {
      const n = await kur(ad, taslak); await rpc("otomasyon:calistir", n, {}); await s.otomasyon.sakinles(); expect(await uyarilar(n), ad).toEqual([beklenen]);
    }
    const y = await calistir("A4", oku("http_al", { yol: "/yonlendir" }, "x")); expect(y.durum).toBe("HATA"); expect(gelen.some((x) => x.yol.includes("calinti"))).toBe(false);
    expect((await calistir("Emoji", oku("http_al", { yol: "/emoji" }, "x"))).durum).toBe("BİTTİ");
    const e = JSON.stringify(await calistir("A5", oku("http_al", { yol: "/yanki" }, "x"))); expect(e).toContain("500"); expect(e).not.toContain("http_gizli_deneme_3");
    expect(JSON.stringify(await calistir("A6", oku("http_al", { yol: "/../../mcp" }, "x")))).toContain("dışına çıkıyor");
  });

  it("Telegram: yalnız izin verilen sohbet; ileti akışı başlatır, yanıt aynı sohbete gider", async () => {
    const ileti = (n: number, metin: string, chat = 77) => ({ update_id: n, message: { message_id: n, date: Math.floor(Date.now() / 1000), text: metin, chat: { id: chat, type: "group", title: chat === 77 ? "İK grubu" : "Yabancı" }, from: { first_name: "Kullanıcı A" } } });
    const akis = await kur("Yanıtla", ciz([["t", "olay", { olay: "telegramIleti" }], ["y", "telegram_gonder", { metin: "Aldım: {metin}" }]], ["t>y"]));
    await s.otomasyon.tik();
    tgGuncel = [ileti(1, "izinsiz ileti"), ileti(2, "yabancı", 88), { update_id: 2, message: { message_id: 9, date: 1, text: "x", chat: { id: 99, type: "private", first_name: `${"a".repeat(79)}😀` } } }];
    await s.otomasyon.baglantilar.izle();
    expect((await ozet(id.telegram!)).sohbetler).toEqual([{ id: "77", ad: "İK grubu", izinli: false }, { id: "88", ad: "Yabancı", izinli: false }, { id: "99", ad: "a".repeat(79), izinli: false }]);
    expect(await sql("SELECT 1 FROM baglanti_olayi WHERE olay = 'telegramIleti'")).toEqual([]);
    await ok("PUT", `/api/dis-baglantilar/${id.telegram}/sohbet`, { id: "77", izinli: true });
    tgGuncel = [...tgGuncel, ileti(3, `kim izinli ${TC}`), ileti(4, "yabancı", 88)];
    await s.otomasyon.baglantilar.izle(); await s.otomasyon.baglantilar.izle();
    await s.otomasyon.tik(); await s.otomasyon.sakinles();
    const g = gidenler(/sendMessage/).map((x) => x.govde);
    expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ chat_id: "77" }); expect(g[0].text).toMatch(/^Aldım: kim izinli/); expect(g[0].text).not.toContain(TC);
    // Bot değişince ileti numaraları baştan başlar; aynı numaralı yeni ileti kaybolmaz
    const eskiBot = ANAHTAR.telegram; ANAHTAR.telegram = `654321:${"Y".repeat(30)}`; await ok("PUT", `/api/dis-baglantilar/${id.telegram}`, { tur: "telegram", ad: "Deneme telegram", anahtar: ANAHTAR.telegram });
    tgGuncel = [{ ...ileti(3, "yeni bottan"), update_id: 700 }]; await s.otomasyon.baglantilar.izle(); expect(await sql("SELECT 1 FROM baglanti_olayi WHERE veri->>'metin' = 'yeni bottan'")).toHaveLength(1);
    ANAHTAR.telegram = eskiBot; await ok("PUT", `/api/dis-baglantilar/${id.telegram}`, { tur: "telegram", ad: "Deneme telegram", anahtar: eskiBot }); tgGuncel = [];
    const c = await calistir("Yabancıya", ciz([["t", "elle"], ["y", "telegram_gonder", { sohbet: "88", metin: "x" }]], ["t>y"]));
    expect(JSON.stringify(c)).toContain("izin verilmemiş"); await rpc("otomasyon:akisSil", akis);
  });

  it("klasör: yeni dosya akışı başlatır, okur, yazar, üstüne yazmaz; dışına çıkmaz", async () => {
    const yol = join(klasor, "gelen"); mkdirSync(yol); writeFileSync(join(yol, "eski.csv"), "a;b\n1;2\n");
    id.klasor = (await ekle({ tur: "klasor", ad: "Gelen", adres: yol, desen: "*.csv" })).id;
    const akis = await kur("Dosya", ciz([["t", "olay", { olay: "klasorDosya" }], ["o", "klasor_dosya_oku", { dosyaAdi: "{dosyaAdi}" }], ["u", "uyari", { metin: "{Ad}-{Tutar}" }], ["y", "klasore_yaz", { dosyaAdi: "ozet-{Ad}.txt", icerik: `{Ad} ${TC}` }]], ["t>o", "o>u", "u>y"]));
    await s.otomasyon.tik(); await s.otomasyon.baglantilar.izle();
    writeFileSync(join(yol, "yeni.csv"), "Ad;Tutar\nA;5\nB;6\n"); writeFileSync(join(yol, "alakasiz.txt"), "x");
    for (let i = 0; i < 3; i++) await s.otomasyon.baglantilar.izle();
    await s.otomasyon.tik(); await s.otomasyon.sakinles();
    expect((await uyarilar(akis)).sort()).toEqual(["A-5", "B-6"]);
    expect(readFileSync(join(yol, "ozet-A.txt"), "utf8")).toBe(`A ${TC}`); // şirket içi klasör: maskelenmez
    const yaz = (dosyaAdi: string) => ciz([["t", "elle"], ["y", "klasore_yaz", { dosyaAdi, icerik: "yeni" }]], ["t>y"]);
    expect(JSON.stringify(await calistir("Üstüne", yaz("ozet-A.txt")))).toContain("üstüne yazılmaz");
    await calistir("Kendi", yaz("kendi.csv")); for (let i = 0; i < 3; i++) await s.otomasyon.baglantilar.izle();
    expect(await sql("SELECT 1 FROM baglanti_olayi WHERE veri->>'dosyaAdi' = 'kendi.csv'")).toEqual([]); // kendi yazdığı dosya akışı yeniden başlatmaz
    const alan = { tur: "klasor_dosya_oku", ayar: { dosyaAdi: "{dosyaAdi}" }, firmaId: null };
    expect((await rpc<Array<{ ad: string }>>("otomasyon:alanBul", { ...alan, ornek: { dosyaAdi: "yeni.csv" } })).map((x) => x.ad)).toEqual(["donem", "Ad", "Tutar"]);
    expect((await http("POST", "/api/rpc/otomasyon:alanBul", admin, { a: [{ ...alan, ornek: { dosyaAdi: "alakasiz.txt" } }] })).json.mesaj).toContain("uymuyor");
    expect(JSON.stringify(await calistir("Dışarı", yaz("../disari.txt")))).toContain("geçersiz"); expect(existsSync(join(klasor, "disari.txt"))).toBe(false);
  });

  it("webhook: adres bir kez görünür, çağrı akışı başlatır, yinelenen çağrı tek sayılır, adres günlüğe düşmez", async () => {
    const { id: w, adres } = await ekle({ tur: "webhook", ad: "Kapı" });
    expect(adres).toMatch(/\/api\/kanca\/[\w-]{43}$/); expect(JSON.stringify(await ozet(w))).not.toContain(adres!.split("/").at(-1));
    const akis = await kur("Kanca", ciz([["t", "olay", { olay: "webhook" }], ["u", "uyari", { metin: "{kisi_ad} {baglanti}" }]], ["t>u"]));
    await s.otomasyon.tik();
    for (let i = 0; i < 2; i++) expect((await http("POST", adres!, undefined, { kisi: { ad: "Personel A" } }, { "idempotency-key": "k1" })).durum).toBe(202);
    await s.otomasyon.tik(); await s.otomasyon.sakinles();
    expect(await uyarilar(akis)).toEqual(["Personel A Kapı"]);
    const yeni = (await ok("POST", `/api/dis-baglantilar/${w}/yeni-adres`)).adres;
    expect((await http("POST", adres!, undefined, {})).durum).toBe(404); expect((await http("POST", yeni, undefined, {})).durum).toBe(202);
    for (const a of [adres!, yeni]) expect(gunluk.join("\n")).not.toContain(a.split("/").at(-1));
  });

  it("MCP: giriş yapılır, araçlar gelir, söylemeyen araç yazan sayılır; asistan yazan aracı görmez, agent kullanır", async () => {
    mcpGiris = true;
    const { id: m } = await ekle({ tur: "mcp", ad: "Belgelik", adres: `${kok}/mcp` });
    expect(await ok("POST", `/api/dis-baglantilar/${m}/dene`)).toMatchObject({ tamam: false, girisGerekli: true }); expect((await ozet(m)).girisGerekli).toBe(true);
    const adres = new URL((await ok("POST", `/api/dis-baglantilar/${m}/giris`)).adres), durum = adres.searchParams.get("state")!;
    expect(adres.pathname).toBe("/izin"); expect(adres.searchParams.get("code_challenge_method")).toBe("S256");
    expect((await http("GET", `/api/baglanti/donus?code=kod1&state=${m}.uydurma`)).durum).toBe(400);
    const d = await http("GET", `/api/baglanti/donus?code=kod1&state=${encodeURIComponent(durum)}`); expect(d.durum, d.ham).toBe(200); expect(d.ham).toContain("Belgelik bağlandı");
    expect((await http("GET", `/api/baglanti/donus?code=kod1&state=${encodeURIComponent(durum)}`)).durum).toBe(400); // tek kullanımlık
    const o = await ozet(m); expect(o).toMatchObject({ girisGerekli: false, sonHata: null }); expect(o.araclar.map((x) => [x.ad, x.yazan])).toEqual([["belge-ara", false], ["belge-yaz", true]]);
    expect(JSON.stringify([o, await sql("SELECT * FROM baglanti")])).not.toContain("mcp-erisim");
    const g: AiGelistirme = await ok("GET", "/api/ai/gelistirme"), ara = `b${m}_belge_ara`, yazar = `b${m}_belge_yaz`;
    expect(g.araclar.find((x) => x.ad === ara)).toMatchObject({ modul: "Belgelik", yazan: false, dis: true }); expect(g.araclar.find((x) => x.ad === yazar)).toMatchObject({ yazan: true });

    await ok("POST", "/api/ai/sohbet", { metin: "belgelerde ara" });
    const verilen = model.istekler.at(-1)!.araclar.map((x) => x.ad);
    expect(verilen).toEqual(expect.arrayContaining([ara, "notion_ara", "miro_pano_ara", "http_al", "klasor_listele"]));
    expect(verilen.filter((x) => x === yazar || BAGLANTI_ISLEMLERI.some((y) => y.yazan && y.kod === x))).toEqual([]);

    const AGENT = { ad: "Belgeci", aciklama: "", yonerge: "Yaz.", araclar: { yeni: false, liste: [ara, yazar, "notion_sayfa_ac"] }, skiller: { yeni: false, liste: [] }, model: null, bicim: "hizli", serbestlik: "yap", enCokAdim: 10, herkes: false, takvim: null, gorev: "", acik: false };
    const { id: a } = await ok("POST", "/api/ai/agentlar", AGENT);
    model.adimlar = [["arac", arac(ara, { query: `kira ${TC}`, limit: 3 }), arac(yazar, { baslik: "Özet", metin: IBAN }), arac("notion_sayfa_ac", { ustSayfa: NO, baslik: "Rapor", icerik: "# Kasım" })], ["bitti", metin("bitti")]];
    gelen = [];
    const bas = (await ok("POST", `/api/ai/agentlar/${a}/calistir`, { gorev: "Yaz" })).calismaId; await s.otomasyon.agentlar.sakinles();
    const c: AiCalismasi = await ok("GET", `/api/ai/calismalar/${bas}`);
    expect(c.durum, JSON.stringify(c).slice(0, 1500)).toBe("BİTTİ"); expect(c.isler.map((x) => x.durum), JSON.stringify(c).slice(0, 2500)).toEqual(["yapildi", "yapildi"]);
    const donen = JSON.stringify(model.istekler.at(-1)!.mesajlar.flatMap((x) => x.content.filter((y) => y.type === "tool_result"))); expect(donen).toContain("belge-ara:"); expect(donen).toContain("Yapıldı"); for (const x of [TC, IBAN]) expect(donen).not.toContain(x); // servisin yanıtı da süzülür
    const cagri = gidenler(/^\/mcp$/).filter((x) => x.govde.method === "tools/call").map((x) => x.govde.params);
    expect(cagri.map((x) => x.name)).toEqual(["belge-ara", "belge-yaz"]); expect(cagri[0].arguments.limit).toBe(3); expect(gidenler(/notion\/pages/)[0]!.govde).toMatchObject({ parent: { page_id: UUID }, markdown: "# Kasım" });
    const giden = JSON.stringify(gelen); expect(giden).not.toContain(TC); expect(giden).not.toContain(IBAN);

    // Yazan işareti kaldırılınca asistana da açılır; araç yenilenince korunur
    await ok("PUT", `/api/dis-baglantilar/${m}/arac`, { ad: "belge-yaz", yazan: false }); await ok("POST", `/api/dis-baglantilar/${m}/dene`);
    expect((await ozet(m)).araclar.map((x) => x.yazan)).toEqual([false, false]);
    // Eş zamanlı iki işaretin ikisi de kalır
    await Promise.all([ok("PUT", `/api/dis-baglantilar/${m}/arac`, { ad: "belge-ara", yazan: true }), ok("PUT", `/api/dis-baglantilar/${m}/arac`, { ad: "belge-yaz", yazan: true })]);
    expect((await ozet(m)).araclar.map((x) => x.yazan)).toEqual([true, true]); await ok("PUT", `/api/dis-baglantilar/${m}/arac`, { ad: "belge-ara", yazan: false });
    // Akış adımı: girdiler satır satır, sayı aracın beklediği türde
    gelen = []; const k = await calistir("MCP", ciz([["t", "elle"], ["c", "mcp_cagir", { arac: "belge-ara", girdi: "query: kira\nlimit: 5" }]], ["t>c"]));
    expect(k.durum, JSON.stringify(k).slice(0, 1200)).toBe("BİTTİ"); expect(gidenler(/^\/mcp$/).find((x) => x.govde.method === "tools/call")!.govde.params.arguments).toEqual({ query: "kira", limit: 5 });

    // Çağrı sürerken adres değişirse yeni kayıt kalır; araçlar yeni sunucudan yeniden okunur
    mcpBekle = 400; const suren = calistir("MCP uzun", ciz([["t", "elle"], ["c", "mcp_cagir", { arac: "belge-ara", girdi: "query: x" }]], ["t>c"])); await new Promise((c) => setTimeout(c, 250));
    await ok("PUT", `/api/dis-baglantilar/${m}`, { tur: "mcp", ad: "Belgelik", adres: `${kok}/mcp?yeni=1` }); await suren; mcpBekle = 0;
    expect(await ozet(m)).toMatchObject({ adres: `${kok}/mcp?yeni=1`, araclar: [], sirVar: [] });

    // Elle işaretlenmemiş araç, servis "artık yazıyor" derse yazan olur
    mcpGiris = false; const { id: y } = await ekle({ tur: "mcp", ad: "Değişen", adres: `${kok}/mcp`, anahtar: "gizli" }); await ok("POST", `/api/dis-baglantilar/${y}/dene`); expect((await ozet(y)).araclar[0]!.yazan).toBe(false);
    mcpOkur = false; await ok("POST", `/api/dis-baglantilar/${y}/dene`); expect((await ozet(y)).araclar[0]!.yazan).toBe(true); mcpOkur = true;
    await ok("PUT", `/api/dis-baglantilar/${y}`, { tur: "mcp", ad: "Değişen", adres: `${kok}/mcp`, anahtarSil: true }); expect((await ozet(y)).sirVar).toEqual([]);
    await ok("DELETE", `/api/dis-baglantilar/${y}`);
  });

  it("gelen e-posta: yalnız akış isteyince okunur, ilk bakıştan sonrakiler bir kez olay olur", async () => {
    const posta = (no: string, ms: number) => ({ id: no, internalDate: String(ms), snippet: "", payload: { headers: [{ name: "From", value: "banka@ornek.com" }, { name: "Subject", value: `Konu ${no}` }], mimeType: "multipart/mixed", parts: [{ mimeType: "text/html", body: { data: Buffer.from("<p>Merhaba<br>dünya</p>").toString("base64url") } }, { mimeType: "application/pdf", filename: "ek.pdf", body: {} }] } });
    await sql(`INSERT INTO google_baglanti (id, durum, hesap_eposta, kapsamlar, etkin_servisler, access_token_sifreli, refresh_token_sifreli, token_bitis) VALUES (1,'BAGLI','kurum@ornek.com',$1,$2,$3,$4, now() + interval '1 hour')
      ON CONFLICT (id) DO UPDATE SET durum = excluded.durum, kapsamlar = excluded.kapsamlar, etkin_servisler = excluded.etkin_servisler, access_token_sifreli = excluded.access_token_sifreli, refresh_token_sifreli = excluded.refresh_token_sifreli, token_bitis = excluded.token_bitis`,
    [["https://www.googleapis.com/auth/gmail.readonly"], JSON.stringify({ gmailOku: true, drive: false, takvim: false, sheets: false, gmail: false }), alanSifrele("ggl-erisim", "google:access_token"), alanSifrele("ggl-yenile", "google:refresh_token")]);
    postalar = [posta("eskiposta", Date.now() - 86_400_000)];
    const akis = await kur("Posta", ciz([["t", "olay", { olay: "gelenEposta" }], ["u", "uyari", { metin: "{konu} / {ekler}" }]], ["t>u"]));
    await s.otomasyon.tik(); await s.otomasyon.baglantilar.izle();
    postalar.push(posta("yeniposta", Date.now()));
    for (let i = 0; i < 2; i++) await s.otomasyon.baglantilar.izle();
    await s.otomasyon.tik(); await s.otomasyon.sakinles();
    expect(await uyarilar(akis)).toEqual(["Konu yeniposta / ek.pdf"]);
    // Okunamayan tek ileti ötekini durdurmaz
    postalar.push({ id: "bozukposta", payload: null, internalDate: {} as never }, posta("sonrakiposta", Date.now())); await s.otomasyon.baglantilar.izle();
    expect(await sql("SELECT 1 FROM baglanti_olayi WHERE anahtar = 'sonrakiposta'")).toHaveLength(1); postalar = postalar.filter((x) => x.id !== "bozukposta");
    // Akış kapalıyken gelen posta, akış açılınca yeni sayılmaz; yayımlanmamış taslak izleme başlatmaz
    await rpc("otomasyon:akisAc", akis, false); await s.otomasyon.baglantilar.izle(); postalar.push(posta("aradaposta", Date.now() - 20 * 60_000));
    await rpc("otomasyon:akisAc", akis, true); await s.otomasyon.baglantilar.izle(); await s.otomasyon.baglantilar.izle();
    expect(await sql("SELECT 1 FROM baglanti_olayi WHERE anahtar = 'aradaposta'")).toEqual([]);
    expect((await sql("SELECT veri FROM baglanti_olayi WHERE olay = 'gelenEposta'")).map((x) => (x.veri as Oge).metin)).toEqual(["Merhaba\ndünya", "Merhaba\ndünya"]);
  });

  it("deneme: okuyan adımlar katalogda yazan bütün alanları verir, yazan adımlar servise gitmez", async () => {
    const dene = (cizim: AkisCizimi) => rpc<DenemeSonucu>("otomasyon:dene", { cizim, firmaId: null });
    for (const [kod, ayar] of Object.entries({ notion_ara: {}, notion_sayfa_oku: { sayfaId: NO }, miro_pano_ara: {}, miro_pano_oku: { panoId: "uXjVpano=" }, klasor_listele: {}, gmail_ara: { arama: "from:banka" }, gmail_oku: { postaId: "yeniposta" } })) {
      const x = (await dene(ciz([["t", "elle"], ["o", kod, ayar], ["u", "uyari", { metin: "x" }]], ["t>o", "o>u"]))).adimlar.find((y) => y.dugum === "o")!;
      expect(x.durum, `${kod}: ${x.mesaj}`).toBe("TAMAM"); expect(baglantiIslemi(kod)!.alanlar.map((y) => y.ad).filter((y) => !(y in x.cikanOrnek.cikis![0]!)), kod).toEqual([]);
    }
    gelen = [];
    const r = await dene(ciz([["t", "elle"], ["n", "notion_sayfa_ac", { ustSayfa: NO, baslik: "Deneme" }], ["g", "telegram_gonder", { metin: "Deneme" }], ["h", "http_gonder", { govde: "{}" }]], ["t>n", "n>g", "g>h"]));
    expect(r.adimlar.map((x) => x.durum), JSON.stringify(r)).toEqual(["TAMAM", "TAMAM", "TAMAM", "TAMAM"]); expect(r.adimlar[1]!.onizleme[0]!.ozet[0]).toEqual(["Nereye", "Notion: Deneme notion"]); expect(gelen).toEqual([]);
  });

  it("izin: baglanti.kullan olmayan kişi bağlantıları listede görmez, akışında kullanamaz; kapalı bağlantı çalışmaz; silinince iz kalır", async () => {
    const y = await kullanici("akis.kuran", ["firma.oku", "otomasyon.oku", "otomasyon.yaz"]), cagir = (kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, y, { a });
    expect((await cagir("otomasyon:listeler")).json.sonuc.baglantilar).toEqual([]);
    const n = (await cagir("otomasyon:akisKaydet", { ad: "Kaçak", firmaId: null, taslak: ciz([["t", "elle"], ["o", "notion_ara"], ["u", "uyari", { metin: "x" }]], ["t>o", "o>u"]) })).json.sonuc;
    const r = await cagir("otomasyon:akisYayimla", n); expect(r.durum).toBe(403); expect(r.json.mesaj).toContain("baglanti.kullan");
    await ok("PUT", `/api/dis-baglantilar/${id.miro}`, { tur: "miro", ad: "Deneme miro", acik: false });
    expect(JSON.stringify(await calistir("Kapalı", ciz([["t", "elle"], ["o", "miro_pano_ara"], ["u", "uyari", { metin: "x" }]], ["t>o", "o>u"])))).toContain("Açık Miro bağlantısı yok");
    await ok("DELETE", `/api/dis-baglantilar/${id.miro}`);
    expect((await cagrilar()).some((x) => x.tur === "miro" && x.baglanti === "Deneme miro")).toBe(true);
  });
});
