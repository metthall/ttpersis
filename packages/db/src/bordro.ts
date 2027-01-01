/**
 * Aylık bordro servisi: firma + yıl/ay bazında puantaj, hesap ve kilit.
 *
 * - Dönem kaydı şube bazlıdır (bordro_donemi: sube_id, yil, ay, puantaj_no=1); ekran firma-ay olarak çalışır.
 * - TASLAK dönem her açılışta güncel personel kartı + kayıtlı puantajla yeniden hesaplanır (yazmadan).
 *   Puantaj kaydedilince o satırın girdi ve sonucu yazılır. KİLİTLİ dönem kayıtlı sonuçtan gösterilir.
 * - Kümülatif GV / asgari ücret matrahı devri: aynı yıl içinde personelin bir önceki bordro satırından;
 *   yoksa Zirve aktarımı bu yıldaysa aktarım devrinden; yoksa ve işe giriş bu yıldaysa personel kartındaki
 *   işe giriş devrinden; yoksa 0 (uyarıyla).
 * - Kilit sırayla: önceki aylar kilitlenmeden bir ay kilitlenemez, sonraki ay kilitliyken kilit açılamaz.
 * - Çift bordro (şema v15): ay içinde çıkıp yeniden girişte her istihdam dönemi ayrı satırdır (kendi şube/grup/ücret ve
 *   günüyle). Önceki dönemin satırı istihdam_id taşır; sonraki satırın GV devri dönemin işe giriş devri (Zirve) ya da önceki
 *   satırın devri + GV matrahı, A.Ü. devri aynı ayın başındaki değer (Zirve 12/15). Kişiye bağlı otomasyonlar (avans,
 *   tekrar eden kalemler, icra, çıkış ödemeleri) yalnız ayın son satırına uygulanır.
 */
import { D, asgariIstisnaPotansiyeli, besKesintisi, hesapla, icraKesintileri, istisnaLimiti, parametre, type BordroGirdi, type Odeme } from "@bordro/motor";
import { HACIZ_KESINTISI, NAFAKA_KESINTISI, aylikIcraDosyalari } from "./icra.js";
import { aydakiDonemler, firmaIstihdamGecmisi } from "./istihdam.js";
import { bordroKodu, siraAta } from "./bordro-kodu.js";
import { AVANS_KESINTISI, aylikAvans, aylikIzin, izinliPrimGunu } from "./izin.js";
import { denetle } from "./kayitlar.js";
import { BES_FIRMA_ESIK, CIKIS_ODEMELERI, IHBAR_TAZMINATI, TEKRAR_DISI, ayAraligi, bosPuantaj, donemCikisOdemeleri, donemCikisi, firmaBesKapsamindaMi, iki, isGunu, maliyetiTazele, puantajDogrula, tanimlariBirlestir, tazminatEkle, tazminatIhbari, tazminatSonucu, tekrarAnahtarlari, tekrarDegerleriCikar, tekrarUygula, varsayilanPrimGunu, type CikisTutarlari, type DonemCikisi, type TazminatliSonuc, type OtomatikBesKapsam } from "./bordro-saf.js";
import { CIKISLAR_SQLITE } from "./tazminat-saf.js";
import { odemeKilitKontrol } from "./odeme.js";
import { kurusa, kurustan, tlMetni } from "./para.js";
import { sgkAcilislari, sgkAnahtari, sgkOzeti } from "./sgk-devir.js";
import type { SgkBakiye } from "./tipler.js";
import type Decimal from "decimal.js";
import type { BordroDonemi, BordroSatiri, DonemDurumu, PersonelBordroOzeti, PuantajGirdi, PuantajKaydi, SatirIzni, TekrarDegeri } from "./tipler.js";
import type { BordroKilitHedefi } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

interface PersonelSatiri {
  id: number;
  sicil_no?: string | null;
  /** Ayın son dönemi değilse o dönemin istihdam_gecmisi id'si (çift bordronun önceki satırı). */
  istihdam_id: number | null;
  /** Aynı ayda bu dönemden önce başka dönem var (çift bordronun sonraki satırı). */
  ay_ici_onceki: boolean;
  sgk_ara_satir?: boolean;
  /** Önceki dönem şubesi, aynı kartın ay içi dönemlerini ayırmamalı. */
  kart_sube_id?: number;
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
}

interface SubeSatiri {
  id: number;
  kod: string;
  ad: string;
  isveren_istisna_orani: string;
}

interface OdemeTanim {
  ad: string;
  net_mi: number;
  sgk_li: number;
  sgk_devir_uygun: number;
  gv_li: number;
  damga_li: number;
  /** 1: her ay önceki aydan otomatik gelir */
  tekrar: number;
  /** Kısmi istisna türü (YEMEK/YOL/ÇOCUK/AİLE/SAĞLIK) */
  istisna_turu: string | null;
  sira: number;
}

/** Zirve: Ek Kesinti Bilgileri — "ilgili matrahlardan düşülsün" bayrakları. */
interface KesintiTanim {
  ad: string;
  sgk_matrahindan: number;
  gv_matrahindan: number;
  damga_matrahindan: number;
  isci_prim_tutarindan: number;
  tekrar: number;
  sira: number;
}

interface KayitliSatir {
  id: number;
  donem_id: number;
  personel_id: number;
  istihdam_id: number | null;
  girdi: string;
  sonuc: string;
  sgk_devir: string | null;
}

interface KayitliGirdi {
  puantaj: PuantajGirdi;
  ucretKurus?: number;
  ucretSekli?: BordroSatiri["ucretSekli"];
  tahakkukSekli?: BordroSatiri["tahakkukSekli"];
  devirMatrah: string;
  auDevirMatrah: string;
  devirKaynagi: string;
  izin?: SatirIzni | null;
  otomatikGun?: number;
  avansKurus?: number;
  tekrar?: Record<string, TekrarDegeri>;
  /** icra dosyası id -> bu ay kesilen (kuruş) */
  icra?: Record<string, number>;
  istisnaGunu?: number;
  /** O ayki çalışma lokasyonu (personel kartından). */
  lokasyonId?: number | null;
  /** O ayki personel grubu (çift bordroda dönemin grubu). */
  grup?: string;
}

export { isGunu, varsayilanPrimGunu };

/** Ekran/puantaj satır anahtarı: kişi + (çift bordroda önceki dönem). */
export const satirAnahtari = (personelId: number, istihdamId: number | null | undefined) =>
  istihdamId ? `${personelId}-${istihdamId}` : String(personelId);

/** Bir ayın satırları arasında "en son" olan önce: kartın/ayın son dönemi (NULL), sonra girişe göre. */
const SON_SATIR_SIRASI = "(b.istihdam_id IS NULL) DESC, (SELECT g.ise_giris FROM istihdam_gecmisi g WHERE g.id = b.istihdam_id) DESC";
/** Personelin bu aydaki bütün çıkışları (yeniden girişte arşivlenen dahil; önizlemede kartınki yerine denenen kayıt). */
function aydakiCikislar(vt: Veritabani, b: Baglam, personelId: number): DonemCikisi[] {
  const l = vt.tum<DonemCikisi>(
    `SELECT c.istihdam_id, c.cikis_tarihi, c.ihbar_kurus, c.izin_kurus, c.izin_tanimi, c.ihbar_bordroya_yaz FROM ${CIKISLAR_SQLITE} c
     WHERE c.personel_id = :p AND substr(c.cikis_tarihi, 1, 7) = :d`, { p: personelId, d: `${b.yil}-${iki(b.ay)}` });
  if (b.deneme?.personelId !== personelId) return l;
  return [{ ...b.deneme.kayit, istihdam_id: null, cikis_tarihi: b.deneme.cikisTarihi }, ...l.filter((x) => x.istihdam_id != null)];
}

/** Her ay tekrarlanan tanımlar için personelin bu aydan önceki son kayıtlı bordro satırındaki tutarlar. */
function tekrarDegerleri(vt: Veritabani, b: Baglam, personelId: number): Record<string, TekrarDegeri> {
  const anahtarlar = tekrarAnahtarlari(b.odemeTanimlari, b.kesintiTanimlari);
  if (!anahtarlar.length) return {};
  const onceki = vt.tek<{ girdi: string; yil: number; ay: number }>(
    `SELECT b.girdi, d.yil, d.ay FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
     WHERE b.personel_id = :p AND d.puantaj_no = 1 AND d.yil * 100 + d.ay < :ya ORDER BY d.yil * 100 + d.ay DESC, ${SON_SATIR_SIRASI} LIMIT 1`,
    { p: personelId, ya: b.yil * 100 + b.ay });
  if (!onceki) return {};
  return tekrarDegerleriCikar(anahtarlar, (JSON.parse(onceki.girdi) as KayitliGirdi).puantaj, `${onceki.yil}-${iki(onceki.ay)}`);
}

