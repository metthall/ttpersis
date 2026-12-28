/**
 * Maaş Çalışmaları önizlemesi için küçük elektronik tablo motoru (saf TypeScript, DB yok).
 * Hücre ham metni: "=…" formül, sayı (Türkçe 1.234,50 ya da 1234.5) veya metin.
 * Desteklenen: + - * / ^ & % karşılaştırmalar, A1 / $A$1 / Sayfa!A1 / A1:B9, işlevler (Türkçe ve İngilizce adlar):
 * TOPLA, ORTALAMA, MIN, MAK, BAG_DEG_SAY, BAG_DEG_DOLU_SAY, YUVARLA, EGER, VE, YADA, MUTLAK, ETOPLA, EGERSAY.
 * Bağımsız değişkenler `;` (ya da `,`) ile ayrılır.
 */

import { ISLEV_KODU, normAd } from "./yardim";

export type Deger = number | string | boolean | null;
export type Bicim = "genel" | "tl" | "sayi" | "yuzde";
export interface Stil { b?: boolean; i?: boolean; bg?: string; bicim?: Bicim; h?: "sol" | "orta" | "sag"; /** yazı tipi (CSS font-family) ve punto */ f?: string; pt?: number; /** yazı rengi */ fg?: string }
/** Birleştirilmiş hücre bloğu (sol üst r,c; rs satır, cs sütun). */
export interface Birlesik { r: number; c: number; rs: number; cs: number }
export type PivotIslem = "toplam" | "say" | "ortalama" | "min" | "max";
/** Pivot sayfası: kaynak aralığın ilk satırı başlıktır; alanlar kaynak aralığın sütun sırasıyla (0 tabanlı) seçilir. */
export interface PivotTanim { kaynak: string; satir: number; sutun: number | null; deger: number; islem: PivotIslem; gizliDahil: boolean }
export interface Sayfa {
  ad: string; etiket: string; ham: string[][]; stil: (Stil | undefined)[][]; genislik: number[];
  /** Sekme rengi (RENK_PALETI anahtarı) ve simgesi (SIMGELER anahtarı). */
  renk?: string; ikon?: string; pivot?: PivotTanim;
  /** Satır yükseklikleri (px, seyrek) ve birleştirilmiş hücreler. */
  yukseklik?: Record<number, number>; birlesik?: Birlesik[];
}
/** Adlandırılmış aralık: ad → "Sayfa!E2:E25" (ya da tek hücre). */
export interface AdliAralik { ad: string; basvuru: string }
export interface Calisma { sayfalar: Sayfa[]; adlar?: AdliAralik[] }

export const isHata = (v: Deger): v is string => typeof v === "string" && /^#[A-Z]+[!?]$/.test(v);

export const sutunAdi = (c: number): string => {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const sutunNo = (ad: string): number => ad.toUpperCase().split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const adres = (r: number, c: number) => `${sutunAdi(c)}${r + 1}`;

export function sayiCoz(m: string): number | null {
  const t = m.replace(/\s|₺|TL/gi, "").replace("−", "-");
  if (!t || /^\d{9,}$/.test(t)) return null;
  if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^-?\d+\.\d+$/.test(t)) return Number(t);
  return null;
}

/* ---------------- ayrıştırma ---------------- */
type N =
  | { t: "n"; v: number } | { t: "s"; v: string } | { t: "b"; v: boolean }
  | { t: "r"; sh?: string; r: number; c: number }
  | { t: "a"; sh?: string; r1: number; c1: number; r2: number; c2: number }
  | { t: "f"; ad: string; arg: N[] }
  | { t: "nm"; ad: string }
  | { t: "u"; o: "-" | "%"; a: N }
  | { t: "i"; o: string; a: N; b: N };

