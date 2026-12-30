/**
 * Toplu zam ve ücret sıkışması: saf hesap. Ekran önizlemesi ile sunucudaki kayıt AYNI fonksiyonu kullanır.
 * Bordro hesabı DEĞİLDİR: yalnız karttaki ücret tutarı üzerinde çalışır; net/brüt çevirisi ve işveren maliyeti yapmaz.
 * Oran tektir ya da performans notu × bant konumu tablosundan (matris) gelir.
 * Sıra: zam → yuvarlama → asgari ücret tabanı → (istenirse) sıkışma düzeltmesi. Elle girilen tutar hepsinin yerine geçer.
 * AÇIK: ay ortası zam, geriye dönük fark, yuvarlama tercihi (kuruş / tam TL), kısmi süreliye taban oranı, kısmi süreliye nota göre zamda hangi sütun (şimdi orta).
 */
import { D, Decimal } from "@bordro/motor";
import { bantKonumu, type Harf, type UcretBandi, type ZamMatrisi } from "./ucret-bant.js";

export interface UcretKisi {
  personelId: number; kisiId: number | null; firmaId: number; firmaKod: string; ad: string; soyad: string; sicilNo: string | null;
  subeAd: string | null; lokasyonAd: string | null; departman: string | null; gorev: string | null;
  grup: string; sozlesme: string; kidemBaslangic: string;
  ucretKurus: number; ucretTipi: "ASGARİ" | "DİĞER"; ucretSekli: "AYLIK" | "GÜNLÜK"; tahakkukSekli: "NET" | "BRÜT";
  /** Son 6 ayda ya da sonrasında uygulanmış başka bir ücret kararının yürürlük tarihi. */
  sonKarar: string | null;
  /** Yürürlükten önceki yılın performans notu (görme izni yoksa boş). */
  harf?: Harf | null;
  kademeKod?: string | null;
  /** Zamdan önce geçerli bant (matristeki yeri belirler) ve yürürlükte geçerli bant (zamlı ücretle karşılaştırılır). */
  bantOnce?: UcretBandi | null; bant?: UcretBandi | null;
}
export interface ZamAyari {
  /** Ayın 1'i, YYYY-MM-01 */
  yururluk: string;
  /** Yüzde, ondalık metin: "30" ya da "27.5" */
  oran: string;
  tabanNetKurus: number; tabanBrutKurus: number;
  /** Zamlı tutarı tam TL'ye yuvarla (taban her zaman yukarı yuvarlanır, altına düşülmez). */
  tamTl: boolean;
  /** Kıdemlinin yeni ücreti tabandan en az bu yüzde kadar yüksek olmalı. */
  sikismaYuzde: number;
  /** Bu aydan uzun süredir çalışan "kıdemli" sayılır. */
  kidemAy: number;
  /** Sıkışan kıdemlileri eşiğe çıkar. */
  sikismaDuzelt: boolean;
  /** Doluysa oran, performans notu ve bandın neresinde olduğuna göre buradan okunur; notu olmayana `oran` uygulanır. */
  matris?: ZamMatrisi | null;
}
export interface ZamKapsami { firmaId: number | null; departman: string | null; gorev: string | null }
export interface ZamGirdisi { ayar: ZamAyari; kapsam: ZamKapsami; elle: Record<string, number>; haric: number[] }

export const ZAM_UYARILARI = {
  UCRET_YOK: "Kartta ücret yok",
  TABANA_CEKILDI: "Asgari ücrete çekildi",
  TABAN_ALTI: "Asgari ücretin altında",
  SIKISMA: "Sıkışma",
  YENIDEN_DUSUK: "Yeni girenin altında",
  SIKISMA_DUZELTILDI: "Sıkışma giderildi",
  KISMI: "Kısmi süreli: taban denetlenmedi",
  KISMI_BANT: "Kısmi süreli: bant kullanılmadı, orta oran",
  TABAN_DISI: "Grup nedeniyle taban denetlenmedi",
  COK_KART: "Birden çok kartı var",
  SON_KARAR: "Son 6 ayda zam almış",
  DUSUS: "Ücret düşüyor",
  NOT_YOK: "Performans notu yok",
  BANT_YOK: "Bandı yok",
  BANT_ALTI: "Bandın altında",
  BANT_USTU: "Bandın üstünde",
} as const;
export type ZamUyarisi = keyof typeof ZAM_UYARILARI;

export interface ZamSatiri {
  kisi: UcretKisi; haric: boolean; elle: boolean; kidemAy: number;
  eskiKurus: number; yeniKurus: number; farkKurus: number;
  /** Aylık karşılıklar (günlük ücret × 30). */
  eskiAylik: number; yeniAylik: number;
  yeniTipi: UcretKisi["ucretTipi"];
  /** Yeni aylık ücretin yeni tabandan yüzde uzaklığı; taban uygulanmıyorsa null. */
  tabanUzaklik: number | null;
  /** Sıkışma eşiğine çıkmak için gereken aylık ek tutar. */
  sikismaFarki: number;
  uyarilar: ZamUyarisi[];
}
export interface ZamToplami { kisi: number; eskiAylik: number; yeniAylik: number; fark: number; sikismaFarki: number }
export interface ZamSonucu { satirlar: ZamSatiri[]; toplam: Record<UcretKisi["tahakkukSekli"], ZamToplami> }

