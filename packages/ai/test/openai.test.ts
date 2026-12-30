/** Gerçek SDK, sahte sunucu: OpenAI (Responses) ve yerel model (Chat Completions) isteklerinin biçimi, akışı ve hata çevirisi. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openaiModelleri, openaiSaglayici } from "../src/openai.js";
import type { Mesaj } from "../src/saglayici.js";

let sunucu: Server, taban = "", son: { yol: string; govde: any }, yanit: { durum: number; metin: string };
beforeAll(async () => {
  sunucu = createServer(async (q, r) => {
    let g = ""; for await (const p of q) g += p;
    son = { yol: q.url!, govde: g ? JSON.parse(g) : null };
    r.writeHead(yanit.durum, { "content-type": yanit.durum === 200 && g ? "text/event-stream" : "application/json" }); r.end(yanit.metin);
  });
  await new Promise<void>((c) => sunucu.listen(0, "127.0.0.1", c));
  taban = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/v1`;
});
afterAll(() => { sunucu.close(); });
const olay = (type: string, v: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...v })}\n\n`;
const parca = (...l: object[]) => `${l.map((x) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", ...x })}\n\n`).join("")}data: [DONE]\n\n`;
const oge = (id: string) => ({ type: "reasoning", id, summary: [], encrypted_content: "sifreli" });
/** Claude ile başlamış, sonra başka modele geçmiş sohbet */
const gecmis: Mesaj[] = [
  { role: "user", content: [{ type: "text", text: "ilk" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } }] },
  { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "z" }, { type: "muhakeme", model: "gpt-6.2-sol", oge: oge("r0") }, { type: "muhakeme", model: "gpt-6.3-astra", oge: oge("r1") }, { type: "text", text: "bakıyorum" }, { type: "tool_use", id: "toolu_1", name: "firmalar", input: { yerler: true } }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "2 firma" }, { type: "text", text: "devam" }] },
];
const uret = (yerel: boolean, model: string, metin: (p: string) => void = () => {}) => openaiSaglayici({ anahtar: "sahte", adres: taban, model, yerel })
  .uret({ sistem: "Yönerge", araclar: [{ ad: "firmalar", aciklama: "a", girdi: { type: "object", properties: {} } }], mesajlar: gecmis, sinyal: new AbortController().signal, metin });