/** Personelin bu aydan önceki son kayıtlı bordro satırındaki prim günü (yoksa null). */
function oncekiPrimGunu(vt: Veritabani, personelId: number, yil: number, ay: number): number | null {
  const r = vt.tek<{ gun: number | null }>(
    `SELECT json_extract(b.girdi, '$.puantaj.primGunu') AS gun FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
     WHERE b.personel_id = :p AND d.puantaj_no = 1 AND d.yil * 100 + d.ay < :ya ORDER BY d.yil * 100 + d.ay DESC, ${SON_SATIR_SIRASI} LIMIT 1`,
    { p: personelId, ya: yil * 100 + ay });
  return r?.gun == null ? null : Number(r.gun);
}

/**
 * İzin ve avans kayıtlarını puantaja uygular: elle girilmediyse prim günü izinlerden, AVANS KESİNTİSİ avanslardan.
 * Bayrağı olmayan eski kayıtlarda prim günü elle sayılır; avans, kesinti girilmişse elle sayılır.
 */
function puantajCoz(vt: Veritabani, b: Baglam, p: PersonelSatiri, puantaj: PuantajGirdi, kayitli: boolean) {
  const iz = aylikIzin(vt, p, b.yil, b.ay);
  const fiili = varsayilanPrimGunu(p.ise_giris, p.isten_cikis, b.yil, b.ay);
  // Günlük ücretlide tam ay 30 gün varsayılmaz: önceki kayıtlı ayın prim günü (yoksa fiilî gün) — ayda birkaç gün çalışanlar
  const gunlukGun = (puantaj.ucretSekli ?? p.ucret_sekli) === "GÜNLÜK" ? oncekiPrimGunu(vt, p.id, b.yil, b.ay) : null;
  const otomatikGun = izinliPrimGunu(iz) ?? (gunlukGun === null ? fiili : Math.min(gunlukGun, fiili));
  // Kişiye bağlı otomasyonlar çift bordroda yalnız ayın son satırında (iki kez kesilmesin)
  const sonSatir = p.istihdam_id === null;
  const avansKurus = sonSatir ? aylikAvans(vt, p.id, b.yil, b.ay) : 0;
  const gunElle = puantaj.primGunuElle ?? true;
  const avansElle = puantaj.avansElle ?? AVANS_KESINTISI in puantaj.kesintiler;
  const kesintiler = { ...puantaj.kesintiler };
  if (!avansElle) {
    if (avansKurus) kesintiler[AVANS_KESINTISI] = avansKurus;
    else delete kesintiler[AVANS_KESINTISI];
  }
  if (gunElle && iz.eksikGun && puantaj.primGunu !== otomatikGun) {
    b.uyarilar.add("Bazı personelin izni var ama prim günü elle girilmiş; otomatiğe döndürmek için Gün hücresini boşaltın.");
  }
  // Her ay tekrarlanan kalemler: elle girilmediyse önceki aydan
  const tekrar = sonSatir ? tekrarDegerleri(vt, b, p.id) : {};
  const odemeler = { ...puantaj.odemeler };
  const { elleTekrar } = tekrarUygula(puantaj, b.odemeTanimlari, b.kesintiTanimlari, tekrar, odemeler, kesintiler);
  // Çıkış ayı: izin ücreti (istisna seçildiyse ihbar) çıkış kaydından (elle girilmedikçe); ihbar normalde Tazminat Bordrosu'na gider
  const cikisKaydi = donemCikisi(aydakiCikislar(vt, b, p.id), p.istihdam_id, p.isten_cikis);
  const cikis = donemCikisOdemeleri(cikisKaydi, kayitli);
  if (cikis && !puantaj.cikisElle) {
    for (const ad of CIKIS_ODEMELERI) delete odemeler[ad];
    Object.assign(odemeler, cikis);
  }
  if (avansElle && avansKurus && kesintiler[AVANS_KESINTISI] !== avansKurus) {
    b.uyarilar.add("Bazı personelin avans kesintisi avans kayıtlarından farklı elle girilmiş; otomatiğe döndürmek için hücreyi boşaltın.");
  }
  return {
    puantaj: {
      ...puantaj, primGunu: gunElle ? puantaj.primGunu : otomatikGun, odemeler, kesintiler, primGunuElle: gunElle, avansElle,
      elleTekrar,
    },
    izin: iz.ozet || iz.eksikGun ? { ozet: iz.ozet, eksikGun: iz.eksikGun, neden: iz.neden } : null,
    otomatikGun, avansKurus, tekrar, tazminatKurus: tazminatIhbari(cikisKaydi),
  };
}

/** Genel + firmaya özel tanımlar; aynı adda firmaya özel ve en son başlayan geçerli. Sistem tanımları erken dönemlere de uygulanır. */
export function tanimlar<T extends { ad: string }>(vt: Veritabani, tablo: "odeme_tanimi" | "kesinti_tanimi", firmaId: number, donem: string): Map<string, T> {
  const satirlar = vt.tum<T>(
    `SELECT * FROM ${tablo} WHERE (firma_id IS NULL OR firma_id = :f) AND baslangic <= :d
     ORDER BY (firma_id IS NOT NULL), baslangic`, { f: firmaId, d: donem });
  const sistemAdlari = new Set(
    vt.tum<{ ad: string }>(`SELECT DISTINCT ad FROM ${tablo} WHERE firma_id IS NULL`).map((x) => x.ad),
  );
  const zatenVar = new Set(satirlar.map((s) => s.ad));
  const erkenler = [...sistemAdlari].some((ad) => !zatenVar.has(ad))
    ? vt.tum<T & { baslangic: string; firma_id: number | null }>(
      `SELECT * FROM ${tablo} WHERE firma_id IS NULL OR firma_id = :f
       ORDER BY baslangic ASC, (firma_id IS NOT NULL) ASC`, { f: firmaId })
    : [];
  return tanimlariBirlestir(satirlar, sistemAdlari, erkenler);
}

function donemler(vt: Veritabani, firmaId: number, yil: number, ay: number) {
  return vt.tum<{ id: number; sube_id: number; durum: DonemDurumu; kilit_zamani: string | null }>(
    `SELECT d.id, d.sube_id, d.durum, d.kilit_zamani FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
     WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1`, { f: firmaId, y: yil, a: ay });
}

function kayitliSatirlar(vt: Veritabani, firmaId: number, yil: number, ay: number): Map<string, KayitliSatir> {
  const r = vt.tum<KayitliSatir>(
    `SELECT b.id, b.donem_id, b.personel_id, b.istihdam_id, b.girdi, b.sonuc,
       ${vt.surum >= 33 ? "b.sgk_devir" : "NULL"} AS sgk_devir FROM bordro_satiri b
     JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
     WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1`, { f: firmaId, y: yil, a: ay });
  return new Map(r.map((x) => [satirAnahtari(x.personel_id, x.istihdam_id), x]));
}

/** Çift bordroda aynı ayın önceki dönem satırının sonucu (sonraki satırın devri bundan). */
interface AyIciOnceki {
  sgkKalan: SgkBakiye[];
  devirSonra: Decimal;
  auDevir: Decimal;
  /** Ay içi çift bordro: bu satırdan sonra aynı ayda kalan asgari istisna tavanı (Zirve: iki satırın toplamı aylık potansiyeli aşmaz). */
  istisnaKalan: Decimal;
}

