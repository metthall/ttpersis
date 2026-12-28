/** Maaş Çalışmaları önizleme verisi: tümü uydurmadır (Personel A…, Örnek Firma A.Ş.). */
import type { Calisma, Sayfa, Stil } from "./formul";

export const BASLIKLAR = ["Sicil", "Ad Soyad", "Firma", "Departman", "Net maaş (1. ödeme)", "2. ödeme (prim/mesai)", "Ek ödeme (yan hak)", "Kesinti (avans/icra)", "Ödenecek toplam", "Ödeme yöntemi", "Yönetime gizli", "Not"];
export const GIZLI_SUTUN = 10;
export const AD_SUTUN = 1;

const FIRMALAR = ["Örnek Firma A.Ş.", "Örnek Mağazacılık Ltd.", "Örnek Lojistik A.Ş."];
const DEPARTMAN = ["Mağaza", "Mağaza", "Depo", "Merkez", "Mağaza", "Depo", "Merkez", "Yönetim"];

interface Kisi { net: number; f: number; g: number; h: number; yontem: string; gizli: boolean; not: string }
function kisiler(): Kisi[] {
  const out: Kisi[] = [];
  for (let i = 0; i < 24; i++) {
    const yonetici = i === 9 || i === 15 || i === 21;
    out.push({
      net: yonetici ? 95000 + (i % 3) * 12500 : 28075 + ((i * 1377) % 9)* 1850,
      f: yonetici ? 25000 : (i % 3 === 0 ? 3200 + i * 90 : 0),
      g: i % 4 === 0 ? 1500 : i % 5 === 0 ? 2250 : 0,
      h: i % 6 === 0 ? 5000 : i % 7 === 0 ? 1800 : 0,
      yontem: i === 11 ? "Elden" : "Banka",
      gizli: yonetici,
      not: i === 3 ? "Avans mahsubu Aralık'ta bitiyor" : i === 14 ? "Zam bekliyor" : "",
    });
  }
  return out;
}

const tlStil: Stil = { bicim: "tl" };
const baslikStil: Stil = { b: true, bg: "#e2e8f0" };