const cache = new Map<string, N | string>();
function ayristir(f: string): N | string {
  const hit = cache.get(f);
  if (hit !== undefined) return hit;
  const sonuc = ayristirGercek(f);
  if (cache.size > 2000) cache.clear();
  cache.set(f, sonuc);
  return sonuc;
}
function ayristirGercek(f: string): N | string {
  let p = 0;
  const hata = (m: string): never => { throw new Error(m); };
  const bosluk = () => { while (p < f.length && /\s/.test(f[p]!)) p++; };
  const kalan = () => f.slice(p);
  const ref = (sh?: string): N | null => {
    const m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?![A-Za-z0-9_(])/.exec(kalan());
    if (!m) return null;
    p += m[0].length;
    const r = Number(m[2]) - 1, c = sutunNo(m[1]!);
    if (kalan()[0] === ":") {
      const m2 = /^:\$?([A-Za-z]{1,3})\$?(\d+)(?![A-Za-z0-9_(])/.exec(kalan());
      if (!m2) return hata("Aralık hatalı");
      p += m2[0].length;
      const r2 = Number(m2[2]) - 1, c2 = sutunNo(m2[1]!);
      return { t: "a", sh, r1: Math.min(r, r2), c1: Math.min(c, c2), r2: Math.max(r, r2), c2: Math.max(c, c2) };
    }
    return { t: "r", sh, r, c };
  };
  const birincil = (): N => {
    bosluk();
    const c = f[p];
    if (c === undefined) return hata("Formül eksik");
    if (c === "(") { p++; const d = karsilastir(); bosluk(); if (f[p] !== ")") return hata("')' eksik"); p++; return d; }
    if (c === '"') {
      let s = ""; p++;
      for (;;) {
        if (p >= f.length) return hata("Tırnak kapanmadı");
        if (f[p] === '"') { if (f[p + 1] === '"') { s += '"'; p += 2; continue; } p++; break; }
        s += f[p++];
      }
      return { t: "s", v: s };
    }
    const sayi = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(kalan());
    if (sayi) { p += sayi[0].length; return { t: "n", v: Number(sayi[0].replace(",", ".")) }; }
    const sh = /^([A-Za-z_][A-Za-z0-9_]*)!/.exec(kalan());
    if (sh) { p += sh[0].length; const r = ref(sh[1]); if (!r) return hata("Başvuru hatalı"); return r; }
    const r = ref();
    if (r) return r;
    const id = /^[A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9_ÇĞİÖŞÜçğıöşü.]*/.exec(kalan());
    if (id) {
      p += id[0].length;
      const ad = normAd(id[0]);
      bosluk();
      if (f[p] === "(") {
        p++;
        const arg: N[] = [];
        bosluk();
        if (f[p] === ")") p++;
        else for (;;) {
          arg.push(karsilastir());
          bosluk();
          if (f[p] === ";" || f[p] === ",") { p++; continue; }
          if (f[p] === ")") { p++; break; }
          return hata("')' eksik");
        }
        const fn = ISLEV_KODU[ad];
        if (!fn) return hata("#AD?");
        return { t: "f", ad: fn, arg };
      }
      if (ad === "DOGRU" || ad === "TRUE") return { t: "b", v: true };
      if (ad === "YANLIS" || ad === "FALSE") return { t: "b", v: false };
      return { t: "nm", ad: id[0] };
    }
    return hata(`Anlaşılmayan karakter: ${c}`);
  };
  const tekli = (): N => {
    bosluk();
    if (f[p] === "-") { p++; return { t: "u", o: "-", a: tekli() }; }
    if (f[p] === "+") { p++; return tekli(); }
    let a = birincil();
    for (;;) { bosluk(); if (f[p] === "%") { p++; a = { t: "u", o: "%", a }; } else return a; }
  };
  const us = (): N => { const a = tekli(); bosluk(); if (f[p] === "^") { p++; return { t: "i", o: "^", a, b: us() }; } return a; };
  const carpim = (): N => {
    let a = us();
    for (;;) { bosluk(); const c = f[p]; if (c === "*" || c === "/") { p++; a = { t: "i", o: c, a, b: us() }; } else return a; }
  };
  const toplam = (): N => {
    let a = carpim();
    for (;;) { bosluk(); const c = f[p]; if (c === "+" || c === "-") { p++; a = { t: "i", o: c, a, b: carpim() }; } else return a; }
  };
  const birlestir = (): N => {
    let a = toplam();
    for (;;) { bosluk(); if (f[p] === "&") { p++; a = { t: "i", o: "&", a, b: toplam() }; } else return a; }
  };
  const karsilastir = (): N => {
    let a = birlestir();
    for (;;) {
      bosluk();
      const m = /^(<=|>=|<>|=|<|>)/.exec(kalan());
      if (!m) return a;
      p += m[0].length;
      a = { t: "i", o: m[0], a, b: birlestir() };
    }
  };
  try {
    const d = karsilastir();
    bosluk();
    if (p < f.length) return hata(`Anlaşılmayan: ${f.slice(p, p + 8)}`);
    return d;
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return m.startsWith("#") ? m : `#HATA!`;
  }
}

/* ---------------- hesaplayıcı ---------------- */
const sayiMi = (v: Deger): v is number => typeof v === "number";
function sayiYap(v: Deger): number | string {
  if (v === null || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isHata(v)) return v;
  const n = sayiCoz(v);
  return n === null ? "#DEGER!" : n;
}
function kriter(k: Deger): (v: Deger) => boolean {
  const s = typeof k === "number" ? `=${k}` : String(k ?? "");
  const m = /^(<=|>=|<>|=|<|>)?(.*)$/.exec(s)!;
  const op = m[1] || "=";
  const hedefMetin = m[2]!;
  const hedefSayi = sayiCoz(hedefMetin);
  return (v) => {
    if (hedefSayi !== null) {
      const n = typeof v === "number" ? v : typeof v === "string" ? sayiCoz(v) : null;
      if (n === null) return op === "<>";
      return op === "=" ? n === hedefSayi : op === "<>" ? n !== hedefSayi : op === "<" ? n < hedefSayi : op === ">" ? n > hedefSayi : op === "<=" ? n <= hedefSayi : n >= hedefSayi;
    }
    const a = String(v ?? "").toLocaleLowerCase("tr"), b = hedefMetin.toLocaleLowerCase("tr");
    return op === "<>" ? a !== b : a === b;
  };
}

export class Hesaplayici {
  private onbellek = new Map<string, Deger>();
  private yigin = new Set<string>();
  private calisma: Calisma;
  constructor(calisma: Calisma) { this.calisma = calisma; }

  private sayfaBul(ad: string | undefined, varsayilan: number): number {
    if (!ad) return varsayilan;
    const i = this.calisma.sayfalar.findIndex((s) => s.ad.toLowerCase() === ad.toLowerCase());
    return i;
  }

  deger(sayfa: number, r: number, c: number): Deger {
    const ham = this.calisma.sayfalar[sayfa]?.ham[r]?.[c];
    if (ham === undefined) return null;
    const anahtar = `${sayfa}:${r}:${c}`;
    if (this.onbellek.has(anahtar)) return this.onbellek.get(anahtar)!;
    if (this.yigin.has(anahtar)) return "#DONGU!";
    let sonuc: Deger;
    if (ham.startsWith("=")) {
      this.yigin.add(anahtar);
      try { sonuc = this.degerle(ayristir(ham.slice(1)), sayfa); } catch { sonuc = "#HATA!"; }
      this.yigin.delete(anahtar);
    } else if (ham.trim() === "") sonuc = null;
    else sonuc = sayiCoz(ham) ?? ham;
    this.onbellek.set(anahtar, sonuc);
    return sonuc;
  }

  private aralik(sayfa: number, a: Extract<N, { t: "a" }>): Deger[] {
    const si = this.sayfaBul(a.sh, sayfa);
    if (si < 0) return ["#REF!"];
    const out: Deger[] = [];
    for (let r = a.r1; r <= Math.min(a.r2, a.r1 + 5000); r++) for (let c = a.c1; c <= a.c2; c++) out.push(this.deger(si, r, c));
    return out;
  }

  /** Adlandırılmış aralığı gerçek başvuruya çözer (yoksa null). */
  private coz(n: N): N | null {
    if (n.t !== "nm") return n;
    const h = normAd(n.ad);
    const tanim = this.calisma.adlar?.find((x) => normAd(x.ad) === h);
    if (!tanim) return null;
    const d = ayristir(tanim.basvuru);
    return typeof d === "string" ? null : d;
  }

  private tek(n: N, sayfa: number): Deger {
    const x = this.coz(n);
    if (!x) return "#AD?";
    if (x.t === "a") return "#DEGER!";
    return this.degerle(x, sayfa);
  }

  private degerle(n: N | string, sayfa: number): Deger {
    if (typeof n === "string") return n;
    switch (n.t) {
      case "n": case "s": case "b": return n.v;
      case "nm": { const x = this.coz(n); return x ? this.tek(x, sayfa) : "#AD?"; }
      case "r": {
        const si = this.sayfaBul(n.sh, sayfa);
        return si < 0 ? "#REF!" : this.deger(si, n.r, n.c);
      }
      case "a": return "#DEGER!";
      case "u": {
        const x = sayiYap(this.tek(n.a, sayfa));
        if (typeof x === "string") return x;
        return n.o === "-" ? -x : x / 100;
      }
      case "i": return this.islem(n, sayfa);
      case "f": return this.islev(n, sayfa);
    }
  }

  private islem(n: Extract<N, { t: "i" }>, sayfa: number): Deger {
    const a = this.tek(n.a, sayfa), b = this.tek(n.b, sayfa);
    if (isHata(a)) return a;
    if (isHata(b)) return b;
    if (n.o === "&") return `${a ?? ""}${b ?? ""}`;
    if (["=", "<>", "<", ">", "<=", ">="].includes(n.o)) {
      let x: number | string, y: number | string;
      if ((typeof a === "number" || a === null) && (typeof b === "number" || b === null)) { x = a ?? 0; y = b ?? 0; }
      else { x = String(a ?? "").toLocaleLowerCase("tr"); y = String(b ?? "").toLocaleLowerCase("tr"); }
      return n.o === "=" ? x === y : n.o === "<>" ? x !== y : n.o === "<" ? x < y : n.o === ">" ? x > y : n.o === "<=" ? x <= y : x >= y;
    }
    const x = sayiYap(a), y = sayiYap(b);
    if (typeof x === "string") return x;
    if (typeof y === "string") return y;
    switch (n.o) {
      case "+": return x + y;
      case "-": return x - y;
      case "*": return x * y;
      case "/": return y === 0 ? "#SIFIR!" : x / y;
      default: return x ** y;
    }
  }

  private duzlestir(arg: N[], sayfa: number): Deger[] {
    return arg.flatMap((a) => (a.t === "a" ? this.aralik(sayfa, a) : [this.degerle(a, sayfa)]));
  }

  /** Aralığı satır satır matris olarak verir (DÜŞEYARA, çoklu ölçüt). */
  private matris(sayfa: number, a: Extract<N, { t: "a" }>): Deger[][] {
    const si = this.sayfaBul(a.sh, sayfa);
    if (si < 0) return [];
    const out: Deger[][] = [];
    for (let r = a.r1; r <= Math.min(a.r2, a.r1 + 5000); r++) {
      const h: Deger[] = [];
      for (let c = a.c1; c <= a.c2; c++) h.push(this.deger(si, r, c));
      out.push(h);
    }
    return out;
  }

  private islev(n: Extract<N, { t: "f" }>, sayfa: number): Deger {
    const arg: N[] = [];
    for (const a of n.arg) { const x = this.coz(a); if (!x) return "#AD?"; arg.push(x); }
    const D = (i: number): Deger => (arg[i] ? this.tek(arg[i]!, sayfa) : null);
    const metin = (v: Deger): string => (v === null ? "" : typeof v === "boolean" ? (v ? "DOĞRU" : "YANLIŞ") : typeof v === "number" ? String(v).replace(".", ",") : v);
    const sayi = (i: number): number | string => sayiYap(D(i));

    switch (n.ad) {
      case "IF": {
        const k = D(0);
        if (isHata(k)) return k;
        const dogru = k === true || (typeof k === "number" && k !== 0);
        const dal = dogru ? arg[1] : arg[2];
        return dal ? this.tek(dal, sayfa) : dogru;
      }
      case "IFERROR": { const v = D(0); return isHata(v) ? D(1) : v; }
      case "NOT": { const k = D(0); if (isHata(k)) return k; return !(k === true || (typeof k === "number" && k !== 0)); }
      case "TODAY": return new Date().toLocaleDateString("tr-TR");
      case "ISBLANK": return D(0) === null || D(0) === "";
      case "ISNUMBER": return typeof D(0) === "number";
      case "UPPER": return metin(D(0)).toLocaleUpperCase("tr");
      case "LOWER": return metin(D(0)).toLocaleLowerCase("tr");
      case "TRIM": return metin(D(0)).trim().replace(/\s+/g, " ");
      case "LEN": return metin(D(0)).length;
      case "LEFT": { const k = arg[1] ? sayi(1) : 1; return typeof k === "number" ? metin(D(0)).slice(0, Math.max(0, k)) : k; }
      case "RIGHT": { const k = arg[1] ? sayi(1) : 1; const m = metin(D(0)); return typeof k === "number" ? (k <= 0 ? "" : m.slice(-k)) : k; }
      case "MID": { const b = sayi(1), k = sayi(2); if (typeof b === "string") return b; if (typeof k === "string") return k; return metin(D(0)).slice(Math.max(0, b - 1), Math.max(0, b - 1) + Math.max(0, k)); }
      case "CONCAT": return this.duzlestir(arg, sayfa).map(metin).join("");
      case "INT": { const x = sayi(0); return typeof x === "string" ? x : Math.floor(x); }
      case "SQRT": { const x = sayi(0); return typeof x === "string" ? x : x < 0 ? "#DEGER!" : Math.sqrt(x); }
      case "MOD": { const x = sayi(0), y = sayi(1); if (typeof x === "string") return x; if (typeof y === "string") return y; return y === 0 ? "#SIFIR!" : x - y * Math.floor(x / y); }
      case "ROUNDUP": case "ROUNDDOWN": {
        const x = sayi(0), d = arg[1] ? sayi(1) : 0;
        if (typeof x === "string") return x;
        if (typeof d === "string") return d;
        const k = 10 ** d;
        const v = Math.abs(x) * k;
        const e = n.ad === "ROUNDUP" ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9);
        return (Math.sign(x) * e) / k;
      }
      case "LARGE": case "SMALL": {
        const a = arg[0];
        if (!a || a.t !== "a") return "#DEGER!";
        const k = sayi(1);
        if (typeof k === "string") return k;
        const liste = this.aralik(sayfa, a).filter(sayiMi).sort((x, y) => (n.ad === "LARGE" ? y - x : x - y));
        return liste[k - 1] ?? "#DEGER!";
      }
      case "VLOOKUP": {
        const aranan = D(0);
        const tablo = arg[1];
        if (!tablo || tablo.t !== "a") return "#DEGER!";
        const s = sayi(2);
        if (typeof s === "string") return s;
        const tam = arg[3] ? D(3) === false || D(3) === 0 : false;
        const m = this.matris(sayfa, tablo);
        const hedef = typeof aranan === "string" ? aranan.toLocaleLowerCase("tr") : aranan;
        let bulunan = -1;
        m.forEach((h, i) => {
          const v = h[0];
          const x = typeof v === "string" ? v.toLocaleLowerCase("tr") : v;
          if (tam || typeof hedef === "string") { if (x === hedef && bulunan < 0) bulunan = i; }
          else if (typeof x === "number" && typeof hedef === "number" && x <= hedef) bulunan = i;
        });
        if (bulunan < 0) return "#YOK!";
        if (s < 1 || s > (m[0]?.length ?? 0)) return "#REF!";
        return m[bulunan]![s - 1] ?? null;
      }
      case "SUMIF": case "COUNTIF": {
        const [ar, kr, tr] = arg;
        if (!ar || ar.t !== "a" || !kr) return "#DEGER!";
        const deg = this.aralik(sayfa, ar);
        const k = this.tek(kr, sayfa);
        if (isHata(k)) return k;
        const uygun = kriter(k);
        if (n.ad === "COUNTIF") return deg.filter(uygun).length;
        const top = tr && tr.t === "a" ? this.aralik(sayfa, tr) : deg;
        let t = 0;
        deg.forEach((v, i) => { const x = top[i]; if (uygun(v) && typeof x === "number") t += x; });
        return t;
      }
      case "SUMIFS": case "COUNTIFS": {
        const topla = n.ad === "SUMIFS";
        const baslangic = topla ? 1 : 0;
        const toplamAralik = topla ? arg[0] : undefined;
        if (topla && (!toplamAralik || toplamAralik.t !== "a")) return "#DEGER!";
        const cift: Array<{ deg: Deger[]; uygun: (v: Deger) => boolean }> = [];
        for (let i = baslangic; i + 1 < arg.length; i += 2) {
          const ar = arg[i]!;
          if (ar.t !== "a") return "#DEGER!";
          const k = this.tek(arg[i + 1]!, sayfa);
          if (isHata(k)) return k;
          cift.push({ deg: this.aralik(sayfa, ar), uygun: kriter(k) });
        }
        if (!cift.length) return "#DEGER!";
        const top = toplamAralik && toplamAralik.t === "a" ? this.aralik(sayfa, toplamAralik) : [];
        let t = 0;
        cift[0]!.deg.forEach((_v, i) => {
          if (!cift.every((c) => c.uygun(c.deg[i] ?? null))) return;
          if (!topla) t++;
          else { const x = top[i]; if (typeof x === "number") t += x; }
        });
        return t;
      }
      case "SUMPRODUCT": {
        const listeler = arg.map((a) => (a.t === "a" ? this.aralik(sayfa, a) : [this.degerle(a, sayfa)]));
        const uz = Math.max(0, ...listeler.map((l) => l.length));
        if (listeler.some((l) => l.length !== uz)) return "#DEGER!";
        let t = 0;
        for (let i = 0; i < uz; i++) t += listeler.reduce((p, l) => p * (typeof l[i] === "number" ? (l[i] as number) : 0), 1);
        return t;
      }
    }

    const tum = this.duzlestir(arg, sayfa);
    const hata = tum.find((v) => isHata(v));
    if (hata) return hata;
    const dogrudan = arg.filter((a) => a.t !== "a");
    const sayilar: number[] = tum.filter(sayiMi);
    // doğrudan yazılan sayısal metin / mantıksal değerler de sayılır (aralıktakiler sayılmaz)
    dogrudan.forEach((a) => { const v = this.degerle(a, sayfa); if (!sayiMi(v) && v !== null) { const x = sayiYap(v); if (typeof x === "number") sayilar.push(x); } });
    switch (n.ad) {
      case "SUM": return sayilar.reduce((x, y) => x + y, 0);
      case "AVG": return sayilar.length ? sayilar.reduce((x, y) => x + y, 0) / sayilar.length : "#SIFIR!";
      case "MIN": return sayilar.length ? Math.min(...sayilar) : 0;
      case "MAX": return sayilar.length ? Math.max(...sayilar) : 0;
      case "COUNT": return tum.filter(sayiMi).length;
      case "COUNTA": return tum.filter((v) => v !== null && v !== "").length;
      case "ABS": return sayilar.length ? Math.abs(sayilar[0]!) : "#DEGER!";
      case "ROUND": {
        const [x, d = 0] = sayilar;
        if (x === undefined) return "#DEGER!";
        const k = 10 ** d;
        return Math.round((x + Number.EPSILON * Math.sign(x)) * k) / k;
      }
      case "AND": return tum.every((v) => v === true || (typeof v === "number" && v !== 0));
      case "OR": return tum.some((v) => v === true || (typeof v === "number" && v !== 0));
      default: return "#AD?";
    }
  }
}

