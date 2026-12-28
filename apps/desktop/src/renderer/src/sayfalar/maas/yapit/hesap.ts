/** Maaş Çalışmaları yapıtlarının saf hesapları: klasik görünüm ve terminal arayüzü aynı sonucu buradan alır. */
import { Hesaplayici, bicimle, sutunAdi, type Calisma, type Deger } from "../formul";
import { eskiSurum, tohumCalisma, type Surum } from "../veri";
import { sayisalSutun } from "./ortak";
import { ISLEMLER, biçim, hesapla, sayiya, yeniId, type Hucre, type Islem, type Kaynak } from "./tipler";

export function bosCalisma(): Calisma {
  return { sayfalar: [{ ad: "Sayfa1", etiket: "Sayfa1", ham: Array.from({ length: 100 }, () => Array.from({ length: 26 }, () => "")), stil: [], genislik: Array.from({ length: 26 }, () => 64) }] };
}
export const baslangicSurumleri = (ornek: boolean): Surum[] => (ornek ? [
  { id: "s3", ad: "v3 · Kasım ilk liste", tarih: "20.12.2026 09:40", yazar: "Kullanıcı A", not: "Bordro kilidi öncesi ilk liste", etiket: "Aktif", anlik: tohumCalisma() },
  { id: "s2", ad: "v2 · Yönetim sunumu", tarih: "18.12.2026 16:05", yazar: "Kullanıcı A", not: "Yönetime gösterilen sürüm; iki zam işlendi", etiket: "Yönetime sunuldu", anlik: eskiSurum(2) },
  { id: "s1", ad: "v1 · Ekim kopyası", tarih: "15.12.2026 11:20", yazar: "Kullanıcı B", not: "Ekim bordrosundan kopya, prim ve kesinti boş", etiket: "Arşiv", anlik: eskiSurum(1) },
] : [{ id: "s1", ad: "v1 · İlk sürüm", tarih: "20.12.2026 10:00", yazar: "Kullanıcı A", not: "Boş çalışma", etiket: "Aktif", anlik: bosCalisma() }]);

/** Elektronik tablonun pivot olmayan her sayfası bir kaynaktır; boş satırlar ve TOPLAM satırı alınmaz. */
export function tabloKaynaklari(yapitAd: string, calisma: Calisma, hesap: Hesaplayici): Kaynak[] {
  return calisma.sayfalar.map((x, si) => ({ x, si })).filter(({ x }) => !x.pivot).map(({ x, si }) => {
    const satirlar: Kaynak["satirlar"] = [];
    for (let r = 1; r < x.ham.length; r++) {
      if (x.ham[r]!.every((h) => !h.trim()) || x.ham[r]!.some((h) => h.trim().toUpperCase() === "TOPLAM")) continue;
      satirlar.push(x.ham[r]!.map((_, c) => { const v = hesap.deger(si, r, c); return typeof v === "number" || v === null ? v : bicimle(v); }));
    }
    return { id: `${yapitAd}.${x.etiket}#${si}`, ad: `${yapitAd}.${x.etiket}`, basliklar: (x.ham[0] ?? []).map((_, c) => bicimle(hesap.deger(si, 0, c)) || `Sütun ${sutunAdi(c)}`), satirlar };
  });
}

