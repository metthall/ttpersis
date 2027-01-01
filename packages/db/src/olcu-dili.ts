/**
 * Ölçü dili: Excel/DAX benzeri, Türkçe fonksiyonlu formüller → güvenli PostgreSQL ifadesi.
 *   TOPLAM_EĞER([izin.gun]; [izin.tur] = "RAPOR") · BÖL(TOPLAM([bordro.maliyet]); TEKİL([bordro.kisi]); 0) · KÜMÜLATİF(TOPLAM([bordro.net]))
 * - Parametre ayırıcı ";" (ondalık "," ya da "."). Metinler "..." (içinde "" = tırnak). Alanlar [tablo.alan], kayıtlı ölçüler [Ölçü adı].
 * - İki düzey: satır (toplama içi) ve toplam (ölçü). Toplam düzeyinde çıplak ölçü alanı varsayılan toplamasını alır.
 * - Kullanıcı fonksiyonları gövdeleri parametre yerine konarak açılır (kendini çağıramaz).
 * - Çıktıda kullanıcıdan gelen metin yoktur: metinler parametre, sayılar doğrulanmış sabit, alan SQL'i modelden.
 * Saf modül: arayüz (editör: tamamlama, imza, hata yeri) ve sunucu aynı kodu kullanır.
 */
import { KIDEM_TAVANI, PARAMETRE_SETLERI } from "@bordro/motor";
import { OlcuHatasi } from "./model-hata.js";

// ---------- Sözcükler ----------
export type SozcukTuru = "sayi" | "metin" | "alan" | "ad" | "op" | "sol" | "sag" | "ayrac";
export interface Sozcuk { tur: SozcukTuru; deger: string; bas: number; son: number }

const AD_BAS = /[A-Za-zÇĞİÖŞÜçğıöşü_]/;
const AD_IC = /[A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]/;

export function sozcukle(metin: string): Sozcuk[] {
  const s: Sozcuk[] = [];
  let i = 0;
  while (i < metin.length) {
    const c = metin[i]!;
    if (/\s/.test(c)) { i++; continue; }
    const bas = i;
    if (c === "/" && metin[i + 1] === "/") { while (i < metin.length && metin[i] !== "\n") i++; continue; }
    if (/\d/.test(c)) {
      while (/\d/.test(metin[i] ?? "")) i++;
      if ((metin[i] === "." || metin[i] === ",") && /\d/.test(metin[i + 1] ?? "")) { i++; while (/\d/.test(metin[i] ?? "")) i++; }
      s.push({ tur: "sayi", deger: metin.slice(bas, i).replace(",", "."), bas, son: i });
    } else if (c === '"') {
      let d = "";
      i++;
      for (;;) {
        if (i >= metin.length) throw new OlcuHatasi("Metin kapanmamış: \" eksik.", bas, i);
        if (metin[i] === '"') { if (metin[i + 1] === '"') { d += '"'; i += 2; continue; } i++; break; }
        d += metin[i++];
      }
      s.push({ tur: "metin", deger: d, bas, son: i });
    } else if (c === "[") {
      const k = metin.indexOf("]", i);
      if (k < 0) throw new OlcuHatasi("Alan adı kapanmamış: ] eksik.", bas, metin.length);
      s.push({ tur: "alan", deger: metin.slice(i + 1, k).trim(), bas, son: k + 1 });
      i = k + 1;
    } else if (AD_BAS.test(c)) {
      while (AD_IC.test(metin[i] ?? "")) i++;
      s.push({ tur: "ad", deger: metin.slice(bas, i), bas, son: i });
    } else if (c === "(") { s.push({ tur: "sol", deger: c, bas, son: ++i }); }
    else if (c === ")") { s.push({ tur: "sag", deger: c, bas, son: ++i }); }
    else if (c === ";") { s.push({ tur: "ayrac", deger: c, bas, son: ++i }); }
    else if (c === ",") throw new OlcuHatasi("Parametreleri ; ile ayırın (virgül ondalık içindir).", bas);
    else {
      const iki = metin.slice(i, i + 2);
      if (["<=", ">=", "<>", "!="].includes(iki)) { s.push({ tur: "op", deger: iki === "!=" ? "<>" : iki, bas, son: i += 2 }); }
      else if ("+-*/=<>".includes(c)) { s.push({ tur: "op", deger: c, bas, son: ++i }); }
      else throw new OlcuHatasi(`İzin verilmeyen karakter: ${c}`, bas);
    }
  }
  return s;
}

// ---------- Ağaç ----------
export type Dugum =
  | { t: "sayi"; v: string; bas: number; son: number }
  | { t: "metin"; v: string; bas: number; son: number }
  | { t: "alan"; ad: string; bas: number; son: number }
  | { t: "ad"; ad: string; bas: number; son: number }
  | { t: "cagri"; ad: string; arg: Dugum[]; bas: number; son: number }
  | { t: "ikili"; op: string; sol: Dugum; sag: Dugum; bas: number; son: number }
  | { t: "tekli"; op: "-"; x: Dugum; bas: number; son: number };

const ONCELIK: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "+": 2, "-": 2, "*": 3, "/": 3 };
export const buyukHarf = (ad: string) => ad.toLocaleUpperCase("tr");

