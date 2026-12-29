/**
 * Sunucu günlüğünün TEK okuyucusu: yönetim sayfası > Kayıtlar ve programdaki Ayarlar > Sunucu günlüğü aynı kaynağı gösterir.
 * Dosyaları TTPersis hizmeti (WinSW) yazar: <günlük kökü>/server/TTPersis[.n].out.log (bilgi, uyarı) ve .err.log (hatalar). YALNIZ OKUR.
 * Kişisel ve gizli değerler burada silinir; serbest metindeki kişi adı desenle tanınamaz, bu yüzden günlüğe ad yazılmamalıdır.
 */
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { sunucuKok } from "@bordro/db-pg";

export type Seviye = "hata" | "uyari" | "bilgi";
/** `adet` > 1: art arda aynı kayıt; `zaman` en yenisi, `ilkZaman` en eskisi. */
export interface GunlukKaydi { zaman: string; ilkZaman: string; seviye: Seviye; ileti: string; alanlar: Array<[string, string]>; adet: number }
export interface GunlukSonucu { bulundu: boolean; enEski: string | null; kayitlar: GunlukKaydi[] }

const DOSYA = /^[\w-]+(?:\.\d+)?\.(out|err)\.log$/;
const KAYIT_SINIRI = 50_000;
export const COKME_ILETISI = "sunucu beklenmeyen hatayla kapandı";
const GIZLI_ANAHTAR = /parola|password|sifre|token|belirtec|secret|authorization|cookie|csrf|tc|iban|eposta|email|telefon|kullanici|ad$|soyad|ip$/i;

