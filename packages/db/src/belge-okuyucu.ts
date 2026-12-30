/**
 * Belge Okuyucu'nun saf çekirdeği: okunmuş belgeye (Excel satırları ya da yeri bilinen sözcükler) şablon uygular.
 * Yapay zekâ ve tahmin yoktur: şablonun başlığı ya da etiketi belgede birebir (büyük/küçük harf ve aksan ayırmadan) bulunmazsa sonuç üretilmez.
 * DB'ye dokunmaz; değer ve kişi denetimi sunucudadır (apps/server/src/rpc/belge-oku.ts), tip çözümü `hucreCoz`dadır.
 */
import { OZLUK_TURLERI } from "./belge-saf.js";
import { ICE_TURLERI, sade, tcKontrol, turTanimi, type AlanTanimi, type AlanTipi } from "./ice-alanlar.js";
import type { IceHucre, IceTur } from "./tipler.js";

/* ---------------- Okunmuş belge ---------------- */
/** Yeri bilinen sözcük (punto; sol üst köşeden). `g`: OCR güveni (0-100), metin katmanında yoktur. */
export interface BelgeKelime { m: string; x0: number; y0: number; x1: number; y1: number; g?: number }
export type BelgeSayfa =
  | { ad: string; tur: "TABLO"; satirlar: Array<{ no: number; h: IceHucre[] }> }
  | { ad: string; tur: "METIN"; en: number; boy: number; ocr?: boolean; kelimeler: BelgeKelime[] };
export interface BelgeIcerigi { sayfalar: BelgeSayfa[] }

/** Satırdaki yazı öbeği: Excel'de hücre, PDF ve resimde aralarında belirgin boşluk olmayan sözcükler. */
export interface Parca { m: string; x0: number; x1: number; ham?: IceHucre; g?: number }
export interface BelgeSatiri { sayfa: number; no: number; parcalar: Parca[]; kelimeler: BelgeKelime[] }

/* ---------------- Hedefler ---------------- */
export type DisHedef = "pdks" | "satis" | "primKota" | "multinet";
export type BelgeHedef = IceTur | DisHedef | "ozluk";
export interface HedefTanimi {
  kod: BelgeHedef; ad: string; aciklama: string; alanlar: AlanTanimi[];
  /** ICE: onayla programa yazılır · DIS: denetlenen satırlar modülün kendi içe aktarma ekranına verilir · OZLUK: dosyanın kendisi kişinin özlüğüne konur */
  yol: "ICE" | "DIS" | "OZLUK";
  /** Satır bir kişiye aittir: TC ya da sicil no gerekir */
  kisi: boolean;
  /** DIS: açılacak ekran, Excel sayfası ve alan → sütun başlığı */
  modul?: string; sayfa?: string; basliklar?: Record<string, string>;
}
/** Sicil ve ad, kişiyi bulmak ve doğrulamak içindir; aktarım alanı değildir. */
export const SICIL_ALANI = "_sicil", AD_ALANI = "_adSoyad";
const TC_ALANI: AlanTanimi = { alan: "tc", ad: "TC kimlik no", tip: "tc", esAdlar: ["tc", "tc no", "tckn", "tc kimlik", "kimlik no", "t c kimlik no"] };
const SICIL: AlanTanimi = { alan: SICIL_ALANI, ad: "Sicil no", tip: "metin", aciklama: "TC yoksa kişi sicil numarasıyla bulunur", esAdlar: ["sicil", "sicil no", "personel no", "sicil numarasi"] };
const AD: AlanTanimi = { alan: AD_ALANI, ad: "Ad soyad (kontrol)", tip: "metin", aciklama: "Bulunan kişinin adıyla karşılaştırılır; tutmazsa uyarı verir", esAdlar: ["ad soyad", "adi soyadi", "personel", "personel adi", "calisan"] };
const m = (alan: string, ad: string, tip: AlanTipi, zorunlu: boolean, esAdlar: string[] = [], aciklama?: string): AlanTanimi => ({ alan, ad, tip, ...(zorunlu ? { zorunlu } : {}), esAdlar, ...(aciklama ? { aciklama } : {}) });

