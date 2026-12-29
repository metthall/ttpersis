/**
 * Veri modeli (anlamsal katman): tablolar, alanlar (boyut / ölçü), tablolar arası çoka-bir ilişkiler ve hesaplanan alanlar.
 * Kullanıcı bir kaynak (olgu tablosu) seçer, boyut ve ölçü alanlarını bırakır; burada güvenli, parametreli bir SELECT üretilir.
 * Gereken tablolar ilişkilerden kendiliğinden birleştirilir (yalnız kullanılanlar). Saf modül: arayüz de tanımları buradan alır.
 * Kullanıcı SQL yazmaz; alan SQL'leri burada sabittir, değerler parametre olarak gider. Sorgu salt okunur bağlantıda çalışır.
 */

import { ModelHatasi } from "./model-hata.js";
import { olcuDerle, type KayitliOlcuTanimi, type KullaniciFonksiyonu, type OlcuOrtami } from "./olcu-dili.js";

export { ModelHatasi, OlcuHatasi } from "./model-hata.js";

export type VeriTuru = "metin" | "sayi" | "para" | "tarih" | "yuzde";
export type Toplama = "toplam" | "ortalama" | "say" | "tekil" | "en_az" | "en_cok";
export const TOPLAMA_ADLARI: Record<Toplama, string> = {
  toplam: "Toplam", ortalama: "Ortalama", say: "Sayı", tekil: "Tekil sayı", en_az: "En az", en_cok: "En çok",
};

export interface ModelAlani {
  /** "tablo.alan" */
  id: string;
  ad: string;
  tur: "boyut" | "olcu";
  veriTuru: VeriTuru;
  /** Satır düzeyinde SQL ifadesi (tablo takma adlarıyla). */
  sql: string;
  /** Ölçülerde varsayılan toplama. */
  toplama?: Toplama;
  aciklama?: string;
  /** Alanı görmek için gereken ek izinler (tablo izinlerine ek). */
  izin?: string[];
}

export interface ModelIliskisi {
  /** Bu tablodaki yabancı anahtar ifadesi. */
  kolon: string;
  hedef: string;
  /** Hedef tablodaki anahtar ifadesi. */
  hedefKolon: string;
  ad: string;
}

export interface ModelTablosu {
  id: string;
  ad: string;
  /** FROM/JOIN parçası, takma adıyla (ör. "personel p"). */
  kaynak: string;
  takma: string;
  /** Olgu tablosu: sorgu kaynağı olarak seçilebilir. */
  olgu: boolean;
  aciklama: string;
  /** Olgu tablosunda satırın firma kimliği ifadesi (firma kapsamı için). */
  firma?: string;
  /** Tabloyu görmek için gereken izinler. */
  izin?: string[];
  iliskiler: ModelIliskisi[];
  alanlar: ModelAlani[];
}

const tl = (ifade: string) => `(${ifade}) / 100.0`;
const jsonTl = (anahtar: string) => `(b.sonuc ->> '${anahtar}')::numeric`;
const ayMetni = (yil: string, ay: string) => `${yil}::text || '-' || lpad(${ay}::text, 2, '0')`;
const bosDeger = (x: string) => `COALESCE(NULLIF(btrim(${x}), ''), 'Belirtilmemiş')`;
/** Tarih alanları arayüzde ve ölçü dilinde "YYYY-AA-GG" metni olarak çalışır (substr, karşılaştırma, GÜN_FARKI hep aynı). */
const tarih = (x: string) => `to_char(${x}, 'YYYY-MM-DD')`;
const UCRET = ["alan.ucret"];

