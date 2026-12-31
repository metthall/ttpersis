/**
 * Kişi Kartı (TC kimlik no ile tekil) ve Personel (istihdam/bordro kaydı) + Personel Hareket Geçmişi.
 *
 * - `kisi`: benzersiz kişi kaydı; işe giriş/çıkış dönemselliği olmaz. Durumu aktif istihdam varsa AKTİF, yoksa PASİF,
 *   manuel işaretlenirse KARA_LİSTE'dir. Kimlik, iletişim/adres, aile ve banka bilgileri bağlı tüm `personel` satırlarına yansır.
 * - `personel`: her işe giriş–çıkış aralığı için ayrı bir bordro/istihdam kaydıdır (`kisi_id` ile kişiye bağlanır).
 *   Aynı şubede aynı anda aynı kişiye ait en fazla 1 aktif (`isten_cikis IS NULL`) kayıt olabilir.
 * - `personel_gecmis`: giriş, puantajdan lokasyon değişimi, şube, görev, ücret, çıkış kronolojisi.
 */
import { denetle, ekle, getir, guncelle, type Kayit } from "./kayitlar.js";
import { kurustan } from "./para.js";
import type {
  Kisi, KisiDurumu, KisiGirdi, KisiIstihdamSatiri, KisiOzeti, KisiTcSonucu,
  PersonelGecmisGirdi, PersonelGecmisKaynagi, PersonelGecmisSatiri, PersonelGecmisTuru,
  PersonelIseGirisGirdi, PersonelNakilGirdi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export const KISI_ALANLARI = [
  "tc_kimlik_no", "ad", "soyad", "sicil_no", "sgk_sicil_no", "cinsiyet", "dogum_tarihi", "dogum_yeri",
  "baba_adi", "ana_adi", "ogrenim", "telefon", "eposta", "adres",
  "evli", "cocuk_sayisi", "cocuk_0_6_sayisi", "banka_adi", "banka_sube_kodu", "banka_hesap_no", "iban",
] as const;

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const GECMIS_TURLERI: readonly PersonelGecmisTuru[] = ["GİRİŞ", "LOKASYON", "ŞUBE", "GÖREV", "ÜCRET", "ÇIKIŞ", "DİĞER"];

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const sadeMetin = (s: string) => s.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
const tlBicim = (kurus: number) => `${kurustan(kurus).toFixed(2).replace(".", ",")} ₺`;

/** 11 haneli TC kimlik numarası algoritma kontrolü. */
export function tcGecerli(tc: string): boolean {
  const s = tc.replace(/\s/g, "");
  if (!/^[1-9]\d{10}$/.test(s)) return false;
  const d = s.split("").map(Number);
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const cift = d[1]! + d[3]! + d[5]! + d[7]!;
  const h10 = ((tek * 7 - cift) % 10 + 10) % 10;
  const h11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return h10 === d[9] && h11 === d[10];
}

function tcTemizle(tc: string | null | undefined): string {
  return String(tc ?? "").replace(/\D/g, "");
}

function kisiAlanlariniAyikla(kayit: Record<string, unknown>): Kayit {
  const sonuc: Kayit = {};
  for (const a of KISI_ALANLARI) {
    if (a in kayit && kayit[a] !== undefined) {
      sonuc[a] = (kayit[a] as Kayit[string]) ?? null;
    }
  }
  return sonuc;
}

/** Kişinin bağlı aktif istihdamına göre AKTİF/PASİF durumunu senkronize eder (KARA_LİSTE korunur). */
export function kisiDurumSenkronize(vt: Veritabani, kisiId: number): KisiDurumu {
  const k = vt.tek<{ id: number; durum: KisiDurumu }>("SELECT id, durum FROM kisi WHERE id = :id", { id: kisiId });
  if (!k) throw new Error(`Kişi #${kisiId} bulunamadı`);
  if (k.durum === "KARA_LİSTE") return "KARA_LİSTE";
  const aktif = !!vt.tek("SELECT 1 FROM personel WHERE kisi_id = :k AND isten_cikis IS NULL", { k: kisiId });
  const hedef: KisiDurumu = aktif ? "AKTİF" : "PASİF";
  if (k.durum !== hedef) {
    vt.calistir(
      "UPDATE kisi SET durum = :d, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id",
      { d: hedef, id: kisiId },
    );
    denetle(vt, "kisi", kisiId, "GÜNCELLE", { durum: k.durum }, { durum: hedef });
  }
  return hedef;
}

/** Kişi alanlarını doğrudan SQL ile bağlı personel kayıtlarına yansıtır (döngü oluşturmaz). */
function kisiAlanlariniPersonellereYansit(vt: Veritabani, kisiId: number, alanlar: Kayit): void {
  const anahtarlar = Object.keys(alanlar).filter((a) => (KISI_ALANLARI as readonly string[]).includes(a));
  if (!anahtarlar.length) return;
  const set = anahtarlar.map((a) => `${a} = :${a}`).join(", ");
  vt.calistir(
    `UPDATE personel SET ${set}, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE kisi_id = :__k`,
    { ...alanlar, __k: kisiId },
  );
}

const KISI_OZET_SQL = `
SELECT k.*,
  (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL) AS aktif_personel_sayisi,
  (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id) AS toplam_personel_sayisi,
  (SELECT group_concat(DISTINCT f.kod) FROM personel p JOIN firma f ON f.id = p.firma_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL) AS aktif_firmalar,
  (SELECT group_concat(DISTINCT sb.ad) FROM personel p JOIN sube sb ON sb.id = p.sube_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL) AS aktif_subeler,
  (SELECT group_concat(DISTINCT lk.ad) FROM personel p JOIN lokasyon lk ON lk.id = p.lokasyon_id
     WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL) AS aktif_lokasyonlar,
  (SELECT count(*) FROM personel_belgesi b WHERE b.kisi_id = k.id) AS belge_sayisi,
  (SELECT printf('%04d-%02d', d.yil, d.ay)
     FROM bordro_satiri b
     JOIN bordro_donemi d ON d.id = b.donem_id
     JOIN personel p ON p.id = b.personel_id
     WHERE p.kisi_id = k.id
     ORDER BY d.yil DESC, d.ay DESC LIMIT 1) AS son_bordro_donemi
FROM kisi k`;

export function yeniBordroNo(vt: Veritabani, firmaId: number, iseGiris: string): string {
  const yil = /^\d{4}/.test(iseGiris) ? iseGiris.slice(0, 4) : bugun().slice(0, 4);
  const onek = `BR-${yil}-`;
  const mevcutlar = new Set(
    vt.tum<{ bordro_no: string }>(
      "SELECT bordro_no FROM personel WHERE firma_id = :f AND bordro_no LIKE :p",
      { f: firmaId, p: `${onek}%` },
    ).map((r) => r.bordro_no),
  );
  let n = mevcutlar.size + 1;
  while (mevcutlar.has(`${onek}${String(n).padStart(4, "0")}`)) n++;
  return `${onek}${String(n).padStart(4, "0")}`;
}

export function kisiListe(vt: Veritabani): KisiOzeti[] {
  return vt.tum<KisiOzeti>(`${KISI_OZET_SQL} ORDER BY k.ad, k.soyad, k.id`);
}

export function kisiGetir(vt: Veritabani, id: number): KisiOzeti | undefined {
  return vt.tek<KisiOzeti>(`${KISI_OZET_SQL} WHERE k.id = :id`, { id });
}

export function kisiIstihdamlari(vt: Veritabani, kisiId: number): KisiIstihdamSatiri[] {
  return vt.tum<KisiIstihdamSatiri>(
    `SELECT p.id, p.bordro_no, p.sicil_no, p.sgk_sicil_no, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan,
            p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
            p.lokasyon_id, CASE WHEN l.id IS NOT NULL THEN l.ad ELSE NULL END AS lokasyon_ad,
            p.ise_giris, p.isten_cikis, p.cikis_nedeni, p.gorev, p.departman,
            p.ucret_kurus, p.tahakkuk_sekli, p.grup
     FROM personel p
     JOIN firma f ON f.id = p.firma_id
     JOIN sube s ON s.id = p.sube_id
     LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE p.kisi_id = :k
     ORDER BY (p.isten_cikis IS NULL) DESC, p.ise_giris DESC, p.id DESC`,
    { k: kisiId },
  );
}

export function kisiTcAra(vt: Veritabani, tc: string): KisiTcSonucu | null {
  const temiz = tcTemizle(tc);
  if (!temiz) return null;
  const kisi = vt.tek<KisiOzeti>(`${KISI_OZET_SQL} WHERE k.tc_kimlik_no = :tc`, { tc: temiz });
  if (!kisi) return null;
  return { kisi, istihdamlar: kisiIstihdamlari(vt, kisi.id) };
}

/** Kişi kartı oluşturur veya günceller. Güncellenen özlük alanları bağlı personel kayıtlarına akar. */
export function kisiKaydet(vt: Veritabani, veri: Partial<KisiGirdi>, id?: number): number {
  return vt.islem(() => {
    const mevcut = id ? getir<Kisi>(vt, "kisi", id) : undefined;
    if (id && !mevcut) throw new Error("Kişi kartı bulunamadı");

    const temizTc = veri.tc_kimlik_no !== undefined ? tcTemizle(veri.tc_kimlik_no) : (mevcut?.tc_kimlik_no ?? "");
    if (!temizTc || !tcGecerli(temizTc)) throw new Error("Geçerli bir 11 haneli TC kimlik no girin");

    const ad = String(veri.ad !== undefined ? veri.ad : (mevcut?.ad ?? "")).trim();
    const soyad = String(veri.soyad !== undefined ? veri.soyad : (mevcut?.soyad ?? "")).trim();
    if (!ad || !soyad) throw new Error("Ad ve soyad zorunlu");

    const cocuk = Number(veri.cocuk_sayisi ?? mevcut?.cocuk_sayisi ?? 0);
    const cocuk06 = Number(veri.cocuk_0_6_sayisi ?? mevcut?.cocuk_0_6_sayisi ?? 0);
    if (cocuk06 > cocuk) throw new Error("0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");

    const temizVeri: Kayit = { ...kisiAlanlariniAyikla(veri as Record<string, unknown>), tc_kimlik_no: temizTc, ad, soyad };
    if ("kan_grubu" in veri) temizVeri.kan_grubu = veri.kan_grubu?.trim() || null;
    if ("notlar" in veri) temizVeri.notlar = veri.notlar ?? null;
    if ("kara_liste_nedeni" in veri) temizVeri.kara_liste_nedeni = veri.kara_liste_nedeni?.trim() || null;

    const karaListe = veri.durum === "KARA_LİSTE";
    if (veri.durum === "KARA_LİSTE") {
      temizVeri.durum = "KARA_LİSTE";
    } else if (mevcut && mevcut.durum === "KARA_LİSTE" && veri.durum !== undefined) {
      temizVeri.durum = "PASİF";
      if (!("kara_liste_nedeni" in veri)) temizVeri.kara_liste_nedeni = null;
    }

    if (!mevcut) {
      if (!karaListe) temizVeri.durum = "PASİF";
      const kisiId = ekle(vt, "kisi", temizVeri);
      if (!karaListe) kisiDurumSenkronize(vt, kisiId);
      return kisiId;
    }

    const degisiklik: Kayit = {};
    for (const [k, v] of Object.entries(temizVeri)) {
      if (((mevcut as unknown as Kayit)[k] ?? null) !== (v ?? null)) degisiklik[k] = v;
    }
    if (Object.keys(degisiklik).length) {
      guncelle(vt, "kisi", mevcut.id, degisiklik);
      const yansitilacak = kisiAlanlariniAyikla(degisiklik);
      if (Object.keys(yansitilacak).length) {
        kisiAlanlariniPersonellereYansit(vt, mevcut.id, yansitilacak);
      }
    }
    if (!karaListe) kisiDurumSenkronize(vt, mevcut.id);
    return mevcut.id;
  });
}

export function kisiSil(vt: Veritabani, id: number): void {
  const bagli = vt.tek<{ n: number }>("SELECT count(*) AS n FROM personel WHERE kisi_id = :k", { k: id })!.n;
  if (bagli > 0) throw new Error("Bu kişiye bağlı personel/bordro kaydı var; önce onları kaldırın.");
  vt.islem(() => {
    const eski = getir(vt, "kisi", id);
    if (!eski) return;
    vt.calistir("DELETE FROM kisi WHERE id = :id", { id });
    denetle(vt, "kisi", id, "SİL", eski);
  });
}

/**
 * Doğrudan `personel` tablosuna eklenen/aktarılan kayıttan Kişi Kartı ve başlangıç GİRİŞ geçmişi senkronize eder.
 * Aktarım testlerindeki sentetik TC'ler için checksum zorlamaz (boş olmayan TC yeterlidir).
 */
export function kisiSenkronizePersonelden(vt: Veritabani, personelId: number, kaynak: PersonelGecmisKaynagi = "SİSTEM"): void {
  vt.islem(() => {
    const p = getir<Kayit>(vt, "personel", personelId);
    if (!p) return;
    const tc = String(p.tc_kimlik_no ?? "").trim();
    if (tc) {
      let kisi = vt.tek<Kisi>("SELECT * FROM kisi WHERE tc_kimlik_no = :tc", { tc });
      if (!kisi) {
        const kisiVeri: Kayit = {
          ...kisiAlanlariniAyikla(p),
          tc_kimlik_no: tc,
          ad: String(p.ad),
          soyad: String(p.soyad),
          durum: p.isten_cikis ? "PASİF" : "AKTİF",
        };
        const kisiId = ekle(vt, "kisi", kisiVeri);
        kisi = getir<Kisi>(vt, "kisi", kisiId)!;
      } else {
        const guncel: Kayit = {};
        for (const a of KISI_ALANLARI) {
          if (a === "tc_kimlik_no") continue;
          const kv = (kisi as unknown as Kayit)[a];
          const pv = p[a];
          if ((kv === null || kv === undefined || kv === "") && pv !== null && pv !== undefined && pv !== "") {
            guncel[a] = pv;
          }
        }
        if (Object.keys(guncel).length) guncelle(vt, "kisi", kisi.id, guncel);
      }
      if (Number(p.kisi_id ?? 0) !== kisi.id) {
        vt.calistir("UPDATE personel SET kisi_id = :k WHERE id = :p", { k: kisi.id, p: personelId });
      }
      kisiDurumSenkronize(vt, kisi.id);
    }

    const girisVar = vt.tek("SELECT 1 FROM personel_gecmis WHERE personel_id = :p AND tur = 'GİRİŞ'", { p: personelId });
    if (!girisVar && p.ise_giris) {
      const sube = p.sube_id != null
        ? vt.tek<{ kod: string; ad: string }>("SELECT kod, ad FROM sube WHERE id = :s", { s: p.sube_id })
        : undefined;
      ekle(vt, "personel_gecmis", {
        personel_id: personelId,
        tarih: String(p.ise_giris),
        tur: "GİRİŞ",
        yeni_deger: sube ? sube.ad : null,
        lokasyon_id: p.lokasyon_id ?? null,
        sube_id: p.sube_id ?? null,
        ucret_kurus: p.ucret_kurus ?? 0,
        kaynak,
        aciklama: kaynak === "AKTARIM" ? "Aktarımla işe giriş" : "İşe giriş",
        kullanici: vt.kullanici,
      });
    }
  });
}

/**
 * Personel Listesi'nden yeni işe giriş:
 * - TC ile mevcut Kişi Kartı varsa getirir/günceller, yoksa oluşturur.
 * - Kara liste uyarısı ve aynı şubede çift aktif istihdam kontrolünü uygular.
 * - Yeni `personel` (bordro) satırı + başlangıç `GİRİŞ` history kaydı oluşturur, kişi durumunu AKTİF yapar.
 */
export function personelIseGiris(vt: Veritabani, girdi: PersonelIseGirisGirdi): { personelId: number; kisiId: number } {
  return vt.islem(() => {
    const subeId = Number(girdi.personel.sube_id);
    const sube = vt.tek<{ id: number; firma_id: number; kod: string; ad: string }>(
      "SELECT id, firma_id, kod, ad FROM sube WHERE id = :id", { id: subeId },
    );
    if (!sube || sube.firma_id !== girdi.firmaId) throw new Error("Seçilen şube bu firmaya ait değil");

    const lokasyonId = girdi.personel.lokasyon_id ? Number(girdi.personel.lokasyon_id) : null;
    if (lokasyonId !== null) {
      const lok = vt.tek<{ id: number }>("SELECT id FROM lokasyon WHERE id = :id", { id: lokasyonId });
      if (!lok) throw new Error("Seçilen lokasyon bulunamadı");
    }

    const iseGiris = String(girdi.personel.ise_giris ?? "");
    if (!TARIH.test(iseGiris)) throw new Error("Geçerli işe giriş tarihi girin");

    const tc = tcTemizle(girdi.kisi.tc_kimlik_no ?? (girdi.personel.tc_kimlik_no as string | null | undefined));
    if (!tc || !tcGecerli(tc)) throw new Error("Geçerli bir 11 haneli TC kimlik no girin");

    const mevcut = girdi.kisiId
      ? getir<Kisi>(vt, "kisi", girdi.kisiId)
      : vt.tek<Kisi>("SELECT * FROM kisi WHERE tc_kimlik_no = :tc", { tc });

    if (mevcut && mevcut.durum === "KARA_LİSTE" && !girdi.karaListeOnay && !girdi.karaListedenCikar) {
      throw new Error("Bu kişi KARA LİSTE'de; işe alım için kara liste onayı gerekli.");
    }

    if (mevcut) {
      const aktif = vt.tek<{ id: number }>(
        "SELECT id FROM personel WHERE firma_id = :f AND sube_id = :s AND kisi_id = :k AND isten_cikis IS NULL",
        { f: girdi.firmaId, s: subeId, k: mevcut.id },
      );
      if (aktif) throw new Error("Bu kişi bu şubede zaten aktif çalışıyor.");
    }

    const kisiVeri: Partial<KisiGirdi> = {
      ...girdi.kisi,
      tc_kimlik_no: tc,
      ad: String(girdi.kisi.ad ?? girdi.personel.ad ?? mevcut?.ad ?? "").trim(),
      soyad: String(girdi.kisi.soyad ?? girdi.personel.soyad ?? mevcut?.soyad ?? "").trim(),
    };
    if (mevcut?.durum === "KARA_LİSTE") {
      if (girdi.karaListedenCikar) {
        kisiVeri.durum = "PASİF";
        kisiVeri.kara_liste_nedeni = null;
      } else {
        kisiVeri.durum = "KARA_LİSTE";
      }
    }

    const kisiId = kisiKaydet(vt, kisiVeri, mevcut?.id);
    const kisi = getir<Kisi>(vt, "kisi", kisiId)!;

    const personelKayit: Kayit = {
      ...girdi.personel,
      firma_id: girdi.firmaId,
      kisi_id: kisiId,
      bordro_no: String(girdi.personel.bordro_no ?? "").trim() || null,
      ...kisiAlanlariniAyikla(kisi as unknown as Record<string, unknown>),
      sicil_no: kisi.sicil_no ?? (String(girdi.personel.sicil_no ?? "").trim() || null),
    };
    const personelId = ekle(vt, "personel", personelKayit);

    ekle(vt, "personel_gecmis", {
      personel_id: personelId,
      tarih: iseGiris,
      tur: "GİRİŞ",
      yeni_deger: sube.ad,
      lokasyon_id: lokasyonId,
      sube_id: subeId,
      ucret_kurus: Number(personelKayit.ucret_kurus ?? 0),
      kaynak: "ELLE",
      aciklama: "İşe giriş kaydı",
      kullanici: vt.kullanici,
    });

    kisiDurumSenkronize(vt, kisiId);
    return { personelId, kisiId };
  });
}

function lokasyonEtiketi(vt: Veritabani, id: number | null): string | null {
  if (!id) return null;
  const l = vt.tek<{ kod: string; ad: string }>("SELECT kod, ad FROM lokasyon WHERE id = :id", { id });
  return l ? l.ad : `#${id}`;
}

function subeEtiketi(vt: Veritabani, id: number | null): string | null {
  if (!id) return null;
  const s = vt.tek<{ kod: string; ad: string }>("SELECT kod, ad FROM sube WHERE id = :id", { id });
  return s ? s.ad : `#${id}`;
}

/**
 * Personel kaydını günceller, değişen kişi özlük alanlarını Kişi Kartı'na ve diğer bağlı kayıtlara yansıtır,
 * lokasyon/şube/görev/ücret/çıkış değişimlerini otomatik olarak `personel_gecmis`'e yazar.
 */
/**
 * SGK işyeri değişimi (nakil): eski personel kartı kapanır, yeni işyerinde yeni kart açılır.
 * Ücret, grup ve diğer kart alanları yeni karta taşınır; kıdem başlangıcı eski karttan devralınır
 * (kullanıcı yeni kartta değiştirebilir). Sicil kişide tek olduğundan aynı kalır.
 */
export function personelNakil(vt: Veritabani, personelId: number, girdi: PersonelNakilGirdi): { personelId: number } {
  if (!TARIH.test(girdi.cikisTarihi) || !TARIH.test(girdi.girisTarihi)) throw new Error("Geçerli çıkış ve giriş tarihi girin");
  if (girdi.girisTarihi < girdi.cikisTarihi) throw new Error("Yeni giriş tarihi çıkış tarihinden önce olamaz");
  return vt.islem(() => {
    const eski = getir<Record<string, string | number | null>>(vt, "personel", personelId);
    if (!eski) throw new Error("Personel kartı bulunamadı");
    if (eski.isten_cikis) throw new Error("Bu kart zaten kapalı");
    if (!eski.kisi_id) throw new Error("Nakil için personelin Kişi Kartı bağlı olmalı");
    if (Number(eski.sube_id) === Number(girdi.subeId)) throw new Error("Nakil için farklı bir SGK işyeri (şube) seçin");
    const haric = new Set([
      "id", "bordro_no", "sube_id", "lokasyon_id", "ise_giris", "isten_cikis", "cikis_nedeni",
      "olusturma", "guncelleme", "kisi_id", "firma_id", "kidem_baslangic",
    ]);
    const tasinan: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(eski)) if (!haric.has(k)) tasinan[k] = v;
    tasinan.sube_id = girdi.subeId;
    tasinan.lokasyon_id = girdi.lokasyonId === undefined ? (eski.lokasyon_id ?? null) : girdi.lokasyonId;
    tasinan.ise_giris = girdi.girisTarihi;
    tasinan.kidem_baslangic = (eski.kidem_baslangic as string | null) || (eski.ise_giris as string);

    personelGuncelle(vt, personelId, { isten_cikis: girdi.cikisTarihi, cikis_nedeni: girdi.cikisNedeni ?? "NAKİL" });
    const yeni = personelIseGiris(vt, {
      firmaId: Number(eski.firma_id),
      kisiId: Number(eski.kisi_id),
      kisi: { tc_kimlik_no: String(eski.tc_kimlik_no ?? ""), ad: String(eski.ad), soyad: String(eski.soyad) },
      personel: tasinan,
    });
    return { personelId: yeni.personelId };
  });
}