export function cozumle(metin: string): Dugum {
  const s = sozcukle(metin);
  if (!s.length) throw new OlcuHatasi("İfade boş.", 0, 0);
  let i = 0;
  const bak = () => s[i];
  const sonYer = () => s[s.length - 1]!.son;
  const ifade = (enAz: number): Dugum => {
    let sol = birim();
    for (;;) {
      const o = bak();
      if (!o || o.tur !== "op" || ONCELIK[o.deger]! < enAz) return sol;
      i++;
      const sag = ifade(ONCELIK[o.deger]! + 1);
      sol = { t: "ikili", op: o.deger, sol, sag, bas: sol.bas, son: sag.son };
    }
  };
  const birim = (): Dugum => {
    const k = s[i++];
    if (!k) throw new OlcuHatasi("İfade yarım kaldı.", sonYer(), sonYer() + 1);
    switch (k.tur) {
      case "sayi": return { t: "sayi", v: k.deger, bas: k.bas, son: k.son };
      case "metin": return { t: "metin", v: k.deger, bas: k.bas, son: k.son };
      case "alan": return { t: "alan", ad: k.deger, bas: k.bas, son: k.son };
      case "op":
        if (k.deger === "-") { const x = ifade(4); return { t: "tekli", op: "-", x, bas: k.bas, son: x.son }; }
        if (k.deger === "+") return ifade(4);
        throw new OlcuHatasi(`Beklenmeyen işlem: ${k.deger}`, k.bas, k.son);
      case "sol": {
        const x = ifade(1);
        const kapa = s[i++];
        if (kapa?.tur !== "sag") throw new OlcuHatasi("Parantez kapanmamış: ) eksik.", k.bas, kapa?.son ?? sonYer());
        return { ...x, bas: k.bas, son: kapa.son };
      }
      case "ad": {
        if (bak()?.tur !== "sol") return { t: "ad", ad: k.deger, bas: k.bas, son: k.son };
        i++;
        const arg: Dugum[] = [];
        if (bak()?.tur === "sag") { i++; return { t: "cagri", ad: buyukHarf(k.deger), arg, bas: k.bas, son: s[i - 1]!.son }; }
        for (;;) {
          arg.push(ifade(1));
          const n = s[i++];
          if (n?.tur === "ayrac") continue;
          if (n?.tur === "sag") return { t: "cagri", ad: buyukHarf(k.deger), arg, bas: k.bas, son: n.son };
          throw new OlcuHatasi(`${k.deger}( parantezi kapanmamış ya da ; eksik.`, n?.bas ?? k.bas, n?.son ?? sonYer());
        }
      }
      case "sag": throw new OlcuHatasi("Fazla ) var: parantezler dengesiz.", k.bas, k.son);
      case "ayrac": throw new OlcuHatasi("Beklenmeyen ; (parametre ayırıcı yalnız fonksiyon içinde).", k.bas, k.son);
    }
  };
  const kok = ifade(1);
  const fazla = s[i];
  if (fazla) {
    if (fazla.tur === "sag") throw new OlcuHatasi("Fazla ) var: parantezler dengesiz.", fazla.bas, fazla.son);
    throw new OlcuHatasi(`Beklenmeyen: ${fazla.deger}`, fazla.bas, fazla.son);
  }
  return kok;
}

// ---------- Ortam ----------
export interface OrtamAlani { id: string; ad: string; tur: "boyut" | "olcu"; sql: string; toplama?: string }
export interface KayitliOlcuTanimi { ad: string; kaynak: string | null; ifade: string }
export interface KullaniciFonksiyonu { ad: string; parametreler: string[]; ifade: string }
export interface OlcuOrtami {
  kaynak: string;
  /** Kaynakta kullanılabilir alan (id ile). */
  alan: (id: string) => OrtamAlani | undefined;
  olculer?: KayitliOlcuTanimi[];
  fonksiyonlar?: KullaniciFonksiyonu[];
  /** Pencere fonksiyonları için: zaman boyutunun SQL'i ve diğer boyutlar. Yoksa yalnız doğrulama yapılır. */
  pencere?: { zaman: string | null; diger: string[]; /** Satırlar'daki boyut alanları: ölçüde doğrudan kullanılabilir. */ boyutlar?: string[] };
  /** Parametre adı öneki (aynı sorguda birden çok ölçü için). */
  onek?: string;
}
export interface DerlenmisOlcu { sql: string; parametreler: Record<string, string>; pencereli: boolean; /** Kullanılan model alanları (birleştirme için). */ alanlar: string[] }

type Duzey = "satir" | "toplam";
interface Baglam {
  o: OlcuOrtami;
  duzey: Duzey;
  parametreler: Record<string, string>;
  sayac: { n: number };
  /** Açılmakta olan ölçü / fonksiyon adları (döngü koruması). */
  yigin: string[];
  /** Kullanıcı fonksiyonu gövdesinde parametre adı → argüman düğümü. */
  yerel: Map<string, Dugum>;
  pencereli: { var: boolean };
  pencereIci: boolean;
  kullanilan: Set<string>;
}

// ---------- Fonksiyon kataloğu ----------
export type FonksiyonGrubu = "Toplama" | "Koşullu toplama" | "Mantık" | "Matematik" | "Pay ve sıra" | "Zaman" | "Tarih" | "Metin" | "Bordro";
export interface FonksiyonTanimi {
  ad: string;
  grup: FonksiyonGrubu;
  /** Parametre adları; "?" ile biten isteğe bağlı, "..." ile biten tekrarlanabilir. */
  parametreler: string[];
  aciklama: string;
  ornek: string;
  /** toplama: argümanlar satır düzeyinde; pencere: argüman toplam düzeyinde; skaler: bulunduğu düzeyde. */
  tur: "toplama" | "pencere" | "skaler";
  /** Sabit sayı olması gereken argüman sıraları. */
  sabit?: number[];
  derle: (a: string[], b: Baglam) => string;
}