export const TAM_MODEL: ModelTablosu[] = [
  {
    id: "bordro", ad: "Bordro", takma: "b", olgu: true, izin: ["bordro.oku"],
    // bl: kişinin O AYDAKİ lokasyonu (bordro satırında saklı; eski satırda karttaki). Kural bordro/servis.ts ve maliyet raporuyla aynı.
    kaynak: "bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube bs ON bs.id = d.sube_id JOIN personel bp ON bp.id = b.personel_id"
      + " LEFT JOIN lokasyon bl ON bl.id = CASE WHEN jsonb_exists(b.girdi, 'lokasyonId') THEN (b.girdi ->> 'lokasyonId')::bigint ELSE bp.lokasyon_id END", firma: "bs.firma_id",
    aciklama: "Kayıtlı bordro satırları (kişi × ay). Taslak aylar kaydedilene kadar görünmez.",
    iliskiler: [
      { kolon: "b.personel_id", hedef: "personel", hedefKolon: "p.id", ad: "satırın personeli" },
      { kolon: "d.sube_id", hedef: "sube", hedefKolon: "s.id", ad: "dönemin şubesi" },
    ],
    alanlar: [
      { id: "bordro.yil", ad: "Yıl", tur: "boyut", veriTuru: "sayi", sql: "d.yil" },
      { id: "bordro.ay", ad: "Ay", tur: "boyut", veriTuru: "sayi", sql: "d.ay" },
      { id: "bordro.donem", ad: "Dönem (YYYY-AA)", tur: "boyut", veriTuru: "metin", sql: ayMetni("d.yil", "d.ay") },
      { id: "bordro.durum", ad: "Ay durumu", tur: "boyut", veriTuru: "metin", sql: "d.durum" },
      { id: "bordro.lokasyon", ad: "Ayın lokasyonu", tur: "boyut", veriTuru: "metin", sql: "COALESCE(bl.ad, 'Lokasyonsuz')", izin: ["firma.oku"], aciklama: "Kişinin o ay çalıştığı mağaza, depo ya da merkez." },
      { id: "bordro.lokasyonIl", ad: "Ayın lokasyonunun ili", tur: "boyut", veriTuru: "metin", sql: "bl.il", izin: ["firma.oku"] },
      { id: "bordro.lokasyonBirim", ad: "Ayın lokasyonunun birimi", tur: "boyut", veriTuru: "metin", sql: "bl.birim", izin: ["firma.oku"] },
      { id: "bordro.brut", ad: "Brüt toplam", tur: "olcu", veriTuru: "para", sql: tl("b.brut_toplam_kurus"), toplama: "toplam", izin: UCRET },
      { id: "bordro.net", ad: "Net ödenecek", tur: "olcu", veriTuru: "para", sql: tl("b.net_odenecek_kurus"), toplama: "toplam", izin: UCRET },
      { id: "bordro.gvMatrahi", ad: "GV matrahı", tur: "olcu", veriTuru: "para", sql: tl("b.gv_matrahi_kurus"), toplama: "toplam", izin: UCRET },
      { id: "bordro.gv", ad: "Ödenecek GV", tur: "olcu", veriTuru: "para", sql: jsonTl("odenecekGv"), toplama: "toplam", izin: UCRET },
      { id: "bordro.damga", ad: "Damga vergisi", tur: "olcu", veriTuru: "para", sql: jsonTl("damga"), toplama: "toplam", izin: UCRET },
      { id: "bordro.isciSgk", ad: "İşçi SGK + işsizlik", tur: "olcu", veriTuru: "para", sql: `(${jsonTl("isciSgk")} + ${jsonTl("isciIssizlik")})`, toplama: "toplam", izin: UCRET },
      { id: "bordro.isverenSgk", ad: "İşveren SGK + işsizlik", tur: "olcu", veriTuru: "para", sql: `(${jsonTl("isverenSgk")} + ${jsonTl("isverenIssizlik")})`, toplama: "toplam", izin: UCRET },
      { id: "bordro.tesvik", ad: "İşveren SGK teşviki", tur: "olcu", veriTuru: "para", sql: jsonTl("isverenIstisna"), toplama: "toplam", izin: UCRET },
      { id: "bordro.maliyet", ad: "Toplam maliyet", tur: "olcu", veriTuru: "para", sql: jsonTl("toplamMaliyet"), toplama: "toplam", izin: UCRET,
        aciklama: "Motorun işveren maliyeti (brüt + işveren SGK − teşvik)." },
      { id: "bordro.primGunu", ad: "Prim günü", tur: "olcu", veriTuru: "sayi", sql: "(b.girdi #>> '{puantaj,primGunu}')::numeric", toplama: "ortalama" },
      { id: "bordro.kisi", ad: "Personel sayısı", tur: "olcu", veriTuru: "sayi", sql: "b.personel_id", toplama: "tekil" },
      { id: "bordro.satir", ad: "Satır sayısı", tur: "olcu", veriTuru: "sayi", sql: "b.id", toplama: "say" },
    ],
  },
  {
    id: "izin", ad: "İzin", takma: "i", olgu: true, izin: ["izin.oku"], kaynak: "personel_izni i JOIN personel ip ON ip.id = i.personel_id", firma: "ip.firma_id",
    aciklama: "İzin kayıtları (başlangıç tarihine göre).",
    iliskiler: [{ kolon: "i.personel_id", hedef: "personel", hedefKolon: "p.id", ad: "izinli personel" }],
    alanlar: [
      { id: "izin.tur", ad: "İzin türü", tur: "boyut", veriTuru: "metin", sql: "i.tur" },
      { id: "izin.yil", ad: "Yıl", tur: "boyut", veriTuru: "sayi", sql: "EXTRACT(YEAR FROM i.baslangic)::int" },
      { id: "izin.donem", ad: "Dönem (YYYY-AA)", tur: "boyut", veriTuru: "metin", sql: "to_char(i.baslangic, 'YYYY-MM')" },
      { id: "izin.baslangic", ad: "Başlangıç", tur: "boyut", veriTuru: "tarih", sql: tarih("i.baslangic") },
      { id: "izin.gun", ad: "İzin günü", tur: "olcu", veriTuru: "sayi", sql: "i.gun", toplama: "toplam" },
      { id: "izin.kayit", ad: "İzin kaydı", tur: "olcu", veriTuru: "sayi", sql: "i.id", toplama: "say" },
      { id: "izin.kisi", ad: "İzinli kişi", tur: "olcu", veriTuru: "sayi", sql: "i.personel_id", toplama: "tekil" },
    ],
  },
  {
    id: "finans", ad: "Finans ödemesi", takma: "o", olgu: true, izin: ["finans.oku"], kaynak: "finans_odeme o", firma: "o.firma_id",
    aciklama: "Ödeme planı kalemleri (maaş, kıdem, SGK, muhtasar, icra, serbest ödemeler).",
    iliskiler: [
      { kolon: "o.firma_id", hedef: "firma", hedefKolon: "f.id", ad: "ödeyen firma" },
      { kolon: "o.personel_id", hedef: "personel", hedefKolon: "p.id", ad: "ilgili personel (varsa)" },
    ],
    alanlar: [
      { id: "finans.tur", ad: "Ödeme türü", tur: "boyut", veriTuru: "metin", sql: "o.tur" },
      { id: "finans.durum", ad: "Durum", tur: "boyut", veriTuru: "metin", sql: "o.durum" },
      { id: "finans.yil", ad: "Vade yılı", tur: "boyut", veriTuru: "sayi", sql: "EXTRACT(YEAR FROM o.vade_tarihi)::int" },
      { id: "finans.vadeDonem", ad: "Vade dönemi", tur: "boyut", veriTuru: "metin", sql: "to_char(o.vade_tarihi, 'YYYY-MM')" },
      { id: "finans.vade", ad: "Vade tarihi", tur: "boyut", veriTuru: "tarih", sql: tarih("o.vade_tarihi") },
      { id: "finans.tutar", ad: "Tutar", tur: "olcu", veriTuru: "para", sql: tl("o.tutar_kurus"), toplama: "toplam" },
      { id: "finans.odenen", ad: "Ödenen", tur: "olcu", veriTuru: "para", sql: tl("o.odenen_kurus"), toplama: "toplam" },
      { id: "finans.kalan", ad: "Kalan", tur: "olcu", veriTuru: "para", sql: tl("o.tutar_kurus - o.odenen_kurus"), toplama: "toplam" },
      { id: "finans.kayit", ad: "Ödeme sayısı", tur: "olcu", veriTuru: "sayi", sql: "o.id", toplama: "say" },
    ],
  },
  {
    id: "avans", ad: "Avans", takma: "v", olgu: true, izin: ["avans.oku"], kaynak: "avans v JOIN personel vp ON vp.id = v.personel_id", firma: "vp.firma_id",
    aciklama: "Verilen avanslar (kesinti dönemine göre).",
    iliskiler: [{ kolon: "v.personel_id", hedef: "personel", hedefKolon: "p.id", ad: "avans alan personel" }],
    alanlar: [
      { id: "avans.yil", ad: "Kesinti yılı", tur: "boyut", veriTuru: "sayi", sql: "substr(v.kesinti_donemi, 1, 4)::int" },
      { id: "avans.donem", ad: "Kesinti dönemi", tur: "boyut", veriTuru: "metin", sql: "v.kesinti_donemi" },
      { id: "avans.tarih", ad: "Veriliş tarihi", tur: "boyut", veriTuru: "tarih", sql: tarih("v.tarih") },
      { id: "avans.tutar", ad: "Avans tutarı", tur: "olcu", veriTuru: "para", sql: tl("v.tutar_kurus"), toplama: "toplam", izin: UCRET },
      { id: "avans.kayit", ad: "Avans sayısı", tur: "olcu", veriTuru: "sayi", sql: "v.id", toplama: "say" },
      { id: "avans.kisi", ad: "Avans alan kişi", tur: "olcu", veriTuru: "sayi", sql: "v.personel_id", toplama: "tekil" },
    ],
  },
  {
    id: "icra", ad: "İcra / nafaka", takma: "c", olgu: true, izin: ["hukuk.oku"], kaynak: "icra_dosyasi c JOIN personel cp ON cp.id = c.personel_id", firma: "cp.firma_id",
    aciklama: "İcra ve nafaka dosyaları (başlangıç dönemine göre).",
    iliskiler: [{ kolon: "c.personel_id", hedef: "personel", hedefKolon: "p.id", ad: "borçlu personel" }],
    alanlar: [
      { id: "icra.tur", ad: "Dosya türü", tur: "boyut", veriTuru: "metin", sql: "c.tur" },
      { id: "icra.durum", ad: "Dosya durumu", tur: "boyut", veriTuru: "metin", sql: "CASE WHEN c.aktif THEN 'Aktif' ELSE 'Kapalı' END" },
      { id: "icra.yil", ad: "Başlangıç yılı", tur: "boyut", veriTuru: "sayi", sql: "substr(c.baslangic, 1, 4)::int" },
      { id: "icra.donem", ad: "Başlangıç dönemi", tur: "boyut", veriTuru: "metin", sql: "c.baslangic" },
      { id: "icra.daire", ad: "İcra dairesi", tur: "boyut", veriTuru: "metin", sql: bosDeger("c.icra_dairesi"), izin: ["alan.icra"] },
      { id: "icra.borc", ad: "Toplam borç", tur: "olcu", veriTuru: "para", sql: tl("c.toplam_borc_kurus"), toplama: "toplam", izin: UCRET },
      { id: "icra.aylik", ad: "Aylık sabit kesinti", tur: "olcu", veriTuru: "para", sql: tl("c.aylik_tutar_kurus"), toplama: "toplam", izin: UCRET },
      { id: "icra.kayit", ad: "Dosya sayısı", tur: "olcu", veriTuru: "sayi", sql: "c.id", toplama: "say" },
      { id: "icra.kisi", ad: "Borçlu kişi", tur: "olcu", veriTuru: "sayi", sql: "c.personel_id", toplama: "tekil" },
    ],
  },
  {
    id: "personel", ad: "Personel", takma: "p", olgu: true, izin: ["personel.oku"], kaynak: "personel p", firma: "p.firma_id",
    aciklama: "Personel kartları (çıkanlar dahil). TC, IBAN, iletişim ve sağlık alanları modelde yoktur.",
    iliskiler: [
      { kolon: "p.sube_id", hedef: "sube", hedefKolon: "s.id", ad: "kartın şubesi" },
      { kolon: "p.lokasyon_id", hedef: "lokasyon", hedefKolon: "l.id", ad: "çalışma lokasyonu" },
      { kolon: "p.firma_id", hedef: "firma", hedefKolon: "f.id", ad: "kartın firması" },
    ],
    alanlar: [
      { id: "personel.adSoyad", ad: "Ad soyad", tur: "boyut", veriTuru: "metin", sql: "p.ad || ' ' || p.soyad" },
      { id: "personel.departman", ad: "Departman", tur: "boyut", veriTuru: "metin", sql: bosDeger("p.departman") },
      { id: "personel.gorev", ad: "Görev", tur: "boyut", veriTuru: "metin", sql: bosDeger("p.gorev") },
      { id: "personel.grup", ad: "Personel grubu", tur: "boyut", veriTuru: "metin", sql: "p.grup" },
      { id: "personel.cinsiyet", ad: "Cinsiyet", tur: "boyut", veriTuru: "metin", sql: "COALESCE(p.cinsiyet, 'Belirtilmemiş')" },
      { id: "personel.durum", ad: "Çalışma durumu", tur: "boyut", veriTuru: "metin",
        sql: "CASE WHEN p.isten_cikis IS NULL OR p.isten_cikis >= current_date THEN 'Çalışıyor' ELSE 'Ayrıldı' END" },
      { id: "personel.girisYili", ad: "İşe giriş yılı", tur: "boyut", veriTuru: "sayi", sql: "EXTRACT(YEAR FROM p.ise_giris)::int" },
      { id: "personel.iseGiris", ad: "İşe giriş tarihi", tur: "boyut", veriTuru: "tarih", sql: tarih("p.ise_giris") },
      { id: "personel.cikis", ad: "Çıkış tarihi", tur: "boyut", veriTuru: "tarih", sql: tarih("p.isten_cikis") },
      { id: "personel.dogumTarihi", ad: "Doğum tarihi", tur: "boyut", veriTuru: "tarih", sql: tarih("p.dogum_tarihi") },
      { id: "personel.ucretTipi", ad: "Ücret tipi", tur: "boyut", veriTuru: "metin", sql: "p.ucret_tipi", izin: UCRET },
      { id: "personel.ucret", ad: "Kart ücreti", tur: "olcu", veriTuru: "para", sql: tl("p.ucret_kurus"), toplama: "ortalama", izin: UCRET },
      { id: "personel.kisi", ad: "Personel sayısı", tur: "olcu", veriTuru: "sayi", sql: "p.id", toplama: "tekil" },
    ],
  },
  {
    id: "sube", ad: "Şube", takma: "s", olgu: false, izin: ["firma.oku"], kaynak: "sube s", aciklama: "SGK işyerleri.",
    iliskiler: [{ kolon: "s.firma_id", hedef: "firma", hedefKolon: "f.id", ad: "şubenin firması" }],
    alanlar: [
      { id: "sube.kod", ad: "Şube kodu", tur: "boyut", veriTuru: "metin", sql: "s.kod" },
      { id: "sube.ad", ad: "Şube adı", tur: "boyut", veriTuru: "metin", sql: "s.ad" },
    ],
  },
  {
    id: "lokasyon", ad: "Lokasyon", takma: "l", olgu: false, izin: ["firma.oku"], kaynak: "lokasyon l", aciklama: "Çalışma lokasyonları (mağaza, depo, merkez).",
    iliskiler: [],
    alanlar: [
      { id: "lokasyon.ad", ad: "Lokasyon", tur: "boyut", veriTuru: "metin", sql: "COALESCE(l.ad, 'Lokasyonsuz')" },
      { id: "lokasyon.birim", ad: "Birim", tur: "boyut", veriTuru: "metin", sql: "l.birim" },
      { id: "lokasyon.bolge", ad: "Bölge", tur: "boyut", veriTuru: "metin", sql: "l.bolge" },
      { id: "lokasyon.il", ad: "İl", tur: "boyut", veriTuru: "metin", sql: "l.il" },
    ],
  },
  {
    id: "firma", ad: "Firma", takma: "f", olgu: false, izin: ["firma.oku"], kaynak: "firma f", aciklama: "Müşteri firmalar.",
    iliskiler: [],
    alanlar: [
      { id: "firma.kod", ad: "Firma kodu", tur: "boyut", veriTuru: "metin", sql: "f.kod" },
      { id: "firma.unvan", ad: "Firma unvanı", tur: "boyut", veriTuru: "metin", sql: "f.unvan" },
    ],
  },
];

