/**
 * Aylık bordro hesabı (Zirve davranışı, şartname v0.3). Python referansı: python/bordro/hesap.py —
 * iki uygulama aynı girdide kuruşu kuruşuna aynı sonucu vermek zorunda (test/esitlik.test.ts).
 *
 * Akış: maaş -> F.Mesai1 -> F.Mesai2 -> ek ödemeler (ODEME_SIRASI). NET girilen her kalem AY TOPLAMI
 * üzerinden brütleştirilir: NET(önceki + kalem brütü) - NET(önceki) = kalem neti (ikiye bölme).
 * Engelli vergi indirimi brütleştirmede yok sayılır, yalnız GV matrahında uygulanır.
 */
import { parametre, type GrupOrani, type ParametreSeti } from "./parametreler.js";
import { asgariIstisnaPotansiyeli, damgaVergisi, gelirVergisi } from "./vergi.js";
import { D, SIFIR, max, min, r2, type Decimal, type Sayi } from "./yuvarlama.js";

/** Zirve'nin ek ödemeleri brütleştirme sırası (sütun sırası). Ters sıra ~%80 hata verir. */
export const ODEME_SIRASI = [
  "ALACAK İZİN", "DİĞER ÖDEMELER", "EK ÖDEME", "FAZLA MESAİ", "GEÇMİŞ DÖNEM FAZLA MESAİ",
  "GEÇMİŞ DÖNEM TEŞVİK PRİMİ", "HUZUR HAKKI", "İKRAMİYE", "KASA TAZMİNATI", "KİRA YARDIMI",
  "TEŞVİK PRİMİ", "UGBT", "YABANCI DİL ÜCRETİ", "YEMEK ÜCRETİ", "YILLIK İZİN ÜCRETİ", "YOL ÜCRETİ",
] as const;

const ITERASYON = 50;

export interface Odeme {
  ad: string;
  tutar: Sayi;
  /** Ödeme tanımı (firma/ay bazlı): SGK'ya tabi mi. Varsayılan true. */
  sgkLi?: boolean;
  /** Yalnız mevzuat kapsamında devre uygun ÜCRET DIŞI ödeme için açıkça true verilir. */
  sgkDevirUygun?: boolean;
  /** Tutar brüt mü girildi. Varsayılan false (NET). */
  brutMu?: boolean;
  kaynakNet?: Sayi;
  /** Ödeme tanımı: GV matrahına girer mi. Varsayılan true. */
  gvLi?: boolean;
  /** Ödeme tanımı: damga matrahına girer mi. Varsayılan true. */
  damgaLi?: boolean;
  /** Kısmi istisna: BRÜT tutarın bu kadarı ilgili matraha girmez, aşanı bayrağa göre (null: kural yok). */
  sgkIstisna?: Sayi | null;
  gvIstisna?: Sayi | null;
  damgaIstisna?: Sayi | null;
  /** GV limiti = maaş brütü × oran (özel sağlık/BES, GVK 63/3). */
  gvIstisnaMaasOrani?: Sayi | null;
}

/** Tutar TL; kaynak ödeme dönemi yıl-ay olarak korunur. */
export interface SgkDevirKalemi { yil: number; ay: number; tutar: Sayi }

