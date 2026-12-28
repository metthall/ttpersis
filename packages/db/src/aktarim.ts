/**
 * Zirve aktarımı (Faz 4): Python'un Excel önizlemesini firmadaki kayıtlarla karşılaştırır ve seçilenleri yazar.
 *
 * - Eşleştirme firma içinde TC ile, eşzamanlı işyerlerinde TC ve şube ile. Yeni personel eklenir; var olanda bordroyu etkileyen alanlar
 *   (ücret, grup, şube, lokasyon, giriş/çıkış, kanun...) Zirve'ye göre güncellenir, ad/soyad ve kimlik/iletişim
 *   alanları yalnız boşsa doldurulur (elle yapılan düzeltmeler ezilmesin).
 * - Sütun eşleştirme modunda (`eslesen_alanlar` doluysa) kullanıcının eşleştirmediği isteğe bağlı alanlar
 *   mevcut personel kartının üzerine yazılmaz.
 * - Şube eşleştirmesi kod (önce tam, sonra duyarsız / sayısal / ad) ile; olmayan şube "Şube <kod>" adıyla eklenir.
 * - Çalışma lokasyonu varsa firma lokasyonlarıyla kod/ön-ek/ad üzerinden eşleştirilir.
 * - Devreden matrahlar personel.aktarim_* alanlarına yazılır (bordro.ts devirBul bunları kullanır).
 * Karşılaştırma mantığı `aktarim-saf.ts` içindedir (sunucu da kullanır).
 */
