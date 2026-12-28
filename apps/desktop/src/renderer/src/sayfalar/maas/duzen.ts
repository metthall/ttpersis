/** Elektronik tablo düzenleme işlemleri (saf; verilen çalışma kopyasını değiştirir). Klasik görünüm ve terminal arayüzü ortak kullanır. */
import { Hesaplayici, adres, basvurulariDonustur, basvurulariKaydir, satirGoreli, type Birlesik, type Calisma, type PivotTanim, type Sayfa, type Stil } from "./formul";
import { basvuruCoz, basvuruYaz } from "./pivot";
import { AD_SUTUN } from "./veri";

export const BASLIK_STILI: Stil = { b: true, bg: "#e2e8f0" };
export function stilYaz(y: Calisma, sy: number, r: number, c: number, p: Partial<Stil>) {
  const s = y.sayfalar[sy]!;
  while (s.stil.length <= r) s.stil.push([]);
  s.stil[r]![c] = { ...s.stil[r]![c], ...p };
}

/** Satır `k` konumuna eklendi (fark=1) ya da silindi (fark=-1): birleştirmeleri ve satır yüksekliklerini günceller. */
function satirMeta(s: Sayfa, k: number, fark: 1 | -1) {
  if (s.birlesik) {
    s.birlesik = s.birlesik.flatMap((b): Birlesik[] => {
      if (fark === 1) return b.r >= k ? [{ ...b, r: b.r + 1 }] : k <= b.r + b.rs - 1 ? [{ ...b, rs: b.rs + 1 }] : [b];
      if (k < b.r) return [{ ...b, r: b.r - 1 }];
      if (k > b.r + b.rs - 1) return [b];
      const y = { ...b, rs: b.rs - 1 };
      return y.rs === 1 && y.cs === 1 ? [] : [y];
    });
  }
  if (s.yukseklik) {
    const y: Record<number, number> = {};
    for (const [a, v] of Object.entries(s.yukseklik)) { const r = Number(a); if (fark === 1) y[r >= k ? r + 1 : r] = v; else if (r < k) y[r] = v; else if (r > k) y[r - 1] = v; }
    s.yukseklik = y;
  }
}
function sutunMeta(s: Sayfa, k: number, fark: 1 | -1) {
  if (!s.birlesik) return;
  s.birlesik = s.birlesik.flatMap((b): Birlesik[] => {
    if (fark === 1) return b.c >= k ? [{ ...b, c: b.c + 1 }] : k <= b.c + b.cs - 1 ? [{ ...b, cs: b.cs + 1 }] : [b];
    if (k < b.c) return [{ ...b, c: b.c - 1 }];
    if (k > b.c + b.cs - 1) return [b];
    const y = { ...b, cs: b.cs - 1 };
    return y.rs === 1 && y.cs === 1 ? [] : [y];
  });
}

/** İki sürüm arasındaki hücre farkları. */
export function farklar(eski: Calisma, yeni: Calisma) {
  const out: { yer: string; kisi: string; eski: string; yeni: string }[] = [];
  yeni.sayfalar.forEach((sy, i) => {
    const e = eski.sayfalar[i];
    if (!e) return;
    const n = Math.max(sy.ham.length, e.ham.length);
    for (let r = 0; r < n; r++) {
      const w = Math.max(sy.ham[r]?.length ?? 0, e.ham[r]?.length ?? 0);
      for (let c = 0; c < w; c++) {
        const a = e.ham[r]?.[c] ?? "", b = sy.ham[r]?.[c] ?? "";
        if (a !== b) out.push({ yer: `${sy.etiket}!${adres(r, c)}`, kisi: i === 0 ? String(sy.ham[r]?.[AD_SUTUN] ?? "") : "", eski: a || "(boş)", yeni: b || "(boş)" });
      }
    }
  });
  return out;
}