const DIS_HEDEFLER: HedefTanimi[] = [
  { kod: "pdks", ad: "Puantaj (günlük giriş çıkış)", yol: "DIS", kisi: false, modul: "pdks", sayfa: "Passgage", aciklama: "Günlük giriş çıkış listesi. PDKS İçe Aktar ekranında önizlenir ve onaylanır.",
    alanlar: [m("tarih", "Tarih", "tarih", true, ["gun"]), m("sicil", "Sicil no", "metin", true, ["sicil", "personel no"]), m("lokasyon", "Lokasyon kodu", "metin", true, ["lokasyon", "magaza kodu"]), m("lokasyonAdi", "Lokasyon adı", "metin", false, ["magaza"]),
      m("ad", "Ad soyad", "metin", false, ["adi soyadi"]), m("gorev", "Görevi", "metin", false, ["gorev"]), m("giris", "Giriş saati", "metin", false, ["giris"], "SS:DD"), m("cikis", "Çıkış saati", "metin", false, ["cikis"], "SS:DD"), m("izinTuru", "İzin türü", "metin", false, [], "Gün kodu (Hİ, Yİ, R…)"), m("izinTipi", "İzin tipi", "metin", false, [], "İzin adı (Hafta Tatili, Rapor…)")],
    basliklar: { tarih: "Tarih *", sicil: "Sicil No *", lokasyon: "Lokasyon Kodu *", lokasyonAdi: "Lokasyon Adı", ad: "Ad Soyad", gorev: "Görevi", giris: "Giriş Saati", cikis: "Çıkış Saati", izinTuru: "İzin Türü", izinTipi: "İzin Tipi" } },
  { kod: "satis", ad: "Satış dökümü", yol: "DIS", kisi: false, modul: "satisGecmisi", sayfa: "DATA", aciklama: "Satış satırları. Satış Geçmişi ekranında önizlenir ve onaylanır.",
    alanlar: [m("tarih", "Satış tarihi", "tarih", true, ["tarih"]), m("tip", "Satış tipi", "metin", true, ["tip", "satis tipi"], "Satış ya da İade"), m("saticiKodu", "Satıcı kodu", "metin", true, ["satici no"]), m("satici", "Satıcı adı", "metin", false, ["satici"]),
      m("lokasyon", "Mağaza", "metin", true, ["lokasyon tanim", "lokasyon", "magaza adi"]), { ...m("tutar", "Tutar", "tutar", true, ["net tutar"], "İade eksi yazılır"), eksiOlur: true }, { ...m("miktar", "Miktar", "sayi", false, ["adet"]), eksiOlur: true }, m("belgeNo", "Belge no", "metin", false, ["fatura no", "fis no"]), m("grup", "Stok grubu", "metin", false, ["stok grubu tanimi"])],
    basliklar: { tarih: "Satış Tarihi", tip: "Satış Tipi", saticiKodu: "Satıcı Kodu", satici: "Satıcı", lokasyon: "Lokasyon Tanım", tutar: "Tutar", miktar: "Miktar", belgeNo: "Belge No", grup: "Stok Grubu Tanımı" } },
  { kod: "primKota", ad: "Prim: kişisel kota", yol: "DIS", kisi: false, modul: "prim", sayfa: "KİŞİSEL KOTA", aciklama: "Kişi başına aylık satış kotası. Prim ekranında önizlenir ve onaylanır.",
    alanlar: [m("sicil", "Sicil no", "metin", true, ["sicil"]), m("ad", "Ad soyad", "metin", true, ["adi soyadi", "personel"]), m("magaza", "Mağaza", "metin", true, ["lokasyon"]), m("kota", "Kişisel kota", "tutar", true, ["kota", "hedef"]), m("gorev", "Görevi", "metin", false, ["gorev"]), m("donem", "Dönem", "donem", false, ["ay"])],
    basliklar: { sicil: "Sicil No", ad: "Ad Soyad", magaza: "Mağaza", kota: "Kişisel Kota", gorev: "Görevi", donem: "Dönem" } },
  { kod: "multinet", ad: "Multinet kart numaraları", yol: "DIS", kisi: true, modul: "yhMultinet", sayfa: "Kartlar", aciklama: "Kişilerin kart numaraları. Multinet ekranında önizlenir ve onaylanır.",
    alanlar: [m("kart", "Kart numarası", "metin", true, ["kart no", "kart"]), SICIL, TC_ALANI, AD], basliklar: { kart: "Kart Numarası", [SICIL_ALANI]: "Sicil No", tc: "TC Kimlik No" } },
];
const OZLUK: HedefTanimi = { kod: "ozluk", ad: "Özlük belgesi", yol: "OZLUK", kisi: true, aciklama: "Dosyanın kendisi, içinde yazan kişinin özlük belgelerine eklenir.",
  alanlar: [TC_ALANI, SICIL, AD, { alan: "tur", ad: "Belge türü", tip: "secim", zorunlu: true, secenekler: OZLUK_TURLERI.map((deger) => ({ deger })) }, m("tarih", "Belge tarihi", "tarih", true, ["tarih", "duzenleme tarihi"])] };

const KISILI = new Set<string>(["izin", "avans", "puantaj", "kalem", "icra"]);
export const BELGE_HEDEFLERI: HedefTanimi[] = [
  ...ICE_TURLERI.map((t): HedefTanimi => {
    const kisi = KISILI.has(t.tur);
    return { kod: t.tur, ad: t.ad, aciklama: t.aciklama, yol: "ICE", kisi, alanlar: kisi ? [{ ...TC_ALANI }, SICIL, AD, ...t.alanlar.filter((a) => a.alan !== "tc")] : t.alanlar };
  }),
  ...DIS_HEDEFLER, OZLUK,
];
export function hedefTanimi(kod: BelgeHedef): HedefTanimi {
  const h = BELGE_HEDEFLERI.find((x) => x.kod === kod);
  if (!h) throw new Error(`Bilinmeyen hedef: ${kod}`);
  return h;
}

/* ---------------- Şablon ---------------- */
export type AlanKurali =
  /** Tabloda sütun: başlığıyla bulunur; başlığı boş sütun sırasıyla (0 = A) */
  | { yer: "sutun"; baslik: string; sutun: number }
  /** Formda etiketin yanındaki / altındaki değer; `sira`: etiket birden çok geçiyorsa kaçıncısı (1'den) */
  | { yer: "yan" | "alt"; etiket: string; sira?: number }
  | { yer: "sabit"; deger: string };
export interface BelgeSablonTanimi {
  hedef: BelgeHedef;
  bicim: "TABLO" | "FORM";
  /** Yalnız bu ada uyan dosyalarda kullanılır (`*` ve `?`); boşsa ad denetlenmez */
  dosyaDeseni: string | null;
  /** TABLO: yalnız bu Excel sayfası; boşsa başlıkların bulunduğu ilk sayfa */
  sayfa: string | null;
  /** FORM: belgeyi tanıtan, hepsi geçmesi gereken yazılar */
  tanima: string[];
  /** FORM: dosyada kaç kayıt var */
  kayit: "DOSYA" | "SAYFA";
  alanlar: Record<string, AlanKurali>;
}

