/**
 * Yan Haklar > Multinet / Yemek Kartı kanalları (`yemek:*`) — packages/db/src/yanhak.ts ile aynı kurallar ve aynı kuruş sonucu.
 * Puantaj kaynağı `puantajKanallari.ay` (sunucu); hesap saf `ayHesapla`. Öneri hesaplanır, ONAYLI olunca donar; bordroya YAZMAZ.
 * Yetki: okuma = muhasebe.oku + puantaj.oku; yazma (mahsup, onay, geri alma, maliyete aktarma) = muhasebe.yaz.
 * Firma kapsamı: kullanıcı yalnız erişebildiği firmaları görür/yazar; her yazma denetim izine düşer.
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { sade } from "@bordro/db/ice-alanlar";
import { ayHesapla } from "@bordro/db/puantaj-hesap";
import type {
  LokasyonBirim, YanHakTarifeSatiri, YemekBakiyeSatiri, YemekGrubu, YemekYuklemeOzeti, YemekYuklemeSatiri, YolBolgesi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { yanHakKaydet } from "./muhasebe.js";
import { puantajKanallari } from "./puantaj.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const iki = (n: number) => String(n).padStart(2, "0");

export function yolBolgesiBul(il: string | null | undefined): YolBolgesi | "" {
  const s = (il ?? "").trim().toLocaleUpperCase("tr-TR").replace(/İ/g, "I");
  return s === "ISTANBUL" || s === "ANKARA" || s === "IZMIR" || s === "BURSA" ? s : "";
}
export function yemekGrubuBul(birim: LokasyonBirim | null | undefined): YemekGrubu | null {
  if (birim === "MERKEZ" || birim === "DEPO") return "MERKEZ_DEPO";
  if (birim === "MAĞAZA" || birim == null) return "MAGAZA";
  return null;
}
/** Tarifenin kapsamı (virgülle lokasyon adları) boşsa bölgenin tamamı; doluysa yalnız adı bunlardan birini içeren lokasyonlar. */
const yolKapsaminda = (t: YanHakTarifeSatiri, lokasyon: string | null): boolean =>
  !t.kapsam || t.kapsam.split(",").map(sade).some((x) => x !== "" && sade(lokasyon ?? "").includes(x));
/** yol = min(günlük × gün, üst sınır); tam ay günü tanımlıysa o gün ve üstünde doğrudan üst sınır. Kapsam dışı lokasyonda 0. */
export function yolHesapla(t: YanHakTarifeSatiri, gun: number, lokasyon: string | null): number {
  if (!yolKapsaminda(t, lokasyon)) return 0;
  if (t.tamAyGun && gun >= t.tamAyGun && t.ustSinirKurus != null) return t.ustSinirKurus;
  const ham = t.gunlukKurus * Math.max(0, gun);
  return t.ustSinirKurus == null ? ham : Math.min(ham, t.ustSinirKurus);
}

interface TarifeDb { id: number; kalem: "YEMEK" | "YOL"; grup: string; bolge: string; gecerlilik_bas: string; gunluk_kurus: number; ust_sinir_kurus: number | null; sabit_kurus: number | null; aciklama: string | null; tam_ay_gun: number | null; kapsam: string }
interface KayitliYukleme {
  id: number; personel_id: number; grup: YemekGrubu; fiili_gun: number; yemek_kurus: number; yol_bolge: string; yol_gun: number;
  yol_kurus: number; toplam_kurus: number; mahsup_kurus: number; yuklenecek_kurus: number; durum: "ONERI" | "ONAYLI";
}

export async function tarifeListe(db: Havuz | Istemci): Promise<YanHakTarifeSatiri[]> {
  return (await db.query<TarifeDb>("SELECT * FROM yan_hak_tarife ORDER BY kalem, grup, bolge, gecerlilik_bas DESC")).rows.map((r) => ({
    id: r.id, kalem: r.kalem, grup: r.grup as YemekGrubu | "", bolge: r.bolge as YolBolgesi | "", gecerlilikBas: r.gecerlilik_bas,
    gunlukKurus: r.gunluk_kurus, ustSinirKurus: r.ust_sinir_kurus, sabitKurus: r.sabit_kurus, aciklama: r.aciklama,
    ...(r.tam_ay_gun ? { tamAyGun: r.tam_ay_gun } : {}), ...(r.kapsam ? { kapsam: r.kapsam } : {}),
  }));
}
export function tarifeBul(liste: YanHakTarifeSatiri[], kalem: "YEMEK" | "YOL", grup: string, bolge: string, tarih: string): YanHakTarifeSatiri | null {
  return liste.filter((t) => t.kalem === kalem && t.grup === grup && t.bolge === bolge && t.gecerlilikBas <= tarih)
    .sort((a, b) => b.gecerlilikBas.localeCompare(a.gecerlilikBas))[0] ?? null;
}