/* ---- Tablo (veri) ---- */
export interface Sutun { ad: string; tur: "metin" | "sayi" | "hesap"; formul?: string }
export const VERI_ILK = (): { sutunlar: Sutun[]; satirlar: string[][] } => ({ sutunlar: [{ ad: "Kalem", tur: "metin" }, { ad: "Tutar", tur: "sayi" }], satirlar: [["", ""], ["", ""], ["", ""]] });
/** `[Sütun]` yazılan hesaplanmış sütunlar formüle çevrilip hesaplanır. */
export function veriDegerleri(sutunlar: Sutun[], satirlar: string[][]): { degerler: Deger[][]; hatalar: string[] } {
  const harf = (n: string) => { const i = sutunlar.findIndex((c) => c.ad === n); return i < 0 ? null : sutunAdi(i); };
  const ham = [sutunlar.map((c) => c.ad), ...satirlar.map((r, ri) => sutunlar.map((c, ci) => {
    if (c.tur !== "hesap") return c.tur === "sayi" ? (r[ci] ?? "").trim() : r[ci] ?? "";
    return (c.formul ?? "").replace(/\[([^\]]+)\]/g, (_, n: string) => { const h = harf(n); return h ? `${h}${ri + 2}` : "#AD?"; });
  }))];
  const h = new Hesaplayici({ sayfalar: [{ ad: "T", etiket: "T", ham, stil: [], genislik: sutunlar.map(() => 120) }] });
  const hatalar: string[] = [];
  const degerler = satirlar.map((_, ri) => sutunlar.map((c, ci) => {
    const v = h.deger(0, ri + 1, ci);
    if (c.tur === "hesap" && typeof v === "string" && v.startsWith("#") && !hatalar.includes(c.ad)) hatalar.push(c.ad);
    return v;
  }));
  return { degerler, hatalar };
}
export const veriKaynagi = (yapitAd: string, sutunlar: Sutun[], satirlar: string[][], degerler: Deger[][]): Kaynak => ({
  id: `${yapitAd}#t`, ad: yapitAd, basliklar: sutunlar.map((c) => c.ad),
  satirlar: satirlar.map((r, ri) => sutunlar.map((c, ci): Hucre => {
    if (!r.some((x) => x.trim())) return null;
    const v = degerler[ri]![ci]!;
    return c.tur === "sayi" || c.tur === "hesap" ? (typeof v === "number" ? v : null) : bicimle(v);
  })).filter((r) => r.some((x) => x !== null)),
});

/* ---- Senaryo ---- */
export interface Sn { id: string; ad: string; tur: "yuzde" | "tutar"; deger: number; kosulSutun: number; kosulDeger: string }
export const SENARYO_ILK = (): Sn[] => [
  { id: yeniId(), ad: "%10 zam", tur: "yuzde", deger: 10, kosulSutun: -1, kosulDeger: "" },
  { id: yeniId(), ad: "Herkese 2.000 ₺", tur: "tutar", deger: 2000, kosulSutun: -1, kosulDeger: "" },
];
export function senaryoHesap(k: Kaynak, vi: number, senaryolar: Sn[], sec: number) {
  const mevcut = k.satirlar.map((r) => sayiya(r[vi] ?? null) ?? 0);
  const mt = mevcut.reduce((a, b) => a + b, 0);
  const kisi = (s: Sn) => k.satirlar.map((r, i) => {
    const uygun = s.kosulSutun < 0 || String(r[s.kosulSutun] ?? "").trim() === s.kosulDeger.trim();
    return uygun ? mevcut[i]! * (s.tur === "yuzde" ? 1 + s.deger / 100 : 1) + (s.tur === "tutar" ? s.deger : 0) : mevcut[i]!;
  });
  const ozet = senaryolar.map((s) => { const y = kisi(s); const t = y.reduce((a, b) => a + b, 0); return { s, t, fark: t - mt, oran: mt ? ((t - mt) / mt) * 100 : 0, etkilenen: y.filter((v, i) => v !== mevcut[i]).length }; });
  return { mt, ozet, kisi: senaryolar[sec] ? kisi(senaryolar[sec]) : [], mevcut };
}
const kurusla = (x: number) => Math.round(x * 100) / 100;
export const senaryoKaynagi = (yapitAd: string, s: ReturnType<typeof senaryoHesap>): Kaynak => ({ id: `${yapitAd}#ozet`, ad: yapitAd, basliklar: ["Senaryo", "Mevcut toplam", "Senaryo toplamı", "Fark", "Fark %", "Etkilenen kişi"], satirlar: s.ozet.map((o) => [o.s.ad, kurusla(s.mt), kurusla(o.t), kurusla(o.fark), kurusla(o.oran), o.etkilenen]) });

