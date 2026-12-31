/**
 * Veri kaynağı bağlayıcıları: bir kaynağa bağlanıp tabloyu OKUR (hiçbiri karşı tarafa yazmaz).
 * Klasör/Excel dosyası sunucunun disklerinden ya da ağdaki paylaşımdan; veritabanı, e-posta ve Synology Python işçisinden; REST ve Google Sheets doğrudan okunur.
 */
import { createHash } from "node:crypto";
import { access, realpath, stat, readFile, readdir } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { z } from "zod";
import { IptalEdildi, PythonHatasi, type Isci } from "../cikti/isci.js";
import { YUKLEME_BOYUT_SINIRI } from "../rotalar/yukleme.js";
import { agPaylasimi, csvCoz, desenUyar, dosyaKalibi, gercekKlasor, hata422, klasorCoz, klasorHatasi, klasorTemizle, METIN_DOSYASI, okunanHedef, SECILEBILIR_DOSYA, TABLO_DOSYASI, tamYol, veriKoku, type Hedef } from "./klasor.js";

export const TURLER = ["KLASOR", "EXCEL_DOSYA", "HARICI_SQL", "GOOGLE_SHEETS", "REST_API", "EPOSTA_IMAP", "SYNOLOGY_DSM"] as const;
export type KaynakTuru = (typeof TURLER)[number];
export const dosyaTuru = (t: KaynakTuru): boolean => t === "KLASOR" || t === "EXCEL_DOSYA";
export const ENCOK_SATIR = 20_000;
export const ZAMAN_ASIMI_MS = 60_000;

// eslint-disable-next-line no-control-regex -- satır sonu ve denetim karakteri bağlantı ayarında yer almaz
const DENETIM = /[\u0000-\u001f\u007f]/;
const metin = (n: number) => z.string().trim().max(n).refine((s) => !DENETIM.test(s), "geçersiz karakter");
const dolu = (n: number) => metin(n).refine((s) => s.length > 0, "boş olamaz");
const port = z.number().int().min(1).max(65535).nullish();
const tablo = { sayfa: metin(100).nullish(), baslikSatiri: z.number().int().min(1).max(100).default(1) };
/** Kullanıcı adı ve parola yalnız ağ paylaşımında (`\\bilgisayar\paylasim`) kullanılır. */
const dosya = { ...tablo, kullanici: metin(200).nullish(), gizliSutunlar: z.array(z.string().max(220)).max(2000).default([]) };
const httpAdresi = dolu(1000).refine((u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !x.username && !x.password; } catch { return false; } }, "http/https adresi olmalı (parola adrese yazılmaz)");

export const AYAR_SEMALARI = {
  /** `dosyalar`: seçilenler alt alta okunur; boşsa (null) klasördeki en yeni dosya. */
  KLASOR: z.object({ ...dosya, dosyalar: z.array(z.string().min(1).max(255)).min(1, "en az bir dosya işaretleyin").max(200).nullish() }).strict(),
  EXCEL_DOSYA: z.object(dosya).strict(),
  REST_API: z.object({ url: httpAdresi, yetki: z.enum(["YOK", "API_KEY", "BEARER", "BASIC"]).default("YOK"), baslikAdi: metin(60).regex(/^[A-Za-z0-9-]*$/).nullish(), kullanici: metin(200).nullish(),
    yontem: z.enum(["GET", "POST"]).default("GET"), govde: z.string().max(10_000).nullish(), jsonYolu: metin(200).nullish() }).strict(),
  GOOGLE_SHEETS: z.object({ url: dolu(1000).refine((u) => /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{10,}/.test(u), "Google Sheets bağlantısı olmalı"), sayfaAdi: metin(100).nullish() }).strict(),
  HARICI_SQL: z.object({ motor: z.enum(["MSSQL", "POSTGRESQL", "MYSQL", "SQLITE", "MSSQL_MDF", "ODBC"]), sunucu: metin(200).nullish(), port, veritabani: metin(200).nullish(), kullanici: metin(200).nullish(),
    dsn: metin(100).regex(/^[^;{}=]*$/).nullish(), windowsYetki: z.boolean().default(false), ssl: z.boolean().default(false), sorgu: z.string().trim().min(1).max(20_000) }).strict()
    .refine((a) => ![a.sunucu, a.veritabani, a.kullanici].some((s) => /[;{}]/.test(s ?? "")), "bağlantı alanında ; { } kullanılamaz")
    .refine((a) => (a.motor === "ODBC" ? !!a.dsn : !!a.veritabani), "veritabanı (ODBC'de bağlantı adı) boş olamaz")
    .refine((a) => !["MSSQL", "POSTGRESQL", "MYSQL"].includes(a.motor) || !!a.sunucu, "sunucu adresi boş olamaz"),
  EPOSTA_IMAP: z.object({ sunucu: dolu(200), port, kullanici: dolu(200), klasor: metin(100).regex(/^[^"\\]*$/).nullish(), gonderen: metin(200).regex(/^[^"\\]*$/).nullish(), konu: metin(200).nullish(),
    desen: metin(120).nullish(), mod: z.enum(["EN_YENI", "TUMU"]).default("EN_YENI"), sonGun: z.number().int().min(0).max(366).default(30), ...tablo }).strict(),
  SYNOLOGY_DSM: z.object({ url: dolu(300), kullanici: dolu(200), yol: dolu(500), desen: metin(120).nullish(), sslYoksay: z.boolean().default(false), ...tablo }).strict(),
} satisfies Record<KaynakTuru, z.ZodTypeAny>;
export type Ayar<T extends KaynakTuru = KaynakTuru> = z.infer<(typeof AYAR_SEMALARI)[T]>;

