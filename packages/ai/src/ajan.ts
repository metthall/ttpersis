/**
 * Claude Agent çalıştırıcısı (resmî @anthropic-ai/claude-agent-sdk): uzun, çok adımlı işler. İşi parçalara böler, alt görevleri
 * aynı anda yürütebilir, uzayan işte kendi geçmişini özetler. Kısa sorular `dongu.ts` ile yanıtlanır.
 *
 * Sınırlar: SDK'nın dosya, komut ve internet araçları KAPALIDIR; ajan yalnız programın okuyan araçlarını görür. Ayrı bir süreçte,
 * boş bir geçici klasörde ve sunucunun ayarları (veritabanı parolası gibi) verilmeden çalışır; klasör iş bitince silinir.
 * Bağlantı ya API anahtarıyla ya da üyelik belirteciyledir (`claude setup-token`). Üyelik belirteciyle yalnız üyelik SAHİBİNİN istekleri
 * gönderilebilir; başkalarının isteklerini üyelikten geçirmek yasaktır (Anthropic kuralı). Bunu `rotalar/ai.ts` tek kullanıcıya bağlayarak zorlar.
 */
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKUserMessage, SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import type { AracCagrisi, AracSonucu } from "./dongu.js";
import { SaglayiciHatasi, type Blok, type Durma, type Kullanim, type Mesaj } from "./saglayici.js";

type Sekil = SdkMcpToolDefinition["inputSchema"];
export interface AjanAraci { ad: string; aciklama: string; /** zod alanları (Claude Agent) */ sekil: Sekil; /** JSON Schema (ChatGPT) */ girdi: Record<string, unknown> }
export interface AjanIstegi {
  sistem: string;
  araclar: AjanAraci[];
  /** Önceki konuşmanın ekranda görünen yazısı */
  onceki: Array<{ rol: "user" | "assistant"; metin: string }>;
  ileti: Blok[];
  /** Önceki iletilere eklenmiş görüntüler */
  oncekiGoruntuler?: Blok[];
  sinyal: AbortSignal;
  metin(parca: string): void;
  /** Ajan bir alt görev başlattı. */
  altGorev(ad: string): void;
  aracYurut(c: AracCagrisi): Promise<AracSonucu>;
}
/** `mesajlar` sohbet geçmişine eklenir; sonraki kısa sorular da bu bilgiyi görür. */
export interface AjanSonucu { mesajlar: Mesaj[]; durma: Exclude<Durma, "arac">; model: string; kullanim: Kullanim }
export interface Ajan { calistir(i: AjanIstegi): Promise<AjanSonucu> }

const SUNUCU = "ttpersis", ALT_AJAN = "inceleyici";
const EN_COK_ADIM = 80, ONCEKI_SINIRI = 60_000, SAKLAMA_SINIRI = 300_000;

const AJAN_YONERGESI = `

# Uzun iş biçimi
Bu iş çok adımlı olabilir. Önce kısaca planla, sonra bitene kadar ilerle.
- İş firma, dönem ya da konuya göre birbirinden bağımsız parçalara bölünüyorsa her parçayı ayrı bir "${ALT_AJAN}" alt görevine ver ve bunları aynı anda başlat. Tek araçla görülebilecek iş için alt görev açma.
- Alt göreve firma, dönem, bakılacak konu ve istediğin sonuç biçimini açıkça yaz; konuşmayı görmez.
- Bitirmeden önce önemli rakamları kaynağından bir kez daha doğrula. Bakamadığın yer kaldıysa yaz.
- Ara notları kısa tut; sonuç son yanıtta eksiksiz olsun.`;
const ALT_EK = `

# Alt görev
Sana verilen parçayı incele ve sonucu görevi verene bildir. Rakamları, kişi ve firma adlarını, dönemi ve bakamadığın yerleri yaz. Kullanıcıya soru soramazsın.`;