function devirBul(vt: Veritabani, p: PersonelSatiri, yil: number, ay: number, ayIci: AyIciOnceki | null = null) {
  const kartDevri = p.ise_giris.startsWith(String(yil)) && (p.ise_giris_devir_kurus !== 0 || p.ise_giris_au_devir_kurus !== 0);
  if (ayIci) {
    // Ay içi yeniden giriş: Zirve dönemin "İşe Giriş Dev.Matrahı"nı kullanır (15'te 12); girilmemişse önceki satırdan sürer.
    // A.Ü. devri ayın başındaki değer (iki satırın istisnası birlikte aylık tutarı aşmaz). AÇIK: yasal sıra, Zirve ayarı.
    return kartDevri
      ? { devir: kurustan(p.ise_giris_devir_kurus), au: p.ise_giris_au_devir_kurus ? kurustan(p.ise_giris_au_devir_kurus) : ayIci.auDevir,
          kaynak: "işe giriş devri (ay içi yeniden giriş)", eksik: false }
      : { devir: ayIci.devirSonra, au: ayIci.auDevir, kaynak: "aynı ayın önceki dönemi", eksik: false };
  }
  // Zirve aktarımı bu yıl ve bu aydan önce/bu ayda ise, aktarım ayından önceki satırlar (varsa) yok sayılır.
  const aktarimAy = p.aktarim_donemi?.startsWith(`${yil}-`) ? Number(p.aktarim_donemi.slice(5, 7)) : null;
  const altSinir = aktarimAy !== null && aktarimAy <= ay ? aktarimAy : 1;
  // Yıl içinde yeniden girişte (çıkıştan sonra yeni dönem) eski dönemin devri sürmez: Zirve ve resmî beyanname dönem
  // girişinden başlar (Eylül/Ekim 2026 sınaması). Dönem devri kartta/istihdam kaydında (varsayılan 0) tutulur.
  const girisAyi = p.ise_giris.startsWith(String(yil)) ? Number(p.ise_giris.slice(5, 7)) : 1;
  const onceki = vt.tek<{ devir: number; au: number; ay: number; durum: DonemDurumu }>(
    `SELECT b.devir_sonra_kurus devir, b.au_devir_sonra_kurus au, d.ay, d.durum FROM bordro_satiri b
     JOIN bordro_donemi d ON d.id = b.donem_id
     WHERE b.personel_id = :p AND d.yil = :y AND d.ay < :a AND d.ay >= :alt AND d.puantaj_no = 1
     ORDER BY d.ay DESC, ${SON_SATIR_SIRASI} LIMIT 1`,
    { p: p.id, y: yil, a: ay, alt: Math.max(altSinir, girisAyi) });
  if (onceki) {
    return {
      devir: kurustan(onceki.devir), au: kurustan(onceki.au),
      kaynak: `${onceki.ay}. ay bordrosu${onceki.durum === "TASLAK" ? " (kilitsiz)" : ""}`,
      eksik: false,
    };
  }
  if (!kartDevri && p.kisi_id != null) {
    const oncekiKisi = vt.tek<{ devir: number; au: number; ay: number; durum: DonemDurumu }>(
      `SELECT b.devir_sonra_kurus devir, b.au_devir_sonra_kurus au, d.ay, d.durum FROM bordro_satiri b
       JOIN bordro_donemi d ON d.id = b.donem_id
       JOIN personel p2 ON p2.id = b.personel_id
       WHERE p2.firma_id = :f AND p2.kisi_id = :k AND p2.id <> :p AND p2.isten_cikis < :g
         AND d.yil = :y AND d.ay < :a AND d.ay >= :alt AND d.puantaj_no = 1
       ORDER BY d.ay DESC, b.id DESC LIMIT 1`,
      { f: p.firma_id, k: p.kisi_id, p: p.id, g: p.ise_giris, y: yil, a: ay, alt: altSinir });
    if (oncekiKisi) {
      return {
        devir: kurustan(oncekiKisi.devir), au: kurustan(oncekiKisi.au),
        kaynak: `${oncekiKisi.ay}. ay bordrosu (önceki giriş${oncekiKisi.durum === "TASLAK" ? ", kilitsiz" : ""})`,
        eksik: false,
      };
    }
  }
  // Aktarım ayında ya da sonra işe girene aktarım devri (o tarihte kart yoktu) değil, kartın işe giriş devri uygulanır
  const aktarimdanSonraGiris = p.aktarim_donemi !== null && p.ise_giris.slice(0, 7) >= p.aktarim_donemi;
  if (aktarimAy !== null && aktarimAy <= ay && !(aktarimdanSonraGiris && kartDevri)) {
    return {
      devir: kurustan(p.aktarim_devir_kurus), au: kurustan(p.aktarim_au_devir_kurus),
      kaynak: `Zirve aktarımı (${p.aktarim_donemi})`, eksik: aktarimAy < ay && !aktarimdanSonraGiris,
    };
  }
  if (p.ise_giris.startsWith(String(yil))) {
    return {
      devir: kurustan(p.ise_giris_devir_kurus), au: kurustan(p.ise_giris_au_devir_kurus),
      kaynak: kartDevri ? "personel kartı (işe giriş devri)" : "yok", eksik: false,
    };
  }
  return { devir: D(0), au: D(0), kaynak: ay === 1 ? "yıl başı" : "yok (önceki ay bordrosu yok)", eksik: ay > 1 };
}

interface Baglam {
  sgkAcilis: ReturnType<typeof sgkAcilislari>;
  yil: number;
  ay: number;
  odemeTanimlari: Map<string, OdemeTanim>;
  kesintiTanimlari: Map<string, KesintiTanim>;
  subeler: Map<number, SubeSatiri>;
  lokasyonlar: Map<number, string>;
  uyarilar: Set<string>;
  firmaBesKapsam: OtomatikBesKapsam;
  firmaSigortaliSayisi: number;
  firmaBesAktif: boolean;
  deneme?: CikisDenemesi;
}

/** Kaydedilmemiş çıkışın bordroya etkisi (önizleme): kişinin satırı bu değerlerle hesaplanır, hiçbir şey yazılmaz. */
export interface CikisDenemesi {
  personelId: number; cikisTarihi: string; cikisNedeni: string; kayit: CikisTutarlari; puantaj: (p: PuantajGirdi) => PuantajGirdi;
}

function baglamKur(vt: Veritabani, firmaId: number, yil: number, ay: number): Baglam {
  const donem = `${yil}-${iki(ay)}`;
  const { bas, son } = ayAraligi(yil, ay);
  const firmaBesKapsam: OtomatikBesKapsam = vt.surum >= 50
    ? (vt.tek<{ otomatik_bes: OtomatikBesKapsam }>("SELECT otomatik_bes FROM firma WHERE id = :f", { f: firmaId })?.otomatik_bes ?? "OTOMATIK")
    : "OTOMATIK";
  // 4632 s. K. ek m.2: tüm SGK şubelerinde o ayki tekil sigortalı çalışan sayısı (SGK dışı YÖNETİM hariç)
  const firmaSigortaliSayisi = vt.tek<{ n: number }>(
    `SELECT count(DISTINCT CASE WHEN p.kisi_id IS NOT NULL THEN 'k:' || p.kisi_id ELSE 'p:' || p.id END) AS n
       FROM personel p
      WHERE p.firma_id = :f AND p.grup <> 'YÖNETİM'
        AND (
          (p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :bas))
          OR EXISTS (
            SELECT 1 FROM istihdam_gecmisi g
             WHERE g.personel_id = p.id AND g.ise_giris <= :son AND g.isten_cikis >= :bas
          )
        )`, { f: firmaId, bas, son })?.n ?? 0;
  return {
    yil, ay,
    sgkAcilis: sgkAcilislari(vt, firmaId, yil, ay),
    odemeTanimlari: tanimlar<OdemeTanim>(vt, "odeme_tanimi", firmaId, donem),
    kesintiTanimlari: tanimlar<KesintiTanim>(vt, "kesinti_tanimi", firmaId, donem),
    subeler: new Map(vt.tum<SubeSatiri>("SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = :f", { f: firmaId }).map((s) => [s.id, s])),
    lokasyonlar: new Map(vt.tum<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon")
      .map((l) => [l.id, l.ad])),
    uyarilar: new Set(),
    firmaBesKapsam,
    firmaSigortaliSayisi,
    firmaBesAktif: firmaBesKapsamindaMi(firmaBesKapsam, firmaSigortaliSayisi),
  };
}

/**
 * Hesap önbelleği: `hesapla` saf bir işlevdir (aynı girdi, aynı sonuç). Taslak ay her açılışta SQL'den yeniden okunur ama
 * girdisi değişmeyen satır yeniden brütleştirilmez (sürenin ~%80'i motorda). Anahtar girdinin tamamı olduğundan
 * geçersiz kılma gerekmez; parametreler motorun içindedir. Yalnız başarılı sonuçlar saklanır, sonuç değiştirilmemelidir.
 */
const HESAP_SINIRI = 20_000;
const hesapOnbellegi = new Map<string, ReturnType<typeof hesapla>>();

function hesaplaOnbellekli(girdi: BordroGirdi): ReturnType<typeof hesapla> {
  const anahtar = JSON.stringify(girdi);
  const hazir = hesapOnbellegi.get(anahtar);
  const sonuc = hazir ?? hesapla(girdi);
  // Son kullanılan sona alınır; sınır aşılınca en eskisi atılır
  if (hazir) hesapOnbellegi.delete(anahtar);
  else if (hesapOnbellegi.size >= HESAP_SINIRI) hesapOnbellegi.delete(hesapOnbellegi.keys().next().value!);
  hesapOnbellegi.set(anahtar, sonuc);
  return sonuc;
}

/** Bir personelin o ayki bordrosunu hesaplar (yazmaz). */
export const BES_KESINTISI = "BES KESİNTİSİ";

/** Kartta BES açık ve çıkış (cayma) tarihi bu aydan sonraysa. */
function besUygulanir(p: PersonelSatiri, yil: number, ay: number): boolean {
  if (p.bes_uygula !== 1) return false;
  return !p.bes_cikis_tarihi || p.bes_cikis_tarihi.slice(0, 7) > `${yil}-${iki(ay)}`;
}