export interface BordroGirdi {
  /** Önceki hesaplamadan kalan, kaynak dönemli SGK tavan aşımı. GV devri değildir. */
  sgkDevir?: readonly SgkDevirKalemi[];
  /** Çift bordroda son kullanım ayı, aynı ayın son satırında kapanır. */
  sgkDevirAraSatir?: boolean;
  yil: number;
  ay: number;
  ucret: Sayi;
  grup?: string;
  ucretSekli?: "AYLIK" | "GÜNLÜK";
  /** BRÜT veriyle sınanmadı. */
  tahakkukSekli?: "NET" | "BRÜT";
  primGunu?: number;
  fm1Saat?: Sayi;
  fm2Saat?: Sayi;
  fm1Carpan?: Sayi;
  fm2Carpan?: Sayi;
  odemeler?: readonly Odeme[];
  /** Kümülatif GV matrahı (önceki aylar). */
  devirMatrah?: Sayi;
  /** Kümülatif asgari ücret GV matrahı. */
  auDevirMatrah?: Sayi;
  /** Ay içi çift bordro: aynı ayda önceki satırın kullandığı asgari istisna düşülmüş kalan tavan (Zirve: iki satırın toplamı aylık potansiyeli aşmaz). */
  asgariIstisnaTavani?: Sayi | null;
  engelliDerece?: 1 | 2 | 3 | null;
  /** Avans/icra/nafaka/BES toplamı (sıra AÇIK). */
  sairKesinti?: Sayi;
  /** Şube bazlı 5510 indirimi (2026: %2 veya %5). */
  isverenIstisnaOrani?: Sayi;
  /** Teşvik kanunu (Zirve "Kanun No"); kural: isverenIstisnasi. */
  kanunNo?: string;
  asgariIstisnaUygula?: boolean;
  /** Bilinen maaş brütü (geri test için); verilirse çözülmez. */
  aylikBrut?: Sayi | null;
  damgaAyriYuvarla?: boolean;
  /** Kaynak bordroda brüt olarak verilen kazançlar ve vergi indirimi. */
  mesaiBrutu?: Sayi;
  vergiIndirimiTutari?: Sayi;
  /** Kesinti tanımı "ilgili matrahtan düşülsün" olan kesinti toplamları; brütleştirmeyi etkilemez (AÇIK). */
  sgkMatrahIndirimi?: Sayi;
  gvMatrahIndirimi?: Sayi;
  damgaMatrahIndirimi?: Sayi;
}

export interface Kalem {
  ad: string;
  net: Decimal;
  brut: Decimal;
  sgkLi: boolean;
  gvLi: boolean;
  damgaLi: boolean;
  /** Kısmi istisna nedeniyle ilgili matraha girmeyen brüt. */
  sgkDisi: Decimal;
  gvDisi: Decimal;
  damgaDisi: Decimal;
}

export interface BordroSonuc {
  aylikBrut: Decimal;
  /** Maaş hariç: F.MESAİ 1, F.MESAİ 2, ek ödemeler. */
  kalemler: Kalem[];
  fazlaMesaiBrut: Decimal;
  sairOdemeBrut: Decimal;
  brutToplam: Decimal;
  sgkMatrahi: Decimal;
  isciSgk: Decimal;
  isciIssizlik: Decimal;
  vergiIndirimi: Decimal;
  gvMatrahi: Decimal;
  /** Hesaplanan (istisna öncesi). */
  gelirVergisi: Decimal;
  asgariIstisna: Decimal;
  odenecekGv: Decimal;
  damga: Decimal;
  sairKesinti: Decimal;
  netOdenecek: Decimal;
  isverenSgk: Decimal;
  isverenIssizlik: Decimal;
  isverenIstisna: Decimal;
  toplamSgkPrimi: Decimal;
  /** İşçi SGK + işveren hissesi. */
  odenecekSgkPrimi: Decimal;
  /** Toplam SGK primi − işveren istisnası. */
  netOdenecekSgkPrimi: Decimal;
  /** Brüt toplam + işveren hissesi (Zirve tanımı). */
  /** Brüt toplam + işveren SGK + işveren işsizlik − işveren istisnası */
  toplamMaliyet: Decimal;
  tahakkukToplami: Decimal;
  odeneceklerToplami: Decimal;
  devirMatrahSonra: Decimal;
  auDevirMatrahSonra: Decimal;
  sgkDevirKullanilan: Decimal;
  sgkDevirYeni: Decimal;
  /** Bir sonraki bordroya verilecek bakiye. Kaynak ay değişmez. */
  sgkDevirKalan: Array<{ yil: number; ay: number; tutar: Decimal }>;
}

interface Baglam {
  p: ParametreSeti;
  oran: GrupOrani;
  tavan: Decimal;
  devir: Decimal;
  istisnaPotansiyeli: Decimal;
  sabitMatrah: Decimal | null;
  /** Bu ay kullanılabilir önceki iki ayın prim matrahı (sabit matrahta 0). */
  sgkDevirMatrahi: Decimal;
}

