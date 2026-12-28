/**
 * Ücret pusulasında gösterilecek bilgilerin bordro satırından türetilmesi (saf; veritabanı bağımlılığı yok):
 * brüt ücret, fazla mesai (FM1) / resmi tatil (FM2), ek ödemeler ve ücretten düşen eksik günler. Hesap yapmaz,
 * motorun sonucunu ayırıp gösterir; toplamlar her zaman bordrodaki tutarlarla aynıdır.
 */
import { ayAraligi, varsayilanPrimGunu } from "./bordro-saf.js";
import { k, kalemler, kurusDegeri, type CiktiIzin, type CiktiMesaiOnayi, type CiktiVerisi } from "./cikti-ortak.js";
import { GUN_DUSEN } from "./izin.js";
import type { BordroSatiri } from "./tipler.js";

/** `net` null = net karşılığı bordrodan tek başına çıkarılamıyor (ör. aynı ayda iki brüt kalem). */
export interface PusulaKalemi { ad: string; saat: number | null; net: number | null; brut: number }
export interface PusulaEksikGun {
  gun: number;
  /** İzin kayıtları: kısa kod (R / Üİ / DZ), ad, takvim günü ve ay içinde kalan tarihleri */
  kayitlar: Array<{ kod: string; ad: string; gun: number; bas: string; bitis: string }>;
  /** SGK eksik gün nedeni kodu */
  neden: string | null;
  /** Ay 30 gün çekmediği için doğan fark (Şubat'ta +2/+1, 31 günlük ayda −1); izinler takvim, ücret 30 gün üzerindendir */
  takvimFarki: number;
  /** Hiçbir izin kaydına bağlanamayan gün sayısı */
  nedensiz: number;
}
export interface PusulaBilgisi {
  gunlukBrut: number | null;
  aylikBrut: number | null;
  ucret: PusulaKalemi;
  mesailer: PusulaKalemi[];
  ekOdemeler: PusulaKalemi[];
  eksik: PusulaEksikGun | null;
}

const FM1 = "FM1 Fazla mesai";
const FM2 = "FM2 Resmi tatil";
/** Bordrodaki tek kalemlik onaylı mesai ödemesi (`mesai_onay`) ve resmi tatil çalışması ödemesi */
const ONAYLI_MESAI = "FAZLA MESAİ";
const TATIL_ODEMESI = "UGBT";
const TUR_ADI: Record<string, [kod: string, ad: string]> = {
  RAPOR: ["R", "Rapor"], "ÜCRETSİZ": ["Üİ", "Ücretsiz izin"], DEVAMSIZLIK: ["DZ", "Devamsızlık"],
};

const saat = (metin: string | undefined) => Number(metin ?? 0) || 0;

/** Tek mesai kalemini saat × çarpan ağırlığıyla FM1/FM2'ye ayırır; iki parçanın toplamı kalemin kendisidir. */
function bol(net: number, brut: number, s1: number, s2: number, agirlik1: number, agirlik2: number): PusulaKalemi[] {
  if (!s2) return [{ ad: FM1, saat: s1 || null, net, brut }];
  if (!s1) return [{ ad: FM2, saat: s2, net, brut }];
  const oran = agirlik1 / (agirlik1 + agirlik2);
  const net1 = Math.round(net * oran);
  const brut1 = Math.round(brut * oran);
  return [{ ad: FM1, saat: s1, net: net1, brut: brut1 }, { ad: FM2, saat: s2, net: net - net1, brut: brut - brut1 }];
}

function kalemleriAyir(v: CiktiVerisi, s: BordroSatiri, onay: CiktiMesaiOnayi | undefined) {
  const mesailer: PusulaKalemi[] = [];
  const ekOdemeler: PusulaKalemi[] = [];
  const s1 = saat(s.puantaj.fm1Saat);
  const s2 = saat(s.puantaj.fm2Saat);
  for (const x of kalemler(s)) {
    const net = kurusDegeri(x.net);
    const brut = kurusDegeri(x.brut);
    if (x.ad === "F.MESAİ 1") mesailer.push({ ad: FM1, saat: s1, net, brut });
    else if (x.ad === "F.MESAİ 2") mesailer.push({ ad: FM2, saat: s2, net, brut });
    else if (x.ad === "F.MESAİ") mesailer.push(...bol(net, brut, s1, s2, s1 * 1.5, s2));
    else if (x.ad === ONAYLI_MESAI) {
      // saat ayrımı yalnız bordrodaki tutar onaylanan tutarla aynıysa bilinir
      const o = onay && onay.tutarKurus === net ? onay : null;
      mesailer.push(...(o
        ? bol(net, brut, o.fazlaDk / 60, o.tatilDk / 60, o.fazlaDk * v.mesaiYuzde.fazla, o.tatilDk * v.mesaiYuzde.tatil)
        : [{ ad: FM1, saat: null, net, brut }]));
    } else if (x.ad === TATIL_ODEMESI) mesailer.push({ ad: FM2, saat: null, net: v.brutOdemeler.has(x.ad) ? null : net, brut });
    else ekOdemeler.push({ ad: x.ad, saat: null, net: v.brutOdemeler.has(x.ad) ? null : net, brut });
  }
  return { mesailer: mesailer.sort((a, b) => a.ad.localeCompare(b.ad, "tr")), ekOdemeler };
}

