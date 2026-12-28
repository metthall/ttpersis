/**
 * Dış API kapısı (`/api/v1/*`): açık mı → anahtar → istek sınırı → grup izni → uç (SALT OKUNUR işlemde) → günlük.
 * Veri, Database ekranının ayrı salt okunur PostgreSQL rolüyle okunur; o rol kurulu değilse API açılamaz (yalnız uydurma deneme veritabanında uygulama rolü kullanılır).
 * Uygulama rolü yalnız anahtar özetini okumak ve günlüğe yazmak içindir. Oturum çerezi burada hiç kullanılmaz.
 */
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Havuz, Sorgulayici } from "@bordro/db-pg";
import { jsonYanit } from "../http.js";
import { HttpHatasi } from "../kimlik.js";
import type { Log } from "../log.js";
import { okumaHavuzu } from "../rpc/db.js";
import { mcpIstegi } from "./mcp.js";
import { UCLAR, type ApiAnahtari, type UcYaniti } from "./uclar.js";

export const API_KOKU = "/api/v1";
const YANLIS_SINIRI = 20, GUNLUK_SAKLAMA_GUN = 90;

export const anahtarOzeti = (a: string): string => createHash("sha256").update(a).digest("hex");
export function anahtarUret(): { anahtar: string; onek: string; ozet: string } {
  const anahtar = `hrs_${randomBytes(32).toString("base64url")}`;
  return { anahtar, onek: anahtar.slice(0, 9), ozet: anahtarOzeti(anahtar) };
}
export async function apiAyari(q: Sorgulayici): Promise<{ acik: boolean; kapaliGruplar: string[] }> {
  const r = (await q.query<{ anahtar: string; deger: string }>("SELECT anahtar, deger FROM ayar WHERE anahtar IN ('api.acik', 'api.kapali_gruplar', 'api.bordro_acik')")).rows;
  const al = (a: string) => r.find((x) => x.anahtar === a)?.deger;
  const kapali = (JSON.parse(al("api.kapali_gruplar") ?? "[]") as string[]).filter((g) => g !== "bordro");
  if (al("api.bordro_acik") !== "1") kapali.push("bordro");   // TC ve ücret içerir: yönetici ayrıca açana kadar kapalıdır
  return { acik: al("api.acik") === "1", kapaliGruplar: kapali };
}
export function apiOkumaHavuzu(db: Havuz): { havuz: Havuz | null; tur: "ayri" | "deneme" | "yok" } {
  const h = okumaHavuzu(db);
  if (h) return { havuz: h, tur: "ayri" };
  return process.env.TT_DENEME_VERITABANI === "1" ? { havuz: db, tur: "deneme" } : { havuz: null, tur: "yok" };
}

/** Son 60 saniyedeki istekler (bellekte; sunucu yeniden başlayınca sıfırlanır). Dönen değer kalan haktır; sınır dolduysa -1. */
const pencereler = new Map<string, number[]>();
function kalanHak(ad: string, sinir: number, say = true): number {
  const simdi = Date.now(), l = (pencereler.get(ad) ?? []).filter((t) => simdi - t < 60_000);
  if (l.length >= sinir) { pencereler.set(ad, l); return -1; }
  if (say) l.push(simdi);
  if (l.length) pencereler.set(ad, l); else pencereler.delete(ad);
  return sinir - l.length;
}
const cokSik = () => new HttpHatasi(429, "cok-sik-istek", "Çok sık istek; bir dakika sonra yeniden deneyin");

function ucBul(yol: string) {
  const p = yol.split("/");
  for (const uc of UCLAR) {
    const d = uc.desen.split("/"), params: Record<string, string> = {};
    if (d.length === p.length && d.every((x, i) => (x.startsWith(":") ? ((params[x.slice(1)] = p[i]!), true) : x === p[i]))) return { uc, params };
  }
  return null;
}

