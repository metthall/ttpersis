/**
 * Yan Haklar > Multinet / Yemek Kartı (Faz 6.1, şema v37). İzole modül: Puantaj/PDKS ve personelden okur, bordroya YAZMAZ.
 * Kararlar (kullanıcı, 19.12.2026): yükleme puantaj bazlı ve kişinin SGK'lı olduğu firmaya göre; istisna kontrolü yok;
 * kart numarası saklanmaz; yemekhane yok; mahsup bakiyesi manuel tek kalem; yalnız kendi yüklediğimiz bakiye izlenir.
 *   Mağaza:       seçilen puantaj ayının fiili günü × aynı ayın yemek tarifesi. Onay ay bitince açılır.
 *   Merkez/Depo:  ön ödemeli net sabit (10.000 ₺).
 *   Yol:          min(günlük × gün, üst sınır), bölge tarifesine göre; mağazada lokasyonun iline göre.
 * Hesap öneridir; ONAYLI olunca donar. Tüm tutarlar kuruş (tam sayı).
 * AÇIK: Merkez/Depo yolu (kişiye ek kalem), ay ortası giriş/çıkışta takvim günü, erken ayrılış uzlaştırması, yükleme Excel'i.
 */
import { denetle } from "./kayitlar.js";
import { maliyetYanHakKaydet, maliyetYanHakListe } from "./muhasebe.js";
import { puantajAyi } from "./puantaj.js";
import { ayHesapla } from "./puantaj-hesap.js";
import type {
  LokasyonBirim, YanHakTarifeSatiri, YemekBakiyeSatiri, YemekGrubu, YemekYuklemeOzeti, YemekYuklemeSatiri, YolBolgesi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const iki = (n: number) => String(n).padStart(2, "0");
const simdi = () => new Date().toISOString().slice(0, 23).replace("T", " ");

/** Lokasyon ilinden yol bölgesi; tarifesi olmayan il için "" (yol verilmez). */
export function yolBolgesiBul(il: string | null | undefined): YolBolgesi | "" {
  const s = (il ?? "").trim().toLocaleUpperCase("tr-TR").replace(/İ/g, "I");
  if (s === "ISTANBUL") return "ISTANBUL";
  if (s === "ANKARA") return "ANKARA";
  if (s === "IZMIR") return "IZMIR";
  if (s === "BURSA") return "BURSA";
  return "";
}

/** Lokasyon biriminden yemek grubu; mağaza ve bölge dışı birimler için null. */
export function yemekGrubuBul(birim: LokasyonBirim | null | undefined): YemekGrubu | null {
  if (birim === "MERKEZ" || birim === "DEPO") return "MERKEZ_DEPO";
  if (birim === "MAĞAZA" || birim == null) return "MAGAZA";
  return null;
}

/** yol = min(günlük × gün, aylık üst sınır) */
export function yolTutari(gunlukKurus: number, gun: number, ustSinirKurus: number | null): number {
  const ham = gunlukKurus * Math.max(0, gun);
  return ustSinirKurus == null ? ham : Math.min(ham, ustSinirKurus);
}

interface TarifeSatiriDb {
  id: number; kalem: "YEMEK" | "YOL"; grup: string; bolge: string; gecerlilik_bas: string;
  gunluk_kurus: number; ust_sinir_kurus: number | null; sabit_kurus: number | null; aciklama: string | null;
}

export function yanHakTarifeListe(vt: Veritabani): YanHakTarifeSatiri[] {
  return vt.tum<TarifeSatiriDb>("SELECT * FROM yan_hak_tarife ORDER BY kalem, grup, bolge, gecerlilik_bas DESC").map((r) => ({
    id: r.id, kalem: r.kalem, grup: r.grup as YemekGrubu | "", bolge: r.bolge as YolBolgesi | "", gecerlilikBas: r.gecerlilik_bas,
    gunlukKurus: r.gunluk_kurus, ustSinirKurus: r.ust_sinir_kurus, sabitKurus: r.sabit_kurus, aciklama: r.aciklama,
  }));
}

/** Dönemin ilk gününde geçerli tarife (geçmiş aylar kendi tarifesiyle kalır). */
function tarifeBul(liste: YanHakTarifeSatiri[], kalem: "YEMEK" | "YOL", grup: string, bolge: string, tarih: string): YanHakTarifeSatiri | null {
  return liste
    .filter((t) => t.kalem === kalem && t.grup === grup && t.bolge === bolge && t.gecerlilikBas <= tarih)
    .sort((a, b) => b.gecerlilikBas.localeCompare(a.gecerlilikBas))[0] ?? null;
}

export function yanHakTarifeKaydet(vt: Veritabani, t: Omit<YanHakTarifeSatiri, "id">): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.gecerlilikBas)) throw new Error("Geçerlilik tarihi YYYY-AA-GG olmalı");
  for (const v of [t.gunlukKurus, t.ustSinirKurus ?? 0, t.sabitKurus ?? 0]) {
    if (!Number.isInteger(v) || v < 0) throw new Error("Tarife tutarları kuruş cinsinden, negatif olmayan tam sayı olmalı");
  }
  return vt.islem(() => {
    const var_ = vt.tek<{ id: number }>(
      "SELECT id FROM yan_hak_tarife WHERE kalem = :k AND grup = :g AND bolge = :b AND gecerlilik_bas = :d",
      { k: t.kalem, g: t.grup, b: t.bolge, d: t.gecerlilikBas });
    const p = { k: t.kalem, g: t.grup, b: t.bolge, d: t.gecerlilikBas, gun: t.gunlukKurus, ust: t.ustSinirKurus, sab: t.sabitKurus, a: t.aciklama };
    if (var_) {
      const eski = vt.tek("SELECT * FROM yan_hak_tarife WHERE id = :id", { id: var_.id });
      vt.calistir("UPDATE yan_hak_tarife SET gunluk_kurus = :gun, ust_sinir_kurus = :ust, sabit_kurus = :sab, aciklama = :a WHERE id = :id", { ...p, id: var_.id });
      denetle(vt, "yan_hak_tarife", var_.id, "GÜNCELLE", eski, t);
      return var_.id;
    }
    const { sonId } = vt.calistir(
      `INSERT INTO yan_hak_tarife (kalem, grup, bolge, gecerlilik_bas, gunluk_kurus, ust_sinir_kurus, sabit_kurus, aciklama)
       VALUES (:k, :g, :b, :d, :gun, :ust, :sab, :a)`, p);
    denetle(vt, "yan_hak_tarife", sonId, "EKLE", undefined, t);
    return sonId;
  });
}

