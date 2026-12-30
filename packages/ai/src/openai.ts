/**
 * OpenAI API ve yerel modeller (resmî `openai` SDK).
 * - OpenAI: Responses API. Muhakeme öğeleri şifreli gelir, geçmişte `muhakeme` bloğu olarak durur ve yalnız aynı modele geri gider.
 * - Yerel (Ollama, LM Studio ve ChatGPT ile aynı dili konuşan servisler): Chat Completions; bu servislerin hepsinde ortak olan uç budur.
 * Geçmiş Claude biçimindedir (saglayici.ts); burada çevrilir. Sohbet ortasında model değişebilir.
 */
import { randomUUID } from "node:crypto";
import OpenAI, { APIConnectionError, APIError } from "openai";
import { SaglayiciHatasi, type Blok, type Mesaj, type ModelIstegi, type ModelYaniti, type Saglayici } from "./saglayici.js";

export interface OpenAiAyari { anahtar?: string; adres?: string; model: string; yerel?: boolean; /** Ekran kartsız makinede küçük model: düşünmeden ve kısa yanıtlar */ hafif?: boolean }
const EN_COK_CIKTI = 32_000, HAFIF_CIKTI = 1_500;
export const MUHAKEME = "muhakeme";

const istemciKur = (a: Pick<OpenAiAyari, "anahtar" | "adres" | "yerel">): OpenAI =>
  // Yerel model büyük bir soruyu dakikalarca okuyabilir.
  new OpenAI({ apiKey: a.anahtar || "yerel", baseURL: a.adres || undefined, organization: null, project: null, maxRetries: a.yerel ? 0 : 2, timeout: a.yerel ? 30 * 60_000 : 10 * 60_000 });

export function openaiHatasi(e: unknown, yerel = false): unknown {
  if (e instanceof APIConnectionError) return new SaglayiciHatasi("baglanti", yerel ? "Yerel modele ulaşılamadı. Modelin çalıştığı bilgisayarın ve programın açık olduğunu denetleyin." : "OpenAI'ye ulaşılamadı. Sunucunun internet bağlantısını denetleyin.");
  if (!(e instanceof APIError)) return e;
  const s = e.status, kod = e.code ?? "";
  if (kod === "context_length_exceeded" || /context (length|window|size)|too many tokens/i.test(e.message)) return new SaglayiciHatasi("hata", "Sohbet bu modelin okuyabileceğinden uzun. Yeni bir sohbet açın ya da başka model seçin.");
  if (s === 401 || s === 403) return new SaglayiciHatasi("anahtar", yerel ? "Yerel model servisi anahtarı kabul etmedi." : "OpenAI anahtarı kabul etmedi. AI > Modeller ekranından yenileyin.");
  if (s === 404 || kod === "model_not_found") return new SaglayiciHatasi("model", "Seçili model bu serviste bulunamadı. AI > Modeller ekranını denetleyin.");
  if (kod === "insufficient_quota") return new SaglayiciHatasi("anahtar", "OpenAI hesabında bakiye kalmamış.");
  if (s === 429 || s === 503) return new SaglayiciHatasi("yogun", "Model servisi şu an yoğun ya da kullanım sınırına ulaşıldı. Biraz sonra yeniden deneyin.");
  if (yerel && /does not support tools/i.test(e.message)) return new SaglayiciHatasi("model", "Bu yerel model araç kullanamıyor. Araç destekleyen bir model seçin.");
  return new SaglayiciHatasi("hata", "Model servisi hata verdi. Yeniden deneyin ya da başka model seçin.");
}

const veriAdresi = (b: Blok): string => { const s = b.source as { media_type: string; data: string }; return `data:${s.media_type};base64,${s.data}`; };
const girdiCoz = (metin: string): unknown => { try { return JSON.parse(metin || "{}") as unknown; } catch { return {}; } };