let sonTemizlik = 0;
async function gunluk(db: Havuz, g: { anahtarId: number | null; uc: string; firmaId?: number; kayit: number; kod: number; ms: number; ip: string | null }): Promise<void> {
  await db.query("INSERT INTO api_gunluk (anahtar_id, uc, firma_id, kayit, kod, ms, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)", [g.anahtarId, g.uc, g.firmaId ?? null, g.kayit, g.kod, g.ms, g.ip]);
  if (Date.now() - sonTemizlik > 86_400_000) { sonTemizlik = Date.now(); await db.query("DELETE FROM api_gunluk WHERE zaman < now() - make_interval(days => $1)", [GUNLUK_SAKLAMA_GUN]); }
}

interface Gecerli { anahtar: ApiAnahtari; kapaliGruplar: string[] }
type AnahtarSatiri = ApiAnahtari & { gecerli: boolean };
const hataYap = (e: unknown, log: Log): HttpHatasi => {
  if (e instanceof HttpHatasi) return e;
  log("hata", "API hatası", { hata: (e as Error).message });
  return new HttpHatasi(500, "sunucu-hatasi", "Sunucu hatası");
};

/** Açık mı + anahtar geçerli mi. Tanınan ama süresi dolmuş/iptal anahtarın kimliği günlüğe girsin diye `gorulen` ile bildirilir. */
async function anahtarDogrula(db: Havuz, yetki: string | undefined, ip: string | null, gorulen?: (id: number) => void): Promise<Gecerli> {
  const ayar = await apiAyari(db), ipAdi = `ip:${ip ?? "?"}`;
  if (!ayar.acik) throw new HttpHatasi(503, "api-kapali", "API kapalı");
  if (kalanHak(ipAdi, YANLIS_SINIRI, false) < 0) throw cokSik();
  const metin = /^Bearer (hrs_[A-Za-z0-9_-]{43})$/.exec(yetki ?? "")?.[1];
  const satir = metin ? (await db.query<AnahtarSatiri>(
    `SELECT id, ad, firmalar, gruplar, dakika_siniri AS "dakikaSiniri", to_char(bitis, 'YYYY-MM-DD') AS bitis,
            iptal_zamani IS NULL AND bitis >= (now() AT TIME ZONE 'Europe/Istanbul')::date AS gecerli FROM api_anahtar WHERE ozet = $1`, [anahtarOzeti(metin)])).rows[0] : undefined;
  if (satir) gorulen?.(satir.id);
  if (!satir?.gecerli) { kalanHak(ipAdi, YANLIS_SINIRI); throw new HttpHatasi(401, "anahtar-gecersiz", "API anahtarı yok, geçersiz, süresi dolmuş ya da iptal edilmiş"); }
  return { anahtar: { ...satir, firmalar: satir.firmalar?.map(Number) ?? null }, kapaliGruplar: ayar.kapaliGruplar };   // BIGINT[] öğeleri metin gelir
}

