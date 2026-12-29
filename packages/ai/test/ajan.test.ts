/** Gerçek Claude Agent SDK süreci, sahte model sunucusu. Gerçek yapay zekâ servisine istek GİTMEZ. */
import { readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ajanGecmisi, ajanOrtami, claudeAjani, istemMetni, type AjanIstegi, type AjanKimligi } from "../src/ajan.js";

type Icerik = Array<{ type: "text"; text: string } | { type: "tool_use"; name: string; input: object }>;
let sunucu: Server, taban = "", istekler: any[] = [], yanitla: (g: any) => Icerik | number | "bekle";
let sayac = 0;
const olay = (type: string, v: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`;
function akis(model: string, icerik: Icerik): string {
  const arac = icerik.some((b) => b.type === "tool_use");
  return [
    olay("message_start", { message: { id: `msg_${++sayac}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }),
    ...icerik.flatMap((b, index) => b.type === "text"
      ? [olay("content_block_start", { index, content_block: { type: "text", text: "" } }), olay("content_block_delta", { index, delta: { type: "text_delta", text: b.text } }), olay("content_block_stop", { index })]
      : [olay("content_block_start", { index, content_block: { type: "tool_use", id: `toolu_${++sayac}`, name: b.name, input: {} } }), olay("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } }), olay("content_block_stop", { index })]),
    olay("message_delta", { delta: { stop_reason: arac ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 7 } }), olay("message_stop", {}),
  ].join("");
}
beforeAll(async () => {
  sunucu = createServer(async (q, r) => {
    let g = ""; for await (const p of q) g += p;
    if (!q.url?.startsWith("/v1/messages") || q.method !== "POST" || q.url.includes("count_tokens")) { r.writeHead(404, { "content-type": "application/json" }); r.end("{}"); return; }
    const govde = JSON.parse(g); istekler.push({ ...govde, anahtar: q.headers["x-api-key"], yetki: q.headers.authorization });
    const y = yanitla(govde);
    if (y === "bekle") return;
    if (typeof y === "number") { r.writeHead(y, { "content-type": "application/json" }); r.end(JSON.stringify({ type: "error", error: { type: y === 401 ? "authentication_error" : "api_error", message: "invalid x-api-key" } })); return; }
    r.writeHead(200, { "content-type": "text/event-stream" }); r.end(akis(govde.model, y));
  });
  await new Promise<void>((c) => sunucu.listen(0, "127.0.0.1", c));
  taban = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}`;
});
afterAll(() => { sunucu.closeAllConnections(); sunucu.close(); });
beforeEach(() => { istekler = []; });

const klasorler = () => readdirSync(tmpdir()).filter((d) => d.startsWith("ttpersis-ajan-"));
const calistir = (ek: Partial<AjanIstegi> = {}, kimlik: AjanKimligi = { anahtar: "sahte-anahtar" }) => claudeAjani({ kimlik, model: "claude-opus-5-6", ortam: { ANTHROPIC_BASE_URL: taban, NO_PROXY: "127.0.0.1" } }).calistir({
  sistem: "YÖNERGE", onceki: [], ileti: [{ type: "text", text: "soru" }], sinyal: new AbortController().signal, metin() {}, altGorev() {},
  araclar: [{ ad: "ay_ozeti", aciklama: "Ayın özeti", sekil: { ay: z.number().int() }, girdi: {} }],
  aracYurut: async (c) => ({ metin: `sonuc ${JSON.stringify(c.girdi)}`, hata: false }), ...ek,
});
const sonIcerik = (g: any): string => JSON.stringify(g.messages.filter((m: any) => m.role === "user").at(-1).content);

describe("Claude Agent", () => {
  it("yalnız programın araçlarını görür, alt görev açar, okuduklarını geçmişe döndürür", async () => {
    const alt = (g: any) => JSON.stringify(g.system).includes("# Alt görev");
    yanitla = (g) => {
      const s = JSON.stringify(g.messages);
      if (alt(g)) return s.includes("sonuc") ? [{ type: "text", text: "alt bulgu" }] : [{ type: "tool_use", name: "mcp__ttpersis__ay_ozeti", input: { ay: 10 } }];
      if (s.includes("alt bulgu")) return [{ type: "text", text: "Sonuç hazır." }];
      if (s.includes("sonuc")) return [{ type: "tool_use", name: "Agent", input: { description: "Ekim ayı", prompt: "Ekimi incele", subagent_type: "inceleyici" } }];
      return [{ type: "text", text: "Bakıyorum." }, { type: "tool_use", name: "mcp__ttpersis__ay_ozeti", input: { ay: 11 } }];
    };
    const parca: string[] = [], gorev: string[] = [], once = klasorler();
    const y = await calistir({ metin: (p) => parca.push(p), altGorev: (a) => gorev.push(a) });
    expect(y).toMatchObject({ durma: "bitti", model: "claude-opus-5-6" });
    expect(parca).toEqual(["Bakıyorum.", "Sonuç hazır."]);
    expect(gorev).toEqual(["Ekim ayı"]);
    expect(y.mesajlar[0]!.content.map((b) => [b.name, b.input])).toEqual([["ay_ozeti", { ay: 11 }], ["ay_ozeti", { ay: 10 }]]);
    expect(y.mesajlar[1]!.content.map((b) => b.content)).toEqual(['sonuc {"ay":11}', 'sonuc {"ay":10}']);
    expect(y.mesajlar.at(-1)).toEqual({ role: "assistant", content: [{ type: "text", text: "Bakıyorum.\n\nSonuç hazır." }] });
    expect(y.kullanim.girdi).toBeGreaterThan(0);
    const ana = istekler.filter((g) => !alt(g) && g.tools?.length), altlar = istekler.filter(alt);
    expect(ana[0].tools.map((t: any) => t.name).filter((a: string) => a !== "DeferredToolPlaceholder").sort()).toEqual(["Agent", "mcp__ttpersis__ay_ozeti"]);
    expect(altlar[0].tools.map((t: any) => t.name).filter((a: string) => a !== "DeferredToolPlaceholder")).toEqual(["mcp__ttpersis__ay_ozeti"]);
    expect(ana[0].anahtar).toBe("sahte-anahtar");
    expect(JSON.stringify(ana[0].system)).toContain("YÖNERGE");
    expect(klasorler()).toEqual(once);
  }, 60_000);

  it("listede olmayan dosya ve komut araçları çalışmaz; büyük araç sonucu kırpılmadan gider", async () => {
    yanitla = (g) => {
      const s = JSON.stringify(g.messages);
      return s.includes("SONU") ? [{ type: "text", text: "tamam" }]
        : s.includes("tool_result") ? [{ type: "tool_use", name: "mcp__ttpersis__ay_ozeti", input: { ay: 1 } }]
        : [{ type: "tool_use", name: "Bash", input: { command: "echo calisti-$((40+2))" } }, { type: "tool_use", name: "Read", input: { file_path: "/etc/hostname" } }];
    };
    const uzun = `${"Personel A 28076,00; ".repeat(7000)}SONU`;
    await calistir({ aracYurut: async () => ({ metin: uzun, hata: false }) });
    const tum = JSON.stringify(istekler);
    expect(tum).not.toContain("calisti-42");
    expect(istekler.find((g) => sonIcerik(g).includes("No such tool"))).toBeTruthy();
    expect(istekler.at(-1).messages.some((m: any) => JSON.stringify(m.content).includes(uzun))).toBe(true);
  }, 60_000);

  it("görüntüler modele gider ve araçlar çalışmayı sürdürür", async () => {
    const g = (data: string) => ({ type: "image", source: { type: "base64", media_type: "image/png", data } });
    // 1x1 PNG
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    yanitla = (i) => (JSON.stringify(i.messages).includes("sonuc") ? [{ type: "text", text: "gördüm" }] : [{ type: "tool_use", name: "mcp__ttpersis__ay_ozeti", input: { ay: 11 } }]);
    const once = klasorler(), y = await calistir({ ileti: [g(png), { type: "text", text: "buna bak" }], oncekiGoruntuler: [g(png)] });
    expect(y.mesajlar.at(-1)!.content[0]!.text).toBe("gördüm");
    const ana = istekler.find((i) => JSON.stringify(i.messages).includes("buna bak"));
    expect(JSON.stringify(ana.messages).match(/"type":"image"/g)).toHaveLength(2);
    expect(klasorler()).toEqual(once);
  }, 60_000);

  it("üyelik belirteciyle bağlanır, API anahtarı göndermez", async () => {
    yanitla = () => [{ type: "text", text: "tamam" }];
    await calistir({}, { uyelik: "sahte-belirtec" });
    expect(istekler[0]).toMatchObject({ yetki: "Bearer sahte-belirtec", anahtar: undefined });
    yanitla = () => 401;
    await expect(calistir({}, { uyelik: "sahte-belirtec" })).rejects.toThrow("setup-token");
  }, 60_000);

  it("anahtar hatası anlaşılır iletiye çevrilir", async () => {
    yanitla = () => 401;
    await expect(calistir()).rejects.toMatchObject({ name: "SaglayiciHatasi", kod: "anahtar" });
  }, 60_000);

  it("durdurulunca kesilir ve geçici klasör silinir", async () => {
    const iptal = new AbortController(), once = klasorler();
    yanitla = () => { setTimeout(() => iptal.abort(), 50); return "bekle"; };
    await expect(calistir({ sinyal: iptal.signal })).rejects.toThrow();
    expect(klasorler()).toEqual(once);
  }, 60_000);

  it("alt sürece sunucu ayarları gitmez; üyelikte API anahtarı hiç verilmez", () => {
    const env = { PATH: "p", HOME: "/ev", TT_DB_PASSWORD: "gizli", PGPASSWORD: "gizli", ANTHROPIC_API_KEY: "baska", CLAUDE_CODE_OAUTH_TOKEN: "x" };
    expect(JSON.stringify(ajanOrtami({ anahtar: "k" }, "/gecici", env))).not.toMatch(/gizli|baska|\/ev/);
    const u = ajanOrtami({ uyelik: "belirtec" }, "/gecici", env);
    expect(u).toMatchObject({ PATH: "p", HOME: "/gecici", CLAUDE_CODE_OAUTH_TOKEN: "belirtec" });
    expect(u).not.toHaveProperty("ANTHROPIC_API_KEY"); expect(JSON.stringify(u)).not.toContain("gizli");
  });

  it("çok uzun sonuç saklanmaz; önceki konuşma isteme eklenir", () => {
    const m = ajanGecmisi([{ ad: "a", girdi: {}, sonuc: { metin: "x".repeat(290_000), hata: false } }, { ad: "b", girdi: {}, sonuc: { metin: "y".repeat(20_000), hata: true } }], "son");
    expect(m[1]!.content[1]).toMatchObject({ is_error: true, content: expect.stringContaining("saklanmadı") });
    expect(istemMetni({ onceki: [{ rol: "user", metin: "ilk" }, { rol: "assistant", metin: "yanıt" }], ileti: [{ type: "text", text: "yeni" }] })).toBe("<onceki_konusma>\nKullanıcı: ilk\n\nAsistan: yanıt\n</onceki_konusma>\n\nyeni");
  });
});
