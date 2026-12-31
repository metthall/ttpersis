/**
 * İkramiye ve Merkez – Depo prim çalışmaları: gerçek bordro motoruyla işveren maliyeti,
 * senaryo karşılaştırması ve bütçeye sığdırma çözücüsü.
 * Tüm hesaplar salt okunurdur; hiçbir şey bordroya yazılmaz.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import {
  PRIM_CALISMA_KALEMI,
  kuralOzetiMetni,
  netButceOlcegiHesapla,
  primCalismaTutari,
  primKirilimHesapla,
  type ButceHedefi,
  type PrimCalismasi,
  type PrimMaliyetAnalizi,
  type PrimMaliyetOzeti,
  type PrimMaliyetSatiri,
  type PrimSenaryoKiyasSatiri,
  type PrimSenaryoKiyasSonucu,
} from "@bordro/db/prim-calisma";
import {
  bordroEkOdemeMaliyeti,
  bordroEkOdemeMaliyetiHesapla,
  bordroMaliyetBaglamiHazirla,
  type BordroMaliyetBaglami,
} from "../bordro/servis.js";
import { HttpHatasi } from "../kimlik.js";

function ozetOlustur(yil: number, ay: number, satirlar: readonly PrimMaliyetSatiri[]): PrimMaliyetOzeti {
  const toplamNetKurus = satirlar.reduce((t, s) => t + s.netKurus, 0);
  const toplamBrutFarkKurus = satirlar.reduce((t, s) => t + s.brutFarkKurus, 0);
  const toplamIsverenSgkFarkKurus = satirlar.reduce((t, s) => t + s.isverenSgkFarkKurus, 0);
  const toplamIsverenIssizlikFarkKurus = satirlar.reduce((t, s) => t + s.isverenIssizlikFarkKurus, 0);
  const toplamIsverenIstisnaFarkKurus = satirlar.reduce((t, s) => t + s.isverenIstisnaFarkKurus, 0);
  const toplamGelirVergisiFarkKurus = satirlar.reduce((t, s) => t + s.gelirVergisiFarkKurus, 0);
  const toplamDamgaFarkKurus = satirlar.reduce((t, s) => t + s.damgaFarkKurus, 0);
  const toplamIsverenMaliyetFarkKurus = satirlar.reduce((t, s) => t + s.isverenMaliyetFarkKurus, 0);
  const toplamSgkDevirArtisKurus = satirlar.reduce((t, s) => t + s.sgkDevirArtisKurus, 0);
  return {
    yil,
    ay,
    kisiSayisi: satirlar.length,
    toplamNetKurus,
    toplamBrutFarkKurus,
    toplamIsverenSgkFarkKurus,
    toplamIsverenIssizlikFarkKurus,
    toplamIsverenIstisnaFarkKurus,
    toplamGelirVergisiFarkKurus,
    toplamDamgaFarkKurus,
    toplamIsverenMaliyetFarkKurus,
    maliyetCarpani: toplamNetKurus > 0 ? Math.round((toplamIsverenMaliyetFarkKurus / toplamNetKurus) * 1000) / 1000 : null,
    sgkTavanAsanSayisi: satirlar.filter((s) => s.sgkTavanAsti).length,
    toplamSgkDevirArtisKurus,
    gvDilimAtlayanSayisi: satirlar.filter((s) => s.gvDilimSonra > s.gvDilimOnce).length,
  };
}

/** Firma bazında gerçek bordro motoruyla ek ödeme maliyet farklarını hesaplar. */
async function donemMaliyeti(
  q: Sorgulayici,
  calisma: PrimCalismasi,
  yil: number,
  ay: number,
): Promise<{ satirlar: PrimMaliyetSatiri[]; ozet: PrimMaliyetOzeti; uyarilar: string[] }> {
  const kalem = PRIM_CALISMA_KALEMI[calisma.tur];
  const kisiMap = new Map(calisma.kisiler.map((k) => [k.personelId, k]));
  const firmalar = new Map<number, Map<number, number>>();
  for (const k of calisma.kisiler) {
    if (k.tutarKurus === null || k.tutarKurus <= 0) continue;
    let m = firmalar.get(k.firmaId);
    if (!m) { m = new Map(); firmalar.set(k.firmaId, m); }
    m.set(k.personelId, k.tutarKurus);
  }
  const satirlar: PrimMaliyetSatiri[] = [];
  const uyariSet = new Set<string>();
  for (const [firmaId, tutarlar] of firmalar) {
    const r = await bordroEkOdemeMaliyeti(q, firmaId, yil, ay, kalem, tutarlar);
    for (const u of r.uyarilar) uyariSet.add(u);
    for (const s of r.satirlar) {
      const k = kisiMap.get(s.personelId)!;
      satirlar.push({
        personelId: s.personelId,
        ad: k.ad,
        sicilNo: k.sicilNo,
        firmaId: k.firmaId,
        firmaKod: k.firmaKod,
        birim: k.birim,
        lokasyon: k.lokasyon,
        kademeKod: k.kademeKod,
        netKurus: s.netKurus,
        brutFarkKurus: s.brutFarkKurus,
        isverenSgkFarkKurus: s.isverenSgkFarkKurus,
        isverenIssizlikFarkKurus: s.isverenIssizlikFarkKurus,
        isverenIstisnaFarkKurus: s.isverenIstisnaFarkKurus,
        gelirVergisiFarkKurus: s.gelirVergisiFarkKurus,
        damgaFarkKurus: s.damgaFarkKurus,
        isverenMaliyetFarkKurus: s.isverenMaliyetFarkKurus,
        maliyetCarpani: s.netKurus > 0 ? Math.round((s.isverenMaliyetFarkKurus / s.netKurus) * 1000) / 1000 : null,
        sgkTavanAsti: s.sgkTavanAsti,
        sgkDevirArtisKurus: s.sgkDevirArtisKurus,
        gvDilimOnce: s.gvDilimOnce,
        gvDilimSonra: s.gvDilimSonra,
      });
    }
  }
  satirlar.sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  const ozet = ozetOlustur(yil, ay, satirlar);
  if (ozet.sgkTavanAsanSayisi > 0 || ozet.toplamSgkDevirArtisKurus > 0) {
    uyariSet.add("SGK tavanını aşan kişilerin sonraki 2 aya devreden prim matrahının işveren SGK/işsizlik maliyeti bu tek aylık toplama dahil değildir.");
  }
  return { satirlar, ozet, uyarilar: [...uyariSet] };
}

