/**
 * ChatGPT üyeliğiyle çalışan ajan (resmî @openai/codex, `app-server`). Yalnız üyelik SAHİBİNİN istekleri buradan geçer; OpenAI hesabın
 * başkasına kullandırılmasını yasaklar. Bunu sunucu tek kullanıcıya bağlayarak zorlar (apps/server/src/ai/modeller.ts).
 *
 * Sınırlar: Codex'in komut, dosya, internet, tarayıcı, eklenti ve alt ajan araçları KAPALIDIR. İki kilit vardır: AYAR'daki özellikler ve
 * her istekte boş verilen `environments` (çalışma ortamı yoksa Codex komut da dosya işlemi de yürütemez). `test/chatgpt.test.ts` model
 * bunları istese bile yürümediğini gerçek Codex ile sınar. Ajan yalnız programın okuyan araçlarını görür; onları da sunucu yürütür.
 * Oturum bilgisi `klasor` içindedir (config/secrets/integrations/chatgpt); Codex belirteci kendisi yeniler.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ajanGecmisi, istemMetni, temelOrtam, type Ajan, type AjanIstegi, type AjanSonucu } from "./ajan.js";
import type { AracSonucu } from "./dongu.js";
import { SaglayiciHatasi, type Blok, type Kullanim } from "./saglayici.js";

const KAPALI = ["shell_tool", "unified_exec", "multi_agent", "apps", "plugins", "remote_plugin", "image_generation", "goals", "hooks", "browser_use", "computer_use", "in_app_browser", "tool_suggest", "sleep_tool", "view_image", "skill_mcp_dependency_install", "shell_snapshot"];
const AYAR = `# Bu dosyayı TT Persis yazar; elle değiştirmeyin.
forced_login_method = "chatgpt"
cli_auth_credentials_store = "file"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
include_permissions_instructions = false
include_apps_instructions = false
include_environment_context = false
project_doc_max_bytes = 0
check_for_update_on_startup = false
[analytics]
enabled = false
[agents]
enabled = false
[skills.bundled]
enabled = false
[features]
${KAPALI.map((k) => `${k} = false`).join("\n")}
`;
/** Codex modele kapatılamayan iki ileti aracı da tanıtır; programda karşılıkları yoktur. */
const YALNIZ_YANIT = "Kullanıcıya yalnız yanıt metninle yaz; send_message_to_user_async ve request_user_input_async araçlarını kullanma.";
const BOSTA_KAPAT = 10 * 60_000, YANIT_SINIRI = 60_000;

type Nesne = Record<string, unknown>;
interface Bekleyen { coz(v: unknown): void; red(e: Error): void; saat: NodeJS.Timeout }
export interface ChatgptDurumu { bagli: boolean; eposta: string | null; plan: string | null }
export interface ChatgptModeli { id: string; ad: string }
export interface GirisDaveti { adres: string; kod: string }

const hataMetni = new Map<string, SaglayiciHatasi>([
  ["usageLimitExceeded", new SaglayiciHatasi("yogun", "ChatGPT üyeliğinin kullanım sınırı doldu. Sınır yenilenince ya da başka modelle sürdürebilirsiniz.")],
  ["rateLimitExceeded", new SaglayiciHatasi("yogun", "ChatGPT şu an yoğun. Biraz sonra yeniden deneyin.")],
  ["serverOverloaded", new SaglayiciHatasi("yogun", "ChatGPT şu an yoğun. Biraz sonra yeniden deneyin.")],
  ["modelNotFound", new SaglayiciHatasi("model", "Bu model üyeliğinizde yok. Başka model seçin.")],
  ["contextWindowExceeded", new SaglayiciHatasi("hata", "Sohbet bu modelin okuyabileceğinden uzun. Yeni bir sohbet açın.")],
  ["unauthorized", new SaglayiciHatasi("anahtar", "ChatGPT oturumu geçersiz. AI > Modeller ekranından yeniden bağlanın.")],
]);