export interface Tanim { tur: KaynakTuru; hedef: Hedef | null; klasor: string | null; desen: string; ayar: Record<string, unknown> }
export interface Cekim { sutunlar: string[]; satirlar: unknown[][]; toplam: number; bilgi: string | null; ozet: string; dosyaAd?: string; dosya?: Buffer }
/** `ayni`: içerik son çekimle aynı. `bos`: bağlantı kuruldu ama henüz okunacak bir şey yok. */
export type CekimSonucu = Cekim | { ayni: true } | { bos: string };

/** Kayıtlı parolanın gideceği yer: değişirse parola yeniden istenir (parola başka adrese gönderilemesin). */
export function parolaAdresi(tur: KaynakTuru, a: Record<string, unknown>, klasor: string | null = null): string {
  if (dosyaTuru(tur)) { const p = agPaylasimi(klasor); return p && a.kullanici ? JSON.stringify([p.toLowerCase(), a.kullanici]) : ""; }
  if (tur === "REST_API") return JSON.stringify([new URL(String(a.url)).origin, a.yetki, a.baslikAdi ?? null, a.kullanici ?? null]);
  if (tur === "HARICI_SQL") return JSON.stringify([a.motor, a.sunucu ?? null, a.port ?? null, a.dsn ?? null, a.kullanici ?? null]);
  if (tur === "EPOSTA_IMAP") return JSON.stringify([a.sunucu, a.port ?? null, a.kullanici]);
  if (tur === "SYNOLOGY_DSM") return JSON.stringify([a.url, a.kullanici, a.sslYoksay]);
  return "";
}