const zaman = (b: Baglam) => {
  if (!b.o.pencere) return "1";
  if (!b.o.pencere.zaman) throw new OlcuHatasi("Zaman fonksiyonu için Satırlar'da bir dönem, yıl, ay ya da tarih alanı olmalı.");
  return b.o.pencere.zaman;
};
const bolum = (b: Baglam, ek: string[] = []) => {
  const p = [...(b.o.pencere?.diger ?? []), ...ek];
  return p.length ? `PARTITION BY ${p.join(", ")} ` : "";
};
/** Pay/sıra: Satırlar'da zamanla birlikte başka boyut da varsa her dönem kendi içinde, yoksa tüm sonuç üzerinden. */
const zamanBolumu = (b: Baglam) => (b.o.pencere?.zaman && b.o.pencere.diger.length ? `PARTITION BY ${b.o.pencere.zaman} ` : "");
const ayBilgisi = (t: string) => `(CAST(substr(${t}, 1, 4) AS INTEGER) * 12 + CAST(substr(${t}, 6, 2) AS INTEGER))`;
const ayFarki = (a: string, c: string) => `(${ayBilgisi(c)} - ${ayBilgisi(a)} - (CASE WHEN CAST(substr(${c}, 9, 2) AS INTEGER) < CAST(substr(${a}, 9, 2) AS INTEGER) THEN 1 ELSE 0 END))`;
const bugun = "to_char(current_date, 'YYYY-MM-DD')";
const parametreCase = (t: string, liste: ReadonlyArray<readonly [string, string]>) =>
  `(CASE ${[...liste].sort((x, y) => y[0].localeCompare(x[0])).map(([b, v]) => `WHEN substr(${t}, 1, 7) >= '${b}' THEN ${v}`).join(" ")} END)`;
const AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

const f = (ad: string, grup: FonksiyonGrubu, tur: FonksiyonTanimi["tur"], parametreler: string[], aciklama: string, ornek: string,
  derle: FonksiyonTanimi["derle"], sabit?: number[]): FonksiyonTanimi => ({ ad, grup, tur, parametreler, aciklama, ornek, derle, sabit });

const toplamaF = (ad: string, sql: (x: string) => string, aciklama: string, ornek: string) =>
  f(ad, "Toplama", "toplama", ["alan"], aciklama, ornek, ([x]) => sql(x!));
const kosulluF = (ad: string, sql: (x: string) => string, aciklama: string, ornek: string) =>
  f(ad, "Koşullu toplama", "toplama", ["alan", "koşul"], aciklama, ornek, ([x, k]) => sql(`CASE WHEN (${k}) THEN ${x} END`));