// ---------- Yetkiye göre görünür model ----------
export type IzinVarMi = (izin: string) => boolean;
const tabloGorunur = (t: ModelTablosu, izin: IzinVarMi) => (t.izin ?? []).every(izin);
const alanGorunur = (t: ModelTablosu, a: ModelAlani, izin: IzinVarMi) => tabloGorunur(t, izin) && (a.izin ?? []).every(izin);
/** Görünür model: izni olmayan tablo ve alanlar çıkmaz (ilişkiler de görünür tablolara iner). */
export function gorunurModelTablolari(izin: IzinVarMi): ModelTablosu[] {
  const g = TAM_MODEL.filter((t) => tabloGorunur(t, izin));
  const idler = new Set(g.map((t) => t.id));
  return g.map((t) => ({ ...t, iliskiler: t.iliskiler.filter((i) => idler.has(i.hedef)), alanlar: t.alanlar.filter((a) => alanGorunur(t, a, izin)) }));
}

/**
 * Arayüzdeki canlı model: başta tam model; oturumun izinleri belli olunca `modelIzniniAyarla` ile süzülür.
 * (Sunucu bunu kullanmaz: her sorguda çağıranın izin işlevini açıkça verir.)
 */
export let MODEL_TABLOLARI: ModelTablosu[] = TAM_MODEL;
let TABLO = new Map(MODEL_TABLOLARI.map((t) => [t.id, t]));
let ALAN = new Map(MODEL_TABLOLARI.flatMap((t) => t.alanlar.map((a) => [a.id, a] as const)));
export function modelIzniniAyarla(izin: IzinVarMi | null): void {
  MODEL_TABLOLARI = izin ? gorunurModelTablolari(izin) : TAM_MODEL;
  TABLO = new Map(MODEL_TABLOLARI.map((t) => [t.id, t]));
  ALAN = new Map(MODEL_TABLOLARI.flatMap((t) => t.alanlar.map((a) => [a.id, a] as const)));
}

