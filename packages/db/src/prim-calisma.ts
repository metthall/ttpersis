/**
 * İkramiye ve Merkez – Depo prim çalışmaları: tipler, gelişmiş dağıtım kuralları ve tutar hesabı (saf).
 * Bordro hesabı değildir; tutar NET'tir ve bordroya yalnız önerilir.
 * AÇIK: ikramiyenin yıl içindeki dönemleri, tutarı, kıdem basamakları, kıstelyevm ve izin düşümü şirket kararıdır;
 * program kural varsaymaz, çalışmayı açan kişi seçer.
 */
import { D, Decimal } from "@bordro/motor";
import type { LokasyonBirim } from "./tipler.js";
import type { Harf } from "./ucret-bant.js";

export type PrimCalismaTuru = "IKRAMIYE" | "MERKEZ_DEPO";
export type PrimCalismaYontemi = "SABIT" | "MAAS" | "ELLE";
export type KistIzinTuru = "ÜCRETSİZ" | "RAPOR" | "DEVAMSIZLIK";
export type PrimYuvarlamaAdimi = 0 | 100 | 1000 | 5000 | 10000 | 50000 | 100000;

export const PRIM_CALISMA_KALEMI: Record<PrimCalismaTuru, string> = { IKRAMIYE: "İKRAMİYE", MERKEZ_DEPO: "TEŞVİK PRİMİ" };
export const PRIM_CALISMA_YONTEMI: Record<PrimCalismaYontemi, string> = { SABIT: "Herkese aynı tutar", MAAS: "Net ücretin yüzdesi", ELLE: "Kişi kişi elle" };
export const KIST_IZIN_TURLERI: readonly KistIzinTuru[] = ["ÜCRETSİZ", "RAPOR", "DEVAMSIZLIK"];
export const PRIM_YUVARLAMA_ADIMLARI: readonly PrimYuvarlamaAdimi[] = [0, 100, 1000, 5000, 10000, 50000, 100000];
export const PRIM_DONEM_AYLARI = [1, 3, 6, 12] as const;

export interface KidemBasamagi {
  /** En az bu kadar tam ay kıdem (çalışma ayı sonuna göre) */
  minAy: number;
  /** Yüzde: 100 = tam tutar, 50 = yarım tutar */
  yuzde: number;
}

export interface PerformansNotuKurali {
  etkin: boolean;
  /** Notun okunacağı performans yılı (varsayılan: çalışma yılı - 1) */
  yil: number;
  /** Yüzde çarpanlar: 100 = etkisiz, 120 = +%20, 0 = almaz */
  carpanlar: { A: number; B: number; C: number; D: number; YOK: number };
}

export interface KistKurali {
  etkin: boolean;
  /** Hak ediş süresi (ay): çalışma ayı dahil geriye doğru */
  donemAy: 1 | 3 | 6 | 12;
  /** İşe giriş-çıkışa ek olarak seçili izin türleri çalışılan günden düşülür */
  izinDus: boolean;
  izinTurleri: KistIzinTuru[];
}

export interface ButceHedefi {
  tur: "NET" | "MALIYET";
  tutarKurus: number;
}

export interface PrimCalismaKurallari {
  kist?: KistKurali;
  kidemBasamaklari?: KidemBasamagi[];
  performansNotu?: PerformansNotuKurali;
  /** Birim bazlı yüzde çarpan (100 = etkisiz) */
  birimOranlari?: Partial<Record<LokasyonBirim, number>>;
  /** Kademe kodu bazlı yüzde çarpan (100 = etkisiz) */
  kademeCarpanlari?: Record<string, number>;
  /** Pozitif hesaplanan tutar için alt sınır (kuruş) */
  tabanKurus?: number | null;
  /** Pozitif hesaplanan tutar için üst sınır (kuruş) */
  tavanKurus?: number | null;
  /** Yuvarlama adımı (kuruş): 100 = 1 TL, 10000 = 100 TL */
  yuvarlamaKurus?: PrimYuvarlamaAdimi;
  /** Bütçeye sığdırma ölçeği: 10000 = %100,00 */
  olcekOnBinde?: number | null;
  /** Uygulanan son bütçe hedefi bilgisi */
  butceHedef?: ButceHedefi | null;
  /** Brüt veya günlük ücretli personelin aylık baz net ücretini bordro motorundan çöz */
  brutUcretliNetCevir?: boolean;
}

