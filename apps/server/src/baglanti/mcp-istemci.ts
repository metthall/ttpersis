/**
 * MCP istemcisi (Craft ve genel MCP sunucuları). Her çağrı kendi oturumunu açıp kapatır; aynı bağlantının çağrıları sıraya girer
 * (yenilenen OAuth belirteci başka çağrınınkinin üstüne yazılmasın). Giriş gerekiyorsa kullanıcının tarayıcısında açılacak adres döner.
 */
import { randomBytes } from "node:crypto";
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/client";
import type { BaglantiAraci } from "@bordro/db/akis";
import { islem, type Havuz } from "@bordro/db-pg";
import { sirTemizle } from "../google/oauth.js";
import { HttpHatasi } from "../kimlik.js";
import { baglantiBul, servisHatasi, sirCoz, sirYaz, type Baglanti, type Sir } from "./depo.js";
import { kisalt, sayiCoz, temizJson } from "./kayit.js";

const SURE = 60_000, EN_COK_ARAC = 200;
export const GIRIS_GEREKLI = "giris-gerekli";
const girisHatasi = (b: Baglanti) => new HttpHatasi(422, GIRIS_GEREKLI, `${b.ad} giriş istiyor; AI > Bağlantılar'da “Giriş yap”a basın`);

const SIRA = new Map<number, Promise<unknown>>();
export function sirayla<T>(id: number, is: () => Promise<T>): Promise<T> {
  const p = (SIRA.get(id) ?? Promise.resolve()).then(is, is), bitti = p.catch(() => undefined);
  SIRA.set(id, bitti); void bitti.then(() => { if (SIRA.get(id) === bitti) SIRA.delete(id); });
  return p;
}

/** OAuth durumu bağlantının şifreli alanında durur. `yonlendir` yoksa (arka plan) giriş başlatılmaz. */
function saglayici(db: Havuz, b: Baglanti, s: Sir, donus: string, yonlendir?: (u: URL) => void): OAuthClientProvider {
  const o = (s.oauth ??= {}), yaz = () => sirYaz(db, b.id, s);
  return {
    get redirectUrl() { return donus; },
    get clientMetadata() { return { client_name: "TT Persis", redirect_uris: [donus], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }; },
    state: () => o.durum ?? "",
    clientInformation: () => o.istemci as ReturnType<OAuthClientProvider["clientInformation"]>,
    saveClientInformation: async (x) => { o.istemci = x; await yaz(); },
    tokens: () => o.belirtec as ReturnType<OAuthClientProvider["tokens"]>,
    saveTokens: async (x) => { o.belirtec = x; await yaz(); },
    redirectToAuthorization: (u) => { if (!yonlendir) throw girisHatasi(b); yonlendir(u); },
    saveCodeVerifier: async (x) => { if (yonlendir) { o.dogrulayici = x; await yaz(); } },
    codeVerifier: () => o.dogrulayici ?? "",
    saveDiscoveryState: async (x) => { o.kesif = x; await yaz(); },
    discoveryState: () => o.kesif as ReturnType<NonNullable<OAuthClientProvider["discoveryState"]>>,
    invalidateCredentials: async (ne) => {
      if (ne === "all" || ne === "client") delete o.istemci;
      if (ne === "all" || ne === "tokens") delete o.belirtec;
      if (ne === "all" || ne === "discovery") delete o.kesif;
      if (ne === "all" || ne === "verifier") delete o.dogrulayici;
      await yaz();
    },
  };
}
function tasiyici(db: Havuz, b: Baglanti, s: Sir, donus: string, yonlendir?: (u: URL) => void): StreamableHTTPClientTransport {
  const adres = s.gizliAdres ?? b.adres;
  if (!adres) throw servisHatasi("Bağlantının adresi yok");
  return new StreamableHTTPClientTransport(new URL(adres), { authProvider: s.anahtar ? { token: async () => s.anahtar } : saglayici(db, b, s, donus, yonlendir) });
}
const istemci = () => new Client({ name: "tt-persis", version: "1.0.0" });
function cevir(e: unknown, b: Baglanti, s: Sir): HttpHatasi {
  if (e instanceof HttpHatasi) return e;
  if (e instanceof UnauthorizedError) return s.anahtar ? servisHatasi(`${b.ad} anahtarı kabul etmedi; AI > Bağlantılar'da yenileyin`) : girisHatasi(b);
  const x = e as Error & { cause?: { code?: string } }, o = (s.oauth?.belirtec ?? {}) as { access_token?: string; refresh_token?: string };
  return servisHatasi(`${b.ad}: ${/timed? ?out/i.test(x.message) ? "zamanında yanıt vermedi" : x.cause?.code ? `ulaşılamadı (${x.cause.code})` : sirTemizle(x.message, [s.gizliAdres, s.anahtar, o.access_token, o.refresh_token])}`);
}
async function oturum<T>(db: Havuz, id: number, is: (c: Client) => Promise<T>): Promise<T> {
  return sirayla(id, async () => {
    const b = await baglantiBul(db, id), s = sirCoz(b), c = istemci();
    try { await c.connect(tasiyici(db, b, s, s.oauth?.donus ?? "http://127.0.0.1/api/baglanti/donus"), { timeout: SURE }); return await is(c); } catch (e) { throw cevir(e, b, s); } finally { await c.close().catch(() => undefined); }
  });
}