export const modelAlani = (id: string): ModelAlani | undefined => ALAN.get(id);
export const alanTablosu = (id: string): string => id.split(".")[0]!;

interface Gorunum { tablolar: ModelTablosu[]; tablo: Map<string, ModelTablosu>; alan: Map<string, ModelAlani> }
const gorunumKur = (tablolar: ModelTablosu[]): Gorunum => ({
  tablolar, tablo: new Map(tablolar.map((t) => [t.id, t])), alan: new Map(tablolar.flatMap((t) => t.alanlar.map((a) => [a.id, a] as const))),
});
/** izin verilirse o izne göre süzülmüş model, verilmezse arayüzdeki canlı model. */
const gorunumAl = (izin?: IzinVarMi): Gorunum => (izin ? gorunumKur(gorunurModelTablolari(izin)) : { tablolar: MODEL_TABLOLARI, tablo: TABLO, alan: ALAN });

/** Kaynaktan ilişkiler boyunca ulaşılan tablolar ve her birine giden yol (en kısa; ilk bulunan). */
function yollariBul(kaynak: string, g: Gorunum): Map<string, ModelIliskisi[]> {
  const yollar = new Map<string, ModelIliskisi[]>([[kaynak, []]]);
  const kuyruk = [kaynak];
  while (kuyruk.length) {
    const t = kuyruk.shift()!;
    for (const i of g.tablo.get(t)?.iliskiler ?? []) {
      if (yollar.has(i.hedef)) continue;
      yollar.set(i.hedef, [...yollar.get(t)!, i]);
      kuyruk.push(i.hedef);
    }
  }
  return yollar;
}
export const ulasilanTablolar = (kaynak: string, izin?: IzinVarMi): Map<string, ModelIliskisi[]> => yollariBul(kaynak, gorunumAl(izin));