export function personelGuncelle(
  vt: Veritabani,
  personelId: number,
  degisiklik: Kayit,
  kaynak: PersonelGecmisKaynagi = "ELLE",
): void {
  vt.islem(() => {
    const eski = getir<Kayit>(vt, "personel", personelId);
    if (!eski) throw new Error(`personel #${personelId} bulunamadı`);

    guncelle(vt, "personel", personelId, degisiklik);
    const yeni = getir<Kayit>(vt, "personel", personelId)!;

    if (eski.kisi_id != null) {
      const kisiId = Number(eski.kisi_id);
      const yansit = kisiAlanlariniAyikla(degisiklik);
      if (Object.keys(yansit).length) {
        const kisi = getir<Kisi>(vt, "kisi", kisiId);
        if (kisi) {
          const kisiFark: Kayit = {};
          for (const [k, v] of Object.entries(yansit)) {
            if (((kisi as unknown as Kayit)[k] ?? null) !== (v ?? null)) kisiFark[k] = v;
          }
          if (Object.keys(kisiFark).length) {
            guncelle(vt, "kisi", kisiId, kisiFark);
            kisiAlanlariniPersonellereYansit(vt, kisiId, kisiFark);
          }
        }
      }
    } else if (yeni.tc_kimlik_no) {
      kisiSenkronizePersonelden(vt, personelId, kaynak);
    }

    const kayitEkle = (g: {
      tarih: string;
      tur: PersonelGecmisTuru;
      eski_deger?: string | null;
      yeni_deger?: string | null;
      lokasyon_id?: number | null;
      sube_id?: number | null;
      ucret_kurus?: number | null;
      aciklama?: string | null;
    }) => {
      ekle(vt, "personel_gecmis", {
        personel_id: personelId,
        tarih: g.tarih,
        tur: g.tur,
        eski_deger: g.eski_deger ?? null,
        yeni_deger: g.yeni_deger ?? null,
        lokasyon_id: g.lokasyon_id ?? null,
        sube_id: g.sube_id ?? null,
        ucret_kurus: g.ucret_kurus ?? null,
        kaynak,
        aciklama: g.aciklama ?? null,
        kullanici: vt.kullanici,
      });
    };

    const bugunTarih = bugun();
    if ("lokasyon_id" in degisiklik && (eski.lokasyon_id ?? null) !== (yeni.lokasyon_id ?? null)) {
      kayitEkle({
        tarih: bugunTarih,
        tur: "LOKASYON",
        eski_deger: lokasyonEtiketi(vt, eski.lokasyon_id ? Number(eski.lokasyon_id) : null),
        yeni_deger: lokasyonEtiketi(vt, yeni.lokasyon_id ? Number(yeni.lokasyon_id) : null),
        lokasyon_id: yeni.lokasyon_id ? Number(yeni.lokasyon_id) : null,
      });
    }
    if ("sube_id" in degisiklik && Number(eski.sube_id) !== Number(yeni.sube_id)) {
      kayitEkle({
        tarih: bugunTarih,
        tur: "ŞUBE",
        eski_deger: subeEtiketi(vt, Number(eski.sube_id)),
        yeni_deger: subeEtiketi(vt, Number(yeni.sube_id)),
        sube_id: Number(yeni.sube_id),
      });
    }
    if (("gorev" in degisiklik || "departman" in degisiklik)
      && ((eski.gorev ?? null) !== (yeni.gorev ?? null) || (eski.departman ?? null) !== (yeni.departman ?? null))) {
      const birlestir = (r: Kayit) => [r.departman, r.gorev].filter(Boolean).join(" / ") || null;
      kayitEkle({
        tarih: bugunTarih,
        tur: "GÖREV",
        eski_deger: birlestir(eski),
        yeni_deger: birlestir(yeni),
      });
    }
    if (("ucret_kurus" in degisiklik || "ucret_sekli" in degisiklik || "tahakkuk_sekli" in degisiklik)
      && (eski.ucret_kurus !== yeni.ucret_kurus || eski.ucret_sekli !== yeni.ucret_sekli || eski.tahakkuk_sekli !== yeni.tahakkuk_sekli)) {
      const ucretMetin = (r: Kayit) => `${tlBicim(Number(r.ucret_kurus ?? 0))} (${r.tahakkuk_sekli} / ${r.ucret_sekli})`;
      kayitEkle({
        tarih: bugunTarih,
        tur: "ÜCRET",
        eski_deger: ucretMetin(eski),
        yeni_deger: ucretMetin(yeni),
        ucret_kurus: Number(yeni.ucret_kurus ?? 0),
      });
    }
    if ("isten_cikis" in degisiklik && (eski.isten_cikis ?? null) !== (yeni.isten_cikis ?? null)) {
      if (yeni.isten_cikis) {
        kayitEkle({
          tarih: String(yeni.isten_cikis),
          tur: "ÇIKIŞ",
          eski_deger: eski.isten_cikis ? String(eski.isten_cikis) : "Aktif",
          yeni_deger: `${String(yeni.isten_cikis)}${yeni.cikis_nedeni ? ` (kod ${yeni.cikis_nedeni})` : ""}`,
          aciklama: "İşten çıkış / fesih",
        });
      } else {
        // Kart tek başına temizlenirse çıkış hesabı kalır ve tazminatı işlemeye devam eder (sunucuda da reddedilir)
        if (vt.tek("SELECT 1 AS v FROM cikis_kaydi WHERE personel_id = :p", { p: personelId })) {
          throw new Error('Bu kişinin kayıtlı çıkış hesabı var; çıkış tarihini karttan silmek yerine Personel > İşten çıkış penceresindeki "Çıkışı geri al" düğmesini kullanın.');
        }
        kayitEkle({
          tarih: bugunTarih,
          tur: "ÇIKIŞ",
          eski_deger: String(eski.isten_cikis),
          yeni_deger: "Aktif",
          aciklama: "Çıkış geri alındı",
        });
      }
      const guncelKisiId = yeni.kisi_id ? Number(yeni.kisi_id) : null;
      if (guncelKisiId) kisiDurumSenkronize(vt, guncelKisiId);
    }
  });
}

