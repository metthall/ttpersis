/** Ücretlendirme tasarım önizlemesi: "Ücret kararları" dışında veritabanına bağlı değildir, örnek verileri klasik sayfalarla ortaktır. */
import * as V from "@/sayfalar/yanhaklar/ornekVeri";
import type { RozetTon } from "@/sayfalar/yanhaklar/YanHaklarOrtak";
import { sekme, type Baglam, type Cift, type Ekran, type Islem, type Kolon, type Renk, type Sekme } from "../tipler";
import { islemIzni } from "@/lib/alan-izin";
import type { UcretKararDurumu, UcretKararOzeti } from "@bordro/db/ucret-zam";
import { onayla, silIslemi } from "./ortak";

const RENK: Record<RozetTon, Renk | undefined> = { yesil: "iyi", uyari: "uyari", tehlike: "hata", bilgi: "vurgu", notr: "soluk" };
const NOT = "Tasarım önizlemesi: tutarlar örnektir, bu ekranda hiçbir şey kaydedilmez.";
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
  tablo("Skala", V.SKALA.map((s) => ({ grup: s.grup, k1: s.k[0], k2: s.k[1], k3: s.k[2], k4: s.k[3] })), [["Grup", "grup"], ["Kademe 1", "k1", "kurus"], ["Kademe 2", "k2", "kurus"], ["Kademe 3", "k3", "kurus"], ["Kademe 4", "k4", "kurus"]], { ozet: [["Skala", "Örnek Firma A.Ş. 2026"]], islem: ["Yeni sürüm"] }),
  tablo("Kişi ücret çizelgesi", V.CIZELGE, [["Başlangıç", "bas"], ["Bitiş", "bit"], ["Ücret", "ucret", "kurus"], ["Kaynak", "kaynak", "durum"]], { ozet: [["Personel", "Personel A"]] }),
  tablo("Maliyet etkisi", V.MALIYET, [["Birim", "birim"], ["Kişi", "kisi", "sayi"], ["Aylık", "aylik", "kurus"], ["Yıllık", "yillik", "kurus"]]),
] };