/** Kaynakta kullanılabilir alanlar: ulaşılan tabloların boyutları + yalnız kaynağın kendi ölçüleri (çoka-bir birleştirmede çoğalma olmaz). */
export function kullanilabilirAlanlar(kaynak: string, izin?: IzinVarMi): ModelAlani[] {
  const g = gorunumAl(izin);
  const ulasilan = yollariBul(kaynak, g);
  return g.tablolar.filter((t) => ulasilan.has(t.id)).flatMap((t) => t.alanlar.filter((a) => a.tur === "boyut" || t.id === kaynak));
}

export interface SorguOlcusu { alan: string; toplama: Toplama }
export interface HesaplananAlan { ad: string; ifade: string; veriTuru: VeriTuru }
export type FiltreOp = "esit" | "esitDegil" | "icinde" | "buyuk" | "kucuk" | "arasinda" | "icerir" | "bos" | "dolu";
export const FILTRE_ADLARI: Record<FiltreOp, string> = {
  esit: "=", esitDegil: "≠", icinde: "şunlardan biri", buyuk: ">", kucuk: "<", arasinda: "arasında", icerir: "içerir", bos: "boş", dolu: "dolu",
};
export interface SorguFiltresi { alan: string; op: FiltreOp; deger?: string | number | Array<string | number> }

export interface ModelSorgusu {
  kaynak: string;
  boyutlar: string[];
  /** Pivot: değerleri bu boyutların değerlerine göre sütunlara açar (sonuç pivotla() ile döndürülür). */
  sutunlar?: string[];
  olculer: SorguOlcusu[];
  hesaplananlar?: HesaplananAlan[];
  filtreler?: SorguFiltresi[];
  /** Sıralama: sonuç kolon anahtarı ("b0", "o1", "h0") ve yön. */
  sirala?: { kolon: string; azalan: boolean };
  limit?: number;
}

export interface SonucKolonu { anahtar: string; ad: string; tur: "boyut" | "olcu" | "hesap"; veriTuru: VeriTuru; alan?: string; /** Pivot sütun boyutu. */ sutun?: boolean }
export interface ModelSonucu {
  kolonlar: SonucKolonu[];
  satirlar: Array<Record<string, string | number | null>>;
  sql: string;
  kesildi: boolean;
}
export type SorguParametresi = string | number | null | number[];
export interface DerlenmisSorgu { sql: string; parametreler: Record<string, SorguParametresi>; kolonlar: SonucKolonu[]; limit: number }


const toplamaSql = (t: Toplama, ifade: string): string => {
  switch (t) {
    case "toplam": return `COALESCE(sum(${ifade}), 0)`;
    case "ortalama": return `avg(${ifade})`;
    case "say": return `count(${ifade})`;
    case "tekil": return `count(DISTINCT ${ifade})`;
    case "en_az": return `min(${ifade})`;
    case "en_cok": return `max(${ifade})`;
  }
};
/** Toplama sonucunun veri türü (sayım her zaman sayı). */
export const toplamaTuru = (alan: ModelAlani, t: Toplama): VeriTuru => (t === "say" || t === "tekil" ? "sayi" : alan.veriTuru);

/** Kayıtlı ölçü / fonksiyon tanımı (şema v29 olcu_tanimi). */
export interface OlcuTanimi {
  id: number;
  firmaId: number | null;
  tur: "OLCU" | "FONKSIYON";
  ad: string;
  /** Ölçünün kaynağı (bordro, izin…); fonksiyonda null. */
  kaynak: string | null;
  parametreler: string[];
  ifade: string;
  veriTuru: VeriTuru;
  aciklama: string | null;
  guncelleme: string;
}
export type OlcuTanimiGirdi = Omit<OlcuTanimi, "id" | "guncelleme"> & { id?: number };

/** Kaydedilmiş ölçüler ve kullanıcı fonksiyonları (ölçü dilinde başvurulabilir). */
export interface OlcuKutuphanesi { olculer: KayitliOlcuTanimi[]; fonksiyonlar: KullaniciFonksiyonu[] }

/** Kaynak için ölçü dili ortamı: kullanılabilir alanlar + kütüphane (+ pencere için boyutlar). */
export function olcuOrtami(kaynak: string, kutuphane?: OlcuKutuphanesi, pencere?: OlcuOrtami["pencere"], onek?: string, izin?: IzinVarMi): OlcuOrtami {
  const izinli = new Map(kullanilabilirAlanlar(kaynak, izin).map((a) => [a.id, a]));
  return {
    kaynak, pencere, onek,
    alan: (id) => izinli.get(id),
    olculer: kutuphane?.olculer, fonksiyonlar: kutuphane?.fonksiyonlar,
  };
}

/** Hesaplanan alan / ölçü ifadesini derler (ölçü dili; bkz. olcu-dili.ts). Pencere boyutu verilmezse yalnız doğrulanır. */
export function ifadeDerle(ifade: string, kaynak: string, kutuphane?: OlcuKutuphanesi, izin?: IzinVarMi) {
  return olcuDerle(ifade, olcuOrtami(kaynak, kutuphane, undefined, undefined, izin));
}

const ZAMAN_ALANLARI = /\.(donem|vadeDonem|yil|ay|baslangic|vade|iseGiris|tarih)$/;

