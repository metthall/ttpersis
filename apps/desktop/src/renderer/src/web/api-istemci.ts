/**
 * Tarayıcı sürümü için `window.api` karşılığı: masaüstündeki aynı kanal adlarını sunucuya HTTP (POST /api/rpc/<kanal>) ile gönderir.
 * Masaüstü (Electron) sürümü bu dosyayı KULLANMAZ; yalnız `web-main.tsx` yükler.
 * Sunucuda karşılığı olmayan kanal çağrılırsa hata değil, açıklayıcı bir ileti ("henüz sunucuda yok") fırlatılır.
 */
import { terminalHtml } from "../../../shared/terminal-html";
import { YAZMA_KANALLARI, type ApiIstemci, type Kanal, type UygulamaBilgisi } from "../../../shared/api";
import { dosyaSec } from "../lib/dosya-sec";
import { veriDegisti } from "../lib/tazele";
import { finansRaporTablosuOzetten, maasListesiRaporTablosuVeriden, maasOdemeRaporTablosuVeriden } from "@bordro/db/finans-rapor";
import type { BelgeOnaySonucu } from "@bordro/db/belge-okuyucu";
import { IPTAL_EDILEBILIR, okumaBaslat } from "./okuma-durumu";

export class SunucuHatasi extends Error {
  constructor(public durum: number, public kod: string, mesaj: string, public ek: Record<string, unknown> = {}) { super(mesaj); }
}
/** Kullanıcı okumayı "İptal" ile kesti. */
export class OkumaIptal extends Error {
  constructor() { super("İptal edildi."); this.name = "OkumaIptal"; }
}
export class SunucudaYok extends Error {
  constructor(public kanal: string) { super(`Bu özellik henüz sunucu sürümünde yok (${kanal}).`); }
}

export interface Ben {
  kullaniciId: number; kullaniciAdi: string; adSoyad: string; rol: string; rolAd: string; izinler: string[];
  tumFirmalar: boolean; firmalar: number[]; parolaDegistirmeli: boolean; csrf: string;
}

let csrf = "";
let oturumDustu: () => void = () => undefined;
export const oturumDusunce = (f: () => void): void => { oturumDustu = f; };
export const csrfAyarla = (t: string): void => { csrf = t; };
export const csrfAl = (): string => csrf;

/* ---- Oturum/CSRF eşitleme ----
 * CSRF belirteci sayfa belleğinde durur. Aynı tarayıcıda başka sekmede (ya da yönetim sayfasında) yeniden giriş yapılırsa çerez yenilenir,
 * bu sekmedeki belirteç eskir ve sunucu (doğru olarak) 403 "csrf-hatali" döner. Sunucu bu durumda işi YAPMADAN reddettiği için,
 * AYNI kullanıcıysa yeni belirteç alınıp istek bir kez yinelenir; FARKLI kullanıcıysa yinelenmez ve sayfa yenilenir (eski kullanıcının verisi ekranda kalmasın).
 * Sunucudaki CSRF denetimi gevşetilmez. */
let kullaniciKimligi: number | null = null;
export const kimlikAyarla = (id: number | null): void => { kullaniciKimligi = id; };
let kanal: BroadcastChannel | null = null;
try { kanal = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("hrstudio-oturum"); } catch { kanal = null; }
/** Giriş/çıkış olunca diğer sekmelere haber verir. */
export const oturumDegistiHaberVer = (): void => { try { kanal?.postMessage({ kullaniciId: kullaniciKimligi }); } catch { /* sekmeler arası haber yok */ } };

function bildirim(metin: string): void {
  if (typeof document === "undefined" || document.getElementById("oturum-bildirimi")) return;   // art arda aynı bildirim tek olsun
  const d = document.createElement("div");
  d.id = "oturum-bildirimi"; d.setAttribute("role", "alert"); d.textContent = metin;
  d.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;background:#1f2937;color:#fff;padding:10px 16px;border-radius:6px;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.3)";
  document.body.appendChild(d);
}
const sayfayiYenile = (metin: string): void => { bildirim(metin); setTimeout(() => location.reload(), 1200); };

export type CsrfSonucu = "ayni" | "farkli" | "yok";
let yenilemeDevam: Promise<CsrfSonucu> | null = null;
/** /api/ben'i yeniden okur: oturum yoksa "yok", başka kullanıcıysa "farkli" (sayfa yenilenir), aynı kullanıcıysa yeni belirteci alıp "ayni". Eşzamanlı çağrılar tek istek paylaşır. */
export function csrfYenile(): Promise<CsrfSonucu> {
  yenilemeDevam ??= (async (): Promise<CsrfSonucu> => {
    try {
      const r = await fetch("/api/ben", { credentials: "same-origin" });
      if (!r.ok) { csrf = ""; if (r.status === 401) oturumDustu(); return "yok"; }
      const b = await r.json() as { kullaniciId?: number; csrf?: string };
      if (kullaniciKimligi !== null && b.kullaniciId !== kullaniciKimligi) { sayfayiYenile("Bu tarayıcıda başka bir kullanıcıyla giriş yapıldı; sayfa yenileniyor."); return "farkli"; }
      csrf = b.csrf ?? ""; return "ayni";
    } catch { return "yok"; }
  })().finally(() => { yenilemeDevam = null; });
  return yenilemeDevam;
}
kanal?.addEventListener("message", (ev: MessageEvent<{ kullaniciId?: number | null }>) => {
  const k = ev.data?.kullaniciId ?? null;
  if (kullaniciKimligi === null) return;                        // bu sekme zaten giriş ekranında
  if (k === null) sayfayiYenile("Oturum kapatıldı; giriş ekranına dönülüyor.");
  else if (k !== kullaniciKimligi) sayfayiYenile("Bu tarayıcıda başka bir kullanıcıyla giriş yapıldı; sayfa yenileniyor.");
  else void csrfYenile();                                       // aynı kullanıcı, yeni oturum: belirteci tazele
});