/** Asgari ücret tabanının uygulanmadığı gruplar (çırağın ücreti ayrı kurala bağlıdır; yönetim kurulu ücreti iş sözleşmesi ücreti değildir). AÇIK: mali müşavir teyidi. */
const TABAN_DISI = new Set(["ÇIRAK", "YÖNETİM"]);
/** Kartlar eskiden tam TL'ye yuvarlandığı için 1 TL'den küçük eksik taban altı sayılmaz. */
const TABAN_PAYI = 100;

const yuvarla = (kurus: Decimal, tamTl: boolean, yon: 2 | 4 = Decimal.ROUND_HALF_UP): number =>
  (tamTl ? kurus.div(100).toDecimalPlaces(0, yon).times(100) : kurus.toDecimalPlaces(0, yon)).toNumber();

/** İki tarih (YYYY-MM-DD) arasındaki tam ay sayısı; başlangıç sonraysa 0. */
export function tamAy(bas: string, son: string): number {
  const [y1, m1, g1] = bas.split("-").map(Number) as [number, number, number];
  const [y2, m2, g2] = son.split("-").map(Number) as [number, number, number];
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (g2 < g1 ? 1 : 0));
}
const ad = (s: string | null): string => (s ?? "").trim().toLocaleUpperCase("tr");
export const kapsamda = (k: UcretKisi, s: ZamKapsami): boolean =>
  (s.firmaId === null || k.firmaId === s.firmaId) && (s.departman === null || ad(k.departman) === ad(s.departman)) && (s.gorev === null || ad(k.gorev) === ad(s.gorev));

function ortanca(l: number[]): number {
  const s = [...l].sort((a, b) => a - b), o = Math.floor(s.length / 2);
  return s.length % 2 ? s[o]! : (s[o - 1]! + s[o]!) / 2;
}

