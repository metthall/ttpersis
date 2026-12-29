/** Gerçek SDK, sahte sunucu: isteğin biçimi ve hata çevirisi. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claudeSaglayici } from "../src/claude.js";

let sunucu: Server, taban = "", son: { govde: any; beta: string } , yanit: { durum: number; metin: string };
const olay = (type: string, v: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`;
beforeAll(async () => {
  sunucu = createServer(async (q, r) => {
    let g = ""; for await (const p of q) g += p;
    son = { govde: JSON.parse(g), beta: String(q.headers["anthropic-beta"]) };
    r.writeHead(yanit.durum, { "content-type": yanit.durum === 200 ? "text/event-stream" : "application/json" }); r.end(yanit.metin);
  });
  await new Promise<void>((c) => sunucu.listen(0, "127.0.0.1", c));
  taban = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}`;
});
afterAll(() => { sunucu.close(); });
const saglayici = () => claudeSaglayici({ anahtar: "x", istemci: new Anthropic({ apiKey: "sahte", baseURL: taban, maxRetries: 0 }) });
const istek = (metin: (p: string) => void = () => {}) => ({ sistem: "Yönerge", araclar: [{ ad: "firmalar", aciklama: "a", girdi: { type: "object", properties: {} } }], mesajlar: [{ role: "user" as const, content: [{ type: "text", text: "soru" }] }], sinyal: new AbortController().signal, metin });

describe("Claude sağlayıcısı", () => {
  it("akışı birleştirir, metni parça parça verir, istek biçimi doğru", async () => {
    yanit = { durum: 200, metin: [
      olay("message_start", { message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 2, output_tokens: 1 } } }),
      olay("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }), olay("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "imza" } }), olay("content_block_stop", { index: 0 }),
      olay("content_block_start", { index: 1, content_block: { type: "text", text: "" } }), olay("content_block_delta", { index: 1, delta: { type: "text_delta", text: "Mer" } }), olay("content_block_delta", { index: 1, delta: { type: "text_delta", text: "haba" } }), olay("content_block_stop", { index: 1 }),
      olay("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 7 } }), olay("message_stop", {}),
    ].join("") };
    const parcalar: string[] = [];
    const y = await saglayici().uret(istek((p) => parcalar.push(p)));
    expect(parcalar).toEqual(["Mer", "haba"]);
    expect(y).toMatchObject({ durma: "bitti", model: "claude-opus-5-6", kullanim: { girdi: 12, cikti: 7, onbellek: 5 } });
    expect(y.bloklar[0]).toMatchObject({ type: "thinking", signature: "imza" });
    expect(son.govde).toMatchObject({ model: "claude-opus-5-6", stream: true, system: "Yönerge", fallbacks: "default", output_config: { effort: "medium" }, tools: [{ name: "firmalar" }] });
    expect(son.govde).not.toHaveProperty("thinking"); expect(son.govde).not.toHaveProperty("tool_choice");
    expect(son.beta).toContain("server-side-fallback-2026-07-01");
  });
  it.each([
    [401, "authentication_error", "invalid x-api-key", "anahtar"], [429, "rate_limit_error", "x", "yogun"], [404, "not_found_error", "model", "model"], [500, "api_error", "x", "hata"],
    [400, "invalid_request_error", "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.", "gecmis"],
  ])("hata %i → anlaşılır ileti", async (durum, type, message, kod) => {
    yanit = { durum, metin: JSON.stringify({ type: "error", error: { type, message } }) };
    await expect(saglayici().uret(istek())).rejects.toMatchObject({ name: "SaglayiciHatasi", kod });
  });
  it("ulaşılamayan servis", async () => {
    const s = claudeSaglayici({ anahtar: "x", istemci: new Anthropic({ apiKey: "sahte", baseURL: "http://127.0.0.1:1", maxRetries: 0 }) });
    await expect(s.uret(istek())).rejects.toMatchObject({ kod: "baglanti" });
  });
});
