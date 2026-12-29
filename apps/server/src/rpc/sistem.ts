/**
 * Sistem kanalları (web Ayarlar): `uygulama:veriKontrol` (tutarlılık kuralları, yalnız okur), `uygulama:gunluk` (sunucu günlüğünün
 * temizlenmiş son satırları), `uygulama:yedekler` / `uygulama:yedekAl` (sunucudaki şifreli yedekler; geri yükleme WEB'DEN YAPILMAZ: geri-koy aracı).
 * İzinler: veri kontrolü `sistem.kontrol`, günlük `sistem.gunluk`, yedek `yedek.yonet` (hepsi varsayılan yalnız Yönetici).
 */
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Havuz } from "@bordro/db-pg";
import { migrasyonDosyalari, uygulananlar } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { yedekIsleyici } from "../yedek-zamanlayici.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import { yuklemeKimligi } from "./pdks.js";

export interface KontrolSonucu { kod: string; baslik: string; adet: number; ornekler: string[]; seviye: "HATA" | "UYARI" }
interface Kural { kod: string; baslik: string; seviye: "HATA" | "UYARI"; sql: string }

/** Masaüstü bakim.ts ile aynı kurallar (PostgreSQL sözdizimi). Her satır tek "ornek" kolonu döndürür; örnekler yalnız tablo + id içerir (ad/TC yok). */
export const KURALLAR: readonly Kural[] = [
  { kod: "personel-sube", seviye: "HATA", baslik: "Personelin şubesi başka firmaya ait",
    sql: "SELECT 'personel #' || p.id AS ornek FROM personel p JOIN sube s ON s.id = p.sube_id WHERE s.firma_id <> p.firma_id" },
  { kod: "personel-tarih", seviye: "HATA", baslik: "İşten çıkış tarihi işe girişten önce",
    sql: "SELECT 'personel #' || id AS ornek FROM personel WHERE isten_cikis IS NOT NULL AND isten_cikis < ise_giris" },
  { kod: "personel-tc", seviye: "UYARI", baslik: "Aynı firmada aynı TC ile birden çok aktif personel",
    sql: `SELECT 'TC tekrarı: ' || count(*) || ' aktif kart (firma #' || firma_id || ')' AS ornek FROM personel
          WHERE tc_kimlik_no IS NOT NULL AND tc_kimlik_no <> '' AND isten_cikis IS NULL GROUP BY firma_id, tc_kimlik_no HAVING count(*) > 1` },
  { kod: "kisi-cift-firma", seviye: "UYARI", baslik: "Aynı kişinin iki farklı firmada birden açık kartı var (eski firmada çıkış girilmemiş olabilir)",
    sql: `SELECT 'kişi #' || p.kisi_id || ': firma #' || p.firma_id || ' (kart #' || p.id || ') ve firma #' || o.firma_id || ' (kart #' || o.id || ')' AS ornek
          FROM personel p JOIN personel o ON o.kisi_id = p.kisi_id AND o.firma_id > p.firma_id
          WHERE p.isten_cikis IS NULL AND o.isten_cikis IS NULL ORDER BY p.kisi_id` },
  { kod: "personel-kisi", seviye: "UYARI", baslik: "TC numarası olan personel bir Kişi Kartına bağlı değil",
    sql: `SELECT 'personel #' || id AS ornek FROM personel WHERE tc_kimlik_no IS NOT NULL AND trim(tc_kimlik_no) <> '' AND kisi_id IS NULL` },
  { kod: "istihdam-cakisma", seviye: "HATA", baslik: "Önceki çalışma dönemi kartın dönemiyle çakışıyor",
    sql: "SELECT 'istihdam_gecmisi #' || g.id AS ornek FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE g.isten_cikis >= p.ise_giris" },
  { kod: "satir-firma", seviye: "HATA", baslik: "Bordro satırının personeli dönemin firmasında değil",
    sql: `SELECT 'bordro_satiri #' || b.id AS ornek FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          JOIN sube s ON s.id = d.sube_id JOIN personel p ON p.id = b.personel_id WHERE p.firma_id <> s.firma_id` },
  { kod: "satir-cift", seviye: "HATA", baslik: "Aynı personelin aynı ay ve çalışma döneminde birden çok şubede bordro satırı",
    sql: `SELECT 'personel #' || b.personel_id || ' ' || d.yil || '-' || d.ay AS ornek FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          GROUP BY b.personel_id, d.yil, d.ay, d.puantaj_no, coalesce(b.istihdam_id, 0) HAVING count(*) > 1` },
  { kod: "satir-donem", seviye: "UYARI", baslik: "Bordro satırının çalışma dönemi o aya düşmüyor",
    sql: `SELECT 'bordro_satiri #' || b.id AS ornek FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
          JOIN istihdam_gecmisi g ON g.id = b.istihdam_id
          WHERE to_char(g.ise_giris, 'YYYY-MM') > to_char(make_date(d.yil, d.ay, 1), 'YYYY-MM') OR to_char(g.isten_cikis, 'YYYY-MM') < to_char(make_date(d.yil, d.ay, 1), 'YYYY-MM')` },
  { kod: "satir-sonuc", seviye: "HATA", baslik: "Bordro satırında sonuç alanları eksik",
    sql: `SELECT 'bordro_satiri #' || id AS ornek FROM bordro_satiri WHERE sonuc->>'netOdenecek' IS NULL OR girdi->'puantaj' IS NULL` },
  { kod: "satir-net", seviye: "HATA", baslik: "Bordro satırının net tutarı sonuçla uyuşmuyor",
    sql: `SELECT 'bordro_satiri #' || id AS ornek FROM bordro_satiri
          WHERE (sonuc->>'netOdenecek') ~ '^-?[0-9]+(\\.[0-9]+)?$' AND net_odenecek_kurus <> round((sonuc->>'netOdenecek')::numeric * 100)` },
  { kod: "kilit-sira", seviye: "UYARI", baslik: "Kilitli aydan önce kilitsiz (taslak) ay var",
    sql: `SELECT 'şube #' || t.sube_id || ' ' || t.yil || '-' || t.ay AS ornek FROM bordro_donemi t
          WHERE t.durum = 'TASLAK' AND EXISTS (SELECT 1 FROM bordro_donemi k WHERE k.sube_id = t.sube_id AND k.durum = 'KİLİTLİ' AND k.yil = t.yil AND k.ay > t.ay)
            AND EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id = t.id)` },
  { kod: "kilitli-bos", seviye: "UYARI", baslik: "Kilitli ayda hiç bordro satırı yok",
    sql: `SELECT 'şube #' || d.sube_id || ' ' || d.yil || '-' || d.ay AS ornek FROM bordro_donemi d
          WHERE d.durum = 'KİLİTLİ' AND NOT EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id = d.id)` },
];