export type AjanKimligi = { anahtar: string } | { uyelik: string };

/** Alt sürece yalnız çalışması için gerekenler gider; veritabanı parolası ve TT_ ayarları GİTMEZ. */
export function temelOrtam(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const gecen = /^(path|pathext|systemroot|systemdrive|windir|comspec|lang|https?_proxy|no_proxy|node_extra_ca_certs|ssl_cert_file|number_of_processors|processor_architecture)$/i;
  return Object.fromEntries(Object.entries(env).filter((x): x is [string, string] => gecen.test(x[0]) && x[1] !== undefined));
}
export function ajanOrtami(kimlik: AjanKimligi, klasor: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return {
    ...temelOrtam(env), ...("anahtar" in kimlik ? { ANTHROPIC_API_KEY: kimlik.anahtar } : { CLAUDE_CODE_OAUTH_TOKEN: kimlik.uyelik }),
    CLAUDE_CONFIG_DIR: join(klasor, "ayar"), HOME: klasor, USERPROFILE: klasor, APPDATA: klasor, LOCALAPPDATA: klasor, TMPDIR: klasor, TEMP: klasor, TMP: klasor,
    CLAUDE_AGENT_SDK_CLIENT_APP: "tt-persis", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    // Alt görevler arka plana atılırsa ana yanıt onları beklemeden bitebilir.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", MAX_MCP_OUTPUT_TOKENS: "100000", CLAUDE_CODE_MAX_RETRIES: "4",
  };
}

const HATALAR: Partial<Record<string, SaglayiciHatasi>> = Object.fromEntries(([
  ["authentication_failed", "anahtar", "Yapay zekâ servisi anahtarı kabul etmedi. Anahtarın doğru ve geçerli olduğunu denetleyin."],
  ["billing_error", "anahtar", "Yapay zekâ hesabında bakiye kalmamış."],
  ["model_not_found", "model", "Seçili model bulunamadı. Sunucudaki TT_AI_MODEL ayarını denetleyin."],
  ["rate_limit", "yogun", "Yapay zekâ servisi şu an yoğun ya da kullanım sınırına ulaşıldı. Biraz sonra yeniden deneyin."],
  ["overloaded", "yogun", "Yapay zekâ servisi şu an yoğun ya da kullanım sınırına ulaşıldı. Biraz sonra yeniden deneyin."],
] as const).map(([k, kod, m]) => [k, new SaglayiciHatasi(kod, m)]));

const UYELIK_HATASI = new SaglayiciHatasi("anahtar", "Claude üyeliği kabul edilmedi ya da belirtecin süresi doldu. \"claude setup-token\" ile yenisini alın.");

/** Ajanın okudukları, sohbetin sonraki sorularında da kullanılabilsin diye araç çağrısı + sonucu olarak saklanır. */
export function ajanGecmisi(cagrilar: ReadonlyArray<{ ad: string; girdi: unknown; sonuc: AracSonucu }>, metin: string): Mesaj[] {
  let kalan = SAKLAMA_SINIRI;
  const l = cagrilar.map((c) => {
    const sigar = c.sonuc.metin.length <= kalan;
    if (sigar) kalan -= c.sonuc.metin.length;
    return { id: `toolu_${randomUUID().replaceAll("-", "")}`, c, icerik: sigar ? c.sonuc.metin : "(Sonuç uzun olduğu için saklanmadı; gerekiyorsa yeniden oku.)" };
  });
  return [
    ...(l.length ? [
      { role: "assistant" as const, content: l.map(({ id, c }): Blok => ({ type: "tool_use", id, name: c.ad, input: c.girdi })) },
      { role: "user" as const, content: l.map(({ id, c, icerik }): Blok => ({ type: "tool_result", tool_use_id: id, content: icerik, ...(c.sonuc.hata ? { is_error: true } : {}) })) },
    ] : []),
    ...(metin ? [{ role: "assistant" as const, content: [{ type: "text", text: metin }] }] : []),
  ];
}

