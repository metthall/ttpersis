/**
 * Prim hesabı (saf; veritabanı ve ekrandan bağımsız). Kurallar: "Prim Modülü: kodlama şartnamesi" ve kural taslağı.
 * Para tam sayı kuruş, oran/çarpan ondalık metin; hiçbir oran koda gömülmez, hepsi ay bazında `PrimParametre`den gelir.
 * Yuvarlama (Excel'deki gibi): mağaza yüzdesi ve belge ortalaması 2 basamak AŞAĞI, kişisel yüzde 2 basamak yarım yukarı, bölge yüzdesi
 * yuvarlanmaz, bölge belge ortalaması 2 basamak yarım yukarı; her prim satırı tam TL'ye yarım yukarı. Sonuç NET'tir; brütleştirme bordro motorunun işidir.
 */
import { D, Decimal, SIFIR } from "./yuvarlama.js";

/** Basamak seçimi: değere eşit veya ondan küçük en büyük eşik (tablo artan sıralı, ilk eşik 0). */
export interface PrimBasamagi { esik: string; satis: string; valmenti: string; mudur: string; kasaKurus: number; kasaSatisKurus: number }
export interface PrimParametre {
  basamaklar: PrimBasamagi[];
  /** Kişisel kotası olmayan özel mağazalar: çarpan mağaza yüzdesinden. Birden çok tablo olabilir; mağaza hangisini kullandığını seçer. */
  kotasiz: { ad: string; basamaklar: { esik: string; carpan: string }[] }[];
  belge: { esik: string; kurus: number }[];
  bolge: { esik: string; carpan: string }[];
  /** Bölgedeki mağaza sayısına göre (enAz artan). */
  bolgeMagaza: { enAz: number; farkKurus: number; sepetSabitKurus: number }[];
  magazaEsik: string;
  rotasyonYuzde: string;
  cadirYuzde: string;
  onlineUrunKurus: number;
  onlineKusurluKurus: number;
  sepetEsik: string;
  sepetMagazaKurus: number;
  sayimUstKurus: number;
}

const KOTASIZ = { ad: "Tablo 1", basamaklar: [["0", "0"], ["0.8", "1.5"], ["0.9", "2"], ["1", "2.5"], ["1.1", "3"]].map(([esik, carpan]) => ({ esik: esik!, carpan: carpan! })) };
/** Başlangıç değerleri: Ağustos – Kasım 2026 prim tabloları (kural taslağı). */
export const PRIM_BASLANGIC: PrimParametre = {
  basamaklar: ([
    ["0", "0", "0.5", "0", 0, 0], ["0.8", "0.5", "1.5", "0.4", 4000, 750], ["0.85", "0.5", "1.5", "0.4", 4500, 1000], ["0.9", "1", "2", "0.6", 5000, 1250],
    ["0.95", "1.25", "2", "0.6", 6000, 1500], ["1", "2", "2.5", "1", 7500, 2000], ["1.05", "2.25", "2.5", "1", 8500, 2500], ["1.1", "2.5", "3", "1.5", 9500, 2750],
    ["1.15", "2.75", "3", "1.5", 10500, 3000], ["1.2", "3", "3.5", "1.75", 11500, 3250], ["1.25", "3.25", "3.5", "1.75", 12500, 3500], ["1.3", "3.5", "3.75", "1.75", 13500, 3750],
  ] as const).map(([esik, satis, valmenti, mudur, k, ks]) => ({ esik, satis, valmenti, mudur, kasaKurus: k * 100, kasaSatisKurus: ks * 100 })),
  kotasiz: [KOTASIZ, { ...KOTASIZ, ad: "Tablo 2", basamaklar: [...KOTASIZ.basamaklar, { esik: "1.2", carpan: "3.5" }] }],
  belge: [{ esik: "0", kurus: 0 }, { esik: "1.8", kurus: 5000_00 }, { esik: "2", kurus: 10000_00 }, { esik: "2.3", kurus: 15000_00 }],
  bolge: [["0", "0"], ["0.8", "0.3"], ["0.85", "0.5"], ["0.9", "0.6"], ["0.95", "0.8"], ["1", "1"], ["1.05", "1.25"], ["1.1", "1.5"]].map(([esik, carpan]) => ({ esik: esik!, carpan: carpan! })),
  bolgeMagaza: [[0, 4000, 2000], [6, 6000, 3000], [9, 8000, 3000], [12, 10000, 5000], [14, 15000, 5000], [17, 15000, 7000], [19, 15000, 10000]]
    .map(([enAz, f, s]) => ({ enAz: enAz!, farkKurus: f! * 100, sepetSabitKurus: s! * 100 })),
  magazaEsik: "0.8", rotasyonYuzde: "1", cadirYuzde: "2", onlineUrunKurus: 20_00, onlineKusurluKurus: 100_00, sepetEsik: "1.8", sepetMagazaKurus: 1000_00, sayimUstKurus: 500_00,
};