/** Şablonun kaydedilmeden önceki eksikleri (boş = uygun). */
export function sablonEksikleri(t: BelgeSablonTanimi): string[] {
  const h = BELGE_HEDEFLERI.find((x) => x.kod === t.hedef), e: string[] = [];
  if (!h) return ["Hedef seçilmedi"];
  const adi = (alan: string) => h.alanlar.find((a) => a.alan === alan)?.ad;
  const kurallar = Object.entries(t.alanlar);
  for (const [alan, k] of kurallar) {
    const ad = adi(alan);
    if (!ad) { e.push(`Bu hedefte olmayan alan: ${alan}`); continue; }
    if (k.yer === "sabit") { if (!k.deger.trim()) e.push(`${ad}: sabit değer boş`); }
    else if (k.yer === "sutun") { if (t.bicim !== "TABLO") e.push(`${ad}: formda sütun seçilemez`); }
    else if (t.bicim !== "FORM") e.push(`${ad}: tabloda etiket seçilemez`);
    else if (sade(k.etiket).length < 2) e.push(`${ad}: etiket boş ya da çok kısa`);
  }
  if (!kurallar.some(([, k]) => k.yer !== "sabit")) e.push("Belgeden okunan hiçbir alan seçilmedi");
  for (const a of h.alanlar) if (a.zorunlu === true && !t.alanlar[a.alan]) e.push(`Zorunlu alan seçilmedi: ${a.ad}`);
  if (h.kisi && !t.alanlar.tc && !t.alanlar[SICIL_ALANI]) e.push("Kişiyi bulmak için TC kimlik no ya da sicil no gerekli");
  if (h.yol === "ICE") {
    const enAz = turTanimi(h.kod as IceTur).enAzBiri;
    if (enAz && !enAz.some((x) => t.alanlar[x])) e.push(`Şunlardan en az biri gerekli: ${enAz.map(adi).join(", ")}`);
  }
  // Dosyanın kendisi eklenir: birden çok kişinin yazdığı dosya hepsinin özlüğüne girmesin
  if (h.yol === "OZLUK" && (t.bicim !== "FORM" || t.kayit !== "DOSYA")) e.push("Özlük belgesi tek kişilik form olmalı (dosyada tek kayıt)");
  if (t.bicim === "FORM" && !t.tanima.some((x) => sade(x).length >= 4)) e.push("Belgeyi tanıtan en az bir yazı girin (ör. belgenin başlığı)");
  if (t.bicim === "TABLO" && kurallar.some(([, k]) => k.yer === "sutun") && !kurallar.some(([, k]) => k.yer === "sutun" && sade(k.baslik)) && !t.dosyaDeseni?.replace(/[*?\s]/g, "")) {
    e.push("Başlıksız tabloda dosya adı deseni gerekli (ör. mesai*.csv); yoksa belge tanınamaz");
  }
  return e;
}

/* ---------------- Yazıyı satırlara ve öbeklere ayırma ---------------- */
const birlestir = (l: BelgeKelime[]): Parca => {
  const g = l.map((k) => k.g).filter((x): x is number => x !== undefined);
  return { m: l.map((k) => k.m).join(" "), x0: l[0]!.x0, x1: Math.max(...l.map((k) => k.x1)), ...(g.length ? { g: Math.min(...g) } : {}) };
};
const bitisik = (a: BelgeKelime, b: BelgeKelime): boolean => b.x0 - a.x1 <= Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.9;
/** Sözcükleri satırlara toplar; aynı satırda harf boyuna yakın boşluk yeni öbek başlatır. */
export function satirlaraBol(kelimeler: readonly BelgeKelime[], sayfa = 0): BelgeSatiri[] {
  const gruplar: Array<{ y0: number; y1: number; l: BelgeKelime[] }> = [];
  for (const k of [...kelimeler].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const orta = (k.y0 + k.y1) / 2;
    const g = gruplar.slice(-3).find((s) => orta > s.y0 && orta < s.y1 && (s.y0 + s.y1) / 2 > k.y0 && (s.y0 + s.y1) / 2 < k.y1);
    // Satırın yüksekliği ilk sözcüğünden gelir: eğri taramada satırlar birbirine zincirlenmesin
    if (g) g.l.push(k); else gruplar.push({ y0: k.y0, y1: k.y1, l: [k] });
  }
  return gruplar.sort((a, b) => a.y0 - b.y0).map((g, i) => {
    const l = g.l.sort((a, b) => a.x0 - b.x0), parcalar: Parca[] = [];
    let bir: BelgeKelime[] = [];
    for (const k of l) {
      const son = bir.at(-1);
      if (son && !bitisik(son, k)) { parcalar.push(birlestir(bir)); bir = []; }
      bir.push(k);
    }
    if (bir.length) parcalar.push(birlestir(bir));
    return { sayfa, no: i + 1, parcalar, kelimeler: l };
  });
}
const SUTUN_EN = 100;
/** Belgenin tüm satırları (Excel hücreleri de öbek sayılır). */
export function belgeSatirlari(b: BelgeIcerigi): BelgeSatiri[] {
  return b.sayfalar.flatMap((s, i) => (s.tur === "METIN" ? satirlaraBol(s.kelimeler, i)
    : s.satirlar.map((r) => ({ sayfa: i, no: r.no, kelimeler: [], parcalar: r.h.flatMap((h, x): Parca[] => (h === null ? [] : [{ m: hucreMetni(h), ham: h, x0: x * SUTUN_EN, x1: x * SUTUN_EN + SUTUN_EN - 10 }])) }))));
}
export const hucreMetni = (h: IceHucre): string => (h === null ? "" : typeof h === "boolean" ? (h ? "Evet" : "Hayır") : String(h));

/* ---------------- Sonuç ---------------- */
export interface BelgeSatirSonucu { no: number; /** "Sayfa 2, satır 14" */ yer: string; h: IceHucre[]; /** Emin olunamayan alanlar: yazısı net değil, sütunu kesin değil ya da belgede başka değeri de var */ supheli: string[] }
export interface BelgeSonucu {
  /** Şablondaki alanlar; satırların sütun sırası */
  alanlar: string[];
  satirlar: BelgeSatirSonucu[];
  /** Tabloda olup alınmayan satırlar (toplam, dipnot) */
  atlanan: Array<{ yer: string; metin: string; neden: string }>;
  /** Doluysa şablon bu belgeye uymuyor */
  neden: string | null;
  ocr: boolean;
}
/** Bu güvenin altındaki OCR sözcüğü "gözle kontrol edin" uyarısı verir. */
export const OCR_GUVEN = 75;