/** `k` konumuna boş satır ekler; formül başvuruları izler. */
export function satirEkle(y: Calisma, sy: number, k: number): void {
  const s = y.sayfalar[sy]!;
  basvurulariDonustur(y, s.ad, (r) => (r >= k ? r + 1 : r), (c) => c);
  s.ham.splice(k, 0, Array.from({ length: s.ham[0]?.length ?? 8 }, () => ""));
  if (s.stil.length > k) s.stil.splice(k, 0, []);
  satirMeta(s, k, 1);
}
export function satirSil(y: Calisma, sy: number, r: number): void {
  const s = y.sayfalar[sy]!;
  s.ham.splice(r, 1); s.stil.splice(r, 1); basvurulariKaydir(y, s.ad, r, -1); satirMeta(s, r, -1);
}
export function sutunEkle(y: Calisma, sy: number, k: number, ad = "Yeni sütun"): void {
  const s = y.sayfalar[sy]!;
  basvurulariDonustur(y, s.ad, (r) => r, (c) => (c >= k ? c + 1 : c));
  s.ham.forEach((h, i) => h.splice(k, 0, i === 0 ? ad : ""));
  s.stil.forEach((row) => { if (row && row.length > k) row.splice(k, 0, undefined); });
  s.genislik.splice(k, 0, 120);
  sutunMeta(s, k, 1);
  stilYaz(y, sy, 0, k, BASLIK_STILI);
}
export function sutunSil(y: Calisma, sy: number, k: number): void {
  const s = y.sayfalar[sy]!;
  basvurulariDonustur(y, s.ad, (r) => r, (c) => (c === k ? null : c > k ? c - 1 : c));
  s.ham.forEach((h) => h.splice(k, 1));
  s.stil.forEach((row) => { if (row && row.length > k) row.splice(k, 1); });
  s.genislik.splice(k, 1);
  sutunMeta(s, k, -1);
}
/** `lo`..`hi` satırlarını `c` sütununun değerine göre sıralar; sayılar metinden önce gelir. */
export function satirlariSirala(y: Calisma, sy: number, c: number, lo: number, hi: number, artan: boolean): void {
  const hesap = new Hesaplayici(structuredClone(y)), t = y.sayfalar[sy]!;
  const anahtar = (r: number) => { const v = hesap.deger(sy, r, c); return typeof v === "number" ? v : String(v ?? ""); };
  const idx = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  idx.sort((a, b) => {
    const x = anahtar(a), z = anahtar(b);
    const k = typeof x === "number" && typeof z === "number" ? x - z : typeof x === "number" ? -1 : typeof z === "number" ? 1 : String(x).localeCompare(String(z), "tr");
    return artan ? k : -k;
  });
  const yeniYer = new Map(idx.map((eski, i) => [eski, lo + i]));
  basvurulariDonustur(y, t.ad, (r) => yeniYer.get(r) ?? r, (k) => k);
  while (t.stil.length < t.ham.length) t.stil.push([]);
  const ham = idx.map((r) => t.ham[r]!), stil = idx.map((r) => t.stil[r] ?? []);
  ham.forEach((h, i) => { t.ham[lo + i] = h; t.stil[lo + i] = stil[i]!; });
}
/** `r1` satırını `r1+1`..`r2` satırlarına biçimiyle doldurur; göreli başvurular kayar. */
export function asagiDoldur(y: Calisma, sy: number, r1: number, r2: number, c1: number, c2: number): void {
  const s = y.sayfalar[sy]!;
  for (let c = c1; c <= c2; c++) for (let r = r1 + 1; r <= r2; r++) {
    s.ham[r]![c] = satirGoreli(s.ham[r1]![c]!, r - r1);
    const st = s.stil[r1]?.[c];
    if (st) stilYaz(y, sy, r, c, st);
  }
}
/** Blok sayfadan büyükse satır ve sütun eklenir. */
export function blokYaz(y: Calisma, sy: number, r0: number, c0: number, blok: string[][]): void {
  const s = y.sayfalar[sy]!;
  while (s.ham.length < r0 + blok.length) s.ham.push(Array.from({ length: s.ham[0]?.length ?? 8 }, () => ""));
  const genel = Math.max(s.ham[0]?.length ?? 0, c0 + Math.max(...blok.map((h) => h.length)));
  s.ham.forEach((h) => { while (h.length < genel) h.push(""); });
  while (s.genislik.length < genel) s.genislik.push(110);
  blok.forEach((h, i) => h.forEach((v, j) => { s.ham[r0 + i]![c0 + j] = v.trim(); }));
}
/** Değişen hücre sayısını döner. Büyük/küçük harf gözetilmez. */
export function bulDegistir(y: Calisma, sy: number, bul: string, yeni: string): number {
  const t = y.sayfalar[sy]!, q = bul.toLocaleLowerCase("tr");
  let n = 0;
  for (let r = 0; r < t.ham.length; r++) for (let c = 0; c < t.ham[r]!.length; c++) {
    const h = t.ham[r]![c]!;
    if (!h.toLocaleLowerCase("tr").includes(q)) continue;
    const d = h.replace(new RegExp(bul.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), () => yeni);
    if (d !== h) { t.ham[r]![c] = d; n++; }
  }
  return n;
}
/** Dış tabloyu yeni sayfa olarak ekler. */
export function veriSayfasi(y: Calisma, k: { ad: string; basliklar: string[]; satirlar: Array<Array<string | number | null>> }): void {
  const temel = k.ad.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "S$1").slice(0, 24) || "Veri";
  let ad = temel, n = 1;
  while (y.sayfalar.some((x) => x.ad.toLowerCase() === ad.toLowerCase())) ad = `${temel}_${++n}`;
  const gen = Math.max(8, k.basliklar.length);
  const ham = [k.basliklar.concat(Array.from({ length: gen - k.basliklar.length }, () => "")), ...k.satirlar.map((r) => Array.from({ length: gen }, (_, i) => (r[i] === null || r[i] === undefined ? "" : String(r[i]))))];
  while (ham.length < 30) ham.push(Array.from({ length: gen }, () => ""));
  y.sayfalar.push({ ad, etiket: k.ad.slice(0, 24), ham, stil: [], genislik: Array.from({ length: gen }, () => 120), ikon: "tablo" });
}
export const sonrakiAd = (c: Calisma, onEk: string): string => {
  let n = 1;
  while (c.sayfalar.some((x) => x.ad.toLowerCase() === `${onEk}${n}`.toLowerCase())) n++;
  return `${onEk}${n}`;
};
export function bosSayfaEkle(y: Calisma): string {
  const ad = sonrakiAd(y, "Sayfa");
  y.sayfalar.push({ ad, etiket: ad, ham: Array.from({ length: 100 }, () => Array.from({ length: 26 }, () => "")), stil: [], genislik: Array.from({ length: 26 }, () => 64) });
  return ad;
}
/** Kaynak verilmezse sayfanın TOPLAM satırına kadar tamamı; satır ve değer alanları başlıklardan önerilir. */
export function pivotOner(c: Calisma, sy: number, kaynak?: string): PivotTanim {
  const ks = c.sayfalar[sy]!;
  let son = ks.ham.length - 1;
  while (son > 1 && ks.ham[son]!.some((h) => h.trim().toUpperCase() === "TOPLAM")) son--;
  const metin = kaynak ?? basvuruYaz(c, { sy, r1: 0, c1: 0, r2: son, c2: (ks.ham[0]?.length ?? 1) - 1 });
  const k = basvuruCoz(c, metin)!;
  const alanlar = Array.from({ length: k.c2 - k.c1 + 1 }, (_, i) => String(ks.ham[k.r1]?.[k.c1 + i] ?? ""));
  const bul = (...adlar: string[]) => alanlar.findIndex((a) => adlar.some((x) => a.toLocaleLowerCase("tr").includes(x)));
  let deger = bul("ödenecek", "toplam");
  if (deger < 0) deger = Math.min(alanlar.length - 1, 4);
  return { kaynak: metin, satir: Math.max(0, bul("firma", "departman")), sutun: null, deger, islem: "toplam", gizliDahil: true };
}