/** Sorguyu SQL'e çevirir. firmaId verilirse firma süzgeci eklenir (firma tablosuna giden yol birleştirilir). */
export interface DerlemeSecenegi {
  /** Verilirse model bu izne göre süzülür (sunucu); verilmezse arayüzdeki canlı model. */
  izin?: IzinVarMi;
  /** Firma kimliği verilmediğinde sorgunun sınırlanacağı firmalar (null/yok = sınırsız). */
  firmalar?: number[] | null;
}
export function sorguDerle(s: ModelSorgusu, firmaId: number | null, kutuphane?: OlcuKutuphanesi, secenek: DerlemeSecenegi = {}): DerlenmisSorgu {
  const g = gorunumAl(secenek.izin);
  const kaynak = g.tablo.get(s.kaynak);
  if (!kaynak?.olgu) throw new ModelHatasi("Geçersiz ya da yetkiniz olmayan kaynak.");
  const kullanilabilir = new Set(kullanilabilirAlanlar(s.kaynak, secenek.izin).map((a) => a.id));
  const ALAN = g.alan;
  const alanAl = (id: string, tur?: "boyut" | "olcu") => {
    const a = ALAN.get(id);
    if (!a || !kullanilabilir.has(id)) throw new ModelHatasi(`Alan bu kaynakta kullanılamaz: ${id}`);
    if (tur && a.tur !== tur) throw new ModelHatasi(`${a.ad} bir ${tur === "boyut" ? "boyut" : "ölçü"} değil.`);
    return a;
  };
  if (!s.boyutlar.length && !s.olculer.length && !s.hesaplananlar?.length) throw new ModelHatasi("En az bir alan seçin.");

  const gerekli = new Set<string>();
  const kolonlar: SonucKolonu[] = [];
  const secim: string[] = [];
  const sutunlar = (s.sutunlar ?? []).filter((id) => !s.boyutlar.includes(id));
  const gruplar: string[] = [];
  s.boyutlar.forEach((id, i) => {
    const a = alanAl(id, "boyut");
    gerekli.add(alanTablosu(id));
    kolonlar.push({ anahtar: `b${i}`, ad: a.ad, tur: "boyut", veriTuru: a.veriTuru, alan: id });
    secim.push(`${a.sql} AS b${i}`);
    gruplar.push(`b${i}`);
  });
  sutunlar.forEach((id, i) => {
    const a = alanAl(id, "boyut");
    gerekli.add(alanTablosu(id));
    kolonlar.push({ anahtar: `s${i}`, ad: a.ad, tur: "boyut", veriTuru: a.veriTuru, alan: id, sutun: true });
    secim.push(`${a.sql} AS s${i}`);
    gruplar.push(`s${i}`);
  });
  const tumBoyutlar = [...s.boyutlar, ...sutunlar];
  s.olculer.forEach((o, i) => {
    const a = alanAl(o.alan, "olcu");
    if (!(o.toplama in TOPLAMA_ADLARI)) throw new ModelHatasi("Geçersiz toplama.");
    const ad = o.toplama === a.toplama ? a.ad : `${a.ad} (${TOPLAMA_ADLARI[o.toplama].toLocaleLowerCase("tr")})`;
    kolonlar.push({ anahtar: `o${i}`, ad, tur: "olcu", veriTuru: toplamaTuru(a, o.toplama), alan: o.alan });
    secim.push(`${toplamaSql(o.toplama, a.sql)} AS o${i}`);
  });
  // Zaman fonksiyonları: Satırlar'daki ilk zaman alanına göre sıralanır; diğer boyutlar ayrı seri sayılır.
  const boyutSql = tumBoyutlar.map((id) => ALAN.get(id)!.sql);
  const zamanSirasi = tumBoyutlar.findIndex((id) => ZAMAN_ALANLARI.test(id));
  const pencere = {
    zaman: zamanSirasi < 0 ? null : boyutSql[zamanSirasi]!,
    diger: boyutSql.filter((_, i) => i !== zamanSirasi),
    boyutlar: tumBoyutlar,
  };
  // Yıl ve ay ayrı boyutsa ikisi birlikte zamanı belirler.
  const yil = tumBoyutlar.findIndex((id) => id.endsWith(".yil"));
  const ay = tumBoyutlar.findIndex((id) => id.endsWith(".ay"));
  if (yil >= 0 && ay >= 0) {
    pencere.zaman = `${boyutSql[yil]!} * 100 + ${boyutSql[ay]!}`;
    pencere.diger = boyutSql.filter((_, i) => i !== yil && i !== ay);
  }
  const parametreler: DerlenmisSorgu["parametreler"] = {};
  (s.hesaplananlar ?? []).forEach((h, i) => {
    const d = olcuDerle(h.ifade, olcuOrtami(s.kaynak, kutuphane, pencere, `h${i}_`, secenek.izin));
    for (const a of d.alanlar) gerekli.add(alanTablosu(a));
    Object.assign(parametreler, d.parametreler);
    kolonlar.push({ anahtar: `h${i}`, ad: h.ad.trim() || `Hesap ${i + 1}`, tur: "hesap", veriTuru: h.veriTuru });
    secim.push(`${d.sql} AS h${i}`);
  });

  const kosullar: string[] = [];
  (s.filtreler ?? []).forEach((f, i) => {
    const a = alanAl(f.alan, "boyut");
    gerekli.add(alanTablosu(f.alan));
    const p = `p${i}`;
    const tek = (v: unknown) => (typeof v === "number" ? v : String(v ?? ""));
    switch (f.op) {
      case "esit": parametreler[p] = tek(f.deger); kosullar.push(`${a.sql} = :${p}`); break;
      case "esitDegil": parametreler[p] = tek(f.deger); kosullar.push(`(${a.sql} IS NULL OR ${a.sql} <> :${p})`); break;
      case "buyuk": parametreler[p] = tek(f.deger); kosullar.push(`${a.sql} > :${p}`); break;
      case "kucuk": parametreler[p] = tek(f.deger); kosullar.push(`${a.sql} < :${p}`); break;
      case "icerir": parametreler[p] = `%${String(tek(f.deger)).replace(/[\\%_]/g, (c) => `\\${c}`)}%`; kosullar.push(`${a.sql} ILIKE :${p}`); break;
      case "bos": kosullar.push(`(${a.sql} IS NULL OR CAST(${a.sql} AS TEXT) = '')`); break;
      case "dolu": kosullar.push(`(${a.sql} IS NOT NULL AND CAST(${a.sql} AS TEXT) <> '')`); break;
      case "icinde": case "arasinda": {
        const liste = Array.isArray(f.deger) ? f.deger : [];
        if (f.op === "arasinda") {
          if (liste.length !== 2) throw new ModelHatasi("Arasında süzgeci iki değer ister.");
          parametreler[`${p}a`] = tek(liste[0]); parametreler[`${p}b`] = tek(liste[1]);
          kosullar.push(`${a.sql} BETWEEN :${p}a AND :${p}b`);
        } else {
          if (!liste.length) break;
          const adlar = liste.map((v, j) => { parametreler[`${p}_${j}`] = tek(v); return `:${p}_${j}`; });
          kosullar.push(`${a.sql} IN (${adlar.join(", ")})`);
        }
        break;
      }
      default: throw new ModelHatasi("Geçersiz süzgeç.");
    }
  });
  const kapsam = firmaId !== null ? [firmaId] : secenek.firmalar ?? null;
  if (kapsam !== null) {
    if (!kaynak.firma) throw new ModelHatasi("Bu kaynakta firma kapsamı uygulanamıyor.");
    parametreler.firmalar = kapsam;
    kosullar.push(`${kaynak.firma} = ANY(:firmalar)`);
  }

  // Birleştirmeler: gereken her tabloya giden yolun kenarları, sırasıyla ve bir kez.
  const yollar = yollariBul(s.kaynak, g);
  const birlesim: string[] = [];
  const eklenen = new Set<string>([s.kaynak]);
  for (const t of gerekli) {
    const yol = yollar.get(t);
    if (!yol) throw new ModelHatasi(`${t} tablosuna bu kaynaktan ulaşılamıyor.`);
    for (const i of yol) {
      if (eklenen.has(i.hedef)) continue;
      eklenen.add(i.hedef);
      birlesim.push(`LEFT JOIN ${g.tablo.get(i.hedef)!.kaynak} ON ${i.hedefKolon} = ${i.kolon}`);
    }
  }

  const limit = Math.min(Math.max(1, s.limit ?? 1000), 5000);
  let sql = `SELECT ${secim.join(",\n       ")}\nFROM ${kaynak.kaynak}`;
  if (birlesim.length) sql += `\n${birlesim.join("\n")}`;
  if (kosullar.length) sql += `\nWHERE ${kosullar.join("\n  AND ")}`;
  if (gruplar.length && (s.olculer.length || s.hesaplananlar?.length)) sql += `\nGROUP BY ${gruplar.join(", ")}`;
  else if (gruplar.length) sql = sql.replace(/^SELECT /, "SELECT DISTINCT ");
  const siralama = s.sirala && kolonlar.some((k) => k.anahtar === s.sirala!.kolon)
    ? `${s.sirala.kolon} ${s.sirala.azalan ? "DESC" : "ASC"}`
    : gruplar.join(", ");
  if (siralama) sql += `\nORDER BY ${siralama}`;
  sql += `\nLIMIT ${limit + 1}`;
  return { sql, parametreler, kolonlar, limit };
}