export async function istek<T = unknown>(yontem: string, yol: string, govde?: unknown, yinelendi = false, signal?: AbortSignal): Promise<T> {
  const baslik: Record<string, string> = {};
  if (govde !== undefined) baslik["content-type"] = "application/json";
  if (csrf && yontem !== "GET") baslik["x-csrf-token"] = csrf;
  const r = await fetch(yol, { method: yontem, headers: baslik, credentials: "same-origin", body: govde === undefined ? undefined : JSON.stringify(govde), signal });
  let j: { hata?: string; mesaj?: string; sonuc?: unknown } & Record<string, unknown> = {};
  try { j = await r.json(); } catch { /* gövde yok */ }
  if (!r.ok && r.status === 403 && j.hata === "csrf-hatali" && !yinelendi && yontem !== "GET" && yol !== "/api/oturum") {
    const s = await csrfYenile();
    if (s === "ayni") return istek<T>(yontem, yol, govde, true, signal);
    if (s === "farkli") throw new SunucuHatasi(403, "csrf-hatali", "Bu tarayıcıda başka bir kullanıcıyla giriş yapıldı; sayfa yenileniyor.");
    throw new SunucuHatasi(401, "oturum-yok", "Oturum kapanmış; lütfen yeniden giriş yapın.");
  }
  if (!r.ok) {
    if (r.status === 401 && yol !== "/api/oturum") oturumDustu();
    if (j.hata === "cihaz-onaysiz") sayfayiYenile("Bu bilgisayarın onayı kaldırıldı; sayfa yenileniyor.");
    throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? j.hata ?? `Sunucu hatası (${r.status})`, j);
  }
  return j as T;
}

/** Yanıtı satır satır JSON akan POST (asistan). Yanıt başlamadan gelen hatalar `istek` ile aynı biçimde fırlatılır. */
export async function akisIstegi(yol: string, govde: unknown, olay: (o: Record<string, unknown>) => void, signal: AbortSignal, yinelendi = false): Promise<void> {
  const r = await fetch(yol, { method: "POST", headers: { "content-type": "application/json", "x-csrf-token": csrf }, credentials: "same-origin", body: JSON.stringify(govde), signal });
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({})) as { hata?: string; mesaj?: string };
    if (r.status === 403 && j.hata === "csrf-hatali" && !yinelendi && await csrfYenile() === "ayni") return akisIstegi(yol, govde, olay, signal, true);
    if (r.status === 401) oturumDustu();
    throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? j.hata ?? `Sunucu hatası (${r.status})`, j);
  }
  const okuyucu = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let kalan = "";
  for (;;) {
    const { done, value } = await okuyucu.read();
    if (done) return;
    const satirlar = (kalan + value).split("\n");
    kalan = satirlar.pop()!;
    for (const s of satirlar) if (s) olay(JSON.parse(s) as Record<string, unknown>);
  }
}

/** Asistana eklenecek görüntü (PNG); yanıt TC ve IBAN'ı karartılmış hâlidir. */
export async function goruntuYukle<T>(png: Blob, yinelendi = false): Promise<T> {
  const r = await fetch("/api/ai/goruntu", { method: "POST", headers: { "content-type": "image/png", "x-csrf-token": csrf }, credentials: "same-origin", body: png });
  const j = await r.json().catch(() => ({})) as { hata?: string; mesaj?: string };
  if (r.ok) return j as T;
  if (r.status === 403 && j.hata === "csrf-hatali" && !yinelendi && await csrfYenile() === "ayni") return goruntuYukle<T>(png, true);
  if (r.status === 401) oturumDustu();
  throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? j.hata ?? `Sunucu hatası (${r.status})`, j);
}

let saglik: { sema?: number; surum?: string } | null = null;

/** Sunucuda bulunmayan masaüstü-yerel kanallar: ekran bozulmasın diye makul sabit yanıtlar. */
async function yerel(kanal: string, ben: () => Ben | null): Promise<{ var: boolean; deger?: unknown }> {
  switch (kanal) {
    case "uygulama:bilgi": {
      saglik ??= await fetch("/api/saglik").then((r) => r.json()).catch(() => ({}));
      const b = ben();
      const d: UygulamaBilgisi = {
        surum: saglik?.surum ?? "0.1.0", mod: "duzenle", vtYolu: "Sunucu (PostgreSQL)", vtSurum: saglik?.sema ?? 0,
        kullanici: b?.adSoyad || b?.kullaniciAdi || "", kopyaKlasoru: null, sonKopya: null, electron: "tarayıcı", node: "sunucu",
      };
      return { var: true, deger: d };
    }
    case "uygulama:temaModu": return { var: true, deger: undefined };
    case "dosya:excelSec": return { var: true, deger: await dosyaSecDialog(".xlsx") };
    case "dosya:excellerSec": return { var: true, deger: await dosyalarSecDialog(".xlsx", true) };
    case "dosya:tabloSec": return { var: true, deger: await dosyaSecDialog(".xlsx,.csv") };
    case "dosya:icraSec": return { var: true, deger: await dosyaSecDialog(".xls,.xlsx") };
    case "dosya:kapamaSec": return { var: true, deger: await dosyaSecDialog(".pdf,.png,.jpg,.jpeg,.docx") };
    case "dosya:belgeSec": return { var: true, deger: await dosyalarSecDialog(".xlsx,.xlsm,.xls,.csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg", true) };
    case "ayar:oku": return { var: true, deger: { mod: "duzenle", kullanici: ben()?.kullaniciAdi ?? "", kopyaKlasoru: null, kopyaAraligiDk: 0, yedekSayisi: 0 } };
    default: return { var: false };
  }
}


/* ---------------- Dosya seçme ve yükleme ----------------
 * Masaüstündeki "dosya seç → yol" kanalları tarayıcıda dosya seçtirir; dosya burada tutulur ve ekrana yalnız bir belirteç
 * (`yukleme-N/<dosya adı>`) döner. Veriyi okuyan bir kanala bu belirteç verilince dosya sunucuya yüklenir
 * (`POST /api/yukle?amac=...`) ve kanala `yukleme:<kimlik>` olarak iletilir (sunucu dosyayı yalnız kimlikle bilir). */
const seciliDosyalar = new Map<string, File>();
const yuklenenler = new Map<string, number>();
let dosyaSayaci = 0;