export function istemMetni(i: Pick<AjanIstegi, "onceki" | "ileti">): string {
  let onceki = i.onceki.map((m) => `${m.rol === "user" ? "Kullanıcı" : "Asistan"}: ${m.metin}`).join("\n\n");
  if (onceki.length > ONCEKI_SINIRI) onceki = `(başı kesildi) ${onceki.slice(-ONCEKI_SINIRI)}`;
  return [...(onceki ? [`<onceki_konusma>\n${onceki}\n</onceki_konusma>`] : []), ...i.ileti.filter((b) => b.type === "text").map((b) => String(b.text ?? ""))].join("\n\n");
}

const gorsel = (l: readonly Blok[] = []): Blok[] => l.filter((b) => b.type === "image");
/** Görüntü varsa istem blok blok gider; akış iş bitene dek açık tutulur, yoksa SDK araç bağlantısını erken kapatır. */
async function* goruntuluIstem(i: AjanIstegi, bitti: Promise<void>): AsyncGenerator<SDKUserMessage> {
  const onceki = gorsel(i.oncekiGoruntuler), yeni = gorsel(i.ileti);
  const content = [...(onceki.length ? [{ type: "text", text: "Önceki iletilerdeki görüntüler:" }, ...onceki] : []), ...(yeni.length ? [{ type: "text", text: "Bu iletiye eklenen görüntüler:" }, ...yeni] : []), { type: "text", text: istemMetni(i) }];
  yield { type: "user", message: { role: "user", content: content as never }, parent_tool_use_id: null };
  await bitti;
}