/* ---- Veri kontrolü ---- */
export type KuralTuru = "bos" | "kucuk" | "buyuk" | "tekrar" | "esit";
export interface Kural { id: string; ad: string; kaynak: string; sutun: number; tur: KuralTuru; deger: string }
export const KURAL_TURLERI: Record<KuralTuru, string> = { bos: "boş olmasın", kucuk: "şu değerden küçük olmasın", buyuk: "şu değerden büyük olmasın", tekrar: "tekrar etmesin", esit: "şuna eşit olmasın" };
const ihlalMi = (t: KuralTuru, v: Hucre, d: string, say: Map<string, number>): boolean => {
  const s = String(v ?? "").trim();
  if (t === "bos") return s === "";
  if (t === "tekrar") return s !== "" && (say.get(s) ?? 0) > 1;
  if (t === "esit") return s === d.trim();
  const n = sayiya(v), e = sayiya(d);
  return n !== null && e !== null && (t === "kucuk" ? n < e : n > e);
};
export const hazirKurallar = (k: Kaynak): Kural[] => {
  const vi = sayisalSutun(k);
  return [
    { id: yeniId(), ad: "Tutar boş olmasın", kaynak: k.ad, sutun: vi, tur: "bos", deger: "" },
    { id: yeniId(), ad: "Tutar asgari net altında olmasın (28.075,50)", kaynak: k.ad, sutun: vi, tur: "kucuk", deger: "28.075,50" },
    { id: yeniId(), ad: "Kişi tekrar etmesin", kaynak: k.ad, sutun: Math.min(1, k.basliklar.length - 1), tur: "tekrar", deger: "" },
  ];
};
export interface KuralSonucu { r: Kural; k: Kaynak | undefined; ihlaller: number[] }
export const kuralSonuclari = (kurallar: Kural[], kaynaklar: Kaynak[]): KuralSonucu[] => kurallar.map((r) => {
  const k = kaynaklar.find((x) => x.ad === r.kaynak);
  if (!k) return { r, k: undefined, ihlaller: [] };
  const say = new Map<string, number>();
  if (r.tur === "tekrar") k.satirlar.forEach((s) => { const v = String(s[r.sutun] ?? "").trim(); say.set(v, (say.get(v) ?? 0) + 1); });
  return { r, k, ihlaller: k.satirlar.map((s, i) => (ihlalMi(r.tur, s[r.sutun] ?? null, r.deger, say) ? i : -1)).filter((i) => i >= 0) };
});
export const ihlalKaynagi = (yapitAd: string, l: KuralSonucu[]): Kaynak => ({ id: `${yapitAd}#ihlal`, ad: yapitAd, basliklar: ["Kural", "Kaynak", "Satır", "Kayıt", "Değer"], satirlar: l.flatMap(({ r, k, ihlaller }) => (k ? ihlaller.map((i): Hucre[] => [r.ad, r.kaynak, i + 1, String(k.satirlar[i]![0] ?? ""), k.satirlar[i]![r.sutun] ?? null]) : [])) });

