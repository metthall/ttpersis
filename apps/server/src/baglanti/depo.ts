/**
 * Dış bağlantıların kayıtları ve ortak HTTP çağrısı. Anahtarlar şifreli durur (kaynak/gizli.ts), hiçbir yanıtta ve günlükte dönmez.
 * Kurallar: docs/sunucu/baglantilar.md (TC ve IBAN gitmez, her çağrı kayda geçer, bordroya yazılmaz).
 */
import { IBAN_MASKE, metinSuz, tcMi } from "@bordro/ai";
import type { BaglantiAraci, BaglantiTuru, TelegramSohbeti } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import { sirTemizle } from "../google/oauth.js";
import { alanCoz, alanSifrele } from "../kaynak/gizli.js";
import { HttpHatasi } from "../kimlik.js";

import { temizYazi } from "./kayit.js";

type Db = Pick<Havuz, "query">;
export interface OAuthSirri { istemci?: unknown; belirtec?: unknown; dogrulayici?: string; kesif?: unknown; durum?: string; durumBitis?: number; donus?: string }
export interface Sir { anahtar?: string; gizliAdres?: string; oauth?: OAuthSirri }
export interface Baglanti {
  id: number; tur: BaglantiTuru; ad: string; adres: string | null; sir: string | null; acik: boolean; araclar: BaglantiAraci[]; imlec: Record<string, unknown>;
  ayar: { desen?: string; baslik?: string; sohbetler?: TelegramSohbeti[] }; sonBasari: Date | null; sonHata: string | null;
}
export const hata422 = (m: string): HttpHatasi => new HttpHatasi(422, "gecersiz-girdi", m);
/** Karşı servisin hatası: programın hatası değildir, iletisi kullanıcıya gösterilir. */
export const servisHatasi = (m: string): HttpHatasi => new HttpHatasi(422, "baglanti-hatasi", m);

export async function baglantilar(db: Db, id?: number): Promise<Baglanti[]> {
  return (await db.query<Omit<Baglanti, "id"> & { id: string }>(
    `SELECT id, tur, ad, adres, sir, acik, araclar, imlec, ayar, son_basari AS "sonBasari", son_hata AS "sonHata" FROM baglanti WHERE ($1::bigint IS NULL OR id = $1) ORDER BY ad`, [id ?? null])).rows.map((b) => ({ ...b, id: Number(b.id) }));
}
export async function baglantiBul(db: Db, id: number): Promise<Baglanti> {
  const b = (await baglantilar(db, id))[0];
  if (!b) throw new HttpHatasi(404, "bulunamadi", "Bağlantı bulunamadı");
  return b;
}
export const sirSifrele = (id: number, s: Sir): string => alanSifrele(JSON.stringify(s), `baglanti:${id}`);
export function sirCoz(b: Pick<Baglanti, "id" | "sir">): Sir {
  if (!b.sir) return {};
  try { return JSON.parse(alanCoz(b.sir, `baglanti:${b.id}`)) as Sir; } catch { throw servisHatasi("Kayıtlı anahtar açılamadı; AI > Bağlantılar'da anahtarı yeniden yazın"); }
}
export const sirYaz = async (db: Db, id: number, s: Sir): Promise<void> => { await db.query("UPDATE baglanti SET sir = $2 WHERE id = $1", [id, sirSifrele(id, s)]); };

/** Sınamalar bu adresleri sahte sunucuya çevirir. */
export const SERVIS_ADRESI = { notion: "https://api.notion.com/v1", miro: "https://api.miro.com/v2", telegram: "https://api.telegram.org" };
const SURE = 30_000, EN_COK_YANIT = 8 * 1024 * 1024;

export interface ServisIstegi { yontem?: string; basliklar?: Record<string, string>; govde?: unknown; /** İletilerde gösterilecek servis adı */ ad: string; /** Hata iletisinden silinecekler */ sirlar: string[]; hataMetni?(j: unknown): string | undefined }
/** JSON isteği. Yönlendirme izlenmez (anahtar başka adrese gitmesin); 429'da bir kez beklenip yinelenir. */
export async function servisIstek<T = Record<string, unknown>>(adres: string, s: ServisIstegi): Promise<T> {
  const temiz = (m: string) => sirTemizle(m, s.sirlar);
  for (let deneme = 0; ; deneme++) {
    let r: Response, metin: string;
    try {
      r = await fetch(adres, { method: s.yontem ?? "GET", redirect: "error", signal: AbortSignal.timeout(SURE), headers: { accept: "application/json", ...(s.govde === undefined ? {} : { "content-type": "application/json" }), ...s.basliklar }, ...(s.govde === undefined ? {} : { body: JSON.stringify(s.govde) }) });
      if (Number(r.headers.get("content-length") ?? 0) > EN_COK_YANIT) { await r.body?.cancel(); throw servisHatasi(`${s.ad}: yanıt çok büyük`); }
      metin = await r.text();
    } catch (e) {
      if (e instanceof HttpHatasi) throw e;
      const x = e as Error & { cause?: { code?: string; message?: string } };
      throw servisHatasi(x.name === "TimeoutError" ? `${s.ad} 30 saniyede yanıt vermedi` : `${s.ad} servisine ulaşılamadı (${temiz(x.cause?.code ?? x.cause?.message ?? x.message)})`);
    }
    if (metin.length > EN_COK_YANIT) throw servisHatasi(`${s.ad}: yanıt çok büyük`);
    if (r.status === 429 && deneme === 0) {
      const sn = Number(r.headers.get("retry-after") ?? 2);
      if (sn <= 15) { await new Promise((c) => setTimeout(c, Math.max(0.2, sn || 2) * 1000)); continue; }
    }
    let j: unknown = null;
    try { j = metin ? JSON.parse(metin) : null; } catch { if (r.ok) j = metin; }
    if (r.ok) return j as T;
    const ayrinti = temiz(s.hataMetni?.(j) ?? String((j as { message?: unknown } | null)?.message ?? "")).slice(0, 200);
    throw servisHatasi(r.status === 401 ? `${s.ad} anahtarı kabul etmedi; AI > Bağlantılar'da yenileyin` : r.status === 429 ? `${s.ad} şu an çok yoğun; biraz sonra yeniden deneyin`
      : `${s.ad} isteği kabul etmedi (${r.status}${ayrinti ? `: ${ayrinti}` : r.status === 404 ? ": bulunamadı ya da bağlantıya açılmamış" : ""})`);
  }
}