const hucre = (v: unknown): unknown => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  const s = typeof v === "string" ? v : typeof v === "bigint" ? String(v) : JSON.stringify(v);
  return s.replace(/\u0000/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd").slice(0, 32_000);
};
const basliklar = (h: unknown[], n: number): string[] => {
  const var_ = new Set<string>();
  return Array.from({ length: n }, (_, i) => {
    const kok = String(hucre(h[i]) ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || `Sütun ${i + 1}`;
    let ad = kok; for (let k = 2; var_.has(ad); k++) ad = `${kok} (${k})`;
    var_.add(ad); return ad;
  });
};
function paketle(ham: unknown[], satirlar: unknown[][], toplam: number, bilgi: string | null, ek: Partial<Cekim> = {}): Cekim {
  let genislik = ham.length;   // büyük tabloda Math.max(...) yığını taşırır
  for (const s of satirlar) if (s.length > genislik) genislik = s.length;
  const sutunlar = basliklar(ham, genislik), t = satirlar.slice(0, ENCOK_SATIR).map((s) => Array.from({ length: genislik }, (_, i) => hucre(s[i])));
  const ozet = ek.ozet ?? createHash("sha256").update(JSON.stringify([sutunlar, t, toplam])).update(ek.dosya ?? "").digest("hex");
  return { ...ek, sutunlar, satirlar: t, toplam: Math.max(toplam, satirlar.length), bilgi, ozet };
}
/** [{ad: değer}] → sütunlar + satırlar. */
function nesnelerden(satirlar: Array<Record<string, unknown>>, sutunlar?: string[]) {
  const s = sutunlar ?? [...new Set(satirlar.slice(0, ENCOK_SATIR).flatMap((x) => Object.keys(x)))];
  return { sutunlar: s, satirlar: satirlar.slice(0, ENCOK_SATIR).map((x) => s.map((k) => x[k])) };
}
/** Kaydedilen klasör yazımına uygun ayraçla alt yol. */
export const altYol = (k: string, ad: string): string => (/[\\/]$/.test(k) ? k + ad : `${k}${k.includes("\\") ? "\\" : "/"}${ad}`);
const csvTablo = (b: Buffer, baslik = 1) => { const t = csvCoz(b); return { ham: t[baslik - 1] ?? [], satirlar: t.slice(baslik) }; };

interface Bulunan { ad: string; yol: string; boyut: number; ms: number }
/** Klasördeki uygun dosyalar, en yenisi önce (kopyalanması süren dosya atlanır). */
async function uygunDosyalar(klasor: string, desen: string, hedef: Hedef | null = null): Promise<Bulunan[]> {
  const r: Bulunan[] = [];
  for (const d of await readdir(klasor, { withFileTypes: true })) {
    if (!d.isFile() || /^(~\$|\.)/.test(d.name) || !dosyaKalibi(hedef).test(d.name) || !desenUyar(desen, d.name)) continue;
    const s = await stat(join(klasor, d.name)).catch(() => null);
    if (s && Date.now() - s.mtimeMs >= 3000) r.push({ ad: d.name, yol: join(klasor, d.name), boyut: s.size, ms: Math.trunc(s.mtimeMs) });
  }
  return r.sort((x, y) => y.ms - x.ms);
}
export interface DosyaTablosu { sayfalar: string[]; sayfa: string | null; sutunlar: string[]; satirlar: unknown[][]; toplam: number }
/** Dosyanın seçilen sayfası, bütün sütunlarıyla. Seçilen sayfa dosyada yoksa başka sayfaya geçilmez. */
export async function dosyaTablosu(d: Pick<Bulunan, "ad" | "yol" | "boyut">, a: Partial<Ayar<"KLASOR">>, isci: Isci, signal: AbortSignal, sayfaZorunlu = true): Promise<DosyaTablosu> {
  if (d.boyut > YUKLEME_BOYUT_SINIRI) throw new Error(`${d.ad} çok büyük (en çok ${YUKLEME_BOYUT_SINIRI / 1024 / 1024} MB)`);
  let sayfalar: string[] = [], sayfa: string | null = null, p: Cekim;
  if (METIN_DOSYASI.test(d.ad)) { const c = csvTablo(await readFile(d.yol), a.baslikSatiri ?? 1); p = paketle(c.ham, c.satirlar, c.satirlar.length, null, { ozet: "-" }); }
  else {
    const k = await isci.cagir<{ sayfalar: string[]; sayfa: string; basliklar: string[]; satirlar: Array<{ h: unknown[] }> }>("excel.oku", { yol: d.yol, sayfa: a.sayfa || null, baslik_satiri: a.baslikSatiri ?? 1 }, ZAMAN_ASIMI_MS, { signal });
    if (sayfaZorunlu && a.sayfa && k.sayfa !== a.sayfa) throw new Error(`${d.ad} içinde "${a.sayfa}" sayfası yok; kaynağı düzenleyip sayfayı yeniden seçin`);
    ({ sayfalar, sayfa } = k);
    p = paketle(k.basliklar, k.satirlar.map((s) => s.h), k.satirlar.length, null, { ozet: "-" });
  }
  return { sayfalar, sayfa, sutunlar: p.sutunlar, satirlar: p.satirlar, toplam: p.toplam };
}
/** İşareti kaldırılan sütunları çıkarır; dosyaya sonradan eklenen sütun görünür. */
export function sutunGizle<T extends { sutunlar: string[]; satirlar: unknown[][] }>(t: T, gizli: readonly string[] | null | undefined): T {
  if (!gizli?.length) return t;
  const g = new Set(gizli), kalan = t.sutunlar.flatMap((s, i) => (g.has(s) ? [] : [i]));
  if (!kalan.length) throw new Error("Bütün sütunların işareti kaldırılmış; en az birini işaretleyin");
  return { ...t, sutunlar: kalan.map((i) => t.sutunlar[i]!), satirlar: t.satirlar.map((r) => kalan.map((i) => r[i])) };
}
/** Birden çok dosya alt alta: sütunlar ada göre birleşir, başa dosya adı gelir. */
function altAlta(tablolar: Array<{ ad: string; sutunlar: string[]; satirlar: unknown[][] }>): { sutunlar: string[]; satirlar: unknown[][] } {
  const sutunlar = [...new Set(tablolar.flatMap((t) => t.sutunlar))];
  return { sutunlar: ["Dosya", ...sutunlar], satirlar: tablolar.flatMap((t) => { const yer = sutunlar.map((s) => t.sutunlar.indexOf(s)); return t.satirlar.map((r) => [t.ad, ...yer.map((i) => (i < 0 ? null : r[i]))]); }) };
}
/** Paylaşılan klasöre, verildiyse Windows kullanıcısıyla oturum açar (oturum sunucu kapanana dek sürer). */
export async function agOturumu(t: Tanim, gizli: string | null, isci: Isci, signal = AbortSignal.timeout(ZAMAN_ASIMI_MS)): Promise<void> {
  const yol = agPaylasimi(t.klasor), kullanici = t.ayar.kullanici;
  if (!yol || !kullanici) return;
  if (!gizli) throw new Error("Ağ klasörünün parolası girilmemiş");
  await isci.cagir("ag.baglan", { yol, kullanici, parola: gizli }, ZAMAN_ASIMI_MS, { signal });
}
async function klasorDosyalari(t: Tanim, gizli: string | null, isci: Isci, signal: AbortSignal): Promise<Bulunan[]> {
  await agOturumu(t, gizli, isci, signal);
  try { return await uygunDosyalar(await gercekKlasor(t.klasor!), t.desen, t.hedef); } catch (e) { throw new Error(klasorHatasi(e, t.klasor)); }
}
/** NAS kaynağı tek dosyaya da bağlanabilir (PDF dahil): o zaman klasörü ve yalnız o dosya. */
export function nasYeri(yol: string): { klasor: string; tek: string | null } {
  const y = `/${yol.split("/").filter(Boolean).join("/")}`, i = y.lastIndexOf("/");
  return SECILEBILIR_DOSYA.test(y) ? { klasor: y.slice(0, i), tek: y.slice(i + 1) } : { klasor: y === "/" ? "" : y, tek: null };
}

/** Synology NAS klasöründeki hedefe ve desene uyan dosyalar, en yenisi önce. */
export async function nasDosyalari(t: Tanim, gizli: string | null, isci: Isci, signal: AbortSignal): Promise<{ klasor: string; tek: string | null; dosyalar: Bulunan[] }> {
  const a = t.ayar as Ayar<"SYNOLOGY_DSM">, { klasor, tek } = nasYeri(String(a.yol));
  const l = await isci.cagir<Array<Oge & { boyut: number; mtime: number }>>("synology.klasorler", { ...nasParametre(a, gizli), yol: klasor || null, ayrinti: true }, ZAMAN_ASIMI_MS + 5000, { signal });
  const dosyalar = l
    .filter((o) => !o.klasor && !/^(~\$|\.)/.test(o.ad) && (tek ? o.ad === tek : dosyaKalibi(t.hedef).test(o.ad) && desenUyar(String(a.desen || "*"), o.ad)))
    .map((o) => ({ ad: o.ad, yol: o.yol, boyut: o.boyut, ms: Math.trunc(o.mtime * 1000) }))
    .sort((x, y) => y.ms - x.ms);
  return { klasor, tek, dosyalar };
}

async function klasordenOku(t: Tanim, gizli: string | null, isci: Isci, sonOzet: string | null, signal: AbortSignal): Promise<CekimSonucu> {
  const a = t.ayar as Ayar<"KLASOR">, hepsi = await klasorDosyalari(t, gizli, isci, signal);
  const secilen = a.dosyalar ? hepsi.filter((d) => a.dosyalar!.includes(d.ad)).sort((x, y) => x.ad.localeCompare(y.ad, "tr")) : hepsi.slice(0, 1);
  const eksik = (a.dosyalar ?? []).filter((ad) => !secilen.some((d) => d.ad === ad));
  if (!secilen.length) {
    if (t.tur === "EXCEL_DOSYA") throw new Error(`Dosya bulunamadı: ${altYol(t.klasor!, t.desen)}`);
    if (eksik.length) throw new Error(`Seçilen dosya klasörde yok: ${eksik.slice(0, 3).join(", ")}`);
    return { bos: "Klasör izleniyor, henüz uygun dosya yok" };
  }
  const diger = secilen.filter((d) => !TABLO_DOSYASI.test(d.ad));
  if (diger.length) {
    const mesaj = a.dosyalar
      ? `${secilen.length} dosya izleniyor (${secilen.slice(0, 2).map((d) => d.ad).join(", ")}${secilen.length > 2 ? "…" : ""})`
      : `${hepsi.length} dosya izleniyor (${secilen[0]!.ad}${hepsi.length > 1 ? ` ve ${hepsi.length - 1} diğer` : ""})`;
    return { bos: mesaj };
  }
  const ozet = `dosya:${secilen.map((d) => `${d.ad}|${d.boyut}|${d.ms}`).join("/")}`;
  if (ozet === sonOzet) return { ayni: true };
  const bilgi = `${secilen.length === 1 ? secilen[0]!.ad : `${secilen.length} dosya`}${eksik.length ? ` · klasörde bulunamayan: ${eksik.slice(0, 3).join(", ")}` : ""}`;
  const tablolar: Array<{ ad: string; sutunlar: string[]; satirlar: unknown[][]; toplam: number }> = [];
  for (const d of secilen) tablolar.push({ ad: d.ad, ...sutunGizle(await dosyaTablosu(d, a, isci, signal), a.gizliSutunlar) });
  const b = tablolar.length === 1 ? tablolar[0]! : altAlta(tablolar);
  return paketle(b.sutunlar, b.satirlar, tablolar.reduce((n, x) => n + x.toplam, 0), bilgi, { ozet });
}

export interface KaynakYapisi { dosyalar: Array<{ ad: string; boyut: number; degisim: string }>; sayfalar: string[]; sayfa: string | null; sutunlar: string[] }
/** Formdaki seçim listeleri: klasördeki dosyalar, sayfa adları ve sütun adları (hücre değeri dönmez). */
export async function kaynakYapisi(t: Tanim, gizli: string | null, isci: Isci): Promise<KaynakYapisi> {
  const signal = AbortSignal.timeout(ZAMAN_ASIMI_MS), a = t.ayar as Ayar<"KLASOR">, hepsi = await klasorDosyalari(t, gizli, isci, signal);
  if (t.tur === "EXCEL_DOSYA" && !hepsi.length) throw new Error(`Dosya bulunamadı: ${altYol(t.klasor!, t.desen)}`);
  // SGK rapor/belge kaynağı PDF/resim izler: sayfa ve sütun yoktur, dosyalar Excel gibi açılmaya çalışılmaz
  if (okunanHedef(t.hedef)) return { dosyalar: hepsi.slice(0, 500).map((d) => ({ ad: d.ad, boyut: d.boyut, degisim: new Date(d.ms).toISOString() })), sayfalar: [], sayfa: null, sutunlar: [] };
  const sayfalar = new Set<string>(), sutunlar = new Set<string>(); let sayfa: string | null = null;
  for (const d of a.dosyalar ? hepsi.filter((x) => a.dosyalar!.includes(x.ad)) : hepsi.slice(0, 1)) {
    if (!TABLO_DOSYASI.test(d.ad)) continue;   // PDF ve diğer tablo dışı dosyalar Excel gibi açılmaz
    const k = await dosyaTablosu(d, a, isci, signal, false);
    k.sayfalar.forEach((x) => sayfalar.add(x)); k.sutunlar.forEach((x) => sutunlar.add(x)); sayfa ??= k.sayfa;
  }
  return { dosyalar: hepsi.slice(0, 500).map((d) => ({ ad: d.ad, boyut: d.boyut, degisim: new Date(d.ms).toISOString() })), sayfalar: [...sayfalar], sayfa, sutunlar: [...sutunlar] };
}

async function govdeOku(r: Response): Promise<Buffer> {
  const parcalar: Uint8Array[] = []; let n = 0;
  for await (const p of (r.body ?? []) as AsyncIterable<Uint8Array>) { n += p.length; if (n > YUKLEME_BOYUT_SINIRI) throw new Error("Gelen veri çok büyük"); parcalar.push(p); }
  return Buffer.concat(parcalar);
}
async function istek(url: string, secenek: RequestInit): Promise<Response> {
  try { return await fetch(url, secenek); }
  catch (e) { if ((e as Error).name === "TimeoutError" || (e as Error).name === "AbortError") throw e; const kod = ((e as Error).cause as { code?: string } | undefined)?.code; throw new Error(`Adrese ulaşılamadı${kod ? ` (${kod})` : ""}`); }
}
/** "veri.kayitlar" yolu ya da bilinen zarf adları altındaki dizi. */
export function jsonDizisi(v: unknown, yol?: string | null): unknown[] {
  let h = v;
  if (yol?.trim()) {
    for (const p of yol.trim().replace(/^\$\.?/, "").replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean)) h = h !== null && typeof h === "object" && Object.hasOwn(h, p) ? (h as Record<string, unknown>)[p] : undefined;
    if (h === undefined) throw new Error(`Yanıtta "${yol}" bulunamadı`);
  } else if (h && typeof h === "object" && !Array.isArray(h)) {
    const n = h as Record<string, unknown>;
    h = ["data", "items", "results", "records", "rows", "value", "kayitlar", "veri", "sonuc"].map((k) => n[k]).find(Array.isArray) ?? h;
  }
  return Array.isArray(h) ? h : h === null || h === undefined ? [] : [h];
}
async function resttenOku(a: Ayar<"REST_API">, gizli: string | null, signal: AbortSignal): Promise<Cekim> {
  const b: Record<string, string> = { accept: "application/json, text/csv;q=0.9" };
  if (a.yetki !== "YOK" && !gizli) throw new Error("Anahtar / parola girilmemiş");
  if (a.yetki === "API_KEY") b[a.baslikAdi || "X-API-Key"] = gizli!;
  if (a.yetki === "BEARER") b.authorization = `Bearer ${gizli}`;
  if (a.yetki === "BASIC") b.authorization = `Basic ${Buffer.from(`${a.kullanici ?? ""}:${gizli}`).toString("base64")}`;
  if (a.yontem === "POST") b["content-type"] = "application/json";
  const r = await istek(a.url, { method: a.yontem, headers: b, redirect: "manual", signal, ...(a.yontem === "POST" ? { body: a.govde || "{}" } : {}) });   // yönlendirme izlenmez: anahtar başka adrese gitmesin
  if (r.status >= 300 && r.status < 400) throw new Error("Adres başka bir yere yönlendiriyor; son adresi yazın");
  if (r.status === 401 || r.status === 403) throw new Error(`Karşı sistem izin vermedi (${r.status}); anahtarı kontrol edin`);
  if (!r.ok) throw new Error(`Karşı sistem hata döndürdü (${r.status})`);
  const g = await govdeOku(r);
  if (/csv/i.test(r.headers.get("content-type") ?? "")) { const c = csvTablo(g); return paketle(c.ham, c.satirlar, c.satirlar.length, null); }
  let v: unknown; try { v = JSON.parse(g.toString("utf8").replace(/^\ufeff/, "")); } catch { throw new Error("Yanıt JSON ya da CSV değil"); }
  const dizi = jsonDizisi(v, a.jsonYolu), n = nesnelerden(dizi.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : { Değer: x })));
  return paketle(n.sutunlar, n.satirlar, dizi.length, null);
}
export function sheetsAdresi(a: Ayar<"GOOGLE_SHEETS">): string {
  const u = new URL(a.url), id = /\/d\/([A-Za-z0-9_-]+)/.exec(u.pathname)![1], gid = u.searchParams.get("gid") ?? /gid=(\d+)/.exec(u.hash)?.[1];
  return a.sayfaAdi ? `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(a.sayfaAdi)}` : `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid && /^\d+$/.test(gid) ? `&gid=${gid}` : ""}`;
}
export interface CekSecenegi {
  googleSheetsOku?: (url: string, sayfaAdi?: string | null) => Promise<{ sutunlar: string[]; satirlar: unknown[][]; toplam: number; bilgi: string | null } | null>;
}
async function sheetstenOku(a: Ayar<"GOOGLE_SHEETS">, signal: AbortSignal, ek?: CekSecenegi): Promise<Cekim> {
  if (ek?.googleSheetsOku) {
    const yetkili = await ek.googleSheetsOku(a.url, a.sayfaAdi);
    if (yetkili) return paketle(yetkili.sutunlar, yetkili.satirlar, yetkili.toplam, yetkili.bilgi);
  }
  const r = await istek(sheetsAdresi(a), { signal });
  if (!r.ok || !/csv/i.test(r.headers.get("content-type") ?? "")) { await r.body?.cancel(); throw new Error("Tablo okunamadı; Google Sheets'te paylaşımı \"Bağlantıya sahip olan herkes görüntüleyebilir\" yapın veya Ayarlar > Google Workspace hesabını bağlayın"); }
  const c = csvTablo(await govdeOku(r));
  return paketle(c.ham, c.satirlar, c.satirlar.length, a.sayfaAdi || null);
}