function satirHesapla(
  vt: Veritabani, b: Baglam, p: PersonelSatiri, girilen: PuantajGirdi, kayitli: boolean, ayIci: AyIciOnceki | null = null,
) {
  const { puantaj, izin, otomatikGun, avansKurus, tekrar, tazminatKurus } = puantajCoz(vt, b, p, girilen, kayitli);
  const sube = b.subeler.get(p.sube_id);
  if (p.ay_ici_onceki && !ayIci) throw new Error("Çift bordro: önceki dönem satırı hesaplanmadan sonraki hesaplanamaz");
  const z = puantaj.zirveAcilis;
  const devir = z ? { devir: kurustan(z.devir), au: kurustan(z.auDevir), kaynak: "Zirve dönem açılışı", eksik: false } : devirBul(vt, p, b.yil, b.ay, ayIci);
  // Güvenlik: A.Ü. (asgari ücret) kümülatif matrahı ayda en çok asgari GV matrahı kadar artar; (ay−1) × matrahı aşamaz.
  // Aşıyorsa devir zinciri kopmuş/şişmiştir (ör. işe giriş devri araya girmiş); resmî beyannamede (Eylül/Ekim 2026) 12 kişide
  // yanlış dilim ve istisna ürettiği görüldü. Üst sınıra çekilir ve uyarılır.
  const auUst = parametre(b.yil, b.ay).asgariGvMatrahi.times(b.ay - 1);
  if (!z && devir.au.gt(auUst)) {
    devir.au = auUst;
    b.uyarilar.add("Bazı personelin asgari ücret (A.Ü.) devri üst sınırı (ay−1 × asgari matrah) aşıyordu; üst sınıra çekildi. Önceki ay bordrolarını/kart devrini kontrol edin.");
  }
  const acilis = b.sgkAcilis.get(sgkAnahtari(p.kisi_id, p.id, p.kart_sube_id ?? p.sube_id));
  const sgkGelen = z?.sgk ?? ayIci?.sgkKalan ?? acilis?.gelen ?? [];
  if (!z && !ayIci && acilis?.taslak && sgkGelen.length) {
    b.uyarilar.add("SGK devri önceki taslak bordronun son kaydından alındı. Önceki ay kilitlenince tutar değişebilir.");
  }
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
  const icraDosyalari = p.istihdam_id === null ? aylikIcraDosyalari(vt, p.id, b.yil, b.ay) : [];
  const icraOtomatik = icraDosyalari.length > 0 && !puantaj.icraElle;
  if (icraOtomatik) {
    delete puantaj.kesintiler[HACIZ_KESINTISI];
    delete puantaj.kesintiler[NAFAKA_KESINTISI];
  }
  let icra: Record<string, number> = {};
  // BES matrahtan bağımsız olarak SGK matrahından hesaplanır; önce BES'siz hesap, sonra BES'li
  const besOtomatik = !(puantaj.besElle ?? BES_KESINTISI in girilen.kesintiler);
  if (besOtomatik) delete puantaj.kesintiler[BES_KESINTISI];
  puantaj.besElle = !besOtomatik;
  const toplamKesinti = () => Object.values(puantaj.kesintiler).reduce((a, k) => a + (k || 0), 0);
  /** Kesinti tanımında "matrahından düşülsün" olan kesintilerin toplamları (tanımsız kesinti yalnız netten düşer). */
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
    sgkDevir: sgkGelen.map(k => ({ yil: k.yil, ay: k.ay, tutar: kurustan(k.kurus) })),
    sgkDevirAraSatir: p.sgk_ara_satir,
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
    sonuc = hesaplaOnbellekli(girdi);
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
          sonuc = hesaplaOnbellekli(girdi);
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
        sonuc = hesaplaOnbellekli(girdi);
      }
    }
    // Tazminat Bordrosu'ndaki ihbar: bu ayın kümülatif matrahıyla vergilenir, ücret bordrosuna girmez
    if (tazminatKurus > 0) {
      sonuc = tazminatEkle(girdi, sonuc, odemeKur(IHBAR_TAZMINATI, tazminatKurus), hesaplaOnbellekli);
      if (puantaj.odemeler[IHBAR_TAZMINATI]) b.uyarilar.add("Bazı personelin ihbar tazminatı hem Tazminat Bordrosu'nda hem ücret bordrosunda (elle yazılmış). Birini silin: ücret bordrosunda hücreyi boşaltın.");
    }
  } catch (e) {
    hata = e instanceof Error ? e.message : String(e);
  }
  if (p.istihdam_id !== null || p.ay_ici_onceki) b.uyarilar.add("Ay içinde çıkıp yeniden giren personel iki satırda (her dönem kendi şube/gün/ücretiyle) hesaplandı.");
  const satir: BordroSatiri = {
    personelId: p.id, sicilNo: p.sicil_no ?? null, istihdamId: p.istihdam_id, anahtar: satirAnahtari(p.id, p.istihdam_id), ad: p.ad, soyad: p.soyad, subeId: p.sube_id, subeKodu: sube?.kod ?? "", subeAdi: sube ? sube.ad : "",
    lokasyonId: p.lokasyon_id ?? null, lokasyonAdi: p.lokasyon_id ? (b.lokasyonlar.get(p.lokasyon_id) ?? "") : "",
    grup: p.grup, ucretKurus, tahakkukSekli: p.tahakkuk_sekli, ucretSekli,
    iseGiris: p.ise_giris, istenCikis: p.isten_cikis, cikisNedeni: p.cikis_nedeni, puantaj, kayitli,
    devirMatrah: devir.devir.toFixed(2), auDevirMatrah: devir.au.toFixed(2), devirKaynagi: devir.kaynak,
    sgkDevir: sonuc ? sgkOzeti(sgkGelen, sonuc, !ayIci, !p.sgk_ara_satir) : undefined,
    izin, otomatikGun, avansKurus, tekrar, icra, istisnaGunu,
    kanunNo: p.kanun_no ?? "",
    engelliDerece: p.engelli_derece ?? null,
    asgariIstisnaUygula: p.asgari_istisna_uygula === 1,
    besUygula: p.bes_uygula === 1,
    sonuc: sonuc ? (JSON.parse(JSON.stringify(sonuc)) as Record<string, unknown>) : null, hata,
  };
  return { satir, sonuc };
}

/**
 * Ayda çalışan (ya da o ayda kaydı olan) personel; o aya düşen her istihdam dönemi için bir satır (girişe göre sıralı).
 * Giriş/çıkış tarihleri dönemden; geçmiş dönemde şube/grup/ücret/işe giriş devri dolu ise o dönemin değeri (şema v15).
 */
function personeller(vt: Veritabani, firmaId: number, yil: number, ay: number, dahil: number[]): PersonelSatiri[] {
  const { bas, son } = ayAraligi(yil, ay);
  const idler = dahil.length ? ` OR id IN (${[...new Set(dahil)].map(Number).join(",")})` : "";
  const liste = vt.tum<PersonelSatiri>(
    `SELECT * FROM personel WHERE firma_id = :f AND ((ise_giris <= :son AND (isten_cikis IS NULL OR isten_cikis >= :bas))
       OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = personel.id AND g.ise_giris <= :son AND g.isten_cikis >= :bas)${idler})
     ORDER BY ad, soyad, ise_giris, id`, { f: firmaId, bas, son });
  const gecmis = firmaIstihdamGecmisi(vt, firmaId);
  const sonuc: PersonelSatiri[] = [];
  for (const p of liste) {
    const donemler = aydakiDonemler(p, gecmis.get(p.id), bas, son);
    if (!donemler.length) {
      sonuc.push({ ...p, istihdam_id: null, ay_ici_onceki: false });
      continue;
    }
    donemler.forEach((d, i) => {
      const r: PersonelSatiri = { ...p, kart_sube_id: p.sube_id, ise_giris: d.ise_giris, isten_cikis: d.isten_cikis, cikis_nedeni: d.cikis_nedeni,
        istihdam_id: null, ay_ici_onceki: i > 0 };
      if (d !== p) {
        const g = d as Exclude<typeof d, PersonelSatiri>;
        if (i < donemler.length - 1) r.istihdam_id = g.id;
        if (g.sube_id != null) r.sube_id = g.sube_id;
        if (g.grup) r.grup = g.grup;
        if (g.ucret_kurus != null) r.ucret_kurus = g.ucret_kurus;
        if (g.ucret_sekli) r.ucret_sekli = g.ucret_sekli;
        // Geçmiş dönemde kartın işe giriş devri geçerli değil: dönemin kendi devri (yoksa 0)
        r.ise_giris_devir_kurus = g.ise_giris_devir_kurus ?? 0;
        r.ise_giris_au_devir_kurus = g.ise_giris_au_devir_kurus ?? 0;
      }
      sonuc.push(r);
    });
  }
  // Araya aynı isimde başka bir çalışan girse de aynı kişinin dönemleri ardışık hesaplanır.
  const gruplar = new Map<string, PersonelSatiri[]>();
  for (const p of sonuc) {
    const key = sgkAnahtari(p.kisi_id, p.id, p.kart_sube_id ?? p.sube_id);
    const grup = gruplar.get(key);
    if (grup) grup.push(p);
    else gruplar.set(key, [p]);
  }
  return [...gruplar.values()].flatMap(grup => {
    grup.sort((a, b) => a.ise_giris.localeCompare(b.ise_giris) || a.id - b.id);
    for (let i = 0; i < grup.length - 1; i++) grup[i]!.sgk_ara_satir = true;
    return grup;
  });
}