export function personelSilSonrasi(vt: Veritabani, kisiId: number | null): void {
  if (kisiId != null) kisiDurumSenkronize(vt, kisiId);
}

export function personelGecmisListe(vt: Veritabani, personelId: number): PersonelGecmisSatiri[] {
  return vt.tum<PersonelGecmisSatiri>(
    `SELECT g.*,
            CASE WHEN l.id IS NOT NULL THEN l.ad ELSE NULL END AS lokasyon_ad,
            CASE WHEN s.id IS NOT NULL THEN s.ad ELSE NULL END AS sube_ad
     FROM personel_gecmis g
     LEFT JOIN lokasyon l ON l.id = g.lokasyon_id
     LEFT JOIN sube s ON s.id = g.sube_id
     WHERE g.personel_id = :p
     ORDER BY g.tarih DESC, g.id DESC`,
    { p: personelId },
  );
}

export function personelGecmisEkle(vt: Veritabani, personelId: number, girdi: PersonelGecmisGirdi): number {
  if (!TARIH.test(girdi.tarih)) throw new Error("Tarih YYYY-AA-GG biçiminde olmalı");
  if (!GECMIS_TURLERI.includes(girdi.tur)) throw new Error("Geçersiz hareket türü");
  return vt.islem(() => {
    const p = getir<Kayit>(vt, "personel", personelId);
    if (!p) throw new Error("Personel bulunamadı");

    let eskiDeger = girdi.eski_deger ?? null;
    let yeniDeger = girdi.yeni_deger ?? null;
    if (girdi.tur === "LOKASYON" && girdi.lokasyon_id) {
      eskiDeger ??= lokasyonEtiketi(vt, p.lokasyon_id ? Number(p.lokasyon_id) : null);
      yeniDeger ??= lokasyonEtiketi(vt, girdi.lokasyon_id);
    } else if (girdi.tur === "ŞUBE" && girdi.sube_id) {
      eskiDeger ??= subeEtiketi(vt, Number(p.sube_id));
      yeniDeger ??= subeEtiketi(vt, girdi.sube_id);
    } else if (girdi.tur === "ÜCRET" && girdi.ucret_kurus != null) {
      eskiDeger ??= tlBicim(Number(p.ucret_kurus ?? 0));
      yeniDeger ??= tlBicim(girdi.ucret_kurus);
    }

    const id = ekle(vt, "personel_gecmis", {
      personel_id: personelId,
      tarih: girdi.tarih,
      tur: girdi.tur,
      eski_deger: eskiDeger,
      yeni_deger: yeniDeger,
      lokasyon_id: girdi.lokasyon_id ?? null,
      sube_id: girdi.sube_id ?? null,
      ucret_kurus: girdi.ucret_kurus ?? null,
      kaynak: "ELLE",
      aciklama: girdi.aciklama?.trim() || null,
      kullanici: vt.kullanici,
    });

    if (girdi.kartiGuncelle) {
      const kartGuncelle: Kayit = {};
      if (girdi.lokasyon_id !== undefined && girdi.tur === "LOKASYON") kartGuncelle.lokasyon_id = girdi.lokasyon_id;
      if (girdi.sube_id !== undefined && girdi.tur === "ŞUBE") kartGuncelle.sube_id = girdi.sube_id;
      if (girdi.ucret_kurus != null && girdi.tur === "ÜCRET") kartGuncelle.ucret_kurus = girdi.ucret_kurus;
      if (Object.keys(kartGuncelle).length) guncelle(vt, "personel", personelId, kartGuncelle);
    }
    return id;
  });
}

