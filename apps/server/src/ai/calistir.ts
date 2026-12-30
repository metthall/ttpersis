/** Modeli tek görev için çalıştırır: agent çalışması, deneme, otomasyonun "Modele sor" adımı ve ekranların "AI ile yaz" düğmesi buradan geçer. */
import { metinSuz, SaglayiciHatasi, turCalistir, type AjanSonucu, type Kullanim, type Mesaj, type Skill } from "@bordro/ai";
import type { AiCalismaAdimi, AiCalismaIsi } from "@bordro/db/ai-gelistirme";
import { z } from "zod";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { istanbulGunu } from "./arac-ortak.js";
import { hedefKumesi, jsonSema, kumeYap, type AracKumesi, type KumeAraci } from "./arac-kumesi.js";
import { HAFIF_ADIM, hafifKume, hafifSigar, hafifYonerge } from "./hafif.js";
import { hedefSkilleri, skillHavuzu, type AgentKaydi } from "./hedef.js";
import { kisininModelleri, type ModelSecenegi } from "./modeller.js";
import { yonerge } from "./yonerge.js";

export interface ModelIsi {
  c: Ctx; /** ModelSecenegi.id; boşsa kişinin ilk modeli */ model: string | null; bicim?: "hizli" | "ajan"; sistem: string; /** Sunucudaki küçük modelde kullanılan kısa yönerge; `konu` araç seçerken iletiyle birlikte bakılan görev tanımı */ kisa?: { sistem: string; konu: string }; kume: AracKumesi; ileti: string; sinyal: AbortSignal; enCokAdim: number; agentId?: number | null;
  adim?(a: AiCalismaAdimi): void;
}
export interface ModelIsiSonucu { metin: string; model: string; girdi: number; cikti: number }

export async function modelSec(c: Ctx, id: string | null): Promise<ModelSecenegi> {
  const l = await kisininModelleri(c, c.kimlik!.kullaniciAdi), m = id ? l.find((x) => x.id === id) : l[0];
  if (!m) throw new HttpHatasi(422, "model-yok", l.length ? "Seçilen model artık kullanılamıyor; başka bir model seçin" : `${c.kimlik!.adSoyad} için kullanılabilir model yok (AI > Modeller)`);
  return m;
}