export function responsesGirdisi(mesajlar: readonly Mesaj[], model: string): OpenAI.Responses.ResponseInputItem[] {
  const c: OpenAI.Responses.ResponseInputItem[] = [];
  for (const m of mesajlar) {
    const icerik: OpenAI.Responses.ResponseInputContent[] = [];
    for (const b of m.content) {
      if (b.type === "tool_result") c.push({ type: "function_call_output", call_id: String(b.tool_use_id), output: String(b.content) });
      else if (b.type === "tool_use") c.push({ type: "function_call", call_id: String(b.id), name: String(b.name), arguments: JSON.stringify(b.input ?? {}) });
      else if (b.type === MUHAKEME && b.model === model) c.push(b.oge as OpenAI.Responses.ResponseReasoningItem);
      else if (b.type === "text" && b.text) { if (m.role === "assistant") c.push({ role: "assistant", content: String(b.text) }); else icerik.push({ type: "input_text", text: String(b.text) }); }
      else if (b.type === "image") icerik.push({ type: "input_image", image_url: veriAdresi(b), detail: "auto" });
    }
    if (icerik.length) c.push({ role: "user", content: icerik });
  }
  return c;
}

export function sohbetGirdisi(sistem: string, mesajlar: readonly Mesaj[]): OpenAI.Chat.ChatCompletionMessageParam[] {
  const c: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: "system", content: sistem }];
  for (const m of mesajlar) {
    const metin = m.content.filter((b) => b.type === "text" && b.text).map((b) => String(b.text)).join("\n\n");
    if (m.role === "assistant") {
      const cagri = m.content.filter((b) => b.type === "tool_use").map((b) => ({ id: String(b.id), type: "function" as const, function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) } }));
      if (metin || cagri.length) c.push({ role: "assistant", content: metin || null, ...(cagri.length ? { tool_calls: cagri } : {}) });
      continue;
    }
    for (const b of m.content) if (b.type === "tool_result") c.push({ role: "tool", tool_call_id: String(b.tool_use_id), content: String(b.content) });
    const gorsel = m.content.filter((b) => b.type === "image");
    if (gorsel.length) c.push({ role: "user", content: [...gorsel.map((b) => ({ type: "image_url" as const, image_url: { url: veriAdresi(b) } })), { type: "text", text: metin }] });
    else if (metin) c.push({ role: "user", content: metin });
  }
  return c;
}

async function responsesUret(istemci: OpenAI, model: string, i: ModelIstegi): Promise<ModelYaniti> {
  const akis = await istemci.responses.create({
    model, instructions: i.sistem, input: responsesGirdisi(i.mesajlar, model), stream: true, store: false, max_output_tokens: EN_COK_CIKTI, include: ["reasoning.encrypted_content"],
    tools: i.araclar.map((a) => ({ type: "function", name: a.ad, description: a.aciklama, parameters: a.girdi, strict: false })),
  }, { signal: i.sinyal });
  let son: OpenAI.Responses.Response | undefined;
  for await (const o of akis) {
    if (o.type === "response.output_text.delta") i.metin(o.delta);
    else if (o.type === "response.completed" || o.type === "response.incomplete") son = o.response;
    else if (o.type === "response.failed" || o.type === "error") {
      const kod = o.type === "error" ? o.code : o.response.error?.code;
      throw new SaglayiciHatasi(kod === "rate_limit_exceeded" ? "yogun" : "hata", kod === "rate_limit_exceeded" ? "OpenAI kullanım sınırına ulaşıldı. Biraz sonra yeniden deneyin." : "OpenAI yanıtı tamamlayamadı. Yeniden deneyin.");
    }
  }
  if (!son) throw new SaglayiciHatasi("hata", "Yanıt yarım kaldı. Yeniden deneyin.");
  const bloklar: Blok[] = [];
  let ret = son.incomplete_details?.reason === "content_filter";
  for (const o of son.output) {
    if (o.type === "reasoning" && o.encrypted_content) bloklar.push({ type: MUHAKEME, model, oge: { type: "reasoning", id: o.id, summary: o.summary, encrypted_content: o.encrypted_content } });
    else if (o.type === "function_call") bloklar.push({ type: "tool_use", id: o.call_id, name: o.name, input: girdiCoz(o.arguments) });
    else if (o.type === "message") for (const p of o.content) { if (p.type === "output_text") { if (p.text) bloklar.push({ type: "text", text: p.text }); } else ret = true; }
  }
  const onbellek = son.usage?.input_tokens_details?.cached_tokens ?? 0;
  return {
    bloklar, model: son.model || model, durma: ret ? "ret" : son.status === "incomplete" ? "sinir" : bloklar.some((b) => b.type === "tool_use") ? "arac" : "bitti",
    kullanim: { girdi: (son.usage?.input_tokens ?? 0) - onbellek, cikti: son.usage?.output_tokens ?? 0, onbellek },
  };
}