const ayIciOnceki = (sonuc: { asgariIstisna: unknown; devirMatrahSonra: unknown; tazminat?: unknown } | null, satir: BordroSatiri, yil: number, ay: number, onceki: AyIciOnceki | null): AyIciOnceki | null => {
  if (!sonuc) return null;
  const pot = asgariIstisnaPotansiyeli(D(satir.auDevirMatrah), parametre(yil, ay));
  const tavan = onceki ? (pot.lt(onceki.istisnaKalan) ? pot : onceki.istisnaKalan) : pot;
  const fark = tavan.minus(D(String(sonuc.asgariIstisna))).minus(tazminatSonucu(sonuc)?.asgariIstisna ?? 0);
  return { devirSonra: D(String(sonuc.devirMatrahSonra)), auDevir: D(satir.auDevirMatrah), sgkKalan: satir.sgkDevir?.kalan ?? [], istisnaKalan: fark.lt(0) ? D(0) : fark };
};

/** Kayıtlı satırın girdisi; yoksa varsayılan puantaj. */
function satirPuantaji(p: PersonelSatiri, k: KayitliSatir | undefined, yil: number, ay: number): PuantajGirdi {
  return k ? (JSON.parse(k.girdi) as KayitliGirdi).puantaj : bosPuantaj(varsayilanPrimGunu(p.ise_giris, p.isten_cikis, yil, ay));
}

/** Firma-ay bordrosu (yazmaz; görüntüleme modunda da çalışır). */
export function bordroGetir(vt: Veritabani, firmaId: number, yil: number, ay: number, deneme?: CikisDenemesi): BordroDonemi {
  const b = baglamKur(vt, firmaId, yil, ay);
  b.deneme = deneme;
  const dl = donemler(vt, firmaId, yil, ay);
  const kilitli = dl.some((d) => d.durum === "KİLİTLİ");
  const kayitli = kayitliSatirlar(vt, firmaId, yil, ay);
  const kayitliKisiler = [...kayitli.values()].map((k) => k.personel_id);
  const kisiKilitli = new Set(kisiKilitleri(vt, firmaId, yil, ay));
  const satirlar: BordroSatiri[] = [];

  if (kilitli || kisiKilitli.size) {
    const ps = personeller(vt, firmaId, yil, ay, kayitliKisiler);
    const anahtarla = new Map(ps.map((p) => [satirAnahtari(p.id, p.istihdam_id), p]));
    for (const [anahtar, k] of kayitli) {
      if (!kilitli && !kisiKilitli.has(k.personel_id)) continue;
      const p = anahtarla.get(anahtar) ?? ps.find((x) => x.id === k.personel_id)!;
      const g = JSON.parse(k.girdi) as KayitliGirdi;
      const subeId = dl.find((d) => d.id === k.donem_id)?.sube_id ?? p.sube_id;
      const sube = b.subeler.get(subeId);
      const lok = g.lokasyonId !== undefined ? g.lokasyonId : (p.lokasyon_id ?? null);
      satirlar.push({
        personelId: p.id, kilitli: true, sicilNo: p.sicil_no ?? null, istihdamId: k.istihdam_id, anahtar, ad: p.ad, soyad: p.soyad, subeId, subeKodu: sube?.kod ?? "", subeAdi: sube ? sube.ad : "",
        lokasyonId: lok, lokasyonAdi: lok ? (b.lokasyonlar.get(lok) ?? "") : "",
        grup: g.grup ?? p.grup, ucretKurus: g.ucretKurus ?? g.puantaj.ucretKurus ?? p.ucret_kurus, tahakkukSekli: g.tahakkukSekli ?? p.tahakkuk_sekli,
        ucretSekli: g.ucretSekli ?? g.puantaj.ucretSekli ?? p.ucret_sekli,
        iseGiris: p.ise_giris, istenCikis: p.isten_cikis, cikisNedeni: p.cikis_nedeni, puantaj: g.puantaj, kayitli: true,
        devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah, devirKaynagi: g.devirKaynagi,
        sgkDevir: k.sgk_devir ? JSON.parse(k.sgk_devir) : undefined,
        izin: g.izin ?? null, otomatikGun: g.otomatikGun ?? g.puantaj.primGunu, avansKurus: g.avansKurus ?? 0, tekrar: g.tekrar ?? {},
        icra: g.icra ?? {}, istisnaGunu: g.istisnaGunu,
        kanunNo: p.kanun_no ?? "",
        engelliDerece: p.engelli_derece ?? null,
        asgariIstisnaUygula: p.asgari_istisna_uygula === 1,
        besUygula: p.bes_uygula === 1,
        sonuc: maliyetiTazele(JSON.parse(k.sonuc) as Record<string, unknown>), hata: null,
      });
    }
    // Aynı kişinin satırları giriş sırasıyla (önceki dönem önce)
    satirlar.sort((x, y) => x.ad.localeCompare(y.ad, "tr") || x.soyad.localeCompare(y.soyad, "tr") || x.personelId - y.personelId
      || x.iseGiris.localeCompare(y.iseGiris));
  }
  if (!kilitli) {
    const donmus = new Map(satirlar.map((s) => [s.anahtar, s]));
    let onceki = null as { id: number; kisiId: number | null; subeId: number; ayIci: AyIciOnceki | null } | null;
    for (const kart of personeller(vt, firmaId, yil, ay, deneme ? [...kayitliKisiler, deneme.personelId] : kayitliKisiler)) {
      const denenen = !!deneme && kart.id === deneme.personelId && kart.istihdam_id === null;
      const p: PersonelSatiri = denenen ? { ...kart, isten_cikis: deneme.cikisTarihi, cikis_nedeni: deneme.cikisNedeni } : kart;
      const ayniKisiFarkliKayit = p.kisi_id != null && onceki?.kisiId === p.kisi_id && onceki.id !== p.id && onceki.subeId === p.sube_id;
      const ayIci = (p.ay_ici_onceki && onceki?.id === p.id) || ayniKisiFarkliKayit ? onceki!.ayIci : null;
      const k = kayitli.get(satirAnahtari(p.id, p.istihdam_id));
      const sabit = donmus.get(satirAnahtari(p.id, p.istihdam_id));
      if (sabit) {
        const s = sabit.sonuc!;
        onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki({ asgariIstisna: s.asgariIstisna, devirMatrahSonra: s.devirMatrahSonra, tazminat: s.tazminat }, sabit, yil, ay, ayIci) };
        continue;
      }
      if (kisiKilitli.has(p.id) && !k) {
        const { satir } = satirHesapla(vt, b, p, satirPuantaji(p, k, yil, ay), false, ayIci);
        satirlar.push({ ...satir, kilitli: true, sonuc: null, hata: "Kilitli bordronun kayıtlı hesabı yok. Bordro kilidini yeniden uygulayın." });
        onceki = null;
        continue;
      }
      if (p.ay_ici_onceki && !ayIci) {
        satirlar.push({ ...satirHesapla(vt, b, { ...p, ay_ici_onceki: false }, satirPuantaji(p, k, yil, ay), !!k).satir,
          sonuc: null, hata: "Aynı ayın önceki dönem satırı hesaplanamadı; önce onu düzeltin." });
        continue;
      }
      const puantaj = satirPuantaji(p, k, yil, ay);
      const { satir, sonuc } = satirHesapla(vt, b, p, denenen ? deneme.puantaj(puantaj) : puantaj, !!k, ayIci);
      satirlar.push({ ...satir, kilitli: kisiKilitli.has(p.id) });
      onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki(sonuc, satir, yil, ay, ayIci) };
    }
    if (!b.subeler.size) b.uyarilar.add("Firmanın şubesi yok.");
  }

  const kimlikler = new Map(vt.tum<{ id: number; kisi_id: number }>(
    "SELECT id, kisi_id FROM personel WHERE firma_id = :f AND kisi_id IS NOT NULL", { f: firmaId }
  ).map(p => [p.id, p.kisi_id]));
  const istisnaliSubeler = new Map<number, Set<number>>();
  for (const s of satirlar) {
    const kisi = kimlikler.get(s.personelId);
    if (kisi && Number(s.sonuc?.asgariIstisna) > 0) {
      const subeler = istisnaliSubeler.get(kisi) ?? new Set<number>();
      subeler.add(s.subeId);
      istisnaliSubeler.set(kisi, subeler);
      if (subeler.size > 1) b.uyarilar.add(`${s.ad} ${s.soyad} için birden fazla şubede asgari ücret GV istisnası var. Beyan öncesinde kontrol edin.`);
    }
    const z = s.puantaj.zirveIstisnaKurus;
    if (s.sonuc && z != null) {
      const tutar = kurusa(String(s.sonuc.isverenIstisna));
      if (tutar !== z) b.uyarilar.add(`${s.ad} ${s.soyad} (${s.subeAdi}) işveren istisnası farklı. Zirve ${tlMetni(z)} TL, bordro ${tlMetni(tutar)} TL, fark ${tlMetni(tutar-z)} TL.`);
    }
  }
  // Aynı kişinin eşzamanlı kayıtlarında (farklı şube/SGK işyeri) toplam prim günü ayı (30) aşamaz: varsayılan 30 gün iki şubede de
  // kalmış ya da Zirve puantajı eşleşmemiş olabilir.
  const kisiGun = new Map<number, { gun: number; kayitlar: Set<number>; ad: string }>();
  for (const s of satirlar) {
    const kisi = kimlikler.get(s.personelId);
    if (!kisi) continue;
    const k = kisiGun.get(kisi) ?? { gun: 0, kayitlar: new Set<number>(), ad: `${s.ad} ${s.soyad}` };
    k.gun += s.puantaj.primGunu; k.kayitlar.add(s.personelId);
    kisiGun.set(kisi, k);
  }
  for (const k of kisiGun.values()) {
    if (k.kayitlar.size > 1 && k.gun > 30) b.uyarilar.add(`${k.ad}: eşzamanlı ${k.kayitlar.size} şube kaydında toplam prim günü ${k.gun} (30'u aşıyor). Günleri şubelere bölün (Zirve puantajıyla karşılaştırın).`);
  }
  {
    // kisa_kod şema v40'ta geldi; eski şemadan yükseltme testlerinde sütun olmayabilir
    const kisaVar = vt.tum<{ name: string }>("PRAGMA table_info(firma)").some((c) => c.name === "kisa_kod");
    const f = vt.tek<{ kod: string; kisa_kod: string | null }>(kisaVar ? "SELECT kod, kisa_kod FROM firma WHERE id = :f" : "SELECT kod, NULL AS kisa_kod FROM firma WHERE id = :f", { f: firmaId });
    const firmaKod = f?.kisa_kod?.trim() || (f?.kod ?? "").trim().slice(0, 4);
    const sicil = new Map(vt.tum<{ id: number; sicil_no: string | null }>("SELECT id, sicil_no FROM personel WHERE firma_id = :f", { f: firmaId }).map((x) => [x.id, x.sicil_no]));
    const subeKod = new Map(vt.tum<{ id: number; kod: string }>("SELECT id, kod FROM sube WHERE firma_id = :f", { f: firmaId }).map((x) => [x.id, x.kod]));
    const sira = siraAta(satirlar);
    for (const s of satirlar) {
      s.brd = bordroKodu({
        firmaKod, subeKod: subeKod.get(s.subeId) ?? "", yil, ay, sicil: sicil.get(s.personelId)?.trim() || `P${s.personelId}`, sira: sira.get(s.anahtar) ?? 1,
      });
    }
  }
  const kullanilan = (sec: (p: PuantajGirdi) => Record<string, number>) =>
    [...new Set(satirlar.flatMap((s) => Object.keys(sec(s.puantaj))))];
  return {
    firmaId, yil, ay,
    durum: kilitli ? "KİLİTLİ" : "TASLAK",
    kilitZamani: dl.find((d) => d.kilit_zamani)?.kilit_zamani ?? null,
    odemeTanimlari: [...b.odemeTanimlari.keys()],
    kesintiTanimlari: [...b.kesintiTanimlari.keys()],
    tekrarKalemleri: [
      ...[...b.odemeTanimlari.values()].filter((x) => x.tekrar === 1).map((x) => `o:${x.ad}`),
      ...[...b.kesintiTanimlari.values()].filter((x) => x.tekrar === 1).map((x) => `k:${x.ad}`),
    ].filter((k) => !TEKRAR_DISI.has(k)),
    kullanilanOdemeler: kullanilan((p) => p.odemeler),
    kullanilanKesintiler: kullanilan((p) => p.kesintiler),
    satirlar,
    uyarilar: [...b.uyarilar],
  };
}

