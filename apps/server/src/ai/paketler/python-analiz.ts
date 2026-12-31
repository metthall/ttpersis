/**
 * Python & Veri Bilimi araç paketi (46 araç):
 * - 1 izole serbest Python analiz aracı (`python_analiz` -> `analiz.calistir`)
 * - 45 parametreli veri bilimi / istatistik / tahmin / anomali / kümeleme / optimizasyon aracı (`analiz.hazir`)
 */
import { veriSuz } from "@bordro/ai";
import { z } from "zod";
import { aiCiktiKaydet, ucretIcerirMi } from "../cikti.js";
import { arac, type Arac, type Gorsel } from "../arac-ortak.js";
import { HttpHatasi } from "../../kimlik.js";
import { PythonHatasi } from "../../cikti/isci.js";

const MODUL = "Python & Veri Bilimi";

const pyCagir = async (c: Parameters<Arac["yurut"]>[0], yontem: string, parametre: Record<string, unknown>, ms = 30_000) => {
  try {
    return await c.isci.cagir<Record<string, unknown>>(yontem, parametre, ms);
  } catch (e) {
    if (e instanceof PythonHatasi) throw new HttpHatasi(422, "python-hata", e.message.replace(/^\w+:\s*/, "").slice(0, 400));
    throw e;
  }
};

const hazirArac = (ad: string, etiket: string, islem: string, aciklama: string): [string, Arac] => [
  ad,
  arac({
    modul: MODUL, etiket, sayfa: "veriModeli",
    girdi: z.object({ veri: z.record(z.string(), z.unknown()).describe(`${islem} işlemi için girdi parametreleri`) }),
    aciklama,
    async yurut(c, g) {
      const temiz = veriSuz(g.veri) as Record<string, unknown>;
      return pyCagir(c, "analiz.hazir", { islem, veri: temiz });
    },
  }),
];