async function sohbetUret(istemci: OpenAI, model: string, i: ModelIstegi, hafif = false): Promise<ModelYaniti> {
  const akis = await istemci.chat.completions.create({
    model, messages: sohbetGirdisi(i.sistem, i.mesajlar), stream: true, stream_options: { include_usage: true },
    ...(hafif ? { reasoning_effort: "none" as const, max_tokens: HAFIF_CIKTI } : {}),
    ...(i.araclar.length ? { tools: i.araclar.map((a) => ({ type: "function" as const, function: { name: a.ad, description: a.aciklama, parameters: a.girdi } })) } : {}),
  }, { signal: i.sinyal });
  let metin = "", neden: string | null = null, kullanim = { girdi: 0, cikti: 0, onbellek: 0 };
  const cagrilar = new Map<number, { id: string; ad: string; girdi: string }>();
  for await (const p of akis) {
    if (p.usage) { const o = p.usage.prompt_tokens_details?.cached_tokens ?? 0; kullanim = { girdi: p.usage.prompt_tokens - o, cikti: p.usage.completion_tokens, onbellek: o }; }
    const s = p.choices[0];
    if (!s) continue;
    if (s.delta?.content) { metin += s.delta.content; i.metin(s.delta.content); }
    for (const t of s.delta?.tool_calls ?? []) {
      const c = cagrilar.get(t.index) ?? { id: "", ad: "", girdi: "" };
      c.id ||= t.id ?? ""; c.ad += t.function?.name ?? ""; c.girdi += t.function?.arguments ?? "";
      cagrilar.set(t.index, c);
    }
    neden = s.finish_reason ?? neden;
  }
  if (!neden) throw new SaglayiciHatasi("hata", "Yanıt yarım kaldı. Yeniden deneyin.");
  const bloklar: Blok[] = [
    ...(metin ? [{ type: "text", text: metin }] : []),
    // Bazı yerel servisler kimlik vermez ya da her çağrıda aynısını verir; geçmişte tekil olmalıdır.
    ...[...cagrilar.values()].map((c) => ({ type: "tool_use", id: `call_${randomUUID().replaceAll("-", "")}`, name: c.ad, input: girdiCoz(c.girdi) })),
  ];
  return { bloklar, model, kullanim, durma: neden === "length" ? "sinir" : neden === "content_filter" ? "ret" : cagrilar.size ? "arac" : "bitti" };
}

export function openaiSaglayici(ayar: OpenAiAyari): Saglayici {
  const istemci = istemciKur(ayar);
  return {
    model: ayar.model,
    async uret(i) {
      try { return await (ayar.yerel ? sohbetUret(istemci, ayar.model, i, ayar.hafif) : responsesUret(istemci, ayar.model, i)); }
      catch (e) { i.sinyal.throwIfAborted(); throw openaiHatasi(e, ayar.yerel); }
    },
  };
}

/** Servisteki modellerin kimlikleri. OpenAI'de yalnız sohbet edebilen, araç kullanabilen aileler. */
export async function openaiModelleri(ayar: Pick<OpenAiAyari, "anahtar" | "adres" | "yerel">): Promise<string[]> {
  try {
    const l: string[] = [];
    for await (const m of istemciKur({ ...ayar }).models.list({ timeout: 15_000 })) l.push(m.id);
    if (ayar.yerel) return l.filter((x) => !/embed/i.test(x)).sort();
    return l.filter((x) => /^(gpt-([5-9]|\d\d)|o\d)/.test(x) && !/audio|image|realtime|transcribe|tts|search|codex|chat-latest|-\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse();
  } catch (e) { throw openaiHatasi(e, ayar.yerel); }
}