function bellegeAl(f: File): string {
  const belirtec = `yukleme-${++dosyaSayaci}/${f.name}`;
  seciliDosyalar.set(belirtec, f);
  return belirtec;
}
/** Bir ya da birden çok dosya seçtirir (bilgisayardan ya da veri kaynağından); her biri için belirteç döner (iptal = boş liste). */
const dosyalarSecDialog = async (uzantilar: string, coklu: boolean): Promise<string[]> => (await dosyaSec(uzantilar, coklu)).map(bellegeAl);
const dosyaSecDialog = async (uzantilar: string): Promise<string | null> => (await dosyalarSecDialog(uzantilar, false))[0] ?? null;

async function kaynakDosyasi(adres: string): Promise<File> {
  const r = await fetch(adres, { credentials: "same-origin" });
  if (!r.ok) {
    const j = await r.json().catch(() => ({} as Record<string, string>));
    if (r.status === 401) oturumDustu();
    throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? `Dosya alınamadı (${r.status})`);
  }
  const ad = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "dosya.xlsx");
  return new File([await r.blob()], ad);
}
/** Kaynak menüsünden seçilen dosya; `yol` null ise kaynağın son çekilen verisi (Excel). */
export const kaynaktanDosya = (id: number, yol: string | null, uzantilar: string[]): Promise<File> =>
  kaynakDosyasi(`/api/veri-kaynagi/secim/${id}?${new URLSearchParams(yol === null ? {} : { yol, uzantilar: uzantilar.join(",") })}`);

/** Kanal önekine göre yükleme amacı (sunucudaki AMACLAR). */
function yuklemeAmaci(kanal: string): string {
  const onek = kanal.split(":")[0]!;
  if (kanal === "icra:kapamaYukle") return "icraKapama";
  if (kanal.startsWith("icra:")) return "icraGecmis";
  if (onek === "pdks" || onek === "puantaj") return "pdks";
  if (onek === "zirve" || onek === "aktarim") return "zirve";
  if (onek === "lokasyon") return "lokasyon";
  if (kanal === "yemek:bakiyeRaporu") return "multinetBakiye";
  if (onek === "yemek") return "multinet";
  if (onek === "prim" || onek === "satis") return "prim";
  if (onek === "yanhak") return "yanhak";
  if (onek === "sablon") return "sablon";
  if (onek === "belgeoku") return "belgeOku";
  if (onek === "taseron") return "taseron";
  if (onek === "org") return "org";
  if (onek === "isa") return "isa";
  if (onek === "norm") return "norm-kadro";
  if (onek === "pdf") return "pdf";
  if (onek === "python") return "tablo";
  if (onek === "ozluk" || kanal === "kisi:ozlukEkle") return "belge";
  return "excel";
}
const calisilanFirma = (): number | null => { const v = Number(localStorage.getItem("bordro.calisma.firma")); return Number.isInteger(v) && v > 0 ? v : null; };

/** İptal edilebilir okuma çağrısının bağlamı: kesme sinyali + bu çağrıda YENİ yüklenen dosyalar (iptalde sunucudan silinir). */
interface OkumaBaglami { signal: AbortSignal; yeni: Array<{ anahtar: string; id: number }> }

async function dosyaYukle(belirtec: string, amac: string, firmaId?: number, baglam?: OkumaBaglami): Promise<string> {
  const onceki = firmaId ? undefined : yuklenenler.get(`${belirtec}|${amac}`);
  if (onceki) return `yukleme:${onceki}`;
  const f = seciliDosyalar.get(belirtec);
  if (!f) throw new Error("Dosya artık bellekte değil; lütfen yeniden seçin.");
  const firma = firmaId ?? (amac === "prim" || amac === "yanhak" || amac === "belgeOku" || amac === "org" || amac === "isa" || amac === "norm-kadro" ? null : calisilanFirma());   // prim, organizasyon, norm kadro ve iş analizi tüm firmaları kapsar
  const sorgu = new URLSearchParams({ amac, ad: f.name });
  if (firma) sorgu.set("firmaId", String(firma));
  const signal = baglam?.signal;
  let r = await fetch(`/api/yukle?${sorgu}`, { method: "POST", headers: { "x-csrf-token": csrf }, credentials: "same-origin", body: f, signal });
  let j = await r.json().catch(() => ({} as Record<string, string>));
  if (r.status === 403 && j.hata === "csrf-hatali") {   // eski belirteç: sunucu dosyayı işlemeden reddetti; aynı kullanıcıysa bir kez yinele
    const s = await csrfYenile();
    if (s === "ayni") { r = await fetch(`/api/yukle?${sorgu}`, { method: "POST", headers: { "x-csrf-token": csrf }, credentials: "same-origin", body: f, signal }); j = await r.json().catch(() => ({} as Record<string, string>)); }
    else throw new SunucuHatasi(s === "yok" ? 401 : 403, "csrf-hatali", s === "yok" ? "Oturum kapanmış; lütfen yeniden giriş yapın." : "Bu tarayıcıda başka bir kullanıcıyla giriş yapıldı; sayfa yenileniyor.");
  }
  if (!r.ok) throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? `Dosya yüklenemedi (${r.status})`);
  if (!firmaId) yuklenenler.set(`${belirtec}|${amac}`, Number(j.id));
  baglam?.yeni.push({ anahtar: `${belirtec}|${amac}`, id: Number(j.id) });
  return `yukleme:${j.id}`;
}

/** Belge Okuyucu'nun hazırladığı Excel, kullanıcı seçmiş gibi belleğe alınır; hedef ekran onu kendi amacıyla yükler. */
function okunanDosya(s: BelgeOnaySonucu): BelgeOnaySonucu {
  if (!s.dosya) return s;
  const belirtec = bellegeAl(new File([Uint8Array.from(atob(s.dosya.veri), (c) => c.charCodeAt(0))], s.dosya.dosyaAdi));
  return { ...s, dosya: { ...s.dosya, veri: belirtec } };
}