/** Multipart/form-data isteği (ör. Telegram sendPhoto / sendDocument). Yönlendirme izlenmez; 429'da bir kez beklenip yinelenir. */
export async function servisFormIstek<T = Record<string, unknown>>(adres: string, form: FormData, s: Omit<ServisIstegi, "govde" | "yontem">): Promise<T> {
  const temiz = (m: string) => sirTemizle(m, s.sirlar);
  for (let deneme = 0; ; deneme++) {
    let r: Response, metin: string;
    try {
      r = await fetch(adres, { method: "POST", redirect: "error", signal: AbortSignal.timeout(SURE), headers: { accept: "application/json", ...s.basliklar }, body: form });
      if (Number(r.headers.get("content-length") ?? 0) > EN_COK_YANIT) { await r.body?.cancel(); throw servisHatasi(`${s.ad}: yanıt çok büyük`); }
      metin = await r.text();
    } catch (e) {
      if (e instanceof HttpHatasi) throw e;
      const x = e as Error & { cause?: { code?: string; message?: string } };
      throw servisHatasi(x.name === "TimeoutError" ? `${s.ad} 30 saniyede yanıt vermedi` : `${s.ad} servisine ulaşılamadı (${temiz(x.cause?.code ?? x.cause?.message ?? x.message)})`);
    }
    if (metin.length > EN_COK_YANIT) throw servisHatasi(`${s.ad}: yanıt çok büyük`);
    if (r.status === 429 && deneme === 0) {
      const sn = Number(r.headers.get("retry-after") ?? 2);
      if (sn <= 15) { await new Promise((c) => setTimeout(c, Math.max(0.2, sn || 2) * 1000)); continue; }
    }
    let j: unknown = null;
    try { j = metin ? JSON.parse(metin) : null; } catch { if (r.ok) j = metin; }
    if (r.ok) return j as T;
    const ayrinti = temiz(s.hataMetni?.(j) ?? String((j as { message?: unknown } | null)?.message ?? "")).slice(0, 200);
    throw servisHatasi(r.status === 401 ? `${s.ad} anahtarı kabul etmedi; AI > Bağlantılar'da yenileyin` : r.status === 429 ? `${s.ad} şu an çok yoğun; biraz sonra yeniden deneyin`
      : `${s.ad} isteği kabul etmedi (${r.status}${ayrinti ? `: ${ayrinti}` : r.status === 404 ? ": bulunamadı ya da bağlantıya açılmamış" : ""})`);
  }
}

/** Dışarı giden değerlerden TC ve IBAN'ı siler (iç içe nesneler dahil). */
export function disariSuz<T>(v: T): T {
  if (typeof v === "string") return metinSuz(v) as T;
  if (typeof v === "number") return (Number.isInteger(v) && tcMi(String(v)) ? null : v) as T;
  if (Array.isArray(v)) return v.map(disariSuz) as T;
  return v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [metinSuz(k), disariSuz(x)])) as T : v;
}
/** Servisin kayıt numarası beklenen yere TC ya da IBAN yazılmış mı? (Numaralar maskelenmez, istek reddedilir.) */
export const kimlikNoMu = (v: unknown): boolean => { const s = String(v ?? "").trim(); return tcMi(s) || metinSuz(s) === IBAN_MASKE; };

export interface CagriKaydi { baglanti: Pick<Baglanti, "id" | "ad" | "tur"> | null; tur: string; islem: string; yazan: boolean; kullanici: string; ozet: string; hata: string | null; ms: number }
/** Çağrıyı kayda geçirir; bağlantının son durumunu günceller. */
export async function cagriYaz(db: Db, k: CagriKaydi): Promise<void> {
  await db.query("INSERT INTO baglanti_gunlugu (baglanti_id, baglanti, tur, islem, yazan, kullanici, ozet, tamam, hata, ms) VALUES ((SELECT id FROM baglanti WHERE id = $1),$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [k.baglanti?.id ?? null, k.baglanti?.ad ?? "Google Workspace", k.tur, k.islem, k.yazan, k.kullanici, temizYazi(k.ozet).slice(0, 300), k.hata === null, k.hata === null ? null : temizYazi(k.hata).slice(0, 400), Math.round(k.ms)]);
  if (k.baglanti) await durumYaz(db, k.baglanti.id, k.hata);
}
export const durumYaz = async (db: Db, id: number, hata: string | null): Promise<void> => { await db.query(hata === null ? "UPDATE baglanti SET son_basari = now(), son_hata = NULL WHERE id = $1" : "UPDATE baglanti SET son_hata = $2 WHERE id = $1", hata === null ? [id] : [id, temizYazi(hata).slice(0, 400)]); };