const HAZIR_TANIMLAR: Array<[string, string, string, string]> = [
  ["py_tanimlayici_istatistik", "Tanımlayıcı istatistik", "tanimlayici", "Sayısal dizinin adet, toplam, ortalama, medyan, std, varyans, min, max, Q25/Q75 ve değişkenlik katsayısını hesaplar. girdi: {degerler: number[]}."],
  ["py_yuzdelik_dilim", "Yüzdelik (percentil) hesabı", "yuzdelik", "Verilen sayısal dizinin istenen yüzdelik dilimlerini (ör. p10, p25, p50, p75, p90, p95) hesaplar. girdi: {degerler, dilimler?}."],
  ["py_korelasyon_matrisi", "Korelasyon matrisi", "korelasyon", "Tablodaki sayısal sütunlar arasındaki Pearson veya Spearman korelasyon matrisini verir. girdi: {satirlar: object[], yontem?: 'pearson'|'spearman'}."],
  ["py_dagilim_carpiklik", "Çarpıklık ve basıklık", "carpiklik", "Ücret/prim/satış dağılımının sağa-sola çarpıklık (skew) ve basıklık (kurtosis) değerlerini ölçer. girdi: {degerler}."],
  ["py_anova_testi", "ANOVA grup karşılaştırma", "anova", "İkiden fazla mağaza/bölge grubunun ortalamaları arasındaki farkı F istatistiğiyle değerlendirir. girdi: {gruplar: Record<string, number[]>}."],
  ["py_iki_grup_fark_testi", "Welch t-testi (2 grup)", "iki_grup_test", "İki grubun ortalamaları arasındaki farkın istatistiksel gücünü Welch t istatistiğiyle test eder. girdi: {grupA, grupB}."],
  ["py_ki_kare_testi", "Ki-kare bağımsızlık testi", "ki_kare", "Çapraz tablo frekans matrisinde kategori bağımsızlığı ki-kare istatistiğini hesaplar. girdi: {matris: number[][]}."],
  ["py_gini_esitsizlik", "Gini yoğunlaşma katsayısı", "gini", "Ücret, prim veya mağaza ciro dağılımındaki eşitsizlik/yoğunlaşma Gini katsayısını (0–1) ölçer. girdi: {degerler}."],
  ["py_pareto_80_20", "Pareto 80/20 analizi", "pareto", "Satırları büyükten küçüğe sıralayıp pay, kümülatif yüzde ve A/B/C sınıfını hesaplar. girdi: {satirlar, adAlani, degerAlani}."],
  ["py_agirlikli_ortalama", "Ağırlıklı ortalama", "agirlikli_ortalama", "Değerleri kişi sayısı/saat/ciro ağırlığına göre ortalar. girdi: {degerler, agirliklar}."],
  ["py_trend_ayristirma", "Trend eğimi ve yönü", "trend", "Zaman serisinin doğrusal eğimini, R² uyumunu ve sonraki dönem tahminlerini hesaplar. girdi: {degerler, ileriAdim?}."],
  ["py_lineer_regresyon", "Doğrusal regresyon", "lineer_regresyon", "X-Y veya zaman serisi üzerinde doğrusal regresyon (eğim, kesim, R², tahmin) kurar. girdi: {degerler, x?, ileriAdim?}."],
  ["py_ustel_tahmin", "Üstel düzeltme tahmini", "ustel_tahmin", "Gürültülü aylık maliyet/mesai/ciro serisini üstel düzeltme ile yumuşatıp ileri dönem tahmini yapar. girdi: {degerler, alfa?, ileriAdim?}."],
  ["py_mevsimsellik_indeksi", "Mevsimsellik indeksi", "mevsimsellik", "Aylık/dönemsel veride her dönemin ortalamaya göre mevsimsel çarpanını çıkarır. girdi: {degerler, periyot?: 12}."],
  ["py_buyume_hizi", "Büyüme hızı ve CAGR", "buyume_hizi", "Dönemsel yüzde değişimleri, toplam değişimi ve bileşik büyüme hızını (CAGR) hesaplar. girdi: {degerler}."],
  ["py_selale_fark", "Şelale (köprü) fark analizi", "selale_fark", "İki dönem arasındaki kalem bazlı artış/azalış köprüsünü çıkarır. girdi: {once: Record<string, number>, sonra: Record<string, number>}."],
  ["py_basabas_hesapla", "Başabaş (break-even) hesabı", "basabas", "Mağaza sabit maliyeti, birim gelir ve birim değişkene göre başabaş adet ve ciroyu bulur. girdi: {sabitMaliyet, birimGelir, birimDegisken}."],
  ["py_yil_sonu_projeksiyon", "Yıl sonu bütçe projeksiyonu", "yil_sonu_projeksiyon", "Yılın ilk N ayının verisiyle kalan ayları tahmin edip yıl sonu toplam maliyet/ciro projeksiyonunu verir. girdi: {degerler}."],
  ["py_zscore_anomali", "Z-score anomali taraması", "zscore_anomali", "Ortalamadan belirtilen standart sapma (esik) kadar sapan uç değerleri yakalar. girdi: {satirlar, adAlani, degerAlani, esik?: 2}."],
  ["py_iqr_anomali", "IQR aykırı değer taraması", "iqr_anomali", "Çeyrekler açıklığı (Q1/Q3 IQR) yöntemiyle aşırı düşük/yüksek kayıtları bulur. girdi: {satirlar, adAlani, degerAlani, carpan?: 1.5}."],
  ["py_cok_boyutlu_anomali", "Çok boyutlu anomali tespiti", "cok_boyutlu_anomali", "Birden fazla metriği standartlaştırıp merkezden aşırı uzak mağaza/kişileri sıralar. girdi: {satirlar, alanlar?, adAlani?, esik?}."],
  ["py_kmeans_segmentasyon", "K-means mağaza/kadro kümeleme", "kmeans", "Mağazaları veya dönemleri verilen sayısal ölçütlere göre K kümeye ayırır. girdi: {satirlar, alanlar?, adAlani?, k?: 3}."],
  ["py_benzerlik_grupla", "Benzer profil gruplama", "benzerlik_grupla", "Kayıtları normalize uzaklığa göre benzer gruplara ayırır. girdi: {satirlar, alanlar?, adAlani?, k?: 3}."],
  ["py_coklu_regresyon", "Çoklu regresyon (OLS)", "coklu_regresyon", "Birden fazla bağımsız değişkenin hedef üzerindeki etkisini katsayı ve R² ile ölçer. girdi: {satirlar, hedef, ozellikler}."],
  ["py_monte_carlo_butce", "Monte Carlo bütçe simülasyonu", "monte_carlo", "Belirsiz zam/maliyet artış senaryosu altında P10/P50/P90 bütçe dağılımını üretir. girdi: {bazTutar, ortalamaArtisYuzde, stdYuzde, tekrar?}."],
  ["py_duyarlilik_matrisi", "İki yönlü duyarlılık matrisi", "duyarlilik", "İki oran değişkeninin (ör. zam % × teşvik/ek artış %) toplam bütçeye etkisini matrisler. girdi: {bazTutar, oranA?, oranB?}."],
  ["py_kadro_optimizasyon", "Kadro dengeleme optimizasyonu", "kadro_dengeleme", "Norm fazlası ve norm eksiği olan mağazalar arasında minimum transfer önerisi çıkarır. girdi: {lokasyonlar: {ad, norm, fiili}[]}."],
  ["py_vardiya_dengeleme", "Vardiya saat dengeleme", "vardiya_dengeleme", "Çalışma saatlerindeki adaletsizliği, ortalamadan sapmayı ve maksimum farkı ölçer. girdi: {saatler}."],
  ["py_prim_butce_olcekle", "Prim bütçe ölçekleme", "prim_olcekle", "Dağıtılacak prim listesini oransal koruyarak hedef bütçeye sığdırır. girdi: {tutarlar, hedefButce}."],
  ["py_hedef_cozucu", "Hedef artış yüzdesi çözücü", "hedef_coz", "Mevcut değerden hedef değere ulaşmak için gereken mutlak fark ve yüzde değişimi hesaplar. girdi: {mevcut, hedef}."],
  ["py_bulanik_eslestir", "Bulanık ad/mağaza eşleştirme", "bulanik_eslestir", "Yazım farkı olan iki liste (mağaza, şube, ad) arasında benzerlik eşleştirmesi yapar. girdi: {kaynak, hedef, esik?: 0.6}."],
  ["py_yinelenen_bul", "Yinelenen kayıt bulucu", "yineleme_bul", "Tabloda belirtilen sütunlarda tekrar eden kayıtları listeler. girdi: {satirlar, alanlar?}."],
  ["py_eksik_veri_profili", "Eksik/boş veri profili", "eksik_profil", "Her sütundaki boş hücre ve benzersiz değer sayılarını raporlar. girdi: {satirlar}."],
  ["py_pivot_tablo", "Dinamik pivot tablo", "pivot", "Ham satırlardan satır×sütun özet pivot tablo üretir. girdi: {satirlar, satir, sutun, deger, toplama?: 'sum'}."],
  ["py_unpivot_donustur", "Unpivot (melt) dönüşümü", "unpivot", "Geniş sütunlu tabloyu uzun satır biçimine dönüştürür. girdi: {satirlar, sabitAlanlar}."],
  ["py_tablo_birlestir", "İki tabloyu anahtarla birleştir", "tablo_birlestir", "İki veri listesini ortak sütuna göre inner/left/right/outer birleştirir. girdi: {tabloA, tabloB, anahtar, tur?}."],
  ["py_tablo_fark", "İki liste anahtar farkı", "tablo_fark", "İki tablo arasında yalnız A'da, yalnız B'de ve ortak olan anahtarları çıkarır. girdi: {tabloA, tabloB, anahtar}."],
  ["py_normalizasyon", "Min-Max / Z-score normalizasyon", "normalizasyon", "Farklı ölçekteki sayısal seriyi 0–1 aralığına veya z-score ölçeğine çevirir. girdi: {degerler, yontem?: 'minmax'|'zscore'}."],
  ["py_tarih_cakisma_bul", "Tarih aralığı çakışma bulucu", "tarih_cakisma", "İzin/rapor/vardiya tarih aralıkları arasında çakışan çiftleri yakalar. girdi: {araliklar: {ad, bas, bit}[]}."],
  ["py_saat_dakika_topla", "Saat:dakika hassas toplama", "saat_topla", "SS:DD veya ondalık saat listesini hatasız toplar. girdi: {sureler}."],
  ["py_kurus_hassas_topla", "Kuruş hassas Decimal toplama", "kurus_topla", "Kayan nokta hatası olmadan tutar listesini Decimal ile toplar. girdi: {tutarlar}."],
  ["py_metin_frekans", "Metin/neden frekans sayımı", "metin_frekans", "Çıkış/izin/açıklama metinlerinde en sık geçen ifadeleri sayar. girdi: {metinler, limit?}."],
  ["py_top_bottom_sirala", "En yüksek / en düşük N sırala", "top_n", "Tablodan belirtilen ölçüte göre ilk N ve son N kaydı getirir. girdi: {satirlar, degerAlani, n?}."],
  ["py_kohort_tutunma", "Kohort tutunma yüzdesi", "kohort", "İşe alım/mağaza kohort matrisini başlangıç ayına göre %100 tutunma oranına çevirir. girdi: {matris: number[][]}."],
  ["py_abc_siniflandirma", "ABC önem sınıflandırması", "abc_sinifla", "Kayıtları kümülatif katkıya göre A (%80), B (%15), C (%5) sınıflarına ayırır. girdi: {satirlar, adAlani, degerAlani}."],
];

