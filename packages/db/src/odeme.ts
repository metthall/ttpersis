/**
 * İkinci ödeme takibi (Faz 10a-2): tek bordro, iki ödeme.
 * - 1. ödeme ayın son günü (düz maaş + odeme_sirasi=1 ek ödemeler)
 * - 2. ödeme sonraki ayın başında (F.Mesai 1/2, FAZLA MESAİ, prim vb.; net fark = bordro son neti − 1. ödeme)
 * - Eksi farkta kişi bazında seçim: 196 avans kaydı ya da net ek ödemeyle tamamlama.
 */
import { bordroGetir, puantajKaydet, tanimlar } from "./bordro.js";
import { izinAvansKontrol } from "./izin.js";
import { denetle, ekle, sil } from "./kayitlar.js";
import { kurusa } from "./para.js";
import type {
  BordroSatiri, EksiKararTuru, OdemeAyi, OdemeEksiKarar, OdemeKalemDurumu, OdemeSatiri, OdemeSirasi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const iki = (n: number) => String(n).padStart(2, "0");
const ayinSonGunu = (yil: number, ay: number) => `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`;
export const sonrakiDonem = (yil: number, ay: number) => (ay === 12 ? `${yil + 1}-01` : `${yil}-${iki(ay + 1)}`);
const simdi = () => new Date().toISOString().slice(0, 23).replace("T", " ");

interface OdemeTanimiSatir {
  ad: string;
  net_mi: number;
  tekrar: number;
  odeme_sirasi: OdemeSirasi;
}

interface BordroOdemeSatiri {
  id: number;
  personel_id: number;
  yil: number;
  ay: number;
  istisnalar: string;
  birinci_kurus: number | null;
  birinci_zaman: string | null;
  birinci_kullanici: string | null;
  eksi_karar: EksiKararTuru | null;
  avans_id: number | null;
  tamamla_kalem: string | null;
  tamamla_kurus: number | null;
  karar_zaman: string | null;
  karar_kullanici: string | null;
}

const VARSAYILAN_IKINCI = new Set(["F.MESAİ 1", "F.MESAİ 2"]);

function istisnalarCoz(json: string | null | undefined): Record<string, OdemeSirasi> {
  if (!json) return {};
  try {
    const obj = JSON.parse(json) as Record<string, unknown>;
    const out: Record<string, OdemeSirasi> = {};
    for (const [k, v] of Object.entries(obj)) if (v === 1 || v === 2) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

function kayitOku(vt: Veritabani, personelId: number, yil: number, ay: number): BordroOdemeSatiri | undefined {
  return vt.tek<BordroOdemeSatiri>(
    "SELECT * FROM bordro_odeme WHERE personel_id = :p AND yil = :y AND ay = :a",
    { p: personelId, y: yil, a: ay });
}

function kalemVarsayilani(ad: string, tanimMap: Map<string, OdemeTanimiSatir>): OdemeSirasi {
  if (VARSAYILAN_IKINCI.has(ad)) return 2;
  return tanimMap.get(ad)?.odeme_sirasi ?? 1;
}

function kisiKalemleri(satirlar: BordroSatiri[], tanimMap: Map<string, OdemeTanimiSatir>, istisnalar: Record<string, OdemeSirasi>): OdemeKalemDurumu[] {
  const netToplam = new Map<string, number>();
  for (const s of satirlar) {
    const kalemler = (s.sonuc?.kalemler as Array<{ ad: string; net: string }> | undefined) ?? [];
    for (const k of kalemler) {
      const kr = kurusa(k.net);
      if (kr <= 0) continue;
      netToplam.set(k.ad, (netToplam.get(k.ad) ?? 0) + kr);
    }
  }
  return [...netToplam.entries()].map(([ad, netKurus]) => {
    const varsayilan = kalemVarsayilani(ad, tanimMap);
    const sira = istisnalar[ad] ?? varsayilan;
    return { ad, netKurus, varsayilan, sira, degisti: sira !== varsayilan };
  });
}

function kisileriGrupla(satirlar: BordroSatiri[]): Map<number, BordroSatiri[]> {
  const m = new Map<number, BordroSatiri[]>();
  for (const s of satirlar) {
    const l = m.get(s.personelId);
    if (l) l.push(s);
    else m.set(s.personelId, [s]);
  }
  return m;
}

/** Firma-ay için 1. ve 2. ödeme durumu (yazmaz; okuma iş parçacığında da çalışır). */
export function odemeAyi(vt: Veritabani, firmaId: number, yil: number, ay: number): OdemeAyi {
  const donem = `${yil}-${iki(ay)}`;
  const bordro = bordroGetir(vt, firmaId, yil, ay);
  const tanimMap = tanimlar<OdemeTanimiSatir>(vt, "odeme_tanimi", firmaId, donem);
  const netOdemeKalemleri = [...tanimMap.values()].filter((t) => t.net_mi === 1).map((t) => t.ad);
  const kayitlar = new Map(vt.tum<BordroOdemeSatiri>(
    "SELECT o.* FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = :f AND o.yil = :y AND o.ay = :a",
    { f: firmaId, y: yil, a: ay }).map((r) => [r.personel_id, r]));
  const siciller = new Map(vt.tum<{ id: number; sicil_no: string | null }>(
    "SELECT id, sicil_no FROM personel WHERE firma_id = :f", { f: firmaId }).map((p) => [p.id, p.sicil_no ?? ""]));
  const avansMap = new Map(vt.tum<{ id: number; kesinti_donemi: string; tutar_kurus: number }>(
    `SELECT a.id, a.kesinti_donemi, a.tutar_kurus FROM avans a
     JOIN bordro_odeme o ON o.avans_id = a.id
     JOIN personel p ON p.id = o.personel_id
     WHERE p.firma_id = :f AND o.yil = :y AND o.ay = :a`,
    { f: firmaId, y: yil, a: ay }).map((a) => [a.id, a]));

  const satirlar: OdemeSatiri[] = [];
  for (const [personelId, grup] of kisileriGrupla(bordro.satirlar)) {
    const son = grup.find((x) => x.istihdamId === null) ?? grup.at(-1)!;
    const sonNetKurus = grup.reduce((t, s) => t + (s.sonuc ? kurusa(String(s.sonuc.netOdenecek)) : 0), 0);
    const kayit = kayitlar.get(personelId);
    const istisnalar = istisnalarCoz(kayit?.istisnalar);
    const kalemler = kisiKalemleri(grup, tanimMap, istisnalar);
    const ikinciKalemNetKurus = kalemler.filter((k) => k.sira === 2).reduce((t, k) => t + k.netKurus, 0);
    const onerilenBirinciKurus = Math.max(0, sonNetKurus - ikinciKalemNetKurus);
    const birinciKurus = kayit?.birinci_kurus ?? null;
    const ikinciKurus = birinciKurus !== null ? sonNetKurus - birinciKurus : sonNetKurus - onerilenBirinciKurus;

    let eksiKarar: OdemeEksiKarar | null = null;
    if (kayit?.eksi_karar) {
      const avans = kayit.avans_id ? avansMap.get(kayit.avans_id) : undefined;
      const guncel = kayit.eksi_karar === "AVANS"
        ? birinciKurus !== null && ikinciKurus < 0 && !!avans && avans.tutar_kurus === -ikinciKurus
        : birinciKurus !== null && ikinciKurus >= 0;
      eksiKarar = {
        tur: kayit.eksi_karar,
        avansId: kayit.avans_id,
        avansKesintiDonemi: avans?.kesinti_donemi ?? null,
        avansTutarKurus: avans?.tutar_kurus ?? null,
        tamamlaKalem: kayit.tamamla_kalem,
        tamamlaKurus: kayit.tamamla_kurus,
        zaman: kayit.karar_zaman,
        kullanici: kayit.karar_kullanici,
        guncel,
      };
    }
    const cozulmemisEksi = birinciKurus !== null && ikinciKurus < 0 && !(eksiKarar?.tur === "AVANS" && eksiKarar.guncel);
    satirlar.push({
      personelId,
      sicil: siciller.get(personelId) ?? "",
      ad: `${son.ad} ${son.soyad}`,
      subeAdi: son.subeAdi,
      sonNetKurus,
      kalemler,
      ikinciKalemNetKurus,
      onerilenBirinciKurus,
      birinciKurus,
      birinciZaman: kayit?.birinci_zaman ?? null,
      birinciKullanici: kayit?.birinci_kullanici ?? null,
      ikinciKurus,
      eksiKarar,
      cozulmemisEksi,
      istisnaSayisi: kalemler.filter((k) => k.degisti).length,
    });
  }
  satirlar.sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  return { firmaId, yil, ay, bordroKilitli: bordro.durum === "KİLİTLİ", netOdemeKalemleri, satirlar };
}

function personelDenetle(vt: Veritabani, firmaId: number, personelId: number): void {
  const p = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :id", { id: personelId });
  if (!p || p.firma_id !== firmaId) throw new Error("Personel bu firmada bulunamadı");
}

function kilitKontrol(vt: Veritabani, firmaId: number, yil: number, ay: number): void {
  const b = bordroGetir(vt, firmaId, yil, ay);
  if (b.durum === "KİLİTLİ") throw new Error("Bu ayın bordrosu kilitli; önce kilidi açın");
}

/** Kişi-ay bazında bir ek ödemenin 1./2. ödeme dilimini değiştirir (`null` = varsayılana dön). */
export function odemeKalemSirasiDegistir(
  vt: Veritabani, firmaId: number, yil: number, ay: number, personelId: number, kalemAdi: string, sira: OdemeSirasi | null,
): void {
  if (sira !== null && sira !== 1 && sira !== 2) throw new Error("Ödeme sırası 1 ya da 2 olmalı");
  vt.islem(() => {
    personelDenetle(vt, firmaId, personelId);
    kilitKontrol(vt, firmaId, yil, ay);
    const eski = kayitOku(vt, personelId, yil, ay);
    if (eski?.birinci_kurus !== null && eski?.birinci_kurus !== undefined) {
      throw new Error("1. ödemesi sabitlenmiş personelde ödeme zamanı değiştirilemez; önce kilidi açın");
    }
    const tanimMap = tanimlar<OdemeTanimiSatir>(vt, "odeme_tanimi", firmaId, `${yil}-${iki(ay)}`);
    const varsayilan = kalemVarsayilani(kalemAdi, tanimMap);
    const ist = istisnalarCoz(eski?.istisnalar);
    if (sira === null || sira === varsayilan) delete ist[kalemAdi];
    else ist[kalemAdi] = sira;
    const json = JSON.stringify(ist);
    if (eski) {
      vt.calistir("UPDATE bordro_odeme SET istisnalar = :i WHERE id = :id", { i: json, id: eski.id });
      denetle(vt, "bordro_odeme", eski.id, "GÜNCELLE", { istisnalar: eski.istisnalar }, { istisnalar: json });
    } else if (Object.keys(ist).length > 0) {
      const id = vt.calistir(
        "INSERT INTO bordro_odeme (personel_id, yil, ay, istisnalar) VALUES (:p, :y, :a, :i)",
        { p: personelId, y: yil, a: ay, i: json }).sonId;
      denetle(vt, "bordro_odeme", id, "EKLE", undefined, { personel_id: personelId, yil, ay, istisnalar: json });
    }
  });
}

/** Seçilen kişilerin 1. ödemesini sabitler (tutar verilmezse önerilen 1. ödeme tutarı alınır). */
export function odemeBirinciSabitle(
  vt: Veritabani, firmaId: number, yil: number, ay: number, kayitlar: ReadonlyArray<{ personelId: number; tutarKurus?: number }>,
): { sabitlenen: number; toplamKurus: number } {
  if (!kayitlar.length) return { sabitlenen: 0, toplamKurus: 0 };
  return vt.islem(() => {
    kilitKontrol(vt, firmaId, yil, ay);
    const mevcut = odemeAyi(vt, firmaId, yil, ay);
    const harita = new Map(mevcut.satirlar.map((s) => [s.personelId, s]));
    const zaman = simdi();
    let sabitlenen = 0;
    let toplamKurus = 0;
    for (const k of kayitlar) {
      const s = harita.get(k.personelId);
      if (!s) throw new Error(`Personel #${k.personelId} bu ayın bordrosunda yok`);
      const tutar = k.tutarKurus ?? s.onerilenBirinciKurus;
      if (!Number.isInteger(tutar) || tutar < 0) throw new Error(`${s.ad}: 1. ödeme tutarı geçersiz`);
      const eski = kayitOku(vt, k.personelId, yil, ay);
      if (eski) {
        vt.calistir(
          "UPDATE bordro_odeme SET birinci_kurus = :t, birinci_zaman = :z, birinci_kullanici = :u WHERE id = :id",
          { t: tutar, z: zaman, u: vt.kullanici, id: eski.id });
        denetle(vt, "bordro_odeme", eski.id, "GÜNCELLE", { birinci_kurus: eski.birinci_kurus }, { birinci_kurus: tutar });
      } else {
        const id = vt.calistir(
          "INSERT INTO bordro_odeme (personel_id, yil, ay, birinci_kurus, birinci_zaman, birinci_kullanici) VALUES (:p, :y, :a, :t, :z, :u)",
          { p: k.personelId, y: yil, a: ay, t: tutar, z: zaman, u: vt.kullanici }).sonId;
        denetle(vt, "bordro_odeme", id, "EKLE", undefined, { personel_id: k.personelId, yil, ay, birinci_kurus: tutar });
      }
      sabitlenen++;
      toplamKurus += tutar;
    }
    return { sabitlenen, toplamKurus };
  });
}

function eksiKararTemizle(vt: Veritabani, firmaId: number, yil: number, ay: number, kayit: BordroOdemeSatiri): boolean {
  if (!kayit.eksi_karar) return false;
  if (kayit.eksi_karar === "AVANS" && kayit.avans_id !== null) {
    izinAvansKontrol(vt, "avans", null, null, kayit.avans_id);
    sil(vt, "avans", kayit.avans_id);
  }
  if (kayit.eksi_karar === "TAMAMLA" && kayit.tamamla_kalem && kayit.tamamla_kurus) {
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    const bs = bordro.satirlar.find((s) => s.personelId === kayit.personel_id && s.istihdamId === null);
    if (bs) {
      const mevcut = bs.puantaj.odemeler[kayit.tamamla_kalem] ?? 0;
      const kalan = Math.max(0, mevcut - kayit.tamamla_kurus);
      const odemeler = { ...bs.puantaj.odemeler };
      if (kalan > 0) odemeler[kayit.tamamla_kalem] = kalan;
      else delete odemeler[kayit.tamamla_kalem];
      puantajKaydet(vt, firmaId, yil, ay, [{
        personelId: kayit.personel_id, istihdamId: null, puantaj: { ...bs.puantaj, odemeler },
      }]);
    }
  }
  vt.calistir(
    "UPDATE bordro_odeme SET eksi_karar = NULL, avans_id = NULL, tamamla_kalem = NULL, tamamla_kurus = NULL, karar_zaman = NULL, karar_kullanici = NULL WHERE id = :id",
    { id: kayit.id });
  denetle(vt, "bordro_odeme", kayit.id, "GÜNCELLE",
    { eksi_karar: kayit.eksi_karar, avans_id: kayit.avans_id, tamamla_kalem: kayit.tamamla_kalem, tamamla_kurus: kayit.tamamla_kurus },
    { eksi_karar: null });
  return true;
}

/** 1. ödeme kilidini açar (varsa önce eksi fark kararını da temizler). */
export function odemeBirinciAc(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[]): { acilan: number } {
  const tekil = [...new Set(personelIdler)];
  if (!tekil.length) return { acilan: 0 };
  return vt.islem(() => {
    kilitKontrol(vt, firmaId, yil, ay);
    let acilan = 0;
    for (const pid of tekil) {
      personelDenetle(vt, firmaId, pid);
      const eski = kayitOku(vt, pid, yil, ay);
      if (!eski || eski.birinci_kurus === null) continue;
      eksiKararTemizle(vt, firmaId, yil, ay, eski);
      vt.calistir("UPDATE bordro_odeme SET birinci_kurus = NULL, birinci_zaman = NULL, birinci_kullanici = NULL WHERE id = :id", { id: eski.id });
      denetle(vt, "bordro_odeme", eski.id, "GÜNCELLE", { birinci_kurus: eski.birinci_kurus }, { birinci_kurus: null });
      acilan++;
    }
    return { acilan };
  });
}

/** Eksi 2. ödeme farkını çözer: 196 avans kaydı açar ya da net ek ödemeyle tamamlar. */
export function odemeEksiCoz(
  vt: Veritabani, firmaId: number, yil: number, ay: number,
  secim: { personelId: number; tur: "AVANS"; kesintiDonemi?: string } | { personelId: number; tur: "TAMAMLA"; kalem?: string },
): void {
  vt.islem(() => {
    personelDenetle(vt, firmaId, secim.personelId);
    kilitKontrol(vt, firmaId, yil, ay);
    const kayit = kayitOku(vt, secim.personelId, yil, ay);
    if (!kayit || kayit.birinci_kurus === null) throw new Error("Önce 1. ödemeyi sabitleyin");

    eksiKararTemizle(vt, firmaId, yil, ay, kayit);
    const durum = odemeAyi(vt, firmaId, yil, ay).satirlar.find((s) => s.personelId === secim.personelId);
    if (!durum) throw new Error("Personel bu ayın bordrosunda yok");
    if (durum.ikinciKurus >= 0) throw new Error("Kişinin 2. ödeme farkı eksi değil");

    const zaman = simdi();
    if (secim.tur === "AVANS") {
      const kesintiDonemi = secim.kesintiDonemi?.trim() || sonrakiDonem(yil, ay);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(kesintiDonemi)) throw new Error("Kesinti ayı YYYY-AA biçiminde olmalı");
      const avansVerisi = {
        personel_id: secim.personelId, tarih: ayinSonGunu(yil, ay), tutar_kurus: -durum.ikinciKurus,
        kesinti_donemi: kesintiDonemi, aciklama: `${yil}/${iki(ay)} 2. ödeme eksi farkı (196 avans)`,
      };
      izinAvansKontrol(vt, "avans", null, avansVerisi);
      const avansId = ekle(vt, "avans", avansVerisi);
      vt.calistir(
        `UPDATE bordro_odeme SET eksi_karar = 'AVANS', avans_id = :a, tamamla_kalem = NULL, tamamla_kurus = NULL,
           karar_zaman = :z, karar_kullanici = :u WHERE id = :id`,
        { a: avansId, z: zaman, u: vt.kullanici, id: kayit.id });
      denetle(vt, "bordro_odeme", kayit.id, "GÜNCELLE", undefined, { eksi_karar: "AVANS", avans_id: avansId, tutar_kurus: avansVerisi.tutar_kurus });
      return;
    }

    const kalem = secim.kalem?.trim() || "EK ÖDEME";
    const tanimMap = tanimlar<OdemeTanimiSatir>(vt, "odeme_tanimi", firmaId, `${yil}-${iki(ay)}`);
    const tanim = tanimMap.get(kalem);
    if (!tanim || tanim.net_mi !== 1) throw new Error(`"${kalem}" net ödeme tanımı değil veya bulunamadı`);

    const bordro = bordroGetir(vt, firmaId, yil, ay);
    const bs = bordro.satirlar.find((s) => s.personelId === secim.personelId && s.istihdamId === null);
    if (!bs) throw new Error("Personelin bu ayda düzenlenebilir bordro satırı yok");

    const taban = bs.puantaj.odemeler[kalem] ?? 0;
    const elleTekrar = new Set(bs.puantaj.elleTekrar ?? []);
    if (tanim.tekrar === 1) elleTekrar.add(`o:${kalem}`);

    let eklenen = -durum.ikinciKurus;
    let kapandi = false;
    for (let adim = 0; adim < 8; adim++) {
      const odemeler = { ...bs.puantaj.odemeler, [kalem]: taban + eklenen };
      puantajKaydet(vt, firmaId, yil, ay, [{
        personelId: secim.personelId, istihdamId: null,
        puantaj: { ...bs.puantaj, odemeler, elleTekrar: [...elleTekrar] },
      }]);
      const yeniSonNet = bordroGetir(vt, firmaId, yil, ay).satirlar
        .filter((s) => s.personelId === secim.personelId)
        .reduce((t, s) => t + (s.sonuc ? kurusa(String(s.sonuc.netOdenecek)) : 0), 0);
      const fark = kayit.birinci_kurus - yeniSonNet;
      if (fark <= 0) {
        kapandi = true;
        break;
      }
      eklenen += fark;
    }
    if (!kapandi) throw new Error("Kesintiler nedeniyle tamamlama tutarı yakınsamadı");

    vt.calistir(
      `UPDATE bordro_odeme SET eksi_karar = 'TAMAMLA', avans_id = NULL, tamamla_kalem = :k, tamamla_kurus = :t,
         karar_zaman = :z, karar_kullanici = :u WHERE id = :id`,
      { k: kalem, t: eklenen, z: zaman, u: vt.kullanici, id: kayit.id });
    denetle(vt, "bordro_odeme", kayit.id, "GÜNCELLE", undefined, { eksi_karar: "TAMAMLA", tamamla_kalem: kalem, tamamla_kurus: eklenen });
  });
}

/** Eksi fark kararını geri alır (varsa açılan avans ya da ek ödeme tutarını kaldırır). */
export function odemeEksiGeriAl(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[]): { geriAlinan: number } {
  const tekil = [...new Set(personelIdler)];
  if (!tekil.length) return { geriAlinan: 0 };
  return vt.islem(() => {
    kilitKontrol(vt, firmaId, yil, ay);
    let geriAlinan = 0;
    for (const pid of tekil) {
      personelDenetle(vt, firmaId, pid);
      const kayit = kayitOku(vt, pid, yil, ay);
      if (kayit && eksiKararTemizle(vt, firmaId, yil, ay, kayit)) geriAlinan++;
    }
    return { geriAlinan };
  });
}

/** Çözülmemiş eksi 2. ödeme farkı varsa bordro kilitlemeyi engeller. */
export function odemeKilitKontrol(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler?: readonly number[]): void {
  const varMi = vt.tek<{ n: number }>(
    `SELECT 1 AS n FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id
     WHERE p.firma_id = :f AND o.yil = :y AND o.ay = :a AND o.birinci_kurus IS NOT NULL LIMIT 1`,
    { f: firmaId, y: yil, a: ay });
  if (!varMi) return;
  const sorunlu = odemeAyi(vt, firmaId, yil, ay).satirlar.filter((s) => s.cozulmemisEksi && (!personelIdler || personelIdler.includes(s.personelId)));
  if (sorunlu.length) {
    throw new Error(`${sorunlu[0]!.ad}${sorunlu.length > 1 ? ` ve ${sorunlu.length - 1} kişi` : ""}: 2. ödeme farkı eksi; kilitlemeden önce Ödeme takibi'nden 196 avans ya da ek ödemeyle tamamlama seçin.`);
  }
}