export async function veriKontrolu(db: Havuz): Promise<KontrolSonucu[]> {
  const sonuc: KontrolSonucu[] = [];
  const beklenen = migrasyonDosyalari().length;
  const uyg = (await uygulananlar(db)).length;
  sonuc.push({ kod: "sema", baslik: "Veritabanı şema sürümü programla uyumlu", seviye: "HATA", adet: uyg === beklenen ? 0 : 1, ornekler: uyg === beklenen ? [] : [`uygulanan ${uyg}, beklenen ${beklenen}`] });
  for (const k of KURALLAR) {
    try {
      const r = await db.query<{ ornek: string }>(`${k.sql} LIMIT 5000`);
      sonuc.push({ kod: k.kod, baslik: k.baslik, seviye: k.seviye, adet: r.rows.length, ornekler: r.rows.slice(0, 20).map((x) => String(x.ornek)) });
    } catch {
      sonuc.push({ kod: k.kod, baslik: k.baslik, seviye: "UYARI", adet: 1, ornekler: ["Bu kural çalıştırılamadı (şema farkı olabilir)"] });
    }
  }
  return sonuc;
}

// ── Günlük ─────────────────────────────────────────────────────────────
const GUNLUK_DOSYASI = fileURLToPath(new URL("../../../../kayit/sunucu.log", import.meta.url));
const OKUMA_BAYT = 768 * 1024;
const GIZLI_ANAHTAR = /parola|password|sifre|token|belirtec|secret|authorization|cookie|csrf|tc|iban|eposta|email|telefon|kullanici|ad$|soyad|ip$/i;

