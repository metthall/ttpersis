/**
 * Agentların arka plandaki çalışmaları: elle, zamanı gelince ve deneme. Otomasyon adımı da çalışmasını buraya yazar (aynı listede görünsün).
 * Çalışma, sahibinin (zamanlıda agentı son kaydeden, ötekilerde başlatan) o andaki yetkisiyle yürür. Sunucu kapanırsa yarım kalan çalışma
 * kendiliğinden yeniden başlamaz: yaptığı işler bellidir, kişi bakıp yeniden çalıştırır.
 */
import type { AiCalismaAdimi, AiCalismaIsi } from "@bordro/db/ai-gelistirme";
import { sonrakiZaman, varsayilanAyar } from "@bordro/db/akis";
import type { z } from "zod";
import { HttpHatasi } from "../kimlik.js";
import type { OtomasyonMotoru } from "../otomasyon/motor.js";
import { kullaniciKimligi } from "../otomasyon/ortak.js";
import type { Ctx } from "../sunucu.js";
import { agentBul, agentlar, type AgentKaydi } from "./hedef.js";

const ES_ZAMANLI = 2, EN_UZUN_MS = 30 * 60_000, SAKLAMA_GUN = 90, YAZMA_ARASI = 1_000;
type Baslatan = "elle" | "zaman" | "akis" | "deneme";
interface Is { id: number; agent: AgentKaydi; sahipId: number; baslatan: Baslatan; gorev: string; /** Bitince sahibine haber: her çalışmada ya da yalnız hataya dönünce */ bildir: "her" | "hata" | null }
export const DURDURULDU = "Çalışma durduruldu";

/** Zamanlayıcı ayarının sıradaki anı; ayar tetikleyicinin varsayılanlarıyla tamamlanır. */
export const takvimSonraki = (takvim: Record<string, unknown>, sonra: Date): Date | null => sonrakiZaman({ ...varsayilanAyar("zaman"), ...takvim }, sonra);
const mesaj = (e: unknown): string => (e instanceof HttpHatasi ? e.message : "Beklenmeyen hata; ayrıntı sunucu günlüğünde");

