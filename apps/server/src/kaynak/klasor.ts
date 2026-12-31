/** Veri Kaynakları'nın dosya tarafı: kök klasör sınırı, desen, klasör tarama, CSV çözme. */
import { existsSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { sunucuKok, type Havuz } from "@bordro/db-pg";
import { HttpHatasi } from "../kimlik.js";

export type Hedef = "excel" | "pdks" | "zirve" | "sgk_rapor" | "belge";
/** Dosyaları aktarım ekranına verilmeyen, sunucuda kendiliğinden okunan hedefler. */
export const okunanHedef = (h: Hedef | null | undefined): h is "sgk_rapor" | "belge" => h === "sgk_rapor" || h === "belge";
const ENCOK_DOSYA = 500;
/** Kopyalanması süren dosya yarım okunmasın: son değişikliğin üstünden bu kadar geçmiş olmalı. */
export const DURULMA_MS = 3000;
/** Az önce değişmiş dosya kopyalanıyor olabilir; saati ileride olan dosya bu yüzden gizli kalmaz. */
export const duruldu = (ms: number): boolean => { const gecen = Date.now() - ms; return gecen < 0 || gecen >= DURULMA_MS; };
const ENCOK_CSV_SATIR = 100_000;

export const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const PARCA = /^[\p{L}\p{N}_][\p{L}\p{N} _.-]{0,59}$/u;
const AYRILMIS = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const PROGRAM = fileURLToPath(new URL("../../../../", import.meta.url));
export const veriKoku = (env: NodeJS.ProcessEnv = process.env): string =>
  resolve(env.TT_VERI_KLASOR?.trim() || fileURLToPath(new URL("../../../../veri-gelen", import.meta.url)));

export const TABLO_DOSYASI = /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i;
export const METIN_DOSYASI = /\.(csv|tsv)$/i;
/** SGK rapor kaynağı tablo değil PDF/resim izler. */
export const RAPOR_DOSYASI = /\.(pdf|png|jpe?g|tiff?)$/i;
/** Belge Okuyucu ikisini de okur. */
export const BELGE_DOSYASI = /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv|txt|pdf|png|jpe?g|tiff?)$/i;
/** Aktarım ekranlarına "veri kaynağından al" ile verilebilen dosyalar. */
export const SECILEBILIR_DOSYA = /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv|txt|pdf|png|jpe?g|tiff?|docx|xml|md)$/i;
export const dosyaKalibi = (hedef: Hedef | null): RegExp => (hedef === "sgk_rapor" ? RAPOR_DOSYASI : hedef === "belge" ? BELGE_DOSYASI : hedef === null ? SECILEBILIR_DOSYA : TABLO_DOSYASI);
const WIN = process.platform === "win32";
const AG_ZAMAN_ASIMI_MS = 15_000;

