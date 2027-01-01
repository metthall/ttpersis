/**
 * Aylık bordro çekirdeği — SAF (veritabanından bağımsız) hesap orkestrasyonu.
 * `packages/db/src/bordro.ts` içindeki satirHesapla/devirBul'un çekirdek kısmının karşılığıdır; ortak parçalar
 * (`@bordro/db/bordro-saf`) tek kaynaktan gelir. Hesabın kendisi yalnız motordadır (`hesapla`); istemci tutar hesaplamaz.
 *
 * Kapsam dışı (sunucuda henüz yok, uyarı verilir / AÇIK): izin ve avans otomasyonu, tekrar eden kalemler, çıkış ödemeleri,
 * BES, icra/nafaka, çift bordro (ay içi yeniden giriş), SGK tavan aşımı devri, Zirve açılış kayıtları.
 */
import { D, asgariIstisnaPotansiyeli, besKesintisi, hesapla, icraKesintileri, istisnaLimiti, parametre, type BordroGirdi, type IcraDosyasi, type Odeme } from "@bordro/motor";
import { hesaplaBellekli } from "./hesap-bellegi.js";
import { aylikIzinHesapla, izinliPrimGunu, type IzinSatiri } from "@bordro/db/izin";
import { BES_FIRMA_ESIK, CIKIS_ODEMELERI, IHBAR_TAZMINATI, bosPuantaj, donemCikisOdemeleri, donemCikisi, isGunu, iki, tekrarAnahtarlari, tekrarDegerleriCikar, tazminatEkle, tazminatIhbari, tazminatSonucu, tekrarUygula, varsayilanPrimGunu, type DonemCikisi, type OtomatikBesKapsam, type TazminatliSonuc } from "@bordro/db/bordro-saf";
import { kurusa, kurustan } from "@bordro/db/para";
import { sgkAnahtari, sgkOzeti } from "@bordro/db/sgk-devir";
import type { BordroSatiri, PuantajGirdi, SgkBakiye } from "@bordro/db/tipler";
import type Decimal from "decimal.js";

export interface PersonelSatiri {
  id: number;
  sicil_no?: string | null;
  firma_id: number;
  kisi_id: number | null;
  sube_id: number;
  lokasyon_id: number | null;
  ad: string;
  soyad: string;
  ise_giris: string;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  grup: string;
  ucret_kurus: number;
  ucret_sekli: "AYLIK" | "GÜNLÜK";
  tahakkuk_sekli: "NET" | "BRÜT";
  engelli_derece: 1 | 2 | 3 | null;
  ise_giris_devir_kurus: number;
  ise_giris_au_devir_kurus: number;
  asgari_istisna_uygula: number;
  aktarim_donemi: string | null;
  aktarim_devir_kurus: number;
  aktarim_au_devir_kurus: number;
  bes_uygula: number;
  bes_cikis_tarihi: string | null;
  bes_sekli: "ORAN" | "TUTAR" | null;
  bes_orani: string | null;
  bes_tutar_kurus: number | null;
  kanun_no: string;
  evli: number;
  cocuk_sayisi: number;
  cocuk_0_6_sayisi: number;
  /** Ay içi çift bordro: önceki dönem satırı işaretli (istihdam_gecmisi.id), ayın son dönemi null. */
  istihdam_id: number | null;
  ay_ici_onceki: boolean;
  /** Kartın şubesi (SGK bakiyesi anahtarı); dönem şubesi sube_id'den farklı olabilir. */
  kart_sube_id?: number;
  sgk_ara_satir?: boolean;
}

export interface SubeSatiri { id: number; kod: string; ad: string; isveren_istisna_orani: string }

export interface OdemeTanim {
  ad: string; net_mi: number; sgk_li: number; sgk_devir_uygun: number; gv_li: number; damga_li: number;
  tekrar: number; istisna_turu: string | null; sira: number;
}
export interface KesintiTanim {
  ad: string; sgk_matrahindan: number; gv_matrahindan: number; damga_matrahindan: number; isci_prim_tutarindan: number; tekrar: number; sira: number;
}

/** Önceki aylardaki kayıtlı satır (devir ve önceki prim günü için). */
export interface OncekiSatir { id: number; personel_id: number; ay: number; durum: "TASLAK" | "KİLİTLİ"; devir: number; au: number; gun: number | null; puantaj: PuantajGirdi | null; yil: number }
export interface KisiBilgisi { kisi_id: number | null; isten_cikis: string | null }