export interface PrimCalismaGirdisi {
  tur: PrimCalismaTuru;
  ad: string;
  yil: number;
  ay: number;
  yontem: PrimCalismaYontemi;
  sabitKurus: number | null;
  /** 100 = bir net ücret */
  maasYuzde: number | null;
  aciklama: string | null;
  /** Senaryo çalışmaları bordroya önerilemez ve ana özet toplamlarına girmez */
  senaryo?: boolean;
  kurallar?: PrimCalismaKurallari;
}

export interface PrimCalismaOzeti extends PrimCalismaGirdisi {
  id: number;
  durum: "TASLAK" | "GÖNDERİLDİ";
  surum: number;
  senaryo: boolean;
  kurallar: PrimCalismaKurallari;
  kisiSayisi: number;
  eksikSayisi: number;
  toplamKurus: number;
  oneri: { bekleyen: number; onayli: number; reddedilen: number };
}

export interface PrimCalismaKisisi {
  personelId: number;
  ad: string;
  sicilNo: string | null;
  firmaId: number;
  firmaKod: string;
  birim: LokasyonBirim | null;
  lokasyon: string | null;
  gorev: string | null;
  /** Aylık net ücret; brüt ya da günlük ücretlide brutUcretliNetCevir kapalıysa null */
  ucretKurus: number | null;
  performans: number;
  elleKurus: number | null;
  notu: string | null;
  kidemAy: number | null;
  calisilanGun: number | null;
  donemGun: number | null;
  dusulenIzinGun: number;
  kademeKod: string | null;
  performansHarf: Harf | null;
  brutUcretMi: boolean;
  istenCikis: string | null;
  /** null: hesaplanamadı (elle tutar gerekir) */
  tutarKurus: number | null;
  hesapOzeti: string | null;
  oneri: "onerildi" | "onaylandi" | "reddedildi" | "geri_alindi" | null;
}

export interface PrimCalismasi extends PrimCalismaOzeti {
  kisiler: PrimCalismaKisisi[];
}

export interface PrimCalismaKapsami {
  firmaId: number | null;
  birim: LokasyonBirim | null;
  kidemAy: number;
  lokasyonIdler?: number[];
  gorevler?: string[];
  kademeKodlari?: string[];
  sadeceAktif?: boolean;
  personelIdler?: number[];
}

export interface PrimCalismaKopyaGirdisi {
  ad: string;
  yil: number;
  ay: number;
  senaryo: boolean;
  kisileriKopyala: boolean;
  elleTutarlariKopyala: boolean;
}

export interface PrimKirilimSatiri {
  anahtar: string;
  ad: string;
  kisiSayisi: number;
  tutarliSayisi: number;
  netKurus: number;
  ortalamaNetKurus: number;
  ortancaNetKurus: number;
  payYuzde: number;
  brutFarkKurus?: number;
  isverenMaliyetFarkKurus?: number;
  maliyetCarpani?: number | null;
}

export interface PrimMaliyetSatiri {
  personelId: number;
  ad: string;
  sicilNo: string | null;
  firmaId: number;
  firmaKod: string;
  birim: LokasyonBirim | null;
  lokasyon: string | null;
  kademeKod: string | null;
  netKurus: number;
  brutFarkKurus: number;
  isverenSgkFarkKurus: number;
  isverenIssizlikFarkKurus: number;
  isverenIstisnaFarkKurus: number;
  gelirVergisiFarkKurus: number;
  damgaFarkKurus: number;
  isverenMaliyetFarkKurus: number;
  maliyetCarpani: number | null;
  sgkTavanAsti: boolean;
  sgkDevirArtisKurus: number;
  gvDilimOnce: number;
  gvDilimSonra: number;
}