function donemAlVeyaOlustur(vt: Veritabani, subeId: number, yil: number, ay: number): number {
  const d = vt.tek<{ id: number }>("SELECT id FROM bordro_donemi WHERE sube_id = :s AND yil = :y AND ay = :a AND puantaj_no = 1", { s: subeId, y: yil, a: ay });
  if (d) return d.id;
  return vt.calistir("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES (:s, :y, :a)", { s: subeId, y: yil, a: ay }).sonId;
}

/** Hesaplanmış satırı yazar; personel (bu dönemde) başka şubeye geçtiyse eski şube dönemindeki satırını kaldırır. */
function satirYaz(vt: Veritabani, eski: KayitliSatir | undefined, satir: BordroSatiri, sonuc: ReturnType<typeof hesapla>, yil: number, ay: number) {
  const donemId = donemAlVeyaOlustur(vt, satir.subeId, yil, ay);
  if (eski && eski.donem_id !== donemId) vt.calistir("DELETE FROM bordro_satiri WHERE id = :id", { id: eski.id });
  const girdi: KayitliGirdi = {
    puantaj: satir.puantaj, devirMatrah: satir.devirMatrah, auDevirMatrah: satir.auDevirMatrah, devirKaynagi: satir.devirKaynagi,
    ucretKurus: satir.ucretKurus, ucretSekli: satir.ucretSekli, tahakkukSekli: satir.tahakkukSekli,
    izin: satir.izin, otomatikGun: satir.otomatikGun, avansKurus: satir.avansKurus, tekrar: satir.tekrar,
    icra: satir.icra ?? {}, istisnaGunu: satir.istisnaGunu, lokasyonId: satir.lokasyonId, grup: satir.grup,
  };
  const p = {
    d: donemId, p: satir.personelId, i: satir.istihdamId, g: JSON.stringify(girdi), s: JSON.stringify(satir.sonuc),
    bt: kurusa(sonuc.brutToplam), n: kurusa(sonuc.netOdenecek), gv: kurusa(sonuc.gvMatrahi),
    ds: kurusa(sonuc.devirMatrahSonra), au: kurusa(sonuc.auDevirMatrahSonra),
    sgk: JSON.stringify(satir.sgkDevir),
  };
  const ayni = eski && eski.donem_id === donemId ? eski.id : null;
  let id: number;
  if (ayni) {
    vt.calistir(
      `UPDATE bordro_satiri SET girdi = :g, sonuc = :s, brut_toplam_kurus = :bt, net_odenecek_kurus = :n, gv_matrahi_kurus = :gv,
         devir_sonra_kurus = :ds, au_devir_sonra_kurus = :au, sgk_devir = :sgk WHERE id = :id`,
      { g: p.g, s: p.s, bt: p.bt, n: p.n, gv: p.gv, ds: p.ds, au: p.au, sgk: p.sgk, id: ayni });
    id = ayni;
  } else {
    id = vt.calistir(
      `INSERT INTO bordro_satiri (donem_id, personel_id, istihdam_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus,
         devir_sonra_kurus, au_devir_sonra_kurus, sgk_devir) VALUES (:d, :p, :i, :g, :s, :bt, :n, :gv, :ds, :au, :sgk)`, p).sonId;
  }
  const eskiPuantaj = eski ? (JSON.parse(eski.girdi) as KayitliGirdi).puantaj : undefined;
  if (JSON.stringify(eskiPuantaj) !== JSON.stringify(satir.puantaj)) {
    denetle(vt, "bordro_satiri", id, eski ? "GÜNCELLE" : "EKLE", eskiPuantaj && { puantaj: eskiPuantaj },
      { yil, ay, personel_id: satir.personelId, ...(satir.istihdamId ? { istihdam_id: satir.istihdamId } : {}), puantaj: satir.puantaj });
  }
}

function kilitliMi(vt: Veritabani, firmaId: number, yil: number, ay: number) {
  return donemler(vt, firmaId, yil, ay).some((d) => d.durum === "KİLİTLİ");
}

/**
 * Puantaj girişlerini kaydeder ve hesaplanmış satırları döndürür. Çift bordroda sonraki satırın devri önceki satırdan
 * geldiğinden kişinin satırları giriş sırasıyla hesaplanır; önceki satır kaydedilmediyse kayıtlı/varsayılan puantajıyla
 * (yazılmadan) hesaplanır. Önceki satır değişince sonraki satır da yeniden hesaplanıp yazılır.
 */
