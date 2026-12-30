/** Yan Haklar tasarım önizlemeleri veritabanına bağlı değildir, örnek verileri klasik sayfalarla ortaktır. Ücretlendirme gerçek veriye bağlıdır. */
import * as V from "@/sayfalar/yanhaklar/ornekVeri";
import type { RozetTon } from "@/sayfalar/yanhaklar/YanHaklarOrtak";
import { sekme, type Baglam, type Cift, type Ekran, type Islem, type Kolon, type Renk, type Sekme } from "../tipler";
import { islemIzni } from "@/lib/alan-izin";
import { gecerliBant, type GorevSatiri, type UcretKademesi } from "@bordro/db/ucret-bant";
import type { UcretKararDurumu, UcretKararOzeti } from "@bordro/db/ucret-zam";
import { onayla, silIslemi } from "./ortak";

const RENK: Record<RozetTon, Renk | undefined> = { yesil: "iyi", uyari: "uyari", tehlike: "hata", bilgi: "vurgu", notr: "soluk" };
const NOT = "Tasarım önizlemesi: tutarlar örnektir, bu ekranda hiçbir şey kaydedilmez.";
const kpi = (l: V.OrnekKpi[]): Cift[] => l.map((k) => [k.etiket, `${k.deger} (${k.alt})`, k.ton ? RENK[k.ton] : undefined]);
type Satir = Record<string, unknown> & { ton?: RozetTon };
/** [başlık, alan, tür?]; "durum" gibi rozetli sütun `ton` rengini alır. */
type Sutun = [b: string, alan: string, tur?: "sayi" | "kurus" | "durum"];
const planli = (b: Baglam, l: string[]): Islem[] => l.map((ad) => ({ ad: `${ad} (planlanan)`, calis: () => b.arac.ileti(`"${ad}" henüz geliştirilmedi. ${NOT}`, "uyari") }));

function tablo(ad: string, satirlar: readonly object[], sutunlar: Sutun[], s: { ozet?: Cift[]; not?: string; islem?: string[] } = {}): Sekme<Satir> {
  const kolonlar = sutunlar.map(([b, alan, tur]): Kolon<Satir> => ({
    b, d: (r) => r[alan], g: 44, t: tur === "kurus" ? "kurus" : tur === "sayi" ? "sayi" : "metin", renk: tur === "durum" ? (r) => (r.ton ? RENK[r.ton] : undefined) : undefined,
  }));
  return sekme<Satir>({
    ad, kolonlar, anahtar: (r) => sutunlar.slice(0, 3).map(([, a]) => String(r[a])).join("|"),
    yukle: async () => ({ satirlar: satirlar as Satir[], ozet: s.ozet, uyarilar: [NOT, ...(s.not ? [s.not] : [])] }),
    islemler: (_r, _s, b) => planli(b, s.islem ?? []),
  });
}
/** "Etiket / değer" biçimindeki kart içerikleri. */
const liste = (ad: string, l: [string, string, string][]) => tablo(ad, l.map(([bolumAdi, etiket, deger]) => ({ bolumAdi, etiket, deger })), [["Konu", "etiket"], ["Değer", "deger"], ["Bölüm", "bolumAdi"]]);