export interface Baglam {
  firmaKod: string;
  yil: number;
  ay: number;
  odemeTanimlari: Map<string, OdemeTanim>;
  kesintiTanimlari: Map<string, KesintiTanim>;
  subeler: Map<number, SubeSatiri>;
  lokasyonlar: Map<number, string>;
  uyarilar: Set<string>;
  /** Bu yıl, bu aydan önceki kayıtlı satırlar (ay azalan, id azalan). */
  onceki: OncekiSatir[];
  kisiler: Map<number, KisiBilgisi>;
  /** personel id → bu aya değen izinler (tarihler YYYY-MM-DD) */
  izinler: Map<number, IzinSatiri[]>;
  /** personel id → kesinti ayına düşen avans toplamı (kuruş) */
  avanslar: Map<number, number>;
  /** personel id → bu ay geçerli icra/nafaka dosyaları (kalan borç hesaplanmış) */
  icra: Map<number, IcraDosyasi[]>;
  /** SGK tavan aşımı devri: anahtar → önceki iki aydaki son satırın bakiyesi */
  sgkAcilis: Map<string, { gelen: SgkBakiye[]; taslak: boolean }>;
  /** personel id → bu aydaki çıkışları (yeniden işe girişte arşivlenen dahil) */
  cikislar: Map<number, DonemCikisi[]>;
  /** Firmanın otomatik BES (OKS) kapsamı (4632 s. K. ek m.2; 5 çalışan eşiği). */
  firmaBesKapsam: OtomatikBesKapsam;
  firmaSigortaliSayisi: number;
  firmaBesAktif: boolean;
}

export interface KayitliGirdi {
  puantaj: PuantajGirdi;
  ucretKurus?: number;
  ucretSekli?: BordroSatiri["ucretSekli"];
  tahakkukSekli?: BordroSatiri["tahakkukSekli"];
  devirMatrah: string;
  auDevirMatrah: string;
  devirKaynagi: string;
  izin?: unknown;
  otomatikGun?: number;
  avansKurus?: number;
  tekrar?: Record<string, unknown>;
  icra?: Record<string, number>;
  istisnaGunu?: number;
  lokasyonId?: number | null;
  grup?: string;
}

export const satirAnahtari = (personelId: number, istihdamId?: number | null) =>
  istihdamId ? `${personelId}-${istihdamId}` : String(personelId);

/** Ay içi çift bordro / eşzamanlı kayıt: önceki satırdan sonraki satıra taşınan değerler. */
export interface AyIciOnceki { sgkKalan: SgkBakiye[]; devirSonra: Decimal; auDevir: Decimal; istisnaKalan: Decimal }

export function ayIciOnceki(sonuc: { asgariIstisna: unknown; devirMatrahSonra: unknown; tazminat?: unknown } | null, satir: BordroSatiri, yil: number, ay: number, onceki: AyIciOnceki | null): AyIciOnceki | null {
  if (!sonuc) return null;
  const pot = asgariIstisnaPotansiyeli(D(satir.auDevirMatrah), parametre(yil, ay));
  const tavan = onceki ? (pot.lt(onceki.istisnaKalan) ? pot : onceki.istisnaKalan) : pot;
  const fark = tavan.minus(D(String(sonuc.asgariIstisna))).minus(tazminatSonucu(sonuc)?.asgariIstisna ?? 0);
  return { devirSonra: D(String(sonuc.devirMatrahSonra)), auDevir: D(satir.auDevirMatrah), sgkKalan: satir.sgkDevir?.kalan ?? [], istisnaKalan: fark.lt(0) ? D(0) : fark };
}

interface Devir { devir: Decimal; au: Decimal; kaynak: string; eksik: boolean }