async function argumanDosyalari(kanal: string, a: unknown[], baglam?: OkumaBaglami): Promise<unknown[]> {
  if (!a.some((x) => typeof x === "string" && seciliDosyalar.has(x))) return a;
  const amac = yuklemeAmaci(kanal);
  // Firma bölümünden gelen çağrı kendi firmasını taşır; üst çubuk "Tüm firmalar"da olabilir
  const firma = amac.startsWith("multinet") && typeof a[0] === "number" ? a[0] : undefined;
  const sonuc: unknown[] = [];
  for (const x of a) sonuc.push(typeof x === "string" && seciliDosyalar.has(x) ? await dosyaYukle(x, amac, firma, baglam) : x);
  return sonuc;
}

/** HTML'i görünmeyen bir çerçevede yazdırır; kullanıcı yazdırma penceresinde "PDF olarak kaydet" seçer. `ad` önerilen dosya adıdır. */
async function htmlYazdir(html: string, ad?: string): Promise<void> {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  f.srcdoc = html;
  await new Promise<void>((bit) => { f.onload = () => bit(); document.body.appendChild(f); });
  const eski = document.title;
  if (ad) document.title = ad;
  f.contentWindow?.focus();
  f.contentWindow?.print();
  document.title = eski;
  setTimeout(() => f.remove(), 60_000);
}