/** Dosya adı deseni: `*` her şey, `?` tek karakter. */
export function adUyar(desen: string | null, ad: string): boolean {
  if (!desen?.trim()) return true;
  const kucuk = (s: string) => s.normalize("NFC").toLocaleLowerCase("tr");
  const d = [...kucuk(desen.trim())], a = [...kucuk(ad)];
  let i = 0, j = 0, yildiz = -1, iz = 0;
  while (j < a.length) {
    if (i < d.length && d[i] !== "*" && (d[i] === "?" || d[i] === a[j])) { i++; j++; }
    else if (d[i] === "*") { yildiz = i++; iz = j; }
    else if (yildiz >= 0) { i = yildiz + 1; j = ++iz; }
    else return false;
  }
  while (d[i] === "*") i++;
  return i === d.length;
}

export function sablonUygula(b: BelgeIcerigi, t: BelgeSablonTanimi, dosyaAdi: string): BelgeSonucu {
  const alanlar = Object.keys(t.alanlar), ocr = b.sayfalar.some((s) => s.tur === "METIN" && s.ocr === true);
  const uymuyor = (neden: string): BelgeSonucu => ({ alanlar, satirlar: [], atlanan: [], neden, ocr });
  if (!adUyar(t.dosyaDeseni, dosyaAdi)) return uymuyor(`Dosya adı «${t.dosyaDeseni}» desenine uymuyor`);
  const r = t.bicim === "TABLO" ? tabloUygula(b, t, alanlar) : formUygula(b, t, alanlar);
  if (typeof r === "string") return uymuyor(r);
  if (!r.satirlar.length) return uymuyor("Şablon tanındı ama altında alınacak satır yok");
  return { alanlar, ...r, neden: null, ocr };
}

/* ---------------- Tablo ---------------- */
type Uygulama = Pick<BelgeSonucu, "satirlar" | "atlanan">;
const TOPLAM = /^(genel |ara |alt )?toplam(i|lar|lari)?( |$)/;
const kisalt = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);
type SutunKurali = [string, Extract<AlanKurali, { yer: "sutun" }>];
const BASLIK_ARA = 200;
/** Atlanan sayfanın nedeni; ekran bunu ayrıca uyarı olarak gösterir. */
export const DIGER_SAYFA = "Aynı başlıklı başka sayfa; alınmadı";

function tabloUygula(b: BelgeIcerigi, t: BelgeSablonTanimi, alanlar: string[]): Uygulama | string {
  const kurallar = Object.entries(t.alanlar).filter((x): x is SutunKurali => x[1].yer === "sutun");
  const basliklar = [...new Set(kurallar.map(([, k]) => k.baslik).filter((x) => sade(x)))];
  let eksik = basliklar, bulunan: Uygulama | null = null;
  for (const s of b.sayfalar) {
    if (s.tur !== "TABLO" || (t.sayfa && sade(s.ad) !== sade(t.sayfa))) continue;
    if (!basliklar.length) return excelTablosu(s, 0, new Map(kurallar.map(([a, k]) => [a, k.sutun])), t, alanlar);
    for (let i = 0; i < Math.min(BASLIK_ARA, s.satirlar.length); i++) {
      const y = excelBasligi(s.satirlar[i]!.h, kurallar);
      if (y instanceof Map) {
        const x = excelTablosu(s, i + 1, y, t, alanlar);
        // İlk sayfa alınır; aynı başlıklı öbür sayfalar sessizce atlanmaz
        if (!bulunan) bulunan = x; else if (x.satirlar.length) bulunan.atlanan.unshift({ yer: s.ad, metin: `${x.satirlar.length} satır`, neden: DIGER_SAYFA });
        break;
      }
      if (y.length < eksik.length) eksik = y;
    }
  }
  if (bulunan) return bulunan;
  if (b.sayfalar.some((s) => s.tur === "METIN")) {
    if (!basliklar.length || basliklar.length < kurallar.length) return "Bu şablonda başlıksız sütun var; PDF ve resimde sütun başlığı gerekli";
    return metinTablosu(b, kurallar, t, alanlar);
  }
  if (t.sayfa && !b.sayfalar.some((s) => sade(s.ad) === sade(t.sayfa!))) return `«${t.sayfa}» sayfası dosyada yok`;
  return `Sütun başlığı bulunamadı: ${eksik.join(", ")}`;
}
/** Başlıkların sütunları ya da bu satırda bulunmayan başlıklar. */
function excelBasligi(h: IceHucre[], kurallar: SutunKurali[]): Map<string, number> | string[] {
  const s = h.map((x) => sade(hucreMetni(x))), yer = new Map<string, number>(), yok: string[] = [];
  for (const [alan, k] of kurallar) {
    const aranan = sade(k.baslik);
    if (!aranan) { yer.set(alan, k.sutun); continue; }
    const olan = s.flatMap((x, i) => (x === aranan ? [i] : []));
    // Aynı başlık iki sütunda varsa yalnız şablondaki yerindeyse güvenilir
    const i = olan.length === 1 ? olan[0]! : olan.includes(k.sutun) ? k.sutun : -1;
    if (i < 0) yok.push(k.baslik); else yer.set(alan, i);
  }
  return yok.length ? yok : yer;
}
const sabitler = (t: BelgeSablonTanimi, alanlar: string[]) => (oku: (alan: string) => IceHucre): IceHucre[] => alanlar.map((a) => { const k = t.alanlar[a]!; return k.yer === "sabit" ? k.deger : oku(a); });