interface KayitliYukleme {
  id: number; personel_id: number; grup: YemekGrubu; fiili_gun: number; yemek_kurus: number; yol_bolge: string; yol_gun: number;
  yol_kurus: number; toplam_kurus: number; mahsup_kurus: number; yuklenecek_kurus: number; durum: "ONERI" | "ONAYLI";
}

/** Puantaj silinse bile önceden kaydedilen mahsup ve onaylara ulaşılabilsin. */
export function yemekDonemleri(vt: Veritabani, firmaId: number): string[] {
  return vt.tum<{ donem: string }>(
    `SELECT substr(b.tarih, 1, 7) AS donem FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
       WHERE k.firma_id = :f AND b.tarih >= '2026-01-01'
     UNION
     SELECT substr(d.tarih, 1, 7) FROM pdks_duzeltme d JOIN pdks_kisi k ON k.id = d.kisi_id
       WHERE k.firma_id = :f AND d.tarih >= '2026-01-01'
     UNION
     SELECT printf('%04d-%02d', yil, ay) FROM yemek_yukleme WHERE firma_id = :f AND yil >= 2026
     ORDER BY donem DESC`, { f: firmaId }).map((r) => r.donem);
}

/** Gelecek günlerin basımları ve düzeltmeleri önizlemeye girmez. */
function fiiliGunler(vt: Veritabani, firmaId: number, yil: number, ay: number, bugun: Date) {
  const p = puantajAyi(vt, firmaId, yil, ay);
  const ayFarki = (bugun.getFullYear() - yil) * 12 + bugun.getMonth() + 1 - ay;
  const sinir = ayFarki < 0 ? 0 : ayFarki === 0 ? bugun.getDate() : p.gunSayisi;
  const gunler = new Map<number, number>();
  let sonGun = 0;
  for (const k of p.kisiler) {
    let son = sinir;
    while (son > 0 && !k.gunler[son - 1]) son--;
    if (!son) continue;
    sonGun = Math.max(sonGun, son);
    if (k.personelId == null) continue;
    const cg = ayHesapla(k.gunler.slice(0, son), p.kurallar).cg;
    gunler.set(k.personelId, (gunler.get(k.personelId) ?? 0) + cg);
  }
  return { gunler, sonGun, gunSayisi: p.gunSayisi, ayBitti: ayFarki > 0 };
}