export function claudeAjani(ayar: { kimlik: AjanKimligi; model: string; ortam?: Record<string, string> }): Ajan {
  return {
    async calistir(i) {
      i.sinyal.throwIfAborted();
      // İlk kullanımda yüklenir; asistan kullanılmıyorsa sunucunun açılışını ağırlaştırmaz.
      const { createSdkMcpServer, query, tool } = await import("@anthropic-ai/claude-agent-sdk");
      const klasor = await mkdtemp(join(tmpdir(), "ttpersis-ajan-")), calisma = join(klasor, "is");
      await mkdir(calisma);
      const kontrol = new AbortController(), kes = () => kontrol.abort();
      i.sinyal.addEventListener("abort", kes, { once: true });

      const cagrilar: Array<{ ad: string; girdi: unknown; sonuc: AracSonucu }> = [], yazilar = new Map<string, string>();
      const adlar = i.araclar.map((a) => `mcp__${SUNUCU}__${a.ad}`);
      let hata: SaglayiciHatasi | undefined, bitir!: () => void;
      const bitti = new Promise<void>((c) => { bitir = c; });
      const hataBul = (kod: string) => (kod === "authentication_failed" && "uyelik" in ayar.kimlik ? UYELIK_HATASI : HATALAR[kod] ?? new SaglayiciHatasi("hata", "Yapay zekâ servisi hata verdi. Yeniden deneyin."));
      try {
        const akis = query({
          prompt: gorsel(i.ileti).length || gorsel(i.oncekiGoruntuler).length ? goruntuluIstem(i, bitti) : istemMetni(i),
          options: {
            abortController: kontrol, cwd: calisma, env: { ...ajanOrtami(ayar.kimlik, klasor), ...ayar.ortam },
            model: ayar.model, effort: "high", maxTurns: EN_COK_ADIM, systemPrompt: i.sistem + AJAN_YONERGESI,
            tools: ["Agent"], allowedTools: [`Agent(${ALT_AJAN})`, ...adlar], permissionMode: "dontAsk",
            settingSources: [], strictMcpConfig: true, persistSession: false, verbatimPrompts: true, includePartialMessages: true,
            agents: { [ALT_AJAN]: { description: "Bir firma, dönem ya da konuyu programın verisinden inceleyip bulguları bildirir. Bağımsız parçalar için aynı anda birden çok kez kullanılabilir.", prompt: i.sistem + ALT_EK, tools: adlar, maxTurns: 40 } },
            mcpServers: {
              [SUNUCU]: createSdkMcpServer({
                name: SUNUCU, alwaysLoad: true,
                tools: i.araclar.map((a) => ({ ...tool(a.ad, a.aciklama, a.sekil, async (girdi) => {
                  if (kontrol.signal.aborted) return { content: [{ type: "text", text: "Durduruldu" }], isError: true };
                  const sonuc = await i.aracYurut({ id: randomUUID(), ad: a.ad, girdi });
                  cagrilar.push({ ad: a.ad, girdi, sonuc });
                  return { content: [{ type: "text", text: sonuc.metin }], isError: sonuc.hata };
                }, { annotations: { readOnlyHint: true } }),
                  // Yoksa SDK uzun sonucu dosyaya yazıp yalnız başını gösterir; ajanın dosya aracı olmadığı için gerisini okuyamaz.
                  _meta: { "anthropic/maxResultSizeChars": 200_000 } })),
              }),
            },
          },
        });
        for await (const m of akis) {
          if (m.type === "system" && m.subtype === "api_retry" && (m.error === "authentication_failed" || m.error === "billing_error")) {
            // Yeniden denemek düzeltmez; kullanıcı bekletilmez.
            throw hataBul(m.error);
          } else if (m.type === "stream_event") {
            const o = m.event;
            if (!m.parent_tool_use_id && o.type === "content_block_delta" && o.delta.type === "text_delta") i.metin(o.delta.text);
          } else if (m.type === "assistant" && !m.parent_tool_use_id) {
            // Geri çevrilip yedek modelle yenilenen yanıtın ilk hâli geçmişe girmez.
            for (const u of m.supersedes ?? []) yazilar.delete(u);
            if (m.error) { hata = hataBul(m.error); continue; }
            for (const b of m.message.content) {
              if (b.type === "text" && b.text) yazilar.set(m.uuid, (yazilar.get(m.uuid) ?? "") + b.text);
              else if (b.type === "tool_use" && b.name === "Agent") i.altGorev(String((b.input as { description?: unknown }).description ?? "İnceleme"));
            }
          } else if (m.type === "result") {
            if (i.sinyal.aborted) break;
            const u = Object.values(m.modelUsage);
            const topla = (f: (x: (typeof u)[number]) => number) => u.reduce((t, x) => t + f(x), 0);
            const kullanim = { girdi: topla((x) => x.inputTokens + x.cacheCreationInputTokens), cikti: topla((x) => x.outputTokens), onbellek: topla((x) => x.cacheReadInputTokens) };
            if (m.stop_reason === "refusal") return { mesajlar: [], durma: "ret", model: ayar.model, kullanim };
            const sinir = m.subtype === "error_max_turns" || m.stop_reason === "max_tokens";
            if (m.is_error && !sinir) throw hata ?? new SaglayiciHatasi("hata", "Yapay zekâ servisi hata verdi. Yeniden deneyin.");
            return { mesajlar: ajanGecmisi(cagrilar, [...yazilar.values()].join("\n\n")), durma: sinir ? "sinir" : "bitti", model: ayar.model, kullanim };
          }
        }
        i.sinyal.throwIfAborted();
        throw hata ?? new SaglayiciHatasi("hata", "Yanıt tamamlanamadı. Yeniden deneyin.");
      } catch (e) {
        i.sinyal.throwIfAborted();
        throw e instanceof SaglayiciHatasi ? e : hata ?? e;
      } finally {
        i.sinyal.removeEventListener("abort", kes);
        bitir();
        kontrol.abort();
        // Windows'ta alt süreç kapanana dek dosyalar kilitli kalabilir.
        await rm(klasor, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
      }
    },
  };
}