export interface SiraDuzeyi { c: number; artan: boolean; /** Özel liste: değerler bu sıraya göre dizilir; listede olmayanlar sona gider. */ liste?: string[] }
/** Çok düzeyli sıralama: önce 1. düzey, eşitlikte 2. düzey… `lo`..`hi` satırları. Özel listede sıra listedeki konumdur. */
export function satirlariCokluSirala(y: Calisma, sy: number, lo: number, hi: number, duzeyler: SiraDuzeyi[]): void {
  const hesap = new Hesaplayici(structuredClone(y)), t = y.sayfalar[sy]!;
  const al = (r: number, c: number) => { const v = hesap.deger(sy, r, c); return typeof v === "number" ? v : String(v ?? ""); };
  const idx = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  idx.sort((a, b) => {
    for (const d of duzeyler) {
      const x = al(a, d.c), z = al(b, d.c);
      let k: number;
      if (d.liste) {
        const lx = d.liste.findIndex((e) => e.toLocaleLowerCase("tr") === String(x).toLocaleLowerCase("tr")), lz = d.liste.findIndex((e) => e.toLocaleLowerCase("tr") === String(z).toLocaleLowerCase("tr"));
        k = (lx < 0 ? 1e9 : lx) - (lz < 0 ? 1e9 : lz);
        if (k) return k;
        continue;
      }
      k = typeof x === "number" && typeof z === "number" ? x - z : typeof x === "number" ? -1 : typeof z === "number" ? 1 : String(x).localeCompare(String(z), "tr");
      if (k) return d.artan ? k : -k;
    }
    return a - b;
  });
  const yeniYer = new Map(idx.map((eski, i) => [eski, lo + i]));
  basvurulariDonustur(y, t.ad, (r) => yeniYer.get(r) ?? r, (k) => k);
  while (t.stil.length < t.ham.length) t.stil.push([]);
  const ham = idx.map((r) => t.ham[r]!), stil = idx.map((r) => t.stil[r] ?? []);
  ham.forEach((h, i) => { t.ham[lo + i] = h; t.stil[lo + i] = stil[i]!; });
}