/**
 * Aylık yükleme önerisi. ONAYLI satırlar kayıtlı haliyle gelir (donar); diğerleri güncel puantaj ve tarifeyle yeniden hesaplanır,
 * kayıtlı mahsup bakiyesi korunur. Yazmaz.
 */
export function yemekYuklemeHesapla(vt: Veritabani, firmaId: number, yil: number, ay: number): YemekYuklemeOzeti {
  if (!Number.isInteger(yil) || !Number.isInteger(ay) || ay < 1 || ay > 12) throw new Error("Dönem geçersiz");
  if (yil < 2026) throw new Error("Multinet için 2026 ve sonrasından bir puantaj seçin.");
  const puantajDonemi = `${yil}-${iki(ay)}`;
  const ilk = `${puantajDonemi}-01`;
  const fiili = fiiliGunler(vt, firmaId, yil, ay, new Date());
  const son = `${puantajDonemi}-${iki(fiili.gunSayisi)}`;
  const ilkOnay = new Date(yil, ay, 1);
  const tarifeler = yanHakTarifeListe(vt);
  const kayitli = new Map(vt.tum<KayitliYukleme>(
    "SELECT * FROM yemek_yukleme WHERE firma_id = :f AND yil = :y AND ay = :a", { f: firmaId, y: yil, a: ay }).map((r) => [r.personel_id, r]));

  const kisiler = vt.tum<{
    id: number; sicil_no: string | null; ad: string; soyad: string; lokasyon_id: number | null; lokasyon_kod: string | null; lokasyon_ad: string | null; sube_kod: string | null;
    birim: LokasyonBirim | null; il: string | null; isten_cikis: string | null;
  }>(
    `SELECT p.id, p.sicil_no, p.ad, p.soyad, p.isten_cikis, p.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad, s.kod AS sube_kod, l.birim, l.il
     FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN sube s ON s.id = p.sube_id
     WHERE p.firma_id = :f AND p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :ilk
       OR p.id IN (SELECT personel_id FROM pdks_kisi WHERE firma_id = :f))
     ORDER BY l.kod, p.ad, p.soyad`, { f: firmaId, ilk, son });

  const genel: string[] = [];
  if (!fiili.sonGun) genel.push(`${puantajDonemi} puantajı yok. Mağaza için yemek ve yol tutarı hesaplanamadı.`);
  else if (fiili.ayBitti && fiili.sonGun < fiili.gunSayisi) {
    genel.push(`Son puantaj kaydı ${iki(fiili.sonGun)}.${iki(ay)}.${yil}. Onaylamadan önce kalan günleri kontrol edin.`);
  }
  const satirlar: YemekYuklemeSatiri[] = [];
  let eskiKayit = 0;
  for (const k of kisiler) {
    const grup = yemekGrubuBul(k.birim);
    const ad = `${k.ad} ${k.soyad}`;
    if (!grup) continue; // bölge/diğer birimler yemek kartı almaz
    if (k.isten_cikis && k.isten_cikis < ilk) {
      if (grup === "MAGAZA" && (fiili.gunler.get(k.id) ?? 0) > 0) eskiKayit++;
      continue;
    }
    const kay = kayitli.get(k.id);
    if (kay?.durum === "ONAYLI") {
      satirlar.push({
        personelId: k.id, sicilNo: k.sicil_no, ad, lokasyonId: k.lokasyon_id, lokasyonKod: k.lokasyon_kod, lokasyonAd: k.lokasyon_ad, subeKod: k.sube_kod, grup: kay.grup,
        fiiliGun: kay.grup === "MAGAZA" ? kay.fiili_gun : null, yemekKurus: kay.yemek_kurus, yolBolge: kay.yol_bolge as YolBolgesi | "",
        yolGun: kay.yol_gun, yolKurus: kay.yol_kurus, toplamKurus: kay.toplam_kurus, mahsupKurus: kay.mahsup_kurus,
        yuklenecekKurus: kay.yuklenecek_kurus, durum: "ONAYLI", uyarilar: [],
      });
      continue;
    }
    const uyarilar: string[] = [];
    const ayIcindeAyrildi = !!k.isten_cikis && k.isten_cikis <= son;
    if (ayIcindeAyrildi) uyarilar.push("Bu ay işten ayrıldı. Onay için ayrıca seçin.");
    let fiiliGun: number | null = null;
    let yemek = 0;
    const yemekTarife = tarifeBul(tarifeler, "YEMEK", grup, "", ilk);
    if (!yemekTarife) uyarilar.push("Yemek tarifesi yok");
    if (grup === "MAGAZA") {
      fiiliGun = fiili.gunler.get(k.id) ?? null;
      if (fiiliGun == null) uyarilar.push("Seçilen puantajda kişi yok");
      yemek = (yemekTarife?.gunlukKurus ?? 0) * (fiiliGun ?? 0);
    } else {
      yemek = yemekTarife?.sabitKurus ?? 0;
    }
    let yolBolge: YolBolgesi | "" = "";
    let yolKurus = 0;
    const yolGun = grup === "MAGAZA" ? (fiiliGun ?? 0) : 0;
    if (grup === "MAGAZA") {
      yolBolge = yolBolgesiBul(k.il);
      const t = yolBolge ? tarifeBul(tarifeler, "YOL", "", yolBolge, ilk) : null;
      if (t) yolKurus = yolTutari(t.gunlukKurus, yolGun, t.ustSinirKurus);
    }
    const toplam = yemek + yolKurus;
    const mahsup = kay?.mahsup_kurus ?? 0;
    satirlar.push({
      personelId: k.id, sicilNo: k.sicil_no, ad, lokasyonId: k.lokasyon_id, lokasyonKod: k.lokasyon_kod, lokasyonAd: k.lokasyon_ad, subeKod: k.sube_kod, grup, fiiliGun,
      yemekKurus: yemek, yolBolge, yolGun, yolKurus, toplamKurus: toplam, mahsupKurus: mahsup,
      yuklenecekKurus: Math.max(toplam - mahsup, 0), durum: "ONERI", ayIcindeAyrildi, uyarilar,
    });
  }
  if (eskiKayit) genel.push(`${eskiKayit} kişinin puantajı daha önce kapanmış personel kayıtlarına bağlı. Bu kişiler toplama dahil edilmedi. PDKS eşleşmelerini kontrol edin.`);
  const topla = (f: (s: YemekYuklemeSatiri) => number) => satirlar.reduce((a, s) => a + f(s), 0);
  return {
    firmaId, yil, ay, puantajDonemi, puantajVar: fiili.sonGun > 0, satirlar,
    puantajSonTarih: fiili.sonGun ? `${puantajDonemi}-${iki(fiili.sonGun)}` : null,
    onayEngeli: fiili.ayBitti ? null : `Onay verilemez. Puantaj ayı henüz bitmedi. İlk onay tarihi 01.${iki(ilkOnay.getMonth() + 1)}.${ilkOnay.getFullYear()}.`,
    toplamYemekKurus: topla((s) => s.yemekKurus), toplamYolKurus: topla((s) => s.yolKurus),
    toplamMahsupKurus: topla((s) => s.mahsupKurus), toplamYuklenecekKurus: topla((s) => s.yuklenecekKurus), uyarilar: genel,
  };
}