export type PrimMagazaTuru = "NORMAL" | "VALMENTI" | "KOTASIZ" | "CADIR";
export type PrimGorevi = "SATIS" | "MUDUR" | "KASA" | "DEPO" | "BOLGE" | "DIGER";
export interface PrimMagaza { id: number; ad: string; bolge: string | null; tur: PrimMagazaTuru; ciroKurus: number; kotaKurus: number; urunAdedi: number | null; faturaAdedi: number | null; belgeOrt?: string | null; /** Kotasız mağazada kullanılan tablo sırası */ kotasizTablo?: number; /** Elle verilen mağaza yüzdesi (1 = %100); kişi primlerinde kullanılır, bölge hesabına yansımaz */ elleYuzde?: string | null }
/** `elleYuzde`: yalnız bu satırın elle verilen yüzdesi; `sat` hücresinin önüne geçer. */
export interface PrimSatis { magazaId: number; netKurus: number; kotaKurus: number; elleYuzde?: string }
/** Ayda birden çok görev/mağaza varsa her biri ayrı satır; prim günü o satırın günüdür. `primYuzdesi`: kök primin alınacak yüzdesi (varsayılan 100). */
export interface PrimGorevSatiri { gorev: PrimGorevi; magazaId: number | null; bolge?: string | null; ucretKurus: number; primGunu: number; primYuzdesi?: number; /** Yalnız bu müdürlük satırının elle verilen çarpanı; `mud` hücresinin önüne geçer */ elleCarpan?: string }
export type PrimHucresi = "sat" | "mud" | "bol" | "kas" | "bel" | "onl" | "kam" | "ek" | "say";
/** Elle verilen değerler: sat/mud/bol çarpan metni, diğerleri kuruş metni. */
export type PrimElle = Partial<Record<PrimHucresi, string>>;
export interface PrimKisi {
  personelId: number;
  gorevler: PrimGorevSatiri[];
  satislar: PrimSatis[];
  onlineUrun: number;
  onlineKusurlu: number;
  /** Dosya adet değil tutar veriyorsa (aylık dosyanın Online sayfası). */
  onlineTutarKurus?: number;
  /** Bordrodan ödenen kampanya primi (Multinet'ten ödenen buraya girmez). */
  kampanyaKurus: number;
  sayimBorcKurus: number;
  /** Bu ay bu kişiden kesinti yapılacak mı (ay seçimi + kişi istisnası çözülmüş). */
  sayimKes: boolean;
  elle?: PrimElle;
  /** Mağaza yüzdesinin yalnız bu kişi için elle verilen değeri (mağaza kimliği → 1 = %100). */
  elleMagazaYuzde?: Record<number, string>;
}
export type PrimTuru = "SATIS" | "VALMENTI" | "KOTASIZ" | "ROTASYON" | "KENDI" | "CADIR" | "MUDUR" | "KASA_DEPO" | "BELGE" | "ONLINE" | "BOLGE" | "BOLGE_MAGAZA" | "BOLGE_SEPET" | "KAMPANYA" | "EK";
export interface PrimSatiri { tur: PrimTuru; magazaId: number | null; matrahKurus: number; carpan: string | null; /** Bu satırın elle çarpanı kaldırılırsa geçerli olacak değer */ kuralCarpan: string | null; yuzde: string | null; /** Hiçbir elle değer olmasaydı (mağaza yüzdesi dahil) çıkacak tutar */ kuralKurus: number; kurus: number; aciklama: string }
/** `coklu`: kişinin bu hücreye giren birden çok satırı var; değer satır bazında değiştirilir (elleYuzde / elleCarpan). */
export interface PrimHucreDegeri { kural: string; deger: string; elle: boolean; coklu?: boolean }
export interface PrimSonucu { satirlar: PrimSatiri[]; hucreler: Partial<Record<PrimHucresi, PrimHucreDegeri>>; kuralToplamKurus: number; toplamKurus: number; sayimKurus: number; netKurus: number; /** Kişinin mağaza bazında kotası */ kotalar: { magazaId: number; kotaKurus: number }[]; uyarilar: string[] }

