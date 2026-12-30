/**
 * Yerel yazı okuma (OCR): tesseract bu sunucuda, internetsiz ve yapay zekâ servisi olmadan çalışır; Türkçe harf verisi programla birlikte gelir.
 * Okuyucu ilk kullanımda açılır, beş dakika boş kalırsa kapanıp belleği bırakır. Aynı anda tek sayfa okunur (sunucunun başka işleri aksamasın).
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Worker } from "tesseract.js";
import type { BelgeKelime } from "@bordro/db/belge-okuyucu";

const SAYFA_SINIRI_MS = 120_000;
let okuyucu: Promise<Worker> | null = null, bosta: NodeJS.Timeout | undefined, sira: Promise<unknown> = Promise.resolve();

function okuyucuAl(): Promise<Worker> {
  okuyucu ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    const langPath = join(dirname(createRequire(import.meta.url).resolve("@tesseract.js-data/tur/package.json")), "4.0.0_best_int");
    const o = await createWorker("tur", 1, { langPath, cacheMethod: "none", gzip: true, errorHandler: () => {} });
    // 11: dağınık yazı. Tablo ve formda sütunları tek blok sanıp birleştirmez; satırları konumdan biz kurarız.
    await o.setParameters({ tessedit_pageseg_mode: "11" as never, user_defined_dpi: "300" });
    return o;
  })();
  return okuyucu;
}
export async function ocrKapat(): Promise<void> {
  clearTimeout(bosta);
  const o = okuyucu; okuyucu = null;
  await (await o?.catch(() => null))?.terminate();
}

/** Sayfa resminin (PNG yolu) sözcükleri; konumlar `olcek`e bölünerek sayfa birimine çevrilir. */
export function sayfaOku(resim: string, olcek: number): Promise<BelgeKelime[]> {
  const is = sira.then(async () => {
    clearTimeout(bosta);
    let z: NodeJS.Timeout | undefined;
    try {
      const o = await okuyucuAl();
      const { data } = await Promise.race([
        o.recognize(resim, {}, { blocks: true, text: false }),
        new Promise<never>((_, red) => { z = setTimeout(() => red(new Error("Sayfanın yazısı iki dakikada okunamadı")), SAYFA_SINIRI_MS); }),
      ]);
      const y = (v: number) => Math.round((v / olcek) * 10) / 10;
      return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
        .filter((k) => /[\p{L}\p{N}]/u.test(k.text) || /^[:%.,/-]$/.test(k.text))       // çizgi ve leke artıkları
        .map((k): BelgeKelime => ({ m: k.text, x0: y(k.bbox.x0), y0: y(k.bbox.y0), x1: y(k.bbox.x1), y1: y(k.bbox.y1), g: Math.round(k.confidence) }));
    } catch (e) { await ocrKapat().catch(() => undefined); throw e; } finally {
      clearTimeout(z);
      bosta = setTimeout(() => void ocrKapat().catch(() => undefined), 5 * 60_000); bosta.unref();
    }
  });
  sira = is.catch(() => undefined);
  return is;
}