export const FONKSIYONLAR: FonksiyonTanimi[] = [
  // Toplama (8)
  toplamaF("TOPLAM", (x) => `COALESCE(sum(${x}), 0)`, "Değerlerin toplamı.", "TOPLAM([bordro.net])"),
  toplamaF("ORTALAMA", (x) => `avg(${x})`, "Aritmetik ortalama (boşlar sayılmaz).", "ORTALAMA([bordro.brut])"),
  toplamaF("SAY", (x) => `count(${x})`, "Boş olmayan değer sayısı.", "SAY([izin.kayit])"),
  toplamaF("TEKİL", (x) => `count(DISTINCT ${x})`, "Farklı değer sayısı.", "TEKİL([bordro.kisi])"),
  toplamaF("EN_AZ", (x) => `min(${x})`, "En küçük değer.", "EN_AZ([bordro.net])"),
  toplamaF("EN_ÇOK", (x) => `max(${x})`, "En büyük değer.", "EN_ÇOK([bordro.net])"),
  toplamaF("MEDYAN", (x) => `CAST(percentile_cont(0.5) WITHIN GROUP (ORDER BY ${x}) AS NUMERIC)`, "Ortanca değer.", "MEDYAN([bordro.net])"),
  toplamaF("STD_SAPMA", (x) => `sqrt(GREATEST(avg((${x}) * (${x})) - avg(${x}) * avg(${x}), 0))`, "Standart sapma (anakütle).", "STD_SAPMA([bordro.net])"),
  // Koşullu toplama (6)
  kosulluF("TOPLAM_EĞER", (x) => `COALESCE(sum(${x}), 0)`, "Koşulu sağlayan satırların toplamı.", 'TOPLAM_EĞER([izin.gun]; [izin.tur] = "RAPOR")'),
  kosulluF("ORTALAMA_EĞER", (x) => `avg(${x})`, "Koşulu sağlayanların ortalaması.", "ORTALAMA_EĞER([bordro.net]; [bordro.primGunu] = 30)"),
  f("SAY_EĞER", "Koşullu toplama", "toplama", ["koşul"], "Koşulu sağlayan satır sayısı.", 'SAY_EĞER([izin.tur] = "YILLIK")',
    ([k]) => `count(CASE WHEN (${k}) THEN 1 END)`),
  kosulluF("TEKİL_EĞER", (x) => `count(DISTINCT ${x})`, "Koşulu sağlayanlarda farklı değer sayısı.", 'TEKİL_EĞER([izin.kisi]; [izin.tur] = "RAPOR")'),
  kosulluF("EN_AZ_EĞER", (x) => `min(${x})`, "Koşulu sağlayanlarda en küçük.", "EN_AZ_EĞER([bordro.net]; [bordro.primGunu] = 30)"),
  kosulluF("EN_ÇOK_EĞER", (x) => `max(${x})`, "Koşulu sağlayanlarda en büyük.", 'EN_ÇOK_EĞER([bordro.brut]; [personel.departman] = "Satış")'),
  // Mantık (7)
  f("EĞER", "Mantık", "skaler", ["koşul", "doğruysa", "yanlışsa?"], "Koşul doğruysa ikinci, değilse üçüncü değer (yoksa boş).",
    "EĞER(TOPLAM([bordro.net]) > 1000000; 1; 0)", ([k, a, c]) => `(CASE WHEN (${k}) THEN ${a} ELSE ${c ?? "NULL"} END)`),
  f("ÇOKLU_EĞER", "Mantık", "skaler", ["koşul", "değer", "..."], "Sırayla koşul; değer çiftleri, sonda tek kalan varsayılan.",
    'ÇOKLU_EĞER(ORTALAMA([bordro.net]) < 30000; "Düşük"; ORTALAMA([bordro.net]) < 60000; "Orta"; "Yüksek")', (a) => {
      if (a.length < 2) throw new OlcuHatasi("ÇOKLU_EĞER en az bir koşul; değer çifti ister.");
      const parca: string[] = [];
      for (let i = 0; i + 1 < a.length; i += 2) parca.push(`WHEN (${a[i]}) THEN ${a[i + 1]}`);
      return `(CASE ${parca.join(" ")}${a.length % 2 ? ` ELSE ${a[a.length - 1]}` : ""} END)`;
    }),
  f("VE", "Mantık", "skaler", ["koşul", "..."], "Tüm koşullar doğruysa doğru.", "SAY_EĞER(VE([bordro.ay] >= 1; [bordro.ay] <= 6))", (a) => `(${a.map((x) => `(${x})`).join(" AND ")})`),
  f("VEYA", "Mantık", "skaler", ["koşul", "..."], "Koşullardan biri doğruysa doğru.", 'TOPLAM_EĞER([izin.gun]; VEYA([izin.tur] = "RAPOR"; [izin.tur] = "ÜCRETSİZ"))', (a) => `(${a.map((x) => `(${x})`).join(" OR ")})`),
  f("DEĞİL", "Mantık", "skaler", ["koşul"], "Koşulun tersi.", 'SAY_EĞER(DEĞİL([izin.tur] = "YILLIK"))', ([k]) => `(NOT (${k}))`),
  f("BOŞSA", "Mantık", "skaler", ["değer", "yerine"], "Değer boşsa ikinci değer.", "BOŞSA(TOPLAM([bordro.tesvik]); 0)", ([x, y]) => `COALESCE(${x}, ${y})`),
  f("BOŞ_MU", "Mantık", "skaler", ["değer"], "Değer boşsa doğru.", "SAY_EĞER(BOŞ_MU([personel.cikis]))", ([x]) => `((${x}) IS NULL OR CAST(${x} AS TEXT) = '')`),
  // Matematik (12)
  f("YUVARLA", "Matematik", "skaler", ["sayı", "basamak?"], "Belirtilen ondalık basamağa yuvarlar.", "YUVARLA(ORTALAMA([bordro.net]); 2)", ([x, n]) => `round(CAST(${x} AS NUMERIC), ${n ?? 0})`, [1]),
  f("YUKARI_YUVARLA", "Matematik", "skaler", ["sayı"], "Üstteki tam sayıya.", "YUKARI_YUVARLA(TOPLAM([izin.gun]) / 5)", ([x]) => `ceil(${x})`),
  f("AŞAĞI_YUVARLA", "Matematik", "skaler", ["sayı"], "Alttaki tam sayıya.", "AŞAĞI_YUVARLA(ORTALAMA([bordro.net]))", ([x]) => `floor(${x})`),
  f("MUTLAK", "Matematik", "skaler", ["sayı"], "Mutlak değer.", "MUTLAK(DEĞİŞİM(TOPLAM([bordro.net])))", ([x]) => `abs(${x})`),
  f("BÖL", "Matematik", "skaler", ["bölünen", "bölen", "sıfırsa?"], "Güvenli bölme: bölen sıfır ya da boşsa üçüncü değer.",
    "BÖL(TOPLAM([bordro.maliyet]); TEKİL([bordro.kisi]); 0)", ([a, c, v]) => `(CASE WHEN (${c}) IS NULL OR (${c}) = 0 THEN ${v ?? "NULL"} ELSE (${a}) * 1.0 / (${c}) END)`),
  f("MOD", "Matematik", "skaler", ["bölünen", "bölen"], "Bölümden kalan.", "SAY_EĞER(MOD([bordro.ay]; 3) = 0)", ([a, c]) => `mod(CAST(${a} AS NUMERIC), CAST(${c} AS NUMERIC))`),
  f("ÜS", "Matematik", "skaler", ["taban", "üs"], "Üs alma.", "ÜS(1,1; 2)", ([a, c]) => `power(CAST(${a} AS NUMERIC), CAST(${c} AS NUMERIC))`),
  f("KAREKÖK", "Matematik", "skaler", ["sayı"], "Karekök.", "KAREKÖK(TOPLAM([bordro.net]))", ([x]) => `sqrt(CAST(${x} AS NUMERIC))`),
  f("EN_BÜYÜK", "Matematik", "skaler", ["değer", "değer", "..."], "Değerlerin en büyüğü (satır içinde).", "EN_BÜYÜK(TOPLAM([bordro.net]); 0)", (a) => `GREATEST(${a.join(", ")})`),
  f("EN_KÜÇÜK", "Matematik", "skaler", ["değer", "değer", "..."], "Değerlerin en küçüğü (satır içinde).", "EN_KÜÇÜK(TOPLAM([bordro.net]); 50000)", (a) => `LEAST(${a.join(", ")})`),
  f("SINIRLA", "Matematik", "skaler", ["sayı", "alt", "üst"], "Sayıyı alt ve üst sınır arasına çeker.", "SINIRLA(TOPLAM([izin.gun]); 0; 14)", ([x, a, u]) => `GREATEST(${a}, LEAST(${u}, ${x}))`),
  f("İŞARET", "Matematik", "skaler", ["sayı"], "Pozitifse 1, negatifse −1, sıfırsa 0.", "İŞARET(DEĞİŞİM(TOPLAM([bordro.net])))", ([x]) => `sign(CAST(${x} AS NUMERIC))`),
  // Pay ve sıra (6)
  f("PAY", "Pay ve sıra", "pencere", ["ölçü"], "Satırın toplam içindeki yüzdesi (Satırlar'da dönemle başka boyut da varsa her dönem kendi içinde).",
    "PAY(TOPLAM([bordro.maliyet]))", ([x], b) => `((${x}) * 100.0 / NULLIF(sum(${x}) OVER (${zamanBolumu(b)}), 0))`),
  f("SIRA", "Pay ve sıra", "pencere", ["ölçü"], "Büyükten küçüğe sıra (dönem varsa dönem içinde).", "SIRA(TOPLAM([bordro.maliyet]))",
    ([x], b) => `rank() OVER (${zamanBolumu(b)}ORDER BY ${x} DESC)`),
  f("YÜZDELİK", "Pay ve sıra", "pencere", ["ölçü"], "Yüzdelik dilim (0–100).", "YÜZDELİK(ORTALAMA([bordro.net]))",
    ([x], b) => `round(CAST(percent_rank() OVER (${zamanBolumu(b)}ORDER BY ${x}) * 100 AS NUMERIC), 2)`),
  f("FARK", "Pay ve sıra", "skaler", ["a", "b"], "a − b.", "FARK(TOPLAM([finans.tutar]); TOPLAM([finans.odenen]))", ([a, c]) => `((${a}) - (${c}))`),
  f("ORAN", "Pay ve sıra", "skaler", ["a", "b"], "a / b (bölen sıfırsa boş).", "ORAN(TOPLAM([bordro.net]); TOPLAM([bordro.brut]))", ([a, c]) => `((${a}) * 1.0 / NULLIF(${c}, 0))`),
  f("YÜZDE", "Pay ve sıra", "skaler", ["a", "b"], "a'nın b içindeki yüzdesi.", "YÜZDE(TOPLAM([bordro.tesvik]); TOPLAM([bordro.isverenSgk]))", ([a, c]) => `((${a}) * 100.0 / NULLIF(${c}, 0))`),
  // Zaman (9) — Satırlar'daki zaman alanına göre sıralanır, diğer boyutlar ayrı seri sayılır.
  f("KÜMÜLATİF", "Zaman", "pencere", ["ölçü"], "Başlangıçtan bu satıra birikimli toplam.", "KÜMÜLATİF(TOPLAM([bordro.maliyet]))",
    ([x], b) => `sum(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)} ROWS UNBOUNDED PRECEDING)`),
  f("YIL_BAŞINDAN", "Zaman", "pencere", ["ölçü"], "Aynı yılın başından bu satıra birikimli toplam.", "YIL_BAŞINDAN(TOPLAM([bordro.net]))",
    ([x], b) => { const z = zaman(b); return `sum(${x}) OVER (${bolum(b, [`substr(${z}, 1, 4)`])}ORDER BY ${z} ROWS UNBOUNDED PRECEDING)`; }),
  f("ÖNCEKİ", "Zaman", "pencere", ["ölçü", "adım?"], "Önceki satırın değeri (adım kadar geri).", "ÖNCEKİ(TOPLAM([bordro.net]))",
    ([x, n], b) => `lag(${x}, ${n ?? 1}) OVER (${bolum(b)}ORDER BY ${zaman(b)})`, [1]),
  f("SONRAKİ", "Zaman", "pencere", ["ölçü", "adım?"], "Sonraki satırın değeri.", "SONRAKİ(TOPLAM([bordro.net]))",
    ([x, n], b) => `lead(${x}, ${n ?? 1}) OVER (${bolum(b)}ORDER BY ${zaman(b)})`, [1]),
  f("DEĞİŞİM", "Zaman", "pencere", ["ölçü"], "Önceki satıra göre fark.", "DEĞİŞİM(TOPLAM([bordro.net]))",
    ([x], b) => `((${x}) - lag(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)}))`),
  f("DEĞİŞİM_%", "Zaman", "pencere", ["ölçü"], "Önceki satıra göre yüzde değişim.", "DEĞİŞİM_%(TOPLAM([bordro.maliyet]))",
    ([x], b) => { const l = `lag(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)})`; return `(((${x}) - ${l}) * 100.0 / NULLIF(${l}, 0))`; }),
  f("HAREKETLİ_ORTALAMA", "Zaman", "pencere", ["ölçü", "satır sayısı"], "Son n satırın ortalaması.", "HAREKETLİ_ORTALAMA(TOPLAM([bordro.net]); 3)",
    ([x, n], b) => `avg(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)} ROWS BETWEEN ${Math.max(0, Number(n) - 1)} PRECEDING AND CURRENT ROW)`, [1]),
  f("İLK", "Zaman", "pencere", ["ölçü"], "Serinin ilk değeri.", "TOPLAM([bordro.net]) - İLK(TOPLAM([bordro.net]))",
    ([x], b) => `first_value(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)} ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)`),
  f("SON", "Zaman", "pencere", ["ölçü"], "Serinin son değeri.", "SON(TOPLAM([bordro.net]))",
    ([x], b) => `last_value(${x}) OVER (${bolum(b)}ORDER BY ${zaman(b)} ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)`),
  // Tarih (10) — tarih "YYYY-AA-GG" ya da dönem "YYYY-AA" metni
  f("YIL", "Tarih", "skaler", ["tarih"], "Yıl.", "YIL([personel.iseGiris])", ([t]) => `CAST(substr(${t}, 1, 4) AS INTEGER)`),
  f("AY", "Tarih", "skaler", ["tarih"], "Ay (1–12).", "AY([izin.baslangic])", ([t]) => `CAST(substr(${t}, 6, 2) AS INTEGER)`),
  f("GÜN", "Tarih", "skaler", ["tarih"], "Ayın günü.", "GÜN([finans.vade])", ([t]) => `CAST(substr(${t}, 9, 2) AS INTEGER)`),
  f("AY_ADI", "Tarih", "skaler", ["tarih"], "Ayın Türkçe adı.", "AY_ADI([izin.baslangic])",
    ([t]) => `(CASE CAST(substr(${t}, 6, 2) AS INTEGER) ${AY_ADLARI.map((a, i) => `WHEN ${i + 1} THEN '${a}'`).join(" ")} END)`),
  f("HAFTANIN_GÜNÜ", "Tarih", "skaler", ["tarih"], "1 = Pazartesi … 7 = Pazar.", "HAFTANIN_GÜNÜ([izin.baslangic])",
    ([t]) => `CAST(EXTRACT(ISODOW FROM CAST(${t} AS DATE)) AS INTEGER)`),
  f("GÜN_FARKI", "Tarih", "skaler", ["başlangıç", "bitiş"], "İki tarih arasındaki gün.", "ORTALAMA(GÜN_FARKI([personel.iseGiris]; BUGÜN()))",
    ([a, c]) => `(CAST(${c} AS DATE) - CAST(${a} AS DATE))`),
  f("AY_FARKI", "Tarih", "skaler", ["başlangıç", "bitiş"], "Tamamlanan ay sayısı.", "ORTALAMA(AY_FARKI([personel.iseGiris]; BUGÜN()))", ([a, c]) => ayFarki(a!, c!)),
  f("YIL_FARKI", "Tarih", "skaler", ["başlangıç", "bitiş"], "Tamamlanan yıl sayısı.", "ORTALAMA(YIL_FARKI([personel.dogumTarihi]; BUGÜN()))", ([a, c]) => `(${ayFarki(a!, c!)} / 12)`),
  f("AY_SONU", "Tarih", "skaler", ["tarih"], "Ayın son günü.", "AY_SONU([izin.baslangic])", ([t]) => `to_char(date_trunc('month', CAST(${t} AS DATE)) + INTERVAL '1 month' - INTERVAL '1 day', 'YYYY-MM-DD')`),
  f("BUGÜN", "Tarih", "skaler", [], "Bugünün tarihi.", "SAY_EĞER(GÜN_FARKI(BUGÜN(); [finans.vade]) <= 7)", () => bugun),
  // Metin (8)
  f("BİRLEŞTİR", "Metin", "skaler", ["metin", "metin", "..."], "Metinleri yan yana ekler.", 'BİRLEŞTİR([personel.departman]; " / "; [personel.gorev])',
    (a) => `(${a.map((x) => `COALESCE(CAST(${x} AS TEXT), '')`).join(" || ")})`),
  f("BÜYÜK_HARF", "Metin", "skaler", ["metin"], "Büyük harf (Türkçe i/ı için tam değil).", "BÜYÜK_HARF([personel.gorev])", ([x]) => `upper(CAST(${x} AS TEXT))`),
  f("KÜÇÜK_HARF", "Metin", "skaler", ["metin"], "Küçük harf (Türkçe İ/I için tam değil).", "KÜÇÜK_HARF([personel.gorev])", ([x]) => `lower(CAST(${x} AS TEXT))`),
  f("SOL", "Metin", "skaler", ["metin", "karakter"], "Soldan n karakter.", "SOL([bordro.donem]; 4)", ([x, n]) => `left(CAST(${x} AS TEXT), CAST(${n} AS INTEGER))`),
  f("SAĞ", "Metin", "skaler", ["metin", "karakter"], "Sağdan n karakter.", "SAĞ([bordro.donem]; 2)", ([x, n]) => `right(CAST(${x} AS TEXT), CAST(${n} AS INTEGER))`),
  f("UZUNLUK", "Metin", "skaler", ["metin"], "Karakter sayısı.", "UZUNLUK([personel.adSoyad])", ([x]) => `length(CAST(${x} AS TEXT))`),
  f("İÇERİR", "Metin", "skaler", ["metin", "aranan"], "Metin aranan parçayı içeriyorsa doğru.", 'İÇERİR([personel.gorev]; "Müdür")', ([x, a]) => `(strpos(CAST(${x} AS TEXT), CAST(${a} AS TEXT)) > 0)`),
  f("DEĞİŞTİR", "Metin", "skaler", ["metin", "eski", "yeni"], "Parçayı değiştirir.", 'DEĞİŞTİR([personel.departman]; "Satış"; "Satış Ekibi")', ([x, e, y]) => `replace(CAST(${x} AS TEXT), CAST(${e} AS TEXT), CAST(${y} AS TEXT))`),
  // Bordro (7) — yasal tutarlar motorun parametrelerinden (kaynak: packages/motor/src/parametreler.ts)
  f("KIDEM_YILI", "Bordro", "skaler", ["işe giriş", "tarih?"], "Tamamlanan hizmet yılı (tarih verilmezse bugün).", "ORTALAMA(KIDEM_YILI([personel.iseGiris]))",
    ([a, c]) => `(${ayFarki(a!, c ?? bugun)} / 12)`),
  f("YAŞ", "Bordro", "skaler", ["doğum tarihi", "tarih?"], "Yaş (tarih verilmezse bugün).", "ORTALAMA(YAŞ([personel.dogumTarihi]))",
    ([a, c]) => `(${ayFarki(a!, c ?? bugun)} / 12)`),
  f("TL", "Bordro", "skaler", ["kuruş"], "Kuruşu TL'ye çevirir.", "TL(100000)", ([x]) => `((${x}) / 100.0)`),
  f("ASGARİ_ÜCRET", "Bordro", "skaler", ["dönem"], "O dönemin asgari brüt ücreti (motor parametresi).", "ORTALAMA([bordro.brut] / ASGARİ_ÜCRET([bordro.donem]))",
    ([t]) => parametreCase(t!, PARAMETRE_SETLERI.map((p) => [p.baslangic, p.asgariBrut.toString()] as const))),
  f("SGK_TABANI", "Bordro", "skaler", ["dönem"], "O dönemin SGK prime esas kazanç alt sınırı.", "SGK_TABANI([bordro.donem])",
    ([t]) => parametreCase(t!, PARAMETRE_SETLERI.map((p) => [p.baslangic, p.sgkTaban.toString()] as const))),
  f("SGK_TAVANI", "Bordro", "skaler", ["dönem"], "O dönemin SGK prime esas kazanç üst sınırı.", 'SAY_EĞER([bordro.brut] > SGK_TAVANI([bordro.donem]))',
    ([t]) => parametreCase(t!, PARAMETRE_SETLERI.map((p) => [p.baslangic, p.sgkTavan.toString()] as const))),
  f("KIDEM_TAVANI", "Bordro", "skaler", ["dönem"], "O dönemin kıdem tazminatı tavanı.", "KIDEM_TAVANI([bordro.donem])",
    ([t]) => parametreCase(t!, KIDEM_TAVANI.map(([b, v]) => [b, v?.toString() ?? "NULL"] as const))),
];