/** İçerdeki bakiyeyi (mahsup) kaydeder; yalnız ONERI satırında. Onaylı yükleme önce geri alınmalı. */
export function yemekMahsupKaydet(vt: Veritabani, firmaId: number, personelId: number, yil: number, ay: number, mahsupKurus: number): void {
  if (!Number.isInteger(mahsupKurus) || mahsupKurus < 0) throw new Error("Mahsup bakiyesi kuruş cinsinden, negatif olmayan tam sayı olmalı");
  const ozet = yemekYuklemeHesapla(vt, firmaId, yil, ay);
  const s = ozet.satirlar.find((x) => x.personelId === personelId);
  if (!s) throw new Error("Kişi bu dönemin yükleme listesinde yok");
  if (s.durum === "ONAYLI") throw new Error("Onaylı yüklemenin mahsubu değişmez; önce onayı geri alın");
  vt.islem(() => {
    const eski = vt.tek<KayitliYukleme>("SELECT * FROM yemek_yukleme WHERE personel_id = :p AND yil = :y AND ay = :a", { p: personelId, y: yil, a: ay });
    if (eski) {
      vt.calistir("UPDATE yemek_yukleme SET mahsup_kurus = :m, guncelleme = :z WHERE id = :id", { m: mahsupKurus, z: simdi(), id: eski.id });
      denetle(vt, "yemek_yukleme", eski.id, "GÜNCELLE", { mahsupKurus: eski.mahsup_kurus }, { mahsupKurus });
    } else {
      const { sonId } = vt.calistir(
        `INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, mahsup_kurus, durum) VALUES (:f, :p, :y, :a, :g, :m, 'ONERI')`,
        { f: firmaId, p: personelId, y: yil, a: ay, g: s.grup, m: mahsupKurus });
      denetle(vt, "yemek_yukleme", sonId, "EKLE", undefined, { personelId, yil, ay, mahsupKurus });
    }
  });
}