export const PYTHON_ANALIZ_ARACLARI: Record<string, Arac> = {
  python_analiz: arac({
    modul: MODUL, etiket: "İzole Python veri analizi", sayfa: "veriModeli",
    girdi: z.object({
      baslik: z.string().min(1).max(120).default("Python Analizi"),
      kod: z.string().min(1).max(60_000).describe("pandas (pd), numpy (np), matplotlib.pyplot (plt), math, statistics, Decimal ve veri[ad] DataFrame sözlüğü hazırdır. Sonucu `sonuc` değişkenine veya print ile yazın."),
      tablolar: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).optional().describe("veri[ad] olarak yüklenecek tablolar (TC ve IBAN otomatik maskelenir)"),
      firmaId: z.number().int().positive().nullable().optional(),
    }),
    aciklama: "Ağsız, dosya sistemisiz, AST güvenlik denetimli yalıtılmış Python ortamında pandas/numpy/matplotlib kodu çalıştırır. Karmaşık analiz, özel hesap, dönüşüm ve özel grafikler için kullanılır. İlk grafik üretilirse indirilebilir PNG kartı olarak eklenir.",
    async yurut(c, g) {
      const temizTablolar = g.tablolar ? veriSuz(g.tablolar) as Record<string, Array<Record<string, unknown>>> : undefined;
      const r = await pyCagir(c, "analiz.calistir", { kod: g.kod, tablolar: temizTablolar ?? {} }, 25_000);
      const grafikler = Array.isArray(r.grafikler) ? r.grafikler as string[] : [];
      let cikti: Record<string, unknown> | undefined;
      if (grafikler.length > 0) {
        const buf = Buffer.from(grafikler[0]!, "base64");
        const kayit = await aiCiktiKaydet(c, {
          baslik: g.baslik,
          bicim: "png",
          icerik: buf,
          ozet: `${grafikler.length} Python grafiği üretildi`,
          firmaId: g.firmaId ?? null,
          ucretIcerir: ucretIcerirMi(g.baslik + " " + g.kod),
        });
        cikti = { ...kayit };
      }
      return {
        stdout: r.stdout ?? "",
        hata: r.hata ?? null,
        sonuc: r.sonuc ?? null,
        tablolar: r.tablolar ?? {},
        grafikSayisi: grafikler.length,
        ...(cikti ? { cikti } : {}),
      };
    },
    gorsel(_g, sonuc): Gorsel | null {
      const s = sonuc as { cikti?: { ciktiId?: string; baslik?: string; bicim?: string; dosyaAdi?: string; boyut?: number; ozet?: string } } | undefined;
      if (!s?.cikti?.ciktiId) return null;
      return { tur: "dosyaCikti", ciktiId: s.cikti.ciktiId, baslik: s.cikti.baslik ?? _g.baslik, bicim: s.cikti.bicim ?? "png", dosyaAdi: s.cikti.dosyaAdi ?? "grafik.png", boyut: s.cikti.boyut ?? 0, ozet: s.cikti.ozet };
    },
  }),
  ...Object.fromEntries(HAZIR_TANIMLAR.map(([ad, etiket, islem, aciklama]) => hazirArac(ad, etiket, islem, aciklama))),
};
