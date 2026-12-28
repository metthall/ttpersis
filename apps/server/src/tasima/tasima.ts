/**
 * SQLite (masaüstü sürümü) → PostgreSQL veri taşıma aracı.
 *  - Kaynak dosya SALT OKUNUR açılır; hiçbir şekilde değiştirilmez.
 *  - Her şey TEK PostgreSQL işleminde yapılır: herhangi bir hata ya da doğrulama farkında ROLLBACK (hiçbir şey yazılmaz).
 *  - Önce DENEME modu (varsayılan): aynı işlem çalışır, doğrulama raporu üretilir, sonra HER ZAMAN geri alınır.
 *  - Doğrulama: tablo satır sayısı + her tam sayı (kuruş) sütununun toplamı kaynak ile hedefte aynı olmalı.
 *  - Hedefte veri varsa (varsayılan tanımlar hariç) reddeder; mevcut veri ezilmez.
 *  - Sunucuda karşılığı olmayan tablolar raporda açıkça listelenir (AÇIK).
 *  - `anonim`: kişisel alanlar (ad, soyad, TC, IBAN, iletişim, adres, serbest metin) taşınırken uydurma değerlerle değiştirilir.
 *    Tutarlar (ücret, bordro sonuçları) olduğu gibi kalır: hesap eşitliğini sınamak için gerekli. Denetim izi anonimde taşınmaz.
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Havuz } from "@bordro/db-pg";
import { Veritabani, bordroGetir as masaustuBordroGetir } from "@bordro/db";
import { taseronAnahtar } from "@bordro/db/taseron-hesap";
import { bordroKarsilastir, duzlestir, type DonemKarsilastirma, type MasaustuHesabi } from "./bordro-dogrula.js";

/** SQLite tablo adı → PG tablo adı, yabancı anahtar sırasıyla. */
export const TASINAN_TABLOLAR: ReadonlyArray<readonly [string, string]> = [
  ["firma", "firma"], ["sube", "sube"], ["lokasyon", "lokasyon"], ["lokasyon_tipi", "lokasyon_tipi"], ["lokasyon_grup", "lokasyon_grup"],
  ["lokasyon_grup_uye", "lokasyon_grup_uye"], ["lokasyon_kaynak", "lokasyon_kaynak"], ["lokasyon_eslesme", "lokasyon_eslesme"], ["kisi", "kisi"], ["personel", "personel"],
  ["personel_gecmis", "personel_gecmis"], ["istihdam_gecmisi", "istihdam_gecmisi"], ["avans", "avans"],
  ["izin", "personel_izni"], ["icra_dosyasi", "icra_dosyasi"], ["cikis_kaydi", "cikis_kaydi"],
  ["odeme_tanimi", "odeme_tanimi"], ["kesinti_tanimi", "kesinti_tanimi"], ["parametre_seti", "parametre_seti"],
  ["bordro_donemi", "bordro_donemi"], ["bordro_kisi_kilidi", "bordro_kisi_kilidi"], ["bordro_satiri", "bordro_satiri"], ["bordro_odeme", "bordro_odeme"],
  ["arabuluculuk", "arabuluculuk"], ["arabuluculuk_kalem", "arabuluculuk_kalem"], ["arabuluculuk_vade", "arabuluculuk_vade"],
  ["maliyet_yan_hak", "maliyet_yan_hak"], ["maliyet_ticari", "maliyet_ticari"],
  ["yan_hak_tarife", "yan_hak_tarife"], ["yemek_yukleme", "yemek_yukleme"], ["yemek_bakiye_hareketi", "yemek_bakiye_hareketi"],
  ["finans_odeme", "finans_odeme"], ["finans_hareket", "finans_hareket"],
  // Puantaj / PDKS / mesai / eksik gün / norm kadro / kadro önerisi (yabancı anahtar sırasıyla: pdks_aktarim, pdks_kisi, sonra ona bağlılar)
  ["pdks_aktarim", "pdks_aktarim"], ["pdks_kisi", "pdks_kisi"], ["pdks_basim", "pdks_basim"], ["pdks_duzeltme", "pdks_duzeltme"], ["pdks_kirpma", "pdks_kirpma"],
  ["mesai_depo", "mesai_depo"], ["mesai_excel", "mesai_excel"], ["mesai_onay", "mesai_onay"], ["eksik_gun_onay", "eksik_gun_onay"],
  ["norm_kadro_donem", "norm_kadro_donem"], ["kadro_oneri_karar", "kadro_oneri_karar"],
  // Taşeron personel takibi (yabancı anahtar sırasıyla)
  ["taseron_firma", "taseron_firma"], ["taseron_iliski", "taseron_iliski"], ["taseron_yer", "taseron_yer"], ["taseron_sozlesme", "taseron_sozlesme"],
  ["taseron_surum", "taseron_surum"], ["taseron_personel", "taseron_personel"], ["taseron_puantaj", "taseron_puantaj"], ["taseron_fatura", "taseron_fatura"],
  ["taseron_sgk_liste", "taseron_sgk_liste"], ["taseron_sgk_satir", "taseron_sgk_satir"],
  // Belge şablonları, özlük belgeleri (BLOB), firma marka kiti
  ["belge_sablonu", "belge_sablonu"], ["personel_belgesi", "personel_belgesi"], ["firma_marka", "firma_marka"],
  ["denetim_izi", "denetim_izi"],
];
/** Yerel `ayar` tablosundan sunucuya taşınan ORTAK anahtarlar (kurallar ve kayıtlı eşleştirmeler). Diğer her şey bu makineye özeldir (kopya klasörü, mod vb.). */
export const TASINAN_AYARLAR: readonly string[] = ["mesai.kurallar", "puantaj.kurallar", "pdks_aktarim_eslesmeleri", "ice_aktarim_eslesmeleri", "zirve_aktarim_eslesmeleri", "rapor.sablonlar"];
/** Anonim modda içeriği kişisel veri taşıdığı için TAŞINMAYAN tablolar. */
const ANONIMDE_ATLANAN: Record<string, string> = {
  denetim_izi: "Anonim modda denetim izi taşınmaz (kişisel veri içerebilir)",
  personel_belgesi: "Anonim modda özlük belge dosyaları (BLOB) taşınmaz (kişisel veri içerir)",
};
/** Kurulumla gelen genel tanımlar: hedefte yalnız bunlar varsa kaynaktakilerle değiştirilir. */
const VARSAYILAN_TABLOLAR = new Set(["odeme_tanimi", "kesinti_tanimi"]);
/** Kurulumla gelen sabit satırlar (firma_id yok): hedefte yalnız bu kadar satır varsa kurulum varsayılanı sayılır ve kaynaktakilerle değiştirilir. */
const KURULUM_SATIRLARI: Record<string, number> = { lokasyon_tipi: 5, lokasyon_grup: 4, lokasyon_kaynak: 3, yan_hak_tarife: 6 };
/** Bilerek taşınmayanlar (yerel masaüstü ayarı vb.). */
export const BILEREK_ATLANAN: Record<string, string> = {
  ayar: "Yerel masaüstü ayarları (kopya klasörü, mod vb.) taşınmaz; yalnız ortak kurallar ve kayıtlı eşleştirmeler (TASINAN_AYARLAR) taşınır",
  sorgu_sablonu: "Database ekranı sorgu şablonları SQLite sözdizimindedir; sunucunun 11 hazır PostgreSQL şablonu kullanılır",
  pdks_ay_kadro: "Masaüstünde ay kadro aktarım ara tablosu; sunucudaki kadro önerisi bu tabloyu kullanmaz (rpc/kadro.ts, AÇIK)",
  sqlite_sequence: "SQLite iç tablosu",
};