/** Sunucunun araçları; okuma olduğunu söylemeyen araç yazan sayılır. Kullanıcının elle değiştirdiği “yazan” işareti korunur. */
export async function mcpAraclari(db: Havuz, id: number): Promise<BaglantiAraci[]> {
  const araclar = await oturum(db, id, async (c) => {
    const l: BaglantiAraci[] = []; let cursor: string | undefined;
    do {
      const r = await c.listTools(cursor ? { cursor } : undefined, { timeout: SURE });
      l.push(...r.tools.map((t) => ({ ad: t.name, baslik: (t.title ?? t.annotations?.title ?? t.name).slice(0, 120), aciklama: (t.description ?? "").slice(0, 2000), yazan: t.annotations?.readOnlyHint !== true, sema: t.inputSchema as Record<string, unknown> })));
      cursor = r.nextCursor;
    } while (cursor && l.length < EN_COK_ARAC);
    return l.slice(0, EN_COK_ARAC);
  });
  return islem(db, async (q) => {
    const eski = new Map(((await q.query<{ araclar: BaglantiAraci[] }>("SELECT araclar FROM baglanti WHERE id = $1 FOR UPDATE", [id])).rows[0]?.araclar ?? []).filter((x) => x.elle).map((x) => [x.ad, x.yazan]));
    const yeni = araclar.map((x) => (eski.has(x.ad) ? { ...x, yazan: eski.get(x.ad)!, elle: true } : x));
    await q.query("UPDATE baglanti SET araclar = $2 WHERE id = $1", [id, temizJson(yeni)]);
    return yeni;
  });
}
/** Metin girdilerini aracın beklediği türe çevirir ("5" → 5, "true" → true, "[…]" → liste). */
export function girdiCevir(sema: Record<string, unknown> | undefined, g: Record<string, unknown>): Record<string, unknown> {
  const oz = (sema?.properties ?? {}) as Record<string, { type?: string | string[] }>;
  return Object.fromEntries(Object.entries(g).filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => {
    const t = [oz[k]?.type ?? []].flat();
    if (typeof v !== "string" || t.includes("string")) return [k, v];
    if ((t.includes("number") || t.includes("integer")) && v.trim()) return [k, sayiCoz(v, k)];
    if (t.includes("boolean")) return [k, /^(true|evet|1)$/i.test(v)];
    if (t.includes("array") || t.includes("object")) { try { return [k, JSON.parse(v)]; } catch { return [k, t.includes("array") ? v.split(",").map((x) => x.trim()) : v]; } }
    return [k, v];
  }));
}
export async function mcpCagir(db: Havuz, b: Baglanti, arac: string, girdi: Record<string, unknown>): Promise<string> {
  const t = b.araclar.find((x) => x.ad === arac);
  if (!t) throw servisHatasi(`${b.ad} bağlantısında “${arac}” aracı yok; araçları yenileyin`);
  const r = await oturum(db, b.id, (c) => c.callTool({ name: arac, arguments: girdiCevir(t.sema, girdi) }, { timeout: SURE }));
  const metin = (r.content ?? []).map((x) => (x.type === "text" ? x.text : x.type === "resource" && "text" in x.resource ? String(x.resource.text) : `[${x.type}]`)).join("\n").trim();
  if (r.isError) throw servisHatasi(`${b.ad}: ${kisalt(metin || "araç hata verdi", 300)}`);
  return kisalt(metin || (r.structuredContent ? JSON.stringify(r.structuredContent) : "Tamam"));
}

/** Girişi başlatır; giriş gerekmiyorsa null döner. */
export const girisBaslat = (db: Havuz, id: number, donus: string): Promise<string | null> => sirayla(id, async () => {
  const b = await baglantiBul(db, id), s = sirCoz(b), c = istemci(); let adres: string | null = null;
  s.oauth = { ...(s.oauth?.donus === donus ? s.oauth : {}), donus, durum: `${id}.${randomBytes(32).toString("base64url")}`, durumBitis: Date.now() + 10 * 60_000 };
  await sirYaz(db, id, s);
  try { await c.connect(tasiyici(db, b, s, donus, (u) => { adres = u.toString(); }), { timeout: SURE }); return null; } catch (e) {
    if (adres && /^https?:/.test(adres)) return adres;
    throw cevir(e, b, s);
  } finally { await c.close().catch(() => undefined); }
});
/** Servisin sayfasından dönüş: tek kullanımlık `state` denetlenir, kod belirtece çevrilir. */
export async function girisBitir(db: Havuz, sorgu: URLSearchParams): Promise<Baglanti> {
  const durum = sorgu.get("state") ?? "", id = Number(durum.split(".")[0]);
  if (!Number.isSafeInteger(id) || id <= 0) throw servisHatasi("Giriş isteği tanınmadı; yeniden deneyin");
  const b = await sirayla(id, async () => {
    const b = await baglantiBul(db, id), s = sirCoz(b), o = s.oauth;
    if (!o?.durum || o.durum !== durum || (o.durumBitis ?? 0) < Date.now()) throw servisHatasi("Giriş isteğinin süresi dolmuş; yeniden deneyin");
    delete o.durum; delete o.durumBitis;
    await sirYaz(db, id, s);
    try { await tasiyici(db, b, s, o.donus ?? "", () => undefined).finishAuth(sorgu); } catch (e) { throw cevir(e, b, s); }
    delete o.dogrulayici; await sirYaz(db, id, s);
    return b;
  });
  await mcpAraclari(db, id);
  return b;
}
