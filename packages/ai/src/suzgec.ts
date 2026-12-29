/**
 * TC ve IBAN süzgeci (Metin'in kararı, 29 Aralık 2026: ad ve ücret modele gider, TC ve IBAN gitmez).
 * Modele giden HER metin ve araç sonucu buradan geçer: önce adı bilinen alanlar atılır, sonra serbest metin içindeki numaralar maskelenir.
 */
export const TC_MASKE = "[TC gizlendi]";
export const IBAN_MASKE = "[IBAN gizlendi]";

const sade = (ad: string): string => ad.toLocaleLowerCase("en").replace(/[_\s.-]/g, "");
/** TC, SGK sicil no ve IBAN taşıyan alan adı mı? */
export const gizliAlan = (ad: string): boolean => /^(tc|tckn|tcno|tckimlik|tckimlikno|kimlikno|sgksicilno)$|iban/.test(sade(ad));

/** 11 hane TC denetim hanelerine uyuyor mu? */
export function tcMi(r: string): boolean {
  const d = [...r].map(Number);
  if (d.length !== 11 || d[0] === 0) return false;
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
  return (((tek * 7 - cift) % 10) + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

export function metinSuz(metin: string): string {
  return metin
    .replace(/TR[\s.-]*\d{2}(?:[\s.-]*\d){22}/gi, IBAN_MASKE)
    // "TR" yazılmadan girilmiş IBAN
    .replace(/(?<!\d)\d{2}(?:[\s.-]?\d{4}){5}[\s.-]?\d{2}(?!\d)/g, IBAN_MASKE)
    // Bitişik 11 hane: denetim hanesi yanlış yazılmış olabilir, yine de gizlenir. Ondalık sayının küsuratı ise yalnız gerçek TC'ye uyuyorsa.
    .replace(/(?<!\d)[1-9]\d{10}(?!\d)/g, (r, yer: number, tum: string) => (/\d\.$/.test(tum.slice(Math.max(0, yer - 2), yer)) && !tcMi(r) ? r : TC_MASKE))
    // Aralıklı yazım ("123 456 789 01"): başka sayı dizileriyle karışmasın diye denetim hanesi aranır.
    .replace(/(?<!\d)[1-9](?:[ .-]?\d){10}(?!\d)/g, (r) => (tcMi(r.replace(/\D/g, "")) ? TC_MASKE : r));
}

const kurusAlani = /_?kurus$/i;
const tlAdi = (k: string): string => `${k.replace(kurusAlani, "") || "tutar"}_tl`;
const kurusIci = (v: unknown): unknown =>
  typeof v === "number" ? (v / 100).toFixed(2)
    : Array.isArray(v) ? v.map(kurusIci)
      : v !== null && typeof v === "object" && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).filter(([k]) => !gizliAlan(k)).map(([k, x]) => [metinSuz(k), kurusIci(x)]))
        : veriSuz(v);
/**
 * Araç sonucunu modele hazırlar: gizli alanlar atılır, metinler maskelenir, `*_kurus` alanları TL metnine çevrilir
 * (`ucret_kurus: 2807600` → `ucret_tl: "28076.00"`) ki model kuruşu TL sanmasın. Boş (null) alanlar yer kaplamasın diye atılır.
 */
export function veriSuz(v: unknown): unknown {
  if (typeof v === "string") return metinSuz(v);
  if (typeof v === "number") return Number.isInteger(v) && tcMi(String(v)) ? TC_MASKE : v;
  if (v === null || typeof v !== "object") return v;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(veriSuz);
  const cikti: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === null || x === undefined) continue;
    // Sayaçlar (ör. "ibanEksik": 3) numara taşımaz, kalır.
    if (gizliAlan(k) && !(typeof x === "number" && /iban/.test(sade(k)))) continue;
    // `fiyatlarKurus: {A: 100}` ya da `[100, 200]`: içindeki tutarlar da çevrilir.
    if (kurusAlani.test(k) && typeof x === "object") { cikti[tlAdi(k)] = kurusIci(x); continue; }
    const kurus = kurusAlani.test(k) && typeof x !== "object" && x !== "" ? Number(x) : NaN;
    if (Number.isFinite(kurus)) cikti[tlAdi(k)] = (kurus / 100).toFixed(2);
    else cikti[metinSuz(k)] = veriSuz(x);
  }
  return cikti;
}
