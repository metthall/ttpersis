/**
 * Dosya seçtiren ekranlardaki "veri kaynağından al" menüsünün sunucu tarafı: klasör, tek dosya ve Synology kaynaklarının içi canlı listelenir, seçilen dosya okunur.
 * Kaynağın kendi klasörü, adı deseni ve işaretlenmiş dosyaları sınırdır. Alt klasöre yalnız kaynağı tanımlayabilen kullanıcı iner (o zaten sunucuda gezinebilir).
 * Ekran .xlsx istiyorsa öteki tablo dosyaları (.xls, .ods, .csv) çevrilerek verilir. Dosyalara yazılmaz.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { Isci } from "../cikti/isci.js";
import { YUKLEME_BOYUT_SINIRI } from "../rotalar/yukleme.js";
import { agOturumu, altYol, dosyaTablosu, nasParametre, sutunGizle, ZAMAN_ASIMI_MS, type Ayar, type Oge, type Tanim } from "./baglayici.js";
import { csvdenXlsx, desenUyar, gercekKlasor, klasorHatasi, METIN_DOSYASI, SECILEBILIR_DOSYA, TABLO_DOSYASI, tabloXlsx } from "./klasor.js";

export interface SecimKaynagi { tanim: Tanim; gizli: string | null; altKlasor: boolean }
export interface SecimListesi { klasorler: string[]; dosyalar: Array<{ ad: string; boyut: number; degisim: string }>; kisaltildi: boolean }

const ENCOK = 500;
const DURULMA_MS = 3000;
/** Az önce değişmiş dosya kopyalanıyor olabilir; saati ileride olan dosya bu yüzden gizli kalmaz. */
const duruldu = (ms: number): boolean => { const gecen = Date.now() - ms; return gecen < 0 || gecen >= DURULMA_MS; };
const uzanti = (ad: string): string => extname(ad).slice(1).toLowerCase();
/** Boş liste: ekran her dosyayı kabul ediyor. */
const kabul = (ad: string, uzantilar: string[]): boolean =>
  SECILEBILIR_DOSYA.test(ad) && (!uzantilar.length || uzantilar.includes(uzanti(ad)) || (uzantilar.includes("xlsx") && TABLO_DOSYASI.test(ad)));

const nasMi = (t: Tanim): boolean => t.tur === "SYNOLOGY_DSM";
const isaretli = (t: Tanim): string[] | null => (t.ayar.dosyalar as string[] | null | undefined) ?? null;
/** NAS kaynağı tek dosyaya da bağlanabilir: o zaman klasörü ve yalnız o dosya. */
function nasYeri(t: Tanim): { klasor: string; tek: string | null } {
  const y = `/${String(t.ayar.yol).split("/").filter(Boolean).join("/")}`, i = y.lastIndexOf("/");
  return TABLO_DOSYASI.test(y) ? { klasor: y.slice(0, i), tek: y.slice(i + 1) } : { klasor: y === "/" ? "" : y, tek: null };
}
const altKlasorlu = (s: SecimKaynagi): boolean => s.altKlasor && s.tanim.tur !== "EXCEL_DOSYA" && !isaretli(s.tanim) && !(nasMi(s.tanim) && nasYeri(s.tanim).tek);

const gizliSutunlu = (t: Tanim): boolean => !!(t.ayar.gizliSutunlar as string[] | undefined)?.length;

function dosyaUygun(t: Tanim, ad: string): boolean {
  if (/^[.~]/.test(ad) || (gizliSutunlu(t) && !TABLO_DOSYASI.test(ad))) return false;   // gizli sütun yalnız tablodan ayıklanabilir: PDF, metin ve resim verilmez
  if (nasMi(t)) { const { tek } = nasYeri(t); return tek ? ad === tek : desenUyar(String(t.ayar.desen || "*"), ad); }
  return desenUyar(t.desen, ad) && (isaretli(t)?.includes(ad) ?? true);
}
function altDenetle(s: SecimKaynagi, alt: string[]): void {
  if (alt.length && !altKlasorlu(s)) throw new Error("Bu kaynağın alt klasörleri açılamaz");
}

/** Yerel ya da ağdaki klasör; kısayolla kaynağın dışına çıkılamaz. */
async function yerelKlasor(s: SecimKaynagi, alt: string[], isci: Isci): Promise<string> {
  await agOturumu(s.tanim, s.gizli, isci);
  const k = s.tanim.klasor!;
  try {
    const kok = await gercekKlasor(k);
    if (!alt.length) return kok;
    const y = await gercekKlasor(alt.reduce(altYol, k));
    if (y !== join(kok, ...alt)) throw new Error("Klasör kaynağın dışında");
    return y;
  } catch (e) { throw new Error(klasorHatasi(e, k)); }
}