export class ChatgptUyeligi {
  private surec: ChildProcessWithoutNullStreams | null = null;
  private acilis: Promise<void> | null = null;
  private sira = 0;
  private bekleyen = new Map<number, Bekleyen>();
  /** Sohbet (thread) kimliği → o sohbetin olaylarını dinleyen iş */
  private dinleyen = new Map<string, { olay(ad: string, p: Nesne): void; arac(p: Nesne): Promise<unknown>; koptu(): void }>();
  private bosta: NodeJS.Timeout | null = null;
  private modelBellegi: { son: number; liste: ChatgptModeli[] } | null = null;
  private girisHatasi: string | null = null;

  /** `ekAyar`: yalnız testte, sahte model adresi için */
  constructor(private readonly klasor: string, private readonly ekAyar?: string) {}

  /** Süreç başlatmadan: oturum dosyası var mı? */
  get girisVar(): boolean { return this.ekAyar !== undefined || existsSync(join(this.klasor, "auth.json")); }
  get sonGirisHatasi(): string | null { return this.girisHatasi; }

  private async ayarYaz(): Promise<void> {
    await mkdir(this.klasor, { recursive: true, mode: 0o700 });
    await writeFile(join(this.klasor, "config.toml"), this.ekAyar === undefined ? AYAR : this.ekAyar.replace("{AYAR}", AYAR.replace(/^forced_login_method.*\n/m, "")), { mode: 0o600 });
  }
  private async ac(): Promise<void> {
    try { await this.ayarYaz(); }
    catch (e) {
      if (!["EACCES", "EPERM"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      throw new SaglayiciHatasi("hata", "Sunucunun ChatGPT klasörüne yazma izni yok. Sunucu bilgisayarında menü 9 > 2 (kur / onar) çalıştırın.");
    }
    let betik: string;
    try { betik = createRequire(import.meta.url).resolve("@openai/codex/bin/codex.js"); }
    catch { throw new SaglayiciHatasi("hata", "ChatGPT bileşeni sunucuda kurulu değil. Sunucuda \"npm ci\" çalıştırın."); }
    const p = spawn(process.execPath, [betik, "app-server"], { cwd: this.klasor, env: { ...temelOrtam(), HOME: this.klasor, USERPROFILE: this.klasor, CODEX_HOME: this.klasor }, windowsHide: true });
    this.surec = p;
    const bitti = () => {
      if (this.surec !== p) return;
      this.surec = null; this.acilis = null;
      for (const b of this.bekleyen.values()) { clearTimeout(b.saat); b.red(new SaglayiciHatasi("hata", "ChatGPT bileşeni kapandı. Yeniden deneyin.")); }
      this.bekleyen.clear();
      for (const d of [...this.dinleyen.values()]) d.koptu();
    };
    p.on("error", bitti); p.on("exit", bitti); p.stdin.on("error", () => {}); p.stderr.resume();
    createInterface({ input: p.stdout }).on("line", (s) => { try { this.gelen(JSON.parse(s) as Nesne); } catch { /* JSON olmayan satır */ } });
    await this.iste("initialize", { clientInfo: { name: "tt-persis", title: "TT Persis", version: "1" }, capabilities: { experimentalApi: true, requestAttestation: false } });
    this.yaz({ method: "initialized" });
  }
  private async hazir(): Promise<void> {
    this.acilis ??= this.ac().catch((e) => { this.acilis = null; this.surec?.kill(); throw e; });
    await this.acilis;
    if (this.bosta) clearTimeout(this.bosta);
    this.bosta = setTimeout(() => { if (this.dinleyen.size || this.bekleyen.size) this.bosta?.refresh(); else this.kapat(); }, BOSTA_KAPAT);
    this.bosta.unref();
  }
  private yaz(o: object): void { this.surec?.stdin.write(`${JSON.stringify(o)}\n`); }
  private iste<T = Nesne>(method: string, params: object = {}): Promise<T> {
    return new Promise<T>((coz, red) => {
      if (!this.surec) return red(new SaglayiciHatasi("hata", "ChatGPT bileşeni kapandı. Yeniden deneyin."));
      const id = ++this.sira;
      const saat = setTimeout(() => { this.bekleyen.delete(id); red(new SaglayiciHatasi("baglanti", "ChatGPT yanıt vermedi. Sunucunun internet bağlantısını denetleyin.")); }, YANIT_SINIRI);
      this.bekleyen.set(id, { coz: coz as (v: unknown) => void, red, saat });
      this.yaz({ id, method, params });
    });
  }
  private gelen(m: Nesne): void {
    const p = (m.params ?? {}) as Nesne;
    if (m.method === undefined) {
      const b = this.bekleyen.get(m.id as number);
      if (!b) return;
      this.bekleyen.delete(m.id as number); clearTimeout(b.saat);
      if (m.error) b.red(new SaglayiciHatasi("hata", "ChatGPT isteği geri çevirdi. Yeniden deneyin.")); else b.coz(m.result);
    } else if (m.id !== undefined) {
      // Codex'in bizden istediği tek şey program aracı olabilir; komut, dosya ve onay istekleri reddedilir.
      const d = m.method === "item/tool/call" ? this.dinleyen.get(String(p.threadId)) : undefined;
      if (!d) return this.yaz({ id: m.id, error: { code: -32601, message: "Bu programda kapalı" } });
      d.arac(p).then((result) => this.yaz({ id: m.id, result }), () => this.yaz({ id: m.id, error: { code: -32000, message: "Araç çalışmadı" } }));
    } else if (m.method === "account/login/completed") {
      this.girisHatasi = p.success ? null : "Giriş tamamlanmadı ya da kodun süresi doldu. Yeniden deneyin.";
      this.modelBellegi = null;
    } else if (typeof p.threadId === "string") this.dinleyen.get(p.threadId)?.olay(String(m.method), p);
  }

  async durum(): Promise<ChatgptDurumu> {
    if (!this.girisVar) return { bagli: false, eposta: null, plan: null };
    await this.hazir();
    const { account: a } = await this.iste<{ account: { type: string; email?: string | null; planType?: string } | null }>("account/read", { refreshToken: false });
    return { bagli: a?.type === "chatgpt", eposta: a?.email ?? null, plan: a?.planType ?? null };
  }
  /** Kullanıcı `adres`i açıp kendi ChatGPT hesabıyla girer ve `kod`u yazar; program parolayı görmez. */
  async girisBaslat(): Promise<GirisDaveti> {
    this.girisHatasi = null;
    await this.hazir();
    const r = await this.iste<{ verificationUrl?: string; userCode?: string }>("account/login/start", { type: "chatgptDeviceCode" });
    if (!r.verificationUrl || !r.userCode) throw new SaglayiciHatasi("hata", "ChatGPT giriş kodu alınamadı. Yeniden deneyin.");
    return { adres: r.verificationUrl, kod: r.userCode };
  }
  async cikis(): Promise<void> {
    if (this.girisVar) { await this.hazir(); await this.iste("account/logout").catch(() => {}); }
    this.kapat();
    await rm(join(this.klasor, "auth.json"), { force: true });
  }
  async modeller(): Promise<ChatgptModeli[]> {
    if (!this.girisVar) return [];
    if (this.modelBellegi && Date.now() - this.modelBellegi.son < 3_600_000) return this.modelBellegi.liste;
    await this.hazir();
    const r = await this.iste<{ data: Array<{ model: string; displayName: string; hidden: boolean }> }>("model/list", {});
    const liste = r.data.filter((m) => !m.hidden).map((m) => ({ id: m.model, ad: m.displayName }));
    this.modelBellegi = { son: Date.now(), liste };
    return liste;
  }
  kapat(): void { if (this.bosta) clearTimeout(this.bosta); this.modelBellegi = null; this.surec?.kill(); }

  ajan(model: string): Ajan { return { calistir: (i) => this.calistir(model, i) }; }

  private async calistir(model: string, i: AjanIstegi): Promise<AjanSonucu> {
    i.sinyal.throwIfAborted();
    await this.hazir();
    const bosKlasor = await mkdtemp(join(tmpdir(), "ttpersis-chatgpt-"));
    let sohbet = "", tur = "";
    const kes = () => { if (tur) void this.iste("turn/interrupt", { threadId: sohbet, turnId: tur }).catch(() => {}); };
    try {
      const t = await this.iste<{ thread: { id: string } }>("thread/start", {
        model, cwd: bosKlasor, approvalPolicy: "never", sandbox: "read-only", ephemeral: true, environments: [], baseInstructions: `${i.sistem}\n\n${YALNIZ_YANIT}`,
        dynamicTools: i.araclar.map((a) => ({ type: "function", name: a.ad, description: a.aciklama, inputSchema: a.girdi })),
      });
      sohbet = t.thread.id;
      const cagrilar: Array<{ ad: string; girdi: unknown; sonuc: AracSonucu }> = [], yazilar: string[] = [];
      let kullanim: Kullanim = { girdi: 0, cikti: 0, onbellek: 0 }, sonOge = "", yazildi = false;
      const bitis = new Promise<void>((coz, red) => {
        this.dinleyen.set(sohbet, {
          koptu: () => red(new SaglayiciHatasi("hata", "ChatGPT bileşeni kapandı. Yeniden deneyin.")),
          arac: async (p) => {
            if (i.sinyal.aborted) return { contentItems: [{ type: "inputText", text: "Durduruldu" }], success: false };
            const ad = String(p.tool), sonuc = await i.aracYurut({ id: String(p.callId), ad, girdi: p.arguments ?? {} });
            cagrilar.push({ ad, girdi: p.arguments ?? {}, sonuc });
            return { contentItems: [{ type: "inputText", text: sonuc.metin }], success: !sonuc.hata };
          },
          olay: (ad, p) => {
            if (ad === "item/agentMessage/delta") {
              const parca = String(p.delta);
              i.metin(yazildi && sonOge !== p.itemId ? `\n\n${parca}` : parca);
              sonOge = String(p.itemId); yazildi = true;
            } else if (ad === "item/completed") {
              const o = p.item as { type: string; text?: string };
              if (o.type === "agentMessage" && o.text) yazilar.push(o.text);
            } else if (ad === "thread/tokenUsage/updated") {
              const u = (p.tokenUsage as { total: { inputTokens: number; cachedInputTokens: number; outputTokens: number } }).total;
              kullanim = { girdi: u.inputTokens - u.cachedInputTokens, cikti: u.outputTokens, onbellek: u.cachedInputTokens };
            } else if (ad === "turn/completed") {
              const s = p.turn as { status: string; error: { codexErrorInfo: unknown } | null };
              if (s.status === "completed" || i.sinyal.aborted) return coz();
              const kod = s.error?.codexErrorInfo;
              red((typeof kod === "string" ? hataMetni.get(kod) : undefined) ?? new SaglayiciHatasi("hata", "ChatGPT yanıtı tamamlayamadı. Yeniden deneyin."));
            }
          },
        });
      });
      bitis.catch(() => {});
      const gorseller = [...(i.oncekiGoruntuler ?? []), ...i.ileti].filter((b) => b.type === "image");
      const r = await this.iste<{ turn: { id: string } }>("turn/start", {
        threadId: sohbet, environments: [], input: [...gorseller.map(gorselGirdisi), { type: "text", text: istemMetni(i), text_elements: [] }],
      });
      tur = r.turn.id;
      i.sinyal.addEventListener("abort", kes, { once: true });
      if (i.sinyal.aborted) kes();
      await Promise.race([bitis, new Promise<never>((_, red) => i.sinyal.addEventListener("abort", () => red(i.sinyal.reason), { once: true }))]);
      i.sinyal.throwIfAborted();
      return { mesajlar: ajanGecmisi(cagrilar, yazilar.join("\n\n")), durma: "bitti", model, kullanim };
    } finally {
      i.sinyal.removeEventListener("abort", kes);
      this.dinleyen.delete(sohbet);
      if (sohbet && this.surec) void this.iste("thread/unsubscribe", { threadId: sohbet }).catch(() => {});
      await rm(bosKlasor, { recursive: true, force: true }).catch(() => {});
    }
  }
}
const gorselGirdisi = (b: Blok) => { const s = b.source as { media_type: string; data: string }; return { type: "image", url: `data:${s.media_type};base64,${s.data}` }; };
