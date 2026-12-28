/**
 * Belgeler: saf yardımcılar (veritabanına dokunmaz) — şablon değişkenleri listesi, tarih/TL/yazı biçimleri.
 * Masaüstü (`belge.ts`) ve sunucu (`apps/server/src/rpc/belge.ts`) aynı kodu kullanır.
 */
import { D } from "@bordro/motor";
export { iseDonus } from "./tatil.js";

export const BELGE_TURLERI = ["İŞ SÖZLEŞMESİ", "İZİN FORMU", "AVANS MAKBUZU", "İBRANAME", "İŞTEN ÇIKIŞ", "HUKUKİ", "DİĞER"] as const;
export const OZLUK_TURLERI = ["SÖZLEŞME", "KİMLİK", "DİPLOMA / SERTİFİKA", "SAĞLIK RAPORU", "İZİN", "AVANS", "ÇIKIŞ", "HUKUKİ", "ÜRETİLEN BELGE", "DİĞER"] as const;

/** Şablonlarda kullanılabilen değişkenler (ekranda yardım listesi). */
export const BELGE_ALANLARI: ReadonlyArray<{ alan: string; aciklama: string }> = [
  { alan: "bugun", aciklama: "Bugünün tarihi (GG.AA.YYYY)" },
  { alan: "firma.unvan", aciklama: "Firma unvanı" }, { alan: "firma.adres", aciklama: "Firma adresi" },
  { alan: "firma.vergi_dairesi", aciklama: "Vergi dairesi" }, { alan: "firma.vergi_no", aciklama: "Vergi no" },
  { alan: "firma.telefon", aciklama: "Firma telefonu" }, { alan: "firma.eposta", aciklama: "Firma e-postası" },
  { alan: "firma.logo", aciklama: "Firma logosu (marka kiti)" }, { alan: "firma.alt_bilgi", aciklama: "Altbilgi (marka kiti)" },
  { alan: "sube.ad", aciklama: "Şube (SGK işyeri) adı" }, { alan: "sube.sicil", aciklama: "SGK işyeri sicil no" },
  { alan: "sube.il", aciklama: "Şube ili" }, { alan: "lokasyon.ad", aciklama: "Çalışma lokasyonu" },
  { alan: "personel.sicil", aciklama: "Sicil (kayıt) no" }, { alan: "personel.ad", aciklama: "Ad" },
  { alan: "personel.soyad", aciklama: "Soyad" }, { alan: "personel.ad_soyad", aciklama: "Ad soyad" },
  { alan: "personel.tc", aciklama: "T.C. kimlik no" }, { alan: "personel.sgk_sicil", aciklama: "SGK sicil no" },
  { alan: "personel.dogum_tarihi", aciklama: "Doğum tarihi" }, { alan: "personel.dogum_yeri", aciklama: "Doğum yeri" },
  { alan: "personel.baba_adi", aciklama: "Baba adı" }, { alan: "personel.ana_adi", aciklama: "Ana adı" },
  { alan: "personel.adres", aciklama: "Adres" }, { alan: "personel.telefon", aciklama: "Telefon" },
  { alan: "personel.gorev", aciklama: "Görev / unvan" }, { alan: "personel.departman", aciklama: "Departman" },
  { alan: "personel.ise_giris", aciklama: "İşe giriş tarihi" }, { alan: "personel.isten_cikis", aciklama: "İşten çıkış tarihi" },
  { alan: "personel.ucret", aciklama: "Ücret (40.000,00)" }, { alan: "personel.ucret_yazi", aciklama: "Ücret yazıyla" },
  { alan: "personel.ucret_turu", aciklama: "net / brüt" }, { alan: "personel.iban", aciklama: "IBAN" },
  { alan: "personel.banka", aciklama: "Banka adı" },
  { alan: "izin.tur / baslangic / bitis / gun / ise_donus / aciklama", aciklama: "Seçilen izin kaydı (ise_donus = işbaşı tarihi)" },
  { alan: "izin.form_no", aciklama: "İzin form numarası (yıllık ve alacak izin, sunucu sürümü); şablonda bu alan yoksa belgenin başına yazılır" },
  { alan: "izin.kullanim / isbasi / odeme_ayi", aciklama: "İzin kullanım tipi (İzin / Ödeme), işbaşı tarihi, ödeme ayı (sunucu sürümü)" },
  { alan: "avans.tarih / tutar / tutar_yazi / kesinti_ayi / aciklama", aciklama: "Seçilen avans kaydı" },
  { alan: "cikis.tarih / kod / neden / kidem / ihbar / ihbar_gun / izin_ucreti / toplam / toplam_yazi", aciklama: "İşten çıkış kaydı" },
  { alan: "icra.tur / daire / dosya_no / alacakli / sira / toplam_borc / kesilen / kalan / teblig_tarihi / cevap_son_tarihi / iban", aciklama: "Seçilen icra / nafaka dosyası" },
  { alan: "arabuluculuk.basvuru_tarihi / arabulucu / dosya_no / toplanti_tarihi / durum / bordro_donemi / ucret_payi / ucret / anlasma_tarihi / hakedis_toplam / kesinti_toplam / anlasma_tutar / anlasma_tutar_yazi / kalemler_ozet / vadeler_ozet / odeme_vadesi / odeme_tarihi", aciklama: "Seçilen arabuluculuk kaydı" },
];

/* ------------------------------------------------------------------ biçim */

export const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** "2026-03-05" → "05.03.2026"; boş → "". */
export function tarihTr(t: string | null | undefined): string {
  if (!t) return "";
  const [y, a, g] = t.slice(0, 10).split("-");
  return g ? `${g}.${a}.${y}` : t;
}

/** "40000.5" → "40.000,50". */
export function tlMetin(v: string | number): string {
  const [tam, kesir] = D(v).toFixed(2).split(".") as [string, string];
  const neg = tam.startsWith("-");
  const r = (neg ? tam.slice(1) : tam).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${r},${kesir}`;
}

const BIR = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const ON = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const BUYUK = ["", "bin", "milyon", "milyar", "trilyon"];

function ucHane(n: number): string {
  const y = Math.floor(n / 100);
  const o = Math.floor((n % 100) / 10);
  const b = n % 10;
  return [y ? (y === 1 ? "yüz" : `${BIR[y]} yüz`) : "", ON[o], BIR[b]].filter(Boolean).join(" ");
}

/** Tam sayıyı Türkçe yazıya çevirir ("1001" → "bin bir"). */
export function sayiYazi(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error("Geçersiz sayı");
  if (n === 0) return "sıfır";
  const parcalar: string[] = [];
  let i = 0;
  let k = Math.floor(n);
  while (k > 0) {
    const h = k % 1000;
    if (h) parcalar.unshift(i === 1 && h === 1 ? "bin" : [ucHane(h), BUYUK[i]].filter(Boolean).join(" "));
    k = Math.floor(k / 1000);
    i++;
  }
  return parcalar.join(" ");
}

/** "1250.50" → "bin iki yüz elli Türk lirası elli kuruş". */
export function tutarYazi(v: string | number): string {
  const [tam, kesir] = D(v).toFixed(2).split(".") as [string, string];
  const tl = `${sayiYazi(Number(tam))} Türk lirası`;
  return Number(kesir) ? `${tl} ${sayiYazi(Number(kesir))} kuruş` : tl;
}

export const iban4 = (iban: string | null) => (iban ? iban.replace(/\s/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim() : "");