import { istihdamKontrol, satirAnahtariniTasi } from "./istihdam.js";
import {
  DONEM, aktarimKarsilastirCekirdek, degisiklik, donemDegerleri, donemFarklariListeden, izinliYazilanlar, kartBul, kartDegerleri,
  lokasyonHaritasiListeden, subeHaritasiListeden, type LokasyonKaydi, type SubeKaydi,
} from "./aktarim-saf.js";
import { denetle, ekle, guncelle, type Kayit } from "./kayitlar.js";
import { kisiSenkronizePersonelden, personelGuncelle } from "./kisi.js";
import { lokasyonHariciAdHaritasi } from "./lokasyon.js";
import type {
  AktarimOnizleme, AktarimPersonel, AktarimSonucu, AktarimSube, ZirveOnizleme, ZirveSablon,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

function subeHaritasi(vt: Veritabani, firmaId: number) {
  return subeHaritasiListeden(vt.tum<SubeKaydi>("SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = :f", { f: firmaId }));
}

function lokasyonHaritasi(vt: Veritabani, _firmaId: number, lokasyonKaynakId?: number | null) {
  return lokasyonHaritasiListeden(
    vt.tum<LokasyonKaydi>("SELECT id, kod, ad FROM lokasyon ORDER BY id"),
    lokasyonKaynakId ? lokasyonHariciAdHaritasi(vt, lokasyonKaynakId) : null,
  );
}

export function aktarimKarsilastir(
  vt: Veritabani,
  firmaId: number,
  o: ZirveOnizleme,
  lokasyonKaynakId?: number | null,
): AktarimOnizleme {
  const mevcutlar = vt.tum<Kayit>(
    "SELECT * FROM personel WHERE firma_id = :f AND tc_kimlik_no IS NOT NULL ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC",
    { f: firmaId },
  );
  const gecmisler = new Map<number, Kayit[]>();
  for (const g of vt.tum<Kayit>("SELECT g.* FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE p.firma_id = :f", { f: firmaId })) {
    gecmisler.set(Number(g.personel_id), [...(gecmisler.get(Number(g.personel_id)) ?? []), g]);
  }
  return aktarimKarsilastirCekirdek(
    vt.tum<SubeKaydi>("SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = :f", { f: firmaId }),
    vt.tum<LokasyonKaydi>("SELECT id, kod, ad FROM lokasyon ORDER BY id"),
    lokasyonKaynakId ? lokasyonHariciAdHaritasi(vt, lokasyonKaynakId) : null,
    mevcutlar, gecmisler, o,
  );
}

export function aktarimUygula(
  vt: Veritabani, firmaId: number, baslangic: string, subeler: AktarimSube[], personeller: AktarimPersonel[],
): AktarimSonucu {
  if (!DONEM.test(baslangic)) throw new Error(`Geçersiz başlangıç ayı: ${baslangic}`);
  if (!vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: firmaId })) throw new Error("Firma bulunamadı");
  const eksik = personeller.filter((p) => !p.ise_giris || !p.tc_kimlik_no);
  if (eksik.length) throw new Error(`${eksik.length} personelde işe giriş tarihi veya TC yok; aktarılamaz.`);
  const sonuc: AktarimSonucu = { eklenen: 0, guncellenen: 0, degismeyen: 0, subeEklenen: 0, donemEklenen: 0 };
  return vt.islem(() => {
    const harita = subeHaritasi(vt, firmaId);
    const lokHarita = lokasyonHaritasi(vt, firmaId);
    for (const s of subeler) {
      if (!s.oranTespit) continue;
      const var_ = harita.bul(s.kod);
      if (var_ && var_.isveren_istisna_orani !== s.isveren_istisna_orani) {
        guncelle(vt, "sube", var_.id, { isveren_istisna_orani: s.isveren_istisna_orani });
        var_.isveren_istisna_orani = s.isveren_istisna_orani;
      }
    }
    const subeId = (kod: string) => {
      const var_ = harita.bul(kod);
      if (var_) return var_.id;
      const oran = subeler.find((s) => s.kod === kod)?.isveren_istisna_orani ?? "0.02";
      const temizKod = kod.trim() || "0";
      const id = ekle(vt, "sube", { firma_id: firmaId, kod: temizKod, ad: `Şube ${temizKod}`, isveren_istisna_orani: oran });
      harita.tam.set(temizKod, { id, kod: temizKod, ad: `Şube ${temizKod}`, isveren_istisna_orani: oran });
      sonuc.subeEklenen++;
      return id;
    };
    /** Eksik dönemleri ekler, var olanların bordro bilgilerini günceller; değişiklik varsa true. */
    const donemleriYaz = (personelId: number, p: AktarimPersonel): boolean => {
      const { eksik, guncel } = donemFarklariListeden(vt.tum<Kayit>("SELECT * FROM istihdam_gecmisi WHERE personel_id = :p", { p: personelId }), p, subeId);
      const kartGiris = vt.tek<{ g: string }>("SELECT ise_giris g FROM personel WHERE id = :p", { p: personelId })!.g;
      for (const d of eksik) {
        const k: Kayit = { personel_id: personelId, ise_giris: d.ise_giris, isten_cikis: d.isten_cikis, cikis_nedeni: d.cikis_nedeni,
          aciklama: "Zirve aktarımı", ...donemDegerleri(d, subeId) };
        istihdamKontrol(vt, k);
        satirAnahtariniTasi(vt, personelId, ekle(vt, "istihdam_gecmisi", k), d.isten_cikis, kartGiris);
        sonuc.donemEklenen!++;
      }
      for (const g of guncel) guncelle(vt, "istihdam_gecmisi", g.id, g.degisiklik);
      return eksik.length > 0 || guncel.length > 0;
    };
    for (const p of personeller) {
      const oncedenCozulen = (p as AktarimPersonel & { lokasyon_id?: number | null }).lokasyon_id;
      const lokId = oncedenCozulen !== undefined && oncedenCozulen !== null
        ? oncedenCozulen
        : (p.lokasyon_kod ? (lokHarita.bul(p.lokasyon_kod)?.id ?? null) : null);
      const yeni = { ...kartDegerleri(p, baslangic, lokId), sube_id: subeId(p.sube_kod) };
      const m = kartBul(vt.tum<Kayit>(
        "SELECT * FROM personel WHERE firma_id = :f AND tc_kimlik_no = :tc ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC",
        { f: firmaId, tc: p.tc_kimlik_no },
      ), p, yeni.sube_id);
      if (!m) {
        const yeniId = ekle(vt, "personel", { ...yeni, firma_id: firmaId });
        kisiSenkronizePersonelden(vt, yeniId, "AKTARIM");
        donemleriYaz(yeniId, p);
        sonuc.eklenen++;
        continue;
      }
      const d = degisiklik(m, yeni, izinliYazilanlar(p));
      if (Object.keys(d).length) personelGuncelle(vt, Number(m.id), d, "AKTARIM");
      else if (m.kisi_id == null) kisiSenkronizePersonelden(vt, Number(m.id), "AKTARIM");
      const donemDegisti = donemleriYaz(Number(m.id), p);
      if (Object.keys(d).length || donemDegisti) sonuc.guncellenen++;
      else sonuc.degismeyen++;
    }
    denetle(vt, "firma", firmaId, "GÜNCELLE", undefined, { zirveAktarimi: { baslangic, ...sonuc } });
    return sonuc;
  });
}

/* ---------------- Kayıtlı Zirve sütun eşleştirmeleri (ayar tablosu) ---------------- */

const ZIRVE_SABLON_ANAHTARI = "zirve_aktarim_eslesmeleri";

export function zirveSablonListe(vt: Veritabani): ZirveSablon[] {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: ZIRVE_SABLON_ANAHTARI });
  return r ? (JSON.parse(r.deger) as ZirveSablon[]) : [];
}

function zirveSablonYaz(vt: Veritabani, liste: ZirveSablon[]) {
  vt.calistir(
    "INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
    { a: ZIRVE_SABLON_ANAHTARI, d: JSON.stringify(liste) },
  );
}

/** Aynı tür ve adla kayıtlı Zirve eşleştirmesinin üzerine yazar. */
export function zirveSablonKaydet(vt: Veritabani, s: ZirveSablon): void {
  const ad = s.ad.trim();
  if (!ad) throw new Error("Eşleştirme adı boş olamaz");
  vt.islem(() => zirveSablonYaz(vt, [...zirveSablonListe(vt).filter((x) => !(x.tur === s.tur && x.ad === ad)), { ...s, ad }]));
}

export function zirveSablonSil(vt: Veritabani, tur: ZirveSablon["tur"], ad: string): void {
  vt.islem(() => zirveSablonYaz(vt, zirveSablonListe(vt).filter((x) => !(x.tur === tur && x.ad === ad))));
}