export interface PrimMaliyetOzeti {
  yil: number;
  ay: number;
  kisiSayisi: number;
  toplamNetKurus: number;
  toplamBrutFarkKurus: number;
  toplamIsverenSgkFarkKurus: number;
  toplamIsverenIssizlikFarkKurus: number;
  toplamIsverenIstisnaFarkKurus: number;
  toplamGelirVergisiFarkKurus: number;
  toplamDamgaFarkKurus: number;
  toplamIsverenMaliyetFarkKurus: number;
  maliyetCarpani: number | null;
  sgkTavanAsanSayisi: number;
  toplamSgkDevirArtisKurus: number;
  gvDilimAtlayanSayisi: number;
}

export interface PrimMaliyetAnalizi {
  calismaId: number;
  ozet: PrimMaliyetOzeti;
  kiyas: PrimMaliyetOzeti | null;
  kirilim: {
    firma: PrimKirilimSatiri[];
    birim: PrimKirilimSatiri[];
    lokasyon: PrimKirilimSatiri[];
    kademe: PrimKirilimSatiri[];
  };
  satirlar: PrimMaliyetSatiri[];
  uyarilar: string[];
}

export interface PrimSenaryoKiyasSatiri {
  id: number;
  ad: string;
  yil: number;
  ay: number;
  senaryo: boolean;
  durum: "TASLAK" | "GÖNDERİLDİ";
  kuralMetni: string;
  kisiSayisi: number;
  tutarliSayisi: number;
  eksikSayisi: number;
  toplamNetKurus: number;
  ortalamaNetKurus: number;
  ortancaNetKurus: number;
  netFarkKurus: number;
  netFarkYuzde: number | null;
  toplamBrutFarkKurus: number | null;
  toplamIsverenMaliyetFarkKurus: number | null;
  maliyetCarpani: number | null;
  maliyetFarkKurus: number | null;
  sgkTavanAsanSayisi: number | null;
  gvDilimAtlayanSayisi: number | null;
}

export interface PrimSenaryoKiyasSonucu {
  bazId: number;
  maliyetDahil: boolean;
  satirlar: PrimSenaryoKiyasSatiri[];
  uyarilar: string[];
}

export interface PrimExcelSatirDurumu {
  satirNo: number;
  firmaKod: string;
  sicilNo: string;
  ad: string;
  personelId: number | null;
  durum: "YENI" | "GUNCELLENECEK" | "DEGISMEDI" | "HATA";
  performans: number | null;
  elleKurus: number | null;
  notu: string | null;
  mesaj: string | null;
}

export interface PrimExcelOnizleme {
  anahtar: string;
  dosyaAdi: string;
  yeniSayisi: number;
  guncelleSayisi: number;
  degismeyenSayisi: number;
  hataSayisi: number;
  satirlar: PrimExcelSatirDurumu[];
}

export interface PrimCalismaSecenekleri {
  lokasyonlar: Array<{ id: number; ad: string; birim: LokasyonBirim | null }>;
  gorevler: string[];
  kademeler: Array<{ kod: string; ad: string }>;
  personeller: Array<{
    personelId: number;
    ad: string;
    sicilNo: string | null;
    firmaKod: string;
    birim: LokasyonBirim | null;
    lokasyon: string | null;
    gorev: string | null;
    istenCikis: string | null;
  }>;
  kariyerIzni: boolean;
}

export interface PrimCiktiSecenek {
  maliyetDahil?: boolean;
  kiyasIdler?: number[];
}

const iki = (n: number): string => String(n).padStart(2, "0");