export async function secimListesi(s: SecimKaynagi, alt: string[], uzantilar: string[], isci: Isci): Promise<SecimListesi> {
  altDenetle(s, alt);
  const t = s.tanim, uygun = (ad: string) => dosyaUygun(t, ad) && kabul(ad, uzantilar);
  let klasorler: string[], dosyalar: Array<{ ad: string; boyut: number; ms: number }>;
  if (nasMi(t)) {
    const yol = [nasYeri(t).klasor, ...alt].join("/");
    const l = await isci.cagir<Array<Oge & { boyut: number; mtime: number }>>("synology.klasorler", { ...nasParametre(t.ayar as Ayar<"SYNOLOGY_DSM">, s.gizli), yol: yol || null, ayrinti: true }, ZAMAN_ASIMI_MS);
    klasorler = l.filter((o) => o.klasor).map((o) => o.ad);
    dosyalar = l.filter((o) => !o.klasor && uygun(o.ad) && duruldu(o.mtime * 1000)).map((o) => ({ ad: o.ad, boyut: o.boyut, ms: o.mtime * 1000 }));
  } else {
    const klasor = await yerelKlasor(s, alt, isci), l = await readdir(klasor, { withFileTypes: true });
    klasorler = l.filter((d) => d.isDirectory()).map((d) => d.name);
    dosyalar = (await Promise.all(l.filter((d) => d.isFile() && uygun(d.name)).map(async (d) => {
      const x = await stat(join(klasor, d.name)).catch(() => null);
      return x && duruldu(x.mtimeMs) ? [{ ad: d.name, boyut: x.size, ms: x.mtimeMs }] : [];   // kopyalanması süren dosya yarım okunmasın
    }))).flat();
  }
  dosyalar.sort((a, b) => b.ms - a.ms);
  return {
    klasorler: altKlasorlu(s) ? klasorler.filter((x) => !/^[.~#@$]/.test(x)).sort((a, b) => a.localeCompare(b, "tr")) : [],
    dosyalar: dosyalar.slice(0, ENCOK).map((d) => ({ ad: d.ad, boyut: d.boyut, degisim: new Date(d.ms).toISOString() })),
    kisaltildi: dosyalar.length > ENCOK,
  };
}

export async function secimDosyasi(s: SecimKaynagi, yol: string[], uzantilar: string[], isci: Isci): Promise<{ ad: string; icerik: Buffer }> {
  const t = s.tanim, alt = yol.slice(0, -1), ad = yol.at(-1)!;
  altDenetle(s, alt);
  if (!dosyaUygun(t, ad)) throw new Error("Bu dosya kaynağın kapsamında değil");
  if (!kabul(ad, uzantilar)) throw new Error("Bu ekran bu dosya türünü almıyor");
  const buyuk = () => new Error(`${ad} çok büyük (en çok ${YUKLEME_BOYUT_SINIRI / 1024 / 1024} MB); dosyayı bilgisayardan seçin`);
  let icerik: Buffer;
  if (nasMi(t)) {
    const r = await isci.cagir<{ dosyaB64: string }>("synology.indir", { ...nasParametre(t.ayar as Ayar<"SYNOLOGY_DSM">, s.gizli), yol: [nasYeri(t).klasor, ...yol].join("/"), azami_bayt: YUKLEME_BOYUT_SINIRI }, ZAMAN_ASIMI_MS * 2);
    icerik = Buffer.from(r.dosyaB64, "base64");
  } else {
    const tam = join(await yerelKlasor(s, alt, isci), ad);
    const g = await realpath(tam).catch(() => { throw new Error("Dosya bulunamadı; listeyi yenileyip tekrar deneyin"); }), x = await stat(g);
    if (g !== tam || !x.isFile()) throw new Error("Dosya kaynağın dışında");
    if (x.size > YUKLEME_BOYUT_SINIRI) throw buyuk();
    icerik = await readFile(g).catch(() => { throw new Error("Dosya okunamadı; Excel'de açıksa kapatıp tekrar deneyin"); });
  }
  if (icerik.length > YUKLEME_BOYUT_SINIRI) throw buyuk();
  if (!TABLO_DOSYASI.test(ad)) return { ad, icerik };

  // Kaynakta gizlenen sütunlar ve seçilmeyen sayfalar buradan da görünmez (vk:dosyaAl ile aynı kural): dosya yerine süzülmüş tablo verilir
  const xlsxAd = ad.replace(/\.[^.]+$/, ".xlsx"), sinirli = gizliSutunlu(t) || (!!t.ayar.sayfa && t.hedef === "excel" && !METIN_DOSYASI.test(ad));
  if (!sinirli && (!uzantilar.length || uzantilar.includes(uzanti(ad)))) return { ad, icerik };
  if (sinirli && uzantilar.length && !uzantilar.includes("xlsx")) throw new Error("Bu kaynakta yalnız seçilen sayfa ve sütunlar açık; dosya yalnız Excel alan ekranlara verilebilir");
  if (!sinirli && METIN_DOSYASI.test(ad)) return { ad: xlsxAd, icerik: await csvdenXlsx(icerik) };
  const gecici = await mkdtemp(join(tmpdir(), "tt-secim-")), kopya = join(gecici, `${randomUUID()}.${uzanti(ad)}`);
  try {
    await writeFile(kopya, icerik, { mode: 0o600 });
    if (!sinirli) return { ad: xlsxAd, icerik: Buffer.from((await isci.cagir<{ dosyaB64: string }>("excel.cevir", { yol: kopya }, ZAMAN_ASIMI_MS)).dosyaB64, "base64") };
    const v = sutunGizle(await dosyaTablosu({ ad, yol: kopya, boyut: icerik.length }, t.ayar, isci, AbortSignal.timeout(ZAMAN_ASIMI_MS)), t.ayar.gizliSutunlar as string[] | undefined);
    if (v.satirlar.length < v.toplam) throw new Error(`Dosyada ${v.toplam} satır var, en çok ${v.satirlar.length} satır aktarılabilir`);
    return { ad: xlsxAd, icerik: await tabloXlsx(v.sutunlar, v.satirlar) };
  } finally { await rm(gecici, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined); }
}