const YUZ = new Decimal(100);
/** Kuruş tutarı tam TL'ye yarım yukarı yuvarlar. */
const tamTl = (kurus: Decimal): number => kurus.div(YUZ).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(YUZ).toNumber();
export function basamak<T extends { esik: string }>(tablo: readonly T[], deger: Decimal): T {
  let s = tablo[0]!;
  for (const t of tablo) if (deger.gte(D(t.esik))) s = t;
  return s;
}
const kotasizTablo = (p: PrimParametre, m: PrimMagaza) => (p.kotasiz[m.kotasizTablo ?? 0] ?? p.kotasiz[0]!).basamaklar;
export const magazaYuzdesi = (m: Pick<PrimMagaza, "ciroKurus" | "kotaKurus">): Decimal => (m.kotaKurus > 0 ? D(m.ciroKurus).div(m.kotaKurus).toDecimalPlaces(2, Decimal.ROUND_DOWN) : SIFIR);
/** Kişi primlerinde kullanılan mağaza yüzdesi: elle verilmişse o. */
export const gecerliMagazaYuzdesi = (m: PrimMagaza): Decimal => (m.elleYuzde != null ? D(m.elleYuzde) : magazaYuzdesi(m));
export const kisiselYuzde = (netKurus: number, kotaKurus: number): Decimal => (kotaKurus > 0 ? D(netKurus).div(kotaKurus).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : SIFIR);
/** Belge ortalaması: ürün ÷ fatura (ya da dosyadan gelen hazır ortalama), 2 basamak aşağı. Veri yoksa null. */
export function belgeOrtalamasi(m: Pick<PrimMagaza, "urunAdedi" | "faturaAdedi" | "belgeOrt">): Decimal | null {
  if (m.urunAdedi != null && m.faturaAdedi) return D(m.urunAdedi).div(m.faturaAdedi).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  return m.belgeOrt ? D(m.belgeOrt).toDecimalPlaces(2, Decimal.ROUND_DOWN) : null;
}

const sayiyaGore = (tablo: PrimParametre["bolgeMagaza"], n: number) => { let s = tablo[0]!; for (const t of tablo) if (n >= t.enAz) s = t; return s; };

export interface BolgeOzeti { magazaSayisi: number; ciroKurus: number; kotaKurus: number; yuzde: Decimal; carpan: string; farkKurus: number; sepetMagaza: number; belgeOrt: Decimal; sepetKurus: number }
/** Bölgeye bağlı BÜTÜN noktalar sayılır (kotası olmayan yeni, kapanan, geçici noktalar dahil; kotaları 0 eklenir). Bölge belge ortalaması = mağaza ortalamalarının ortalaması, 2 basamak yarım yukarı. Elle verilen mağaza yüzdesi bölgeyi etkilemez. */
export function bolgeOzeti(p: PrimParametre, bolge: string, magazalar: Iterable<PrimMagaza>): BolgeOzeti {
  const l = [...magazalar].filter((m) => m.bolge === bolge);
  const ciroKurus = l.reduce((t, m) => t + m.ciroKurus, 0), kotaKurus = l.reduce((t, m) => t + m.kotaKurus, 0);
  const yuzde = kotaKurus > 0 ? D(ciroKurus).div(kotaKurus) : SIFIR;
  const ortalar = l.map(belgeOrtalamasi).filter((o): o is Decimal => o !== null);
  const belgeOrt = ortalar.length ? ortalar.reduce((t, o) => t.plus(o), SIFIR).div(ortalar.length).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : SIFIR;
  const sepetMagaza = ortalar.filter((o) => o.gte(D(p.sepetEsik))).length;
  const ek = sayiyaGore(p.bolgeMagaza, l.length);
  return {
    magazaSayisi: l.length, ciroKurus, kotaKurus, yuzde, carpan: basamak(p.bolge, yuzde).carpan, farkKurus: l.length ? ek.farkKurus : 0, sepetMagaza, belgeOrt,
    sepetKurus: sepetMagaza * p.sepetMagazaKurus + (ortalar.length && belgeOrt.gte(D(p.sepetEsik)) ? sayiyaGore(p.bolgeMagaza, ortalar.length).sepetSabitKurus : 0),
  };
}