/** İki YYYY-MM-DD tarihi arasındaki kapsayıcı takvim günü sayısı (bas > son ise 0). */
function kapsayiciGun(bas: string, son: string): number {
  if (bas > son) return 0;
  const [y1, m1, g1] = bas.split("-").map(Number) as [number, number, number];
  const [y2, m2, g2] = son.split("-").map(Number) as [number, number, number];
  const t1 = Date.UTC(y1, m1 - 1, g1);
  const t2 = Date.UTC(y2, m2 - 1, g2);
  return Math.floor((t2 - t1) / 86_400_000) + 1;
}

/** Çalışma ayı dahil geriye doğru `donemAy` aylık hak ediş aralığı ve toplam takvim günü sayısı. */
export function hakEdisAraligi(yil: number, ay: number, donemAy: 1 | 3 | 6 | 12): { bas: string; son: string; toplamGun: number } {
  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const son = `${yil}-${iki(ay)}-${iki(sonGun)}`;
  const basTarih = new Date(Date.UTC(yil, ay - donemAy, 1));
  const bas = `${basTarih.getUTCFullYear()}-${iki(basTarih.getUTCMonth() + 1)}-01`;
  return { bas, son, toplamGun: kapsayiciGun(bas, son) };
}

/** İşe giriş ve işten çıkış tarihlerinin hak ediş aralığıyla kesişen kapsayıcı takvim günü sayısı. */
export function calisilanGunHesapla(iseGiris: string, istenCikis: string | null, bas: string, son: string): number {
  const ilk = iseGiris > bas ? iseGiris : bas;
  const sonGun = istenCikis && istenCikis < son ? istenCikis : son;
  return kapsayiciGun(ilk, sonGun);
}

/** `minAy <= kidemAy` koşulunu sağlayan en yüksek basamağın yüzdesini döner; eşleşmezse 0, liste boşsa 100. */
export function kidemBasamagiOrani(kidemAy: number | null, basamaklar: readonly KidemBasamagi[]): number {
  if (!basamaklar.length) return 100;
  if (kidemAy === null) return 0;
  let secilen: KidemBasamagi | null = null;
  for (const b of basamaklar) {
    if (b.minAy <= kidemAy && (!secilen || b.minAy > secilen.minAy)) secilen = b;
  }
  return secilen ? secilen.yuzde : 0;
}

