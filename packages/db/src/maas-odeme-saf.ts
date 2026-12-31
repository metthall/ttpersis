/**
 * Esnek çoklu maaş ödeme listesi — saf iş kuralları (veritabanından bağımsız, tam sayı kuruş, float yok).
 * - Sütun başlığı: `gg.aa.yy ödemesi`
 * - Benzersiz işlem kodu: `FNS-<ODEME_KODU>-<SICIL>-<SIRA4>` (örn. `FNS-335-1226-0005`, `FNS-HUZ-0001-0001`)
 * - Akbank IBAN üretimi: `TR` + mod-97 kontrol + `00046` + `0` + 4 hane şube + `888` (TRY) + 9 hane hesap no
 * - Banka hesap kontrolü: önce Şube Kodu + Hesap No; yoksa alternatif geçerli IBAN
 * - Bloke kuralları: `TAM` (bu ve sonraki tüm sütunlar 0), `KISMI` (yalnız bu sütun 0, sonraki sütuna devreder)
 * - İlk sütunda işten çıkmış (nakil hariç) personel varsayılan `KISMI` blokeli gelir
 */
import type {
  BankaHesapDurumu,
  MaasOdemeBloke,
  MaasOdemeEtkinBloke,
  MaasOdemeKaynagi,
} from "./tipler.js";

const TARIH_DESENI = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ISO 13616 / TR IBAN temizleme (boşluksuz büyük harf). */
export function maasIbanTemizle(iban: string | null | undefined): string {
  return String(iban ?? "").replace(/\s+/g, "").toUpperCase();
}

/** TR (26 karakter) ve genel IBAN ISO 7064 mod-97 kontrolü. */
export function maasIbanGecerli(iban: string | null | undefined): boolean {
  const s = maasIbanTemizle(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith("TR") && s.length !== 26) return false;
  const yeniden = s.slice(4) + s.slice(0, 4);
  let kalan = 0;
  for (const c of yeniden) {
    const v = c >= "A" ? String(c.charCodeAt(0) - 55) : c;
    for (const r of v) kalan = (kalan * 10 + Number(r)) % 97;
  }
  return kalan === 1;
}

/** Ödeme tarihini (`YYYY-AA-GG`) sütun başlığına (`gg.aa.yy ödemesi`) çevirir. */
export function odemeSutunBasligi(odemeTarihi: string): string {
  const m = TARIH_DESENI.exec(odemeTarihi.trim());
  if (!m) return `${odemeTarihi} ödemesi`;
  return `${m[3]}.${m[2]}.${m[1]!.slice(2)} ödemesi`;
}

/** Benzersiz finans ödeme işlem kodu üretir: `FNS-<ODEME_KODU>-<SICIL>-<SIRA4>`. */
export function fnsIslemKoduUret(
  odemeKodu: string,
  sicilNo: string | null | undefined,
  personelId: number,
  sira: number,
): string {
  const kod = odemeKodu.trim().replace(/\s+/g, "").toUpperCase();
  const hamSicil = String(sicilNo ?? "").trim().replace(/\s+/g, "").toLocaleUpperCase("tr-TR");
  const sicil = hamSicil || `P${personelId}`;
  const sira4 = String(Math.max(0, Math.trunc(sira))).padStart(4, "0");
  return `FNS-${kod}-${sicil}-${sira4}`;
}

/** Çıkış nedeninin SGK nakil (kod 16 / "NAKİL") olup olmadığını belirler. */
export function nakilCikisiMi(cikisNedeni: string | null | undefined): boolean {
  const s = String(cikisNedeni ?? "").trim();
  if (!s) return false;
  if (/^16(\D|$)/.test(s)) return true;
  return s.toLocaleLowerCase("tr-TR").includes("nakil");
}

/** İşten çıkmış (nakil hariç) personel için ilk ödeme sütununda otomatik kısmi bloke uygulanır. */
export function ilkOdemedeOtomatikKismiBlokeMi(
  istenCikis: string | null | undefined,
  cikisNedeni: string | null | undefined,
): boolean {
  if (!istenCikis || !String(istenCikis).trim()) return false;
  return !nakilCikisiMi(cikisNedeni);
}