export class AgentMotoru {
  readonly #m: OtomasyonMotoru;
  readonly #kuyruk: Is[] = [];
  readonly #iptal = new Map<number, AbortController>();
  readonly #suren = new Set<Promise<void>>();
  #kapali = false;
  #sonTemizlik = 0;
  constructor(motor: OtomasyonMotoru) { this.#m = motor; }

  async toparla(): Promise<void> { await this.#m.db.query("UPDATE ai_calisma SET durum = 'HATA', hata = 'Sunucu bu çalışma sürerken kapandı. Yaptığı işler aşağıda; gerekirse yeniden çalıştırın.', bitis = now() WHERE durum IN ('SIRADA', 'ÇALIŞIYOR')"); }
  durdur(): void { this.#kapali = true; for (const x of this.#iptal.values()) x.abort(); }
  async sakinles(): Promise<void> { while (this.#suren.size) await Promise.all(this.#suren); }

  async #ac(x: Omit<Is, "id">, durum: "SIRADA" | "ÇALIŞIYOR"): Promise<number> {
    return Number((await this.#m.db.query<{ id: string }>("INSERT INTO ai_calisma (agent_id, agent_adi, sahip_id, baslatan, durum, gorev) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [x.agent.id, x.agent.ad, x.sahipId, x.baslatan, durum, x.gorev])).rows[0]!.id);
  }
  /** Çalışmayı sıraya koyar, numarasını döndürür. */
  async baslat(x: Omit<Is, "id">): Promise<number> {
    const id = await this.#ac(x, "SIRADA");
    this.#kuyruk.push({ ...x, id });
    this.#pompala();
    return id;
  }
  /** Sıradaki ya da süren çalışmayı durdurur; yapılmış işler geri alınmaz. */
  async kes(id: number): Promise<void> {
    const i = this.#kuyruk.findIndex((x) => x.id === id);
    if (i >= 0) { this.#kuyruk.splice(i, 1); await this.#m.db.query("UPDATE ai_calisma SET durum = 'DURDURULDU', bitis = now() WHERE id = $1", [id]); } else this.#iptal.get(id)?.abort();
  }

  #pompala(): void {
    while (!this.#kapali && this.#suren.size < ES_ZAMANLI && this.#kuyruk.length) {
      const is = this.#kuyruk.shift()!;
      const p: Promise<void> = this.#yurut(is).catch((e) => this.#m.log("hata", "agent çalışması yazılamadı", { calismaId: is.id, hata: (e as Error).message })).finally(() => { this.#suren.delete(p); this.#pompala(); });
      this.#suren.add(p);
    }
  }
  async #yurut(is: Is): Promise<void> {
    const sahip = await kullaniciKimligi(this.#m.db, is.sahipId);
    if (!sahip) return this.#bitir(is, "HATA", null, "Agentın sahibi etkin bir kullanıcı değil. Agentı yeniden kaydeden kişi sahibi olur.");
    await this.#m.db.query("UPDATE ai_calisma SET durum = 'ÇALIŞIYOR' WHERE id = $1", [is.id]);
    try { const s = await this.#calistir(this.#m.baglam(sahip, []), is); await this.#bitir(is, "BİTTİ", s.metin || "Agent yazılı bir sonuç bırakmadı.", null); }
    catch (e) { const d = (e as Error).message === DURDURULDU; await this.#bitir(is, d ? "DURDURULDU" : "HATA", null, d ? null : mesaj(e)); }
  }

  /** Agentı çalıştırır, adımlarını çalışma kaydına yazar. Durdurulunca DURDURULDU iletisiyle hata verir. */
  async #calistir(c: Ctx, is: Is, sema?: z.ZodObject, dis?: AbortSignal): Promise<{ metin: string; deger?: Record<string, unknown> }> {
    const iptal = new AbortController(), adimlar: AiCalismaAdimi[] = [], isler: AiCalismaIsi[] = [];
    let sure = false, yazilan = 0, yazim: Promise<unknown> = Promise.resolve();
    const saat = setTimeout(() => { sure = true; iptal.abort(); }, EN_UZUN_MS), kes = () => iptal.abort();
    dis?.addEventListener("abort", kes);
    if (this.#kapali || dis?.aborted) iptal.abort();
    this.#iptal.set(is.id, iptal);
    const yaz = () => (yazim = yazim.then(() => this.#m.db.query("UPDATE ai_calisma SET adimlar = $2, isler = $3 WHERE id = $1", [is.id, JSON.stringify(adimlar), JSON.stringify(isler)])).catch(() => {}));
    try {
      const { agentCalistir } = await import("./calistir.js");
      const s = await agentCalistir({ c, agent: is.agent, gorev: is.gorev, sinyal: iptal.signal, calismaId: is.id, deneme: is.baslatan === "deneme", sema, isler,
        adim: (a) => { adimlar.push(a); if (Date.now() - yazilan > YAZMA_ARASI) { yazilan = Date.now(); void yaz(); } } });
      await this.#m.db.query("UPDATE ai_calisma SET model = $2, girdi = $3, cikti = $4 WHERE id = $1", [is.id, s.model, s.girdi, s.cikti]);
      return s;
    } catch (e) {
      if (sure) throw new HttpHatasi(422, "ai-yavas", "Çalışma 30 dakikada bitmedi; görevi küçültün");
      if (iptal.signal.aborted) throw new Error(DURDURULDU);
      if (!(e instanceof HttpHatasi)) this.#m.log("hata", "agent çalışması hatası", { calismaId: is.id, agentId: is.agent.id, hata: (e as Error).message });
      throw e;
    } finally { clearTimeout(saat); dis?.removeEventListener("abort", kes); this.#iptal.delete(is.id); await yaz(); }
  }
  async #bitir(is: Is, durum: "BİTTİ" | "HATA" | "DURDURULDU", sonuc: string | null, hata: string | null): Promise<void> {
    const r = (await this.#m.db.query<{ isler: AiCalismaIsi[] }>("UPDATE ai_calisma SET durum = $2, sonuc = $3, hata = $4, bitis = now() WHERE id = $1 RETURNING isler", [is.id, durum, sonuc, hata])).rows[0];
    if (!is.bildir || durum === "DURDURULDU" || (is.bildir === "hata" && durum !== "HATA")) return;
    if (is.bildir === "hata" && (await this.#m.db.query("SELECT 1 FROM (SELECT durum FROM ai_calisma WHERE agent_id = $1 AND baslatan = 'zaman' AND id < $2 ORDER BY id DESC LIMIT 1) x WHERE durum = 'HATA'", [is.agent.id, is.id])).rowCount) return; // zaten söylendi
    const { oneriYaz } = await import("../otomasyon/motor.js"), isler = (r?.isler ?? []).filter((x) => x.tur !== "uyari");
    await oneriYaz(this.#m.db, { akis: { id: null, ad: is.agent.ad, firma_id: null, olay: null, tetik: "agent" }, calismaId: null, dugumId: "agent", atanan: is.sahipId, son: null, oge: { _anahtar: `agent:${is.agent.id}:${is.id}` },
      eylem: { tur: "uyari", metin: durum === "HATA" ? `${is.agent.ad} çalışamadı` : `${is.agent.ad} çalıştı`, aciklama: `${(sonuc ?? hata ?? "").slice(0, 3500)}${isler.length ? `\n\nYapılan ve onaya giden işler:\n${isler.map((x) => `• ${x.metin}: ${x.sonuc}`).join("\n")}` : ""}`, ozet: [] } });
  }

  /** Otomasyon adımı: bekler, sonucu döndürür. */
  async akistan(c: Ctx, agent: AgentKaydi, gorev: string, deneme: boolean, sema?: z.ZodObject, dis?: AbortSignal): Promise<{ metin: string; deger?: Record<string, unknown> }> {
    const x = { agent, sahipId: c.kimlik!.kullaniciId, baslatan: deneme ? "deneme" as const : "akis" as const, gorev, bildir: null }, is = { ...x, id: await this.#ac(x, "ÇALIŞIYOR") };
    try { const s = await this.#calistir(c, is, sema, dis); await this.#bitir(is, "BİTTİ", s.metin, null); return s; }
    catch (e) { const d = (e as Error).message === DURDURULDU; await this.#bitir(is, d ? "DURDURULDU" : "HATA", null, d ? null : mesaj(e)); throw d ? new HttpHatasi(422, "durduruldu", DURDURULDU) : e; }
  }

  async tik(simdi: Date): Promise<void> {
    if (this.#kapali) return;
    for (const a of (await agentlar(this.#m.db)).filter((x) => x.acik && x.takvim && x.sonraki && Date.parse(x.sonraki) <= simdi.getTime())) {
      const gecikme = simdi.getTime() - Date.parse(a.sonraki!);
      // Aynı an iki kez çalışmasın: sıradaki zamanı ilerleten kazanır.
      if (!(await this.#m.db.query("UPDATE ai_agent SET sonraki = $3 WHERE id = $1 AND date_trunc('milliseconds', sonraki) = $2", [a.id, a.sonraki, takvimSonraki(a.takvim!, simdi)])).rowCount) continue;
      if (a.sahipId === null || (gecikme > 10 * 60_000 && a.takvim!.kacan === "atla")) continue;
      if ((await this.#m.db.query("SELECT 1 FROM ai_calisma WHERE agent_id = $1 AND baslatan = 'zaman' AND durum IN ('SIRADA','ÇALIŞIYOR') LIMIT 1", [a.id])).rowCount) continue;
      await this.baslat({ agent: await agentBul(this.#m.db, a.id), sahipId: a.sahipId, baslatan: "zaman", gorev: a.gorev, bildir: a.takvim!.siklik === "dakika" ? "hata" : "her" });
    }
    if (Date.now() - this.#sonTemizlik > 86_400_000) {
      this.#sonTemizlik = Date.now();
      await this.#m.db.query("DELETE FROM ai_calisma WHERE bitis < now() - make_interval(days => $1)", [SAKLAMA_GUN]);
    }
  }
}