/** Günlük satırından parola/belirteç/TC/IBAN/e-posta/telefon/IP/kullanıcı adı gibi kişisel ya da gizli değerleri siler. */
export function gunlukTemizle(satir: string): string {
  let s = satir;
  try {
    const j = JSON.parse(s) as Record<string, unknown>;
    if (j && typeof j === "object" && !Array.isArray(j)) {
      for (const k of Object.keys(j)) if (GIZLI_ANAHTAR.test(k)) j[k] = "***";
      s = JSON.stringify(j);
    }
  } catch { /* JSON değil: yalnız desen temizliği */ }
  return s
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, "***IBAN***")
    .replace(/\b\d{11}\b/g, "***")
    .replace(/(?<!\d)(?:\+?90[\s-]?|0)?\(?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/g, "***")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "***@***")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "*.*.*.*")
    .replace(/(parola|password|sifre|token|belirtec|secret|csrf)(["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, "$1$2***")
    .replace(/\?[^\s"']*/g, "?…");
}

/** Tek metin değeri: ayrıca klasör yolu ve veritabanı hatasının tırnak içinde yinelediği girdi (ör. `integer: "…"`) silinir. */
export const metinTemizle = (m: string): string =>
  gunlukTemizle(m.replace(/(?:file:\/+)?(?:[A-Za-z]:[\\/]|\\\\)[^\r\n"]*/g, (y) => `…${/ E[A-Z]{4,}$/.exec(y)?.[0] ?? ""}`).replace(/(:\s*)"[^"]*"/g, '$1"…"')).slice(0, 600);

export function gunlukKlasoru(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.TT_LOG_DIR?.trim() || join(sunucuKok(fileURLToPath(new URL("../../..", import.meta.url)), env), "logs"), "server");
}

const YAPISAL = new Set(["zaman", "seviye", "ileti", "istekId"]);
function kaydaCevir(j: Record<string, unknown>, zaman: string): GunlukKaydi {
  const seviye: Seviye = j.seviye === "hata" || j.seviye === "uyari" ? j.seviye : "bilgi";
  const alanlar = Object.entries(j).filter(([k, v]) => !YAPISAL.has(k) && v !== null && v !== undefined && v !== "")
    .map(([k, v]): [string, string] => [k, GIZLI_ANAHTAR.test(k) ? "***" : metinTemizle(typeof v === "string" ? v : Array.isArray(v) && v.every((x) => typeof x !== "object") ? v.join(", ") : JSON.stringify(v))]);
  return { zaman, ilkZaman: zaman, seviye, ileti: metinTemizle(String(j.ileti ?? "")), alanlar, adet: 1 };
}

interface Ham { t: number; istekId: string | null; istek: boolean; kayit: GunlukKaydi }

/** Bir dosyayı satır satır okur. Olağan istekler atlanır; 5xx ile biten istek hata sayılır. Hata dosyasındaki JSON olmayan satırlar (Node'un çökme çıktısı) tek kayıt olur. */
async function dosyaOku(yol: string, hataDosyasi: boolean, mtime: Date, basla: number, cikti: Ham[]): Promise<number | null> {
  let ilk: number | null = null, son: number | null = null, duz: string[] = [];
  /** `enGec`: sonraki kaydın (dosya sonunda dosyanın) zamanı; düz satırın kendi saati yoktur. */
  const duzuBitir = (enGec: number): void => {
    const satirlar = duz; duz = [];
    const yer = satirlar.filter((s) => /^\s*at /.test(s)).slice(0, 3).map((s) => s.trim().replace(/^at /, "").replace(/\(?(?:file:\/+)?(?:[A-Za-z]:)?[^\s()]*[\\/]([^\\/()]+?)\)?$/, "($1)"));
    const kodda: Array<[string, string]> = yer.length ? [["yer", yer.join(" < ")]] : [];
    // Çökme kaydı zaten yazıldıysa (index.ts) ayrı satır açılmaz, yalnız kod yeri eklenir.
    const onceki = cikti.at(-1);
    if (onceki?.kayit.ileti === COKME_ILETISI && onceki.t === son) { onceki.kayit.alanlar.push(...kodda); return; }
    if (enGec < basla) return;
    // Yalnız hata cümlesi ve kod yeri: Node'un döktüğü diğer satırlarda (ör. detail: Key (ad)=(…)) kişisel veri olabilir.
    const baslik = satirlar.find((s) => /^\S*(?:[Ee]rror|Hatasi)\b.*:|^[A-ZÇĞİÖŞÜ ]+: /.test(s.trim())) ?? satirlar[0]!;
    const uyari = /Warning: |^UYARI: /.test(baslik);
    const kayit = kaydaCevir({ seviye: uyari ? "uyari" : "hata", ileti: uyari ? "programın uyarı çıktısı" : "programın hata çıktısı", hata: baslik.trim() }, new Date(enGec).toISOString());
    kayit.alanlar.push(...kodda, ["saat", "yazılmamış; en geç bu saatte"]);
    cikti.push({ t: enGec, istekId: null, istek: false, kayit });
  };
  for await (const satir of createInterface({ input: createReadStream(yol, "utf8"), crlfDelay: Infinity })) {
    if (!satir.trim()) continue;
    const istek = satir.includes('"ileti":"istek"');
    if (istek && ilk !== null && !/"durum":5\d\d/.test(satir)) continue;
    let j: Record<string, unknown> | null = null;
    if (satir.startsWith("{")) try { j = JSON.parse(satir) as Record<string, unknown>; } catch { /* yarım satır */ }
    const t = j ? Date.parse(String(j.zaman)) : NaN;
    if (!j || Number.isNaN(t)) { if (hataDosyasi && !satir.startsWith("{") && duz.length < 60) duz.push(satir); continue; }
    if (duz.length) duzuBitir(t);
    ilk ??= t; son = t;
    if (t < basla || (istek && !(Number(j.durum) >= 500))) continue;
    const kayit = kaydaCevir(istek ? { ...j, seviye: "hata", ileti: "istek başarısız" } : j, new Date(t).toISOString());
    cikti.push({ t, istekId: typeof j.istekId === "string" ? j.istekId : null, istek, kayit });
  }
  if (duz.length) duzuBitir(mtime.getTime());
  return ilk;
}

/** Son `gun` günün kayıtları, en yenisi başta. */
export async function gunlukOku(gun: number, klasor = gunlukKlasoru()): Promise<GunlukSonucu> {
  const basla = Date.now() - gun * 86_400_000;
  let adlar: string[];
  try { adlar = (await readdir(klasor)).filter((a) => DOSYA.test(a)); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { bulundu: false, enEski: null, kayitlar: [] };
    throw e;
  }
  const dosyalar = (await Promise.all(adlar.map(async (a) => ({ yol: join(klasor, a), hata: a.endsWith(".err.log"), mtime: (await stat(join(klasor, a))).mtime })))).sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
  const ham: Ham[] = [];
  let enEski: number | null = null;
  for (const d of dosyalar) {
    if (d.mtime.getTime() < basla || ham.length > KAYIT_SINIRI) break;
    const ilk = await dosyaOku(d.yol, d.hata, d.mtime, basla, ham);
    if (ilk !== null && (enEski === null || ilk < enEski)) enEski = ilk;
  }
  // "işlenmeyen hata" ile aynı isteğin 500 satırı iki kez görünmesin.
  const hataIstekleri = new Set(ham.filter((h) => !h.istek && h.kayit.seviye === "hata" && h.istekId).map((h) => h.istekId));
  const kayitlar: GunlukKaydi[] = [];
  let oncekiAnahtar = "";
  for (const h of ham.filter((x) => !(x.istek && hataIstekleri.has(x.istekId))).sort((a, b) => b.t - a.t)) {
    const k = h.kayit, anahtar = JSON.stringify([k.seviye, k.ileti, k.alanlar.filter(([a]) => a !== "ms")]);
    if (anahtar === oncekiAnahtar) { const o = kayitlar.at(-1)!; o.adet++; o.ilkZaman = k.zaman; } else kayitlar.push(k);
    oncekiAnahtar = anahtar;
  }
  return { bulundu: adlar.length > 0, enEski: enEski === null ? null : new Date(enEski).toISOString(), kayitlar };
}
