/**
 * Belge Stüdyosu: alan ağacı ve örnek veri (UYDURMA; gerçek kişi verisi değildir).
 * `belge:alanlar` bazı satırlarda birden çok alanı "izin.tur / baslangic / bitis" biçiminde birleştirir; burada tek tek açılır.
 */
export interface AlanOgesi { ad: string; aciklama: string }
export interface AlanGrubu { grup: string; alanlar: AlanOgesi[] }

export function alanlariAc(liste: ReadonlyArray<{ alan: string; aciklama: string }>): AlanGrubu[] {
  const gruplar = new Map<string, AlanOgesi[]>();
  const ekle = (ad: string, aciklama: string) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(ad)) return;
    const g = ad.includes(".") ? ad.split(".")[0]! : "genel";
    gruplar.set(g, [...(gruplar.get(g) ?? []), { ad, aciklama }]);
  };
  for (const { alan, aciklama } of liste) {
    if (!alan.includes(" / ")) { ekle(alan.trim(), aciklama); continue; }
    const [ilk, ...geri] = alan.split(" / ").map((x) => x.trim());
    const onek = ilk!.split(".")[0]!;
    ekle(ilk!, aciklama);
    for (const g of geri) ekle(`${onek}.${g}`, aciklama);
  }
  return [...gruplar.entries()].map(([grup, alanlar]) => ({ grup, alanlar }));
}

export const GRUP_ADI: Record<string, string> = {
  genel: "Genel", belge: "Belge", firma: "Firma", sube: "Şube", lokasyon: "Lokasyon", personel: "Personel", izin: "İzin", avans: "Avans",
  cikis: "İşten çıkış", icra: "İcra / nafaka", arabuluculuk: "Arabuluculuk",
};

const ORNEK: Record<string, string> = {
  bugun: "25.12.2026",
  "belge.kod": "İK-FRM-01001", "belge.revizyon": "Rev 01", "belge.evrak_no": "2026-001",
  "firma.unvan": "Örnek Ticaret A.Ş.", "firma.adres": "Deneme Mah. 1. Cad. No: 1 İstanbul", "firma.vergi_dairesi": "Örnek VD", "firma.vergi_no": "1234567890",
  "firma.telefon": "0 212 000 00 00", "firma.eposta": "ik@ornek.test", "firma.logo": "[logo]", "firma.alt_bilgi": "Örnek Ticaret A.Ş. · ik@ornek.test",
  "sube.ad": "Merkez", "sube.sicil": "1 2345 00 00 0000000 000 00 00 000", "sube.il": "İstanbul", "lokasyon.ad": "Örnek Mağaza",
  "personel.sicil": "1042", "personel.ad": "Deniz", "personel.soyad": "Örnek", "personel.ad_soyad": "Deniz Örnek", "personel.tc": "10000000146",
  "personel.sgk_sicil": "10000000146", "personel.dogum_tarihi": "15.03.1990", "personel.dogum_yeri": "Ankara", "personel.baba_adi": "Ali", "personel.ana_adi": "Ayşe",
  "personel.adres": "Örnek Sok. 5/3 İstanbul", "personel.telefon": "0 500 000 00 00", "personel.gorev": "Satış danışmanı", "personel.departman": "Mağaza",
  "personel.ise_giris": "05.01.2025", "personel.isten_cikis": "", "personel.ucret": "40.000,00", "personel.ucret_yazi": "kırk bin Türk lirası",
  "personel.ucret_turu": "net", "personel.iban": "TR00 0000 0000 0000 0000 0000 00", "personel.banka": "Örnek Bank",
  "izin.tur": "Yıllık", "izin.baslangic": "01.06.2026", "izin.bitis": "05.06.2026", "izin.gun": "5", "izin.ise_donus": "08.06.2026", "izin.aciklama": "",
  "avans.tarih": "10.03.2026", "avans.tutar": "5.000,00", "avans.tutar_yazi": "beş bin Türk lirası", "avans.kesinti_ayi": "Mart 2026",
};
export const ornekDeger = (ad: string): string => ORNEK[ad] ?? `[${ad}]`;

/** Çip ve alan ağacında gösterilen Türkçe ad. Kaydedilen anahtar (ör. `personel.ad_soyad`) değişmez; yalnız görünüm. */
const ETIKET: Record<string, string> = {
  bugun: "Bugünün tarihi",
  "belge.kod": "Belge kodu", "belge.revizyon": "Revizyon no", "belge.evrak_no": "Evrak no",
  "firma.unvan": "Firma unvanı", "firma.adres": "Firma adresi", "firma.vergi_dairesi": "Vergi dairesi", "firma.vergi_no": "Vergi no",
  "firma.telefon": "Firma telefonu", "firma.eposta": "Firma e-postası", "firma.logo": "Firma logosu", "firma.alt_bilgi": "Altbilgi",
  "sube.ad": "Şube adı", "sube.sicil": "SGK işyeri sicil no", "sube.il": "Şube ili", "lokasyon.ad": "Çalışma lokasyonu",
  "personel.sicil": "Sicil no", "personel.ad": "Ad", "personel.soyad": "Soyad", "personel.ad_soyad": "Ad soyad", "personel.tc": "T.C. kimlik no",
  "personel.sgk_sicil": "SGK sicil no", "personel.dogum_tarihi": "Doğum tarihi", "personel.dogum_yeri": "Doğum yeri", "personel.baba_adi": "Baba adı",
  "personel.ana_adi": "Ana adı", "personel.adres": "Adres", "personel.telefon": "Telefon", "personel.gorev": "Görev", "personel.departman": "Departman",
  "personel.ise_giris": "İşe giriş tarihi", "personel.isten_cikis": "İşten çıkış tarihi", "personel.ucret": "Ücret", "personel.ucret_yazi": "Ücret (yazıyla)",
  "personel.ucret_turu": "Ücret türü", "personel.iban": "IBAN", "personel.banka": "Banka",
  "izin.tur": "İzin türü", "izin.baslangic": "İzin başlangıcı", "izin.bitis": "İzin bitişi", "izin.gun": "İzin günü", "izin.ise_donus": "İşe dönüş tarihi", "izin.aciklama": "İzin açıklaması",
  "avans.tarih": "Avans tarihi", "avans.tutar": "Avans tutarı", "avans.tutar_yazi": "Avans tutarı (yazıyla)", "avans.kesinti_ayi": "Avans kesinti ayı",
};
/** Tanımsız alan için teknik adın son parçasını okunur hale getirir ("vergi_no" → "Vergi no"). */
export const alanEtiketi = (ad: string): string => {
  if (ETIKET[ad]) return ETIKET[ad]!;
  const son = (ad.split(".").pop() ?? ad).replace(/_/g, " ");
  return son.charAt(0).toLocaleUpperCase("tr") + son.slice(1);
};