/** Çalışmanın kurallarını kısa ve okunaklı Türkçe metne çevirir. */
export function kuralOzetiMetni(c: Pick<PrimCalismaGirdisi, "yontem" | "sabitKurus" | "maasYuzde" | "kurallar">): string {
  const parcalar: string[] = [];
  if (c.yontem === "SABIT") {
    const tl = ((c.sabitKurus ?? 0) / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    parcalar.push(`Kişi başı ${tl} ₺`);
  } else if (c.yontem === "MAAS") {
    parcalar.push(`Net ücretin %${c.maasYuzde ?? 0}'i`);
  } else {
    parcalar.push(PRIM_CALISMA_YONTEMI.ELLE);
  }
  const kr = c.kurallar;
  if (kr?.brutUcretliNetCevir && c.yontem === "MAAS") parcalar.push("brüt→net");
  if (kr?.kidemBasamaklari?.length) parcalar.push(`${kr.kidemBasamaklari.length} kıdem basamağı`);
  if (kr?.kist?.etkin) parcalar.push(`${kr.kist.donemAy} ay kıst${kr.kist.izinDus ? " (izin düşer)" : ""}`);
  if (kr?.performansNotu?.etkin) parcalar.push(`${kr.performansNotu.yil} performans notu`);
  if (kr?.birimOranlari && Object.keys(kr.birimOranlari).length) parcalar.push("birim çarpanı");
  if (kr?.kademeCarpanlari && Object.keys(kr.kademeCarpanlari).length) parcalar.push("kademe çarpanı");
  if (kr?.tabanKurus != null || kr?.tavanKurus != null) parcalar.push("taban/tavan");
  if (kr?.yuvarlamaKurus && kr.yuvarlamaKurus > 0) {
    parcalar.push(`${(kr.yuvarlamaKurus / 100).toLocaleString("tr-TR")} ₺ yuvarlama`);
  }
  if (kr?.olcekOnBinde != null && kr.olcekOnBinde !== 10_000) {
    const yz = (kr.olcekOnBinde / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    parcalar.push(`bütçe ölçeği %${yz}`);
  }
  return parcalar.join(" · ");
}

export type TutarHesapKisisi = Pick<PrimCalismaKisisi, "ucretKurus" | "performans" | "elleKurus"> &
  Partial<Pick<PrimCalismaKisisi, "kidemAy" | "calisilanGun" | "donemGun" | "dusulenIzinGun" | "birim" | "kademeKod" | "performansHarf">>;

/** Tutar ve okunaklı hesap özeti (Decimal, ROUND_HALF_UP; ara yuvarlama yok). Elle tutar her zaman geçerlidir. */
export function primCalismaTutariDetay(
  c: Pick<PrimCalismaGirdisi, "yontem" | "sabitKurus" | "maasYuzde" | "kurallar">,
  k: TutarHesapKisisi,
): { tutarKurus: number | null; hesapOzeti: string | null } {
  if (k.elleKurus !== null) return { tutarKurus: k.elleKurus, hesapOzeti: "Elle tutar" };
  let taban: Decimal | null = null;
  const parcalar: string[] = [];
  if (c.yontem === "SABIT") {
    taban = D(c.sabitKurus ?? 0);
    parcalar.push("sabit");
  } else if (c.yontem === "MAAS") {
    if (k.ucretKurus === null) return { tutarKurus: null, hesapOzeti: null };
    taban = D(k.ucretKurus).times(c.maasYuzde ?? 0).div(100);
    parcalar.push(`%${c.maasYuzde ?? 0}`);
  } else {
    return { tutarKurus: null, hesapOzeti: null };
  }

  let sonuc = taban;
  if (k.performans !== 100) {
    sonuc = sonuc.times(k.performans).div(100);
    parcalar.push(`perf %${k.performans}`);
  }

  const kr = c.kurallar;
  if (kr?.kidemBasamaklari?.length) {
    const kOran = kidemBasamagiOrani(k.kidemAy ?? null, kr.kidemBasamaklari);
    sonuc = sonuc.times(kOran).div(100);
    parcalar.push(`kıdem %${kOran}`);
  }

  if (kr?.kist?.etkin && k.donemGun != null && k.donemGun > 0) {
    const hamGun = k.calisilanGun ?? k.donemGun;
    const dusulen = kr.kist.izinDus ? (k.dusulenIzinGun ?? 0) : 0;
    const etkinGun = Math.max(0, Math.min(k.donemGun, hamGun - dusulen));
    if (etkinGun < k.donemGun) {
      sonuc = sonuc.times(etkinGun).div(k.donemGun);
      parcalar.push(`kıst ${etkinGun}/${k.donemGun}${dusulen ? ` (-${dusulen}g izin)` : ""}`);
    }
  }

  if (kr?.performansNotu?.etkin) {
    const harf = k.performansHarf ?? null;
    const anahtar = harf ?? "YOK";
    const carpan = kr.performansNotu.carpanlar[anahtar];
    sonuc = sonuc.times(carpan).div(100);
    parcalar.push(`not ${harf ?? "yok"}(%${carpan})`);
  }

  if (kr?.birimOranlari) {
    const birimAnahtar: LokasyonBirim = k.birim ?? "DİĞER";
    if (kr.birimOranlari[birimAnahtar] != null) {
      const oran = kr.birimOranlari[birimAnahtar]!;
      if (oran !== 100) {
        sonuc = sonuc.times(oran).div(100);
        parcalar.push(`${birimAnahtar} %${oran}`);
      }
    }
  }

  if (kr?.kademeCarpanlari && k.kademeKod && kr.kademeCarpanlari[k.kademeKod] != null) {
    const oran = kr.kademeCarpanlari[k.kademeKod]!;
    if (oran !== 100) {
      sonuc = sonuc.times(oran).div(100);
      parcalar.push(`${k.kademeKod} %${oran}`);
    }
  }

  if (kr?.olcekOnBinde != null && kr.olcekOnBinde !== 10_000) {
    sonuc = sonuc.times(kr.olcekOnBinde).div(10_000);
    const yz = (kr.olcekOnBinde / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
    parcalar.push(`ölçek %${yz}`);
  }

  let kurus = sonuc.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (kurus.gt(0)) {
    if (kr?.yuvarlamaKurus && kr.yuvarlamaKurus > 0) {
      const adim = D(kr.yuvarlamaKurus);
      const yuvarlanmis = kurus.div(adim).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(adim);
      if (!yuvarlanmis.eq(kurus)) parcalar.push("yuv");
      kurus = yuvarlanmis;
    }
    if (kr?.tabanKurus != null && kurus.lt(kr.tabanKurus)) {
      kurus = D(kr.tabanKurus);
      parcalar.push("taban");
    }
    if (kr?.tavanKurus != null && kurus.gt(kr.tavanKurus)) {
      kurus = D(kr.tavanKurus);
      parcalar.push("tavan");
    }
  }

  return { tutarKurus: Math.max(0, kurus.toNumber()), hesapOzeti: parcalar.join(" × ") };
}

/** Tutar = taban × çarpanlar; yarım kuruş yukarı. Elle girilen tutar her zaman geçerlidir. */
export function primCalismaTutari(
  c: Pick<PrimCalismaGirdisi, "yontem" | "sabitKurus" | "maasYuzde" | "kurallar">,
  k: TutarHesapKisisi,
): number | null {
  return primCalismaTutariDetay(c, k).tutarKurus;
}

function ortanca(sayilar: readonly number[]): number {
  if (!sayilar.length) return 0;
  const s = [...sayilar].sort((a, b) => a - b);
  const o = Math.floor(s.length / 2);
  return s.length % 2 ? s[o]! : Math.round((s[o - 1]! + s[o]!) / 2);
}

/** Kişileri firma, birim, lokasyon ve kademe bazında kırılım tablolarına toplar. */
export function primKirilimHesapla(
  kisiler: readonly Pick<PrimCalismaKisisi, "personelId" | "firmaKod" | "birim" | "lokasyon" | "kademeKod" | "tutarKurus">[],
  maliyetMap?: ReadonlyMap<number, { brutFarkKurus: number; isverenMaliyetFarkKurus: number }>,
): {
  firma: PrimKirilimSatiri[];
  birim: PrimKirilimSatiri[];
  lokasyon: PrimKirilimSatiri[];
  kademe: PrimKirilimSatiri[];
} {
  const toplamNet = kisiler.reduce((t, k) => t + (k.tutarKurus ?? 0), 0);
  const grupla = (sec: (k: (typeof kisiler)[number]) => string): PrimKirilimSatiri[] => {
    const m = new Map<string, { kisi: number; tutarlar: number[]; brut: number; maliyet: number }>();
    for (const k of kisiler) {
      const ad = sec(k);
      let g = m.get(ad);
      if (!g) { g = { kisi: 0, tutarlar: [], brut: 0, maliyet: 0 }; m.set(ad, g); }
      g.kisi++;
      if (k.tutarKurus !== null && k.tutarKurus > 0) g.tutarlar.push(k.tutarKurus);
      const mal = maliyetMap?.get(k.personelId);
      if (mal) { g.brut += mal.brutFarkKurus; g.maliyet += mal.isverenMaliyetFarkKurus; }
    }
    return [...m.entries()]
      .map(([ad, g]): PrimKirilimSatiri => {
        const net = g.tutarlar.reduce((t, x) => t + x, 0);
        return {
          anahtar: ad,
          ad,
          kisiSayisi: g.kisi,
          tutarliSayisi: g.tutarlar.length,
          netKurus: net,
          ortalamaNetKurus: g.tutarlar.length ? Math.round(net / g.tutarlar.length) : 0,
          ortancaNetKurus: ortanca(g.tutarlar),
          payYuzde: toplamNet > 0 ? Math.round((net / toplamNet) * 1000) / 10 : 0,
          ...(maliyetMap ? {
            brutFarkKurus: g.brut,
            isverenMaliyetFarkKurus: g.maliyet,
            maliyetCarpani: net > 0 ? Math.round((g.maliyet / net) * 1000) / 1000 : null,
          } : {}),
        };
      })
      .sort((a, b) => b.netKurus - a.netKurus || a.ad.localeCompare(b.ad, "tr"));
  };
  return {
    firma: grupla((k) => k.firmaKod),
    birim: grupla((k) => k.birim ?? "BELİRSİZ"),
    lokasyon: grupla((k) => k.lokasyon ?? "Belirtilmemiş"),
    kademe: grupla((k) => k.kademeKod ?? "Kademesiz"),
  };
}

/**
 * Elle girilen tutarları sabit tutup kurallı kişilerin tutarını hedef net bütçeye sığdıran `olcekOnBinde` değerini çözer.
 * `olcekOnBinde` ∈ [1, 100000] (10000 = %100). Hedefi aşmayan en yüksek ölçek döner.
 */
export function netButceOlcegiHesapla(
  c: Pick<PrimCalismaGirdisi, "yontem" | "sabitKurus" | "maasYuzde" | "kurallar">,
  kisiler: readonly TutarHesapKisisi[],
  hedefNetKurus: number,
): { olcekOnBinde: number; toplamNetKurus: number } {
  if (hedefNetKurus <= 0) throw new Error("Hedef bütçe sıfırdan büyük olmalıdır");
  const elleToplam = kisiler.filter((k) => k.elleKurus !== null).reduce((t, k) => t + (k.elleKurus ?? 0), 0);
  if (elleToplam > hedefNetKurus) {
    const tl = (elleToplam / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    throw new Error(`Elle girilen tutarların toplamı (${tl} ₺) hedef bütçeyi aşıyor`);
  }
  const kurallilar = kisiler.filter((k) => k.elleKurus === null);
  const olc = (olcek: number): number => {
    const cfg = { ...c, kurallar: { ...c.kurallar, olcekOnBinde: olcek } };
    let top = elleToplam;
    for (const k of kurallilar) top += primCalismaTutari(cfg, k) ?? 0;
    return top;
  };
  if (!kurallilar.length) throw new Error("Ölçeklenecek kurallı kişi yok (tüm tutarlar elle girilmiş)");
  const tabanToplam = olc(1);
  if (tabanToplam > hedefNetKurus) {
    const tl = (tabanToplam / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    throw new Error(`Minimum ölçekte bile toplam (${tl} ₺) hedef bütçeyi aşıyor (taban tutar veya yuvarlama kuralını kontrol edin)`);
  }
  let alt = 1, ust = 100_000, enIyi = 1, enIyiToplam = tabanToplam;
  while (alt <= ust) {
    const orta = Math.floor((alt + ust) / 2);
    const t = olc(orta);
    if (t <= hedefNetKurus) {
      enIyi = orta;
      enIyiToplam = t;
      alt = orta + 1;
    } else {
      ust = orta - 1;
    }
  }
  if (enIyi === 100_000 && enIyiToplam < hedefNetKurus && enIyiToplam === elleToplam) {
    throw new Error("Kurallı kişilerin tutarı 0 olduğu için hedef bütçeye ölçeklenemiyor");
  }
  return { olcekOnBinde: enIyi, toplamNetKurus: enIyiToplam };
}