/** devirBul'un çekirdek kuralı (ay içi çift bordro ve Zirve açılışı hariç); satırlar önceden okunmuştur. */
export function devirBul(b: Baglam, p: PersonelSatiri, ayIci: AyIciOnceki | null = null): Devir {
  const { yil, ay } = b;
  const kartDevri = p.ise_giris.startsWith(String(yil)) && (p.ise_giris_devir_kurus !== 0 || p.ise_giris_au_devir_kurus !== 0);
  if (ayIci) {
    // Ay içi yeniden giriş: dönemin işe giriş devri; yoksa önceki satırdan sürer (bordro.ts ile aynı)
    return kartDevri
      ? { devir: kurustan(p.ise_giris_devir_kurus), au: p.ise_giris_au_devir_kurus ? kurustan(p.ise_giris_au_devir_kurus) : ayIci.auDevir, kaynak: "işe giriş devri (ay içi yeniden giriş)", eksik: false }
      : { devir: ayIci.devirSonra, au: ayIci.auDevir, kaynak: "aynı ayın önceki dönemi", eksik: false };
  }
  const aktarimAy = p.aktarim_donemi?.startsWith(`${yil}-`) ? Number(p.aktarim_donemi.slice(5, 7)) : null;
  const altSinir = aktarimAy !== null && aktarimAy <= ay ? aktarimAy : 1;
  const girisAyi = p.ise_giris.startsWith(String(yil)) ? Number(p.ise_giris.slice(5, 7)) : 1;
  const alt = Math.max(altSinir, girisAyi);
  const onceki = b.onceki.find((s) => s.personel_id === p.id && s.ay < ay && s.ay >= alt);
  if (onceki) {
    return { devir: kurustan(onceki.devir), au: kurustan(onceki.au), kaynak: `${onceki.ay}. ay bordrosu${onceki.durum === "TASLAK" ? " (kilitsiz)" : ""}`, eksik: false };
  }
  if (!kartDevri && p.kisi_id != null) {
    const oncekiKisi = b.onceki.filter((s) => {
      if (s.ay >= ay || s.ay < altSinir || s.personel_id === p.id) return false;
      const m = b.kisiler.get(s.personel_id);
      return m?.kisi_id === p.kisi_id && m.isten_cikis !== null && m.isten_cikis < p.ise_giris;
    }).sort((x, y) => y.ay - x.ay || y.id - x.id)[0];
    if (oncekiKisi) {
      return { devir: kurustan(oncekiKisi.devir), au: kurustan(oncekiKisi.au), kaynak: `${oncekiKisi.ay}. ay bordrosu (önceki giriş${oncekiKisi.durum === "TASLAK" ? ", kilitsiz" : ""})`, eksik: false };
    }
  }
  const aktarimdanSonraGiris = p.aktarim_donemi !== null && p.ise_giris.slice(0, 7) >= p.aktarim_donemi;
  if (aktarimAy !== null && aktarimAy <= ay && !(aktarimdanSonraGiris && kartDevri)) {
    return { devir: kurustan(p.aktarim_devir_kurus), au: kurustan(p.aktarim_au_devir_kurus), kaynak: `Zirve aktarımı (${p.aktarim_donemi})`, eksik: aktarimAy < ay && !aktarimdanSonraGiris };
  }
  if (p.ise_giris.startsWith(String(yil))) {
    return { devir: kurustan(p.ise_giris_devir_kurus), au: kurustan(p.ise_giris_au_devir_kurus), kaynak: kartDevri ? "personel kartı (işe giriş devri)" : "yok", eksik: false };
  }
  return { devir: D(0), au: D(0), kaynak: ay === 1 ? "yıl başı" : "yok (önceki ay bordrosu yok)", eksik: ay > 1 };
}

export const AVANS_KESINTISI = "AVANS KESİNTİSİ";
export const BES_KESINTISI = "BES KESİNTİSİ";
export const HACIZ_KESINTISI = "HACİZ KESİNTİSİ";
export const NAFAKA_KESINTISI = "NAFAKA KESİNTİSİ";

/** Kartta BES açık ve çıkış (cayma) tarihi bu aydan sonraysa (bordro.ts ile aynı). */
function besUygulanir(p: PersonelSatiri, yil: number, ay: number): boolean {
  if (p.bes_uygula !== 1) return false;
  return !p.bes_cikis_tarihi || p.bes_cikis_tarihi.slice(0, 7) > `${yil}-${iki(ay)}`;
}