/** SQLite dosyası her yerden (tam yol), .mdf yalnız kök klasörün altından açılır: LocalDB bağladığı dosyaya yazar. */
async function sqlParametre(a: Ayar<"HARICI_SQL">, gizli: string | null): Promise<Record<string, unknown>> {
  let vt = a.veritabani ?? null;
  if (a.motor === "SQLITE" || a.motor === "MSSQL_MDF") {
    const tam = a.motor === "SQLITE" && tamYol(vt!.replace(/^"/, "")), son = tam ? /^"?(.*[\\/])([^\\/"]+)"?$/.exec(vt!) : null;
    if (tam && !son) throw hata422("Veritabanı dosyasının tam yolunu yazın");
    const p = vt!.replace(/\\/g, "/").split("/"), ad = son ? son[2]! : klasorTemizle(p.pop()!);
    if (!son && !p.length) throw hata422("Dosyayı ana klasörün altındaki bir klasörle birlikte yazın (ör. Veritabani/satis.db)");
    try { const k = await gercekKlasor(son ? klasorCoz(son[1]!) : klasorTemizle(p.join("/"))), y = await realpath(join(k, ad)); if (y !== join(k, ad)) throw new Error("Dosya izin verilen kökün dışında"); vt = y; }
    catch (e) { throw (e as { code?: string }).code === "ENOENT" ? new Error(`Veritabanı dosyası bulunamadı: ${a.veritabani}`) : e; }
  }
  return { motor: a.motor, sunucu: a.sunucu ?? null, port: a.port ?? null, veritabani: vt, kullanici: a.kullanici ?? null, parola: gizli, ssl: a.ssl, dsn_adi: a.dsn ?? null, windows_yetki: a.windowsYetki, zaman_asimi: 30 };
}
interface PyTablo { sutunlar: string[]; satirlar: Array<Record<string, unknown>>; toplamSatir: number; bilgi?: string; dosyaAdi?: string; dosyaB64?: string }
const pydan = (p: PyTablo): Cekim => {
  const n = nesnelerden(p.satirlar, p.sutunlar);
  return paketle(n.sutunlar, n.satirlar, p.toplamSatir, p.bilgi ?? null, p.dosyaB64 ? { dosyaAd: p.dosyaAdi, dosya: Buffer.from(p.dosyaB64, "base64") } : {});
};
const epostaParametre = (a: Ayar<"EPOSTA_IMAP">, gizli: string | null) => ({ sunucu: a.sunucu, port: a.port ?? 993, kullanici: a.kullanici, parola: gizli, klasor: a.klasor || "INBOX", gonderen: a.gonderen || null, konu: a.konu || null,
  ek_deseni: a.desen || null, alim_modu: a.mod, son_gun: a.sonGun, sayfa: a.sayfa || null, baslik_satiri: a.baslikSatiri });
export const nasParametre = (a: Ayar<"SYNOLOGY_DSM">, gizli: string | null) => ({ url: a.url, kullanici: a.kullanici, parola: gizli, ssl_yoksay: a.sslYoksay });

/** Kullanıcıya gösterilecek hata: parola metinden silinir, uzun sürücü mesajı kısaltılır. */
export function hataMetni(e: unknown, gizli: string | null): string {
  if (e instanceof IptalEdildi || ["TimeoutError", "AbortError"].includes((e as Error)?.name)) return "Kaynak zamanında yanıt vermedi";
  let m = e instanceof PythonHatasi ? e.message.replace(`${e.tur}: `, "") : e instanceof Error ? e.message : String(e);
  if (gizli) m = m.replaceAll(gizli, "•••");
  return m.replace(/\s+/g, " ").trim().slice(0, 300) || "Bağlantı kurulamadı";
}

export async function cek(t: Tanim, gizli: string | null, isci: Isci, sonOzet: string | null = null, ek?: CekSecenegi): Promise<CekimSonucu> {
  const signal = AbortSignal.timeout(ZAMAN_ASIMI_MS), py = async (y: string, p: Record<string, unknown>) => pydan(await isci.cagir<PyTablo>(y, p, ZAMAN_ASIMI_MS + 5000, { signal }));
  switch (t.tur) {
    case "KLASOR": case "EXCEL_DOSYA":
      if (okunanHedef(t.hedef)) return { bos: `Klasöre bağlandı, ${(await klasorDosyalari(t, gizli, isci, signal)).length} ${t.hedef === "sgk_rapor" ? "PDF/resim dosyası" : "belge"} görünüyor (okuma motor tarafından yapılır)` };
      return klasordenOku(t, gizli, isci, sonOzet, signal);
    case "REST_API": return resttenOku(t.ayar as Ayar<"REST_API">, gizli, signal);
    case "GOOGLE_SHEETS": return sheetstenOku(t.ayar as Ayar<"GOOGLE_SHEETS">, signal, ek);
    case "HARICI_SQL": { const a = t.ayar as Ayar<"HARICI_SQL">; return py("harici_sql.sorgula", { ...(await sqlParametre(a, gizli)), sorgu: a.sorgu, azami_satir: ENCOK_SATIR }); }
    case "EPOSTA_IMAP":
      try { return await py("eposta.ek_oku", epostaParametre(t.ayar as Ayar<"EPOSTA_IMAP">, gizli)); }
      catch (e) { if (e instanceof PythonHatasi && e.tur === "FileNotFoundError") return { bos: "Posta kutusuna bağlı, henüz uygun ekli e-posta yok" }; throw e; }
    case "SYNOLOGY_DSM": {
      const a = t.ayar as Ayar<"SYNOLOGY_DSM">;
      if (okunanHedef(t.hedef)) {
        const { dosyalar } = await nasDosyalari(t, gizli, isci, signal);
        return { bos: `Synology klasörüne bağlandı, ${dosyalar.length} ${t.hedef === "sgk_rapor" ? "PDF/resim dosyası" : "belge"} görünüyor (okuma motor tarafından yapılır)` };
      }
      if (t.hedef === null) {
        const { tek, dosyalar } = await nasDosyalari(t, gizli, isci, signal);
        if (tek && !dosyalar.length) throw new Error(`Dosya NAS'ta bulunamadı: ${a.yol}`);
        if (!dosyalar.length) return { bos: "Synology klasörüne bağlandı, henüz uygun dosya yok" };
        if (!TABLO_DOSYASI.test(dosyalar[0]!.ad)) return { bos: `Synology klasörüne bağlandı, ${dosyalar.length} dosya görünüyor (${dosyalar[0]!.ad})` };
      }
      try { return await py("synology.oku", { ...nasParametre(a, gizli), yol: a.yol, dosya_deseni: a.desen || null, sayfa: a.sayfa || null, baslik_satiri: a.baslikSatiri }); }
      catch (e) {
        if (e instanceof PythonHatasi && e.tur === "FileNotFoundError" && !nasYeri(a.yol).tek) {
          return { bos: "Synology klasörüne bağlandı, henüz uygun Excel/CSV dosyası yok (PDF için 'Açılacağı ekran'ı Genel, Belge Okuyucu veya SGK Raporlu Günler seçin)" };
        }
        throw e;
      }
    }
  }
}

export interface Oge { ad: string; yol: string; klasor: boolean }
/** Formdaki "seç" listesi: ana klasörün altı, NAS klasörü ya da veritabanındaki tablolar. */
export async function gozat(t: Tanim, gizli: string | null, isci: Isci, yol: string): Promise<Oge[]> {
  const signal = AbortSignal.timeout(ZAMAN_ASIMI_MS);
  if (t.tur === "HARICI_SQL") {
    const r = await isci.cagir<Array<{ sema: string; ad: string }>>("harici_sql.tablolar", await sqlParametre(t.ayar as Ayar<"HARICI_SQL">, gizli), ZAMAN_ASIMI_MS + 5000, { signal });
    return r.map((x) => ({ ad: x.sema ? `${x.sema}.${x.ad}` : x.ad, yol: x.sema ? `${x.sema}.${x.ad}` : x.ad, klasor: false }));
  }
  if (t.tur === "SYNOLOGY_DSM") return isci.cagir<Oge[]>("synology.klasorler", { ...nasParametre(t.ayar as Ayar<"SYNOLOGY_DSM">, gizli), yol: yol || null }, ZAMAN_ASIMI_MS + 5000, { signal });
  throw hata422("Bu kaynak türünde listeleme yok");
}
/** Boş yol: sunucunun diskleri ve ana klasördekiler. Tam yol ya da göreli ad: o klasörün içi. */
export async function kokteGozat(yol: string): Promise<Oge[]> {
  if (!yol) {
    const diskler = process.platform === "win32" ? [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((h) => `${h}:\\`) : ["/"];
    const acik = await Promise.all(diskler.map((d) => access(d).then(() => d, () => null)));
    const kok = veriKoku(), icindeki = await klasorIci(kok, "").catch(() => []);   // ana klasör henüz açılmamış olabilir
    return [...acik.filter((d) => d !== null).map((d) => ({ ad: d, yol: d, klasor: true })), ...icindeki.map((o) => ({ ...o, ad: `${basename(kok)}${sep}${o.ad}` }))];
  }
  const k = klasorCoz(yol);
  try { return await klasorIci(await gercekKlasor(k), k); } catch (e) { throw hata422(klasorHatasi(e, k)); }
}
async function klasorIci(gercek: string, k: string): Promise<Oge[]> {
  return (await readdir(gercek, { withFileTypes: true })).filter((x) => (x.isDirectory() || (x.isFile() && (SECILEBILIR_DOSYA.test(x.name) || /\.(db|sqlite|mdf)$/i.test(x.name)))) && !/^[.~$]/.test(x.name))
    .map((x) => ({ ad: x.name, yol: k ? altYol(k, x.name) : x.name, klasor: x.isDirectory() })).sort((a, b) => Number(b.klasor) - Number(a.klasor) || a.ad.localeCompare(b.ad, "tr")).slice(0, 500);
}