export interface ApiCagrisi { yol: string; sorgu: URLSearchParams; yetki: string | undefined; ip: string | null; /** Günlükte uç adının önüne yazılır */ kaynak?: string }
/** Tek okuma çağrısı: denetler, okur, günlüğe yazar. Hem `/api/v1/*` hem MCP araçları buradan geçer. */
export async function apiCagir(db: Havuz, log: Log, c: ApiCagrisi): Promise<{ kod: number; govde: Record<string, unknown> }> {
  const bas = Date.now(), bulunan = ucBul(c.yol);
  let anahtarId: number | null = null, sonuc: UcYaniti | null = null, hata: HttpHatasi | null = null, firmaId: number | undefined;
  try {
    const { anahtar, kapaliGruplar } = await anahtarDogrula(db, c.yetki, c.ip, (id) => { anahtarId = id; });
    const kalan = kalanHak(`anahtar:${anahtar.id}`, anahtar.dakikaSiniri);
    if (kalan < 0) throw cokSik();
    if (!bulunan) throw new HttpHatasi(404, "bulunamadi", "Böyle bir uç yok");
    const grup = bulunan.uc.grup;
    if (grup && (kapaliGruplar.includes(grup) || !anahtar.gruplar.includes(grup))) throw new HttpHatasi(403, "grup-kapali", "Bu veri grubu bu anahtara kapalı");
    const { havuz } = apiOkumaHavuzu(db);
    if (!havuz) throw new HttpHatasi(503, "okuma-rolu-yok", "Salt okunur veritabanı bağlantısı kurulu değil");
    const q = await havuz.connect();
    try {
      await q.query("BEGIN READ ONLY");
      sonuc = await bulunan.uc.yurut({ q, anahtar, params: bulunan.params, sorgu: c.sorgu, kalan });
    } finally { await q.query("ROLLBACK").catch(() => undefined); q.release(); }
    firmaId = sonuc.firmaId;
  } catch (e) {
    hata = hataYap(e, log);
    if (typeof hata.ek.firmaId === "number") firmaId = hata.ek.firmaId;
  }
  // Kapalıyken ve sınır aşılmış tanınmayan adreste günlük şişirilmez. Günlüğe yazılamayan istek veri döndürmez: kimin ne okuduğu hep kayıtlı kalsın.
  if (hata?.kod !== "api-kapali" && !(hata?.durum === 429 && anahtarId === null)) {
    try { await gunluk(db, { anahtarId, uc: `${c.kaynak ?? ""}${bulunan?.uc.desen ?? "(tanınmayan yol)"}`, firmaId, kayit: sonuc?.kayit ?? 0, kod: hata?.durum ?? 200, ms: Date.now() - bas, ip: c.ip }); }
    catch (e) { log("hata", "API günlüğü yazılamadı", { hata: (e as Error).message }); hata ??= new HttpHatasi(500, "sunucu-hatasi", "Sunucu hatası"); }
  }
  return hata ? { kod: hata.durum, govde: { hata: hata.kod, mesaj: hata.message } } : { kod: 200, govde: sonuc!.govde };
}

/** `/api/v1` altındaki her istek. `/api/v1/mcp` Claude'un bağlandığı uçtur (mcp.ts). */
export async function apiIstegi(istek: IncomingMessage, yanit: ServerResponse, url: URL, db: Havuz, log: Log, ip: string | null): Promise<void> {
  const yol = url.pathname.slice(API_KOKU.length) || "/", yetki = istek.headers.authorization;
  try {
    if (yol === "/mcp") {
      const { anahtar, kapaliGruplar } = await anahtarDogrula(db, yetki, ip);
      const acik = (g: string) => anahtar.gruplar.includes(g) && !kapaliGruplar.includes(g);
      return await mcpIstegi(istek, yanit, acik, (y) => apiCagir(db, log, { yol: y, sorgu: new URLSearchParams("limit=500"), yetki, ip, kaynak: "Claude: " }));
    }
    if (istek.method !== "GET") { yanit.setHeader("allow", "GET"); throw new HttpHatasi(405, "yalniz-okuma", "API yalnız okur (GET)"); }
    if (yol === "/saglik") {
      if (!(await apiAyari(db)).acik) throw new HttpHatasi(503, "api-kapali", "API kapalı");
      return jsonYanit(yanit, 200, { durum: "ok", surum: "v1" });
    }
    const r = await apiCagir(db, log, { yol, sorgu: url.searchParams, yetki, ip });
    if (r.kod === 429) yanit.setHeader("retry-after", "60");
    jsonYanit(yanit, r.kod, r.govde);
  } catch (e) {
    const h = hataYap(e, log);
    if (h.durum === 429) yanit.setHeader("retry-after", "60");
    if (!yanit.headersSent) jsonYanit(yanit, h.durum, { hata: h.kod, mesaj: h.message }); else yanit.end();
  }
}