describe("OpenAI", () => {
  it("geçmişi çevirir, yalnız kendi muhakemesini geri yollar, araç çağrısını döndürür", async () => {
    yanit = { durum: 200, metin: olay("response.output_text.delta", { delta: "Bakıyorum" }) + olay("response.completed", { response: { model: "gpt-6.2-sol", status: "completed", usage: { input_tokens: 20, output_tokens: 3, input_tokens_details: { cached_tokens: 5 } }, output: [oge("r2"), { type: "message", content: [{ type: "output_text", text: "Bakıyorum" }] }, { type: "function_call", id: "fc", call_id: "call_1", name: "firmalar", arguments: "{\"a\":1}" }] } }) };
    const p: string[] = [];
    const y = await uret(false, "gpt-6.2-sol", (x) => p.push(x));
    expect(p).toEqual(["Bakıyorum"]);
    expect(y).toMatchObject({ durma: "arac", kullanim: { girdi: 15, cikti: 3, onbellek: 5 } });
    expect(y.bloklar).toEqual([{ type: "muhakeme", model: "gpt-6.2-sol", oge: oge("r2") }, { type: "text", text: "Bakıyorum" }, { type: "tool_use", id: "call_1", name: "firmalar", input: { a: 1 } }]);
    expect(son.yol).toBe("/v1/responses");
    expect(son.govde).toMatchObject({ store: false, instructions: "Yönerge", include: ["reasoning.encrypted_content"], tools: [{ type: "function", name: "firmalar", strict: false }] });
    expect(son.govde.input).toEqual([
      { role: "user", content: [{ type: "input_text", text: "ilk" }, { type: "input_image", image_url: "data:image/jpeg;base64,AAAA", detail: "auto" }] },
      oge("r0"), { role: "assistant", content: "bakıyorum" }, { type: "function_call", call_id: "toolu_1", name: "firmalar", arguments: "{\"yerler\":true}" },
      { type: "function_call_output", call_id: "toolu_1", output: "2 firma" }, { role: "user", content: [{ type: "input_text", text: "devam" }] },
    ]);
  });
  it("yalnız araç kullanabilen sohbet modellerini listeler", async () => {
    yanit = { durum: 200, metin: JSON.stringify({ object: "list", data: ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-4o", "gpt-6-realtime", "text-embedding-3", "gpt-6.2-sol-2026-08-01"].map((id) => ({ id })) }) };
    expect(await openaiModelleri({ anahtar: "x", adres: taban })).toEqual(["gpt-6.3-astra", "gpt-6.2-sol"]);
  });
  it.each([[401, "invalid_api_key", "anahtar"], [404, "model_not_found", "model"], [400, "context_length_exceeded", "hata"]])("hata %i %s", async (durum, code, kod) => {
    yanit = { durum, metin: JSON.stringify({ error: { message: "x", code } }) };
    await expect(uret(false, "m")).rejects.toMatchObject({ name: "SaglayiciHatasi", kod });
  });
});

describe("yerel model", () => {
  it("parça parça gelen araç çağrısını birleştirir, tekil kimlik verir", async () => {
    yanit = { durum: 200, metin: parca(
      { choices: [{ index: 0, delta: { content: "Bir " } }] }, { choices: [{ index: 0, delta: { content: "dakika" } }] },
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "aynı", function: { name: "firmalar", arguments: "{\"a\"" } }] } }] }, { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: ":1}" } }] } }] },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }, { choices: [], usage: { prompt_tokens: 9, completion_tokens: 2, total_tokens: 11 } }) };
    const y = await uret(true, "gemma4:12b");
    expect(y).toMatchObject({ durma: "arac", kullanim: { girdi: 9, cikti: 2, onbellek: 0 }, bloklar: [{ type: "text", text: "Bir dakika" }, { type: "tool_use", id: expect.stringMatching(/^call_[0-9a-f]{32}$/), name: "firmalar", input: { a: 1 } }] });
    expect(son.yol).toBe("/v1/chat/completions");
    expect(son.govde.messages).toEqual([
      { role: "system", content: "Yönerge" }, { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }, { type: "text", text: "ilk" }] },
      { role: "assistant", content: "bakıyorum", tool_calls: [{ id: "toolu_1", type: "function", function: { name: "firmalar", arguments: "{\"yerler\":true}" } }] },
      { role: "tool", tool_call_id: "toolu_1", content: "2 firma" }, { role: "user", content: "devam" },
    ]);
  });
  it("ekran kartsız makinedeki modelden düşünmesiz ve kısa yanıt ister, ötekilerden istemez", async () => {
    yanit = { durum: 200, metin: parca({ choices: [{ index: 0, delta: { content: "uzun" }, finish_reason: "length" }] }) };
    const dene = (hafif: boolean) => openaiSaglayici({ adres: taban, model: "qwen3.5:4b", yerel: true, hafif }).uret({ sistem: "Y", araclar: [], mesajlar: [{ role: "user", content: [{ type: "text", text: "s" }] }], sinyal: new AbortController().signal, metin: () => {} });
    expect((await dene(true)).durma).toBe("sinir");
    expect(son.govde).toMatchObject({ reasoning_effort: "none", max_tokens: 1500 });
    await dene(false);
    expect(son.govde).not.toHaveProperty("reasoning_effort"); expect(son.govde).not.toHaveProperty("max_tokens");
  });
  it("kapalı bilgisayar ve araçsız model anlaşılır söylenir", async () => {
    yanit = { durum: 400, metin: JSON.stringify({ error: { message: "registry.ollama.ai/library/x does not support tools" } }) };
    await expect(uret(true, "x")).rejects.toMatchObject({ kod: "model" });
    await expect(openaiModelleri({ adres: "http://127.0.0.1:1/v1", yerel: true })).rejects.toMatchObject({ kod: "baglanti" });
  });
});