const yz = (d: Decimal): string => `%${d.times(100).toDecimalPlaces(0, Decimal.ROUND_DOWN)}`;

export function primHesapla(p: PrimParametre, magazalar: ReadonlyMap<number, PrimMagaza>, k: PrimKisi): PrimSonucu {
  const satirlar: PrimSatiri[] = [], uyarilar: string[] = [];
  const hucreler: PrimSonucu["hucreler"] = {};
  const elle = k.elle ?? {};
  /**
   * Hücrenin geçerli değeri: satıra özel değer > hücreye elle yazılan > kural. Birden çok satır aynı hücreyi paylaşıyorsa hücrede ilk satırınki
   * gösterilir ve `coklu` işaretlenir.
   */
  const hucre = (h: PrimHucresi, kural: string, satirOzel?: string): string => {
    const v = satirOzel ?? elle[h], d = v ?? kural;
    if (hucreler[h]) hucreler[h].coklu = true;
    else hucreler[h] = { kural, deger: d, elle: v !== undefined };
    return d;
  };
  const ekle = (tur: PrimTuru, magazaId: number | null, matrahKurus: number, carpan: string | null, yuzde: Decimal | null, kuralKurus: number, kurus: number, aciklama: string, kuralCarpan = carpan) =>
    satirlar.push({ tur, magazaId, matrahKurus, carpan, kuralCarpan, yuzde: yuzde?.toString() ?? null, kuralKurus, kurus, aciklama });
  const kadro = new Set(k.gorevler.map((g) => g.magazaId).filter((m): m is number => m !== null));
  const kotali = k.satislar.some((s) => s.kotaKurus > 0);
  const carpanli = (matrah: number, carpan: string) => tamTl(D(matrah).times(D(carpan)).div(YUZ));

  /** Mağaza yüzdesi: `my` geçerli (kişi > mağaza > hesaplanan), `asil` hiçbir elle değer yokken. */
  const yuzdeler = (m: PrimMagaza | undefined) => {
    if (!m) return { my: SIFIR, asil: SIFIR };
    const e = k.elleMagazaYuzde?.[m.id];
    return { my: e !== undefined ? D(e) : gecerliMagazaYuzdesi(m), asil: magazaYuzdesi(m) };
  };

  for (const s of k.satislar) {
    const m = magazalar.get(s.magazaId);
    if (!m) { uyarilar.push("Satışın mağazası bu ayın mağaza listesinde yok"); continue; }
    const kendi = kadro.has(m.id);
    const net = !kendi && s.netKurus < 0 ? 0 : s.netKurus;                 // başka mağazaya gelen iade primi azaltmaz
    /** Kota aranmayan sabit yüzdeli satır. */
    const sabit = (tur: PrimTuru, kural: string, metin: string) => {
      const c = s.elleYuzde ?? kural, ciro = Math.max(net, 0), tutar = carpanli(ciro, c), k0 = carpanli(ciro, kural);
      if (tutar || k0 || s.elleYuzde !== undefined) ekle(tur, m.id, net, c, null, k0, tutar, `${m.ad}: ${metin} × %${c}`, kural);
    };
    if (m.tur === "CADIR") { sabit("CADIR", p.cadirYuzde, "ciro"); continue; }
    if (s.kotaKurus > 0 || (kendi && m.tur === "KOTASIZ")) {
      const kisisel = kisiselYuzde(net, s.kotaKurus), { my, asil } = yuzdeler(m);
      let tur: PrimTuru = "SATIS", yuzde = kisisel, kuralBul: (mag: Decimal) => string;
      if (m.tur === "KOTASIZ" && !(s.kotaKurus > 0)) { tur = "KOTASIZ"; yuzde = my; kuralBul = (mag) => basamak(kotasizTablo(p, m), mag).carpan; }
      else if (m.tur === "VALMENTI") { tur = "VALMENTI"; kuralBul = () => basamak(p.basamaklar, kisisel).valmenti; }
      else kuralBul = (mag) => (mag.lt(D(p.magazaEsik)) ? "0" : basamak(p.basamaklar, kisisel).satis);
      const kural = kuralBul(my), c = hucre("sat", kural, s.elleYuzde);
      ekle(tur, m.id, net, c, yuzde, carpanli(net, kuralBul(asil)), carpanli(net, c), `${m.ad}: ciro × %${c}${tur === "SATIS" && my.lt(D(p.magazaEsik)) ? ` (mağaza ${yz(my)}, eşiğin altında)` : ""}`, kural);
      continue;
    }
    // Kota aranmayan satır: mağazanın kotası yoksa çadır oranı, varsa sabit oran. Satıcıda kişisel kota beklenir, yoksa uyarılır
    const kotasizMagaza = !(m.kotaKurus > 0);
    sabit(kendi ? "KENDI" : "ROTASYON", kotasizMagaza ? p.cadirYuzde : p.rotasyonYuzde, kotasizMagaza ? "kotası olmayan mağaza cirosu" : kendi ? "kişisel kotasız ciro" : "diğer mağaza cirosu");
    if (kendi && !kotasizMagaza && net > 0 && s.elleYuzde === undefined && !k.gorevler.some((g) => g.magazaId === m.id && (g.gorev === "MUDUR" || g.gorev === "KASA" || g.gorev === "DEPO"))) uyarilar.push(`${m.ad}: satışı var, kişisel kotası yok`);
  }

  let kasaKural = 0, kasaAsil = 0, kasaVar = false, kasaMagaza: number | null = null, belgeKural = 0;
  const kasaSatirlari: Array<{ magazaId: number | null; kural: number; asil: number; aciklama: string }> = [];
  for (const g of k.gorevler) {
    const m = g.magazaId !== null ? magazalar.get(g.magazaId) : undefined;
    const { my, asil } = yuzdeler(m);
    const gun = D(Math.min(Math.max(g.primGunu, 0), 30)).div(30);
    const yuzdeOran = g.primYuzdesi ?? 100;
    const pay = D(yuzdeOran).div(YUZ);
    const yuzdeNot = yuzdeOran !== 100 ? `, %${yuzdeOran}` : "";
    if (g.gorev === "MUDUR") {
      if (!m) uyarilar.push("Müdürün mağazası bu ayın mağaza listesinde yok");
      const kural = basamak(p.basamaklar, my).mudur, c = hucre("mud", kural, g.elleCarpan);
      const t = (x: string) => tamTl(D(g.ucretKurus).times(D(x)).times(gun).times(pay));
      if (!g.ucretKurus) uyarilar.push("Ücret bulunamadı");
      ekle("MUDUR", g.magazaId, g.ucretKurus, c, my, t(basamak(p.basamaklar, asil).mudur), t(c), `${m ? `${m.ad}: ` : ""}ücret × ${c}, mağaza ${yz(my)}${g.primGunu < 30 ? `, prim günü ${g.primGunu}/30` : ""}${yuzdeNot}`, kural);
      const o = m ? belgeOrtalamasi(m) : null;
      if (o) belgeKural += tamTl(D(basamak(p.belge, o).kurus).times(pay));
      else if (m) uyarilar.push(`${m.ad}: belge ortalaması yok`);
    } else if (g.gorev === "KASA" || g.gorev === "DEPO") {
      const tutari = (mag: Decimal) => { const b = basamak(p.basamaklar, mag); return tamTl(D(kotali ? b.kasaSatisKurus : b.kasaKurus).times(gun).times(pay)); };
      const tVal = tutari(my), aVal = tutari(asil);
      kasaVar = true; kasaMagaza ??= g.magazaId;
      kasaKural += tVal; kasaAsil += aVal;
      kasaSatirlari.push({
        magazaId: g.magazaId,
        kural: tVal,
        asil: aVal,
        aciklama: `${m ? `${m.ad}: ` : ""}${kotali ? "Satışlı kasa/depo basamağı" : "Kasa/depo basamağı"}${g.primGunu < 30 ? `, prim günü ${g.primGunu}/30` : ""}${yuzdeNot}`,
      });
    } else if (g.gorev === "BOLGE") {
      if (!g.bolge) { uyarilar.push("Bölge müdürünün bölgesi seçilmemiş"); continue; }
      const b = bolgeOzeti(p, g.bolge, magazalar.values());
      if (!b.magazaSayisi) uyarilar.push(`${g.bolge} bölgesinde mağaza yok`);
      if (!g.ucretKurus) uyarilar.push("Ücret bulunamadı");
      const c = hucre("bol", b.carpan), t = (x: string) => tamTl(D(g.ucretKurus).times(D(x)));
      ekle("BOLGE", null, g.ucretKurus, c, b.yuzde, t(b.carpan), t(c), `Ücret × ${c}, bölge ${yz(b.yuzde)}`, b.carpan);
      if (b.farkKurus) ekle("BOLGE_MAGAZA", null, 0, null, null, b.farkKurus, b.farkKurus, `Mağaza farkı, ${b.magazaSayisi} mağaza`);
      if (b.sepetKurus) ekle("BOLGE_SEPET", null, 0, null, null, b.sepetKurus, b.sepetKurus, `Sepet primi, ${b.sepetMagaza} mağaza eşiğin üstünde`);
    }
  }
  /** Doğrudan tutar hücreleri (her görevde elle yazılabilir). */
  const tutar = (h: PrimHucresi, tur: PrimTuru, kural: number, magazaId: number | null, aciklama: string, hepGoster = false, asil = kural) => {
    const v = Number(hucre(h, String(kural)));
    if (v || asil || hepGoster) ekle(tur, magazaId, 0, null, null, asil, v, aciklama);
  };
  if (kasaSatirlari.length > 1 && elle.kas === undefined) {
    hucreler.kas = { kural: String(kasaKural), deger: String(kasaKural), elle: false, coklu: true };
    for (const ks of kasaSatirlari) {
      if (ks.kural || ks.asil || kasaVar) ekle("KASA_DEPO", ks.magazaId, 0, null, null, ks.asil, ks.kural, ks.aciklama);
    }
  } else {
    tutar("kas", "KASA_DEPO", kasaKural, kasaMagaza, kotali ? "Satışlı kasa/depo basamağı" : "Kasa/depo basamağı", kasaVar, kasaAsil);
  }
  tutar("bel", "BELGE", belgeKural, null, "Belge ortalaması");
  tutar("onl", "ONLINE", Math.max(0, tamTl(D(k.onlineUrun).times(p.onlineUrunKurus).minus(D(k.onlineKusurlu).times(p.onlineKusurluKurus)).plus(k.onlineTutarKurus ?? 0))), null,
    k.onlineTutarKurus !== undefined ? "Listedeki tutar" : `${k.onlineUrun} ürün, ${k.onlineKusurlu} kusurlu sipariş`);
  tutar("kam", "KAMPANYA", k.kampanyaKurus, null, "Kampanya");
  tutar("ek", "EK", 0, null, "Ekle / çıkar");

  const toplamKurus = Math.max(0, satirlar.reduce((t, s) => t + s.kurus, 0));
  const kuralToplamKurus = Math.max(0, satirlar.reduce((t, s) => t + s.kuralKurus, 0));
  const tavan = Math.min(Math.max(k.sayimBorcKurus, 0), toplamKurus);
  const sayimKural = k.sayimKes ? Math.min(p.sayimUstKurus, tavan) : 0;
  const sayimKurus = elle.say !== undefined ? Math.min(Math.max(Number(elle.say), 0), tavan) : sayimKural;
  hucreler.say = { kural: String(sayimKural), deger: String(sayimKurus), elle: elle.say !== undefined };
  return { satirlar, hucreler, kuralToplamKurus, toplamKurus, sayimKurus, netKurus: toplamKurus - sayimKurus, kotalar: k.satislar.filter((s) => s.kotaKurus > 0).map((s) => ({ magazaId: s.magazaId, kotaKurus: s.kotaKurus })), uyarilar };
}

/** Parametre setinin tutarlılığı; sorun varsa ilk açıklama, yoksa null. */
export function primParametreHatasi(p: PrimParametre): string | null {
  const artan = (l: readonly string[], ad: string) => {
    if (!l.length || !D(l[0]!).isZero()) return `${ad}: ilk basamak 0 olmalı`;
    for (let i = 1; i < l.length; i++) if (!D(l[i]!).gt(D(l[i - 1]!))) return `${ad}: basamaklar artan sırada olmalı`;
    return null;
  };
  return artan(p.basamaklar.map((b) => b.esik), "Başarı tablosu") ?? p.kotasiz.map((k) => artan(k.basamaklar.map((b) => b.esik), `Kotasız mağaza, ${k.ad}`)).find((x) => x) ?? (p.kotasiz.length ? null : "Kotasız mağaza tablosu eksik") ?? artan(p.belge.map((b) => b.esik), "Belge ortalaması")
    ?? artan(p.bolge.map((b) => b.esik), "Bölge") ?? artan(p.bolgeMagaza.map((b) => String(b.enAz)), "Mağaza sayısı");
}