const gunSayisi = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

export function pusulaEksikGun(s: BordroSatiri, izinler: CiktiIzin[], yil: number, ay: number): PusulaEksikGun | null {
  const gun = varsayilanPrimGunu(s.iseGiris, s.istenCikis, yil, ay) - s.puantaj.primGunu;
  if (gun <= 0) return null;
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = s.iseGiris > bas ? s.iseGiris : bas;
  const cikis = s.istenCikis?.slice(0, 10);
  const sonGun = cikis && cikis < son ? cikis : son;
  const kayitlar = izinler
    .filter((i) => GUN_DUSEN.has(i.tur) && i.baslangic <= sonGun && i.bitis >= ilk)
    .map((i) => {
      const a = i.baslangic > ilk ? i.baslangic : ilk;
      const b = i.bitis < sonGun ? i.bitis : sonGun;
      const [kod, ad] = TUR_ADI[i.tur]!;
      return { kod, ad, gun: gunSayisi(a, b), bas: a, bitis: b };
    })
    .sort((a, b) => a.bas.localeCompare(b.bas));
  const acilis = s.puantaj.zirveAcilis;
  const neden = s.izin?.neden ?? (acilis?.gun === s.puantaj.primGunu ? acilis.eksikNeden : null) ?? null;
  const fark = gun - kayitlar.reduce((t, x) => t + x.gun, 0);
  const takvimFarki = kayitlar.length && ilk === bas && sonGun === son && fark === 30 - Number(son.slice(8, 10)) ? fark : 0;
  return { gun, kayitlar, neden, takvimFarki, nedensiz: takvimFarki ? 0 : Math.max(0, fark) };
}

export function pusulaBilgisi(v: CiktiVerisi, s: BordroSatiri): PusulaBilgisi {
  const { mesailer, ekOdemeler } = kalemleriAyir(v, s, s.istihdamId === null ? v.mesaiOnaylari.get(s.personelId) : undefined);
  const gun = s.puantaj.primGunu;
  const gunluk = s.ucretSekli === "GÜNLÜK";
  const maasBrut = k(s, "aylikBrut");
  const brutUcretli = s.tahakkukSekli === "BRÜT";
  const ucret: PusulaKalemi = {
    ad: `Ücret (${gun} gün)`, saat: null, brut: maasBrut,
    net: brutUcretli ? null : Math.round(gunluk ? s.ucretKurus * gun : (s.ucretKurus * gun) / 30),
  };
  // Neti ayrıca girilmemiş TEK kalem varsa karşılığı ay netinden kalandır; birden çoksa ayrıştırılamaz
  const hepsi = [ucret, ...mesailer, ...ekOdemeler];
  const bilinmeyen = hepsi.filter((x) => x.net === null);
  if (bilinmeyen.length === 1) {
    const ayNeti = k(s, "netOdenecek") + Object.values(s.puantaj.kesintiler).reduce((t, d) => t + (d || 0), 0);
    bilinmeyen[0]!.net = ayNeti - hepsi.reduce((t, x) => t + (x.net ?? 0), 0);
  }
  // Brüt ücretlide karttaki ücret; net ücretlide bu ayın ücret brütünün güne bölünmüşü (30 gün karşılığı aylık)
  const gunlukBrut = brutUcretli ? (gunluk ? s.ucretKurus : s.ucretKurus / 30) : gun ? maasBrut / gun : null;
  return {
    gunlukBrut: gunlukBrut === null ? null : Math.round(gunlukBrut),
    aylikBrut: gunlukBrut === null ? null : Math.round(gunlukBrut * 30),
    ucret, mesailer, ekOdemeler,
    eksik: pusulaEksikGun(s, v.izinler.get(s.personelId) ?? [], v.donem.yil, v.donem.ay),
  };
}