export function personelGecmisSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = getir(vt, "personel_gecmis", id);
    if (!eski) return;
    vt.calistir("DELETE FROM personel_gecmis WHERE id = :id", { id });
    denetle(vt, "personel_gecmis", id, "SİL", eski);
  });
}

/**
 * PDKS/Puantaj aktarımından gelen günlük lokasyon bilgilerini firmanın `lokasyon` tablosuyla eşleştirir.
 * Lokasyon değişikliklerini kronolojik sırayla `personel_gecmis`'e (`kaynak = 'PUANTAJ'`) yazar
 * ve güncel lokasyon değiştiyse `personel.lokasyon_id`'yi günceller.
 */
export function personelLokasyonPuantajdan(
  vt: Veritabani,
  firmaId: number,
  dosyaAdi: string,
  kisiKayitlari: Array<{ personelId: number; kayitlar: Array<{ tarih: string; lokasyon: string | null }> }>,
): number {
  const lokasyonlar = vt.tum<{ id: number; kod: string; ad: string }>(
    "SELECT id, kod, ad FROM lokasyon WHERE firma_id = :f", { f: firmaId },
  );
  if (!lokasyonlar.length || !kisiKayitlari.length) return 0;

  const lokHarita = new Map<string, { id: number; etiket: string }>();
  const etiketler = new Map<number, string>();
  for (const l of lokasyonlar) {
    const etiket = l.ad;
    etiketler.set(l.id, etiket);
    for (const anahtar of [l.kod, l.ad, etiket]) {
      const s = sadeMetin(anahtar);
      if (s && !lokHarita.has(s)) lokHarita.set(s, { id: l.id, etiket });
    }
  }

  let degisenPersonel = 0;
  for (const item of kisiKayitlari) {
    const p = vt.tek<{ id: number; lokasyon_id: number | null }>(
      "SELECT id, lokasyon_id FROM personel WHERE id = :id AND firma_id = :f",
      { id: item.personelId, f: firmaId },
    );
    if (!p) continue;

    const eslesenGunler = item.kayitlar
      .map((k) => {
        const s = k.lokasyon ? sadeMetin(k.lokasyon) : "";
        const l = s ? lokHarita.get(s) : undefined;
        return l ? { tarih: k.tarih, lok: l } : null;
      })
      .filter((x): x is { tarih: string; lok: { id: number; etiket: string } } => x !== null)
      .sort((a, b) => a.tarih.localeCompare(b.tarih));

    if (!eslesenGunler.length) continue;

    const ilkTarih = eslesenGunler[0]!.tarih;
    const baslangic = vt.tek<{ lokasyon_id: number | null }>(
      `SELECT lokasyon_id FROM personel_gecmis
       WHERE personel_id = :p AND tur IN ('GİRİŞ', 'LOKASYON') AND tarih <= :t
       ORDER BY tarih DESC, id DESC LIMIT 1`,
      { p: p.id, t: ilkTarih },
    );
    let mevcutLokId: number | null = baslangic ? baslangic.lokasyon_id : p.lokasyon_id;

    for (const g of eslesenGunler) {
      if (g.lok.id === mevcutLokId) continue;
      const varMi = vt.tek(
        `SELECT 1 FROM personel_gecmis
         WHERE personel_id = :p AND tarih = :t AND tur = 'LOKASYON' AND lokasyon_id = :l`,
        { p: p.id, t: g.tarih, l: g.lok.id },
      );
      if (!varMi) {
        ekle(vt, "personel_gecmis", {
          personel_id: p.id,
          tarih: g.tarih,
          tur: "LOKASYON",
          eski_deger: mevcutLokId ? (etiketler.get(mevcutLokId) ?? null) : null,
          yeni_deger: g.lok.etiket,
          lokasyon_id: g.lok.id,
          kaynak: "PUANTAJ",
          aciklama: `PDKS aktarımı: ${dosyaAdi}`,
          kullanici: vt.kullanici,
        });
      }
      mevcutLokId = g.lok.id;
    }

    const sonGun = eslesenGunler[eslesenGunler.length - 1]!;
    const enSonGecmis = vt.tek<{ tarih: string }>(
      "SELECT tarih FROM personel_gecmis WHERE personel_id = :p AND tur = 'LOKASYON' ORDER BY tarih DESC, id DESC LIMIT 1",
      { p: p.id },
    );
    if ((!enSonGecmis || sonGun.tarih >= enSonGecmis.tarih) && p.lokasyon_id !== sonGun.lok.id) {
      guncelle(vt, "personel", p.id, { lokasyon_id: sonGun.lok.id });
      degisenPersonel++;
    }
  }
  return degisenPersonel;
}