// ---------- Pivot ----------
export interface PivotSonucu { kolonlar: SonucKolonu[]; satirlar: Array<Record<string, string | number | null>> }
/**
 * Sütun boyutlu (s0, s1…) sonucu genişletir: her farklı sütun değeri × değer kolonu yeni bir kolon olur.
 * Tek değer kolonu varsa başlık yalnız sütun değeridir. Sütun boyutu yoksa sonuç aynen döner.
 */
export function pivotla(sonuc: { kolonlar: SonucKolonu[]; satirlar: Array<Record<string, string | number | null>> }): PivotSonucu {
  const sutun = sonuc.kolonlar.filter((k) => k.sutun);
  if (!sutun.length) return { kolonlar: sonuc.kolonlar, satirlar: sonuc.satirlar };
  const satirB = sonuc.kolonlar.filter((k) => k.tur === "boyut" && !k.sutun);
  const degerler = sonuc.kolonlar.filter((k) => k.tur !== "boyut");
  const metin = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
  const kombolar: string[] = [];
  const gorulen = new Set<string>();
  for (const r of sonuc.satirlar) {
    const k = sutun.map((c) => metin(r[c.anahtar])).join(" · ");
    if (!gorulen.has(k)) { gorulen.add(k); kombolar.push(k); }
  }
  kombolar.sort((a, b) => a.localeCompare(b, "tr", { numeric: true }));
  const kolonlar: SonucKolonu[] = [...satirB];
  kombolar.forEach((k, i) => degerler.forEach((d) => kolonlar.push({
    anahtar: `p${i}_${d.anahtar}`, ad: degerler.length > 1 ? `${k} · ${d.ad}` : k, tur: d.tur, veriTuru: d.veriTuru, alan: d.alan,
  })));
  const komboNo = new Map(kombolar.map((k, i) => [k, i]));
  const satirlar = new Map<string, Record<string, string | number | null>>();
  for (const r of sonuc.satirlar) {
    const anahtar = JSON.stringify(satirB.map((b) => r[b.anahtar] ?? null));
    let h = satirlar.get(anahtar);
    if (!h) {
      h = Object.fromEntries(satirB.map((b) => [b.anahtar, r[b.anahtar] ?? null]));
      for (const k of kolonlar) if (!(k.anahtar in h)) h[k.anahtar] = null;
      satirlar.set(anahtar, h);
    }
    const i = komboNo.get(sutun.map((c) => metin(r[c.anahtar])).join(" · "))!;
    for (const d of degerler) h[`p${i}_${d.anahtar}`] = r[d.anahtar] ?? null;
  }
  return { kolonlar, satirlar: [...satirlar.values()] };
}