function excelTablosu(s: Extract<BelgeSayfa, { tur: "TABLO" }>, bas: number, yer: Map<string, number>, t: BelgeSablonTanimi, alanlar: string[]): Uygulama {
  const r: Uygulama = { satirlar: [], atlanan: [] }, doldur = sabitler(t, alanlar);
  for (const x of s.satirlar.slice(bas)) {
    const deger = (a: string): IceHucre => { const h = x.h[yer.get(a)!] ?? null; return typeof h === "string" && !h.trim() ? null : h; };
    const yazi = `${s.ad}, satır ${x.no}`, metin = kisalt(x.h.filter((h) => h !== null).map(hucreMetni).join(" · "));
    if (![...yer.keys()].some((a) => deger(a) !== null)) r.atlanan.push({ yer: yazi, metin, neden: "Seçilen sütunlar boş" });
    else if (x.h.some((h) => typeof h === "string" && TOPLAM.test(sade(h)))) r.atlanan.push({ yer: yazi, metin, neden: "Toplam satırı" });
    else r.satirlar.push({ no: x.no, yer: yazi, h: doldur(deger), supheli: [] });
  }
  return r;
}

interface MetinSutunu { baslik: string; x0: number; x1: number }
/** Satırda şablon başlıklarını sözcük dizisi olarak arar; kalan öbekler başka sütunlardır. */
function metinBasligi(s: BelgeSatiri, basliklar: string[]): MetinSutunu[] | null {
  const kullanilan = new Set<number>(), l: MetinSutunu[] = [], k = s.kelimeler;
  for (const b of [...basliklar].sort((x, y) => sade(y).length - sade(x).length)) {
    const aranan = sade(b);
    let bulundu = 0;
    for (let i = 0; i < k.length; i++) {
      let m = "";
      for (let j = i; j < k.length && !kullanilan.has(j); j++) {
        m = sade(`${m} ${k[j]!.m}`);
        if (m === aranan) {
          // "Tutar" başlığı "Kalan Tutar" sütununa oturmasın: aynı öbekte başka sözcük varsa başlık bu değildir
          if ((i > 0 && bitisik(k[i - 1]!, k[i]!)) || (k[j + 1] && bitisik(k[j]!, k[j + 1]!))) break;
          bulundu++; if (bulundu === 1) { l.push({ baslik: b, x0: k[i]!.x0, x1: k[j]!.x1 }); for (let n = i; n <= j; n++) kullanilan.add(n); }
          break;
        }
        if (m.length >= aranan.length) break;
      }
    }
    if (bulundu !== 1) return null;                                   // yok ya da iki kez var: tahmin edilmez
  }
  const kalan = k.filter((_, i) => !kullanilan.has(i));
  for (const p of kalan.length ? satirlaraBol(kalan).flatMap((x) => x.parcalar) : []) {
    // Kalan öbek iki şablon başlığını aşıyorsa sütun değildir (üst başlık vb.)
    if (!l.some((x) => p.x0 < x.x0 && p.x1 > x.x1)) l.push({ baslik: "", x0: p.x0, x1: p.x1 });
  }
  return l.sort((a, z) => a.x0 - z.x0);
}
interface Serit { x0: number; x1: number; rakam: boolean; sutun: number; /** Başka hangi sütunlar olabilir (boş = kesin) */ belirsiz: number[] }
/**
 * Gövdedeki yazıların dikey şeritlerini başlıklara dağıtır. Başlığın altına düşen şerit o sütundur. Düşmeyen (sola yaslı başlık, sağa yaslı rakam)
 * yalnız aradaki boş başlık sayısı şerit sayısına eşitse sırayla verilir; değilse sütun `belirsiz`dir ve satır gözle kontrole kalır.
 * Belirsiz rakam şeridi, solundaki en yakın başlığa gösterilir (sola yaslı başlık altında sağa yaslı rakam); yazı, en yakın başlığa.
 */
