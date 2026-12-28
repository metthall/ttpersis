/**
 * Maaş Çalışmaları işlev kataloğu: otomatik tamamlama, parametre ipucu ve açıklama için tek kaynak.
 * `tr` Türkçe ad (varsayılan), `en` İngilizce eşdeğer (aynı işlevi çağırır), `kod` motor içi kimlik.
 * Parametreler `;` ile ayrılır; "..." sonrası tekrar eder, "[x]" isteğe bağlıdır.
 */
export interface Islev {
  tr: string;
  en: string;
  kod: string;
  grup: "Matematik" | "İstatistik" | "Mantık" | "Arama" | "Metin" | "Bilgi" | "Tarih";
  parametreler: string[];
  aciklama: string;
  ornek: string;
}

const i = (tr: string, en: string, grup: Islev["grup"], parametreler: string[], aciklama: string, ornek: string): Islev => ({ tr, en, kod: en === "AVERAGE" ? "AVG" : en, grup, parametreler, aciklama, ornek });

export const ISLEVLER: Islev[] = [
  i("TOPLA", "SUM", "Matematik", ["sayı1", "[sayı2]", "..."], "Sayıları ve aralıklardaki sayıları toplar.", "=TOPLA(E2:E25)"),
  i("ETOPLA", "SUMIF", "Matematik", ["aralık", "ölçüt", "[toplam_aralığı]"], "Ölçüte uyan satırların toplam aralığındaki değerlerini toplar.", '=ETOPLA(C2:C25;"Örnek Firma A.Ş.";I2:I25)'),
  i("ÇOKETOPLA", "SUMIFS", "Matematik", ["toplam_aralığı", "ölçüt_aralığı1", "ölçüt1", "..."], "Birden fazla ölçütün hepsini sağlayan satırları toplar.", '=ÇOKETOPLA(I2:I25;C2:C25;"Örnek Firma A.Ş.";D2:D25;"Depo")'),
  i("TOPLA.ÇARPIM", "SUMPRODUCT", "Matematik", ["aralık1", "aralık2", "..."], "Aralıkları satır satır çarpıp çarpımları toplar.", "=TOPLA.ÇARPIM(E2:E25;F2:F25)"),
  i("YUVARLA", "ROUND", "Matematik", ["sayı", "basamak"], "Sayıyı belirtilen ondalık basamağa yuvarlar.", "=YUVARLA(I2*0,15;2)"),
  i("YUKARIYUVARLA", "ROUNDUP", "Matematik", ["sayı", "basamak"], "Sayıyı sıfırdan uzağa, belirtilen basamağa yuvarlar.", "=YUKARIYUVARLA(I2;0)"),
  i("AŞAĞIYUVARLA", "ROUNDDOWN", "Matematik", ["sayı", "basamak"], "Sayıyı sıfıra doğru, belirtilen basamağa yuvarlar.", "=AŞAĞIYUVARLA(I2;0)"),
  i("TAMSAYI", "INT", "Matematik", ["sayı"], "Sayıyı en yakın küçük tam sayıya indirir.", "=TAMSAYI(I2)"),
  i("MOD", "MOD", "Matematik", ["sayı", "bölen"], "Bölme işleminin kalanını verir.", "=MOD(I2;1000)"),
  i("MUTLAK", "ABS", "Matematik", ["sayı"], "Sayının mutlak değerini verir.", "=MUTLAK(H2)"),
  i("KAREKÖK", "SQRT", "Matematik", ["sayı"], "Sayının karekökünü verir.", "=KAREKÖK(16)"),
  i("ORTALAMA", "AVERAGE", "İstatistik", ["sayı1", "[sayı2]", "..."], "Sayıların aritmetik ortalamasını verir (boş ve metin hücreler sayılmaz).", "=ORTALAMA(E2:E25)"),
  i("MİN", "MIN", "İstatistik", ["sayı1", "[sayı2]", "..."], "En küçük değeri verir.", "=MİN(E2:E25)"),
  i("MAK", "MAX", "İstatistik", ["sayı1", "[sayı2]", "..."], "En büyük değeri verir.", "=MAK(E2:E25)"),
  i("BÜYÜK", "LARGE", "İstatistik", ["aralık", "k"], "Aralıktaki k. en büyük değeri verir.", "=BÜYÜK(I2:I25;3)"),
  i("KÜÇÜK", "SMALL", "İstatistik", ["aralık", "k"], "Aralıktaki k. en küçük değeri verir.", "=KÜÇÜK(I2:I25;1)"),
  i("BAĞ_DEĞ_SAY", "COUNT", "İstatistik", ["değer1", "[değer2]", "..."], "Aralıktaki sayısal hücreleri sayar.", "=BAĞ_DEĞ_SAY(E2:E25)"),
  i("BAĞ_DEĞ_DOLU_SAY", "COUNTA", "İstatistik", ["değer1", "[değer2]", "..."], "Aralıktaki boş olmayan hücreleri sayar.", "=BAĞ_DEĞ_DOLU_SAY(B2:B25)"),
  i("EĞERSAY", "COUNTIF", "İstatistik", ["aralık", "ölçüt"], "Ölçüte uyan hücreleri sayar.", '=EĞERSAY(K2:K25;"Evet")'),
  i("ÇOKEĞERSAY", "COUNTIFS", "İstatistik", ["ölçüt_aralığı1", "ölçüt1", "..."], "Birden fazla ölçütün hepsine uyan satırları sayar.", '=ÇOKEĞERSAY(C2:C25;"Örnek Firma A.Ş.";J2:J25;"Banka")'),
  i("EĞER", "IF", "Mantık", ["koşul", "doğruysa", "[yanlışsa]"], "Koşul doğruysa ilk, yanlışsa ikinci değeri verir.", '=EĞER(I2>50000;"Yüksek";"Normal")'),
  i("EĞERHATA", "IFERROR", "Mantık", ["değer", "hata_değeri"], "Değer hataysa belirtilen değeri, değilse değerin kendisini verir.", "=EĞERHATA(E2/F2;0)"),
  i("VE", "AND", "Mantık", ["koşul1", "[koşul2]", "..."], "Tüm koşullar doğruysa DOĞRU verir.", "=VE(E2>0;J2=\"Banka\")"),
  i("YADA", "OR", "Mantık", ["koşul1", "[koşul2]", "..."], "Koşullardan biri doğruysa DOĞRU verir.", "=YADA(K2=\"Evet\";I2>90000)"),
  i("DEĞİL", "NOT", "Mantık", ["koşul"], "DOĞRU ile YANLIŞ'ı tersine çevirir.", '=DEĞİL(K2="Evet")'),
  i("DÜŞEYARA", "VLOOKUP", "Arama", ["aranan", "tablo", "sütun_no", "[yaklaşık]"], "Tablonun ilk sütununda arar, bulunan satırın istenen sütununu verir. Tam eşleşme için son bağımsız değişken YANLIŞ.", "=DÜŞEYARA(\"S-005\";A2:L25;5;YANLIŞ)"),
  i("BİRLEŞTİR", "CONCAT", "Metin", ["metin1", "[metin2]", "..."], "Metinleri art arda ekler.", '=BİRLEŞTİR(B2;" · ";C2)'),
  i("SOL", "LEFT", "Metin", ["metin", "[karakter]"], "Metnin başından karakter alır.", "=SOL(B2;5)"),
  i("SAĞ", "RIGHT", "Metin", ["metin", "[karakter]"], "Metnin sonundan karakter alır.", "=SAĞ(A2;3)"),
  i("PARÇAAL", "MID", "Metin", ["metin", "başlangıç", "karakter"], "Metnin ortasından karakter alır.", "=PARÇAAL(B2;3;4)"),
  i("UZUNLUK", "LEN", "Metin", ["metin"], "Metindeki karakter sayısını verir.", "=UZUNLUK(B2)"),
  i("BÜYÜKHARF", "UPPER", "Metin", ["metin"], "Metni büyük harfe çevirir.", "=BÜYÜKHARF(B2)"),
  i("KÜÇÜKHARF", "LOWER", "Metin", ["metin"], "Metni küçük harfe çevirir.", "=KÜÇÜKHARF(B2)"),
  i("KIRP", "TRIM", "Metin", ["metin"], "Baştaki, sondaki ve fazla boşlukları siler.", "=KIRP(L2)"),
  i("EBOŞSA", "ISBLANK", "Bilgi", ["değer"], "Hücre boşsa DOĞRU verir.", "=EBOŞSA(L2)"),
  i("ESAYIYSA", "ISNUMBER", "Bilgi", ["değer"], "Değer sayıysa DOĞRU verir.", "=ESAYIYSA(E2)"),
  i("BUGÜN", "TODAY", "Tarih", [], "Bugünün tarihini gg.aa.yyyy olarak verir.", "=BUGÜN()"),
];