export interface ToplamKontrol { sutun: string; kaynak: number; hedef: number; esit: boolean }
export interface TabloRaporu {
  tablo: string; hedefTablo: string; kaynakSatir: number; hedefSatir: number; esit: boolean;
  toplamlar: ToplamKontrol[]; kaynaktaOlupHedefteOlmayanSutunlar: string[]; atlandi?: string;
}
export interface TasimaRaporu {
  mod: "deneme" | "uygula"; anonim: boolean; basarili: boolean; yazildi: boolean; kaynakSurumu: number;
  tablolar: TabloRaporu[]; karsiligiOlmayanTablolar: { tablo: string; satir: number; neden: string }[];
  /** Taşıma sonrası: kaynaktaki kayıtlı bordro sonuçları ile sunucunun yeniden hesabı (ay ay; yalnız sayılar). */
  bordroKarsilastirma: DonemKarsilastirma[];
  hatalar: string[]; uyarilar: string[];
}
export interface TasimaSecenegi {
  yol: string; uygula?: boolean; anonim?: boolean;
  /** Kaynağı geçici bir KOPYADAN aç (WAL dosyalarıyla birlikte; asıl dosyaya hiç dokunulmaz). Varsayılan: evet. */
  kopyala?: boolean;
  /** Bordro sonuçlarını sunucu motoruyla yeniden hesaplayıp karşılaştır. Varsayılan: evet. */
  karsilastir?: boolean;
}