/** İstanbul saatine göre bugün (sunucu saat dilimi ne olursa olsun masaüstüyle aynı ay sınırı). */
export function bugunIstanbul(): Date {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
}

export async function fiiliGunler(db: Havuz, k: Kimlik, firmaId: number, yil: number, ay: number, bugun: Date) {
  const p = await puantajKanallari.ay(db, k, [firmaId, yil, ay]);
  const ayFarki = (bugun.getFullYear() - yil) * 12 + bugun.getMonth() + 1 - ay;
  const sinir = ayFarki < 0 ? 0 : ayFarki === 0 ? bugun.getDate() : p.gunSayisi;
  const gunler = new Map<number, number>();
  let sonGun = 0;
  for (const kisi of p.kisiler) {
    let son = sinir;
    while (son > 0 && !kisi.gunler[son - 1]) son--;
    if (!son) continue;
    sonGun = Math.max(sonGun, son);
    if (kisi.personelId == null) continue;
    const cg = ayHesapla(kisi.gunler.slice(0, son), p.kurallar).cg;
    gunler.set(kisi.personelId, (gunler.get(kisi.personelId) ?? 0) + cg);
  }
  return { gunler, sonGun, gunSayisi: p.gunSayisi, ayBitti: ayFarki > 0 };
}

async function donemler(db: Havuz, firmaId: number): Promise<string[]> {
  return (await db.query<{ donem: string }>(
    `SELECT to_char(b.tarih, 'YYYY-MM') AS donem FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id WHERE k.firma_id = $1 AND b.tarih >= '2026-01-01'
     UNION
     SELECT to_char(d.tarih, 'YYYY-MM') FROM pdks_duzeltme d JOIN pdks_kisi k ON k.id = d.kisi_id WHERE k.firma_id = $1 AND d.tarih >= '2026-01-01'
     UNION
     SELECT lpad(yil::text, 4, '0') || '-' || lpad(ay::text, 2, '0') FROM yemek_yukleme WHERE firma_id = $1 AND yil >= 2026
     ORDER BY donem DESC`, [firmaId])).rows.map((r) => r.donem);
}