/** Tek çalışmanın gerçek bordro motoru maliyeti, kırılımları ve istenirse başka bir ayla kıyası. */
export async function maliyetHesapla(
  q: Sorgulayici,
  calisma: PrimCalismasi,
  kiyasDonem?: { yil: number; ay: number } | null,
): Promise<PrimMaliyetAnalizi> {
  const ana = await donemMaliyeti(q, calisma, calisma.yil, calisma.ay);
  const uyariSet = new Set(ana.uyarilar);
  let kiyas: PrimMaliyetOzeti | null = null;
  if (kiyasDonem) {
    const k = await donemMaliyeti(q, calisma, kiyasDonem.yil, kiyasDonem.ay);
    kiyas = k.ozet;
    for (const u of k.uyarilar) uyariSet.add(`(${kiyasDonem.ay}/${kiyasDonem.yil}) ${u}`);
  }
  const maliyetMap = new Map(ana.satirlar.map((s) => [s.personelId, { brutFarkKurus: s.brutFarkKurus, isverenMaliyetFarkKurus: s.isverenMaliyetFarkKurus }]));
  return {
    calismaId: calisma.id,
    ozet: ana.ozet,
    kiyas,
    kirilim: primKirilimHesapla(calisma.kisiler, maliyetMap),
    satirlar: ana.satirlar,
    uyarilar: [...uyariSet],
  };
}

function ortanca(sayilar: readonly number[]): number {
  if (!sayilar.length) return 0;
  const s = [...sayilar].sort((a, b) => a - b);
  const o = Math.floor(s.length / 2);
  return s.length % 2 ? s[o]! : Math.round((s[o - 1]! + s[o]!) / 2);
}