/** Seçilen kişilerin önerisini onaylar (donar) ve kişi bazlı bakiye defterine yazar. Bordroya yazmaz. */
export function yemekYuklemeOnayla(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[]): { onaylanan: number; toplamKurus: number } {
  const ozet = yemekYuklemeHesapla(vt, firmaId, yil, ay);
  if (ozet.onayEngeli) throw new Error(ozet.onayEngeli);
  const secili = new Set(personelIdler);
  const satirlar = ozet.satirlar.filter((s) => secili.has(s.personelId) && s.durum === "ONERI");
  let toplam = 0;
  vt.islem(() => {
    for (const s of satirlar) {
      const p = {
        f: firmaId, p: s.personelId, y: yil, a: ay, g: s.grup, fg: s.fiiliGun ?? 0, ye: s.yemekKurus, yb: s.yolBolge, yg: s.yolGun,
        yk: s.yolKurus, t: s.toplamKurus, m: s.mahsupKurus, yu: s.yuklenecekKurus, z: simdi(),
      };
      const eski = vt.tek<{ id: number }>("SELECT id FROM yemek_yukleme WHERE personel_id = :p AND yil = :y AND ay = :a", { p: s.personelId, y: yil, a: ay });
      if (eski) {
        vt.calistir(
          `UPDATE yemek_yukleme SET grup = :g, fiili_gun = :fg, yemek_kurus = :ye, yol_bolge = :yb, yol_gun = :yg, yol_kurus = :yk,
             toplam_kurus = :t, mahsup_kurus = :m, yuklenecek_kurus = :yu, durum = 'ONAYLI', onay_zamani = :z, guncelleme = :z WHERE id = :id`,
          { g: p.g, fg: p.fg, ye: p.ye, yb: p.yb, yg: p.yg, yk: p.yk, t: p.t, m: p.m, yu: p.yu, z: p.z, id: eski.id });
        denetle(vt, "yemek_yukleme", eski.id, "GÜNCELLE", undefined, { durum: "ONAYLI", yuklenecekKurus: s.yuklenecekKurus });
      } else {
        const { sonId } = vt.calistir(
          `INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, fiili_gun, yemek_kurus, yol_bolge, yol_gun, yol_kurus,
             toplam_kurus, mahsup_kurus, yuklenecek_kurus, durum, onay_zamani)
           VALUES (:f, :p, :y, :a, :g, :fg, :ye, :yb, :yg, :yk, :t, :m, :yu, 'ONAYLI', :z)`, p);
        denetle(vt, "yemek_yukleme", sonId, "EKLE", undefined, { personelId: s.personelId, yil, ay, yuklenecekKurus: s.yuklenecekKurus });
      }
      vt.calistir(
        `INSERT INTO yemek_bakiye_hareketi (personel_id, yil, ay, yuklenen_kurus, mahsup_kurus, kaynak)
         VALUES (:p, :y, :a, :yu, :m, 'YUKLEME')
         ON CONFLICT (personel_id, yil, ay, kaynak) DO UPDATE SET yuklenen_kurus = excluded.yuklenen_kurus, mahsup_kurus = excluded.mahsup_kurus`,
        { p: s.personelId, y: yil, a: ay, yu: s.yuklenecekKurus, m: s.mahsupKurus });
      toplam += s.yuklenecekKurus;
    }
  });
  return { onaylanan: satirlar.length, toplamKurus: toplam };
}

