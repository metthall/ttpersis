/**
 * Haciz takip Excel'i (ay ay kesinti tablosu) çözümleyici — saf, veritabanına dokunmaz.
 *
 * Beklenen düzen (tek sayfa): başlık satırında "AD SOYADI", "İCRA BİLGİLERİ" (daire + dosya no tek hücrede, yanındaki sütun alacaklı ya da NAFAKA),
 * "Sicil No", "BORÇ MİKTARI", isteğe bağlı "ALINMA TARİHİ", "Sıra No", "İŞTEN ÇIKIŞ TARİHİ", "AÇIKLAMA", sonra aylık sütunlar
 * ("2024 EKİM" gibi yıllı; ilk blokta yılsız "TEMMUZ…ARALIK" sütunları `yilsizYil` yılına yazılır) ve "KALAN BORÇ".
 * Her satır bir dosyadır; kişi adı her dosya satırında yazar. Ad, TC, IBAN bu modülden loga ya da hata iletisine yazılmaz.
 */
import { sade } from "./ice-alanlar.js";

export interface GecmisKesinti { donem: string; tutarKurus: number }
export interface GecmisDosya {
  sayfa: string;
  satir: number;
  /** Kişi adı (eşleştirme için; çıktıda yalnız kullanıcıya gösterilir) */
  ad: string;
  sicil: string | null;
  lokasyon: string | null;
  tur: "HACİZ" | "NAFAKA";
  icraDairesi: string | null;
  dosyaNo: string | null;
  alacakli: string | null;
  toplamBorcKurus: number | null;
  /** Excel'deki "alınma tarihi" (YYYY-AA-GG) */
  alinmaTarihi: string | null;
  aciklama: string | null;
  kesintiler: GecmisKesinti[];
  /** Çözümleme sırasında bulunan sorunlar (satırı bozmaz) */
  uyarilar: string[];
  /** Satır alınamadıysa neden */
  hata: string | null;
}
export interface GecmisSayfa { dosyalar: GecmisDosya[]; genel: string[] }

export interface HamSayfa { basliklar: Array<string | null>; satirlar: Array<{ no: number; h: Array<string | number | null> }> }

const AYLAR: Record<string, number> = {
  ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12,
};

/** "2024 EKİM", " 2017NİSAN", "2022  HAZİRAN" → { yil, ay }; yılsız "TEMMUZ" → { yil: null, ay } */
export function aySutunu(baslik: string | null | undefined): { yil: number | null; ay: number } | null {
  if (!baslik) return null;
  const s = sade(String(baslik)).replace(/(\d)([a-z])/g, "$1 $2");
  const m = /^(?:(\d{4}) )?([a-z]+)$/.exec(s);
  if (!m) return null;
  const ay = AYLAR[m[2]!];
  return ay ? { yil: m[1] ? Number(m[1]) : null, ay } : null;
}

const tamSayiMi = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;
/** Excel hücresi → kuruş (en çok 2 ondalık); sayı değilse null */
export function kurusaCevir(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v * 100 + (tamSayiMi(v) ? 0 : 1e-7 * Math.sign(v)));
  if (typeof v === "string") {
    const t = v.trim().replace(/\s/g, "").replace(/₺|TL/gi, "");
    if (!t) return null;
    const n = /,\d{1,2}$/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  return null;
}

/** Excel seri günü (46290) ya da metin → "YYYY-AA-GG" */
export function tarihCevir(v: unknown): string | null {
  if (typeof v === "number" && v > 20_000 && v < 80_000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000).toISOString().slice(0, 10);
  if (typeof v === "string") {
    const t = v.trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t);
    if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  }
  return null;
}

/** "İzmir 15. İcra Müdürlüğü 2026/7376 E." → daire + dosya no; dosya no yoksa tümü daire */
export function dosyaNoAyir(metin: string): { icraDairesi: string | null; dosyaNo: string | null } {
  const t = metin.replace(/\s+/g, " ").trim();
  if (!t) return { icraDairesi: null, dosyaNo: null };
  const m = /^(.*?)\s*((?:19|20)\d{2}\s*\/\s*\d+(?:\s*[A-Za-zÇĞİÖŞÜçğıöşü.]{1,6})?\.?)\s*$/.exec(t);
  if (!m) return { icraDairesi: t, dosyaNo: null };
  return { icraDairesi: m[1]!.trim() || null, dosyaNo: m[2]!.replace(/\s*\/\s*/, "/").trim() };
}
/** Dosya no karşılaştırma anahtarı: "2026/7376 E." → "2026/7376" */
export const dosyaNoAnahtari = (d: string | null | undefined): string => {
  const m = /((?:19|20)\d{2})\s*\/\s*(\d+)/.exec(d ?? "");
  return m ? `${m[1]}/${Number(m[2])}` : "";
};

const hucreMetin = (v: unknown): string => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());

interface Sutunlar {
  ad: number; icra: number; sicil: number; borc: number; lokasyon: number; alinma: number; aciklama: number; kalan: number;
  aylar: Array<{ i: number; donem: string }>;
}