/** 2–6 çalışma/senaryoyu yan yana kıyaslar (ilk çalışma baz alınır). */
export async function senaryoKiyasla(
  q: Sorgulayici,
  calismalar: readonly PrimCalismasi[],
  maliyetDahil: boolean,
): Promise<PrimSenaryoKiyasSonucu> {
  if (calismalar.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Karşılaştırmak için en az 2 çalışma seçin");
  const uyariSet = new Set<string>();
  const ham: PrimSenaryoKiyasSatiri[] = [];
  for (const c of calismalar) {
    const pozitifler = c.kisiler.map((k) => k.tutarKurus).filter((t): t is number => t !== null && t > 0);
    const toplamNet = pozitifler.reduce((t, x) => t + x, 0);
    let toplamBrut: number | null = null;
    let toplamMaliyet: number | null = null;
    let maliyetCarpani: number | null = null;
    let sgkAsan: number | null = null;
    let dilimAtlayan: number | null = null;
    if (maliyetDahil) {
      const m = await donemMaliyeti(q, c, c.yil, c.ay);
      for (const u of m.uyarilar) uyariSet.add(`(${c.ad}) ${u}`);
      toplamBrut = m.ozet.toplamBrutFarkKurus;
      toplamMaliyet = m.ozet.toplamIsverenMaliyetFarkKurus;
      maliyetCarpani = m.ozet.maliyetCarpani;
      sgkAsan = m.ozet.sgkTavanAsanSayisi;
      dilimAtlayan = m.ozet.gvDilimAtlayanSayisi;
    }
    ham.push({
      id: c.id,
      ad: c.ad,
      yil: c.yil,
      ay: c.ay,
      senaryo: c.senaryo,
      durum: c.durum,
      kuralMetni: kuralOzetiMetni(c),
      kisiSayisi: c.kisiSayisi,
      tutarliSayisi: pozitifler.length,
      eksikSayisi: c.eksikSayisi,
      toplamNetKurus: toplamNet,
      ortalamaNetKurus: pozitifler.length ? Math.round(toplamNet / pozitifler.length) : 0,
      ortancaNetKurus: ortanca(pozitifler),
      netFarkKurus: 0,
      netFarkYuzde: 0,
      toplamBrutFarkKurus: toplamBrut,
      toplamIsverenMaliyetFarkKurus: toplamMaliyet,
      maliyetCarpani,
      maliyetFarkKurus: maliyetDahil ? 0 : null,
      sgkTavanAsanSayisi: sgkAsan,
      gvDilimAtlayanSayisi: dilimAtlayan,
    });
  }
  const baz = ham[0]!;
  const satirlar = ham.map((s) => ({
    ...s,
    netFarkKurus: s.toplamNetKurus - baz.toplamNetKurus,
    netFarkYuzde: baz.toplamNetKurus > 0 ? Math.round(((s.toplamNetKurus - baz.toplamNetKurus) / baz.toplamNetKurus) * 1000) / 10 : null,
    maliyetFarkKurus: maliyetDahil && baz.toplamIsverenMaliyetFarkKurus !== null && s.toplamIsverenMaliyetFarkKurus !== null
      ? s.toplamIsverenMaliyetFarkKurus - baz.toplamIsverenMaliyetFarkKurus
      : null,
  }));
  return { bazId: baz.id, maliyetDahil, satirlar, uyarilar: [...uyariSet] };
}

/**
 * Net veya gerçek işveren maliyeti hedef bütçesine göre `olcekOnBinde` (1..100000) değerini çözer.
 * MALIYET modunda firma baz bordro bağlamı bir kez yüklenir; ikili arama tamamen bellek içi yapılır.
 */
export async function butceOlcegiCoz(
  q: Sorgulayici,
  calisma: PrimCalismasi,
  hedef: ButceHedefi,
): Promise<{ olcekOnBinde: number; sonucKurus: number; uyarilar: string[] }> {
  if (hedef.tur === "NET") {
    try {
      const r = netButceOlcegiHesapla(calisma, calisma.kisiler, hedef.tutarKurus);
      return { olcekOnBinde: r.olcekOnBinde, sonucKurus: r.toplamNetKurus, uyarilar: [] };
    } catch (e) {
      throw new HttpHatasi(422, "butce-hatasi", e instanceof Error ? e.message : String(e));
    }
  }

  // MALIYET hedefi: firma başına bağlam bir kez hazırlanır
  const kalem = PRIM_CALISMA_KALEMI[calisma.tur];
  const firmalar = new Map<number, number[]>();
  for (const k of calisma.kisiler) {
    let l = firmalar.get(k.firmaId);
    if (!l) { l = []; firmalar.set(k.firmaId, l); }
    l.push(k.personelId);
  }
  const baglamlar: Array<{ firmaId: number; hazir: BordroMaliyetBaglami }> = [];
  const uyariSet = new Set<string>();
  for (const [firmaId, pidler] of firmalar) {
    const hazir = await bordroMaliyetBaglamiHazirla(q, firmaId, calisma.yil, calisma.ay, pidler, kalem);
    for (const u of hazir.uyarilar) uyariSet.add(u);
    baglamlar.push({ firmaId, hazir });
  }

  const maliyetHesap = (olcek: number): number => {
    const cfg = { ...calisma, kurallar: { ...calisma.kurallar, olcekOnBinde: olcek } };
    const firmaTutarlari = new Map<number, Map<number, number>>();
    for (const k of calisma.kisiler) {
      const t = primCalismaTutari(cfg, k) ?? 0;
      if (t <= 0) continue;
      let m = firmaTutarlari.get(k.firmaId);
      if (!m) { m = new Map(); firmaTutarlari.set(k.firmaId, m); }
      m.set(k.personelId, t);
    }
    let toplam = 0;
    for (const { firmaId, hazir } of baglamlar) {
      const tutarlar = firmaTutarlari.get(firmaId);
      if (!tutarlar?.size) continue;
      const r = bordroEkOdemeMaliyetiHesapla(hazir, kalem, tutarlar);
      for (const s of r.satirlar) toplam += s.isverenMaliyetFarkKurus;
    }
    return toplam;
  };

  const kurallilar = calisma.kisiler.filter((k) => k.elleKurus === null);
  if (!kurallilar.length) {
    throw new HttpHatasi(422, "butce-hatasi", "Ölçeklenecek kurallı kişi yok (tüm tutarlar elle girilmiş)");
  }
  if (calisma.eksikSayisi > 0) {
    uyariSet.add(`${calisma.eksikSayisi} kişinin tutarı eksik olduğu için bütçe dağılımına dahil edilmedi.`);
  }

  const elleMaliyet = maliyetHesap(0);
  if (elleMaliyet > hedef.tutarKurus) {
    const tl = (elleMaliyet / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    throw new HttpHatasi(422, "butce-hatasi", `Elle girilen tutarların işveren maliyeti (${tl} ₺) hedef bütçeyi aşıyor.`);
  }

  const tabanMaliyet = maliyetHesap(1);
  if (tabanMaliyet > hedef.tutarKurus) {
    const tl = (tabanMaliyet / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    throw new HttpHatasi(422, "butce-hatasi", `Minimum ölçekte bile tahmini işveren maliyeti (${tl} ₺) hedef bütçeyi aşıyor.`);
  }

  let alt = 1, ust = 100_000, enIyi = 1, enIyiMaliyet = tabanMaliyet;
  // 1..100000 arası ikili arama en çok 17 adımda ±%0,01 hassasiyete ulaşır
  while (alt <= ust) {
    const orta = Math.floor((alt + ust) / 2);
    const m = maliyetHesap(orta);
    if (m <= hedef.tutarKurus) {
      enIyi = orta;
      enIyiMaliyet = m;
      alt = orta + 1;
    } else {
      ust = orta - 1;
    }
  }
  if (enIyi === 100_000 && enIyiMaliyet === elleMaliyet) {
    throw new HttpHatasi(422, "butce-hatasi", "Kurallı kişilerin tutarı 0 olduğu için hedef bütçeye ölçeklenemiyor.");
  }
  if (enIyi === 100_000 && enIyiMaliyet < hedef.tutarKurus) {
    uyariSet.add("Üst sınır/tavan nedeniyle hedef bütçeye tam ulaşılamadı; maksimum ölçek uygulandı.");
  }
  return { olcekOnBinde: enIyi, sonucKurus: enIyiMaliyet, uyarilar: [...uyariSet] };
}