/** Ayın brüt toplamı ve matrah dışı kalan kısımları. */
interface Toplam {
  /** brüt toplam */ X: Decimal;
  /** SGK'lı brüt */ S: Decimal;
  /** GV matrahına girmeyen brüt */ Gh: Decimal;
  /** damga matrahına girmeyen brüt */ Dh: Decimal;
}
const BOS: Toplam = { X: SIFIR, S: SIFIR, Gh: SIFIR, Dh: SIFIR };
const ekle = (t: Toplam, x: Decimal, sgkLi = true, gvLi = true, damgaLi = true): Toplam => ({
  X: t.X.plus(x), S: sgkLi ? t.S.plus(x) : t.S, Gh: gvLi ? t.Gh : t.Gh.plus(x), Dh: damgaLi ? t.Dh : t.Dh.plus(x),
});

/** Ayın toplam neti (vergi indirimi ve matrah indiren kesintiler yok sayılır). */
function ayNeti(t: Toplam, b: Baglam): Decimal {
  const sm = b.sabitMatrah ?? min(t.S.plus(b.sgkDevirMatrahi), b.tavan);
  const sgk = r2(sm.times(b.oran.isciSgk));
  const iss = r2(sm.times(b.oran.isciIssizlik));
  const gv = b.oran.gvVar === false ? SIFIR
    : r2(gelirVergisi(b.devir, max(t.X.minus(t.Gh).minus(sgk).minus(iss), SIFIR), b.p.gvDilimleri));
  const ist = min(r2(b.istisnaPotansiyeli), gv);
  const damga = b.oran.damgaVar === false ? SIFIR : damgaVergisi(t.X.minus(t.Dh), b.p);
  return t.X.minus(sgk).minus(iss).minus(gv).plus(ist).minus(damga);
}

/** Hedef nete en yakın, eşit net seçeneklerinde küçük kuruş brütünü seçer. */
function brutlestir(t: Toplam, net: Decimal, b: Baglam, sgkLi = true, gvLi = true, damgaLi = true): Decimal {
  net = r2(net);
  if (net.lte(0)) return SIFIR;
  // İlk net kazanç geçmiş prim yükünü de karşılar; sonraki kalemler artışla çözülür.
  const taban = b.sgkDevirMatrahi.gt(0) && t.X.isZero() ? SIFIR : ayNeti(t, b);
  const artis = (x: Decimal) => ayNeti(ekle(t, x, sgkLi, gvLi, damgaLi), b).minus(taban);
  let lo = SIFIR;
  let hi = net.times(2).plus(100);
  while (artis(hi).lt(net)) hi = hi.times(2);
  for (let i = 0; i < ITERASYON; i++) {
    const mid = lo.plus(hi).div(2);
    if (artis(mid).lt(net)) lo = mid;
    else hi = mid;
  }
  const merkez = r2(lo.plus(hi).div(2));
  let brut = merkez;
  let fark = artis(brut).minus(net).abs();
  // Kesintilerin kuruş basamakları kısa yerel geri adımlar oluşturabilir.
  // Komşu 10 kuruşta hedefe en yakın sonucu, eşitlikte en küçük brütü al.
  for (let kayma = -10; kayma <= 10; kayma++) {
    const aday = merkez.plus(D(kayma).div(100));
    if (aday.gte(0)) {
      const adayFarki = artis(aday).minus(net).abs();
      if (adayFarki.lt(fark) || (adayFarki.eq(fark) && aday.lt(brut))) { brut = aday; fark = adayFarki; }
    }
  }
  return brut;
}

/**
 * İşveren SGK istisnası (teşvik): grup S/Ç -> 0; 06111/04447 işveren hissesinin tamamı (altın 4/4);
 * 05746 yarısı (AÇIK); 14857 için 5510 ve 4857 indirimleri ayrı yuvarlanır.
 * diğer (05510) matrah × şube oranı.
 */
export function isverenIstisnasi(g: BordroGirdi, p: ParametreSeti, oran: GrupOrani, matrah: Decimal, isv: Decimal): Decimal {
  if ((oran.isverenHesabi ?? "D") !== "D" || matrah.lte(0)) return SIFIR;
  const kanun = (g.kanunNo ?? "").replace(/^0+/, "");
  const sube = D(g.isverenIstisnaOrani ?? 0);
  if (kanun === "6111" || kanun === "4447") return isv;
  if (kanun === "5746") return r2(isv.div(2));
  if (kanun === "14857") {
    const asg = r2(p.asgariBrut.times(D(g.primGunu ?? 30)).div(30));
    return min(isv, engelliIndirimi(matrah, min(asg, matrah), sube, oran.isverenSgk).toplam);
  }
  return r2(matrah.times(sube));
}

