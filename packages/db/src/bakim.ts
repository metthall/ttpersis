/**
 * Veritabanı bakımı (Faz 10): SQLite bütünlük kontrolü, yabancı anahtar kontrolü ve DB kısıtlarının ifade edemediği
 * tutarlılık kuralları (bozuk / yarım kayıt). Yalnız okur; sonuç ekranda listelenir.
 */
import type { KontrolSonucu } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";


interface Kural {
  kod: string;
  baslik: string;
  seviye: "HATA" | "UYARI";
  /** Her satır tek "ornek" kolonu döndürür. */
  sql: string;
}

const KURALLAR: Kural[] = [
  { kod: "personel-sube", seviye: "HATA", baslik: "Personelin şubesi başka firmaya ait",
    sql: "SELECT 'personel #' || p.id AS ornek FROM personel p JOIN sube s ON s.id = p.sube_id WHERE s.firma_id <> p.firma_id" },
  { kod: "personel-tarih", seviye: "HATA", baslik: "İşten çıkış tarihi işe girişten önce",
    sql: "SELECT 'personel #' || id FROM personel WHERE isten_cikis IS NOT NULL AND isten_cikis < ise_giris" },
  { kod: "personel-tc", seviye: "UYARI", baslik: "Aynı firmada aynı TC ile birden çok aktif personel",
    sql: `SELECT 'TC tekrarı: ' || count(*) || ' aktif kart (firma #' || firma_id || ')' FROM personel
          WHERE tc_kimlik_no IS NOT NULL AND tc_kimlik_no <> '' AND isten_cikis IS NULL GROUP BY firma_id, tc_kimlik_no HAVING count(*) > 1` },
  { kod: "personel-kisi", seviye: "UYARI", baslik: "TC numarası olan personel bir Kişi Kartına bağlı değil",
    sql: `SELECT 'personel #' || id FROM personel
          WHERE tc_kimlik_no IS NOT NULL AND trim(tc_kimlik_no) <> '' AND kisi_id IS NULL` },
  { kod: "istihdam-cakisma", seviye: "HATA", baslik: "Önceki çalışma dönemi kartın dönemiyle çakışıyor",
    sql: "SELECT 'istihdam_gecmisi #' || g.id FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE g.isten_cikis >= p.ise_giris" },
  { kod: "satir-firma", seviye: "HATA", baslik: "Bordro satırının personeli dönemin firmasında değil",
    sql: `SELECT 'bordro_satiri #' || b.id FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          JOIN sube s ON s.id = d.sube_id JOIN personel p ON p.id = b.personel_id WHERE p.firma_id <> s.firma_id` },
  { kod: "satir-cift", seviye: "HATA", baslik: "Aynı personelin aynı ay ve çalışma döneminde birden çok şubede bordro satırı",
    sql: `SELECT 'personel #' || b.personel_id || ' ' || d.yil || '-' || d.ay FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          GROUP BY b.personel_id, d.yil, d.ay, d.puantaj_no, ifnull(b.istihdam_id, 0) HAVING count(*) > 1` },
  { kod: "satir-donem", seviye: "UYARI", baslik: "Bordro satırının çalışma dönemi o aya düşmüyor",
    sql: `SELECT 'bordro_satiri #' || b.id FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          JOIN istihdam_gecmisi g ON g.id = b.istihdam_id
          WHERE substr(g.ise_giris, 1, 7) > printf('%04d-%02d', d.yil, d.ay) OR substr(g.isten_cikis, 1, 7) < printf('%04d-%02d', d.yil, d.ay)` },
  { kod: "satir-sonuc", seviye: "HATA", baslik: "Bordro satırında sonuç alanları eksik",
    sql: `SELECT 'bordro_satiri #' || id FROM bordro_satiri
          WHERE json_extract(sonuc, '$.netOdenecek') IS NULL OR json_extract(girdi, '$.puantaj') IS NULL` },
  { kod: "satir-net", seviye: "HATA", baslik: "Bordro satırının net tutarı sonuçla uyuşmuyor",
    sql: `SELECT 'bordro_satiri #' || id FROM bordro_satiri
          WHERE net_odenecek_kurus <> CAST(round(CAST(json_extract(sonuc, '$.netOdenecek') AS REAL) * 100) AS INTEGER)` },
  { kod: "kilit-sira", seviye: "UYARI", baslik: "Kilitli aydan önce kilitsiz (taslak) ay var",
    sql: `SELECT 'şube #' || t.sube_id || ' ' || t.yil || '-' || t.ay FROM bordro_donemi t
          WHERE t.durum = 'TASLAK' AND EXISTS (SELECT 1 FROM bordro_donemi k WHERE k.sube_id = t.sube_id AND k.durum = 'KİLİTLİ'
            AND k.yil = t.yil AND k.ay > t.ay) AND EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id = t.id)` },
  { kod: "kilitli-bos", seviye: "UYARI", baslik: "Kilitli ayda hiç bordro satırı yok",
    sql: `SELECT 'şube #' || d.sube_id || ' ' || d.yil || '-' || d.ay FROM bordro_donemi d
          WHERE d.durum = 'KİLİTLİ' AND NOT EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id = d.id)` },
];

export function veriKontrolu(vt: Veritabani): KontrolSonucu[] {
  const sonuc: KontrolSonucu[] = [];
  const butunluk = vt.tum<{ integrity_check: string }>("PRAGMA integrity_check(20)").map((r) => r.integrity_check);
  const tamam = butunluk.length === 1 && butunluk[0] === "ok";
  sonuc.push({ kod: "integrity", baslik: "SQLite bütünlük kontrolü (integrity_check)", seviye: "HATA",
    adet: tamam ? 0 : butunluk.length, ornekler: tamam ? [] : butunluk });
  const fk = vt.tum<{ table: string; rowid: number; parent: string }>("PRAGMA foreign_key_check");
  sonuc.push({ kod: "foreign-key", baslik: "Yabancı anahtar kontrolü (silinmiş kayda bağlı satır)", seviye: "HATA",
    adet: fk.length, ornekler: fk.slice(0, 20).map((r) => `${r.table} #${r.rowid} → ${r.parent}`) });
  for (const k of KURALLAR) {
    const satirlar = vt.tum<Record<string, string>>(k.sql).map((r) => String(Object.values(r)[0]));
    sonuc.push({ kod: k.kod, baslik: k.baslik, seviye: k.seviye, adet: satirlar.length, ornekler: satirlar.slice(0, 20) });
  }
  return sonuc;
}