async function yukleme(db: Havuz, k: Kimlik, firmaId: number, yil: number, ay: number): Promise<YemekYuklemeOzeti> {
  if (yil < 2026) throw new HttpHatasi(422, "gecersiz-girdi", "Multinet için 2026 ve sonrasından bir puantaj seçin.");
  const puantajDonemi = `${yil}-${iki(ay)}`;
  const ilk = `${puantajDonemi}-01`;
  const fiili = await fiiliGunler(db, k, firmaId, yil, ay, bugunIstanbul());
  const son = `${puantajDonemi}-${iki(fiili.gunSayisi)}`;
  const ilkOnay = new Date(yil, ay, 1);
  const tarifeler = await tarifeListe(db);
  const kayitli = new Map((await db.query<KayitliYukleme>("SELECT * FROM yemek_yukleme WHERE firma_id = $1 AND yil = $2 AND ay = $3", [firmaId, yil, ay])).rows.map((r) => [r.personel_id, r]));
  const kisiler = (await db.query<{
    id: number; sicil_no: string | null; ad: string; soyad: string; lokasyon_id: number | null; lokasyon_kod: string | null; lokasyon_ad: string | null; sube_kod: string | null;
    birim: LokasyonBirim | null; il: string | null; isten_cikis: string | null;
  }>(
    `SELECT p.id, p.sicil_no, p.ad, p.soyad, p.isten_cikis, p.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad, s.kod AS sube_kod, l.birim, l.il
       FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN sube s ON s.id = p.sube_id
      WHERE p.firma_id = $1 AND p.ise_giris <= $3 AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2
        OR p.id IN (SELECT personel_id FROM pdks_kisi WHERE firma_id = $1 AND personel_id IS NOT NULL))
      ORDER BY l.kod COLLATE "C" NULLS FIRST, p.ad COLLATE "C", p.soyad COLLATE "C"`, [firmaId, ilk, son])).rows;

  const genel: string[] = [];
  if (!fiili.sonGun) genel.push(`${puantajDonemi} puantajı yok. Mağaza için yemek ve yol tutarı hesaplanamadı.`);
  else if (fiili.ayBitti && fiili.sonGun < fiili.gunSayisi) genel.push(`Son puantaj kaydı ${iki(fiili.sonGun)}.${iki(ay)}.${yil}. Onaylamadan önce kalan günleri kontrol edin.`);
  const satirlar: YemekYuklemeSatiri[] = [];
  let eskiKayit = 0;
  for (const kisi of kisiler) {
    const grup = yemekGrubuBul(kisi.birim);
    const ad = `${kisi.ad} ${kisi.soyad}`;
    if (!grup) continue;
    if (kisi.isten_cikis && kisi.isten_cikis < ilk) {
      if (grup === "MAGAZA" && (fiili.gunler.get(kisi.id) ?? 0) > 0) eskiKayit++;
      continue;
    }
    const kay = kayitli.get(kisi.id);
    if (kay?.durum === "ONAYLI") {
      satirlar.push({
        personelId: kisi.id, sicilNo: kisi.sicil_no, ad, lokasyonId: kisi.lokasyon_id == null ? null : Number(kisi.lokasyon_id), lokasyonKod: kisi.lokasyon_kod, lokasyonAd: kisi.lokasyon_ad, subeKod: kisi.sube_kod, grup: kay.grup,
        fiiliGun: kay.grup === "MAGAZA" ? kay.fiili_gun : null, yemekKurus: kay.yemek_kurus, yolBolge: kay.yol_bolge as YolBolgesi | "",
        yolGun: kay.yol_gun, yolKurus: kay.yol_kurus, toplamKurus: kay.toplam_kurus, mahsupKurus: kay.mahsup_kurus,
        yuklenecekKurus: kay.yuklenecek_kurus, durum: "ONAYLI", uyarilar: [],
      });
      continue;
    }
    const uyarilar: string[] = [];
    const ayIcindeAyrildi = !!kisi.isten_cikis && kisi.isten_cikis <= son;
    if (ayIcindeAyrildi) uyarilar.push("Bu ay işten ayrıldı. Onay için ayrıca seçin.");
    let fiiliGun: number | null = null;
    let yemek = 0;
    const yemekTarife = tarifeBul(tarifeler, "YEMEK", grup, "", ilk);
    if (!yemekTarife) uyarilar.push("Yemek tarifesi yok");
    if (grup === "MAGAZA") {
      fiiliGun = fiili.gunler.get(kisi.id) ?? null;
      if (fiiliGun == null) uyarilar.push("Seçilen puantajda kişi yok");
      yemek = (yemekTarife?.gunlukKurus ?? 0) * (fiiliGun ?? 0);
    } else yemek = yemekTarife?.sabitKurus ?? 0;
    let yolBolge: YolBolgesi | "" = "";
    let yolKurus = 0;
    const yolGun = grup === "MAGAZA" ? (fiiliGun ?? 0) : 0;
    if (grup === "MAGAZA") {
      yolBolge = yolBolgesiBul(kisi.il);
      const t = yolBolge ? tarifeBul(tarifeler, "YOL", "", yolBolge, ilk) : null;
      if (t && !yolKapsaminda(t, kisi.lokasyon_ad)) yolBolge = "";
      else if (t) yolKurus = yolHesapla(t, yolGun, kisi.lokasyon_ad);
    }
    const toplam = yemek + yolKurus;
    const mahsup = kay?.mahsup_kurus ?? 0;
    satirlar.push({
      personelId: kisi.id, sicilNo: kisi.sicil_no, ad, lokasyonId: kisi.lokasyon_id == null ? null : Number(kisi.lokasyon_id), lokasyonKod: kisi.lokasyon_kod, lokasyonAd: kisi.lokasyon_ad, subeKod: kisi.sube_kod, grup, fiiliGun,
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

export const yemekKanallari = {
  async tarife(db: Havuz): Promise<YanHakTarifeSatiri[]> { return tarifeListe(db); },

  async donemler(db: Havuz, k: Kimlik, a: unknown[]): Promise<string[]> {
    const [firmaId] = dogrula(z.tuple([idT]), a);
    firmaKapisi(k, firmaId);
    return donemler(db, firmaId);
  },

  async yukleme(db: Havuz, k: Kimlik, a: unknown[]): Promise<YemekYuklemeOzeti> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    firmaKapisi(k, firmaId);
    return yukleme(db, k, firmaId, yil, ay);
  },

  async mahsup(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, personelId, yil, ay, mahsupKurus] = dogrula(z.tuple([idT, idT, yilT, ayT, z.number()]), a);
    firmaKapisi(k, firmaId);
    if (!Number.isInteger(mahsupKurus) || mahsupKurus < 0) throw new HttpHatasi(422, "gecersiz-girdi", "Mahsup bakiyesi kuruş cinsinden, negatif olmayan tam sayı olmalı");
    const ozet = await yukleme(db, k, firmaId, yil, ay);
    const s = ozet.satirlar.find((x) => x.personelId === personelId);
    if (!s) throw new HttpHatasi(422, "gecersiz-girdi", "Kişi bu dönemin yükleme listesinde yok");
    if (s.durum === "ONAYLI") throw new HttpHatasi(409, "onayli", "Onaylı yüklemenin mahsubu değişmez; önce onayı geri alın");
    await islem(db, async (q) => {
      const eski = (await q.query<KayitliYukleme>("SELECT * FROM yemek_yukleme WHERE personel_id = $1 AND yil = $2 AND ay = $3", [personelId, yil, ay])).rows[0];
      if (eski) {
        await q.query("UPDATE yemek_yukleme SET mahsup_kurus = $1, guncelleme = now() WHERE id = $2", [mahsupKurus, eski.id]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_yukleme", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: { mahsupKurus: eski.mahsup_kurus }, yeni: { mahsupKurus }, ip });
      } else {
        const id = Number((await q.query<{ id: number }>(
          "INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, mahsup_kurus, durum) VALUES ($1, $2, $3, $4, $5, $6, 'ONERI') RETURNING id",
          [firmaId, personelId, yil, ay, s.grup, mahsupKurus])).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_yukleme", kayitId: id, islem: "EKLE", eski: undefined, yeni: { personelId, yil, ay, mahsupKurus }, ip });
      }
    });
  },

  async onayla(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ onaylanan: number; toplamKurus: number }> {
    const [firmaId, yil, ay, personelIdler] = dogrula(z.tuple([idT, yilT, ayT, z.array(idT).max(5000)]), a);
    firmaKapisi(k, firmaId);
    const ozet = await yukleme(db, k, firmaId, yil, ay);
    if (ozet.onayEngeli) throw new HttpHatasi(422, "onay-engeli", ozet.onayEngeli);
    const secili = new Set(personelIdler);
    const satirlar = ozet.satirlar.filter((s) => secili.has(s.personelId) && s.durum === "ONERI");
    let toplam = 0;
    await islem(db, async (q) => {
      for (const s of satirlar) {
        const eski = (await q.query<{ id: number }>("SELECT id FROM yemek_yukleme WHERE personel_id = $1 AND yil = $2 AND ay = $3", [s.personelId, yil, ay])).rows[0];
        if (eski) {
          await q.query(
            `UPDATE yemek_yukleme SET grup = $1, fiili_gun = $2, yemek_kurus = $3, yol_bolge = $4, yol_gun = $5, yol_kurus = $6, toplam_kurus = $7,
               mahsup_kurus = $8, yuklenecek_kurus = $9, durum = 'ONAYLI', onay_zamani = now(), guncelleme = now() WHERE id = $10`,
            [s.grup, s.fiiliGun ?? 0, s.yemekKurus, s.yolBolge, s.yolGun, s.yolKurus, s.toplamKurus, s.mahsupKurus, s.yuklenecekKurus, eski.id]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_yukleme", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: undefined, yeni: { durum: "ONAYLI", yuklenecekKurus: s.yuklenecekKurus }, ip });
        } else {
          const id = Number((await q.query<{ id: number }>(
            `INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, fiili_gun, yemek_kurus, yol_bolge, yol_gun, yol_kurus, toplam_kurus, mahsup_kurus, yuklenecek_kurus, durum, onay_zamani)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'ONAYLI', now()) RETURNING id`,
            [firmaId, s.personelId, yil, ay, s.grup, s.fiiliGun ?? 0, s.yemekKurus, s.yolBolge, s.yolGun, s.yolKurus, s.toplamKurus, s.mahsupKurus, s.yuklenecekKurus])).rows[0]!.id);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_yukleme", kayitId: id, islem: "EKLE", eski: undefined, yeni: { personelId: s.personelId, yil, ay, yuklenecekKurus: s.yuklenecekKurus }, ip });
        }
        await q.query(
          `INSERT INTO yemek_bakiye_hareketi (personel_id, yil, ay, yuklenen_kurus, mahsup_kurus, kaynak) VALUES ($1, $2, $3, $4, $5, 'YUKLEME')
           ON CONFLICT (personel_id, yil, ay, kaynak) DO UPDATE SET yuklenen_kurus = EXCLUDED.yuklenen_kurus, mahsup_kurus = EXCLUDED.mahsup_kurus`,
          [s.personelId, yil, ay, s.yuklenecekKurus, s.mahsupKurus]);
        toplam += s.yuklenecekKurus;
      }
    });
    return { onaylanan: satirlar.length, toplamKurus: toplam };
  },

  async onayGeriAl(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [firmaId, yil, ay, personelIdler] = dogrula(z.tuple([idT, yilT, ayT, z.array(idT).max(5000)]), a);
    firmaKapisi(k, firmaId);
    let n = 0;
    await islem(db, async (q) => {
      for (const pid of personelIdler) {
        const r = (await q.query<{ id: number }>(
          "SELECT id FROM yemek_yukleme WHERE firma_id = $1 AND personel_id = $2 AND yil = $3 AND ay = $4 AND durum = 'ONAYLI'", [firmaId, pid, yil, ay])).rows[0];
        if (!r) continue;
        await q.query("UPDATE yemek_yukleme SET durum = 'ONERI', onay_zamani = NULL, guncelleme = now() WHERE id = $1", [r.id]);
        await q.query("DELETE FROM yemek_bakiye_hareketi WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND kaynak = 'YUKLEME'", [pid, yil, ay]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_yukleme", kayitId: Number(r.id), islem: "GÜNCELLE", eski: { durum: "ONAYLI" }, yeni: { durum: "ONERI" }, ip });
        n++;
      }
    });
    return n;
  },

  /** Onaylı ana ve ek yüklemeleri firma × birim bazında Konsolide Maliyet "Dış Veriler"e (maliyet_yan_hak, MULTİNET) yazar; mevcut iskonto ve açıklama korunur. */
  async maliyeteAktar(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ yazilan: number }> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    firmaKapisi(k, firmaId);
    return islem(db, async (q) => {
      const satirlar = (await q.query<{ birim: LokasyonBirim | null; toplam: number }>(
        `SELECT l.birim AS birim, SUM(y.kurus) AS toplam
           FROM (SELECT personel_id, yuklenecek_kurus AS kurus FROM yemek_yukleme WHERE firma_id = $1 AND yil = $2 AND ay = $3 AND durum = 'ONAYLI'
                 UNION ALL SELECT personel_id, tutar_kurus FROM multinet_ek WHERE firma_id = $1 AND yil = $2 AND ay = $3 AND durum = 'ONAYLI') y
           JOIN personel p ON p.id = y.personel_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id GROUP BY l.birim`, [firmaId, yil, ay])).rows;
      const mevcut = (await q.query<{ birim: LokasyonBirim; indirim_kurus: number; aciklama: string | null }>(
        "SELECT birim, indirim_kurus, aciklama FROM maliyet_yan_hak WHERE firma_id = $1 AND yil = $2 AND ay = $3 AND tur = 'MULTİNET'", [firmaId, yil, ay])).rows;
      let yazilan = 0;
      for (const s of satirlar) {
        const birim: LokasyonBirim = s.birim ?? "MAĞAZA";
        const eski = mevcut.find((m) => m.birim === birim);
        await yanHakKaydet(q, k, ip, {
          firmaId, yil, ay, tur: "MULTİNET", birim, toplamKurus: Number(s.toplam),
          indirimKurus: eski?.indirim_kurus ?? 0, aciklama: eski?.aciklama ?? "Multinet modülünden (onaylı yükleme)",
        });
        yazilan++;
      }
      return { yazilan };
    });
  },

  async defter(db: Havuz, k: Kimlik, a: unknown[]): Promise<YemekBakiyeSatiri[]> {
    const [firmaId, yil] = dogrula(z.tuple([idT, yilT]), a);
    firmaKapisi(k, firmaId);
    return (await db.query<{
      personel_id: number; ad: string; soyad: string; sicil_no: string | null; yil: number; ay: number;
      yuklenen_kurus: number; mahsup_kurus: number; geri_cekim_kurus: number; kaynak: string;
    }>(
      `SELECT h.personel_id, p.ad, p.soyad, p.sicil_no, h.yil, h.ay, h.yuklenen_kurus, h.mahsup_kurus, h.geri_cekim_kurus, h.kaynak
         FROM yemek_bakiye_hareketi h JOIN personel p ON p.id = h.personel_id
        WHERE p.firma_id = $1 AND h.yil = $2 ORDER BY h.ay DESC, p.ad COLLATE "C", p.soyad COLLATE "C"`, [firmaId, yil])).rows
      .map((r) => ({
        personelId: r.personel_id, ad: `${r.ad} ${r.soyad}`, sicilNo: r.sicil_no, yil: r.yil, ay: r.ay,
        yuklenenKurus: r.yuklenen_kurus, mahsupKurus: r.mahsup_kurus, geriCekimKurus: r.geri_cekim_kurus, kaynak: r.kaynak,
      }));
  },
};