const ASCII: Record<string, string> = { Ç: "C", Ğ: "G", İ: "I", I: "I", Ö: "O", Ş: "S", Ü: "U", ç: "C", ğ: "G", ı: "I", i: "I", ö: "O", ş: "S", ü: "U" };
/** Ad karşılaştırması için: Türkçe harfler ASCII'ye, küçük harf büyüğe. */
export const normAd = (s: string) => s.split("").map((ch) => ASCII[ch] ?? ch.toUpperCase()).join("");

/** normAd(ad) -> motor kodu (hem Türkçe hem İngilizce ad). */
export const ISLEV_KODU: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const f of ISLEVLER) { m[normAd(f.tr)] = f.kod; m[normAd(f.en)] = f.kod; }
  m[normAd("BAG_DEG_SAY")] = "COUNT"; m[normAd("BAG_DEG_DOLU_SAY")] = "COUNTA"; m[normAd("YUKARIYUVARLA")] = "ROUNDUP";
  return m;
})();

/** Metin imleç konumunda bir işlev çağrısının içindeyse işlevi ve kaçıncı bağımsız değişkende olunduğunu verir. */
export function imzaKonumu(metin: string, imlec: number): { ad: string; indeks: number } | null {
  const yigin: Array<{ ad: string; indeks: number }> = [];
  let tirnak = false;
  for (let k = 0; k < Math.min(imlec, metin.length); k++) {
    const ch = metin[k]!;
    if (ch === '"') { tirnak = !tirnak; continue; }
    if (tirnak) continue;
    if (ch === "(") {
      const m = /([A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]*)\s*$/.exec(metin.slice(0, k));
      yigin.push({ ad: m ? m[1]! : "", indeks: 0 });
    } else if (ch === ")") yigin.pop();
    else if ((ch === ";" || ch === ",") && yigin.length) yigin[yigin.length - 1]!.indeks++;
  }
  for (let k = yigin.length - 1; k >= 0; k--) if (yigin[k]!.ad) return yigin[k]!;
  return null;
}

export const islevBul = (ad: string): Islev | undefined => {
  const kod = ISLEV_KODU[normAd(ad)];
  return kod ? ISLEVLER.find((f) => f.kod === kod) : undefined;
};