const kisalt = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}… (${s.length} karakter)` : s);
const sonYazi = (mesajlar: readonly Mesaj[]): string => ([...mesajlar].reverse().find((m) => m.role === "assistant" && m.content.some((b) => b.type === "text"))?.content ?? []).filter((b) => b.type === "text").map((b) => String(b.text)).join("").trim();

export async function modelCalistir(i: ModelIsi): Promise<ModelIsiSonucu> {
  const secilen = await modelSec(i.c, i.model), ajan = i.bicim === "ajan" || !secilen.hizli ? secilen.ajan : undefined, baslangic = Date.now();
  const hafif = secilen.hafif === true && !ajan, kume = hafif ? hafifKume(i.kume, `${i.ileti.replace(/<program>.*?<\/program>/s, "")} ${i.kisa?.konu ?? ""}`, { agent: true }) : i.kume;
  if (hafif) hafifSigar(i.ileti);
  if (!ajan && !secilen.hizli) throw new HttpHatasi(422, "model-yok", "Seçilen model bu biçimde çalışamıyor");
  const kullanim: Kullanim = { girdi: 0, cikti: 0, onbellek: 0 }, kullanilan: string[] = [], yeni: Mesaj[] = [];
  let model = secilen.model, durum = "hata";
  const topla = (m: Mesaj[], y: { model: string; kullanim: Kullanim }) => { model = y.model; yeni.push(...m); for (const a of ["girdi", "cikti", "onbellek"] as const) kullanim[a] += y.kullanim[a]; };
  const ortak = {
    sistem: hafif ? i.kisa?.sistem ?? i.sistem : i.sistem, sinyal: i.sinyal, metin: () => {},
    aracYurut: async (cagri: { ad: string; girdi: unknown }) => {
      // Üyelik ajanının kendi adım sınırı yoktur; ayarlanan sınır araç sayısıyla uygulanır.
      if (ajan && kullanilan.length >= i.enCokAdim * 3) return { metin: "Araç kullanma sınırına gelindi. Yeni araç çağırma; elindeki bilgiyle bitir ve neyin eksik kaldığını söyle.", hata: true };
      const bas = Date.now(), s = await kume.yurut(i.c, cagri);
      kullanilan.push(cagri.ad);
      i.adim?.({ arac: cagri.ad, etiket: kume.bul(cagri.ad)?.etiket ?? cagri.ad, girdi: metinSuz(kisalt(JSON.stringify(cagri.girdi ?? {}), 1500)), sonuc: kisalt(s.metin, 3000), hata: s.hata, ms: Date.now() - bas });
      return s;
    },
  };
  const ileti = [{ type: "text", text: metinSuz(i.ileti) }];
  try {
    const s = ajan
      ? await ajan.calistir({ ...ortak, araclar: kume.ajan, onceki: [], ileti, altGorev: (ad) => i.adim?.({ arac: "alt_gorev", etiket: "Alt görev", girdi: ad, sonuc: "", hata: false, ms: 0 }) })
      : await turCalistir({ ...ortak, saglayici: secilen.hizli!(), araclar: kume.tanimlar, gecmis: [{ role: "user", content: ileti }], enCokAdim: hafif ? Math.min(i.enCokAdim, HAFIF_ADIM) : i.enCokAdim, kaydet: async (m, y) => topla(m, y), dusunceAtildi: async () => {} });
    if ("mesajlar" in s) topla((s as AjanSonucu).mesajlar, s as AjanSonucu);
    durum = s.durma;
    if (s.durma === "ret") throw new HttpHatasi(422, "ai-ret", "Yapay zekâ servisi bu isteği yanıtlamadı");
    return { metin: `${sonYazi(yeni)}${s.durma === "sinir" ? "\n\n(Yanıt uzunluk ya da adım sınırında kesildi; eksik olabilir.)" : ""}`.trim(), model, girdi: kullanim.girdi + kullanim.onbellek, cikti: kullanim.cikti };
  } catch (e) {
    if (i.sinyal.aborted) durum = "durduruldu";
    else if (e instanceof SaglayiciHatasi) { durum = e.kod; throw new HttpHatasi(422, `ai-${e.kod}`, e.message); }
    throw e;
  } finally {
    await i.c.db.query("INSERT INTO ai_kayit (kullanici, agent_id, bicim, model, durum, araclar, girdi, cikti, onbellek, sure_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [i.c.kimlik!.kullaniciAdi, i.agentId ?? null, ajan ? "ajan" : "hizli", model, durum, kullanilan, kullanim.girdi, kullanim.cikti, kullanim.onbellek, Date.now() - baslangic]).catch((e) => i.c.log("hata", "yapay zekâ kullanım kaydı yazılamadı", { hata: (e as Error).message }));
  }
}

/** Kümeye, sonucu istenen biçimde alan bir araç ekler. Model onu çağırmazsa yanıttaki JSON denenir. */
export async function bicimliCalistir<T>(i: Omit<ModelIsi, "kume"> & { kume?: AracKumesi; skiller?: readonly Skill[] }, sema: z.ZodType<T> & z.ZodObject): Promise<ModelIsiSonucu & { deger: T }> {
  let deger: T | undefined;
  const ver: KumeAraci = {
    ad: "sonuc_ver", etiket: "Sonuç", modul: "", sayfa: null, kaynak: "program", yazan: false, girdi: sema, aciklama: "İşin sonucunu bu araçla, istenen alanları doldurarak bir kez ver.",
    yurut: async (_c, g) => { deger = g as T; return "Sonuç alındı. İş bitti; yalnız \"Tamam\" yaz."; },
  };
  const kume = kumeYap([...(i.kume?.araclar ?? []), ver], i.skiller ?? []);
  const bitis = "\n\nSonucu yalnız sonuc_ver aracıyla ver. İstenen bir bilgiyi bulamadıysan o alanı boş bırak, uydurma.";
  const s = await modelCalistir({ ...i, kume, sistem: i.sistem + bitis, ...(i.kisa ? { kisa: { ...i.kisa, sistem: i.kisa.sistem + bitis } } : {}) });
  if (deger === undefined) {
    try { deger = sema.parse(JSON.parse(/\{[\s\S]*\}/.exec(s.metin)?.[0] ?? "")); } catch { throw new HttpHatasi(422, "ai-bicim", "Model sonucu istenen biçimde vermedi. Yeniden deneyin ya da başka model seçin."); }
  }
  return { ...s, deger };
}
export const semaMetni = (g: z.ZodObject): string => JSON.stringify(jsonSema(g));

export interface AgentIstegi {
  c: Ctx; agent: AgentKaydi; gorev: string; sinyal: AbortSignal; calismaId: number | null; /** Deneme: hiçbir yere yazılmaz */ deneme: boolean;
  /** Verilirse sonuç bu alanlarla da döner */ sema?: z.ZodObject; adim?(a: AiCalismaAdimi): void; isler?: AiCalismaIsi[];
}
/** Agentın görevini, `c.kimlik` yetkisiyle baştan sona yapar. */
export async function agentCalistir(i: AgentIstegi): Promise<ModelIsiSonucu & { isler: AiCalismaIsi[]; deger?: Record<string, unknown> }> {
  const { c, agent: a } = i, isler = i.isler ?? [], serbestlik = i.deneme ? "hazirla" as const : a.serbestlik;
  const skiller = hedefSkilleri(await skillHavuzu(c.db), a), kume = await hedefKumesi(c.db, a.araclar, skiller, { agentId: a.id, agentAdi: a.ad, serbestlik, calismaId: i.calismaId, isler });
  const saat = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const ek = { ek: a.yonerge, is: { ad: a.ad, serbestlik, arkada: true } };
  const ortak = {
    c, model: a.model, bicim: a.bicim, sistem: yonerge(skiller, ek), kisa: { sistem: hafifYonerge(ek), konu: a.yonerge }, sinyal: i.sinyal, enCokAdim: a.enCokAdim, agentId: a.id, adim: i.adim,
    ileti: `<program>${JSON.stringify({ bugun: istanbulGunu(), saat, kullanici: c.kimlik!.adSoyad, secilenFirma: "Tüm firmalar" })}</program>\n${i.gorev}`,
  };
  if (!i.sema) return { ...await modelCalistir({ ...ortak, kume }), isler };
  return { ...await bicimliCalistir<Record<string, unknown>>({ ...ortak, kume, skiller }, i.sema as never), isler };
}