const FONKSIYON = new Map(FONKSIYONLAR.map((x) => [x.ad, x]));
export const fonksiyonBul = (ad: string) => FONKSIYON.get(buyukHarf(ad));
export const FONKSIYON_GRUPLARI: FonksiyonGrubu[] = ["Toplama", "Koşullu toplama", "Mantık", "Matematik", "Pay ve sıra", "Zaman", "Tarih", "Metin", "Bordro"];

/** "TOPLAM_EĞER(alan; koşul)" biçiminde imza. */
export const imzaMetni = (ad: string, parametreler: string[]) => `${ad}(${parametreler.join("; ")})`;

function argSayisi(t: { ad: string; parametreler: string[] }, n: number, d: Dugum) {
  const zorunlu = t.parametreler.filter((p) => !p.endsWith("?") && p !== "...").length;
  const sinirsiz = t.parametreler.includes("...");
  const enCok = sinirsiz ? Infinity : t.parametreler.length;
  if (n < zorunlu || n > enCok) {
    const beklenen = sinirsiz ? `en az ${zorunlu}` : zorunlu === enCok ? String(zorunlu) : `${zorunlu}–${enCok}`;
    throw new OlcuHatasi(`${t.ad} ${beklenen} parametre alır (${n} verildi): ${imzaMetni(t.ad, t.parametreler)}`, d.bas, d.son);
  }
}

