/**
 * Asistanın kullanabileceği modeller. Üç kaynaktan toplanır:
 *   1. Sunucudaki dosyalar (Claude API anahtarı, kişisel Claude üyeliği): `ortamSaglayicisi`.
 *   2. Kişisel ChatGPT üyeliği: YALNIZ `TT_AI_UYELIK_KULLANICI` hesabı görür ve kullanır.
 *   3. AI > Modeller ekranından eklenen bağlantılar (`ai_baglanti`): Claude API, OpenAI API, yerel model; `ai.kullan` izni olan herkes.
 * Modeli kullanıcı her soruda kendisi seçer; bir model yanıt vermezse program kendiliğinden başkasına geçmez.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ChatgptUyeligi, claudeAjani, claudeSaglayici, openaiSaglayici, SaglayiciHatasi, VARSAYILAN_MODEL, type Ajan, type Saglayici } from "@bordro/ai";
import { sunucuKok, type Havuz } from "@bordro/db-pg";
import { alanCoz } from "../kaynak/gizli.js";
import type { Log } from "../log.js";

export const TURLER = ["claude", "openai", "yerel"] as const;
export type BaglantiTuru = (typeof TURLER)[number];
export interface AiBaglanti { id: number; tur: BaglantiTuru; ad: string; adres: string | null; anahtar: string | null; modeller: string[]; etkin: boolean }

/** `hizli` yoksa model yalnız ajan olarak çalışır (üyelikler). `ajan` yoksa "Uzun iş" sunulmaz. */
export interface ModelSecenegi { id: string; ad: string; servis: string; model: string; uyelikle: boolean; /** Sunucunun kendi işlemcisinde çalışan yerel model (hafif.ts) */ hafif?: boolean; hizli?: () => Saglayici; ajan?: Ajan }

export const uyelikSahibi = (env = process.env): string => env.TT_AI_UYELIK_KULLANICI?.trim() || "admin";
export const sahibiMi = (kullaniciAdi: string): boolean => uyelikSahibi().toLowerCase() === kullaniciAdi.toLowerCase();

/** Dosyada anahtar ya da belirteç yoksa null. */
export function ortamSaglayicisi(env = process.env): Saglayici | null {
  const anahtar = env.TT_ANTHROPIC_API_KEY?.trim(), model = env.TT_AI_MODEL?.trim() || undefined;
  const belirtec = env.TT_CLAUDE_OAUTH_TOKEN?.trim();
  const uyelik = belirtec ? { kullanici: uyelikSahibi(env), ajan: claudeAjani({ kimlik: { uyelik: belirtec }, model: model ?? VARSAYILAN_MODEL }) } : undefined;
  if (anahtar) return { ...claudeSaglayici({ anahtar, model }), uyelik };
  return uyelik ? { model: model ?? VARSAYILAN_MODEL, uyelik, yalnizUyelik: true, uret: () => Promise.reject(new SaglayiciHatasi("anahtar", "Bu biçim için API anahtarı gerekir.")) } : null;
}

/** ChatGPT oturumunun klasörü: git'e girmeyen `config/secrets` altında. */
export const chatgptUyeligi = (env = process.env): ChatgptUyeligi =>
  new ChatgptUyeligi(env.TT_CHATGPT_KLASOR?.trim() || join(sunucuKok(fileURLToPath(new URL("../../../..", import.meta.url)), env), "config", "secrets", "integrations", "chatgpt"));

export const baglantilar = async (db: Pick<Havuz, "query">, id?: number): Promise<AiBaglanti[]> =>
  (await db.query<AiBaglanti>(`SELECT id::int AS id, tur, ad, adres, anahtar, modeller, etkin FROM ai_baglanti ${id === undefined ? "" : "WHERE id = $1"} ORDER BY id`, id === undefined ? [] : [id])).rows;

export function anahtariCoz(b: Pick<AiBaglanti, "id" | "anahtar">): string | undefined {
  if (!b.anahtar) return undefined;
  try { return alanCoz(b.anahtar, `ai:${b.id}`); }
  catch { throw new SaglayiciHatasi("anahtar", "Kayıtlı anahtar açılamadı. AI > Modeller ekranında bağlantıyı düzenleyip anahtarı yeniden yazın."); }
}
/** Adres sunucunun kendisiyse model bu bilgisayarın işlemcisinde çalışır: kısa düzen kullanılır (hafif.ts). */
export const hafifMi = (b: Pick<AiBaglanti, "tur" | "adres">): boolean => b.tur === "yerel" && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(b.adres ? new URL(b.adres).hostname : "");
export function baglantiSaglayicisi(b: AiBaglanti, model: string): Saglayici {
  const anahtar = anahtariCoz(b);
  return b.tur === "claude" ? claudeSaglayici({ anahtar: anahtar ?? "", model }) : openaiSaglayici({ anahtar, adres: b.adres ?? undefined, model, yerel: b.tur === "yerel", hafif: hafifMi(b) });
}

/** ChatGPT geç yanıt verirse asistan paneli onu beklemez. */
const CHATGPT_BEKLEME = 8_000;

export async function kisininModelleri(c: { db: Havuz; ai: Saglayici | null; chatgpt: ChatgptUyeligi; log: Log }, kullaniciAdi: string): Promise<ModelSecenegi[]> {
  const l: ModelSecenegi[] = [], ai = c.ai;
  if (ai) {
    const uyelikle = ai.uyelik !== undefined && ai.uyelik.kullanici.toLowerCase() === kullaniciAdi.toLowerCase();
    const hizli = ai.yalnizUyelik ? undefined : () => ai, ajan = uyelikle ? ai.uyelik!.ajan : hizli ? ai.ajan : undefined;
    if (hizli || ajan) l.push({ id: "claude", ad: ai.model, servis: hizli ? "Claude" : "Claude üyeliği", model: ai.model, uyelikle, hizli, ajan });
  }
  if (sahibiMi(kullaniciAdi) && c.chatgpt.girisVar) {
    let saat: NodeJS.Timeout | undefined;
    const modeller = await Promise.race([c.chatgpt.modeller(), new Promise<never>((_, red) => { saat = setTimeout(() => red(new Error("süre doldu")), CHATGPT_BEKLEME); })])
      .catch((e) => { c.log("hata", "ChatGPT modelleri alınamadı", { hata: (e as Error).message }); return []; })
      .finally(() => clearTimeout(saat));
    for (const m of modeller) l.push({ id: `chatgpt:${m.id}`, ad: m.ad, servis: "ChatGPT üyeliği", model: m.id, uyelikle: true, ajan: c.chatgpt.ajan(m.id) });
  }
  for (const b of await baglantilar(c.db)) {
    if (!b.etkin) continue;
    for (const model of b.modeller) {
      // Claude Agent yalnız Claude ile çalışır; ajan anahtarı ancak iş başlayınca çözülür.
      const ajan: Ajan | undefined = b.tur === "claude" ? { calistir: (i) => baglantiSaglayicisi(b, model).ajan!.calistir(i) } : undefined;
      l.push({ id: `${b.id}:${model}`, ad: model, servis: b.ad, model, uyelikle: false, hafif: hafifMi(b), hizli: () => baglantiSaglayicisi(b, model), ajan });
    }
  }
  return l;
}
