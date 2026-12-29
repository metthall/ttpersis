/**
 * Asistana eklenen ekran görüntüsü. Görüntüdeki TC ve IBAN, modele gitmeden önce BU SUNUCUDA okunup (tesseract, internet kullanmaz) karartılır.
 * Kapalı kalma kuralı: denetlenemeyen görüntü gönderilmez. Özgün görüntü saklanmaz; bellekte yalnız karartılmış hâli kısa süre bekler.
 * Yazı okuma kusursuz değildir: şüpheli uzun sayılar da karartılır ve kullanıcı göndermeden önce karartılmış hâli görür.
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tcMi } from "@bordro/ai";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { Worker } from "tesseract.js";
import { HttpHatasi } from "../kimlik.js";

export const GORUNTU_SINIRI = 12 * 1024 * 1024, EN_COK_GORUNTU = 4;
const EN_UZUN_KENAR = 2000;

export interface Kutu { x0: number; y0: number; x1: number; y1: number }
export interface Kelime { metin: string; kutu: Kutu }

/** Okuyucunun rakam yerine koyabildiği harfler. */
const BENZER: Record<string, string> = { O: "0", o: "0", Q: "0", D: "0", I: "1", l: "1", i: "1", "|": "1", "!": "1", S: "5", s: "5", B: "8", Z: "2", z: "2", G: "6" };
const cevir = (s: string): string => s.replace(/[OoQDIli|!SsBZzG]/g, (c) => BENZER[c]!);
/** Çoğu rakam olan sözcükte ve "TR.." başında benzer harfleri rakama çevirir. */
function rakamlastir(s: string): string {
  const tr = /^\W*TR(?=.{2})/i.exec(s);
  if (tr && /^[\dOoQDIli|!SsBZzG]{2}/.test(s.slice(tr[0].length))) return "TR" + cevir(s.slice(tr[0].length));
  const rakam = (s.match(/\d/g) ?? []).length;
  return rakam >= 2 && (rakam * 2 >= s.length - 2 || /^\W?[\dOoQDIli|!SsBZzG]+\W?$/.test(s)) ? cevir(s) : s;
}

/** Bir satırda karartılacak sözcükler: TC, IBAN ve onlara benzeyen uzun sayılar (okuyucu bir iki haneyi atlayabildiği için geniş tutulur). */
export function gizliKelimeler(satir: readonly Kelime[]): Kelime[] {
  const parca = satir.map((k) => rakamlastir(k.metin)), secilen = new Set<number>();
  const rakamlar = (i: number): string | null => /^\W?(\d+)\W?$/.exec(parca[i] ?? "")?.[1] ?? null;
  /** Sonraki sözcük aynı numaranın devamı olabilir mi? Boşluk harf boyunu aşıyorsa başka sütundur. */
  const bitisik = (i: number): boolean => i + 1 < satir.length && satir[i + 1]!.kutu.x0 - satir[i]!.kutu.x1 <= Math.max(6, satir[i]!.kutu.y1 - satir[i]!.kutu.y0);
  const hane = (s: string): number => (s.match(/\d/g) ?? []).length;
  parca.forEach((p, i) => {
    if (/\d{9,}/.test(p.replace(/[\s-]/g, "")) || (/^\W*TR/i.test(p) && hane(p) >= 6)) secilen.add(i);
    // Boşluklu IBAN: "TR33 0006 1005 ..." ya da TR'siz dörderli öbekler; okuyucunun bir öbeği yanlış uzunlukta okuması bozmaz.
    const tr = /^\W*TR(\d{0,5})\W?$/i.exec(p);
    let son = i, toplam = tr ? tr[1]!.length : 0;
    if (!tr) { const r = rakamlar(i); if (r === null) return; toplam = r.length; }
    while (toplam < 26 && bitisik(son) && rakamlar(son + 1) !== null) { son++; toplam += rakamlar(son)!.length; }
    if (son > i && toplam >= (tr ? 8 : 18) && toplam / (son - i + 1) >= 3) for (let j = i; j <= son; j++) secilen.add(j);
  });
  // Aralıklı TC ("123 456 789 01"): başka sayılarla karışmasın diye denetim hanesi aranır.
  for (let i = 0; i < parca.length; i++) for (let j = i + 1, m = rakamlar(i); m !== null && m.length < 11 && bitisik(j - 1); j++) {
    const r = rakamlar(j); if (r === null) break;
    m += r; if (m.length === 11 && tcMi(m)) for (let n = i; n <= j; n++) secilen.add(n);
  }
  return [...secilen].map((i) => satir[i]!);
}

/** Dağınık yazı (11) ve tek blok (6): iki ayrı düzenle aynı anda okunur, biri ötekinin kaçırdığını yakalar. */
const DUZENLER = ["11", "6"];
let okuyucular: Promise<Worker[]> | null = null, bosta: NodeJS.Timeout | undefined, sira: Promise<unknown> = Promise.resolve();
/** Okuyucular ilk kullanımda açılır, beş dakika kullanılmazsa kapanıp belleği bırakır. */
function okuyucuAl(): Promise<Worker[]> {
  okuyucular ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    const langPath = join(dirname(createRequire(import.meta.url).resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int");
    return Promise.all(DUZENLER.map(async (d) => {
      const o = await createWorker("eng", 1, { langPath, cacheMethod: "none", gzip: true, errorHandler: () => {} });
      await o.setParameters({ tessedit_pageseg_mode: d as never, user_defined_dpi: "192" });
      return o;
    }));
  })();
  return okuyucular;
}
export async function okuyucuKapat(): Promise<void> {
  clearTimeout(bosta);
  const o = okuyucular; okuyucular = null;
  await Promise.all(((await o?.catch(() => null)) ?? []).map((x) => x.terminate()));
}

