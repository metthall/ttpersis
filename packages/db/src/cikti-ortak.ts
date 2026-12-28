/**
 * Bordro çıktılarının (PDF) saf ortak parçaları: veri biçimi, tutar/tarih yazımı ve firma anteti. Veritabanı ve Electron bağımlılığı yoktur;
 * masaüstü ile sunucu aynı şablonları (`cikti-sablon.ts`, `cikti-cikis.ts`) buradan besler, böylece iki yerin PDF'i aynı görünür.
 */
import { kurusa } from "./para.js";
import type { BordroDonemi, BordroSatiri, FirmaMarka } from "./tipler.js";

export const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

export interface CiktiFirma {
  kod: string;
  unvan: string;
  vergi_no: string | null;
  vergi_dairesi: string | null;
  adres: string | null;
}
export interface CiktiSube {
  id: number;
  kod: string;
  ad: string;
  sgk_sicil_no: string | null;
}
export interface CiktiPersonel {
  id: number;
  tc_kimlik_no: string | null;
  sgk_sicil_no: string | null;
  ise_giris: string;
  isten_cikis: string | null;
  gorev: string | null;
  iban: string | null;
  kanun_no: string | null;
  grup: string | null;
  engelli_derece: number | null;
}

export interface CiktiIzin { personel_id: number; tur: string; baslangic: string; bitis: string }
/** Bordroya onaylanan mesai (`mesai_onay`): dakikalar ve bordroya yazılan net tutar */
export interface CiktiMesaiOnayi { fazlaDk: number; tatilDk: number; tutarKurus: number }

export interface CiktiVerisi {
  firma: CiktiFirma;
  subeler: Map<number, CiktiSube>;
  personeller: Map<number, CiktiPersonel>;
  donem: BordroDonemi;
  baslik: string;
  antet: Antet;
  /** Aya değen izin kayıtları (personel id) */
  izinler: Map<number, CiktiIzin[]>;
  mesaiOnaylari: Map<number, CiktiMesaiOnayi>;
  /** Mesai kuralları ayarındaki çarpanlar (yüzde) */
  mesaiYuzde: { fazla: number; tatil: number };
  /** Tutarı brüt girilen ödeme tanımlarının adları */
  brutOdemeler: ReadonlySet<string>;
}

export function izinleriGrupla(satirlar: CiktiIzin[]): Map<number, CiktiIzin[]> {
  const m = new Map<number, CiktiIzin[]>();
  for (const i of satirlar) m.set(Number(i.personel_id), [...(m.get(Number(i.personel_id)) ?? []), i]);
  return m;
}

/** Motor sonucundaki metin tutarı kuruşa çevirir (toplamlar tam sayı kuruşla alınır). */
export function k(s: BordroSatiri, ...alanlar: string[]): number {
  const sonuc = (s.sonuc ?? {}) as Record<string, unknown>;
  return alanlar.reduce((t, a) => t + (sonuc[a] == null ? 0 : kurusa(String(sonuc[a]))), 0);
}

/** "123.45" -> 12345 */
export const kurusDegeri = (metin: string) => kurusa(metin);

const bicim = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Kuruş -> "1.234,56" (yalnız gösterim). */
export const tl = (kurus: number) => bicim.format(kurus / 100);
export const tlBos = (kurus: number) => (kurus ? tl(kurus) : "");
export const tarih = (t: string | null | undefined) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");

export function kacis(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export interface Kalem {
  ad: string;
  net: string;
  brut: string;
  sgkLi: boolean;
}
export const kalemler = (s: BordroSatiri) => ((s.sonuc as { kalemler?: Kalem[] } | null)?.kalemler ?? []);

export interface Antet {
  /** <style> içine eklenir; marka kiti boşsa "" */
  stil: string;
  /** Başlık yanına konur; logo yoksa "" */
  logoHtml: string;
  /** Sayfa altbilgisi (tek satır) */
  altBilgi: string;
}

export function antet(m: FirmaMarka): Antet {
  // renk veritabanında #RRGGBB olarak doğrulanmıştır
  const renk = m.renk
    ? `.ust { border-bottom-color: ${m.renk} !important; } h1, h2 { color: ${m.renk}; } h2 { border-bottom-color: ${m.renk} !important; }`
    : "";
  const logo = m.logo && m.logoTuru
    ? `.antet-logo { content: url("data:image/${m.logoTuru};base64,${Buffer.from(m.logo).toString("base64")}");
        max-height: 11mm; max-width: 36mm; object-fit: contain; margin-right: 3mm; flex: none; }`
    : "";
  return {
    stil: renk + logo,
    logoHtml: logo ? `<img class="antet-logo" alt="">` : "",
    altBilgi: (m.altBilgi ?? "").split("\n").map((s) => s.trim()).filter(Boolean).join("  ·  "),
  };
}