/** SGK tahakkuk fişindeki iki ayrı indirim. Belge toplamında kişi bazlı alt sınırlar toplanır. */
export function engelliIndirimi(pek: Decimal, taban: Decimal, sube: Decimal, isveren: Decimal) {
  // 5510 indirimi, MYÖ işveren hissesinin indirim öncesi ve sonrası tutarları arasındaki farktır.
  const myo = isveren.minus("0.0225").minus("0.075");
  const ind5510 = r2(pek.times(myo)).minus(r2(pek.times(myo.minus(sube))));
  const ind4857 = r2(min(pek, taban).times(isveren.minus(sube)));
  return { ind5510, ind4857, toplam: ind5510.plus(ind4857) };
}

/** Belge 01, kanun 14857. Her sigorta kolu ve indirim belge matrahında ayrı yuvarlanır. */
export function engelliTahakkuk(yil: number, ay: number, oran: Sayi, satirlar: readonly { pek: Sayi; gun: number }[]) {
  const p = parametre(yil, ay);
  const o = p.gruplar["ENGELLİ"]!;
  const pek = satirlar.reduce((t, s) => t.plus(s.pek), D(0));
  const taban = satirlar.reduce((t, s) => t.plus(min(D(s.pek), r2(p.asgariBrut.times(s.gun).div(30)))), D(0));
  const i = engelliIndirimi(pek, taban, D(oran), o.isverenSgk);
  // Fişte aynı satırda görünen çalışan ve işveren payları ayrı ayrı kuruşa çevrilir.
  const kisa = D("0.0225"), gssIsci = D("0.05"), gssIsveren = D("0.075");
  const uzunIsci = o.isciSgk.minus(gssIsci);
  const uzunIsveren = o.isverenSgk.minus(kisa).minus(gssIsveren);
  const prim = [kisa, uzunIsci, uzunIsveren, gssIsci, gssIsveren, o.isciIssizlik, o.isverenIssizlik]
    .reduce((t, v) => t.plus(r2(pek.times(v))), D(0));
  return { ind5510: i.ind5510.toFixed(2), ind4857: i.ind4857.toFixed(2), istisna: i.toplam.toFixed(2),
    prim: prim.toFixed(2), odenecek: prim.minus(i.toplam).toFixed(2) };
}

function sgkDevriniHesapla(g: BordroGirdi, matrah: Decimal, tavan: Decimal, yeni: Decimal) {
  const donem = (x: { yil: number; ay: number }) => x.yil * 12 + x.ay;
  const buAy = donem(g);
  const fark = (x: SgkDevirKalemi) => buAy - donem(x);
  const kalemler = [...(g.sgkDevir ?? [])];
  for (const k of kalemler) {
    if (!Number.isSafeInteger(k.yil) || k.yil < 1 || !Number.isInteger(k.ay) || k.ay < 1 || k.ay > 12 ||
        !D(k.tutar).isFinite() || D(k.tutar).lt(0) || fark(k) < 0) {
      throw new RangeError("Geçersiz SGK devir kaydı");
    }
  }
  let kalanKapasite = max(r2(tavan).minus(matrah), SIFIR);
  let kullanilan = SIFIR;
  const kalan: BordroSonuc["sgkDevirKalan"] = [];
  for (const k of kalemler.sort((a, b) => donem(a) - donem(b))) {
    const yas = fark(k);
    if (yas > 2) continue;
    const tutar = r2(D(k.tutar));
    const kullan = yas > 0 ? min(tutar, kalanKapasite) : SIFIR;
    kullanilan = kullanilan.plus(kullan);
    kalanKapasite = kalanKapasite.minus(kullan);
    if ((yas < 2 || g.sgkDevirAraSatir) && tutar.gt(kullan)) kalan.push({ yil: k.yil, ay: k.ay, tutar: tutar.minus(kullan) });
  }
  if (yeni.gt(0)) kalan.push({ yil: g.yil, ay: g.ay, tutar: yeni });
  return { kullanilan, kalan };
}