/* ---------------- gösterim ---------------- */
export function bicimle(v: Deger, bicim: Bicim = "genel"): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "DOĞRU" : "YANLIŞ";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "#HATA!";
  const yaz = (x: number, min: number, max: number) => x.toLocaleString("tr-TR", { minimumFractionDigits: min, maximumFractionDigits: max });
  if (bicim === "tl") return `${yaz(v, 2, 2)} ₺`;
  if (bicim === "sayi") return yaz(v, 2, 2);
  if (bicim === "yuzde") return `%${yaz(v * 100, 0, 2)}`;
  return yaz(v, 0, 2);
}

/* ---------------- satır ekle / sil: formül başvurularını kaydır ---------------- */
const REF_RE = /(?<![A-Za-z0-9_.!"])(?:([A-Za-z_][A-Za-z0-9_]*)!)?(\$?[A-Za-z]{1,3}\$?)(\d+)(?![A-Za-z0-9_(])/g;
/** `konum` (0 tabanlı) satırına ekleme (fark=1) ya da o satırı silme (fark=-1) sonrası, tüm formüllerdeki başvuruları günceller. */
export function basvurulariKaydir(c: Calisma, sayfaAd: string, konum: number, fark: 1 | -1): void {
  const hedef = sayfaAd.toLowerCase();
  const yaz = (h: string, varsayilanSayfa: string) => h.replace(REF_RE, (tam, sh: string | undefined, sut: string, no: string) => {
    const ad = (sh ?? varsayilanSayfa).toLowerCase();
    if (ad !== hedef) return tam;
    const r0 = Number(no) - 1;
    if (fark === 1) return r0 >= konum ? `${sh ? sh + "!" : ""}${sut}${r0 + 2}` : tam;
    if (r0 === konum) return "#REF!";
    return r0 > konum ? `${sh ? sh + "!" : ""}${sut}${r0}` : tam;
  });
  for (const a of c.adlar ?? []) a.basvuru = yaz(a.basvuru, "");
  for (const sy of c.sayfalar) {
    for (const satir of sy.ham) {
      for (let i = 0; i < satir.length; i++) {
        const h = satir[i]!;
        if (!h.startsWith("=")) continue;
        satir[i] = h.replace(REF_RE, (tam, sh: string | undefined, sut: string, no: string) => {
          const ad = (sh ?? sy.ad).toLowerCase();
          if (ad !== hedef) return tam;
          const r0 = Number(no) - 1;
          if (fark === 1) return r0 >= konum ? `${sh ? sh + "!" : ""}${sut}${r0 + 2}` : tam;
          if (r0 === konum) return "#REF!";
          return r0 > konum ? `${sh ? sh + "!" : ""}${sut}${r0}` : tam;
        });
      }
    }
  }
}

/** Aşağı doldurma: formüldeki göreli (başında $ olmayan) satır başvurularını `dr` kadar kaydırır. */
export function satirGoreli(h: string, dr: number): string {
  if (!h.startsWith("=")) return h;
  return h.replace(REF_RE, (_t, sh: string | undefined, sut: string, no: string) => {
    const yeni = sut.endsWith("$") ? Number(no) : Math.max(1, Number(no) + dr);
    return `${sh ? sh + "!" : ""}${sut}${yeni}`;
  });
}

/**
 * Genel başvuru dönüştürücü: `sayfaAd` sayfasındaki hücrelere işaret eden tüm formül/ad başvurularının satır ve sütununu
 * (0 tabanlı) `satirFn` / `sutunFn` ile yeniden yazar. Satır/sütun ekleme, silme ve yer değiştirme için kullanılır.
 * Fonksiyon null dönerse başvuru #REF! olur.
 */
export function basvurulariDonustur(c: Calisma, sayfaAd: string, satirFn: (r: number) => number | null, sutunFn: (k: number) => number | null): void {
  const hedef = sayfaAd.toLowerCase();
  const yaz = (h: string, varsayilan: string) => h.replace(REF_RE, (tam, sh: string | undefined, sut: string, no: string) => {
    if ((sh ?? varsayilan).toLowerCase() !== hedef) return tam;
    const mutlakSut = sut.startsWith("$") ? "$" : "";
    const harf = sut.replace(/\$/g, "");
    const mutlakSat = sut.endsWith("$") ? "$" : "";
    const r = satirFn(Number(no) - 1), k = sutunFn(sutunNo(harf));
    if (r === null || k === null) return "#REF!";
    return `${sh ? sh + "!" : ""}${mutlakSut}${sutunAdi(k)}${mutlakSat}${r + 1}`;
  });
  for (const a of c.adlar ?? []) a.basvuru = yaz(a.basvuru, "");
  for (const sy of c.sayfalar) for (const satir of sy.ham) for (let i = 0; i < satir.length; i++) if (satir[i]!.startsWith("=")) satir[i] = yaz(satir[i]!, sy.ad);
}