type Deger = string | number | bigint | boolean | null | Uint8Array;
type Satir = Record<string, Deger>;
interface Sutun { ad: string; tip: string; bos: boolean }

const KIMLIK_YOK = /^(ad|soyad|ad_soyad|adSoyad|tc|tcKimlikNo|tc_kimlik_no|iban)$/;

/** Geçerli (algoritmaya uyan) uydurma TC: kaynak TC'ye bire bir eşlenir, tekrarlanmaz. */
export function uydurmaTc(n: number): string {
  const d = [1, ...String(n).padStart(8, "0").split("").map(Number)];
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
  d.push((((tek * 7 - cift) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}

function jsonTemizle(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(jsonTemizle);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !KIMLIK_YOK.test(k)).map(([k, x]) => [k, jsonTemizle(x)]));
  return v;
}

function cevir(v: Deger | undefined, c: Sutun, tablo: string): unknown {
  if (v === undefined || v === null) return null;
  const hata = (n: string): never => { throw new Error(`${tablo}.${c.ad}: "${n}" değeri ${c.tip} sütununa çevrilemedi`); };
  switch (c.tip) {
    case "boolean": return typeof v === "boolean" ? v : Number(v) !== 0 && String(v).toLowerCase() !== "false";
    case "bigint": case "integer": case "smallint": {
      const n = typeof v === "bigint" ? Number(v) : Number(v);
      if (!Number.isSafeInteger(n)) hata(String(v).slice(0, 20));
      return n;
    }
    case "numeric": case "double precision": case "real": {
      const n = Number(v); if (!Number.isFinite(n)) hata(String(v).slice(0, 20)); return n;
    }
    case "date": { const m = /^\d{4}-\d{2}-\d{2}/.exec(String(v)); if (!m) hata(String(v).slice(0, 20)); return m![0]; }
    case "timestamp with time zone": case "timestamp without time zone": {
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}/.test(s)) hata(s.slice(0, 20));
      if (c.tip === "timestamp without time zone") return s;
      // SQLite varsayılanları localtime kullanır: saat dilimsiz kayıtlar İstanbul saatidir.
      // Açık Z/ofset korunur; adlandırılmış bölge geçmişteki yaz/kış saatini de doğru çözer.
      return /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace("T", " ")} Europe/Istanbul`;
    }
    case "bytea": return v instanceof Uint8Array ? Buffer.from(v) : hata("ikili değil");
    case "jsonb": case "json": { const s = String(v); try { JSON.parse(s); } catch { hata("geçersiz JSON"); } return s; }
    default: return String(v);
  }
}

interface Anonimlestirici { satir(tablo: string, s: Satir, nul: (kol: string) => boolean): void }

function anonimlestirici(): Anonimlestirici {
  const tcEsle = new Map<string, string>();
  const tcYeni = (eski: unknown): string | null => {
    if (eski === null || eski === undefined || eski === "") return null;
    const k = String(eski);
    if (!tcEsle.has(k)) tcEsle.set(k, uydurmaTc(10_000_000 + tcEsle.size + 1));
    return tcEsle.get(k)!;
  };
  const sil = (s: Satir, kolonlar: string[], nul: (k: string) => boolean): void => {
    for (const k of kolonlar) if (k in s) s[k] = nul(k) ? "-" : null;
  };
  const takmaAd = new Map<string, string>();
  return {
    satir(tablo, s, nul) {
      const id = Number(s.id ?? 0);
      switch (tablo) {
        case "firma": s.unvan = `Örnek Firma ${id} A.Ş.`; sil(s, ["vergi_no", "vergi_dairesi", "adres", "notlar", "telefon", "eposta"], nul); break;
        case "sube": sil(s, ["sgk_sicil_no"], nul); break;
        case "lokasyon": sil(s, ["adres"], nul); break;
        case "kisi": case "personel":
          s.ad = `Personel ${id}`; s.soyad = "Örnek";
          if ("tc_kimlik_no" in s) s.tc_kimlik_no = tcYeni(s.tc_kimlik_no);
          sil(s, ["iban", "sgk_sicil_no", "dogum_yeri", "baba_adi", "ana_adi", "telefon", "eposta", "adres", "notlar", "kara_liste_nedeni", "dogum_tarihi"], nul);
          break;
        case "icra_dosyasi": s.alacakli = `Alacaklı ${id}`; s.dosya_no = `D-${id}`; sil(s, ["icra_iban", "aciklama"], nul); break;
        case "arabuluculuk": s.basvurucu = `Başvurucu ${id}`; s.arabulucu = `Arabulucu ${id}`; s.buro_dosya_no = `AB-${id}`; sil(s, ["aciklama"], nul); break;
        case "finans_odeme": s.baslik = `Ödeme ${id}`; s.alici = `Alıcı ${id}`; sil(s, ["alici_iban", "aciklama", "dekont_no"], nul); break;
        case "finans_hareket": sil(s, ["aciklama", "dekont_no"], nul); break;
        case "taseron_firma": s.ad = `Taşeron ${id} Ltd.`; sil(s, ["vergi_no", "sgk_sicil", "yetkili", "telefon", "aciklama"], nul); break;
        case "taseron_iliski": case "taseron_surum": case "taseron_fatura": sil(s, ["aciklama"], nul); if ("fatura_no" in s) s.fatura_no = `F-${id}`; break;
        case "taseron_sozlesme": s.dosya_yolu = null; sil(s, ["aciklama"], nul); break;
        case "taseron_puantaj": s.kaynak = "excel:dosya"; break;
        case "taseron_sgk_liste": sil(s, ["isyeri_sicil"], nul); break;
        case "taseron_personel": case "taseron_sgk_satir": {
          // aynı kişi (anahtar) iki tabloda aynı takma adı alır: SGK mutabakatı anonim veride de eşleşir
          const eski = String(s.anahtar ?? "");
          if (!takmaAd.has(eski)) takmaAd.set(eski, `Personel T${takmaAd.size + 1}`);
          s.ad_soyad = takmaAd.get(eski)!;
          s.anahtar = taseronAnahtar(String(s.ad_soyad));
          if (s.tc !== undefined && s.tc !== null) s.tc = tcYeni(s.tc) ?? s.tc;
          sil(s, ["aciklama"], nul);
          break;
        }
        case "pdks_aktarim": s.dosya = `pdks-dosya-${id}`; break;
        case "pdks_kisi": s.ad = `Personel ${id}`; break;
        case "pdks_duzeltme": sil(s, ["aciklama", "bildiren"], nul); break;
        case "mesai_excel": s.dosya = `mesai-dosya-${id}`; break;
        case "eksik_gun_onay": sil(s, ["not_metni"], nul); break;
        case "belge_sablonu": sil(s, ["aciklama"], nul); break;
        case "firma_marka": s.logo = null; sil(s, ["alt_bilgi"], nul); break;
        case "arabuluculuk_kalem": case "arabuluculuk_vade": sil(s, ["aciklama"], nul); break;
        case "personel_gecmis": case "cikis_kaydi": case "avans": case "izin": sil(s, ["aciklama"], nul); break;
        case "bordro_satiri": for (const k of ["girdi", "sonuc"]) if (typeof s[k] === "string") s[k] = JSON.stringify(jsonTemizle(JSON.parse(s[k] as string))); break;
        default: break;
      }
    },
  };
}

const ac = (yol: string): DatabaseSync => new DatabaseSync(yol, { readOnly: true });

/** Kaynağı geçici klasöre kopyalar (dosya + varsa -wal/-shm) ve KOPYAYI açar; asıl dosyaya hiç dokunulmaz (uygulama açıkken bile güvenli). */
function kopyadanAc(yol: string): { db: DatabaseSync; temizle: () => void } {
  const klasor = mkdtempSync(join(tmpdir(), "bordro-kaynak-"));
  const hedef = join(klasor, basename(yol));
  copyFileSync(yol, hedef);
  for (const ek of ["-wal", "-shm"]) if (existsSync(yol + ek)) copyFileSync(yol + ek, hedef + ek);
  const db = new DatabaseSync(hedef);
  db.exec("PRAGMA query_only = ON");
  return { db, temizle: () => { try { db.close(); } catch { /* zaten kapalı */ } try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ } } };
}

export async function tasimaCalistir(db: Havuz, sec: TasimaSecenegi): Promise<TasimaRaporu> {
  const rapor: TasimaRaporu = {
    mod: sec.uygula ? "uygula" : "deneme", anonim: !!sec.anonim, basarili: false, yazildi: false, kaynakSurumu: 0,
    tablolar: [], karsiligiOlmayanTablolar: [], bordroKarsilastirma: [], hatalar: [], uyarilar: [],
  };
  if (!existsSync(sec.yol)) { rapor.hatalar.push("Kaynak SQLite dosyası bulunamadı"); return rapor; }
  let kaynak: DatabaseSync;
  let kopyaTemizle: (() => void) | null = null;
  try {
    if (sec.kopyala === false) kaynak = ac(sec.yol);
    else { const k = kopyadanAc(sec.yol); kaynak = k.db; kopyaTemizle = k.temizle; }
  } catch (e) { rapor.hatalar.push(`Kaynak açılamadı: ${(e as Error).message.split("\n")[0]}`); return rapor; }
  const istemci = await db.connect();
  try {
    rapor.kaynakSurumu = Number((kaynak.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
    const kaynakTablolari = (kaynak.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
    const eslesen = new Set(TASINAN_TABLOLAR.map(([s]) => s));
    for (const t of kaynakTablolari) {
      if (eslesen.has(t)) continue;
      const satir = Number((kaynak.prepare(`SELECT count(*) AS n FROM "${t}"`).get() as { n: number }).n);
      rapor.karsiligiOlmayanTablolar.push({ tablo: t, satir, neden: BILEREK_ATLANAN[t] ?? "Sunucuda henüz karşılığı yok (AÇIK)" });
    }
    if (!kaynakTablolari.includes("firma") || !kaynakTablolari.includes("personel")) throw new Error("Bu dosya bordro veritabanına benzemiyor (firma/personel tablosu yok)");

    await istemci.query("BEGIN");
    const anonim = sec.anonim ? anonimlestirici() : null;
    // 1) hedef boş mu?
    for (const [, h] of TASINAN_TABLOLAR) {
      const n = Number((await istemci.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${h}`)).rows[0]!.n);
      if (!n) continue;
      if (KURULUM_SATIRLARI[h] === n) continue;
      if (VARSAYILAN_TABLOLAR.has(h)) {
        const g = Number((await istemci.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${h} WHERE firma_id IS NULL`)).rows[0]!.n);
        if (g === n) continue;
      }
      throw new Error(`Hedef veritabanı boş değil (${h} tablosunda ${n} satır). Mevcut veri ezilmez; boş bir veritabanına taşıyın.`);
    }
    // 2) tablo tablo taşı
    for (const [s, h] of TASINAN_TABLOLAR) {
      const tr: TabloRaporu = { tablo: s, hedefTablo: h, kaynakSatir: 0, hedefSatir: 0, esit: true, toplamlar: [], kaynaktaOlupHedefteOlmayanSutunlar: [] };
      rapor.tablolar.push(tr);
      if (!kaynakTablolari.includes(s)) { tr.atlandi = "Kaynakta tablo yok"; continue; }
      if (anonim && h in ANONIMDE_ATLANAN) { tr.atlandi = ANONIMDE_ATLANAN[h]; tr.kaynakSatir = Number((kaynak.prepare(`SELECT count(*) AS n FROM "${s}"`).get() as { n: number }).n); tr.esit = true; continue; }
      const hedefSut = (await istemci.query<{ column_name: string; data_type: string; is_nullable: string; is_generated: string }>(
        "SELECT column_name, data_type, is_nullable, is_generated FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position", [h])).rows
        .filter((c) => c.is_generated !== "ALWAYS").map<Sutun>((c) => ({ ad: c.column_name, tip: c.data_type, bos: c.is_nullable === "YES" }));
      const kaynakSut = (kaynak.prepare(`PRAGMA table_info("${s}")`).all() as { name: string }[]).map((c) => c.name);
      const ortak = hedefSut.filter((c) => kaynakSut.includes(c.ad));
      tr.kaynaktaOlupHedefteOlmayanSutunlar = kaynakSut.filter((c) => !hedefSut.some((x) => x.ad === c));
      if (VARSAYILAN_TABLOLAR.has(h)) await istemci.query(`DELETE FROM ${h} WHERE firma_id IS NULL`);
      if (h in KURULUM_SATIRLARI) await istemci.query(`DELETE FROM ${h}`);
      const satirlar = kaynak.prepare(`SELECT ${ortak.map((c) => `"${c.ad}"`).join(", ")} FROM "${s}" ORDER BY ${kaynakSut.includes("id") ? "id" : "rowid"}`).all() as Satir[];
      tr.kaynakSatir = satirlar.length;
      const nul = (kol: string): boolean => !(hedefSut.find((c) => c.ad === kol)?.bos ?? true);
      const kimlikSutunu = ortak.some((c) => c.ad === "id");
      const sorgu = `INSERT INTO ${h} (${ortak.map((c) => c.ad).join(", ")}) ${kimlikSutunu ? "OVERRIDING SYSTEM VALUE " : ""}VALUES (${ortak.map((_, i) => `$${i + 1}`).join(", ")})`;
      for (const satir of satirlar) {
        anonim?.satir(s, satir, nul);
        try { await istemci.query("SAVEPOINT s"); await istemci.query(sorgu, ortak.map((c) => cevir(satir[c.ad], c, h))); await istemci.query("RELEASE SAVEPOINT s"); }
        catch (e) { throw new Error(`${h} tablosu, kaynak satır id=${String(satir.id ?? "?")}: ${(e as Error).message.split("\n")[0]}`); }
      }
      if (kimlikSutunu) await istemci.query(`SELECT setval(pg_get_serial_sequence('${h}', 'id'), COALESCE((SELECT max(id) FROM ${h}), 0) + 1, false)`);
      // 3) doğrulama: satır sayısı + tam sayı sütun toplamları
      tr.hedefSatir = Number((await istemci.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${h}`)).rows[0]!.n);
      tr.esit = tr.hedefSatir === tr.kaynakSatir;
      for (const c of ortak.filter((x) => x.tip === "bigint")) {
        const k = Number((kaynak.prepare(`SELECT COALESCE(SUM("${c.ad}"), 0) AS t FROM "${s}"`).get() as { t: number }).t);
        const t = Number((await istemci.query<{ t: number }>(`SELECT COALESCE(SUM(${c.ad}), 0)::float8 AS t FROM ${h}`)).rows[0]!.t);
        const kontrol: ToplamKontrol = { sutun: c.ad, kaynak: k, hedef: t, esit: k === t };
        tr.toplamlar.push(kontrol);
        if (!kontrol.esit) tr.esit = false;
      }
    }
    // 2b) ortak ayarlar (kurallar + kayıtlı eşleştirmeler)
    if (kaynakTablolari.includes("ayar")) {
      const yer = TASINAN_AYARLAR.map((_, i) => `$${i + 1}`).join(",");
      const satirlar = kaynak.prepare(`SELECT anahtar, deger FROM ayar WHERE anahtar IN (${TASINAN_AYARLAR.map(() => "?").join(",")})`).all(...TASINAN_AYARLAR) as { anahtar: string; deger: string }[];
      for (const a of satirlar) await istemci.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [a.anahtar, a.deger]);
      const hedefSay = Number((await istemci.query<{ n: number }>(`SELECT count(*)::int AS n FROM ayar WHERE anahtar IN (${yer})`, [...TASINAN_AYARLAR])).rows[0]!.n);
      rapor.tablolar.push({ tablo: "ayar", hedefTablo: "ayar (yalnız ortak anahtarlar)", kaynakSatir: satirlar.length, hedefSatir: hedefSay, esit: satirlar.length === hedefSay, toplamlar: [], kaynaktaOlupHedefteOlmayanSutunlar: [] });
    }
    // 2c) bordro doğrulaması: kaynaktaki KAYITLI sonuçlar ile sunucu motorunun yeniden hesabı (ay ay; geri alınan SAVEPOINT içinde, hiçbir şey değişmez)
    if (sec.karsilastir !== false) {
      for (const t of rapor.tablolar) if (/^[a-z_]+$/.test(t.hedefTablo)) await istemci.query(`ANALYZE ${t.hedefTablo}`);   // yeni yazılan tablolarda istatistik yok: ağır bordro sorguları saatlerce sürmesin (işlem içinde yapılabilir, geri alınır)
      // Masaüstü motorunun bugünkü hesabı (B): kaynağın ayrı bir GEÇİCİ kopyası en yeni şemaya yükseltilir; böylece "kayıtlı değer bayat mı, sunucu mu farklı" ayrılır.
      let masaustu: MasaustuHesabi | undefined, masaustuTemizle = () => {};
      try {
        const k = mkdtempSync(join(tmpdir(), "bordro-masaustu-")); const kopya = join(k, basename(sec.yol));
        copyFileSync(sec.yol, kopya); for (const ek of ["-wal", "-shm"]) if (existsSync(sec.yol + ek)) copyFileSync(sec.yol + ek, kopya + ek);
        const vt = new Veritabani(kopya, { kullanici: "veri-tasi" });
        masaustuTemizle = () => { try { vt.kapat(); } catch { /* kapalı */ } try { rmSync(k, { recursive: true, force: true }); } catch { /* kilit */ } };
        vt.migrasyonUygula();
        masaustu = (firmaId, yil, ay) => {
          const d = vt.tum<{ id: number; durum: string }>("SELECT d.id, d.durum FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1", { f: firmaId, y: yil, a: ay });
          if (!d.length) return null;
          vt.db.exec(`UPDATE bordro_donemi SET durum = 'TASLAK' WHERE id IN (${d.map((x) => x.id).join(",")})`);
          try {
            const sonuc = new Map<string, Map<string, number>>();
            for (const s of masaustuBordroGetir(vt, firmaId, yil, ay).satirlar) { if (!s.sonuc) continue; const m = new Map<string, number>(); duzlestir(s.sonuc, "", m); sonuc.set(s.anahtar, m); }
            return sonuc;
          } finally { for (const x of d) vt.db.prepare("UPDATE bordro_donemi SET durum = ? WHERE id = ?").run(x.durum, x.id); }
        };
      } catch (e) { rapor.uyarilar.push(`Masaüstü motoruyla karşılaştırma kurulamadı (yalnız kayıtlı ↔ sunucu yapılır): ${(e as Error).message.split("\n")[0]!.slice(0, 120)}`); masaustu = undefined; }
      try { rapor.bordroKarsilastirma = await bordroKarsilastir(istemci, masaustu); }
      catch (e) { rapor.uyarilar.push(`Bordro karşılaştırması yapılamadı: ${(e as Error).message.split("\n")[0]!.slice(0, 160)}`); }
      finally { masaustuTemizle(); }
      const farkli = rapor.bordroKarsilastirma.reduce((n, d) => n + d.farkli, 0);
      const hatali = rapor.bordroKarsilastirma.reduce((n, d) => n + d.hesaplanamayan + d.eksik, 0);
      const sunucuFarki = rapor.bordroKarsilastirma.reduce((n, d) => n + d.sunucuFarki, 0);
      const bayat = rapor.bordroKarsilastirma.reduce((n, d) => n + d.bayatKayit, 0);
      if (sunucuFarki) rapor.uyarilar.push(`SUNUCU FARKI: ${sunucuFarki} satırda masaüstü motorunun bugünkü hesabı ile sunucu hesabı FARKLI — gerçek fark, taşımadan önce incelenmeli.`);
      if (bayat) rapor.uyarilar.push(`${bayat} satırda kayıtlı değer bayat (masaüstü motoru da bugün sunucuyla aynı sonucu veriyor; kart/devir sonradan değişmiş) — sunucu hatası değil.`);
      if (farkli || hatali) rapor.uyarilar.push(`Bordro karşılaştırması: ${farkli} satırda sonuç farkı, ${hatali} satır yeniden hesaplanamadı/eksik (ay ay ayrıntı raporda; taşıma yine de doğrulandı, farklar gözden geçirilmeli).`);
    }
    if (kaynakSurumKucuk(rapor.kaynakSurumu)) rapor.uyarilar.push(`Kaynak şema sürümü ${rapor.kaynakSurumu} (güncel ${SON_KAYNAK_SURUMU}'dan eski): yeni sütunlar varsayılan değerle dolar; eski dosya önce masaüstü programında açılıp güncellenebilir.`);
    for (const t of rapor.tablolar) {
      if (!t.esit) rapor.hatalar.push(`${t.tablo}: doğrulama FARKI (satır ${t.kaynakSatir}→${t.hedefSatir}${t.toplamlar.filter((x) => !x.esit).map((x) => `, ${x.sutun} toplamı ${x.kaynak}→${x.hedef}`).join("")})`);
      if (t.kaynaktaOlupHedefteOlmayanSutunlar.length) rapor.uyarilar.push(`${t.tablo}: sunucuda karşılığı olmayan sütunlar taşınmadı: ${t.kaynaktaOlupHedefteOlmayanSutunlar.join(", ")}`);
    }
    if (rapor.karsiligiOlmayanTablolar.some((t) => t.satir > 0 && !(t.tablo in BILEREK_ATLANAN))) rapor.uyarilar.push("Sunucuda karşılığı olmayan, VERİ İÇEREN tablolar var: bu veriler TAŞINMADI (AÇIK).");
    if (rapor.hatalar.length) throw new Error("Doğrulama farkı: hiçbir şey yazılmadı");
    rapor.basarili = true;
    if (sec.uygula) {
      await istemci.query(
        "INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, olay, yeni) VALUES ('veri-tasima', 'veri_tasima', 0, 'EKLE', 'VERI_TASIMA', $1::jsonb)",
        [JSON.stringify({ kaynakSurumu: rapor.kaynakSurumu, anonim: rapor.anonim, tablolar: rapor.tablolar.map((t) => ({ t: t.hedefTablo, n: t.hedefSatir })) })]);
      await istemci.query("COMMIT");
      rapor.yazildi = true;
    } else {
      await istemci.query("ROLLBACK");   // deneme modu: doğrulama bitti, hiçbir şey kalıcı olmaz
    }
  } catch (e) {
    try { await istemci.query("ROLLBACK"); } catch { /* işlem zaten bitmiş olabilir */ }
    rapor.basarili = false; rapor.yazildi = false;
    if (!rapor.hatalar.length || !String((e as Error).message).startsWith("Doğrulama farkı")) rapor.hatalar.push((e as Error).message.split("\n")[0]!);
  } finally {
    istemci.release();
    if (kopyaTemizle) kopyaTemizle(); else kaynak.close();
  }
  return rapor;
}
/** Bu araçla denenen en yeni masaüstü şema sürümü. */
export const SON_KAYNAK_SURUMU = 46;
const kaynakSurumKucuk = (s: number): boolean => s > 0 && s < SON_KAYNAK_SURUMU;