// ---------- Derleyici ----------
function derle(d: Dugum, b: Baglam): string {
  switch (d.t) {
    case "sayi": return d.v;
    case "metin": {
      const ad = `${b.o.onek ?? "m"}${b.sayac.n++}`;
      b.parametreler[ad] = d.v;
      return `CAST(:${ad} AS TEXT)`;
    }
    case "tekli": return `(-${derle(d.x, b)})`;
    case "ikili": {
      // Bölme: sıfıra bölme hata vermez, boş döner (Excel'deki #DIV/0 yerine boş hücre).
      if (d.op === "/") return `(${derle(d.sol, b)} * 1.0 / NULLIF(${derle(d.sag, b)}, 0))`;
      return `(${derle(d.sol, b)} ${d.op} ${derle(d.sag, b)})`;
    }
    case "ad": {
      const y = b.yerel.get(d.ad) ?? b.yerel.get(buyukHarf(d.ad));
      if (y) return derle(y, { ...b, yerel: new Map() });
      if (fonksiyonBul(d.ad)) throw new OlcuHatasi(`${buyukHarf(d.ad)} bir fonksiyon: parantezle çağırın, ör. ${buyukHarf(d.ad)}(...)`, d.bas, d.son);
      throw new OlcuHatasi(`Bilinmeyen ad: ${d.ad}. Alanları [köşeli parantez] içinde yazın.`, d.bas, d.son);
    }
    case "alan": {
      const a = b.o.alan(d.ad);
      if (a) {
        b.kullanilan.add(a.id);
        if (b.duzey === "satir") return a.sql;
        if (a.tur === "boyut") {
          // Satırlar'daki boyut gruplamanın parçasıdır: ölçüde doğrudan kullanılabilir (ör. ASGARİ_ÜCRET([bordro.donem])).
          if (!b.o.pencere || b.o.pencere.boyutlar?.includes(a.id)) return a.sql;
          throw new OlcuHatasi(`${a.ad} bir boyut: ölçüde doğrudan kullanmak için Satırlar'a ekleyin ya da toplama/koşul içinde kullanın, ör. TEKİL([${a.id}]).`, d.bas, d.son);
        }
        const t = fonksiyonBul({ toplam: "TOPLAM", ortalama: "ORTALAMA", say: "SAY", tekil: "TEKİL", en_az: "EN_AZ", en_cok: "EN_ÇOK" }[a.toplama ?? "toplam"] ?? "TOPLAM")!;
        return t.derle([a.sql], b);
      }
      const o = b.o.olculer?.find((x) => buyukHarf(x.ad) === buyukHarf(d.ad));
      if (o) {
        if (o.kaynak && o.kaynak !== b.o.kaynak) throw new OlcuHatasi(`[${o.ad}] ölçüsü başka bir kaynağa (${o.kaynak}) ait.`, d.bas, d.son);
        if (b.duzey === "satir") throw new OlcuHatasi(`[${o.ad}] bir ölçü: toplama fonksiyonunun içinde kullanılamaz.`, d.bas, d.son);
        if (b.yigin.includes(`ö:${buyukHarf(o.ad)}`)) throw new OlcuHatasi(`[${o.ad}] kendine başvuruyor (döngü).`, d.bas, d.son);
        let kok: Dugum;
        try { kok = cozumle(o.ifade); } catch (e) { throw new OlcuHatasi(`[${o.ad}] ölçüsünde hata: ${(e as Error).message}`, d.bas, d.son); }
        return `(${derle(kok, { ...b, yigin: [...b.yigin, `ö:${buyukHarf(o.ad)}`], yerel: new Map() })})`;
      }
      if (d.ad.includes(".")) throw new OlcuHatasi(`Bilinmeyen ya da bu kaynakta kullanılamayan alan: [${d.ad}]`, d.bas, d.son);
      throw new OlcuHatasi(`Bilinmeyen ölçü: [${d.ad}]`, d.bas, d.son);
    }
    case "cagri": {
      const t = FONKSIYON.get(d.ad);
      if (!t) {
        const k = b.o.fonksiyonlar?.find((x) => buyukHarf(x.ad) === d.ad);
        if (!k) throw new OlcuHatasi(`Bilinmeyen fonksiyon: ${d.ad}`, d.bas, d.bas + d.ad.length);
        if (b.yigin.includes(`f:${d.ad}`)) throw new OlcuHatasi(`${d.ad} kendini çağırıyor (döngü).`, d.bas, d.son);
        argSayisi(k, d.arg.length, d);
        let govde: Dugum;
        try { govde = cozumle(k.ifade); } catch (e) { throw new OlcuHatasi(`${d.ad} fonksiyonunda hata: ${(e as Error).message}`, d.bas, d.son); }
        const yerel = new Map<string, Dugum>(k.parametreler.map((p, i) => [buyukHarf(p), d.arg[i]!]));
        return `(${derle(govde, { ...b, yerel, yigin: [...b.yigin, `f:${d.ad}`] })})`;
      }
      argSayisi(t, d.arg.length, d);
      for (const i of t.sabit ?? []) {
        const a = d.arg[i];
        if (a && a.t !== "sayi") throw new OlcuHatasi(`${t.ad}: ${i + 1}. parametre sabit bir sayı olmalı.`, a.bas, a.son);
      }
      let duzey: Duzey = b.duzey;
      if (t.tur === "toplama") {
        if (b.duzey === "satir") throw new OlcuHatasi(`${t.ad} iç içe toplama olamaz (bir toplamanın içinde).`, d.bas, d.son);
        duzey = "satir";
      } else if (t.tur === "pencere") {
        if (b.duzey === "satir") throw new OlcuHatasi(`${t.ad} bir ölçü fonksiyonu: toplamanın içinde kullanılamaz.`, d.bas, d.son);
        if (b.pencereIci) throw new OlcuHatasi(`${t.ad} başka bir zaman/sıra fonksiyonunun içinde kullanılamaz.`, d.bas, d.son);
        b.pencereli.var = true;
      }
      const ic: Baglam = { ...b, duzey, pencereIci: b.pencereIci || t.tur === "pencere" };
      const argler = d.arg.map((a) => derle(a, ic));
      try { return t.derle(argler, ic); } catch (e) {
        if (e instanceof OlcuHatasi && e.bas === 0 && e.son === 1) throw new OlcuHatasi(e.message, d.bas, d.son);
        throw e;
      }
    }
  }
}