/** Bir personelin o ayki bordrosu (yazmaz). */
export function satirHesapla(b: Baglam, p: PersonelSatiri, girilen: PuantajGirdi, kayitli: boolean, ayIci: AyIciOnceki | null = null): { satir: BordroSatiri; sonuc: TazminatliSonuc | null } {
  if (p.ay_ici_onceki && !ayIci) throw new Error("Çift bordro: önceki dönem satırı hesaplanmadan sonraki hesaplanamaz");
  // Kişiye bağlı otomasyonlar çift bordroda yalnız ayın son satırında (iki kez kesilmesin)
  const sonSatir = p.istihdam_id === null;
  const iz = aylikIzinHesapla(b.izinler.get(p.id) ?? [], p, b.yil, b.ay);
  const fiili = varsayilanPrimGunu(p.ise_giris, p.isten_cikis, b.yil, b.ay);
  const gunlukGun = (girilen.ucretSekli ?? p.ucret_sekli) === "GÜNLÜK"
    ? (b.onceki.find((s) => s.personel_id === p.id)?.gun ?? null) : null;
  const otomatikGun = izinliPrimGunu(iz) ?? (gunlukGun === null ? fiili : Math.min(gunlukGun, fiili));
  const avansKurus = sonSatir ? (b.avanslar.get(p.id) ?? 0) : 0;
  const gunElle = girilen.primGunuElle ?? true;
  const avansElle = girilen.avansElle ?? AVANS_KESINTISI in girilen.kesintiler;
  const kesintiler = { ...girilen.kesintiler };
  if (!avansElle) {
    if (avansKurus) kesintiler[AVANS_KESINTISI] = avansKurus;
    else delete kesintiler[AVANS_KESINTISI];
  }
  if (gunElle && iz.eksikGun && girilen.primGunu !== otomatikGun) {
    b.uyarilar.add("Bazı personelin izni var ama prim günü elle girilmiş; otomatiğe döndürmek için Gün hücresini boşaltın.");
  }
  if (avansElle && avansKurus && kesintiler[AVANS_KESINTISI] !== avansKurus) {
    b.uyarilar.add("Bazı personelin avans kesintisi avans kayıtlarından farklı elle girilmiş; otomatiğe döndürmek için hücreyi boşaltın.");
  }
  // Her ay tekrarlanan kalemler: elle girilmediyse önceki kayıtlı aydan (bordro.ts ile aynı kural)
  const odemelerHam = { ...girilen.odemeler };
  const anahtarlar = tekrarAnahtarlari(b.odemeTanimlari, b.kesintiTanimlari);
  const oncekiKayit = anahtarlar.length && sonSatir ? b.onceki.find((s) => s.personel_id === p.id) : undefined;
  const tekrar = oncekiKayit?.puantaj ? tekrarDegerleriCikar(anahtarlar, oncekiKayit.puantaj, `${oncekiKayit.yil}-${iki(oncekiKayit.ay)}`) : {};
  const { elleTekrar } = tekrarUygula(girilen, b.odemeTanimlari, b.kesintiTanimlari, tekrar, odemelerHam, kesintiler);
  // Çıkış ayı: izin ücreti (istisna seçildiyse ihbar) çıkış kaydından (elle girilmedikçe); ihbar normalde Tazminat Bordrosu'na gider
  const cikisKaydi = donemCikisi(b.cikislar.get(p.id), p.istihdam_id, p.isten_cikis);
  const tazminatKurus = tazminatIhbari(cikisKaydi);
  const cikis = donemCikisOdemeleri(cikisKaydi, kayitli);
  if (cikis && !girilen.cikisElle) {
    for (const ad of CIKIS_ODEMELERI) delete odemelerHam[ad];
    Object.assign(odemelerHam, cikis);
  }
  const puantaj: PuantajGirdi = {
    ...girilen, primGunu: gunElle ? girilen.primGunu : otomatikGun, odemeler: odemelerHam, kesintiler,
    primGunuElle: gunElle, avansElle, elleTekrar,
  };

  const sube = b.subeler.get(p.sube_id);
  // Zirve dönem açılışı (Zirve'den içe aktarılan ayın devir/SGK devri/brütleri): masaüstü satirHesapla ile aynı kural
  const z = puantaj.zirveAcilis;
  const devir = z ? { devir: kurustan(z.devir), au: kurustan(z.auDevir), kaynak: "Zirve dönem açılışı", eksik: false } : devirBul(b, p, ayIci);
  const auUst = parametre(b.yil, b.ay).asgariGvMatrahi.times(b.ay - 1);
  if (!z && devir.au.gt(auUst)) {
    devir.au = auUst;
    b.uyarilar.add("Bazı personelin asgari ücret (A.Ü.) devri üst sınırı (ay−1 × asgari matrah) aşıyordu; üst sınıra çekildi. Önceki ay bordrolarını/kart devrini kontrol edin.");
  }
  const acilis = b.sgkAcilis.get(sgkAnahtari(p.kisi_id, p.id, p.kart_sube_id ?? p.sube_id));
  const sgkGelen = z?.sgk ?? ayIci?.sgkKalan ?? acilis?.gelen ?? [];
  if (!z && !ayIci && acilis?.taslak && sgkGelen.length) b.uyarilar.add("SGK devri önceki taslak bordronun son kaydından alındı. Önceki ay kilitlenince tutar değişebilir.");
  if (devir.eksik) b.uyarilar.add("Bazı personelin önceki ay bordrosu yok; kümülatif matrah devri eksik olabilir (0 veya eski aktarım devri alındı); Zirve aktarımı yapın ya da önceki ayları hesaplayın.");
  if (devir.kaynak.includes("kilitsiz")) b.uyarilar.add("Önceki ay(lar) kilitlenmemiş; devreden matrahlar kesin değil.");

  const odemeler: Odeme[] = [];
  const istisnaGunu = puantaj.istisnaGunu ?? isGunu(p, b.yil, b.ay, puantaj.primGunu);
  const odemeKur = (ad: string, kurus: number): Odeme => {
    const t = b.odemeTanimlari.get(ad);
    if (!t) b.uyarilar.add(`"${ad}" için ödeme tanımı yok; SGK'lı, GV'li, damgalı ve net kabul edildi.`);
    const lim = t?.istisna_turu ? istisnaLimiti(t.istisna_turu, b.yil, b.ay, {
      isGunu: istisnaGunu, cocuk: p.cocuk_sayisi, cocuk06: p.cocuk_0_6_sayisi, evli: p.evli === 1,
    }) : {};
    if (t?.istisna_turu === "ÇOCUK" && !p.cocuk_sayisi) b.uyarilar.add(`"${ad}": personel kartında çocuk sayısı yok; istisna uygulanmadı.`);
    if (t?.istisna_turu === "AİLE" && p.evli !== 1) b.uyarilar.add(`"${ad}": personel kartında evli değil; aile yardımı istisnası uygulanmadı.`);
    const kaynak = z?.odemeler[ad];
    const brut = kaynak?.net === kurus && kaynak.brut > 0 && t?.net_mi === 1 ? kaynak.brut : null;
    return {
      ad, tutar: kurustan(brut ?? kurus), sgkLi: t ? t.sgk_li === 1 : true, brutMu: brut !== null || t?.net_mi === 0,
      kaynakNet: brut === null ? undefined : kurustan(kurus),
      sgkDevirUygun: t?.sgk_devir_uygun === 1,
      gvLi: t ? t.gv_li === 1 : true, damgaLi: t ? t.damga_li === 1 : true,
      sgkIstisna: lim.sgk ?? null, gvIstisna: lim.gv ?? null, damgaIstisna: lim.damga ?? null,
      gvIstisnaMaasOrani: lim.gvMaasOrani ?? null,
    };
  };
  // İcra/nafaka dosyası varsa HACİZ / NAFAKA KESİNTİSİ otomatik (elle girilmedikçe)
  const icraDosyalari = sonSatir ? (b.icra.get(p.id) ?? []) : [];
  const icraOtomatik = icraDosyalari.length > 0 && !puantaj.icraElle;
  if (icraOtomatik) { delete puantaj.kesintiler[HACIZ_KESINTISI]; delete puantaj.kesintiler[NAFAKA_KESINTISI]; }
  let icra: Record<string, number> = {};
  // BES matrahtan bağımsız olarak SGK matrahından hesaplanır; önce BES'siz hesap, sonra BES'li
  const besOtomatik = !(puantaj.besElle ?? BES_KESINTISI in girilen.kesintiler);
  if (besOtomatik) delete puantaj.kesintiler[BES_KESINTISI];
  puantaj.besElle = !besOtomatik;
  const toplamKesinti = () => Object.values(puantaj.kesintiler).reduce((a, k) => a + (k || 0), 0);
  const matrahIndirimleri = () => {
    let sgk = 0, gv = 0, damga = 0;
    for (const [ad, kurus] of Object.entries(puantaj.kesintiler)) {
      const t = b.kesintiTanimlari.get(ad);
      if (!kurus || !t) continue;
      if (t.sgk_matrahindan === 1) sgk += kurus;
      if (t.gv_matrahindan === 1) gv += kurus;
      if (t.damga_matrahindan === 1) damga += kurus;
    }
    return { sgkMatrahIndirimi: kurustan(sgk), gvMatrahIndirimi: kurustan(gv), damgaMatrahIndirimi: kurustan(damga) };
  };
  for (const ad of Object.keys(puantaj.kesintiler)) {
    if (puantaj.kesintiler[ad] && !b.kesintiTanimlari.has(ad)) b.uyarilar.add(`"${ad}" için kesinti tanımı yok; yalnız netten düşüldü.`);
  }
  const ucretKurus = puantaj.ucretKurus ?? p.ucret_kurus;
  const ucretSekli = puantaj.ucretSekli ?? p.ucret_sekli;
  if (puantaj.ucretKurus !== undefined) b.uyarilar.add("Bazı personelde bu aya özel ücret var (karttaki ücret yerine kullanıldı).");
  const ayniUcret = z && z.gun === puantaj.primGunu && z.ucret === ucretKurus && z.sekil === ucretSekli;
  const girdi: BordroGirdi = {
    aylikBrut: ayniUcret ? kurustan(z.aylikBrut) : undefined,
    mesaiBrutu: ayniUcret && z.fm1 === puantaj.fm1Saat && z.fm2 === puantaj.fm2Saat ? kurustan(z.mesaiBrut) : undefined,
    vergiIndirimiTutari: z ? kurustan(z.indirim) : undefined,
    damgaAyriYuvarla: !!z,
    yil: b.yil, ay: b.ay, ucret: kurustan(ucretKurus), grup: p.grup,
    sgkDevir: sgkGelen.map((k) => ({ yil: k.yil, ay: k.ay, tutar: kurustan(k.kurus) })), sgkDevirAraSatir: p.sgk_ara_satir,
    ucretSekli, tahakkukSekli: p.tahakkuk_sekli, primGunu: puantaj.primGunu,
    fm1Saat: D(puantaj.fm1Saat || 0), fm2Saat: D(puantaj.fm2Saat || 0), odemeler,
    devirMatrah: devir.devir, auDevirMatrah: devir.au, asgariIstisnaTavani: ayIci && !z ? ayIci.istisnaKalan : null, engelliDerece: p.engelli_derece ?? null,
    sairKesinti: kurustan(toplamKesinti()), ...matrahIndirimleri(),
    isverenIstisnaOrani: D(sube?.isveren_istisna_orani ?? "0"),
    kanunNo: p.kanun_no ?? "",
    asgariIstisnaUygula: p.asgari_istisna_uygula === 1,
  };
  let sonuc: TazminatliSonuc | null = null;
  let hata: string | null = null;
  try {
    for (const [ad, kurus] of Object.entries(puantaj.odemeler)) if (kurus) odemeler.push(odemeKur(ad, kurus));
    sonuc = hesaplaBellekli(girdi);
    if (besOtomatik && besUygulanir(p, b.yil, b.ay)) {
      if (!b.firmaBesAktif) {
        b.uyarilar.add(
          b.firmaBesKapsam === "HARIC"
            ? "Firma otomatik BES kapsamı dışında (Hariç) olarak işaretli; kartında BES açık olan personelden otomatik BES kesilmedi."
            : `Firmanın bu aydaki sigortalı çalışan sayısı (${b.firmaSigortaliSayisi}) yasal eşiğin (${BES_FIRMA_ESIK} kişi, 4632 s. K. ek m.2) altında olduğu için otomatik BES kesilmedi. Firma daha önce OKS kapsamına girdiyse Firmalar ekranından "Dahil" seçin.`,
        );
      } else {
        const bes = kurusa(besKesintisi(sonuc.sgkMatrahi, p.bes_sekli === "ORAN" ? p.bes_orani : null,
          p.bes_sekli === "TUTAR" && p.bes_tutar_kurus ? kurustan(p.bes_tutar_kurus) : null).toFixed(2));
        if (bes) {
          puantaj.kesintiler[BES_KESINTISI] = bes;
          Object.assign(girdi, { sairKesinti: kurustan(toplamKesinti()), ...matrahIndirimleri() });
          sonuc = hesaplaBellekli(girdi);
        }
      }
    }
    if (icraOtomatik) {
      // Hacze esas: yasal kesintiler sonrası net (sair kesintiler öncesi)
      const esas = sonuc.netOdenecek.plus(sonuc.sairKesinti);
      const kes = icraKesintileri(esas, icraDosyalari);
      icra = Object.fromEntries(Object.entries(kes).map(([id, v]) => [id, kurusa(v.toFixed(2))]));
      const tur = new Map(icraDosyalari.map((d) => [d.anahtar, d.tur]));
      const toplam = (t: string) => Object.entries(icra).filter(([id]) => tur.get(id) === t).reduce((a, [, v]) => a + v, 0);
      for (const [ad, t] of [[HACIZ_KESINTISI, "HACİZ"], [NAFAKA_KESINTISI, "NAFAKA"]] as const) {
        const v = toplam(t);
        if (v) puantaj.kesintiler[ad] = v;
      }
      if (Object.keys(icra).length) {
        Object.assign(girdi, { sairKesinti: kurustan(toplamKesinti()), ...matrahIndirimleri() });
        sonuc = hesaplaBellekli(girdi);
      }
    }
    // Tazminat Bordrosu'ndaki ihbar: bu ayın kümülatif matrahıyla vergilenir, ücret bordrosuna girmez
    if (tazminatKurus > 0) {
      sonuc = tazminatEkle(girdi, sonuc, odemeKur(IHBAR_TAZMINATI, tazminatKurus), hesaplaBellekli);
      if (puantaj.odemeler[IHBAR_TAZMINATI]) b.uyarilar.add("Bazı personelin ihbar tazminatı hem Tazminat Bordrosu'nda hem ücret bordrosunda (elle yazılmış). Birini silin: ücret bordrosunda hücreyi boşaltın.");
    }
  } catch (e) { hata = e instanceof Error ? e.message : String(e); }
  if (p.istihdam_id !== null || p.ay_ici_onceki) b.uyarilar.add("Ay içinde çıkıp yeniden giren personel iki satırda (her dönem kendi şube/gün/ücretiyle) hesaplandı.");
  const satir: BordroSatiri = {
    personelId: p.id, sicilNo: p.sicil_no ?? null, istihdamId: p.istihdam_id, anahtar: satirAnahtari(p.id, p.istihdam_id), ad: p.ad, soyad: p.soyad, subeId: p.sube_id, subeKodu: sube?.kod ?? "", subeAdi: sube ? sube.ad : "",
    lokasyonId: p.lokasyon_id ?? null, lokasyonAdi: p.lokasyon_id ? (b.lokasyonlar.get(p.lokasyon_id) ?? "") : "",
    grup: p.grup, ucretKurus, tahakkukSekli: p.tahakkuk_sekli, ucretSekli,
    iseGiris: p.ise_giris, istenCikis: p.isten_cikis, cikisNedeni: p.cikis_nedeni, puantaj, kayitli,
    devirMatrah: devir.devir.toFixed(2), auDevirMatrah: devir.au.toFixed(2), devirKaynagi: devir.kaynak,
    sgkDevir: sonuc ? sgkOzeti(sgkGelen, sonuc, !ayIci, !p.sgk_ara_satir) : undefined,
    izin: iz.ozet || iz.eksikGun ? { ozet: iz.ozet, eksikGun: iz.eksikGun, neden: iz.neden } : null, otomatikGun, avansKurus, tekrar, icra, istisnaGunu,
    kanunNo: p.kanun_no ?? "",
    engelliDerece: p.engelli_derece ?? null,
    asgariIstisnaUygula: p.asgari_istisna_uygula === 1,
    besUygula: p.bes_uygula === 1,
    sonuc: sonuc ? (JSON.parse(JSON.stringify(sonuc)) as Record<string, unknown>) : null, hata,
  };
  return { satir, sonuc };
}

export const bosGirdi = (p: PersonelSatiri, yil: number, ay: number): PuantajGirdi =>
  bosPuantaj(varsayilanPrimGunu(p.ise_giris, p.isten_cikis, yil, ay));

export { kurusa };