function seritler(sutunlar: MetinSutunu[], govde: BelgeSatiri[]): Serit[] {
  const degen = (p: { x0: number; x1: number }) => sutunlar.flatMap((h, i) => (p.x0 < h.x1 - 1 && p.x1 > h.x0 + 1 ? [i] : []));
  const l: Array<{ x0: number; x1: number; rakam: boolean }> = [];
  // İki başlığı aşan öbek yapışmış iki hücredir: sözcük sözcük bakılır
  for (const p of govde.flatMap((s) => (s.parcalar.length < 2 || toplamMi(s) ? [] : s.parcalar.flatMap((x): Array<{ m: string; x0: number; x1: number }> => (degen(x).length > 1 ? s.kelimeler.filter((k) => k.x0 >= x.x0 && k.x1 <= x.x1) : [x])))).sort((a, b) => a.x0 - b.x0)) {
    const son = l.at(-1);
    const rakam = /^[\d.,:%₺\s-]+(tl)?$/i.test(p.m);
    if (son && p.x0 < son.x1) { son.x1 = Math.max(son.x1, p.x1); son.rakam &&= rakam; } else l.push({ x0: p.x0, x1: p.x1, rakam });
  }
  const yakin = (p: { x0: number; x1: number; rakam: boolean }, adaylar: number[]) => {
    const sol = p.rakam ? adaylar.filter((i) => sutunlar[i]!.x0 <= p.x0).at(-1) : undefined;
    if (sol !== undefined) return sol;
    const uzak = (i: number) => Math.max(sutunlar[i]!.x0 - p.x1, p.x0 - sutunlar[i]!.x1); return adaylar.reduce((a, b) => (uzak(b) < uzak(a) ? b : a));
  };
  const r = l.map((p): Serit => { const d = degen(p); return { ...p, sutun: d.length === 1 ? d[0]! : -1, belirsiz: d.length > 1 ? d : [] }; });
  for (let i = 0; i < r.length; i++) {
    if (r[i]!.sutun >= 0) continue;
    let son = i; while (son + 1 < r.length && r[son + 1]!.sutun < 0) son++;
    const once = i ? r[i - 1]!.sutun : -1, sonra = son + 1 < r.length ? r[son + 1]!.sutun : sutunlar.length;
    const bos = sutunlar.map((_, x) => x).filter((x) => x > once && x < sonra), grup = r.slice(i, son + 1), kesin = grup.length === bos.length && !grup.some((x) => x.belirsiz.length);
    const komsu = [once, sonra].filter((x) => x >= 0 && x < sutunlar.length), aday = bos.length ? bos : komsu.length ? komsu : [0];
    grup.forEach((x, n) => { if (kesin) x.sutun = bos[n]!; else { x.belirsiz = [...new Set([...x.belirsiz, ...aday])]; x.sutun = yakin(x, x.belirsiz); } });
    i = son;
  }
  return r;
}
const toplamMi = (s: BelgeSatiri): boolean => s.parcalar.some((p) => TOPLAM.test(sade(p.m)));
function metinTablosu(b: BelgeIcerigi, kurallar: SutunKurali[], t: BelgeSablonTanimi, alanlar: string[]): Uygulama | string {
  const basliklar = [...new Set(kurallar.map(([, k]) => k.baslik))], r: Uygulama = { satirlar: [], atlanan: [] }, doldur = sabitler(t, alanlar);
  let sutunlar: MetinSutunu[] | null = null, sira = 0;
  const bolumOku = (ad: string, kendi: MetinSutunu[], govde: BelgeSatiri[]) => {
    const serit = seritler(kendi, govde), sutunu = (alan: string) => { const kr = t.alanlar[alan]!; return kr.yer === "sutun" ? kendi.findIndex((y) => y.baslik === kr.baslik) : -1; };
    for (const x of govde) {
      const hucre: BelgeKelime[][] = kendi.map(() => []), belirsiz = new Set<number>();
      for (const k of x.kelimeler) {
        const o = (k.x0 + k.x1) / 2, y = serit.find((v) => o >= v.x0 && o <= v.x1);
        if (y) { hucre[y.sutun]!.push(k); y.belirsiz.forEach((n) => belirsiz.add(n)); }
      }
      const parca = (alan: string): Parca | null => { const l = hucre[sutunu(alan)]; return l?.length ? birlestir(l) : null; };
      const yer = `${ad}, satır ${x.no}`, metin = kisalt(x.parcalar.map((p) => p.m).join(" · ")), dolu = kurallar.filter(([a]) => parca(a));
      if (toplamMi(x)) r.atlanan.push({ yer, metin, neden: "Toplam satırı" });
      else if (dolu.length < Math.min(2, kurallar.length)) r.atlanan.push({ yer, metin, neden: "Tablo satırı değil" });
      else r.satirlar.push({ no: ++sira, yer, h: doldur((a) => parca(a)?.m ?? null), supheli: kurallar.filter(([a]) => belirsiz.has(sutunu(a)) || (parca(a)?.g ?? 100) < OCR_GUVEN).map(([a]) => a) });
    }
  };
  for (const [i, s] of b.sayfalar.entries()) {
    if (s.tur !== "METIN") continue;
    // Her başlık satırı yeni bölüm açar: aynı sayfadaki ikinci tablonun sütun sırası farklı olabilir
    let govde: BelgeSatiri[] = [];
    for (const x of satirlaraBol(s.kelimeler, i)) {
      const y = metinBasligi(x, basliklar);
      if (!y) { if (sutunlar) govde.push(x); continue; }
      if (sutunlar && govde.length) bolumOku(s.ad, sutunlar, govde);
      sutunlar = y; govde = [];
    }
    if (sutunlar && govde.length) bolumOku(s.ad, sutunlar, govde);
  }
  return sutunlar ? r : `Sütun başlıkları tek satırda bulunamadı: ${basliklar.join(", ")}`;
}