/** Akbank TRY şube kodu + hesap numarasından 26 karakter TR IBAN üretir. */
export function akbankIbanUret(
  subeKodu: string | null | undefined,
  hesapNo: string | null | undefined,
): string | null {
  const sube = String(subeKodu ?? "").trim();
  const hesapHam = String(hesapNo ?? "").trim();
  if (!/^\d{1,4}$/.test(sube) || Number(sube) === 0) return null;

  const parcalar = hesapHam.split("-");
  if (parcalar.length > 2) return null;
  const hesapAna = parcalar[0] ?? "";
  if (!/^\d{1,9}$/.test(hesapAna) || Number(hesapAna) === 0) return null;
  if (parcalar.length === 2 && !/^\d{1,3}$/.test(parcalar[1] ?? "")) return null;

  const sube4 = sube.padStart(4, "0");
  const hesap9 = hesapAna.padStart(9, "0");
  const bban = `000460${sube4}888${hesap9}`; // 22 hane
  const modGirdi = `${bban}292700`; // TR00 -> 29 27 00
  let kalan = 0;
  for (const ch of modGirdi) {
    kalan = (kalan * 10 + Number(ch)) % 97;
  }
  const kontrol = String(98 - kalan).padStart(2, "0");
  const iban = `TR${kontrol}${bban}`;
  return maasIbanGecerli(iban) ? iban : null;
}

export interface BankaHesapDegerlendirme {
  durum: BankaHesapDurumu;
  not: string;
  etkinIban: string | null;
  uretilenIban: string | null;
  ibanUretildi: boolean;
}

/** Banka bilgisini değerlendirir: ana veri Şube Kodu + Hesap No; IBAN alternatif veya Akbank için otomatik üretilir. */
export function bankaHesapDegerlendir(g: {
  bankaAdi: string | null | undefined;
  subeKodu: string | null | undefined;
  hesapNo: string | null | undefined;
  iban: string | null | undefined;
}): BankaHesapDegerlendirme {
  const sube = String(g.subeKodu ?? "").trim();
  const hesap = String(g.hesapNo ?? "").trim();
  const temizIban = maasIbanTemizle(g.iban);
  const bankaKucuk = String(g.bankaAdi ?? "").toLocaleLowerCase("tr-TR");
  const akbankMi = !bankaKucuk || bankaKucuk.includes("akbank");

  if (sube && hesap) {
    if (temizIban && !maasIbanGecerli(temizIban)) {
      return {
        durum: "HATALI",
        not: "Banka hesap bilgileri hatalı (IBAN geçersiz)",
        etkinIban: null,
        uretilenIban: null,
        ibanUretildi: false,
      };
    }

    const gecerliIban = temizIban || null;
    if (akbankMi) {
      const akbankIban = akbankIbanUret(sube, hesap);
      if (!akbankIban) {
        return {
          durum: "HATALI",
          not: "Banka hesap bilgileri hatalı (şube kodu veya hesap no geçersiz)",
          etkinIban: null,
          uretilenIban: null,
          ibanUretildi: false,
        };
      }
      const uretilen = gecerliIban ? null : akbankIban;
      return {
        durum: "HAZIR",
        not: uretilen ? "Şube ve hesap no hazır (IBAN üretildi)" : "Şube ve hesap no hazır",
        etkinIban: gecerliIban ?? uretilen,
        uretilenIban: uretilen,
        ibanUretildi: Boolean(uretilen),
      };
    }

    const genelGecerli =
      /^[A-Z0-9]{1,10}$/i.test(sube) &&
      /^[A-Z0-9-]{1,24}$/i.test(hesap) &&
      /[1-9]/.test(sube) &&
      /[1-9]/.test(hesap);
    if (!genelGecerli) {
      return {
        durum: "HATALI",
        not: "Banka hesap bilgileri hatalı (şube kodu veya hesap no geçersiz)",
        etkinIban: null,
        uretilenIban: null,
        ibanUretildi: false,
      };
    }

    return {
      durum: "HAZIR",
      not: "Şube ve hesap no hazır",
      etkinIban: gecerliIban,
      uretilenIban: null,
      ibanUretildi: false,
    };
  }

  if (temizIban) {
    if (maasIbanGecerli(temizIban)) {
      return {
        durum: "HAZIR_IBAN",
        not: "Alternatif IBAN ile hazır",
        etkinIban: temizIban,
        uretilenIban: null,
        ibanUretildi: false,
      };
    }
    return {
      durum: "HATALI",
      not: "Banka hesap bilgileri hatalı (IBAN geçersiz)",
      etkinIban: null,
      uretilenIban: null,
      ibanUretildi: false,
    };
  }

  return {
    durum: "EKSIK",
    not: "Banka hesap bilgileri eksik",
    etkinIban: null,
    uretilenIban: null,
    ibanUretildi: false,
  };
}

