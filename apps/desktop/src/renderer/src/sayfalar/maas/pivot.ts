/** Pivot hesabı ve adlandırılmış aralık yardımcıları (Maaş Çalışmaları önizlemesi, bellek içi). */
import { Hesaplayici, adres, bicimle, sutunAdi, type Bicim, type Calisma, type Deger, type PivotIslem, type PivotTanim } from "./formul";
import { islevBul, normAd } from "./yardim";

const sutunNo = (ad: string): number => ad.toUpperCase().split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export interface Kutu { sy: number; r1: number; c1: number; r2: number; c2: number }

/** "Maaslar!A1:L25", "Maaslar!B3" ya da (sayfa verilmişse) "A1:L25" biçimini çözer. */
export function basvuruCoz(c: Calisma, metin: string, varsayilanSayfa = 0): Kutu | null {
  const m = /^(?:([A-Za-z_][A-Za-z0-9_]*)!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(metin.trim());
  if (!m) return null;
  const sy = m[1] ? c.sayfalar.findIndex((s) => s.ad.toLowerCase() === m[1]!.toLowerCase()) : varsayilanSayfa;
  if (sy < 0) return null;
  const c1 = sutunNo(m[2]!), r1 = Number(m[3]) - 1;
  const c2 = m[4] ? sutunNo(m[4]) : c1, r2 = m[5] ? Number(m[5]) - 1 : r1;
  return { sy, r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
}

export const basvuruYaz = (c: Calisma, k: Kutu): string => {
  const ad = c.sayfalar[k.sy]?.ad ?? "?";
  const bas = adres(k.r1, k.c1);
  return k.r1 === k.r2 && k.c1 === k.c2 ? `${ad}!${bas}` : `${ad}!${bas}:${adres(k.r2, k.c2)}`;
};

/** Ad geçerli mi? Hata metni ya da null. */
export function adHatasi(c: Calisma, ad: string, haricAd?: string): string | null {
  const t = ad.trim();
  if (!t) return "Ad boş olamaz.";
  if (!/^[A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_]*$/.test(t)) return "Ad harf ya da _ ile başlamalı; harf, rakam ve _ içerebilir.";
  if (/^[A-Za-z]{1,3}\d+$/.test(t)) return "Ad bir hücre adresine benzemesin (örn. NET2).";
  if (islevBul(t) || ["DOGRU", "YANLIS", "TRUE", "FALSE"].includes(normAd(t))) return "Ad bir işlev adı olamaz.";
  if (c.adlar?.some((x) => normAd(x.ad) === normAd(t) && x.ad !== haricAd)) return "Bu ad zaten var.";
  return null;
}

export const ISLEM_ADI: Record<PivotIslem, string> = { toplam: "Toplam", say: "Say", ortalama: "Ortalama", min: "En küçük", max: "En büyük" };

export interface PivotSonuc {
  basliklar: string[];
  /** Kaynak aralığın başlık satırı (alan seçimi için). */
  alanlar: string[];
  satirlar: Array<{ etiket: string; hucreler: Deger[]; toplam: Deger }>;
  altToplam: { hucreler: Deger[]; toplam: Deger };
  bicim: Bicim;
  hata?: string;
  kaynakSayfa: number;
}

const anahtarSirala = (a: string, b: string) => {
  const x = Number(a.replace(/\./g, "").replace(",", ".")), y = Number(b.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(x) && Number.isFinite(y) && a.trim() !== "" && b.trim() !== "" ? x - y : a.localeCompare(b, "tr");
};

/** Pivotu mevcut hücre değerlerinden hesaplar. `gizliSutun`: kaynak sayfada "Evet" işaretli satırları ayıklamak için (null = ayıklama yok). */
export function pivotHesapla(c: Calisma, hesap: Hesaplayici, t: PivotTanim, gizliSutun: number | null): PivotSonuc {
  const bos: PivotSonuc = { basliklar: [], alanlar: [], satirlar: [], altToplam: { hucreler: [], toplam: null }, bicim: "genel", kaynakSayfa: 0 };
  const k = basvuruCoz(c, t.kaynak);
  if (!k || k.r2 <= k.r1) return { ...bos, hata: "Kaynak aralık çözülemedi (başlık + en az bir veri satırı gerekli)." };
  const sayfa = c.sayfalar[k.sy]!;
  const alanlar = Array.from({ length: k.c2 - k.c1 + 1 }, (_, i) => bicimle(hesap.deger(k.sy, k.r1, k.c1 + i)) || `Sütun ${sutunAdi(k.c1 + i)}`);
  const sonuc = { ...bos, alanlar, kaynakSayfa: k.sy };
  if (t.satir >= alanlar.length || t.deger >= alanlar.length || (t.sutun !== null && t.sutun >= alanlar.length)) return { ...sonuc, hata: "Seçilen alan kaynak aralıkta yok." };
  const degerBicim = t.islem === "say" ? "genel" : sayfa.stil[k.r1 + 1]?.[k.c1 + t.deger]?.bicim ?? "genel";

  type Kova = { toplam: number; say: number; min: number; max: number };
  const yeni = (): Kova => ({ toplam: 0, say: 0, min: Infinity, max: -Infinity });
  const ekle = (b: Kova, v: Deger) => {
    if (t.islem === "say") { if (v !== null && v !== "") b.say++; return; }
    if (typeof v !== "number") return;
    b.toplam += v; b.say++; b.min = Math.min(b.min, v); b.max = Math.max(b.max, v);
  };
  const sonucDeger = (b: Kova): Deger => {
    if (t.islem === "say") return b.say;
    if (!b.say) return t.islem === "toplam" ? 0 : null;
    return t.islem === "toplam" ? b.toplam : t.islem === "ortalama" ? b.toplam / b.say : t.islem === "min" ? b.min : b.max;
  };

  const satirKeys = new Set<string>(), sutunKeys = new Set<string>();
  const hucre = new Map<string, Kova>();
  const satirToplam = new Map<string, Kova>(), sutunToplam = new Map<string, Kova>();
  const genel = yeni();
  for (let r = k.r1 + 1; r <= k.r2; r++) {
    const ilkDeger = bicimle(hesap.deger(k.sy, r, k.c1));
    const hepsi = Array.from({ length: alanlar.length }, (_, i) => bicimle(hesap.deger(k.sy, r, k.c1 + i)));
    if (hepsi.some((h) => normAd(h) === "TOPLAM") || ilkDeger === "TOPLAM") continue;
    if (!t.gizliDahil && gizliSutun !== null && k.sy === 0 && String(sayfa.ham[r]?.[gizliSutun] ?? "").trim().toLowerCase() === "evet") continue;
    const sk = hepsi[t.satir]!.trim();
    if (!sk) continue;
    const ck = t.sutun === null ? "" : hepsi[t.sutun]!.trim() || "(boş)";
    const v = hesap.deger(k.sy, r, k.c1 + t.deger);
    satirKeys.add(sk); if (t.sutun !== null) sutunKeys.add(ck);
    const al = <K,>(m: Map<K, Kova>, key: K) => { let b = m.get(key); if (!b) { b = yeni(); m.set(key, b); } return b; };
    ekle(al(hucre, `${sk}\u0000${ck}`), v); ekle(al(satirToplam, sk), v); ekle(al(sutunToplam, ck), v); ekle(genel, v);
  }
  const sk = [...satirKeys].sort(anahtarSirala);
  const ck = t.sutun === null ? [""] : [...sutunKeys].sort(anahtarSirala);
  const bosKova = yeni();
  return {
    ...sonuc,
    basliklar: [alanlar[t.satir]!, ...(t.sutun === null ? [`${ISLEM_ADI[t.islem]} · ${alanlar[t.deger]}`] : ck), ...(t.sutun === null ? [] : ["Genel"])],
    satirlar: sk.map((s) => ({
      etiket: s,
      hucreler: ck.map((c2) => sonucDeger(hucre.get(`${s}\u0000${c2}`) ?? bosKova)),
      toplam: sonucDeger(satirToplam.get(s) ?? bosKova),
    })),
    altToplam: { hucreler: ck.map((c2) => sonucDeger(sutunToplam.get(c2) ?? bosKova)), toplam: sonucDeger(genel) },
    bicim: degerBicim,
  };
}