/** Sunucuda çıktı iş kuyruğuna istek atar, hazır olunca tarayıcıya indirir; masaüstündeki "kaydet penceresi" yerine geçer. Dosya adını döner. */
async function ciktiIndir(firmaId: number, yil: number, ay: number, tur: string, bicim: string, secenek: Record<string, unknown> | null): Promise<string> {
  const { sonuc } = await istek<{ sonuc: { isId: number } }>("POST", "/api/rpc/cikti%3Abaslat", { a: verilenler([firmaId, yil, ay, tur, bicim, secenek ?? undefined]) });
  const bitis = Date.now() + 180_000;
  for (;;) {
    const d = (await istek<{ sonuc: { durum: string; hata: string | null; dosyaAdi: string | null } }>("POST", "/api/rpc/cikti%3Adurum", { a: [sonuc.isId] })).sonuc;
    if (d.durum === "TAMAM") {
      const r = await fetch(`/api/cikti/${sonuc.isId}/indir`, { credentials: "same-origin" });
      if (!r.ok) throw new Error("Çıktı indirilemedi");
      const ad = d.dosyaAdi ?? `cikti.${bicim}`;
      if (r.headers.get("content-type")?.startsWith("text/html")) {
        // Sunucuda PDF tarayıcısı çalışmadı: aynı şablon burada yazdırılır, kullanıcı "PDF olarak kaydet" seçer
        await htmlYazdir(await r.text(), ad.replace(/\.pdf$/, ""));
        return "yazdırma penceresi (hedef olarak “PDF olarak kaydet” seçin)";
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a"); a.href = url; a.download = ad; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return ad;
    }
    if (d.durum === "HATA") throw new Error(d.hata ?? "Çıktı üretilemedi");
    if (Date.now() > bitis) throw new Error("Çıktı zaman aşımına uğradı");
    await new Promise((x) => setTimeout(x, 1000));
  }
}

/** Sunucudaki bir dosyayı (şablon / özlük belgesi) tarayıcıya indirir; dosya adını döner. */
async function belgeIndir(yol: string): Promise<string> {
  const r = await fetch(yol, { credentials: "same-origin" });
  if (!r.ok) {
    const j = await r.json().catch(() => ({} as Record<string, string>));
    throw new SunucuHatasi(r.status, j.hata ?? "hata", j.mesaj ?? `Dosya indirilemedi (${r.status})`);
  }
  const ad = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "belge");
  tarayicidaIndir(await r.blob(), ad);
  return ad;
}
function tarayicidaIndir(blob: Blob, ad: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = ad; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
/** Verilmeyen isteğe bağlı son değişkenler (undefined) JSON dizisinde null olur ve sunucu denetiminden dönerdi: hiç gönderilmez. */
const verilenler = (a: unknown[]) => {
  let n = a.length;
  while (n > 0 && a[n - 1] === undefined) n--;
  return a.slice(0, n);
};
const rpcCagir = async (kanal: string, a: unknown[]) => (await istek<{ sonuc: unknown }>("POST", `/api/rpc/${encodeURIComponent(kanal)}`, { a: verilenler(a) })).sonuc;

/** Masaüstünde "kaydet penceresi açıp yol döndüren" kanallar: tarayıcıda sunucu çıktısını indirir. */
async function dosyaKanali(kanal: string, a: unknown[]): Promise<{ var: boolean; deger?: unknown }> {
  switch (kanal) {
    case "vk:dosyaAl": case "vk:veriAl": {
      return { var: true, deger: bellegeAl(await kaynakDosyasi(`/api/veri-kaynagi/${kanal === "vk:veriAl" ? "veri" : "dosya"}/${Number(a[0])}`)) };
    }
    case "belgeoku:dosya": {
      const s = await rpcCagir(kanal, a) as { dosyaAdi: string; mime: string; veri: string };
      const b = new Blob([Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0))], { type: s.mime });
      if (/^(application\/pdf|image\/)/.test(s.mime)) { const u = URL.createObjectURL(b); if (window.open(u, "_blank")) { setTimeout(() => URL.revokeObjectURL(u), 60_000); return { var: true, deger: undefined }; } URL.revokeObjectURL(u); }
      tarayicidaIndir(b, s.dosyaAdi);
      return { var: true, deger: undefined };
    }
    case "sablon:ekle": {
      const b = await dosyaSecDialog(".docx");
      if (!b) return { var: true, deger: null };
      return { var: true, deger: await rpcCagir(kanal, [a[0] ?? null, await dosyaYukle(b, "sablon")]) };
    }
    case "sablon:dosyaDegistir": {
      const b = await dosyaSecDialog(".docx");
      if (!b) return { var: true, deger: false };
      return { var: true, deger: await rpcCagir(kanal, [a[0], await dosyaYukle(b, "sablon")]) };
    }
    case "ozluk:ekle": case "kisi:ozlukEkle": {
      const bl = await dosyalarSecDialog(".pdf,.jpg,.jpeg,.png,.docx", true);
      if (!bl.length) return { var: true, deger: 0 };
      const yuklemeler: string[] = [];
      for (const b of bl) yuklemeler.push(await dosyaYukle(b, "belge"));
      return { var: true, deger: await rpcCagir(kanal, [a[0], a[1], a[2], yuklemeler]) };
    }
    case "dokuman:yukle": {
      const b = await dosyaSecDialog(".docx,.xlsx,.xlsm,.pdf");
      if (!b) return { var: true, deger: null };
      return { var: true, deger: await rpcCagir("dokuman:ekle", [a[0], a[1] ?? {}, await dosyaYukle(b, "dokuman", a[0] === null ? undefined : Number(a[0]))]) };
    }
    case "dokuman:surumYukle": {
      const b = await dosyaSecDialog(".docx,.xlsx,.xlsm,.pdf");
      if (!b) return { var: true, deger: null };
      return { var: true, deger: await rpcCagir("dokuman:surumEkle", [a[0], await dosyaYukle(b, "dokuman"), a[1] ?? null]) };
    }
    case "dokuman:indir": await belgeIndir(`/api/dokuman/${a[0]}/${a[1]}`); return { var: true, deger: undefined };
    case "marka:logoSec": {
      const b = await dosyaSecDialog(".png,.jpg,.jpeg");
      if (!b) return { var: true, deger: false };
      return { var: true, deger: await rpcCagir("marka:logoKaydet", [a[0], await dosyaYukle(b, "logo", Number(a[0]))]) };
    }
    case "terminal:pdf": {
      // Sunucuda tarayıcı yok: aynı HTML görünür olmayan bir çerçevede yazdırılır; kullanıcı yazdırma penceresinde "PDF olarak kaydet" seçer.
      const [komut, satirlar, secenek] = a as [string, Array<{ t: string; m: string }>, { dikey?: boolean; acik?: boolean } | undefined];
      await htmlYazdir(terminalHtml(String(komut), satirlar, secenek));
      return { var: true, deger: "tarayıcı yazdırma penceresi (hedef olarak “PDF olarak kaydet” seçin)" };
    }
    case "taseron:puantajDosyaSec": {
      const b = await dosyaSecDialog(".xlsx,.xlsm");
      if (!b) return { var: true, deger: null };
      return { var: true, deger: await rpcCagir("taseron:puantajOku", [a[0], await dosyaYukle(b, "taseron")]) };
    }
    case "taseron:sgkYukle": {
      const bl = await dosyalarSecDialog(".pdf", true);
      const sonuc: unknown[] = [];
      for (const b of bl) sonuc.push(await rpcCagir("taseron:sgkOku", [a[0], await dosyaYukle(b, "taseron")]));
      return { var: true, deger: sonuc };
    }
    case "taseron:faturaDosyaOku": {
      const b = await dosyaSecDialog(".pdf");
      if (!b) return { var: true, deger: null };
      return { var: true, deger: await rpcCagir("taseron:faturaOku", [await dosyaYukle(b, "taseron")]) };
    }
    case "taseron:sozlesmeDosyaSec": case "taseron:dosyaAc":
      throw new Error("Sözleşme dosyası saklama/açma web sürümünde henüz yok (sözleşme bilgilerini ve parametreleri yine girebilirsiniz).");
    case "pdf:sec": {
      const bl = await dosyalarSecDialog(".pdf", true);
      const sonuc: Array<{ yol: string; ad: string; sayfa: number }> = [];
      for (const b of bl) {
        const yol = await dosyaYukle(b, "pdf");
        const bilgi = await rpcCagir("pdf:bilgi", [yol]) as { sayfa: number };
        sonuc.push({ yol, ad: seciliDosyalar.get(b)?.name ?? "belge.pdf", sayfa: bilgi.sayfa });
      }
      return { var: true, deger: sonuc };
    }
    case "pdf:birlestir": case "pdf:bol": {
      const s = await rpcCagir(kanal, a) as { dosyaAdi: string; mime: string; veri: string; dosyalar?: string[] };
      tarayicidaIndir(new Blob([Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0))], { type: s.mime }), s.dosyaAdi);
      return { var: true, deger: kanal === "pdf:bol" ? (s.dosyalar ?? []) : `İndirilenler/${s.dosyaAdi}` };
    }
    case "sablon:ac": await belgeIndir(`/api/belge/sablon/${a[0]}`); return { var: true, deger: undefined };
    case "sablon:disaAktar": return { var: true, deger: await belgeIndir(`/api/belge/sablon/${a[0]}`) };
    case "ozluk:ac": await belgeIndir(`/api/belge/ozluk/${a[0]}`); return { var: true, deger: undefined };
    case "ozluk:disaAktar": return { var: true, deger: await belgeIndir(`/api/belge/ozluk/${a[0]}`) };
    case "yemek:yuklemeExcel": case "yemek:ekExcel": case "rapor:excel": case "rapor:pdf": case "ice:sablonBos": case "ice:kayitliListe": case "org:sablon": case "isa:sablon": case "yanhak:sablon": case "pdks:sablonBos": case "prim:sablon": case "prim:calismaSablon": case "prim:calismaCikti": case "norm:excelSablon": case "norm:raporCikti": case "lokasyon:eslesmeSablon": case "muhasebe:aylikExcel": case "muhasebe:yillikExcel": {
      const s = await rpcCagir(kanal, a) as { dosyaAdi: string; mime: string; veri: string };
      tarayicidaIndir(new Blob([Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0))], { type: s.mime }), s.dosyaAdi);
      return { var: true, deger: `İndirilenler/${s.dosyaAdi}` };
    }
    case "belge:uret": {
      const s = await rpcCagir(kanal, a) as { dosyaAdi: string; mime: string; veri: string; dosyalar: string[]; hatalar: string[] };
      const bayt = Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0));
      tarayicidaIndir(new Blob([bayt], { type: s.mime }), s.dosyaAdi);
      return { var: true, deger: { klasor: "İndirilenler", dosyalar: s.dosyalar, hatalar: s.hatalar } };
    }
    case "bordro:cikti": {
      const [firmaId, yil, ay, tur, personelIdler, tasarim] = a as [number, number, number, "dokum" | "pusula" | "excel", number[] | undefined, string | undefined];
      const secenek = { ...(personelIdler?.length ? { personelIdler } : {}), ...(tasarim && tur === "dokum" ? { tasarim } : {}) };
      return { var: true, deger: await ciktiIndir(firmaId, yil, ay, tur === "excel" ? "dokum" : tur, tur === "excel" ? "xlsx" : "pdf", secenek) };
    }
    case "beyanname:aphbXml": case "beyanname:muhsgkXml": {
      const [firmaId, yil, ay, subeId] = a as [number, number, number, number | null];
      const ad = await ciktiIndir(firmaId, yil, ay, kanal === "beyanname:aphbXml" ? "aphb-xml" : "muhsgk-xml", "xml", subeId ? { subeId } : null);
      return { var: true, deger: [ad] };
    }
    case "beyanname:xmlToplu": {
      // Her firma ve işyeri için ayrı dosya indirilir (sunucu tek firmanın verisinden üretir)
      const [firmaIdler, yil, ay] = a as [number[], number, number];
      const dosyalar: string[] = []; const uyarilar: string[] = [];
      for (const firmaId of firmaIdler) {
        // Bir firmanın eksik bilgisi (vergi no, telefon...) diğer firmaların dosyalarını engellemez
        const ad = ((await rpcCagir("kayit:getir", ["firma", firmaId]).catch(() => null)) as { kod?: string } | null)?.kod ?? `#${firmaId}`;
        const v = await rpcCagir("beyanname:aphb", [firmaId, yil, ay]) as { subeler: Array<{ subeId: number }> };
        if (!v.subeler.length) { uyarilar.push(`${ad}: bu ay bordrosu olan işyeri yok, dosya üretilmedi`); continue; }
        for (const s of v.subeler) {
          try { dosyalar.push(await ciktiIndir(firmaId, yil, ay, "aphb-xml", "xml", { subeId: s.subeId })); }
          catch (e) { uyarilar.push(`${ad} e-Bildirge: ${(e as Error).message}`); }
        }
        try { dosyalar.push(await ciktiIndir(firmaId, yil, ay, "muhsgk-xml", "xml", null)); }
        catch (e) { uyarilar.push(`${ad} MuhSGK: ${(e as Error).message}`); }
      }
      return { var: true, deger: { dosyalar, uyarilar } };
    }
    case "finans:excel": case "finans:maasListesiExcel": {
      // Tablo ekrandaki aynı veriden istemcide kurulur, Excel'i sunucudaki rapor:excel üretir (masaüstüyle aynı sütunlar)
      let tablo: unknown; let firmaId: number | null;
      if (kanal === "finans:excel") {
        const filtre = a[0] as { firmaId?: number | null };
        firmaId = filtre.firmaId ?? null;
        tablo = finansRaporTablosuOzetten(await rpcCagir("finans:ozet", [filtre]) as never);
      } else {
        const [f, yil, ay, odeme, secenek] = a as [number, number, number, "TUMU" | "BIRINCI" | "IKINCI", { banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] } | undefined];
        firmaId = f;
        tablo = maasListesiRaporTablosuVeriden(await rpcCagir("finans:maasListesi", [f, yil, ay, odeme]) as never, yil, ay, odeme, secenek);
      }
      const s = await rpcCagir("rapor:excel", [firmaId, tablo]) as { dosyaAdi: string; mime: string; veri: string };
      tarayicidaIndir(new Blob([Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0))], { type: s.mime }), s.dosyaAdi);
      return { var: true, deger: `İndirilenler/${s.dosyaAdi}` };
    }
    case "maasOdeme:excel": {
      const [firmaId, yil, ay, secenek] = a as [number, number, number, { sutunId?: number | null; banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] } | undefined];
      const tablo = maasOdemeRaporTablosuVeriden(await rpcCagir("maasOdeme:donem", [firmaId, yil, ay]) as never, secenek);
      const s = await rpcCagir("rapor:excel", [firmaId, tablo]) as { dosyaAdi: string; mime: string; veri: string };
      tarayicidaIndir(new Blob([Uint8Array.from(atob(s.veri), (c) => c.charCodeAt(0))], { type: s.mime }), s.dosyaAdi);
      return { var: true, deger: `İndirilenler/${s.dosyaAdi}` };
    }
    case "cikis:dokum": {
      // Firma, Tüm firmalar'da da kişinin kendi kaydından bulunur
      const firmaId = ((await rpcCagir("kayit:getir", ["personel", Number(a[0])])) as { firma_id?: number } | null)?.firma_id ?? calisilanFirma();
      if (!firmaId) throw new Error("Personelin firması bulunamadı");
      const t = new Date();
      return { var: true, deger: await ciktiIndir(firmaId, t.getFullYear(), t.getMonth() + 1, "cikis", "pdf", { personelId: Number(a[0]) }) };
    }
    default: return { var: false };
  }
}