/** İnsan okuyacak düz Türkçe özet (kişisel veri içermez: yalnız sayılar). */
export function raporMetni(r: TasimaRaporu): string {
  const s: string[] = [];
  s.push(`VERİ TAŞIMA RAPORU — mod: ${r.mod === "uygula" ? "UYGULA" : "DENEME (hiçbir şey yazılmaz)"}${r.anonim ? ", ANONİM" : ""}`);
  s.push(`Kaynak şema sürümü: ${r.kaynakSurumu}`);
  s.push("", "Tablo".padEnd(22) + "Kaynak".padStart(8) + "Hedef".padStart(8) + "  Durum");
  for (const t of r.tablolar) s.push(t.hedefTablo.padEnd(22) + String(t.kaynakSatir).padStart(8) + String(t.hedefSatir).padStart(8) + "  " + (t.atlandi ? `ATLANDI: ${t.atlandi}` : t.esit ? `TAMAM (${t.toplamlar.length} toplam kontrolü)` : "FARK VAR"));
  if (r.karsiligiOlmayanTablolar.length) {
    s.push("", "SUNUCUDA KARŞILIĞI OLMAYAN TABLOLAR (taşınmadı):");
    for (const t of r.karsiligiOlmayanTablolar) s.push(`  - ${t.tablo}: ${t.satir} satır — ${t.neden}`);
  }
  if (r.bordroKarsilastirma.length) {
    s.push("", "BORDRO KARŞILAŞTIRMASI (kaynaktaki kayıtlı sonuç ↔ sunucu motoru; ay ay):", "  Dönem".padEnd(16) + "Satır".padStart(7) + "Farklı".padStart(8) + "Hesaplanamayan".padStart(16) + "  Bayat/SunucuFarkı".padStart(19) + "  Kilitli(fark)".padStart(15) + "  1kr/≤1TL/≤100TL/üstü".padEnd(24) + "  Fark aralığı (kuruş)");
    for (const d of r.bordroKarsilastirma) s.push(`  ${d.donem}`.padEnd(16) + String(d.satir).padStart(7) + String(d.farkli).padStart(8) + String(d.hesaplanamayan + d.eksik).padStart(16) + `  ${d.bayatKayit}/${d.sunucuFarki}`.padStart(19) + `  ${d.kilitliSatir}(${d.kilitliFarkli})`.padStart(15) + `  ${d.dagilim.kurus1}/${d.dagilim.kurus2_100}/${d.dagilim.tl1_100}/${d.dagilim.tl100Ustu}`.padEnd(24) + (d.farkli ? `  en çok ${d.enCokFarkKurus}, alanlar: ${d.alanlar.map((a) => `${a.alan}×${a.adet}`).join(", ")}` : ""));
  }
  for (const u of r.uyarilar) s.push(`UYARI: ${u}`);
  for (const h of r.hatalar) s.push(`HATA: ${h}`);
  s.push("", r.basarili ? (r.yazildi ? "SONUÇ: taşındı ve doğrulandı." : "SONUÇ: deneme başarılı; gerçek taşıma için --uygula ekleyin.") : "SONUÇ: BAŞARISIZ — hiçbir şey yazılmadı.");
  return s.join("\n");
}