export function puantajKaydet(vt: Veritabani, firmaId: number, yil: number, ay: number, kayitlar: ReadonlyArray<PuantajKaydi>,
  kaynaklar?: ReadonlyMap<string, Pick<PuantajGirdi, "zirveAcilis" | "zirveIstisnaKurus">>): BordroSatiri[] {
  return vt.islem(() => {
    if (kilitliMi(vt, firmaId, yil, ay)) throw new Error(`${ay}/${yil} bordrosu kilitli; değişiklik için önce kilidi açın.`);
    const kk = new Set(kisiKilitleri(vt, firmaId, yil, ay));
    const kilitliKisi = kayitlar.find((k) => kk.has(k.personelId));
    if (kilitliKisi) throw new Error(`Personel #${kilitliKisi.personelId} bu ay için kilitli; değişiklik için önce kişi kilidini açın.`);
    const b = baglamKur(vt, firmaId, yil, ay);
    const ps = personeller(vt, firmaId, yil, ay, kayitlar.map((k) => k.personelId));
    const girilen = new Map<string, PuantajGirdi>();
    for (const k of kayitlar) {
      const anahtar = satirAnahtari(k.personelId, k.istihdamId);
      if (!ps.some((p) => satirAnahtari(p.id, p.istihdam_id) === anahtar)) {
        const kisi = ps.find((p) => p.id === k.personelId);
        throw new Error(kisi ? `${kisi.ad} ${kisi.soyad}: bu ayda bu çalışma dönemi yok` : `Personel #${k.personelId} bu firmada/ayda yok`);
      }
      girilen.set(anahtar, puantajDogrula(k.puantaj));
    }
    const kisiler = new Set(kayitlar.map((k) => k.personelId));
    const girilenKisiIdler = new Set(ps.filter((p) => kisiler.has(p.id) && p.kisi_id != null).map((p) => p.kisi_id!));
    for (const p of ps) if (p.kisi_id != null && girilenKisiIdler.has(p.kisi_id)) kisiler.add(p.id);
    const donmus = kk.size ? new Map(bordroGetir(vt, firmaId, yil, ay).satirlar.filter((s) => s.kilitli).map((s) => [s.anahtar, s])) : new Map<string, BordroSatiri>();
    const kayitli = kayitliSatirlar(vt, firmaId, yil, ay);
    const sonuc = new Map<string, BordroSatiri>();
    let onceki = null as { id: number; kisiId: number | null; subeId: number; ayIci: AyIciOnceki | null; yazildi: boolean } | null;
    for (const p of ps) {
      if (!kisiler.has(p.id)) continue;
      const anahtar = satirAnahtari(p.id, p.istihdam_id);
      const ayniKisiFarkliKayit = p.kisi_id != null && onceki?.kisiId === p.kisi_id && onceki.id !== p.id && onceki.subeId === p.sube_id;
      const ayIci = (p.ay_ici_onceki && onceki?.id === p.id) || ayniKisiFarkliKayit ? onceki!.ayIci : null;
      // Girilmeyen satır: kişinin başka satırı girildiyse kayıtlı/varsayılan puantajla hesaplanır; sonraki satırsa ve önceki
      // değiştiyse yeniden yazılır (devri değişir)
      const yeni = girilen.get(anahtar);
      const k = kayitli.get(anahtar);
      if (!yeni && kk.has(p.id) && k) {
        if ((p.ay_ici_onceki || ayniKisiFarkliKayit) && onceki?.yazildi) throw new Error("Bağlı bordro satırı kilitli; önce kilidini açın.");
        const sabit = donmus.get(anahtar);
        if (!sabit?.sonuc) throw new Error("Kilitli bordronun kayıtlı hesabı bulunamadı");
        const s = sabit.sonuc;
        onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki({ asgariIstisna: s.asgariIstisna, devirMatrahSonra: s.devirMatrahSonra, tazminat: s.tazminat }, sabit, yil, ay, ayIci), yazildi: false };
        continue;
      }
      const puantaj = yeni ?? satirPuantaji(p, k, yil, ay);
      if (yeni) {
        // Dönem açılışı yalnızca içe aktarma sırasında eklenir. Elle düzenleme kayıtlı kaynağı korur.
        const kaynak = kaynaklar?.get(anahtar) ?? (k ? satirPuantaji(p, k, yil, ay) : undefined);
        if (kaynak?.zirveAcilis?.donem === `${yil}-${String(ay).padStart(2, "0")}`) yeni.zirveAcilis = kaynak.zirveAcilis;
        if (kaynak?.zirveIstisnaKurus != null) yeni.zirveIstisnaKurus = kaynak.zirveIstisnaKurus;
      }
      const { satir, sonuc: s } = satirHesapla(vt, b, p, yeni ?? puantaj, !!k, ayIci);
      satir.kayitli = true;
      const yaz: boolean = !!yeni || ((p.ay_ici_onceki || ayniKisiFarkliKayit) && !!onceki?.yazildi
        && (!!k || !!ayIci?.sgkKalan.length));
      if (yaz) {
        if (kk.has(p.id)) throw new Error("Bağlı bordro satırı kilitli; önce kilidini açın.");
        if (!s) throw new Error(`${p.ad} ${p.soyad}: ${satir.hata}`);
        satirYaz(vt, k, satir, s, yil, ay);
      }
      if (yeni) sonuc.set(anahtar, satir);
      onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki(s, satir, yil, ay, ayIci), yazildi: yaz };
    }
    return kayitlar.map((k) => sonuc.get(satirAnahtari(k.personelId, k.istihdamId))!);
  });
}

/** Ayı kilitler: tüm satırlar güncel haliyle yeniden hesaplanıp yazılır. */
export function donemKilitle(vt: Veritabani, firmaId: number, yil: number, ay: number): void {
  vt.islem(() => {
    if (kilitliMi(vt, firmaId, yil, ay)) throw new Error("Bu ay zaten kilitli");
    const once = vt.tek<{ yil: number; ay: number }>(
      `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
       WHERE s.firma_id = :f AND d.durum = 'TASLAK' AND d.yil * 100 + d.ay < :ya ORDER BY d.yil, d.ay LIMIT 1`,
      { f: firmaId, ya: yil * 100 + ay });
    if (once) throw new Error(`Önce ${once.ay}/${once.yil} bordrosunu kilitleyin (kümülatif matrahlar sırayla kesinleşir).`);
    const g = bordroGetir(vt, firmaId, yil, ay);
    if (!g.satirlar.length) throw new Error("Bu ayda bordrosu hesaplanacak personel yok");
    const hatali = g.satirlar.find((s) => s.hata);
    if (hatali) throw new Error(`${hatali.ad} ${hatali.soyad}: ${hatali.hata}`);
    odemeKilitKontrol(vt, firmaId, yil, ay);
    const acik = g.satirlar.filter((s) => !s.kilitli);
    if (acik.length) puantajKaydet(vt, firmaId, yil, ay, acik.map((s) => ({ personelId: s.personelId, istihdamId: s.istihdamId, puantaj: s.puantaj })));
    for (const d of donemler(vt, firmaId, yil, ay)) {
      vt.calistir("UPDATE bordro_donemi SET durum = 'KİLİTLİ', kilit_zamani = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id", { id: d.id });
      denetle(vt, "bordro_donemi", d.id, "GÜNCELLE", { durum: "TASLAK" }, { durum: "KİLİTLİ", yil, ay });
    }
  });
}

/** Bu firmada, bu ay için kilitli kişilerin (personel) kimlikleri. */
export function kisiKilitleri(vt: Veritabani, firmaId: number, yil: number, ay: number): number[] {
  // Eski şema yükseltme sınamaları kişi-kilit tablosundan önceki sürümü de okur.
  if (!vt.tek("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bordro_kisi_kilidi'")) {
    return vt.tum<{ personel_id: number }>(`SELECT DISTINCT b.personel_id FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id JOIN sube s ON s.id=d.sube_id
      WHERE s.firma_id=:f AND d.yil=:y AND d.ay=:a AND d.puantaj_no=1 AND d.durum='KİLİTLİ' ORDER BY b.personel_id`, { f: firmaId, y: yil, a: ay }).map((r) => r.personel_id);
  }
  return vt.tum<{ personel_id: number }>(
    `SELECT k.personel_id FROM bordro_kisi_kilidi k JOIN personel p ON p.id = k.personel_id JOIN sube s ON s.id = p.sube_id
      WHERE s.firma_id = :f AND k.yil = :y AND k.ay = :a
      UNION SELECT b.personel_id FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id JOIN sube s ON s.id=d.sube_id
      WHERE s.firma_id=:f AND d.yil=:y AND d.ay=:a AND d.puantaj_no=1 AND d.durum='KİLİTLİ' ORDER BY personel_id`, { f: firmaId, y: yil, a: ay }).map((r) => r.personel_id);
}

