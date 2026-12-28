/**
 * Tarayıcı içi Python (Pyodide) dosyalarını RESMİ dağıtımdan BİR KEZ indirir ve `apps/server/pyodide/` klasörüne koyar (git'e girmez).
 * Kullanım:  npm run pyodide-kur -w @bordro/server
 * - Kaynak: https://cdn.jsdelivr.net/pyodide/ (resmi Pyodide dağıtımı), SABİT sürüm (aşağıda). Yalnız numpy, pandas, matplotlib ve bağımlılıkları.
 * - Paket dosyaları, Pyodide'in kendi kilit dosyasındaki (pyodide-lock.json) sha256 ile doğrulanır; çekirdek dosyaların sha256'sı
 *   `pyodide-kilit.json` içinde saklanır (ilk indirmede yazılır, sonraki indirmelerde ve kurulumlarda DOĞRULANIR; farklıysa durur).
 * - Sistemde hiçbir şey kurmaz; internet yalnız bu adımda gerekir. Çalışırken sunucu dış ağa çıkmaz.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SURUM = "0.27.7";
const TABAN = `https://cdn.jsdelivr.net/pyodide/v${SURUM}/full/`;
const ISTENEN = ["numpy", "pandas", "matplotlib"];
const CEKIRDEK = ["pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
const klasor = join(dirname(fileURLToPath(import.meta.url)), "..");
const hedef = join(klasor, "pyodide");
const kilitYolu = join(dirname(fileURLToPath(import.meta.url)), "pyodide-kilit.json");
const sha = (b, alg = "sha256") => createHash(alg).update(b).digest("hex");

async function indir(ad) {
  const url = new URL(ad, TABAN);
  if (!url.href.startsWith(TABAN)) throw new Error(`Beklenmeyen adres: ${url.href}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${ad}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

mkdirSync(hedef, { recursive: true });
const kilit = existsSync(kilitYolu) ? JSON.parse(readFileSync(kilitYolu, "utf8")) : { surum: SURUM, cekirdek: {} };
if (kilit.surum !== SURUM) throw new Error("pyodide-kilit.json başka sürüm için; silip yeniden kilitleyin.");
let yeniKilit = false;
for (const ad of CEKIRDEK) {
  const b = await indir(ad); const h = sha(b);
  if (kilit.cekirdek[ad] && kilit.cekirdek[ad] !== h) throw new Error(`${ad}: sha256 kilitle uyuşmuyor, DURDU`);
  if (!kilit.cekirdek[ad]) { kilit.cekirdek[ad] = h; yeniKilit = true; }
  writeFileSync(join(hedef, ad), b);
  console.log(`✓ ${ad} (${(b.length / 1048576).toFixed(1)} MB)`);
}
if (yeniKilit) { writeFileSync(kilitYolu, JSON.stringify(kilit, null, 2) + "\n"); console.log("pyodide-kilit.json yazıldı (git'e eklenebilir: yalnız özet değerleri içerir)."); }

const lock = JSON.parse(readFileSync(join(hedef, "pyodide-lock.json"), "utf8"));
const ad2 = (a) => a.toLowerCase().replace(/_/g, "-");
const paketler = lock.packages; const isimler = Object.fromEntries(Object.keys(paketler).map((k) => [ad2(k), k]));
const sira = new Set(); const gez = (a) => { const k = isimler[ad2(a)]; if (!k) throw new Error(`Pakette yok: ${a}`); if (sira.has(k)) return; sira.add(k); for (const d of paketler[k].depends ?? []) gez(d); };
for (const a of ISTENEN) gez(a);
const dosyalar = [...CEKIRDEK];
for (const k of sira) {
  const p = paketler[k]; const b = await indir(p.file_name);
  if (sha(b) !== p.sha256) throw new Error(`${p.file_name}: sha256 uyuşmuyor, DURDU`);
  writeFileSync(join(hedef, p.file_name), b); dosyalar.push(p.file_name);
  console.log(`✓ ${p.file_name}`);
}
// Yalnız istenen paketleri içeren kilit dosyası: Pyodide gerisini hiç aramaz
lock.packages = Object.fromEntries([...sira].map((k) => [k, paketler[k]]));
writeFileSync(join(hedef, "pyodide-lock.json"), JSON.stringify(lock));
writeFileSync(join(hedef, "manifest.json"), JSON.stringify({ surum: SURUM, paketler: [...sira], dosyalar, zaman: new Date().toISOString() }, null, 2));
console.log(`\nTamam: ${dosyalar.length} dosya → ${hedef}\nSunucuyu yeniden başlatmanız gerekmez; tarayıcıda sayfayı yenileyin.`);