/* ---- Karşılaştırma ---- */
export interface Fark { k: string; durum: "Eklendi" | "Çıktı" | "Değişti"; a: Hucre; b: Hucre; f: number | null }
/** Seçilmeyen alanlar için önerilen anahtar ve değer sütunları. */
export function farkSutunlari(A: Kaynak | undefined, B: Kaynak | undefined, anahtar: string, deger: string) {
  const ortak = A && B ? A.basliklar.filter((x) => B.basliklar.includes(x)) : [];
  return { ortak, an: ortak.includes(anahtar) ? anahtar : (ortak[1] ?? ortak[0] ?? ""), dv: ortak.includes(deger) ? deger : (ortak.find((x) => x === A?.basliklar[sayisalSutun(A)]) ?? ortak[ortak.length - 1] ?? "") };
}
export function farkHesapla(A: Kaynak | undefined, B: Kaynak | undefined, an: string, dv: string): Fark[] {
  if (!A || !B || !an || !dv) return [];
  const harita = (k: Kaynak) => { const ai = k.basliklar.indexOf(an), di = k.basliklar.indexOf(dv); const m = new Map<string, Hucre>(); k.satirlar.forEach((r) => m.set(String(r[ai] ?? "").trim(), r[di] ?? null)); return m; };
  const ma = harita(A), mb = harita(B);
  const out: Fark[] = [];
  mb.forEach((v, k) => { if (!ma.has(k)) out.push({ k, durum: "Eklendi", a: null, b: v, f: sayiya(v) }); });
  ma.forEach((v, k) => { if (!mb.has(k)) out.push({ k, durum: "Çıktı", a: v, b: null, f: sayiya(v) === null ? null : -sayiya(v)! }); else { const w = mb.get(k)!; if (String(v ?? "") !== String(w ?? "")) out.push({ k, durum: "Değişti", a: v, b: w, f: sayiya(v) !== null && sayiya(w) !== null ? sayiya(w)! - sayiya(v)! : null }); } });
  return out;
}
export const farkKaynagi = (yapitAd: string, l: Fark[]): Kaynak => ({ id: `${yapitAd}#fark`, ad: yapitAd, basliklar: ["Kayıt", "Durum", "A", "B", "Fark"], satirlar: l.map((x) => [x.k, x.durum, x.a, x.b, x.f]) });

/* ---- Kontrol listesi ---- */
export type MaddeDurumu = "bekliyor" | "yapiliyor" | "tamam";
export interface Madde { id: string; metin: string; sorumlu: string; vade: string; durum: MaddeDurumu }
export const MADDE_DURUMU: Record<MaddeDurumu, string> = { bekliyor: "Bekliyor", yapiliyor: "Yapılıyor", tamam: "Tamam" };
const SABLON = ["Bordro taslağını kontrol et", "Puantaj ve mesai onaylarını işle", "Avans ve icra kesintilerini doğrula", "Gizli satırları ve yönetim görünümünü kontrol et", "2. ödeme (prim/mesai) tutarlarını sabitle", "Maaş listesini ve banka dosyasını hazırla", "Ay kilidini kapat"];
export const LISTE_ILK = (): Madde[] => SABLON.map((m) => ({ id: yeniId(), metin: m, sorumlu: "", vade: "", durum: "bekliyor" }));
export const listeKaynagi = (yapitAd: string, l: Madde[]): Kaynak => ({ id: `${yapitAd}#liste`, ad: yapitAd, basliklar: ["Madde", "Sorumlu", "Vade", "Durum"], satirlar: l.map((m) => [m.metin, m.sorumlu, m.vade, MADDE_DURUMU[m.durum]]) });

/* ---- Sayfa ---- */
export const SAYFA_ILK = `# Kasım 2026 maaş özeti

Bu sayfa kaynak tablolardan canlı rakam alır. Aşağıdaki araçla {{ }} ekleyin.

## Notlar
- Rakamlar maaş tablosuna işaretli kaynaktan gelir.
- Yönetim sunumundan önce gizli satırları kontrol edin.
`;
/** `{{Kaynak :: Sütun :: toplam}}` yerine canlı rakamı koyar; çözülemeyen ⚠ ile kalır. */
export const sayfaCoz = (metin: string, kaynaklar: Kaynak[]): string => metin.replace(/\{\{\s*([^:}]+?)\s*::\s*([^:}]+?)\s*::\s*(\w+)\s*\}\}/g, (tam, kn: string, sn: string, op: string) => {
  const ks = kaynaklar.find((x) => x.ad === kn);
  const si = ks?.basliklar.indexOf(sn) ?? -1;
  if (!ks || si < 0 || !(op in ISLEMLER)) return `⚠ ${tam}`;
  return biçim(hesapla(ks.satirlar.map((r) => r[si] ?? null), op as Islem));
});