/** Tüm kapsamlar aynı kişi-ay bordro kilidini kullanır; dar kapsam açılırken diğer hesaplar korunur. */
export function kisiKilidi(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: BordroKilitHedefi, kilitle: boolean): void {
  if (!Number.isInteger(yil) || !Number.isInteger(ay) || ay < 1 || ay > 12 || typeof kilitle !== "boolean" || !personelIdler) throw new Error("Geçersiz kişi kilidi isteği");
  vt.islem(() => {
    const once = bordroGetir(vt, firmaId, yil, ay);
    const kapsam = "kapsam" in personelIdler ? personelIdler : null;
    if (kapsam?.kapsam === "SUBE" && !vt.tek("SELECT 1 FROM sube WHERE id=:id AND firma_id=:f", { id: kapsam.subeId, f: firmaId })) throw new Error("Şube bu firmada bulunamadı");
    const idler = [...new Set(kapsam ? once.satirlar.filter((s) => kapsam.kapsam === "FIRMA" || s.subeId === kapsam.subeId).map((s) => s.personelId) : personelIdler as readonly number[])];
    if (!idler.length) throw new Error("Bu kapsamda kilit uygulanacak bordro yok");
    for (const id of idler) {
      const var_ = vt.tek<{ n: number }>("SELECT 1 AS n FROM personel p JOIN sube s ON s.id = p.sube_id WHERE p.id = :id AND s.firma_id = :f", { id, f: firmaId });
      if (!var_) throw new Error(`Personel #${id} bu firmada yok`);
    }
    const onceHesaplar = kayitliSatirlar(vt, firmaId, yil, ay);
    if (idler.some((id) => !once.satirlar.some((s) => s.personelId === id))) throw new Error("Seçili kişinin bu ay bordrosu yok");
    const eskiKilitler = new Set(kisiKilitleri(vt, firmaId, yil, ay));
    if (idler.every((id) => eskiKilitler.has(id) === kilitle) && (!kilitle || once.satirlar.filter((s) => idler.includes(s.personelId)).every((s) => s.kayitli))) return;
    if (kilitliMi(vt, firmaId, yil, ay)) {
      for (const id of eskiKilitler) vt.calistir("INSERT OR IGNORE INTO bordro_kisi_kilidi (personel_id,yil,ay) VALUES (:id,:y,:a)", { id, y: yil, a: ay });
      for (const d of donemler(vt, firmaId, yil, ay).filter((d) => d.durum === "KİLİTLİ")) {
        vt.calistir("UPDATE bordro_donemi SET durum='TASLAK',kilit_zamani=NULL WHERE id=:id", { id: d.id });
        denetle(vt, "bordro_donemi", d.id, "GÜNCELLE", { durum: d.durum }, { durum: "TASLAK", yil, ay });
      }
    }
    if (kilitle) {
      odemeKilitKontrol(vt, firmaId, yil, ay, idler);
      const yazilacak = once.satirlar.filter((s) => idler.includes(s.personelId) && (!s.kilitli || !s.kayitli));
      if (yazilacak.some((s) => s.hata && (!s.kilitli || s.kayitli))) throw new Error("Seçili bordrolarda hesap hatası var; önce düzeltin");
      for (const id of new Set(yazilacak.map((s) => s.personelId))) vt.calistir("DELETE FROM bordro_kisi_kilidi WHERE personel_id=:id AND yil=:y AND ay=:a", { id, y: yil, a: ay });
      if (yazilacak.length) puantajKaydet(vt, firmaId, yil, ay, yazilacak.map((s) => ({ personelId: s.personelId, istihdamId: s.istihdamId, puantaj: s.puantaj })));
    }
    const sonraHesaplar = kayitliSatirlar(vt, firmaId, yil, ay);
    for (const id of idler) {
      if (kilitle) vt.calistir("INSERT OR IGNORE INTO bordro_kisi_kilidi (personel_id, yil, ay) VALUES (:id, :y, :a)", { id, y: yil, a: ay });
      else vt.calistir("DELETE FROM bordro_kisi_kilidi WHERE personel_id = :id AND yil = :y AND ay = :a", { id, y: yil, a: ay });
      if (eskiKilitler.has(id) !== kilitle) denetle(vt, "bordro_kisi_kilidi", id, "GÜNCELLE",
        { firmaId, kilitli: eskiKilitler.has(id), hesaplar: [...onceHesaplar.values()].filter((s) => s.personel_id === id).map((s) => ({ girdi: JSON.parse(s.girdi), sonuc: JSON.parse(s.sonuc) })) },
        { firmaId, kilitli: kilitle, yil, ay, hesaplar: [...sonraHesaplar.values()].filter((s) => s.personel_id === id).map((s) => ({ girdi: JSON.parse(s.girdi), sonuc: JSON.parse(s.sonuc) })) });
    }
    const kalan = new Set(kisiKilitleri(vt, firmaId, yil, ay));
    if (once.satirlar.length && once.satirlar.every((s) => kalan.has(s.personelId))) {
      for (const d of donemler(vt, firmaId, yil, ay)) {
        vt.calistir("UPDATE bordro_donemi SET durum='KİLİTLİ',kilit_zamani=COALESCE(kilit_zamani,strftime('%Y-%m-%dT%H:%M:%f','now','localtime')) WHERE id=:id", { id: d.id });
        denetle(vt, "bordro_donemi", d.id, "GÜNCELLE", { durum: d.durum }, { durum: "KİLİTLİ", yil, ay });
      }
    }
  });
}

/** Kayıtlı aylar tek işlemde, kümülatif matrah sırasına göre kilitlenir / açılır. */
export function yilKilidi(vt: Veritabani, firmaId: number, yil: number, kilitle: boolean): number[] {
  if (!Number.isInteger(yil) || typeof kilitle !== "boolean") throw new Error("Geçersiz yıl kilidi isteği");
  return vt.islem(() => {
    const aylar = vt.tum<{ ay: number }>(
      `SELECT DISTINCT d.ay FROM bordro_donemi d JOIN sube s ON s.id=d.sube_id
       WHERE s.firma_id=:f AND d.yil=:y AND d.puantaj_no=1 AND d.durum=:durum
       AND EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id=d.id) ORDER BY d.ay`,
      { f: firmaId, y: yil, durum: kilitle ? "TASLAK" : "KİLİTLİ" }).map(d => d.ay);
    if (!aylar.length) throw new Error(`${yil} yılında ${kilitle ? "kilitlenecek" : "açılacak"} kayıtlı ay yok.`);
    if (!kilitle) aylar.reverse();
    for (const ay of aylar) {
      if (kilitle) donemKilitle(vt, firmaId, yil, ay);
      else donemKilidiAc(vt, firmaId, yil, ay);
    }
    return aylar;
  });
}

export function donemKilidiAc(vt: Veritabani, firmaId: number, yil: number, ay: number): void {
  vt.islem(() => {
    const sonra = vt.tek<{ yil: number; ay: number }>(
      `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
       WHERE s.firma_id = :f AND d.durum = 'KİLİTLİ' AND d.yil * 100 + d.ay > :ya ORDER BY d.yil DESC, d.ay DESC LIMIT 1`,
      { f: firmaId, ya: yil * 100 + ay });
    if (sonra) throw new Error(`Önce ${sonra.ay}/${sonra.yil} bordrosunun kilidini açın.`);
    for (const d of donemler(vt, firmaId, yil, ay).filter((x) => x.durum === "KİLİTLİ")) {
      vt.calistir("UPDATE bordro_donemi SET durum = 'TASLAK', kilit_zamani = NULL WHERE id = :id", { id: d.id });
      denetle(vt, "bordro_donemi", d.id, "GÜNCELLE", { durum: "KİLİTLİ" }, { durum: "TASLAK", yil, ay });
    }
    for (const id of kisiKilitleri(vt, firmaId, yil, ay)) {
      vt.calistir("DELETE FROM bordro_kisi_kilidi WHERE personel_id=:id AND yil=:y AND ay=:a", { id, y: yil, a: ay });
      denetle(vt, "bordro_kisi_kilidi", id, "GÜNCELLE", { kilitli: true }, { kilitli: false, yil, ay });
    }
  });
}

/** Personelin kayıtlı bordro satırları, en yeni ay önce. Taslak satır son kaydedildiği haliyle döner. */
export function personelBordroGecmisi(vt: Veritabani, personelId: number, adet = 6): PersonelBordroOzeti[] {
  return vt.tum<Omit<PersonelBordroOzeti, "primGunu"> & { girdi: string }>(
    `SELECT d.yil, d.ay, d.durum, b.istihdam_id istihdamId, b.girdi, b.brut_toplam_kurus brutToplamKurus, b.net_odenecek_kurus netOdenecekKurus
     FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
     WHERE b.personel_id = :p AND d.puantaj_no = 1 ORDER BY d.yil DESC, d.ay DESC, b.istihdam_id IS NOT NULL, b.istihdam_id DESC LIMIT :n`,
    { p: personelId, n: adet })
    .map(({ girdi, ...s }) => ({ ...s, primGunu: (JSON.parse(girdi) as KayitliGirdi).puantaj?.primGunu ?? null }));
}