/**
 * Aylık bordro yazma kanalları sunucuda "dönem düzenleme kilidi" ister (aynı anda tek kullanıcı). Masaüstü arayüzünde böyle bir kavram yok:
 * web istemcisi kilidi ilk yazmada kendiliğinden alır ve süresi dolmadan yeniler. Başka biri düzenliyorsa sunucunun mesajı gösterilir.
 */
const KILITLI_KANALLAR = new Set(["bordro:puantajKaydet", "bordro:kilitle", "bordro:kilidiAc", "bordro:kisiKilidi", "bordro:donemAc", "odeme:kalemSirasi", "odeme:birinciSabitle", "odeme:birinciAc", "odeme:eksiCoz", "odeme:eksiGeriAl"]);
const kilitler = new Map<string, number>();
async function kilitAl(a: unknown[], zorla = false): Promise<void> {
  const [firmaId, yil, ay] = a as [number, number, number];
  const anahtar = `${firmaId}-${yil}-${ay}`;
  if (!zorla && (kilitler.get(anahtar) ?? 0) > Date.now() + 60_000) return;      // zorla: sunucu "kilit yok" dedi (süresi dolmuş/alınmış olabilir), önbelleğe güvenme
  const r = await istek<{ bitis: string }>("POST", "/api/kilit", { firmaId, yil, ay });
  kilitler.set(anahtar, new Date(r.bitis).getTime());
}