/** Gri, iki kat büyütülmüş ve koyu temada ters çevrilmiş kopya (PGM): küçük ekran yazısı böyle daha iyi okunur. */
function okumaKopyasi(p: PNG): Buffer {
  const { width: w, height: h, data } = p, gri = new Uint8Array(w * h);
  let toplam = 0;
  for (let i = 0; i < gri.length; i++) { const a = i * 4, v = (data[a]! * 77 + data[a + 1]! * 150 + data[a + 2]! * 29) >> 8; gri[i] = v; toplam += v; }
  const ters = toplam / gri.length < 128, W = w * 2, H = h * 2, c = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = x >> 1, y0 = y >> 1, x1 = Math.min(w - 1, x0 + (x & 1)), y1 = Math.min(h - 1, y0 + (y & 1));
    const v = (gri[y0 * w + x0]! + gri[y0 * w + x1]! + gri[y1 * w + x0]! + gri[y1 * w + x1]!) >> 2;
    c[y * W + x] = ters ? 255 - v : v;
  }
  return Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), c]);
}

async function satirlariOku(p: PNG): Promise<Kelime[][]> {
  const kopya = okumaKopyasi(p);
  const sonuclar = await Promise.all((await okuyucuAl()).map((o) => o.recognize(kopya, {}, { blocks: true, text: false })));
  return sonuclar.flatMap(({ data }) => (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((r) => r.lines.map((l) => l.words.map((k) => ({ metin: k.text, kutu: { x0: k.bbox.x0 / 2, y0: k.bbox.y0 / 2, x1: k.bbox.x1 / 2, y1: k.bbox.y1 / 2 } }))))));
}

function karart(p: PNG, k: Kutu): void {
  // Kenarda yarım görünen satır okunamaz: numara kenara yakınsa karartma kenara dek uzar.
  const pay = 3, yakin = 2.5 * (k.y1 - k.y0);
  if (p.height - k.y1 < yakin) k = { ...k, y1: p.height };
  if (k.y0 < yakin) k = { ...k, y0: 0 };
  const x0 = Math.max(0, Math.floor(k.x0) - pay), x1 = Math.min(p.width, Math.ceil(k.x1) + pay), y0 = Math.max(0, Math.floor(k.y0) - pay), y1 = Math.min(p.height, Math.ceil(k.y1) + pay);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const a = (y * p.width + x) * 4; p.data[a] = p.data[a + 1] = p.data[a + 2] = 0; }
}

/** PNG alır, TC ve IBAN'ı karartılmış JPEG verir. */
export async function goruntuSuz(ham: Buffer): Promise<{ jpeg: Buffer; gizlenen: number }> {
  if (ham.length < 33 || ham.readUInt32BE(0) !== 0x89504e47) throw new HttpHatasi(422, "gecersiz-goruntu", "Görüntü PNG biçiminde olmalı");
  const w = ham.readUInt32BE(16), h = ham.readUInt32BE(20);
  if (!w || !h || w > EN_UZUN_KENAR || h > EN_UZUN_KENAR) throw new HttpHatasi(422, "gecersiz-goruntu", `Görüntünün kenarı en çok ${EN_UZUN_KENAR} piksel olabilir`);
  let p: PNG;
  try { p = PNG.sync.read(ham); } catch { throw new HttpHatasi(422, "gecersiz-goruntu", "Görüntü açılamadı"); }
  // Saydam yerlerin altında kalan yazı da görünür kılınır ki denetimden kaçmasın; çıktı da saydamsızdır.
  for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
  const is = sira.then(() => satirlariOku(p));
  sira = is.catch(() => {});
  clearTimeout(bosta);
  let satirlar: Kelime[][];
  try { satirlar = await is; } catch (e) { void okuyucuKapat().catch(() => {}); throw new HttpHatasi(503, "goruntu-denetlenemedi", "Görüntüde TC ve IBAN denetimi yapılamadı; bu yüzden görüntü eklenmedi.", { neden: String((e as Error)?.message ?? e).slice(0, 200) }); }
  bosta = setTimeout(() => void okuyucuKapat(), 5 * 60_000); bosta.unref();
  const gizli = satirlar.flatMap(gizliKelimeler);
  for (const k of gizli) karart(p, k.kutu);
  return { jpeg: jpeg.encode({ data: p.data, width: w, height: h }, 88).data, gizlenen: gizli.length };
}

// ---------- Gönderilmeyi bekleyen görüntüler ----------
const bekleyen = new Map<string, { kullaniciId: number; veri: string; son: number }>();
const OMUR = 30 * 60_000;
export function goruntuBeklet(kullaniciId: number, veri: Buffer): string {
  const simdi = Date.now(), id = randomUUID();
  for (const [k, b] of bekleyen) if (b.son < simdi) bekleyen.delete(k);
  const kendi = [...bekleyen].filter(([, b]) => b.kullaniciId === kullaniciId);
  for (const [k] of kendi.slice(0, Math.max(0, kendi.length - 2 * EN_COK_GORUNTU + 1))) bekleyen.delete(k);
  bekleyen.set(id, { kullaniciId, veri: veri.toString("base64"), son: simdi + OMUR });
  return id;
}
export function goruntuAl(kullaniciId: number, id: string): string {
  const b = bekleyen.get(id);
  if (!b || b.kullaniciId !== kullaniciId || b.son < Date.now()) throw new HttpHatasi(422, "goruntu-yok", "Eklenen görüntünün süresi doldu. Görüntüyü yeniden ekleyin.");
  return b.veri;
}
export const goruntuBirak = (idler: readonly string[]): void => { for (const id of idler) bekleyen.delete(id); };