// ---------- Kayıtlı sorgular ve panolar (şema v30) ----------
export type SorguGorunumu = "tablo" | "bar" | "line" | "donut" | "kpi";
export interface KayitliSorgu {
  id: number;
  firmaId: number | null;
  ad: string;
  klasor: string | null;
  sorgu: ModelSorgusu;
  gorunum: SorguGorunumu;
  aciklama: string | null;
  guncelleme: string;
  /** Sunucu: dolu ise çalışma alanında (alan üyelerine görünür), boş ise kişisel. */
  alanId?: number | null;
  sahip?: string;
}
export type KayitliSorguGirdi = Omit<KayitliSorgu, "id" | "guncelleme" | "sahip"> & { id?: number };
/** Pano bileşen türleri (kart görünümü). Eski kayıtlı sorgu görünümleri (bar/line/donut) bilesenTuru() ile eşlenir. */
export type BilesenTuru =
  | "tablo" | "isi"
  | "sutun" | "sutunYigin" | "sutunYuzde"
  | "cubuk" | "cubukYigin" | "cubukYuzde"
  | "cizgi" | "cizgiEgri" | "alan" | "alanYigin" | "alanYuzde"
  | "birlesik" | "halka" | "pasta"
  | "kpi" | "kpiTrend" | "cokluKpi" | "gosterge" | "cizgiselGosterge" | "siralama"
  | "dagilim" | "kabarcik" | "histogram" | "metin";
export const BILESEN_TURLERI: readonly BilesenTuru[] = [
  "tablo", "isi", "sutun", "sutunYigin", "sutunYuzde", "cubuk", "cubukYigin", "cubukYuzde", "cizgi", "cizgiEgri", "alan", "alanYigin",
  "alanYuzde", "birlesik", "halka", "pasta", "kpi", "kpiTrend", "cokluKpi", "gosterge", "cizgiselGosterge", "siralama", "dagilim",
  "kabarcik", "histogram", "metin",
];
export function bilesenTuru(g: string): BilesenTuru {
  if (g === "bar") return "sutun";
  if (g === "line") return "cizgi";
  if (g === "donut") return "halka";
  return (BILESEN_TURLERI as readonly string[]).includes(g) ? (g as BilesenTuru) : "tablo";
}
export interface KartAyari {
  /** Sayıları kısa yaz (31,0 Mn). */
  kisa?: boolean;
  /** Gösterge hedefi / üst sınırı. */
  hedef?: number;
  /** Grafikte değer etiketleri. */
  etiket?: boolean;
  /** Metin kartı içeriği. */
  metin?: string;
  /** Lejant gizli. */
  lejantYok?: boolean;
}
export interface PanoOgesi {
  id: string;
  /** Kayıtlı sorguya bağlı öğe (eski panolar ve "Kayıtlı sorgudan ekle"). */
  sorguId?: number;
  /** Kartın kendi sorgusu (pano düzenleyicide kurulan). sorguId'den önce gelir. */
  sorgu?: ModelSorgusu;
  baslik?: string;
  altBaslik?: string;
  gorunum: BilesenTuru | SorguGorunumu;
  /** 4 sütunlu ızgarada genişlik. */
  genislik: 1 | 2 | 3 | 4;
  /** 1 = kısa (KPI), 2 = orta, 3 = uzun, 4 = çok uzun. */
  yukseklik: 1 | 2 | 3 | 4;
  ayar?: KartAyari;
}
export interface PanoAyari {
  palet?: string;
  zemin?: "tema" | "lacivert";
  /** Sayfa süzgeçleri: alanı kullanabilen her karta uygulanır. */
  suzgecler?: SorguFiltresi[];
}
export interface Pano {
  id: number;
  firmaId: number | null;
  ad: string;
  aciklama: string | null;
  ogeler: PanoOgesi[];
  /** Pano süzgeci: kaynağında "yıl" alanı olan her öğeye uygulanır. */
  yil: number | null;
  ayar: PanoAyari;
  guncelleme: string;
  alanId?: number | null;
  sahip?: string;
}
export type PanoGirdi = Omit<Pano, "id" | "guncelleme" | "ayar" | "sahip"> & { id?: number; ayar?: PanoAyari };

/** Alanın değerlerini okumak için uygun kaynak: alan bir olgu tablosundaysa o, değilse ona ulaşan ilk olgu tablosu. */
export function alanKaynagi(alan: string): string | null {
  const t = TABLO.get(alanTablosu(alan));
  if (!t || !ALAN.has(alan)) return null;
  if (t.olgu) return t.id;
  return MODEL_TABLOLARI.find((x) => x.olgu && ulasilanTablolar(x.id).has(t.id))?.id ?? null;
}

/**
 * Sayfa süzgeçlerini ve yıl seçimini karta uygular. Kartın kaynağından ulaşılamayan alanlar uygulanmaz, adları döner.
 * Ölçü alanında süzgeç yalnız kaynağın kendi ölçüsüyse uygulanır (kullanilabilirAlanlar kuralı).
 */
export function sayfaSuzgecleri(s: ModelSorgusu, yil: number | null, suzgecler: readonly SorguFiltresi[] = []): { sorgu: ModelSorgusu; uygulanmayan: string[] } {
  const kullanilir = new Set(kullanilabilirAlanlar(s.kaynak).map((a) => a.id));
  const uygulanmayan: string[] = [];
  let filtreler = [...(s.filtreler ?? [])];
  for (const f of suzgecler) {
    if (!kullanilir.has(f.alan)) { uygulanmayan.push(ALAN.get(f.alan)?.ad ?? f.alan); continue; }
    filtreler = [...filtreler.filter((x) => x.alan !== f.alan), f];
  }
  return { sorgu: panoSuzgeci({ ...s, filtreler }, yil), uygulanmayan };
}

/** Pano süzgecini sorguya uygular (kaynakta yıl alanı varsa). */
export function panoSuzgeci(s: ModelSorgusu, yil: number | null): ModelSorgusu {
  if (yil === null) return s;
  const alan = `${s.kaynak}.yil`;
  if (!ALAN.has(alan)) return s;
  return { ...s, filtreler: [...(s.filtreler ?? []).filter((f) => f.alan !== alan), { alan, op: "esit", deger: yil }] };
}