/** Ölçü ifadesini (toplam düzeyinde) SQL'e çevirir. */
export function olcuDerle(ifade: string, o: OlcuOrtami): DerlenmisOlcu {
  const kok = cozumle(ifade);
  const b: Baglam = {
    o, duzey: "toplam", parametreler: {}, sayac: { n: 0 }, yigin: [], yerel: new Map(), pencereli: { var: false }, pencereIci: false,
    kullanilan: new Set(),
  };
  const sql = derle(kok, b);
  return { sql, parametreler: b.parametreler, pencereli: b.pencereli.var, alanlar: [...b.kullanilan] };
}

/** Kullanıcı fonksiyonu gövdesini sözdizimi ve adlar açısından denetler (düzey kullanımda denetlenir). */
export function fonksiyonDenetle(k: KullaniciFonksiyonu, o: OlcuOrtami): void {
  if (!/^[A-ZÇĞİÖŞÜ_][A-Z0-9ÇĞİÖŞÜ_]*$/.test(k.ad)) throw new OlcuHatasi("Fonksiyon adı BÜYÜK harf, rakam ve _ içerebilir (harfle başlar).");
  if (FONKSIYON.has(k.ad)) throw new OlcuHatasi(`${k.ad} hazır bir fonksiyonun adı.`);
  const adlar = new Set<string>();
  for (const p of k.parametreler) {
    if (!/^[A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_]*$/.test(p)) throw new OlcuHatasi(`Geçersiz parametre adı: ${p}`);
    if (adlar.has(buyukHarf(p))) throw new OlcuHatasi(`Parametre iki kez yazılmış: ${p}`);
    adlar.add(buyukHarf(p));
  }
  const kok = cozumle(k.ifade);
  const gez = (d: Dugum): void => {
    if (d.t === "ad" && !adlar.has(buyukHarf(d.ad))) throw new OlcuHatasi(`Bilinmeyen ad: ${d.ad} (parametreler: ${k.parametreler.join(", ") || "yok"})`, d.bas, d.son);
    if (d.t === "cagri") {
      if (d.ad === k.ad) throw new OlcuHatasi(`${k.ad} kendini çağıramaz.`, d.bas, d.son);
      if (!FONKSIYON.has(d.ad) && !o.fonksiyonlar?.some((x) => buyukHarf(x.ad) === d.ad)) throw new OlcuHatasi(`Bilinmeyen fonksiyon: ${d.ad}`, d.bas, d.bas + d.ad.length);
      d.arg.forEach(gez);
    }
    if (d.t === "ikili") { gez(d.sol); gez(d.sag); }
    if (d.t === "tekli") gez(d.x);
  };
  gez(kok);
}