/**
 * Sunucu, kayıt güncellemesinde satır sürümünü (`surum`, iyimser kilit) ZORUNLU tutar; masaüstü sözleşmesi (`kayit:guncelle(tablo, id, değişiklik)`) onu taşımaz.
 * Çözüm: ekranın okuduğu kayıtların (kayit:liste / kayit:getir) ve yazılanların (kayit:guncelle yanıtı) sürümü burada tutulur; güncelleme bu sürümle gider.
 * Başkası araya girip kaydı değiştirdiyse sunucu 409 döner (değişiklik EZİLMEZ). Hiç okunmamış kayıtta (özet kanallardan gelen satır) güncel sürüm önce okunur.
 * Sürümü olmayan tabloda (kayıt `surum` taşımaz) hiçbir şey eklenmez.
 */
const kayitSurumleri = new Map<string, number>();
const surumAnahtari = (tablo: unknown, id: unknown): string => `${String(tablo)}:${String(id)}`;
const bordroAnahtari = (firmaId: unknown, yil: unknown, ay: unknown, anahtar: string): string => `bordro:${String(firmaId)}:${String(yil)}:${String(ay)}:${anahtar}`;
function surumOnbellekle(kanal: string, a: unknown[], sonuc: unknown): void {
  const kaydet = (tablo: unknown, satir: unknown): void => {
    if (!satir || typeof satir !== "object") return;
    const { id, surum } = satir as { id?: unknown; surum?: unknown };
    if (typeof id === "number" && typeof surum === "number" && Number.isSafeInteger(surum)) kayitSurumleri.set(surumAnahtari(tablo, id), surum);
  };
  const bordroSatiri = (satir: unknown): void => {
    if (!satir || typeof satir !== "object") return;
    const { anahtar, kayitSurum } = satir as { anahtar?: unknown; kayitSurum?: unknown };
    if (typeof anahtar === "string" && typeof kayitSurum === "number" && Number.isSafeInteger(kayitSurum)) kayitSurumleri.set(bordroAnahtari(a[0], a[1], a[2], anahtar), kayitSurum);
  };
  if (kanal === "bordro:getir" && sonuc && typeof sonuc === "object" && Array.isArray((sonuc as { satirlar?: unknown }).satirlar)) for (const r of (sonuc as { satirlar: unknown[] }).satirlar) bordroSatiri(r);
  else if (kanal === "bordro:puantajKaydet" && Array.isArray(sonuc)) for (const r of sonuc) bordroSatiri(r);
  else if (kanal === "kayit:liste" && Array.isArray(sonuc)) for (const r of sonuc) kaydet(a[0], r);
  else if (kanal === "kayit:getir") kaydet(a[0], sonuc);
  else if (kanal === "kayit:guncelle" && sonuc && typeof sonuc === "object") {
    const yeni = (sonuc as { surum?: unknown }).surum;
    if (typeof yeni === "number" && Number.isSafeInteger(yeni)) kayitSurumleri.set(surumAnahtari(a[0], a[1]), yeni);
  }
}
/** Aylık bordro hücre kaydı: kayıtlı (daha önce yazılmış) satırın sürümü gerekir; hiç yazılmamış satırda sürüm yoktur ve eklenmez. */
async function bordroSurumEkle(a: unknown[]): Promise<unknown[]> {
  const [firmaId, yil, ay, kayitlar] = a;
  if (!Array.isArray(kayitlar)) return a;
  const anahtarOf = (k: unknown): string => {
    const { personelId, istihdamId } = (k ?? {}) as { personelId?: unknown; istihdamId?: unknown };
    return istihdamId ? `${String(personelId)}-${String(istihdamId)}` : String(personelId);
  };
  const eksik = (k: unknown): boolean => !!k && typeof k === "object" && !("surum" in (k as object)) && !kayitSurumleri.has(bordroAnahtari(firmaId, yil, ay, anahtarOf(k)));
  if (kayitlar.some(eksik)) await rpcCagir("bordro:getir", [firmaId, yil, ay]).then((d) => surumOnbellekle("bordro:getir", [firmaId, yil, ay], d));
  const yeni = kayitlar.map((k) => {
    if (!k || typeof k !== "object" || "surum" in (k as object)) return k;
    const surum = kayitSurumleri.get(bordroAnahtari(firmaId, yil, ay, anahtarOf(k)));
    return surum === undefined ? k : { ...(k as object), surum };
  });
  return [firmaId, yil, ay, yeni, ...a.slice(4)];
}
async function surumEkle(kanal: string, a: unknown[]): Promise<unknown[]> {
  if (kanal === "bordro:puantajKaydet") return bordroSurumEkle(a);
  if (kanal !== "kayit:guncelle") return a;
  const [tablo, id, degisiklik] = a;
  if (!degisiklik || typeof degisiklik !== "object" || "surum" in (degisiklik as object)) return a;
  let surum = kayitSurumleri.get(surumAnahtari(tablo, id));
  if (surum === undefined) {
    const mevcut = (await rpcCagir("kayit:getir", [tablo, id])) as { surum?: unknown } | null;
    if (!mevcut || typeof mevcut.surum !== "number" || !Number.isSafeInteger(mevcut.surum)) return a; // bu tabloda sürüm yok
    surum = mevcut.surum;
  }
  return [tablo, id, { ...(degisiklik as object), surum }, ...a.slice(3)];
}

/**
 * Masaüstü sözleşmesiyle sunucu arasındaki ad/şekil farkları tek noktada:
 *  - tablo adı: masaüstünde `izin`, PostgreSQL'de `personel_izni` (`izin` orada yetki kataloğu adıdır);
 *  - ekle/güncelle yükü: ekranlar okunan satırı kopyalayıp yazabilir; sunucuya özgü/korunan kolonlar (id, olusturma, guncelleme, surum) yazılamaz → ayıklanır
 *    (güncellemede `surum` ayıklanmaz: sürüm kilidinin kendisidir ve burada/aşağıda eklenir).
 */