function sutunBul(basliklar: ReadonlyArray<string | null>, yilsizYil: number): { s: Sutunlar; genel: string[] } {
  const genel: string[] = [];
  const bul = (...desenler: RegExp[]): number => {
    for (const d of desenler) { const i = basliklar.findIndex((b) => b && d.test(sade(String(b)))); if (i >= 0) return i; }
    return -1;
  };
  const s: Sutunlar = {
    ad: bul(/^ad soyad/), icra: bul(/^icra bilgi/), sicil: bul(/^sicil/), borc: bul(/^borc mikta/), lokasyon: bul(/^lokasyon/),
    alinma: bul(/^alinma tarih/), aciklama: bul(/^aciklama/), kalan: bul(/^kalan borc/), aylar: [],
  };
  if (s.ad < 0) genel.push('"AD SOYADI" sütunu bulunamadı');
  if (s.icra < 0) genel.push('"İCRA BİLGİLERİ" sütunu bulunamadı');
  if (s.borc < 0) genel.push('"BORÇ MİKTARI" sütunu bulunamadı');
  let yil = yilsizYil;
  const gorulen = new Set<string>();
  basliklar.forEach((b, i) => {
    const a = aySutunu(b);
    if (!a) return;
    if (a.yil !== null) yil = a.yil;
    const donem = `${a.yil ?? yilsizYil}-${String(a.ay).padStart(2, "0")}`;
    if (gorulen.has(donem)) { genel.push(`"${hucreMetin(b)}" sütunu ${donem} dönemini ikinci kez veriyor; ilk sütun kullanıldı`); return; }
    gorulen.add(donem);
    s.aylar.push({ i, donem });
  });
  void yil;
  if (!s.aylar.length) genel.push("Aylık kesinti sütunu bulunamadı");
  return { s, genel };
}

export function gecmisCozumle(sayfaAdi: string, ham: HamSayfa, yilsizYil = 2016): GecmisSayfa {
  const { s, genel } = sutunBul(ham.basliklar, yilsizYil);
  const dosyalar: GecmisDosya[] = [];
  if (s.ad < 0 || s.icra < 0) return { dosyalar, genel };
  for (const r of ham.satirlar) {
    const ad = hucreMetin(r.h[s.ad]);
    const icraMetni = hucreMetin(r.h[s.icra]);
    const yan = hucreMetin(r.h[s.icra + 1]);
    const borcHam = s.borc >= 0 ? r.h[s.borc] : null;
    const kesintiVar = s.aylar.some((a) => kurusaCevir(r.h[a.i]));
    if (!ad && !icraMetni && !yan && !kesintiVar && (borcHam === null || borcHam === undefined || borcHam === "")) continue;
    const d: GecmisDosya = {
      sayfa: sayfaAdi, satir: r.no, ad, sicil: null, lokasyon: s.lokasyon >= 0 ? hucreMetin(r.h[s.lokasyon]) || null : null,
      tur: "HACİZ", icraDairesi: null, dosyaNo: null, alacakli: null, toplamBorcKurus: null, alinmaTarihi: null, aciklama: null,
      kesintiler: [], uyarilar: [], hata: null,
    };
    dosyalar.push(d);
    if (!ad) { d.hata = "Ad soyad boş"; continue; }
    const sicil = s.sicil >= 0 ? r.h[s.sicil] : null;
    d.sicil = sicil === null || sicil === undefined || sicil === "" ? null : (typeof sicil === "number" ? String(Math.round(sicil)) : String(sicil).trim());
    const ayri = dosyaNoAyir(icraMetni);
    d.icraDairesi = ayri.icraDairesi; d.dosyaNo = ayri.dosyaNo;
    if (/nafaka/i.test(yan) || /nafaka/i.test(icraMetni)) { d.tur = "NAFAKA"; d.alacakli = /^\s*(haciz\s+)?nafaka\s*$/i.test(yan) ? null : yan || null; } else d.alacakli = yan || null;
    if (!ayri.dosyaNo) d.uyarilar.push("Dosya numarası okunamadı");
    if (borcHam !== null && borcHam !== undefined && borcHam !== "") {
      const k = kurusaCevir(borcHam);
      if (k === null || k < 0) d.uyarilar.push("Borç miktarı sayı değil; boş bırakıldı"); else d.toplamBorcKurus = k;
    } else if (d.tur === "HACİZ") d.uyarilar.push("Borç miktarı boş");
    if (s.alinma >= 0) d.alinmaTarihi = tarihCevir(r.h[s.alinma]);
    if (s.aciklama >= 0) d.aciklama = hucreMetin(r.h[s.aciklama]) || null;
    for (const a of s.aylar) {
      const v = r.h[a.i];
      if (v === null || v === undefined || v === "") continue;
      const k = kurusaCevir(v);
      if (k === null) { d.uyarilar.push(`${a.donem}: "${hucreMetin(v).slice(0, 20)}" sayı değil; atlandı`); continue; }
      if (k === 0) continue;
      if (k < 0) { d.uyarilar.push(`${a.donem}: eksi tutar atlandı`); continue; }
      d.kesintiler.push({ donem: a.donem, tutarKurus: k });
    }
    d.kesintiler.sort((x, y) => x.donem.localeCompare(y.donem));
  }
  return { dosyalar, genel };
}
