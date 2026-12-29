/** Dış API ve Claude (MCP) ucu: kapalı başlar, anahtar/kapsam/sınır/iptal, salt okunur işlem, günlük, yanıtta kişisel veri yok, yönetim izni. Veriler UYDURMADIR. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { RAPOR_KODLARI } from "../src/api/uclar.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import { disApiKanallari as k } from "../src/rpc/dis-api.js";
import { sunucuOlustur, type Ctx } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const gunSonra = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date(Date.now() + n * 86_400_000));

it("yönetim kanalları api.yonet ister; anahtar ve günlük tabloları Database ekranına kapalı; rapor listesi ekranla aynı", () => {
  const l = Object.entries(KANAL_IZIN).filter(([a]) => a.startsWith("api:"));
  expect(l).toHaveLength(8);
  for (const [, g] of l) expect(g.gerek).toEqual(["api.yonet"]);
  expect(DB_DISLANAN).toEqual(expect.arrayContaining(["api_anahtar", "api_gunluk"]));
  const ekran = readFileSync(fileURLToPath(new URL("../../desktop/src/renderer/src/sayfalar/Raporlar.tsx", import.meta.url)), "utf8");
  expect([...ekran.matchAll(/\{ tur: "(\w+)", etiket:/g)].map((m) => m[1])).toEqual(RAPOR_KODLARI);
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("dış API", () => {
  let yonetim: Havuz, havuz: Havuz, kok = "", s: ReturnType<typeof sunucuOlustur>, f1 = 0, f2 = 0, p1 = 0, p2 = 0;
  const eskiEnv = { d: process.env.TT_DENEME_VERITABANI, u: process.env.TT_DB_READONLY_USER };
  const sema = `t_api_${Date.now().toString(36)}`;
  const ctx = (tum = true): Ctx => ({ db: havuz, ip: null, https: false, kimlik: { kullaniciAdi: "test", tumFirmalar: tum } } as unknown as Ctx);
  const girdi = (o: object = {}) => ({ ad: "Deneme", firmalar: [f1], gruplar: ["firma", "parametre", "izin", "rapor"], dakikaSiniri: 100, bitis: gunSonra(30), ...o });
  const al = async (yol: string, anahtar?: string, ek: RequestInit = {}) => {
    const r = await fetch(`${kok}/api/v1${yol}`, { ...ek, headers: { ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}), ...(ek.headers as object) } });
    return { kod: r.status, g: JSON.parse((await r.text()).replace(/^event: message\r?\ndata: /m, "") || "null") };
  };
  beforeAll(async () => {
    process.env.TT_DENEME_VERITABANI = "1"; delete process.env.TT_DB_READONLY_USER;
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const ekle = async (kod: string) => {
      const f = (await havuz.query<{ id: number }>("INSERT INTO firma (kod, unvan, vergi_no) VALUES ($1, $2, '1234567890') RETURNING id", [kod, `Örnek ${kod} A.Ş.`])).rows[0]!.id;
      const sb = (await havuz.query<{ id: number }>("INSERT INTO sube (firma_id, kod, ad, il, sgk_sicil_no) SELECT $1, '0' || n, 'Şube ' || n, 'İstanbul', '99887766' FROM generate_series(1, 3) n RETURNING id", [f])).rows[0]!.id;
      const p = (await havuz.query<{ id: number }>("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1, $2, 'Gizliad', 'Gizlisoyad', '2023-01-02', 100) RETURNING id", [f, sb])).rows[0]!.id;
      return [f, p] as const;
    };
    [f1, p1] = await ekle("A"); [f2, p2] = await ekle("B");
    s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: () => undefined });
    kok = `http://127.0.0.1:${(await s.baslat()).port}`;
  }, 60_000);
  afterAll(async () => {
    if (eskiEnv.d === undefined) delete process.env.TT_DENEME_VERITABANI; else process.env.TT_DENEME_VERITABANI = eskiEnv.d;
    if (eskiEnv.u !== undefined) process.env.TT_DB_READONLY_USER = eskiEnv.u;
    await s?.durdur(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("kapalı başlar; açılana kadar anahtar da işe yaramaz", async () => {
    const { anahtar } = await k.anahtarEkle(ctx(), [girdi()]);
    expect((await k.ozet(ctx())).acik).toBe(false);
    for (const y of ["/saglik", "/firmalar", "/mcp"]) expect((await al(y, anahtar)).kod).toBe(503);
    delete process.env.TT_DENEME_VERITABANI;   // gerçek veritabanı: salt okunur rol yoksa açılamaz
    await expect(k.ac(ctx(), [true])).rejects.toMatchObject({ kod: "okuma-rolu-yok" });
    process.env.TT_DENEME_VERITABANI = "1";
    await k.ac(ctx(), [true]);
    expect((await al("/saglik")).kod).toBe(200);
    expect((await al("/firmalar")).kod).toBe(401);
  });
  it("kapsam: yalnız izinli firma, sayfalama, kişisel veri sızmaz", async () => {
    const { id, anahtar } = await k.anahtarEkle(ctx(), [girdi()]);
    expect((await al("/firmalar", anahtar)).g).toEqual({ veri: [{ id: f1, kod: "A", unvan: "Örnek A A.Ş.", aktif: true }], sonraki_imlec: null });
    expect((await al(`/firmalar/${f2}/subeler`, anahtar)).kod).toBe(403);
    const s1 = (await al(`/firmalar/${f1}/subeler?limit=2`, anahtar)).g;
    expect([s1.veri.length, s1.sonraki_imlec]).toEqual([2, s1.veri[1].id]);
    expect((await al(`/firmalar/${f1}/subeler?limit=2&imlec=${s1.sonraki_imlec}`, anahtar)).g).toMatchObject({ veri: [{ kod: "03" }], sonraki_imlec: null });
    const p = (await al("/parametreler/2026", anahtar)).g.veri[0];
    expect([p.asgari_ucret_brut_kurus, p.sgk_tavan_kurus, p.gelir_vergisi_dilimleri.length, p.gelir_vergisi_dilimleri.at(-1)]).toEqual([3_303_000, 29_727_000, 5, { ust_sinir_kurus: null, oran: "0.4" }]);
    const izin = await al(`/personel/${p1}/izin-bakiye`, anahtar);
    expect(izin.g).toMatchObject({ personel_id: p1, firma_id: f1, kullanilan_gun: 0 });
    expect(izin.g.kalan_gun).toBeGreaterThanOrEqual(28);
    expect((await al(`/personel/${p2}/izin-bakiye`, anahtar)).kod).toBe(404);
    const hepsi = JSON.stringify([s1, izin.g, (await al(`/firmalar/${f1}/lokasyonlar`, anahtar)).g, (await al("/raporlar", anahtar)).g]);
    expect(hepsi).not.toMatch(/Gizli|99887766|1234567890|ucret_kurus/);
    for (const [y, kod] of [["/yok", 404], ["/parametreler/1999", 400], ["/parametreler/2040", 404], [`/firmalar/${f1}/subeler?limit=9999`, 400], ["/firmalar/1%20or%201/subeler", 400]] as const) expect((await al(y, anahtar)).kod, y).toBe(kod);
    expect((await al("/firmalar", anahtar, { method: "POST" })).kod).toBe(405);
    const g = await k.gunluk(ctx(), [id, false]);
    expect(g.at(-1)).toMatchObject({ uygulama: "Deneme", uc: "/firmalar", kod: 200, kayit: 1 });
    expect(g.some((x) => x.kod === 403 && x.firma === "Örnek B A.Ş.")).toBe(true);
    expect((await k.gunluk(ctx(), [id, true])).every((x) => x.kod >= 400)).toBe(true);
  });
  it("aylık bordro: ayrıca açılana kadar kapalı; TC ve ücret yalnız izinli firmaya; varsayılan yalnız kilitli; Claude'a verilmez", async () => {
    const donem = async (firma: number, personel: number, ay: number, durum: string, puantaj: object) => {
      const sb = (await havuz.query<{ sube_id: number }>("SELECT sube_id FROM personel WHERE id = $1 AND firma_id = $2", [personel, firma])).rows[0]!.sube_id;
      const d = (await havuz.query<{ id: number }>("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1, 2026, $2, $3) RETURNING id", [sb, ay, durum])).rows[0]!.id;
      await havuz.query("INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus) VALUES ($1, $2, $3, $4, 0, 0, 0, 0, 0)",
        [d, personel, JSON.stringify({ puantaj: { primGunu: 30, ...puantaj } }), JSON.stringify({ aylikBrut: "44814", brutToplam: "44814", isciSgk: "6273.96", netOdenecek: "36500", isverenSgk: "9747.05", isverenIssizlik: "896.28", isverenIstisna: "2240.70", toplamMaliyet: "54561.05" })]);
    };
    await havuz.query("UPDATE personel SET tc_kimlik_no = '10000000146', ucret_kurus = 3650000 WHERE id = $1", [p1]);
    await donem(f1, p1, 10, "KİLİTLİ", {}); await donem(f1, p1, 11, "TASLAK", { ucretKurus: 3_000_000 }); await donem(f2, p2, 10, "KİLİTLİ", {});
    const { anahtar } = await k.anahtarEkle(ctx(), [girdi({ gruplar: ["bordro"] })]), eski = (await k.anahtarEkle(ctx(), [girdi()])).anahtar, yol = (f: number, ay: number | string, ek = "") => `/firmalar/${f}/bordro/2026/${ay}${ek}`;
    expect((await k.ozet(ctx())).gruplar.filter((g) => !g.acik).map((g) => g.kod)).toEqual(["bordro"]);
    expect((await al(yol(f1, 10), anahtar)).kod).toBe(403);
    await k.grupAc(ctx(), ["bordro", true]);
    const r = await al(yol(f1, 10), anahtar);
    expect(r.kod, JSON.stringify(r.g)).toBe(200);
    expect(r.g).toMatchObject({ firma_id: f1, yil: 2026, ay: 10, sonraki_imlec: null, veri: [{ personel_id: p1, tc_kimlik_no: "10000000146", ad: "Gizliad", durum: "kilitli", prim_gunu: 30, ucret_kurus: 3_650_000, ucret_kaynagi: "kart", brut_toplam_kurus: 4_481_400, isci_sgk_kurus: 627_396, net_odenecek_kurus: 3_650_000, toplam_maliyet_kurus: 5_321_663, damga_vergisi_kurus: null }] });
    expect(JSON.stringify(r.g)).not.toMatch(/iban|icra/i);
    expect((await al(yol(f1, 11), anahtar)).g.veri).toEqual([]);
    expect((await al(yol(f1, 11, "?durum=hepsi"), anahtar)).g.veri).toMatchObject([{ durum: "taslak", ucret_kurus: 3_000_000, ucret_kaynagi: "ay" }]);
    expect([(await al(yol(f2, 10), anahtar)).kod, (await al(yol(f1, 10), eski)).kod, (await al(yol(f1, 13), anahtar)).kod, (await al(yol(f1, 10, "?durum=x"), anahtar)).kod]).toEqual([403, 403, 400, 400]);
    const m = await al("/mcp", anahtar, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } });
    expect(m.g.result?.tools ?? []).toEqual([]);
    await k.grupAc(ctx(), ["firma", false]); await k.grupAc(ctx(), ["firma", true]);
    expect((await al(yol(f1, 10), anahtar)).kod).toBe(200);
    await k.grupAc(ctx(), ["bordro", false]);
    expect((await al(yol(f1, 10), anahtar)).kod).toBe(403);
  });
  it("grup kapatma, istek sınırı, yenileme, süre ve iptal", async () => {
    const { id, anahtar } = await k.anahtarEkle(ctx(), [girdi({ firmalar: null, gruplar: ["firma"], dakikaSiniri: 4 })]);
    expect((await al("/firmalar", anahtar)).g.veri).toHaveLength(2);
    expect((await al("/raporlar", anahtar)).kod).toBe(403);
    await k.grupAc(ctx(), ["firma", false]);
    expect((await al("/firmalar", anahtar)).kod).toBe(403);
    await k.grupAc(ctx(), ["firma", true]);
    expect((await al("/anahtar/ben", anahtar)).g).toMatchObject({ firmalar: "tümü", kalan_istek: 0 });
    expect((await al("/firmalar", anahtar)).kod).toBe(429);
    await k.anahtarGuncelle(ctx(), [id, girdi({ gruplar: ["firma"] })]);
    const yeni = (await k.anahtarYenile(ctx(), [id])).anahtar;
    expect([(await al("/firmalar", anahtar)).kod, (await al("/firmalar", yeni)).kod]).toEqual([401, 200]);
    await havuz.query("UPDATE api_anahtar SET bitis = CURRENT_DATE - 2 WHERE id = $1", [id]);
    expect((await al("/firmalar", yeni)).kod).toBe(401);
    await havuz.query("UPDATE api_anahtar SET bitis = CURRENT_DATE + 2 WHERE id = $1", [id]);
    expect((await al("/firmalar", yeni)).kod).toBe(200);
    await k.anahtarIptal(ctx(), [id]);
    expect((await al("/firmalar", yeni)).kod).toBe(401);
    await expect(k.anahtarYenile(ctx(), [id])).rejects.toMatchObject({ kod: "degismis" });
    const d = JSON.stringify((await havuz.query("SELECT * FROM denetim_izi WHERE tablo = 'api_anahtar'")).rows) + JSON.stringify((await havuz.query("SELECT * FROM api_anahtar")).rows);
    expect(d).toContain("API_ANAHTAR_IPTAL");
    for (const a of [anahtar, yeni]) expect(d).not.toContain(a);
  });
  it("Claude ucu: eski ve yeni MCP istemcisi, yalnız izinli araçlar, aynı günlük; iptalde 401", async () => {
    const { id, anahtar } = await k.anahtarEkle(ctx(), [girdi({ gruplar: ["firma", "parametre"] })]);
    const mcp = (method: string, params: object = {}, ek: Record<string, string> = {}) => al("/mcp", anahtar, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...ek } });
    const ac = (r: { g: unknown }) => r.g as { result: Record<string, any> };
    expect(ac(await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "deneme", version: "1" } })).result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "hr-studio" } });
    const araclar = ac(await mcp("tools/list")).result.tools as Array<{ name: string; annotations: object }>;
    expect(araclar.map((a) => a.name)).toEqual(["firma_listesi", "sube_listesi", "lokasyon_listesi", "yasal_parametreler"]);
    expect(araclar.every((a) => (a.annotations as { readOnlyHint?: boolean }).readOnlyHint)).toBe(true);
    expect(JSON.parse(ac(await mcp("tools/call", { name: "yasal_parametreler", arguments: { yil: 2026 } })).result.content[0].text).veri[0].asgari_ucret_brut_kurus).toBe(3_303_000);
    expect(ac(await mcp("tools/call", { name: "sube_listesi", arguments: { firma_id: f2 } })).result).toMatchObject({ isError: true });
    const meta = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "deneme", version: "1" } } };
    const yeni = await mcp("tools/call", { name: "sube_listesi", arguments: { firma_id: f1 }, ...meta }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "sube_listesi" });
    expect(ac(yeni).result).toMatchObject({ resultType: "complete" });
    expect(JSON.parse(ac(yeni).result.content[0].text).veri).toHaveLength(3);
    expect((await k.gunluk(ctx(), [id, false])).map((g) => [g.uc, g.kod])).toEqual([["Claude: /firmalar/:firma/subeler", 200], ["Claude: /firmalar/:firma/subeler", 403], ["Claude: /parametreler/:yil", 200]]);
    await k.anahtarIptal(ctx(), [id]);
    expect((await mcp("tools/list")).kod).toBe(401);
  });
  it("yönetim: tüm firmalar yetkisi, geçersiz girdiler; art arda yanlış anahtar durdurulur", async () => {
    await expect(k.ozet(ctx(false))).rejects.toMatchObject({ durum: 403 });
    for (const o of [{ ad: " " }, { firmalar: [] }, { firmalar: [999_999] }, { gruplar: ["yok"] }, { bitis: gunSonra(-1) }, { bitis: gunSonra(500) }, { dakikaSiniri: 0 }]) await expect(k.anahtarEkle(ctx(), [girdi(o)]), JSON.stringify(o)).rejects.toMatchObject({ durum: 422 });
    const kodlar: number[] = [];
    for (let i = 0; i < 22; i++) kodlar.push((await al("/firmalar", `hrs_${"x".repeat(43)}`)).kod);
    expect([kodlar[0], kodlar.at(-1)]).toEqual([401, 429]);
  });
});
