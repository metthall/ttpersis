/** Claude sağlayıcısı (resmî @anthropic-ai/sdk). */
import Anthropic, { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { claudeAjani } from "./ajan.js";
import { MUHAKEME } from "./openai.js";
import { SaglayiciHatasi, type Blok, type Durma, type Mesaj, type ModelIstegi, type ModelYaniti, type Saglayici } from "./saglayici.js";

export const VARSAYILAN_MODEL = "claude-opus-5-6";
type Beta = Anthropic.Beta.Messages.BetaMessage;

const DURMA: Partial<Record<string, Durma>> = { end_turn: "bitti", stop_sequence: "bitti", tool_use: "arac", max_tokens: "sinir", model_context_window_exceeded: "sinir", refusal: "ret" };

/**
 * Geçmişe eklenecek bloklar. Model yanıtı yarıda reddedip yedek modele geçilmişse (`fallback` bloğu) sınırdan önceki
 * düşünme ve araç blokları atılır; metin ve sınır bloğu yerinde kalır (API'nin geçmiş kuralı).
 */
export function gecmisBloklari(icerik: readonly Blok[]): Blok[] {
  const sinir = icerik.map((b) => b.type).lastIndexOf("fallback");
  return icerik.filter((b, i) => i >= sinir || b.type === "text" || b.type === "fallback");
}

/** Başka servisin modelinden kalan muhakeme blokları Claude'a gitmez. */
const claudeGecmisi = (l: readonly Mesaj[]): Mesaj[] => l.map((m) => (m.content.some((b) => b.type === MUHAKEME) ? { ...m, content: m.content.filter((b) => b.type !== MUHAKEME) } : m)).filter((m) => m.content.length > 0);

export function hataCevir(e: unknown): unknown {
  if (e instanceof APIConnectionError) return new SaglayiciHatasi("baglanti", "Yapay zekâ servisine ulaşılamadı. Sunucunun internet bağlantısını denetleyin.");
  if (!(e instanceof APIError)) return e;
  const s = e.status;
  if (s === 401 || s === 403) return new SaglayiciHatasi("anahtar", "Yapay zekâ servisi anahtarı kabul etmedi. Anahtarın doğru ve geçerli olduğunu denetleyin.");
  if (s === 404) return new SaglayiciHatasi("model", "Seçili model bulunamadı. AI > Modeller ekranını ya da sunucudaki TT_AI_MODEL ayarını denetleyin.");
  if (s === 429 || s === 529) return new SaglayiciHatasi("yogun", "Yapay zekâ servisi şu an yoğun ya da kullanım sınırına ulaşıldı. Biraz sonra yeniden deneyin.");
  if (s === 400 && /signature|bound to a different conversation/i.test(e.message)) return new SaglayiciHatasi("gecmis", "Sohbet geçmişi yenilenmeli.");
  if (s === 400 && /credit balance/i.test(e.message)) return new SaglayiciHatasi("anahtar", "Yapay zekâ hesabında bakiye kalmamış.");
  return new SaglayiciHatasi("hata", "Yapay zekâ servisi hata verdi. Yeniden deneyin.");
}

export function claudeSaglayici(ayar: { anahtar: string; model?: string; istemci?: Anthropic }): Saglayici {
  const istemci = ayar.istemci ?? new Anthropic({ apiKey: ayar.anahtar });
  const model = ayar.model || VARSAYILAN_MODEL;
  return {
    model,
    ajan: claudeAjani({ kimlik: { anahtar: ayar.anahtar }, model }),
    async uret(i: ModelIstegi): Promise<ModelYaniti> {
      let m: Beta;
      try {
        const akis = istemci.beta.messages.stream({
          model,
          max_tokens: 32_000,
          output_config: { effort: "medium" },
          // Güvenlik süzgeci bir isteği yanlışlıkla geri çevirirse servis aynı isteği yedek modelle sürdürür.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          cache_control: { type: "ephemeral" },
          system: i.sistem,
          tools: i.araclar.map((a) => ({ name: a.ad, description: a.aciklama, input_schema: a.girdi as Anthropic.Beta.Messages.BetaTool.InputSchema })),
          messages: claudeGecmisi(i.mesajlar) as unknown as Anthropic.Beta.Messages.BetaMessageParam[],
        }, { signal: i.sinyal });
        akis.on("text", (p) => i.metin(p));
        m = await akis.finalMessage();
      } catch (e) { throw hataCevir(e); }

      const durma = DURMA[m.stop_reason ?? ""];
      if (!durma) throw new SaglayiciHatasi("hata", "Yapay zekâ yanıtı tamamlanamadı. Yeniden deneyin.");
      const u = m.usage;
      return {
        bloklar: gecmisBloklari(m.content as unknown as Blok[]), durma, model: m.model,
        kullanim: { girdi: u.input_tokens + (u.cache_creation_input_tokens ?? 0), cikti: u.output_tokens, onbellek: u.cache_read_input_tokens ?? 0 },
      };
    },
  };
}

export async function claudeModelleri(anahtar: string): Promise<string[]> {
  try {
    const l: string[] = [];
    for await (const m of new Anthropic({ apiKey: anahtar }).models.list({}, { timeout: 15_000 })) l.push(m.id);
    return l;
  } catch (e) { throw hataCevir(e); }
}