/* ---------------- Form ---------------- */
const KATLA: Record<string, string> = { ı: "i", İ: "i", ş: "s", Ş: "s", ğ: "g", Ğ: "g", ü: "u", Ü: "u", ö: "o", Ö: "o", ç: "c", Ç: "c", â: "a", Â: "a", î: "i", Î: "i", û: "u", Û: "u" };
/** Uzunluğu değişmeyen ASCII indirgeme (konumlar korunur). */
const katla = (s: string): string => [...s].map((c) => { const x = KATLA[c] ?? c.toLowerCase(); return x.length === c.length ? x : c; }).join("");
const etiketKalibi = (etiket: string): RegExp => new RegExp(`(?<![a-z0-9])${sade(etiket).split(" ").join("[^a-z0-9]+")}(?![a-z0-9])`, "g");
const AY = "ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik";
/** Binlik ayracı nokta ya da boşluk olabilir: "12.500,00", "12 500,00" */
const RAKAM = /-?(?:\d{1,3}(?:\s\d{3})+(?!\d)(?:,\d+)?|\d[\d.,]*)/;
/** Etiketin yanındaki yazıda aranan biçim (katlanmış metinde); bulunursa boşlukları temizlenir. */
const BICIM: Partial<Record<AlanTipi, RegExp>> = {
  tc: /(?<!\d)\d(?: ?\d){10}(?!\d)/, tarih: /(?<!\d)(?:\d{1,2} ?[./-] ?\d{1,2} ?[./-] ?\d{4}|\d{4}-\d{2}-\d{2})(?!\d)/,
  donem: new RegExp(`(?<!\\d)(?:\\d{1,2} ?[./-] ?\\d{4}|\\d{4}-\\d{2}|(?:${AY}) \\d{4})(?!\\d)`),
  tutar: RAKAM, sayi: RAKAM, tamsayi: RAKAM, oran: /%? ?\d[\d.,]*(?: ?\/ ?\d+)?/, saat: /\d{1,3}:\d{2}|\d[\d.,]*/, iban: /tr(?: ?\d){24}(?!\d)/,
};
const SAYISAL = new Set<AlanTipi>(["tutar", "sayi", "tamsayi", "oran", "saat"]);
/** Sayının dışında başka rakam ya da eksi işareti kalıyorsa değer tek başına okunmuş sayılmaz ("5000,00-", "4 saat 30 dk"). */
const artikVar = (once: string, sonra: string): boolean => /\d/.test(once + sonra) || /[-–−(]\s*$/.test(once) || /^\s*(?:tl|₺)?\s*[-–−]\s*(?:tl|₺)?\s*$/.test(sonra);

interface Etiket { satir: number; parca: number; bas: number; son: number }
function etiketBul(satirlar: BelgeSatiri[], etiket: string): Etiket[] {
  const l: Etiket[] = [], kalip = etiketKalibi(etiket);
  satirlar.forEach((s, i) => {
    // Etiket iki öbeğe bölünmüş olabilir ("TC Kimlik" "No"): satır sekmeyle birleştirilip aranır
    const metin = s.parcalar.map((p) => katla(p.m)).join("\t");
    for (const e of metin.matchAll(kalip)) {
      const son = e.index + e[0].length;
      let p = 0, bas = 0; while (p < s.parcalar.length - 1 && bas + s.parcalar[p]!.m.length < son) { bas += s.parcalar[p]!.m.length + 1; p++; }
      l.push({ satir: i, parca: p, bas: Math.max(0, e.index - bas), son: son - bas });
    }
  });
  return l;
}
function formUygula(b: BelgeIcerigi, t: BelgeSablonTanimi, alanlar: string[]): Uygulama | string {
  const hedef = hedefTanimi(t.hedef), hepsi = belgeSatirlari(b);
  for (const x of t.tanima) if (sade(x) && !etiketBul(hepsi, x).length) return `Belgede «${x}» yazısı yok`;
  const gruplar = t.kayit === "SAYFA" ? b.sayfalar.map((s, i) => ({ ad: s.ad, satirlar: hepsi.filter((x) => x.sayfa === i) })) : [{ ad: "Belge", satirlar: hepsi }];
  const r: Uygulama = { satirlar: [], atlanan: [] };
  // Zorunlu alanların ve kişiyi bulduran alanların etiketi belgede olmalı; öbürleri boş kalabilir
  const sart = alanlar.filter((a) => t.alanlar[a]!.yer !== "sabit" && (a === "tc" || a === SICIL_ALANI || hedef.alanlar.find((x) => x.alan === a)?.zorunlu === true));
  const tumEtiketler = Object.values(t.alanlar).flatMap((k) => (k.yer === "yan" || k.yer === "alt" ? [k.etiket] : []));
  let ilkEksik: string | null = null, sira = 0;
  for (const g of gruplar) {
    const deger = new Map<string, Parca | null>(), baska = new Set<string>();
    let eksik: string | null = null, cok: string | null = null;
    for (const a of alanlar) {
      const k = t.alanlar[a]!;
      if (k.yer !== "yan" && k.yer !== "alt") continue;
      const yerler = etiketBul(g.satirlar, k.etiket), e = yerler[(k.sira ?? 1) - 1], tip = hedef.alanlar.find((x) => x.alan === a)?.tip ?? "metin";
      if (!e) { if (sart.includes(a)) eksik ??= k.etiket; deger.set(a, null); continue; }
      deger.set(a, degerAl(g.satirlar, e, k.yer, tip, tumEtiketler));
      // Aynı etiket başka yerde başka değer taşıyorsa belgede ikinci bir kişi ya da kayıt vardır
      if (k.sira === undefined && yerler.length > 1 && (tip !== "metin" || sart.includes(a))) {
        const ilk = sade(deger.get(a)?.m ?? "");
        if (yerler.slice(1).some((y) => { const d = sade(degerAl(g.satirlar, y, k.yer, tip, tumEtiketler)?.m ?? ""); return /\d/.test(d) && d !== ilk; })) { if (a === "tc" || a === SICIL_ALANI) cok = k.etiket; else baska.add(a); }
      }
    }
    if (hedef.kisi && gecenTcler(g.satirlar).size > 1) { if (hedef.yol === "OZLUK") cok ??= "TC kimlik no"; else for (const a of ["tc", SICIL_ALANI]) if (alanlar.includes(a)) baska.add(a); }
    if (cok) { const neden = `Birden çok kişi var («${cok}» farklı değerlerle geçiyor)`; if (gruplar.length === 1) return neden; r.atlanan.push({ yer: g.ad, metin: "", neden }); continue; }
    if (eksik) { ilkEksik ??= eksik; if (gruplar.length > 1) r.atlanan.push({ yer: g.ad, metin: "", neden: `«${eksik}» yazısı yok` }); continue; }
    r.satirlar.push({ no: ++sira, yer: g.ad, h: sabitler(t, alanlar)((a) => { const p = deger.get(a); return p ? p.ham ?? p.m : null; }),
      supheli: alanlar.filter((a) => baska.has(a) || (deger.get(a)?.g ?? 100) < OCR_GUVEN) });
  }
  return r.satirlar.length ? r : ilkEksik ? `Belgede «${ilkEksik}» yazısı yok` : (r.atlanan[0]?.neden ?? "Kayıt bulunamadı");
}
/** Belgede geçen, kontrol hanesi tutan TC kimlik numaraları. */
const gecenTcler = (satirlar: BelgeSatiri[]): Set<string> => new Set(satirlar.flatMap((s) => s.parcalar.flatMap((p) => (p.m.match(/(?<!\d)\d(?: ?\d){10}(?!\d)/g) ?? []).map((x) => x.replace(/ /g, "")).filter(tcKontrol))));
/** Etiketin yanındaki ya da altındaki değer; başka bir etiketin başladığı yerde biter. */
function degerAl(satirlar: BelgeSatiri[], e: Etiket, yer: "yan" | "alt", tip: AlanTipi, etiketler: string[]): Parca | null {
  const s = satirlar[e.satir]!, kesik = (p: Parca, m: string): Parca => ({ ...p, m, ham: undefined });
  let adaylar: Parca[];
  if (yer === "yan") {
    const p = s.parcalar[e.parca]!, kalan = p.m.slice(e.son);
    adaylar = [...(kalan ? [kesik(p, kalan)] : []), ...s.parcalar.slice(e.parca + 1)];
  } else {
    const p = s.parcalar[e.parca]!, birim = (p.x1 - p.x0) / Math.max(1, p.m.length), x0 = p.x0 + birim * e.bas, x1 = p.x0 + birim * e.son;
    const alt = satirlar.slice(e.satir + 1, e.satir + 4).find((x) => x.sayfa === s.sayfa && x.parcalar.some((y) => y.x0 < x1 && y.x1 > x0));
    adaylar = alt?.parcalar.filter((y) => y.x0 < x1 && y.x1 > x0) ?? [];
  }
  const kalip = BICIM[tip];
  let ilk: Parca | null = null;
  for (const a of adaylar) {
    let m = a.m, bitti = false;
    for (const x of etiketler) { const i = katla(m).search(etiketKalibi(x)); if (i >= 0) { m = m.slice(0, i); bitti = true; } }
    const temiz = m.replace(/^[\s:;=_]+/, "").replace(/^[.–-]+\s*(?!\s*\d)/, "").replace(/[\s:;_]+$/, "");
    if (temiz) {
      const p: Parca = temiz === a.m ? a : kesik(a, temiz);
      if (!kalip || (p.ham !== undefined && typeof p.ham !== "string")) return p;
      const u = kalip.exec(katla(temiz));
      if (u && SAYISAL.has(tip) && artikVar(katla(temiz).slice(0, u.index), katla(temiz).slice(u.index + u[0].length))) return p;   // kırpılmadan gider, denetimde hata olarak görünür
      if (u) return kesik(p, tip === "donem" && /[a-z]/.test(u[0]) ? temiz.slice(u.index, u.index + u[0].length) : temiz.slice(u.index, u.index + u[0].length).replace(/\s/g, "").replace(/[.,]+$/, ""));
      ilk ??= p;                                                       // biçimi tutmayan yazı denetimde hata olarak görünsün
    }
    if (bitti) break;
  }
  return ilk;
}

/* ---------------- Şablon seçimi ---------------- */
export interface AdaySablon { id: number; ad: string; tanim: BelgeSablonTanimi }
export type SablonSecimi = { sablon: AdaySablon; sonuc: BelgeSonucu } | { neden: string };
/** Belgeye uyan TEK şablon. Hiçbiri uymuyorsa ya da birden çoğu uyuyorsa seçim yapılmaz (belge "elle bak" listesine gider). */
export function sablonSec(b: BelgeIcerigi, adaylar: readonly AdaySablon[], dosyaAdi: string): SablonSecimi {
  const uyan = adaylar.map((sablon) => ({ sablon, sonuc: sablonUygula(b, sablon.tanim, dosyaAdi) })).filter((x) => x.sonuc.neden === null);
  if (uyan.length === 1) return uyan[0]!;
  return { neden: uyan.length ? `Birden çok şablona uyuyor: ${uyan.map((x) => x.sablon.ad).join(", ")}` : adaylar.length ? "Hiçbir şablona uymuyor" : "Henüz şablon tanımlanmamış" };
}

/* ---------------- Ekran sözleşmesi (`belgeoku:*`) ---------------- */
export type BelgeDurumu = "HAZIR" | "ELLE_BAK" | "OKUNAMADI" | "TAMAM" | "YOKSAYILDI";
export interface GelenBelge {
  id: number; dosyaAdi: string; boyut: number; kaynak: string | null; firmaId: number | null; durum: BelgeDurumu; neden: string | null; ocr: boolean;
  sablonId: number | null; sablon: string | null; hedef: BelgeHedef | null; satirSayisi: number; sonuc: string | null;
  olusturma: string; islemKullanici: string | null; islemZaman: string | null;
}
export interface BelgeDetayi extends GelenBelge {
  /** Şablon tanımlarken gösterilen içerik (uzun sayfalar kısaltılır) */
  sayfalar: Array<{ ad: string; tur: "TABLO" | "METIN"; ocr: boolean; toplam: number; satirlar: Array<{ no: number; p: Array<{ m: string; x0: number; x1: number; sutun?: number; g?: number }> }> }>;
  /** Aynı dosya daha önce aktarılmışsa ne zaman */
  oncekiAktarim: string | null;
}
export interface BelgeSablonu { id: number; ad: string; tanim: BelgeSablonTanimi; aktif: boolean; olusturan: string; guncelleme: string }
export interface BelgeDenetimSatiri {
  id: number; yer: string; durum: "YENİ" | "YENİDEN İŞE GİRİŞ" | "GÜNCELLE" | "AYNI" | "HATA"; tc: string; kisi: string; /** DIS ve OZLUK: bulunan kişinin kişi kartı */ kisiId?: number; firma?: string; firmaAdaylari?: Array<{ id: number; kod: string }>;
  ozet: string; degerler: Record<string, string>; hatalar: string[]; uyarilar: string[];
  /** Varsayılan olarak işaretlenmez: yazısı net okunamadı ya da ad tutmuyor */
  kontrol: boolean;
}
export interface BelgeDenetimi { satirlar: BelgeDenetimSatiri[]; alanlar: Array<{ alan: string; ad: string }>; genelHatalar: string[]; atlanan: BelgeSonucu["atlanan"]; ocr: boolean; yol: HedefTanimi["yol"]; /** Gösterilen sonucun parmak izi: onayda geri verilir, belge ya da şablon arada değiştiyse onay reddedilir */ iz: string }
export interface BelgeOnaySecenegi { guncelle?: boolean; adlaEslestir?: boolean; satirFirma?: Record<number, number> }
export interface BelgeOnaySonucu {
  mesaj: string;
  /** Yalnız DIS hedefte: modülün ekranına verilecek dosya */
  dosya?: { modul: string; dosyaAdi: string; veri: string; /** Yalnız bu firmanın kişileri (firma bölümlü ekranlar için) */ firmaId?: number };
}