export interface SutunHesapGirdisi {
  sutunId: number;
  kaynak: MaasOdemeKaynagi;
  kilitli: boolean;
  bloke: MaasOdemeBloke;
  kayitliTutarKurus: number;
}

export interface SutunHesapSonucu {
  sutunId: number;
  tutarKurus: number;
  etkinBloke: MaasOdemeEtkinBloke;
}

export interface KisiOdemeDagitimSonucu {
  hucreler: SutunHesapSonucu[];
  toplamOdemeKurus: number;
  kalanNetKurus: number;
}

/**
 * Bir kişinin sıralı ödeme sütunlarındaki tutar ve etkin bloke durumlarını hesaplar.
 * - `TAM` bloke: bu sütun ve sonraki tüm sütunlarda ödeme `0` (`TAM` / `TAM_DEVAM`).
 * - `KISMI` bloke: yalnız bu sütunda ödeme `0`; ödenmeyen tutar sonraki sütunlara devreder.
 * - `KOK_MAAS` kaynağı: kişinin o ana kadar ödenen toplamı ile `min(kokMaasNetKurus, bordroNetKurus)` arasındaki farkı öder.
 * - `BORDRO_NET` kaynağı: kişinin kalan `bordroNetKurus - odenenToplam` tutarını öder.
 * - Kilitli sütunda dondurulmuş `kayitliTutarKurus` korunur.
 */
export function sutunTutarlariniHesapla(g: {
  bordroNetKurus: number;
  kokMaasNetKurus: number;
  arabuluculuk?: boolean;
  sutunlar: readonly SutunHesapGirdisi[];
}): KisiOdemeDagitimSonucu {
  const netTavan = g.arabuluculuk ? 0 : Math.max(0, Math.trunc(g.bordroNetKurus));
  const kokHedef = Math.max(0, Math.min(netTavan, Math.trunc(g.kokMaasNetKurus)));
  let odenenToplam = 0;
  let tamBlokeli = false;
  const hucreler: SutunHesapSonucu[] = [];

  for (const s of g.sutunlar) {
    if (s.bloke === "TAM") tamBlokeli = true;

    if (tamBlokeli) {
      hucreler.push({
        sutunId: s.sutunId,
        tutarKurus: 0,
        etkinBloke: s.bloke === "TAM" ? "TAM" : "TAM_DEVAM",
      });
      continue;
    }

    if (s.bloke === "KISMI") {
      hucreler.push({
        sutunId: s.sutunId,
        tutarKurus: 0,
        etkinBloke: "KISMI",
      });
      continue;
    }

    let tutarKurus = 0;
    if (s.kilitli) {
      tutarKurus = Math.max(0, Math.trunc(s.kayitliTutarKurus));
    } else {
      const kalan = Math.max(0, netTavan - odenenToplam);
      if (s.kaynak === "KOK_MAAS") {
        tutarKurus = Math.max(0, Math.min(kalan, kokHedef - odenenToplam));
      } else {
        tutarKurus = kalan;
      }
    }

    odenenToplam += tutarKurus;
    hucreler.push({
      sutunId: s.sutunId,
      tutarKurus,
      etkinBloke: "YOK",
    });
  }

  return {
    hucreler,
    toplamOdemeKurus: odenenToplam,
    kalanNetKurus: Math.max(0, netTavan - odenenToplam),
  };
}