export const yhYolYakit: Ekran = { baslik: "Yol & Yakıt", sekmeler: [
  tablo("Yol desteği", V.YOL_SATIRLARI, [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Lokasyon", "lokasyon"], ["Ödeme yöntemi", "yontem"], ["Hesap modeli", "model"], ["Gün", "gun", "sayi"], ["Tutar", "tutar"], ["Durum", "istisna", "durum"]], { ozet: kpi(V.YOL_KPI), not: "Nakit yol desteği Aylık Bordro'daki YOL ÜCRETİ kalemine aktarılacak şekilde planlandı.", islem: ["Yol listesini Excel'e aktar"] }),
  tablo("Yakıt kartı", V.YAKIT_SATIRLARI, [["Plaka", "plaka"], ["Zimmetli personel", "ad"], ["Firma", "firma"], ["Sağlayıcı", "saglayici"], ["Aylık limit", "limit"], ["Harcama", "harcama"], ["Fark", "fark"], ["Durum", "durum", "durum"]], { ozet: kpi(V.YAKIT_KPI), islem: ["Yakıt ekstresi al"] }),
] };
export const yhSaglik: Ekran = { baslik: "Özel Sağlık / TSS", sekmeler: [
  tablo("Poliçe ve katılımcılar", V.POLICE_SATIRLARI, [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Plan", "plan"], ["Kapsam", "kapsam"], ["Yıllık prim", "yillik"], ["Aylık", "aylik"], ["Çalışan payı", "calisanPay"], ["GV indirimi", "gvIndirim"], ["Durum", "durum", "durum"]], { ozet: kpi(V.SAGLIK_KPI), islem: ["Poliçe Excel'i al", "Zeyil ekle"] }),
  tablo("Giriş / çıkış zeyil", V.ZEYIL_SATIRLARI, [["Personel", "ad"], ["Tarih", "tarih"], ["Tür", "tur"], ["Firma", "firma"], ["Neden", "neden"], ["Prim / iade etkisi", "iadeEk"], ["Durum", "durum", "durum"]], { islem: ["Zeyil ekle"] }),
  tablo("Maliyet dağıtımı", V.SAGLIK_MALIYET, [["Firma", "firma"], ["Birim", "birim"], ["Sigortalı", "kisi", "sayi"], ["Şirket payı", "pay"], ["İade mahsubu", "iade"], ["Net maliyet", "net"]]),
] };
export const yhHediye: Ekran = { baslik: "Hediye & Destekler", sekmeler: [
  tablo("Bayram ve hediye çeki", V.KAMPANYALAR, [["Kampanya", "ad"], ["Tarih", "tarih"], ["Kapsanan", "kapsanan"], ["Birim tutar", "birim"], ["Toplam bütçe", "toplam"], ["Durum", "durum", "durum"]], { ozet: kpi(V.HEDIYE_KPI), islem: ["Yeni kampanya", "Teslim listesi"] }),
  tablo("Giyim ve indirim", V.GIYIM_HAKLARI, [["Personel", "ad"], ["Sicil", "sicil"], ["Lokasyon", "lokasyon"], ["Sezon", "donem"], ["Tanımlı hak", "hak"], ["Kullanılan", "kullanilan"], ["Kalan", "kalan"], ["Durum", "durum", "durum"]]),
  tablo("Özel gün destekleri", V.OZEL_GUNLER, [["Personel", "ad"], ["Tarih", "tarih"], ["Destek", "tur"], ["Tutar", "tutar"], ["Bordro / vergi", "vergi"], ["Durum", "durum", "durum"]]),
] };
export const yhAracGsm: Ekran = { baslik: "Araç, GSM & Lojman", sekmeler: [
  tablo("Araçlar ve HGS", V.ARAC_SATIRLARI, [["Plaka", "plaka"], ["Araç", "model"], ["Zimmetli personel", "ad"], ["Firma", "firma"], ["Aylık kira", "kira"], ["HGS / OGS", "hgs"], ["Trafik cezası", "ceza"], ["Durum", "durum", "durum"]], { ozet: kpi(V.ARAC_KPI), not: "Cezalar zimmet tarihine göre personele bağlanıp bordro kesintisine önerilecek şekilde planlandı.", islem: ["Fatura Excel'i al"] }),
  tablo("Kurumsal GSM", V.GSM_SATIRLARI, [["Hat no", "hat"], ["Personel", "ad"], ["Firma", "firma"], ["Operatör", "operator"], ["Aylık limit", "limit"], ["Fatura", "fatura"], ["Aşım", "fark"], ["Durum", "durum", "durum"]]),
  tablo("Lojman ve kira", V.LOJMAN_SATIRLARI, [["Personel", "ad"], ["Lokasyon", "lokasyon"], ["Firma", "firma"], ["Sözleşme", "sozlesme"], ["Aylık tutar", "tutar"], ["Bordro işlemi", "bordro"], ["Durum", "durum", "durum"]]),
] };
export const yhOzet: Ekran = { baslik: "Yan Hak Maliyet & Mutabakat", sekmeler: [
  tablo("Konsolide", V.KONSOLIDE_SATIRLARI, [["Yan hak türü", "tur"], ["Mağaza", "magaza"], ["Merkez", "merkez"], ["Depo", "depo"], ["Bölge", "bolge"], ["İskonto / iade", "iskonto"], ["Toplam", "toplam"]], { ozet: kpi(V.OZET_KPI), islem: ["Konsolide Maliyet'e aktar"] }),
  tablo("Çıkış kaçak kontrolü", V.KACAK_UYARILARI, [["Personel", "ad"], ["Çıkış", "cikis"], ["Açık kalan hak", "kalem"], ["Tahmini", "tahmini"]]),
  tablo("Bordro aktarımı", V.BORDRO_AKTARIM, [["Kalem", "ad"], ["Tutar", "tutar"]], { islem: ["Aylık bordroya aktar"] }),
] };
export const yhKurallar: Ekran = { baslik: "Hak Kuralları", sekmeler: [
  tablo("Profil matrisi", V.PROFIL_MATRISI, [["Görev / birim", "profil"], ["Multinet", "multinet"], ["Yol / yakıt", "yol"], ["TSS / ÖSS", "tss"], ["Giyim / çek", "giyim"], ["Araç", "arac"], ["GSM", "gsm"]], { islem: ["Yeni kural profili"] }),
  liste("Tarife ve kurallar", V.HAK_KURALLARI),
] };

const KARAR_DURUM: Record<UcretKararDurumu, [string, Renk]> = { TASLAK: ["Taslak", "uyari"], UYGULANDI: ["Uygulandı", "iyi"], GERI_ALINDI: ["Geri alındı", "soluk"] };
/** Gerçek veri: ücret kararları. Taslak klasik görünümde hazırlanır; burada uygulanır, geri alınır, silinir. */
const kararlar = sekme<UcretKararOzeti>({
  ad: "Ücret kararları", anahtar: (r) => String(r.id), bos: "Karar yok. Zam taslağı klasik görünümde hazırlanır.",
  kolonlar: [{ b: "Karar", d: (r) => r.ad, g: 44 }, { b: "Yürürlük", d: (r) => r.yururluk, t: "tarih" }, { b: "Durum", d: (r) => KARAR_DURUM[r.durum][0], renk: (r) => KARAR_DURUM[r.durum][1] }, { b: "Kişi", d: (r) => r.kisi, t: "sayi" }, { b: "Net artış", d: (r) => r.farkNetKurus, t: "kurus" }, { b: "Brüt artış", d: (r) => r.farkBrutKurus, t: "kurus" }, { b: "Hazırlayan", d: (r) => r.olusturan }],
  yukle: async () => ({ satirlar: await window.api["ucret:kararlar"]() }),
  islemler: (r, _s, b) => {
    if (!r) return [];
    const uygular = islemIzni("personel.yaz") && islemIzni("alan.ucret.degistir");
    const bitti = (s: { kisi: number; yedek: string }) => `${s.kisi} kişinin ücreti değişti. ${s.yedek}.`;
    if (r.durum === "TASLAK") return [
      ...(uygular ? [{ ad: "Onayla ve uygula", yazma: true, calis: () => onayla(b, `"${r.ad}": ${r.kisi} kişinin ücreti değişsin mi?`, () => window.api["ucret:kararUygula"](r.id, r.surum), bitti, { tehlike: true }) }] : []),
      silIslemi(b, "Taslağı sil", `"${r.ad}" taslağı silinsin mi?`, () => window.api["ucret:kararSil"](r.id)),
    ];
    return r.durum === "UYGULANDI" && uygular ? [{ ad: "Geri al", yazma: true, calis: () => onayla(b, `"${r.ad}": ${r.kisi} kişinin ücreti eski tutarına dönsün mü?`, () => window.api["ucret:kararGeriAl"](r.id), bitti, { tehlike: true }) }] : [];
  },
});
export const ucretlendirme: Ekran = { baslik: "Ücretlendirme", sekmeler: [
  kararlar,
  sekme<GorevSatiri & { kademe: UcretKademesi | null }>({
    ad: "Görev ve kademe", anahtar: (r) => r.anahtar, bos: "Görev yok.",
    kolonlar: [{ b: "Görev", d: (r) => r.ad, g: 44 }, { b: "Çalışan", d: (r) => r.kisi, t: "sayi" }, { b: "Kademe", d: (r) => (r.kademe ? `${r.kademe.kod} ${r.kademe.ad}` : "Bağlı değil"), g: 44, renk: (r) => (r.kademe ? undefined : "uyari") },
      ...(["altKurus", "ortaKurus", "ustKurus"] as const).map((a, i): Kolon<GorevSatiri & { kademe: UcretKademesi | null }> => ({ b: `Net bant ${["alt", "orta", "üst"][i]}`, d: (r) => (r.kademe ? gecerliBant(r.kademe, "NET", new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }))?.[a] : undefined), t: "kurus" }))],
    yukle: async () => { const y = await window.api["ucret:yapi"](); return { satirlar: y.gorevler.map((g) => ({ ...g, kademe: y.kademeler.find((k) => k.id === g.kademeId) ?? null })), uyarilar: ["Kademe ve bantlar klasik görünümde düzenlenir."] }; },
    islemler: () => [],
  }),
] };