/** `\\bilgisayar\paylasim` kısmı; yerel ya da göreli klasörde null. */
export const agPaylasimi = (k: string | null): string | null => /^\\\\[^\\]+\\[^\\]+/.exec(k ?? "")?.[0] ?? null;
export const tamYol = (k: string, win = WIN): boolean => (win ? /^([A-Za-z]:[\\/]|[\\/]{2})/ : /^\//).test(k.trim());

/** Sunucuya göre tam yol (`D:\Raporlar`, `\\ofis-pc\ortak`) ya da kökün altındaki göreli ad. */
export function klasorCoz(ham: string, win = WIN): string {
  const k = ham.trim().replace(/^"(.*)"$/, "$1").trim();
  if (win && /^[A-Za-z]:$/.test(k)) return `${k.toUpperCase()}\\`;
  if (!tamYol(k, win)) return klasorTemizle(k);
  if (!win) {
    const p = k.split("/").filter(Boolean);
    if (p.some((x) => x === "." || x === "..") || k.includes("\0")) throw hata422("Klasör yolu geçersiz");
    return `/${p.join("/")}`;
  }
  const y = k.replace(/\//g, "\\"), ag = y.startsWith("\\\\"), p = y.split("\\").filter(Boolean);
  const parcalar = ag ? p : p.slice(1);
  // eslint-disable-next-line no-control-regex -- Windows'un dosya adında kabul etmediği karakterler
  if (parcalar.some((x) => /[<>:"|?*\u0000-\u001f]/.test(x) || /[. ]$/.test(x) || AYRILMIS.test(x))) throw hata422("Klasör yolu geçersiz");
  if (!ag) return `${p[0]!.toUpperCase()}\\${parcalar.join("\\")}`;
  if (p.length < 2) throw hata422("Ağdaki klasörü bilgisayar ve paylaşım adıyla yazın (ör. \\\\ofis-pc\\ortak)");
  if (p[1]!.endsWith("$")) throw hata422("Yönetim paylaşımlarına ($ ile bitenler) bağlanılmaz; klasörü ayrıca paylaşın");
  return `\\\\${p.join("\\")}`;
}

/** Programın kendi dosyaları (ayar, anahtar, yedek), Windows klasörü ve gizli klasörler kaynak olamaz. */
function kapaliYol(yol: string, kok: string): boolean {
  const duz = (s: string) => { const r = resolve(s); return (WIN ? r.toLowerCase() : r).replace(/[\\/]+$/, ""); };
  const y = duz(yol), altinda = (ust: string) => y === duz(ust) || y.startsWith(duz(ust) + sep);
  if (altinda(kok)) return false;
  const e = process.env, kapali = [PROGRAM, join(sunucuKok(PROGRAM), "config"), join(sunucuKok(PROGRAM), "data", "postgres"), e.TT_BACKUP_DIR, e.TT_TLS_KEY && dirname(e.TT_TLS_KEY), e.TT_KAYNAK_ANAHTAR_DOSYASI && dirname(e.TT_KAYNAK_ANAHTAR_DOSYASI), WIN ? e.SystemRoot ?? "C:\\Windows" : "/proc"];
  return kapali.some((x) => !!x && altinda(x)) || y.split(sep).some((x) => x.startsWith("."));
}

/** Kökün altında kalan, her parçası güvenli göreli klasör adı ("PDKS/Kasım"). */
export function klasorTemizle(k: string): string {
  const p = k.replace(/\\/g, "/").split("/").map((x) => x.trim());
  if (!p.length || p.length > 4 || p.some((x) => !PARCA.test(x) || x.endsWith(".") || AYRILMIS.test(x))) {
    throw hata422("Klasör adı yalnız harf, rakam, boşluk, nokta, tire ve alt çizgi içerebilir. Başka bir yer için tam yolu yazın (ör. D:\\Raporlar ya da \\\\ofis-pc\\ortak)");
  }
  return p.join("/");
}

/** Dosya deseni: `*` her şey, `?` tek karakter; büyük/küçük harf ayırmaz. */
export function desenUyar(desen: string, ad: string): boolean {
  const kucuk = (s: string) => s.normalize("NFC").toLocaleLowerCase("tr");
  const d = [...kucuk(desen)], a = [...kucuk(ad)];
  let i = 0, j = 0, yildiz = -1, iz = 0;   // geri dönüşlü düzenli ifade yerine doğrusal eşleştirme
  while (j < a.length) {
    if (i < d.length && d[i] !== "*" && (d[i] === "?" || d[i] === a[j])) { i++; j++; }
    else if (i < d.length && d[i] === "*") { yildiz = i++; iz = j; }
    else if (yildiz >= 0) { i = yildiz + 1; j = ++iz; }
    else return false;
  }
  while (d[i] === "*") i++;
  return i === d.length;
}

/** Kaynağın gerçek klasörü. Göreli ad kökün dışına, tam yol kapalı klasörlere kısayolla da ulaşamaz. */
export async function gercekKlasor(klasor: string): Promise<string> {
  if (tamYol(klasor)) {
    const ara = realpath(klasor); let t: NodeJS.Timeout | undefined;
    const yol = await (agPaylasimi(klasor)
      ? Promise.race([ara, new Promise<never>((_, red) => { t = setTimeout(() => red(new Error("Ağdaki bilgisayar yanıt vermiyor; açık ve ağa bağlı olduğundan emin olun")), AG_ZAMAN_ASIMI_MS); })]).finally(() => clearTimeout(t))
      : ara);
    if (kapaliYol(yol, await realpath(veriKoku()).catch(veriKoku))) throw new Error("Bu klasör programın ya da Windows'un kendi klasörü; başka bir klasör seçin");
    return yol;
  }
  const kok = await realpath(veriKoku());
  const yol = await realpath(join(kok, ...klasor.split("/")));
  if (yol !== kok && !yol.startsWith(kok.endsWith(sep) ? kok : kok + sep)) throw new Error("Klasör izin verilen kökün dışında");
  return yol;
}
export const klasorHatasi = (e: unknown, klasor: string | null = null): string => {
  const kod = (e as NodeJS.ErrnoException).code;
  if (kod && agPaylasimi(klasor)) {
    return kod === "ENOENT" ? "Ağdaki klasör bulunamadı; bilgisayar açık mı, paylaşım adı doğru mu kontrol edin"
      : `Ağdaki klasöre girilemedi (${kod}); o bilgisayardaki Windows kullanıcı adını ve parolasını yazın`;
  }
  const harf = /^[A-Za-z]:/.exec(klasor ?? "")?.[0].toUpperCase();
  if (kod === "ENOENT" && harf && harf !== "C:" && !existsSync(`${harf}\\`)) {
    return `${harf} sürücüsü sunucu PC'de yok. Ağ sürücüsüyse harf yerine gerçek adresi yazılır: bu sürücüyü gördüğünüz bilgisayarda Komut İstemi'ni açıp net use yazın, ${harf} satırındaki \\\\ ile başlayan adresi buraya yapıştırın`;
  }
  if (kod === "ENOENT" && klasor && tamYol(klasor)) return "Klasör sunucu bilgisayarında bulunamadı. Başka bir bilgisayardaysa paylaşılan adresini yazın (ör. \\\\ofis-pc\\ortak)";
  if (kod === "ENOENT") return "Klasör bulunamadı";
  if (kod === "EACCES" || kod === "EPERM") return "Klasör okunamıyor (Windows izni yok)";
  return kod ? `Klasör okunamadı (${kod})` : (e as Error).message;
};

/** Bulunan dosyaları sıralar, 500 sınırını uygular ve `veri_kaynagi_dosya` tablosunu günceller. Varsa uyarı notu döner. */
export async function dosyalariKaydet(db: Havuz, kaynakId: number, bulunan: Array<{ ad: string; boyut: number; ms: number }>): Promise<string | null> {
  const liste = [...bulunan].sort((a, b) => b.ms - a.ms);
  let not: string | null = null;
  if (liste.length > ENCOK_DOSYA) { not = `Klasörde ${liste.length} dosya var; yalnız en yeni ${ENCOK_DOSYA} dosya gösteriliyor`; liste.length = ENCOK_DOSYA; }
  const p = [kaynakId, liste.map((b) => b.ad), liste.map((b) => b.boyut), liste.map((b) => b.ms)];
  await db.query(`INSERT INTO veri_kaynagi_dosya (kaynak_id, ad, boyut, degisim_ms) SELECT $1, * FROM unnest($2::text[], $3::bigint[], $4::bigint[])
      ON CONFLICT (kaynak_id, ad, boyut, degisim_ms) DO NOTHING`, p);
  await db.query(`UPDATE veri_kaynagi_dosya d SET mevcut = EXISTS (SELECT 1 FROM unnest($2::text[], $3::bigint[], $4::bigint[]) AS b(ad, boyut, ms) WHERE b.ad = d.ad AND b.boyut = d.boyut AND b.ms = d.degisim_ms) WHERE d.kaynak_id = $1`, p);
  return not;
}

/** Klasörü okuyup dosya listesini günceller. Dosyalara dokunmaz (taşımaz, silmez). */
export async function tara(db: Havuz, x: { id: number; hedef: Hedef | null; klasor: string; desen: string; secilen?: string[] | null }): Promise<void> {
  let hata: string | null = null;
  try {
    const klasor = await gercekKlasor(x.klasor);
    const adlar = (await readdir(klasor, { withFileTypes: true }))
      .filter((d) => d.isFile() && !d.name.startsWith("~$") && !d.name.startsWith(".") && dosyaKalibi(x.hedef).test(d.name) && desenUyar(x.desen, d.name) && (!x.secilen || x.secilen.includes(d.name)))
      .map((d) => d.name);
    const bulunan: Array<{ ad: string; boyut: number; ms: number }> = [];
    for (const ad of adlar) {
      const s = await stat(join(klasor, ad)).catch(() => null);
      if (s?.isFile() && Date.now() - s.mtimeMs >= DURULMA_MS) bulunan.push({ ad, boyut: s.size, ms: Math.trunc(s.mtimeMs) });
    }
    hata = await dosyalariKaydet(db, x.id, bulunan);
  } catch (e) { hata = klasorHatasi(e, x.klasor); }
  await db.query("UPDATE veri_kaynagi SET son_tarama = now(), son_hata = $2 WHERE id = $1", [x.id, hata]);
}

/** CSV metni → satırlar (`;`, `,` ya da sekme; tırnaklı alanlar). Türkçe Excel'in Windows-1254 kaydı da okunur. */
export function csvCoz(b: Buffer): string[][] {
  let m: string;
  try { m = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { m = new TextDecoder("windows-1254").decode(b); }
  const ilk = m.slice(0, m.search(/\r?\n/) < 0 ? undefined : m.search(/\r?\n/));
  const ayrac = [";", "\t", ","].map((a) => ({ a, n: ilk.split(a).length })).sort((x, y) => y.n - x.n)[0]!.a;
  const satirlar: string[][] = []; let satir: string[] = [], alan = "", tirnak = false;
  const satirBitir = () => {
    satir.push(alan); alan = "";
    if (satir.some((x) => x !== "")) satirlar.push(satir);
    satir = [];
    if (satirlar.length > ENCOK_CSV_SATIR) throw hata422(`CSV en çok ${ENCOK_CSV_SATIR} satır olabilir`);
  };
  for (let i = 0; i < m.length; i++) {
    const c = m[i]!;
    if (tirnak) { if (c !== '"') alan += c; else if (m[i + 1] === '"') { alan += '"'; i++; } else tirnak = false; }
    else if (c === '"' && alan === "") tirnak = true;
    else if (c === ayrac) { satir.push(alan); alan = ""; }
    else if (c === "\n") satirBitir();
    else if (c !== "\r") alan += c;
  }
  if (alan !== "" || satir.length) satirBitir();
  return satirlar;
}
/** Aktarım ekranları yalnız .xlsx okur: CSV, bütün hücreleri METİN olan bir .xlsx'e çevrilir (baştaki sıfırlar ve TC korunur). */
export async function csvdenXlsx(b: Buffer): Promise<Buffer> {
  const w = new ExcelJS.Workbook(); const s = w.addWorksheet("Veri");
  for (const satir of csvCoz(b)) s.addRow(satir);
  return Buffer.from(await w.xlsx.writeBuffer());
}
/** Metin metin kalır (baştaki sıfır, TC); saat kısmı boş veritabanı tarihi "YYYY-AA-GG" yazılır. */
export async function tabloXlsx(sutunlar: string[], satirlar: unknown[][]): Promise<Buffer> {
  const w = new ExcelJS.Workbook(), s = w.addWorksheet("Veri");
  s.addRow(sutunlar);
  for (const r of satirlar) s.addRow(r.map((v) => (typeof v === "string" ? v.replace(/^(\d{4}-\d\d-\d\d)T00:00:00(\.0+)?$/, "$1") : v)));
  return Buffer.from(await w.xlsx.writeBuffer());
}
