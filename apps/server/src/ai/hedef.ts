/**
 * Agentlar, skill'ler ve kendi yazılan araçlar veritabanından okunur; kimin (asistan ya da agent) hangi skill'i ve aracı kullanacağı burada belirlenir.
 * Kural: kapatılmış (`ai_kapali`) olan hiçbir yerde kullanılamaz; kalanlardan hedefin seçimindekiler verilir.
 */
import { skilleriOku, type Skill } from "@bordro/ai";
import { seciliMi, type AiAgenti, type AiSecimi, type AracTarifi, type Serbestlik } from "@bordro/db/ai-gelistirme";
import type { Havuz } from "@bordro/db-pg";
import { HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";

type Db = Pick<Havuz, "query">;
let bellek: Skill[] | null = null;
export const programSkilleri = (): Skill[] => (bellek ??= skilleriOku());

export interface SkillKaydi extends Skill { kaynak: "program" | "kendi" | "degisik"; id?: number; surum?: number; kapali: boolean }
export const kapalilar = async (db: Db, tur: "arac" | "skill"): Promise<Set<string>> => new Set((await db.query<{ ad: string }>("SELECT ad FROM ai_kapali WHERE tur = $1", [tur])).rows.map((x) => x.ad));

/** Programla gelenler ve kendi yazılanlar, ada göre sıralı. Aynı adlı kendi skill'i programdakinin yerine geçer. */
export async function skillHavuzu(db: Db): Promise<SkillKaydi[]> {
  const kendi = (await db.query<{ id: string; ad: string; baslik: string; aciklama: string; komut: string | null; metin: string; surum: number }>("SELECT id, ad, baslik, aciklama, komut, metin, surum FROM ai_skill")).rows;
  const kapali = await kapalilar(db, "skill"), hazir = programSkilleri(), adlar = new Set(hazir.map((s) => s.ad)), degisen = new Set(kendi.map((s) => s.ad));
  return [
    ...hazir.filter((s) => !degisen.has(s.ad)).map((s): SkillKaydi => ({ ...s, kaynak: "program", kapali: kapali.has(s.ad) })),
    ...kendi.map((s): SkillKaydi => ({ ...s, id: Number(s.id), kaynak: adlar.has(s.ad) ? "degisik" : "kendi", kapali: kapali.has(s.ad) })),
  ].sort((a, b) => (a.ad < b.ad ? -1 : 1));
}

export interface KendiAraci { id: number; ad: string; etiket: string; aciklama: string; tanim: AracTarifi; surum: number }
export const kendiAraclari = async (db: Db): Promise<KendiAraci[]> => (await db.query<KendiAraci>("SELECT id::int AS id, ad, etiket, aciklama, tanim, surum FROM ai_arac ORDER BY ad")).rows;

/** Çalıştırmak için gerekenler; kaydedilmemiş taslak da olabilir (id: null). */
export interface AgentKaydi {
  id: number | null; asistan: boolean; ad: string; aciklama: string; yonerge: string; araclar: AiSecimi; skiller: AiSecimi; model: string | null; bicim: "hizli" | "ajan"; serbestlik: Serbestlik; enCokAdim: number;
}
interface AgentSatiri {
  id: string; asistan: boolean; ad: string; aciklama: string; yonerge: string; araclar: AiSecimi; skiller: AiSecimi; model: string | null; bicim: "hizli" | "ajan"; serbestlik: Serbestlik; en_cok_adim: number;
  sahip_id: string | null; sahip: string | null; herkes: boolean; takvim: Record<string, unknown> | null; gorev: string; acik: boolean; sonraki: Date | null; surum: number; guncelleme: Date;
}
const SQL = "SELECT a.*, k.ad_soyad AS sahip FROM ai_agent a LEFT JOIN kullanici k ON k.id = a.sahip_id";
const cevir = (r: AgentSatiri, kullaniciId: number): AiAgenti => ({
  id: Number(r.id), asistan: r.asistan, ad: r.ad, aciklama: r.aciklama, yonerge: r.yonerge, araclar: r.araclar, skiller: r.skiller, model: r.model, bicim: r.bicim, serbestlik: r.serbestlik, enCokAdim: r.en_cok_adim,
  sahipId: r.sahip_id === null ? null : Number(r.sahip_id), sahip: r.sahip, benim: r.sahip_id !== null && Number(r.sahip_id) === kullaniciId, herkes: r.herkes, takvim: r.takvim, gorev: r.gorev, acik: r.acik,
  sonraki: r.acik ? r.sonraki?.toISOString() ?? null : null, surum: r.surum, guncelleme: r.guncelleme.toISOString(),
});
export const agentlar = async (db: Db, kullaniciId = 0): Promise<AiAgenti[]> => (await db.query<AgentSatiri>(`${SQL} ORDER BY a.asistan DESC, a.ad COLLATE "tr-TR-x-icu"`)).rows.map((r) => cevir(r, kullaniciId));
export async function agentBul(db: Db, id: number, kullaniciId = 0): Promise<AiAgenti> {
  const r = (await db.query<AgentSatiri>(`${SQL} WHERE a.id = $1`, [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Agent bulunamadı");
  return cevir(r, kullaniciId);
}
export const asistan = async (db: Db): Promise<AiAgenti> => cevir((await db.query<AgentSatiri>(`${SQL} WHERE a.asistan`)).rows[0]!, 0);
/** Kişi bu agentla konuşabilir ve onu akışında kullanabilir mi: herkese açıksa, kendisininse ya da agentları yönetiyorsa. */
export const agentKullanir = (k: Kimlik, a: AiAgenti): boolean => a.asistan || a.herkes || a.sahipId === k.kullaniciId || izinVar(k, "ai.yonet");

export const hedefSkilleri = (havuz: readonly SkillKaydi[], a: Pick<AgentKaydi, "skiller">): SkillKaydi[] => havuz.filter((s) => !s.kapali && seciliMi(a.skiller, s.ad));