// ---------- Editör yardımcıları ----------
/** İmleç bir fonksiyon çağrısının içindeyse fonksiyon adı ve kaçıncı parametrede olduğu. */
export function imzaKonumu(metin: string, imlec: number): { ad: string; indeks: number } | null {
  // Baştan tarayarak açık çağrıları yığında tut; metin ("...") ve alan ([...]) içi atlanır.
  const yigin: Array<{ ad: string | null; indeks: number }> = [];
  let i = 0;
  while (i < imlec) {
    const c = metin[i]!;
    if (c === '"') { const k = metin.indexOf('"', i + 1); if (k < 0 || k >= imlec) break; i = k + 1; continue; }
    if (c === "[") { const k = metin.indexOf("]", i + 1); if (k < 0 || k >= imlec) break; i = k + 1; continue; }
    if (c === "(") {
      const m = /([A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]*)\s*$/.exec(metin.slice(0, i));
      yigin.push({ ad: m ? buyukHarf(m[1]!) : null, indeks: 0 });
    } else if (c === ")") yigin.pop();
    else if (c === ";" && yigin.length) yigin[yigin.length - 1]!.indeks++;
    i++;
  }
  const ust = yigin[yigin.length - 1];
  return ust?.ad ? { ad: ust.ad, indeks: ust.indeks } : null;
}