/** Günlük satırından parola/belirteç/TC/IBAN/e-posta/IP/kullanıcı adı gibi kişisel ya da gizli değerleri siler. */
export function gunlukTemizle(satir: string): string {
  let s = satir;
  try {
    const j = JSON.parse(s) as Record<string, unknown>;
    if (j && typeof j === "object" && !Array.isArray(j)) {
      for (const k of Object.keys(j)) if (GIZLI_ANAHTAR.test(k)) j[k] = "***";
      s = JSON.stringify(j);
    }
  } catch { /* JSON değil: yalnız desen temizliği */ }
  return s
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, "***IBAN***")
    .replace(/\b\d{11}\b/g, "***")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "***@***")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "*.*.*.*")
    .replace(/(parola|password|sifre|token|belirtec|secret|csrf)(["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, "$1$2***")
    .replace(/\?[^\s"']*/g, "?…");
}

async function sonSatirlar(yol: string, adet: number): Promise<string[]> {
  const f = await open(yol, "r");
  try {
    const { size } = await f.stat();
    const baslangic = Math.max(0, size - OKUMA_BAYT);
    const tampon = Buffer.alloc(size - baslangic);
    await f.read(tampon, 0, tampon.length, baslangic);
    const satirlar = tampon.toString("utf8").split(/\r?\n/).filter((x) => x.trim());
    if (baslangic > 0) satirlar.shift(); // kesilmiş ilk satır
    return satirlar.slice(-adet);
  } finally { await f.close(); }
}

// ── Yedekler ───────────────────────────────────────────────────────────
const YEDEK_AD = /^hrstudio-\d{8}-\d{6}\.hryedek$/;
export async function yedekListesi(): Promise<Array<{ dosya: string; zaman: string; boyut: number }>> {
  const klasor = process.env.TT_BACKUP_DIR?.trim();
  if (!klasor) return [];
  let adlar: string[] = [];
  try { adlar = (await readdir(klasor)).filter((a) => YEDEK_AD.test(a)); } catch { return []; }
  const liste = await Promise.all(adlar.sort().reverse().slice(0, 30).map(async (a) => {
    const s = await stat(join(klasor, a));
    return { dosya: a, zaman: s.mtime.toISOString(), boyut: s.size };
  }));
  return liste;
}

/** Maaş Çalışmaları: yüklenen tablo/Excel dosyasını YALNIZ OKUR (Python işçisi `tablo.oku` / `excel.ozet`); kullanıcı kodu çalıştırılmaz. */
async function dosyaOku<T extends { dosya: string }>(c: Ctx, a: unknown[], yontem: string): Promise<T> {
  const r = z.tuple([z.string().regex(/^yukleme:\d+$/)]).safeParse(a);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "Önce dosyayı seçin (tarayıcıdan yükleme gerekir)");
  const [yol] = r.data;
  const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "tablo");
  try {
    const o = await c.isci.cagir<T>(yontem, { yol: g.yol }, 120_000);
    return { ...o, dosya: g.dosyaAdi };
  } catch (e) {
    throw new HttpHatasi(422, "dosya-okunamadi", `Dosya okunamadı: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  } finally { await g.bitir(); }
}

export const sistemKanallari = {
  tabloOku: (c: Ctx, a: unknown[]) => dosyaOku(c, a, "tablo.oku"),
  excelOzet: (c: Ctx, a: unknown[]) => dosyaOku(c, a, "excel.ozet"),
  async veriKontrol(c: Ctx): Promise<KontrolSonucu[]> {
    const r = await veriKontrolu(c.db);
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: "VERI_KONTROLU", yeni: { hatali: r.filter((x) => x.adet > 0).length }, ip: c.ip });
    return r;
  },
  async gunluk(c: Ctx, a: unknown[]): Promise<{ yol: string; satirlar: string[] }> {
    const r = z.tuple([z.number().int().min(1).max(2000).default(500)]).safeParse(a.length ? a : [500]);
    if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "Satır sayısı 1–2000 olmalı");
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: "SUNUCU_GUNLUGU_GORULDU", ip: c.ip });
    try {
      return { yol: "kayit/sunucu.log (sunucu bilgisayarı)", satirlar: (await sonSatirlar(GUNLUK_DOSYASI, r.data[0])).map(gunlukTemizle) };
    } catch {
      return { yol: "kayit/sunucu.log (bulunamadı)", satirlar: ["Günlük dosyası yok: sunucu otomatik başlatma görevi dışında (elle) çalışıyor olabilir."] };
    }
  },
  async yedekler(): Promise<Array<{ dosya: string; zaman: string; boyut: number }>> { return yedekListesi(); },
  async yedekAl(c: Ctx): Promise<{ dosya: string; zaman: string; boyut: number }> {
    if (!process.env.TT_BACKUP_DIR?.trim() || !process.env.TT_BACKUP_PASSWORD) throw new HttpHatasi(503, "yedek-kapali", "Yedek ayarlı değil (TT_BACKUP_DIR / TT_BACKUP_PASSWORD)");
    const onceki = (await yedekListesi())[0]?.dosya;
    const kod = await yedekIsleyici.calistir().catch(() => 1);
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: kod === 0 ? "YEDEK_ALINDI" : "YEDEK_BASARISIZ", yeni: { kod }, ip: c.ip });
    if (kod === 4) throw new HttpHatasi(409, "yedek-suruyor", "Başka bir yedek sürüyor; bitince tekrar deneyin");
    if (kod !== 0 && kod !== 3) throw new HttpHatasi(503, "yedek-basarisiz", "Yedek alınamadı (ayrıntı sunucu günlüğünde)");
    const yeni = (await yedekListesi())[0];
    if (!yeni || yeni.dosya === onceki) throw new HttpHatasi(503, "yedek-basarisiz", "Yedek alınamadı (yeni dosya oluşmadı)");
    return yeni; // kod 3 = yalnız ikinci kopya yazılamadı: yedek alındı, uyarı sunucu günlüğünde ve yedek durumunda
  },
};