export function hesapla(g: BordroGirdi, pVerilen?: ParametreSeti): BordroSonuc {
  const p = pVerilen ?? parametre(g.yil, g.ay);
  const grup = g.grup ?? "NORMAL";
  const oran = p.gruplar[grup];
  if (!oran) throw new RangeError(`Tanımsız personel grubu: ${grup}`);
  const gun = D(g.primGunu ?? 30);
  const ucret = D(g.ucret);
  const auDevir = D(g.auDevirMatrah ?? 0);
  const asgariUygula = g.asgariIstisnaUygula ?? true;
  const tavan = p.sgkTavan.times(gun).div(30);
  const sabitMatrah = oran.sabitMatrahOrani != null ? r2(p.asgariBrut.times(oran.sabitMatrahOrani).times(gun).div(30)) : null;
  // Aynı yaş/sıra/yuvarlama doğrulaması hem brütleştirme hem nihai dağıtımda kullanılır.
  const sgkDevirMatrahi = sgkDevriniHesapla(g, SIFIR, sabitMatrah === null ? tavan : SIFIR, SIFIR).kullanilan;
  const b: Baglam = {
    p, oran,
    tavan,
    devir: D(g.devirMatrah ?? 0),
    istisnaPotansiyeli: asgariUygula && oran.gvVar !== false
      ? (g.asgariIstisnaTavani != null ? min(asgariIstisnaPotansiyeli(auDevir, p), D(g.asgariIstisnaTavani)) : asgariIstisnaPotansiyeli(auDevir, p))
      : SIFIR,
    sabitMatrah, sgkDevirMatrahi,
  };

  // 1) Maaş: eksik günde hedef net = ücret × gün / 30 (günlük ücretlide ücret × gün)
  const gunluk = g.ucretSekli === "GÜNLÜK";
  const hedef = gunluk ? ucret.times(gun) : ucret.times(gun).div(30);
  let maas: Decimal;
  if (g.aylikBrut != null) maas = r2(g.aylikBrut);
  else if (g.tahakkukSekli === "BRÜT") maas = r2(hedef);
  else maas = brutlestir(BOS, hedef, b);
  let t = ekle(BOS, maas);

  // 2) Fazla mesai (NET): saat ücreti = aylık net / (30 × 7,5). GÜNLÜK: aylık = ücret × 30 (AÇIK)
  const saatUcreti = (gunluk ? ucret.times(30) : ucret).div(D(30).times(p.fmGunlukSaat));
  const kalemler: Kalem[] = [];
  let fmBrut = SIFIR;
  const fmler: Array<[string, Sayi, Sayi]> = [
    ["F.MESAİ 1", g.fm1Saat ?? 0, g.fm1Carpan ?? "1.5"],
    ["F.MESAİ 2", g.fm2Saat ?? 0, g.fm2Carpan ?? "1.0"],
  ];
  if (g.mesaiBrutu != null) {
    fmBrut = r2(g.mesaiBrutu);
    if (fmBrut.gt(0)) {
      const yeni = ekle(t, fmBrut);
      kalemler.push({ ad: "F.MESAİ", net: r2(ayNeti(yeni, b).minus(ayNeti(t, b))), brut: fmBrut,
        sgkLi: true, gvLi: true, damgaLi: true, sgkDisi: SIFIR, gvDisi: SIFIR, damgaDisi: SIFIR });
      t = yeni;
    }
  } else for (const [ad, saat, carpan] of fmler) {
    let net = r2(saatUcreti.times(D(saat)).times(D(carpan)));
    if (net.gt(0)) {
      let x: Decimal;
      if (g.tahakkukSekli === "BRÜT") {
        // brüt tahakkuklu: tutar brüttür; kalem neti ay netindeki artış (AÇIK: veri yok)
        x = net;
        net = r2(ayNeti(ekle(t, x), b).minus(ayNeti(t, b)));
      } else x = brutlestir(t, net, b);
      t = ekle(t, x);
      fmBrut = fmBrut.plus(x);
      kalemler.push({ ad, net, brut: x, sgkLi: true, gvLi: true, damgaLi: true, sgkDisi: SIFIR, gvDisi: SIFIR, damgaDisi: SIFIR });
    }
  }

  // 3) Ek ödemeler, Zirve sırasıyla (bilinmeyen adlar sona, verildiği sırayla — kararlı sıralama)
  const sira = (ad: string) => {
    const i = (ODEME_SIRASI as readonly string[]).indexOf(ad);
    return i < 0 ? ODEME_SIRASI.length : i;
  };
  let sair = SIFIR;
  let devirUygunBrut = SIFIR;
  for (const o of [...(g.odemeler ?? [])].sort((a, c) => sira(a.ad) - sira(c.ad))) {
    const tutar = D(o.tutar);
    if (tutar.lte(0)) continue;
    const sgkLi = o.sgkLi ?? true;
    const gvLi = o.gvLi ?? true;
    const damgaLi = o.damgaLi ?? true;
    const gvIst = o.gvIstisnaMaasOrani != null ? r2(maas.times(D(o.gvIstisnaMaasOrani))) : o.gvIstisna;
    const limitler = [o.sgkIstisna, gvIst, o.damgaIstisna].map((l) => (l == null ? null : D(l)));
    const bayraklar = [sgkLi, gvLi, damgaLi];
    // Limitler BRÜT üzerindendir: brüt ekseni limit noktalarında dilimlenir, her dilim kendi bayraklarıyla
    // eklenir, net tutar karşılanınca durulur (Python ile aynı algoritma).
    const noktalar = [...new Set(limitler.filter((l): l is Decimal => l != null && l.gt(0)).map((l) => l.toString()))]
      .map((v) => D(v)).sort((a, c) => a.cmp(c));
    let x = SIFIR;
    const disi = [SIFIR, SIFIR, SIFIR];
    let kalan = tutar;
    let alt = SIFIR;
    for (const ustAday of [...noktalar, null]) {
      let ust: Decimal | null = ustAday;
      const bay = bayraklar.map((f, i) => f && !(limitler[i] != null && ust != null && ust.lte(limitler[i]!))) as [boolean, boolean, boolean];
      let px: Decimal;
      let kazanc = SIFIR;
      if (ust == null) {
        px = o.brutMu ? r2(kalan) : brutlestir(t, kalan, b, ...bay);
      } else {
        const genislik = ust.minus(alt);
        const ilkDevirYuku = b.sgkDevirMatrahi.gt(0) && t.X.isZero();
        const taban = ilkDevirYuku ? SIFIR : ayNeti(t, b);
        kazanc = o.brutMu ? genislik : ayNeti(ekle(t, genislik, ...bay), b).minus(taban);
        if (kazanc.gte(kalan)) {
          px = o.brutMu || (!bay.some(Boolean) && !ilkDevirYuku) ? r2(kalan) : brutlestir(t, kalan, b, ...bay);
          ust = null;
        } else px = genislik;
      }
      t = ekle(t, px, ...bay);
      bayraklar.forEach((f, i) => { if (f && !bay[i]) disi[i] = disi[i]!.plus(px); });
      x = x.plus(px);
      if (ust == null) break;
      kalan = kalan.minus(kazanc);
      alt = ust;
    }
    sair = sair.plus(x);
    if (o.sgkDevirUygun === true && sgkLi) devirUygunBrut = devirUygunBrut.plus(max(x.minus(disi[0]!), SIFIR));
    kalemler.push({ ad: o.ad, net: D(o.kaynakNet ?? tutar), brut: x, sgkLi, gvLi, damgaLi, sgkDisi: disi[0]!, gvDisi: disi[1]!, damgaDisi: disi[2]! });
  }

  // 4) Toplamlar ve kesintiler (matrah indiren kesintiler burada düşülür)
  const X = t.X;
  const donemSgkBrutu = max(t.S.minus(D(g.sgkMatrahIndirimi ?? 0)), SIFIR);
  const donemSgkMatrahi = b.sabitMatrah ?? r2(min(donemSgkBrutu, b.tavan));
  const devirTavani = b.sabitMatrah ?? b.tavan;
  // Önce cari ayın kazancı; yalnız kalifiye ödemenin taşan kısmı yeni devir olur.
  const sgkDevirYeni = b.sabitMatrah !== null ? SIFIR : r2(min(devirUygunBrut, max(donemSgkBrutu.minus(r2(devirTavani)), SIFIR)));
  const sgkDevri = sgkDevriniHesapla(g, donemSgkMatrahi, devirTavani, sgkDevirYeni);
  // Geçmiş ayın ödemesini tekrar brüt ücrete ekleme; bu ay yalnızca prim matrahına kat.
  const sgkMatrahi = donemSgkMatrahi.plus(sgkDevri.kullanilan);
  const isciSgk = r2(sgkMatrahi.times(oran.isciSgk));
  const isciIss = r2(sgkMatrahi.times(oran.isciIssizlik));
  const vergiOncesi = max(X.minus(t.Gh).minus(D(g.gvMatrahIndirimi ?? 0)).minus(isciSgk).minus(isciIss), SIFIR);
  const gvYok = oran.gvVar === false;
  // Zirve uyumu (kullanıcı kararı): asgari istisna açıkken yalnız aşan matrah.
  // AÇIK: sınırın mevzuat yorumu docs/bordro-kurallari.md'de izlenir.
  const indirimTabani = asgariUygula ? p.asgariGvMatrahi : SIFIR;
  const engelliIndirimTavani = max(vergiOncesi.minus(indirimTabani), SIFIR);
  const indirim = g.vergiIndirimiTutari != null && !gvYok ? min(D(g.vergiIndirimiTutari), vergiOncesi)
    : g.engelliDerece && !gvYok ? min(p.engelliIndirim[g.engelliDerece], engelliIndirimTavani) : SIFIR;
  const gvMatrahi = gvYok ? SIFIR : vergiOncesi.minus(indirim);
  const gv = r2(gelirVergisi(b.devir, gvMatrahi, p.gvDilimleri));
  const ist = min(r2(b.istisnaPotansiyeli), gv);
  const damgaBaz = max(X.minus(t.Dh).minus(D(g.damgaMatrahIndirimi ?? 0)), SIFIR);
  const damga = oran.damgaVar === false ? SIFIR : g.damgaAyriYuvarla
    ? max(r2(damgaBaz.times(p.damgaOrani)).minus(r2(p.asgariBrut.times(p.damgaOrani))), SIFIR)
    : r2(damgaVergisi(damgaBaz, p));
  const sairKes = D(g.sairKesinti ?? 0);
  const net = X.minus(isciSgk).minus(isciIss).minus(gv).plus(ist).minus(damga).minus(sairKes);

  // 5) İşveren tarafı
  const isv = r2(sgkMatrahi.times(oran.isverenSgk));
  const isvIss = r2(sgkMatrahi.times(oran.isverenIssizlik));
  const isvIst = isverenIstisnasi(g, p, oran, sgkMatrahi, isv);
  const toplamPrim = isciSgk.plus(isciIss).plus(isv).plus(isvIss);

  return {
    aylikBrut: maas, kalemler, fazlaMesaiBrut: fmBrut, sairOdemeBrut: sair,
    brutToplam: X, sgkMatrahi, isciSgk, isciIssizlik: isciIss,
    vergiIndirimi: indirim, gvMatrahi, gelirVergisi: gv, asgariIstisna: ist, odenecekGv: gv.minus(ist),
    damga, sairKesinti: sairKes, netOdenecek: net,
    isverenSgk: isv, isverenIssizlik: isvIss, isverenIstisna: isvIst,
    toplamSgkPrimi: toplamPrim, odenecekSgkPrimi: isciSgk.plus(isv),
    netOdenecekSgkPrimi: toplamPrim.minus(isvIst), toplamMaliyet: X.plus(isv).plus(isvIss).minus(isvIst),
    tahakkukToplami: X.plus(isv).plus(isvIss),
    odeneceklerToplami: net.plus(gv.minus(ist)).plus(damga).plus(toplamPrim).plus(sairKes),
    sgkDevirKullanilan: sgkDevri.kullanilan, sgkDevirYeni, sgkDevirKalan: sgkDevri.kalan,
    devirMatrahSonra: b.devir.plus(gvMatrahi),
    // Zirve: prim günü 0 olan ayda A.Ü. matrahı artmaz (TZ2026 Ocak-Kasım: 25 kişi-ay)
    auDevirMatrahSonra: auDevir.plus(asgariUygula && (g.primGunu ?? 30) !== 0 ? p.asgariGvMatrahi : SIFIR),
  };
}
