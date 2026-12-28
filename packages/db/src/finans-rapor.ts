/**
 * Finans Excel tabloları (saf, veritabanından bağımsız): masaüstü (SQLite) ve sunucu (PostgreSQL) sürümü ekrandaki aynı veriden
 * aynı RaporTablosu'nu üretir; web istemcisi de Excel'i buradan kurup `rapor:excel`e verir.
 */
import type { BankaOdemeTuru, FinansOdemeDurumu, FinansOdemeTuru, FinansOzeti, MaasListesiVerisi, RaporTablosu } from "./tipler.js";

const iki = (n: number) => String(n).padStart(2, "0");
const tlYazi = (kurus: number) => (kurus / 100).toFixed(2);

export const TUR_ETIKETI: Record<FinansOdemeTuru, string> = {
  MAAS_1: "1. Maaş Ödemesi",
  MAAS_2: "2. Maaş (Mesai/Prim)",
  TAZMINAT: "Kıdem / Tazminat",
  ARABULUCULUK: "Arabuluculuk Vadesi",
  ARABULUCU_UCRET: "Arabulucu Ücreti",
  ICRA: "İcra / Nafaka",
  BES: "BES Kesintisi",
  SGK: "SGK Primi",
  MUHTASAR: "Muhtasar / Vergi",
  DIGER: "Diğer Ödeme",
};

export const DURUM_ETIKETI: Record<FinansOdemeDurumu, string> = {
  PLANLANDI: "Planlandı",
  ONAYLANDI: "Onaylandı",
  KISMI: "Kısmi Ödendi",
  ODENDI: "Ödendi",
  IPTAL: "İptal",
};

/** Excel çıktısı için RaporTablosu üretir. */
export function finansRaporTablosuOzetten(o: FinansOzeti): RaporTablosu {
  const satirlar = o.satirlar.map((s) => ({
    firma: s.firmaKod,
    vade: s.vadeTarihi,
    tur: TUR_ETIKETI[s.tur],
    donem: s.donem ?? "",
    baslik: s.baslik,
    alici: s.alici ?? "",
    iban: s.aliciIban ?? "",
    tutar: tlYazi(s.tutarKurus),
    odenen: tlYazi(s.odenenKurus),
    kalan: tlYazi(s.kalanKurus),
    durum: DURUM_ETIKETI[s.durum],
    odemeTarihi: s.odemeTarihi ?? "",
    banka: s.banka ?? "",
    dekont: s.dekontNo ?? "",
  }));
  return {
    baslik: "Finans Ödeme Planı",
    kolonlar: [
      { alan: "firma", baslik: "Firma", tur: "metin" },
      { alan: "vade", baslik: "Vade", tur: "tarih" },
      { alan: "tur", baslik: "Kategori", tur: "metin" },
      { alan: "donem", baslik: "Dönem", tur: "metin" },
      { alan: "baslik", baslik: "Açıklama / Başlık", tur: "metin" },
      { alan: "alici", baslik: "Alıcı", tur: "metin" },
      { alan: "iban", baslik: "IBAN", tur: "metin" },
      { alan: "tutar", baslik: "Planlanan", tur: "para" },
      { alan: "odenen", baslik: "Ödenen", tur: "para" },
      { alan: "kalan", baslik: "Kalan", tur: "para" },
      { alan: "durum", baslik: "Durum", tur: "metin" },
      { alan: "odemeTarihi", baslik: "Ödeme Tarihi", tur: "tarih" },
      { alan: "banka", baslik: "Banka", tur: "metin" },
      { alan: "dekont", baslik: "Dekont No", tur: "metin" },
    ],
    satirlar,
    toplam: {
      baslik: `Toplam (${o.satirlar.filter((x) => x.durum !== "IPTAL").length} aktif kalem)`,
      tutar: tlYazi(o.toplamPlanlananKurus),
      odenen: tlYazi(o.toplamOdenenKurus),
      kalan: tlYazi(o.toplamKalanKurus),
    },
    uyarilar: o.uyarilar,
  };
}


/** Maaş Listesi ekranından banka / şube bazlı veya hazır satırlar için Excel raporu üretir. */
export function maasListesiRaporTablosuVeriden(
  m: MaasListesiVerisi,
  yil: number,
  ay: number,
  odeme: BankaOdemeTuru = "BIRINCI",
  secenek?: { banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] },
): RaporTablosu {
  let filtreli = m.satirlar.filter((s) => s.odenecekKurus > 0);
  if (secenek?.banka) filtreli = filtreli.filter((s) => (s.bankaAdi ?? "(Banka Girilmemiş)") === secenek.banka);
  if (secenek?.sube) filtreli = filtreli.filter((s) => s.subeAdi === secenek.sube);
  if (secenek?.personelIdler) { const s = new Set(secenek.personelIdler); filtreli = filtreli.filter((x) => s.has(x.personelId)); }
  if (secenek?.sadeceHazir) filtreli = filtreli.filter((s) => s.durum === "HAZIR");

  const satirlar = filtreli.map((s) => ({
    sicil: s.sicilNo || "",
    personel: s.adSoyad,
    tc: s.tcKimlikNo ?? "",
    sube: s.subeAdi,
    banka: s.bankaAdi ?? "",
    iban: s.iban ?? "",
    tutar: tlYazi(s.odenecekKurus),
    aciklama: s.aciklama,
    durum: s.durumNotu,
  }));

  const toplamKurus = filtreli.reduce((t, s) => t + s.odenecekKurus, 0);
  const ekBaslik = [
    odeme === "BIRINCI" ? "1. Ödeme" : odeme === "IKINCI" ? "2. Ödeme" : "Toplam Net",
    secenek?.banka ?? null,
    secenek?.sube ?? null,
  ].filter(Boolean).join(" · ");

  return {
    baslik: `Maaş Listesi ${yil}/${iki(ay)} (${ekBaslik})`,
    kolonlar: [
      { alan: "sicil", baslik: "Sicil", tur: "metin" },
      { alan: "personel", baslik: "Ad Soyad", tur: "metin" },
      { alan: "tc", baslik: "TC Kimlik No", tur: "metin" },
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "banka", baslik: "Banka", tur: "metin" },
      { alan: "iban", baslik: "IBAN", tur: "metin" },
      { alan: "tutar", baslik: "Tutar", tur: "para" },
      { alan: "aciklama", baslik: "Açıklama", tur: "metin" },
      { alan: "durum", baslik: "Durum", tur: "metin" },
    ],
    satirlar,
    toplam: { personel: `${satirlar.length} kişi`, tutar: tlYazi(toplamKurus) },
    uyarilar: m.uyarilar,
  };
}

/** Maaş Çalışmaları'na salt okunur kaynak: maaş listesinden tablo. Kişisel veri azaltılır: TC kimlik no ve IBAN alınmaz. */
export function maasListesiKaynagi(v: MaasListesiVerisi): { basliklar: string[]; satirlar: Array<Array<string | number | null>> } {
  const TL = (kurus: number) => Math.round(kurus) / 100;
  const basliklar = ["Sicil", "Ad Soyad", "Şube", "Lokasyon", "Departman", "Banka", "Toplam net", "1. ödeme", "2. ödeme", "Ödenecek", "Durum", "Not"];
  const satirlar = v.satirlar.map((s) => [
    s.sicilNo, s.adSoyad, s.subeAdi, s.lokasyonAdi, s.departman, s.bankaAdi, TL(s.toplamNetKurus), TL(s.birinciKurus), TL(s.ikinciKurus), TL(s.odenecekKurus), s.durum, s.durumNotu || s.aciklama,
  ]);
  return { basliklar, satirlar };
}