export function tohumCalisma(): Calisma {
  const ks = kisiler();
  const ham: string[][] = [[...BASLIKLAR]];
  const stil: (Stil | undefined)[][] = [BASLIKLAR.map(() => ({ ...baslikStil }))];
  ks.forEach((k, i) => {
    const r = i + 2;
    ham.push([
      `S-${String(i + 1).padStart(3, "0")}`, `Personel ${String.fromCharCode(65 + i)}`, FIRMALAR[i % 3]!, DEPARTMAN[i % DEPARTMAN.length]!,
      String(k.net), String(k.f || ""), String(k.g || ""), String(k.h || ""), `=E${r}+F${r}+G${r}-H${r}`, k.yontem, k.gizli ? "Evet" : "", k.not,
    ]);
    stil.push([undefined, undefined, undefined, undefined, tlStil, tlStil, tlStil, tlStil, { bicim: "tl", b: true }, undefined, undefined, undefined]);
  });
  const son = ks.length + 1;
  const tp = (c: string) => `=TOPLA(${c}2:${c}${son})`;
  ham.push(["", "TOPLAM", "", "", tp("E"), tp("F"), tp("G"), tp("H"), tp("I"), "", "", ""]);
  const t: Stil = { b: true, bg: "#fef3c7", bicim: "tl" };
  stil.push([{ bg: "#fef3c7" }, { b: true, bg: "#fef3c7" }, { bg: "#fef3c7" }, { bg: "#fef3c7" }, t, t, t, t, t, { bg: "#fef3c7" }, { bg: "#fef3c7" }, { bg: "#fef3c7" }]);

  const maaslar: Sayfa = { ad: "Maaslar", etiket: "Maaşlar", ham, stil, genislik: [70, 130, 170, 100, 130, 130, 120, 120, 130, 100, 100, 220], renk: "mercan", ikon: "tablo" };

  const m = (c: string) => `Maaslar!${c}${son + 1}`;
  const aralik = (c: string) => `Maaslar!${c}2:${c}${son}`;
  const oz: string[][] = [
    ["Kasım 2026 maaş özeti", "", ""],
    ["Kalem", "Tutar", "Açıklama"],
    ["Personel sayısı", `=BAG_DEG_DOLU_SAY(${aralik("B")})`, "Gizli satırlar dahil"],
    ["1. ödeme toplamı", `=${m("E")}`, ""],
    ["2. ödeme toplamı", `=${m("F")}`, "Prim / mesai"],
    ["Ek ödemeler", `=${m("G")}`, "Yan haklar"],
    ["Kesintiler", `=${m("H")}`, "Avans / icra"],
    ["Ödenecek toplam", `=${m("I")}`, "Banka + elden"],
    ["Yönetime gizli (ödenecek)", `=ETOPLA(GizliBayrak;"Evet";Odenecek)`, "Satırlar gizli, tutar toplamda (adlandırılmış aralıklarla)"],
    ["Yönetime gösterilen", "=B8-B9", ""],
    ["", "", ""],
    ["Firma kırılımı", "", ""],
    ...FIRMALAR.map((f) => [f, `=ETOPLA(${aralik("C")};"${f}";${aralik("I")})`, ""]),
    ["Kırılım farkı (0 olmalı)", "=B8-TOPLA(B13:B15)", "Kontrol"],
  ];
  const ozStil: (Stil | undefined)[][] = oz.map(() => [undefined, { bicim: "tl" as const }, undefined]);
  ozStil[0] = [{ b: true }, undefined, undefined];
  ozStil[1] = [{ ...baslikStil }, { ...baslikStil }, { ...baslikStil }];
  ozStil[2] = [undefined, { bicim: "genel" }, undefined];
  ozStil[7] = [{ b: true }, { b: true, bicim: "tl" }, undefined];
  ozStil[11] = [{ b: true }, undefined, undefined];
  const yon: Sayfa = { ad: "Yonetim", etiket: "Yönetim özeti", ham: oz, stil: ozStil, genislik: [210, 140, 220], renk: "mavi", ikon: "liste" };
  const adlar = [
    { ad: "NetMaas", basvuru: aralik("E") },
    { ad: "Odenecek", basvuru: aralik("I") },
    { ad: "GizliBayrak", basvuru: aralik("K") },
    { ad: "FirmaAdi", basvuru: aralik("C") },
  ];
  return { sayfalar: [maaslar, yon], adlar };
}

/** Eski sürümler: aynı çalışmanın farklı anları. */
export function eskiSurum(no: 1 | 2): Calisma {
  const c = tohumCalisma();
  const m = c.sayfalar[0]!.ham;
  if (no === 1) {
    for (let r = 1; r <= 24; r++) { m[r]![5] = ""; m[r]![7] = ""; }
    m[5]![4] = "29500";
  } else {
    m[5]![4] = "31000";
    m[12]![4] = "33250";
    m[12]![11] = "Zam sonrası";
    m[10]![7] = "";
  }
  return c;
}

export interface Surum { id: string; ad: string; tarih: string; yazar: string; not: string; etiket: "Aktif" | "Yönetime sunuldu" | "Arşiv"; anlik: Calisma }
export interface Gorunum { id: string; ad: string; aciklama: string; gizliSutunlar: number[]; gizliSatirlariSakla: boolean }

export const GORUNUMLER: Gorunum[] = [
  { id: "tam", ad: "Muhasebe (tam)", aciklama: "Tüm sütunlar ve tüm satırlar; ödeme listesi bu görünümden çıkar.", gizliSutunlar: [], gizliSatirlariSakla: false },
  { id: "yonetim", ad: "Yönetim", aciklama: "Gizli işaretli satırlar tek “Diğer” satırında toplanır; sicil, yöntem ve not sütunları saklanır.", gizliSutunlar: [0, 9, 11], gizliSatirlariSakla: true },
  { id: "banka", ad: "Banka ödemesi", aciklama: "Yalnız ad, firma ve ödenecek tutar; gizli satırlar dahil (ödeme yapılacağı için).", gizliSutunlar: [0, 3, 4, 5, 6, 7, 11], gizliSatirlariSakla: false },
];