export const TABLO_ESLEME: Record<string, string> = { izin: "personel_izni" };
const KORUNAN_KOLONLAR = ["id", "olusturma", "guncelleme"];
function sunucuSekli(kanal: string, a: unknown[]): unknown[] {
  if (!kanal.startsWith("kayit:") || typeof a[0] !== "string") return a;
  const yeni = [...a];
  yeni[0] = TABLO_ESLEME[a[0]] ?? a[0];
  const yukIdx = kanal === "kayit:ekle" ? 1 : kanal === "kayit:guncelle" ? 2 : -1;
  const yuk = yukIdx >= 0 ? yeni[yukIdx] : null;
  if (yuk && typeof yuk === "object" && !Array.isArray(yuk)) {
    const temiz = { ...(yuk as Record<string, unknown>) };
    for (const k of KORUNAN_KOLONLAR) delete temiz[k];
    if (kanal === "kayit:ekle") delete temiz.surum;
    yeni[yukIdx] = temiz;
  }
  return yeni;
}

/** Yazma sayılır ama ekranda görünen veriyi değiştirmez. */
const TAZELEMEYEN = new Set(["uygulama:kopyaAl", "uygulama:yedekAl"]);

export function apiKur(ben: () => Ben | null): void {
  (window as unknown as { api: ApiIstemci }).api = new Proxy({}, {
    get: (_h, kanal) => {
      if (typeof kanal !== "string") return undefined;
      const cagir = async (...girdi: unknown[]) => {
        const a = sunucuSekli(kanal, girdi);
        const y = await yerel(kanal, ben);
        if (y.var) return y.deger;
        if (KILITLI_KANALLAR.has(kanal)) await kilitAl(a);
        const f = await dosyaKanali(kanal, a);
        if (f.var) return f.deger;
        // Dosya okuma/önizleme: süre ve "İptal" düğmesi gösterilir; iptalde tarayıcı isteği kesilir (sunucu işçiyi bırakır) ve bu çağrıda yüklenen dosya silinir.
        const okuma = IPTAL_EDILEBILIR.has(kanal) ? okumaBaslat(kanal) : null;
        const baglam: OkumaBaglami | undefined = okuma ? { signal: okuma.okuma.kontrol.signal, yeni: [] } : undefined;
        const cagri = async () => {
          const sonuc = (await istek<{ sonuc: unknown }>("POST", `/api/rpc/${encodeURIComponent(kanal)}`, { a: verilenler(await argumanDosyalari(kanal, await surumEkle(kanal, a), baglam)) }, false, baglam?.signal)).sonuc;
          surumOnbellekle(kanal, a, sonuc);
          return sonuc;
        };
        try {
          const s = await cagri();
          return kanal === "belgeoku:uygula" ? okunanDosya(s as BelgeOnaySonucu) : s;
        } catch (e) {
          if (baglam?.signal.aborted) {
            for (const y of baglam.yeni) { yuklenenler.delete(y.anahtar); void fetch(`/api/yukle/${y.id}`, { method: "DELETE", headers: { "x-csrf-token": csrf }, credentials: "same-origin" }).catch(() => undefined); }
            throw new OkumaIptal();
          }
          if (e instanceof SunucuHatasi && e.durum === 404 && e.kod === "kanal-yok") throw new SunucudaYok(kanal);
          if (e instanceof SunucuHatasi && e.durum === 409 && e.kod === "surum-cakismasi" && (kanal === "kayit:guncelle" || kanal === "bordro:puantajKaydet")) {
            if (kanal === "kayit:guncelle") kayitSurumleri.delete(surumAnahtari(a[0], a[1]));
            else for (const k of [...kayitSurumleri.keys()]) if (k.startsWith(`bordro:${String(a[0])}:${String(a[1])}:${String(a[2])}:`)) kayitSurumleri.delete(k);
            throw new SunucuHatasi(409, e.kod, "Bu kaydı başka biri değiştirmiş; değişiklik kaydedilmedi. Sayfayı yenileyip (güncel hali görüp) değişikliği yeniden yapın.", e.ek);
          }
          // Toplu aktarım birden çok ay yazar: sunucu eksik dönem kilitlerini listeler; kilitler alınır ve çağrı bir kez yinelenir.
          if (e instanceof SunucuHatasi && e.durum === 423 && e.kod === "donem-kilidi-yok" && Array.isArray(e.ek.aylar)) {
            // Tüm firmalar aktarımı: aylar birden çok firmanın olabilir, sunucu firma-ay listesini ayrıca verir
            if (Array.isArray(e.ek.kilitler) && e.ek.kilitler.length) {
              for (const d of e.ek.kilitler as Array<{ firmaId: number; yil: number; ay: number }>) await kilitAl([d.firmaId, d.yil, d.ay], true);
              const s = await cagri();
              return kanal === "belgeoku:uygula" ? okunanDosya(s as BelgeOnaySonucu) : s;
            }
            const firmaId = typeof e.ek.firmaId === "number" ? e.ek.firmaId : typeof a[0] === "number" ? a[0] : calisilanFirma();
            // Yalnız "AA.YYYY" biçimi çözülür; tanınmayan etiket varsa sessizce yinelenmez, hata olduğu gibi kullanıcıya gider.
            const donemler = (e.ek.aylar as unknown[]).map((ay) => /^(\d{1,2})\.(\d{4})$/.exec(String(ay)));
            if (firmaId && donemler.length > 0 && donemler.every((m) => m !== null)) {
              for (const m of donemler) await kilitAl([firmaId, Number(m![2]), Number(m![1])], true);
              return await cagri();
            }
          }
          throw e;
        } finally {
          okuma?.bitir();
        }
      };
      if (!YAZMA_KANALLARI.has(kanal as Kanal) || TAZELEMEYEN.has(kanal)) return cagir;
      // Başarılı her yazma tek yerden duyurulur; açık ekranlar kendini tazeler (lib/tazele.ts)
      return async (...girdi: unknown[]) => { const sonuc = await cagir(...girdi); veriDegisti(kanal); return sonuc; };
    },
  }) as ApiIstemci;
}