/** Onayı geri alır: satır ONERI'ye döner (mahsup korunur), bakiye defterindeki yükleme hareketi silinir. */
export function yemekYuklemeOnayGeriAl(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[]): number {
  let n = 0;
  vt.islem(() => {
    for (const pid of personelIdler) {
      const r = vt.tek<{ id: number }>(
        "SELECT id FROM yemek_yukleme WHERE firma_id = :f AND personel_id = :p AND yil = :y AND ay = :a AND durum = 'ONAYLI'", { f: firmaId, p: pid, y: yil, a: ay });
      if (!r) continue;
      vt.calistir("UPDATE yemek_yukleme SET durum = 'ONERI', onay_zamani = NULL, guncelleme = :z WHERE id = :id", { z: simdi(), id: r.id });
      vt.calistir("DELETE FROM yemek_bakiye_hareketi WHERE personel_id = :p AND yil = :y AND ay = :a AND kaynak = 'YUKLEME'", { p: pid, y: yil, a: ay });
      denetle(vt, "yemek_yukleme", r.id, "GÜNCELLE", { durum: "ONAYLI" }, { durum: "ONERI" });
      n++;
    }
  });
  return n;
}

/**
 * Onaylı yüklemeleri firma × birim bazında Konsolide Maliyet "Dış Veriler"e (maliyet_yan_hak, MULTİNET) yazar.
 * Mevcut kaydın iskontosu ve açıklaması korunur. Onaylı yükleme yoksa hiçbir şey yazmaz.
 */
export function yemekMaliyeteAktar(vt: Veritabani, firmaId: number, yil: number, ay: number): { yazilan: number } {
  const satirlar = vt.tum<{ birim: LokasyonBirim | null; toplam: number }>(
    `SELECT l.birim AS birim, SUM(y.yuklenecek_kurus) AS toplam
     FROM yemek_yukleme y JOIN personel p ON p.id = y.personel_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE y.firma_id = :f AND y.yil = :y AND y.ay = :a AND y.durum = 'ONAYLI' GROUP BY l.birim`, { f: firmaId, y: yil, a: ay });
  const mevcut = maliyetYanHakListe(vt, firmaId, yil, ay).filter((m) => m.tur === "MULTİNET");
  let yazilan = 0;
  vt.islem(() => {
    for (const s of satirlar) {
      const birim: LokasyonBirim = s.birim ?? "MAĞAZA";
      const eski = mevcut.find((m) => m.birim === birim);
      maliyetYanHakKaydet(vt, {
        firmaId, yil, ay, tur: "MULTİNET", birim, toplamKurus: s.toplam,
        indirimKurus: eski?.indirimKurus ?? 0, aciklama: eski?.aciklama ?? "Multinet modülünden (onaylı yükleme)",
      });
      yazilan++;
    }
  });
  return { yazilan };
}

/** Kişi bazlı bakiye defteri (yalnız kendi yüklediğimiz bakiye). */
export function yemekBakiyeDefteri(vt: Veritabani, firmaId: number, yil: number): YemekBakiyeSatiri[] {
  return vt.tum<{
    personel_id: number; ad: string; soyad: string; sicil_no: string | null; yil: number; ay: number;
    yuklenen_kurus: number; mahsup_kurus: number; geri_cekim_kurus: number; kaynak: string;
  }>(
    `SELECT h.personel_id, p.ad, p.soyad, p.sicil_no, h.yil, h.ay, h.yuklenen_kurus, h.mahsup_kurus, h.geri_cekim_kurus, h.kaynak
     FROM yemek_bakiye_hareketi h JOIN personel p ON p.id = h.personel_id
     WHERE p.firma_id = :f AND h.yil = :y ORDER BY h.ay DESC, p.ad, p.soyad`, { f: firmaId, y: yil })
    .map((r) => ({
      personelId: r.personel_id, ad: `${r.ad} ${r.soyad}`, sicilNo: r.sicil_no, yil: r.yil, ay: r.ay,
      yuklenenKurus: r.yuklenen_kurus, mahsupKurus: r.mahsup_kurus, geriCekimKurus: r.geri_cekim_kurus, kaynak: r.kaynak,
    }));
}