export function zamHesapla(kisiler: readonly UcretKisi[], g: ZamGirdisi): ZamSonucu {
  const { ayar } = g;
  const haric = new Set(g.haric);
  const kartSayisi = new Map<number, number>();
  for (const k of kisiler) if (k.kisiId !== null) kartSayisi.set(k.kisiId, (kartSayisi.get(k.kisiId) ?? 0) + 1);

  const satirlar = kisiler.filter((k) => kapsamda(k, g.kapsam)).map((k): ZamSatiri => {
    const kat = k.ucretSekli === "GÜNLÜK" ? 30 : 1;
    const uyarilar: ZamUyarisi[] = [];
    const kidemAy = tamAy(k.kidemBaslangic, ayar.yururluk);
    const elleTutar = g.elle[String(k.personelId)];
    const disarida = haric.has(k.personelId) || k.ucretKurus <= 0;
    const elle = !disarida && elleTutar !== undefined;
    const kismi = k.sozlesme === "KISMİ SÜRELİ", grupDisi = TABAN_DISI.has(k.grup);
    const tabanAylik = kismi || grupDisi ? 0 : k.tahakkukSekli === "NET" ? ayar.tabanNetKurus : ayar.tabanBrutKurus;
    const taban = tabanAylik ? yuvarla(D(tabanAylik).div(kat), ayar.tamTl, Decimal.ROUND_CEIL) : 0;
    const hedef = tabanAylik ? yuvarla(D(tabanAylik).times(100 + ayar.sikismaYuzde).div(100).div(kat), ayar.tamTl, Decimal.ROUND_CEIL) : 0;

    let yeni = k.ucretKurus;
    if (k.ucretKurus <= 0) uyarilar.push("UCRET_YOK");
    else if (elle) yeni = elleTutar!;
    else if (!disarida) {
      // Asgari ücretli kart yüzdeyle değil, yeni asgari ücretle değişir (taban girilmediyse yüzde uygulanır).
      // Nota göre zamda notu olan asgari ücretli de notunun karşılığını alır; tabana aşağıda çekilir.
      const notlu = ayar.matris && k.harf ? ayar.matris[k.harf][k.bantOnce && !kismi ? bantKonumu(k.ucretKurus * kat, k.bantOnce) : "ORTA"] : null;
      if (ayar.matris && !k.harf) uyarilar.push("NOT_YOK");
      // Kısmi sürelinin ücreti orantılıdır; tam zamanlı bantla karşılaştırılırsa hep "alt kısım" görünüp en yüksek oranı alırdı.
      if (notlu !== null && kismi) uyarilar.push("KISMI_BANT"); else if (notlu !== null && !k.bantOnce) uyarilar.push("BANT_YOK");
      const zamli = yuvarla(D(k.ucretKurus).times(D(notlu ?? ayar.oran).div(100).plus(1)), ayar.tamTl);
      yeni = k.ucretTipi === "ASGARİ" && taban && notlu === null ? taban : zamli;
      if (taban && yeni * kat < tabanAylik) { yeni = taban; uyarilar.push("TABANA_CEKILDI"); }
      if (ayar.sikismaDuzelt && kidemAy >= ayar.kidemAy && hedef > yeni) { yeni = hedef; uyarilar.push("SIKISMA_DUZELTILDI"); }
    }
    const yeniAylik = yeni * kat;
    const tabanAlti = tabanAylik > 0 && k.ucretKurus > 0 && yeniAylik < tabanAylik - TABAN_PAYI;
    if (tabanAlti) uyarilar.push("TABAN_ALTI");
    const sikisan = tabanAylik > 0 && k.ucretKurus > 0 && kidemAy >= ayar.kidemAy && yeni < hedef;
    if (sikisan) uyarilar.push("SIKISMA");
    if (yeni < k.ucretKurus) uyarilar.push("DUSUS");
    if (k.bant && k.ucretKurus > 0 && !kismi) { if (yeniAylik < k.bant.altKurus) uyarilar.push("BANT_ALTI"); else if (yeniAylik > k.bant.ustKurus) uyarilar.push("BANT_USTU"); }
    if (kismi) uyarilar.push("KISMI"); else if (grupDisi) uyarilar.push("TABAN_DISI");
    if (k.kisiId !== null && kartSayisi.get(k.kisiId)! > 1) uyarilar.push("COK_KART");
    if (k.sonKarar) uyarilar.push("SON_KARAR");
    return {
      kisi: k, haric: disarida, elle, kidemAy, eskiKurus: k.ucretKurus, yeniKurus: yeni, farkKurus: yeni - k.ucretKurus,
      eskiAylik: k.ucretKurus * kat, yeniAylik,
      yeniTipi: k.ucretTipi === "ASGARİ" && taban && yeni > taban ? "DİĞER" : k.ucretTipi,
      tabanUzaklik: tabanAylik && k.ucretKurus > 0 ? D(yeniAylik).div(tabanAylik).minus(1).times(100).toDecimalPlaces(1).toNumber() : null,
      sikismaFarki: sikisan ? (hedef - yeni) * kat : 0, uyarilar,
    };
  });

  // Aynı firma, görev ve ücret biçiminde yeni girenlerin ortancasının altında kalan kıdemliler
  const anahtar = (s: ZamSatiri): string | null => (s.eskiKurus > 0 && ad(s.kisi.gorev) && s.kisi.sozlesme !== "KISMİ SÜRELİ" ? `${s.kisi.firmaId}|${ad(s.kisi.gorev)}|${s.kisi.tahakkukSekli}` : null);
  const yeniler = new Map<string, number[]>();
  for (const s of satirlar) { const a = anahtar(s); if (a && s.kidemAy < ayar.kidemAy) yeniler.set(a, [...(yeniler.get(a) ?? []), s.yeniAylik]); }
  for (const s of satirlar) {
    const l = yeniler.get(anahtar(s) ?? "");
    if (l && s.kidemAy >= ayar.kidemAy && s.yeniAylik < ortanca(l)) s.uyarilar.push("YENIDEN_DUSUK");
  }

  const bos = (): ZamToplami => ({ kisi: 0, eskiAylik: 0, yeniAylik: 0, fark: 0, sikismaFarki: 0 });
  const toplam: ZamSonucu["toplam"] = { NET: bos(), "BRÜT": bos() };
  for (const s of satirlar) {
    const t = toplam[s.kisi.tahakkukSekli];
    t.sikismaFarki += s.sikismaFarki;
    if (s.haric) continue;
    t.kisi++; t.eskiAylik += s.eskiAylik; t.yeniAylik += s.yeniAylik; t.fark += s.yeniAylik - s.eskiAylik;
  }
  return { satirlar, toplam };
}

/** Karara yazılacak satırlar: hariç olmayan ve tutarı değişen kişiler. */
export const degisenler = (s: ZamSonucu): ZamSatiri[] => s.satirlar.filter((x) => !x.haric && x.farkKurus !== 0);

export type UcretKararDurumu = "TASLAK" | "UYGULANDI" | "GERI_ALINDI";
export interface UcretKararOzeti {
  id: number; ad: string; yururluk: string; durum: UcretKararDurumu; surum: number; kisi: number;
  farkNetKurus: number; farkBrutKurus: number; olusturan: string; guncelleme: string; uygulayan: string | null; uygulamaZamani: string | null; geriAlan: string | null;
}
export interface UcretKararSatiri {
  personelId: number; firmaKod: string; ad: string; soyad: string; gorev: string | null; ucretSekli: UcretKisi["ucretSekli"]; tahakkukSekli: UcretKisi["tahakkukSekli"];
  eskiKurus: number; yeniKurus: number; uyarilar: ZamUyarisi[];
}
export interface UcretKarari extends UcretKararOzeti { girdi: ZamGirdisi; satirlar: UcretKararSatiri[] }
export interface UcretPersoneli { kisiler: UcretKisi[]; /** Yürürlük yılının asgari ücreti programda tanımlıysa dolu. */ taban: { netKurus: number; brutKurus: number } | null }
