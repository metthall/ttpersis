/**
 * Taşeron personel takibi kanalları (`taseron:*`) — packages/db/src/taseron.ts (masaüstü, SQLite) ile aynı kurallar, PostgreSQL üzerinde.
 * Taşeron personel bordroda hesaplanmaz; puantaj → 15 günlük fatura → SGK hizmet listesi mutabakatı izlenir.
 * Tablolar (`taseron_*`) `kayit:*` ile de yazılır (kayit.ts); burada özet, hesap, dosya okuma ve toplu işlemler vardır.
 * Dosyalar tarayıcıdan `POST /api/yukle?amac=taseron` ile yüklenir (`yukleme:<kimlik>`); Python `taseron.*` yöntemleri okur (DB'ye yazmaz).
 * Fark: masaüstü puantaj aktarımı öncesi otomatik dosya yedeği alır; sunucuda zamanlanmış yedek esastır. Sözleşme dosyası saklama AÇIK (web'de yok).
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import {
  faturaDonemi, satirTutari, taseronAnahtar, taseronHesapla, taseronParametreDogrula,
} from "@bordro/db/taseron-hesap";
import type {
  TaseronDonemHesabi, TaseronDonemOzeti, TaseronFaturaDosyasi, TaseronFaturaSatiri, TaseronFirmaSatiri, TaseronOzeti, TaseronParametreleri,
  TaseronPuantajDosyasi, TaseronPuantajGirdisi, TaseronPuantajOnizleme, TaseronPuantajSatiri, TaseronSgkDosyasi, TaseronSgkMutabakatSatiri,
  TaseronSgkMutabakati, TaseronSozlesmeSatiri, TaseronSurumu, TaseronYerEslesmesi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const tarihGecerli = (t: string): boolean => TARIH.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const temizAd = (ad: string) => ad.replace(/\s+/g, " ").trim();
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const bosTarih = z.string().regex(TARIH);

type Db = Havuz | Istemci;

/* ---------------------------------------------------------------- erişim (firma kapsamı) */

/** İlişki var ve firması çağıranın kapsamında mı? Yoksa 404, kapsam dışıysa 403. */
export async function iliskiKapisi(db: Db, k: Kimlik, iliskiId: number): Promise<{ firma_id: number; taseron_firma_id: number }> {
  const r = (await db.query<{ firma_id: number; taseron_firma_id: number }>("SELECT firma_id, taseron_firma_id FROM taseron_iliski WHERE id = $1", [iliskiId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "İlişki bulunamadı");
  if (!firmaErisimi(k, Number(r.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: Number(r.firma_id) });
  return { firma_id: Number(r.firma_id), taseron_firma_id: Number(r.taseron_firma_id) };
}
/** Taşeron firma görünür mü: hiç ilişkisi yoksa (yeni açılmış) ya da ilişkilerinden biri çağıranın firmalarındaysa. */
export async function taseronFirmaKapisi(db: Db, k: Kimlik, tfId: number): Promise<void> {
  if (!(await db.query("SELECT 1 FROM taseron_firma WHERE id = $1", [tfId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Taşeron firma bulunamadı");
  const f = firmaSuzgeci(k);
  const gorunur = (await db.query(
    `SELECT 1 WHERE $2::bigint[] IS NULL OR NOT EXISTS (SELECT 1 FROM taseron_iliski WHERE taseron_firma_id = $1)
        OR EXISTS (SELECT 1 FROM taseron_iliski WHERE taseron_firma_id = $1 AND firma_id = ANY($2))`, [tfId, f])).rowCount === 1;
  if (!gorunur) throw new HttpHatasi(404, "bulunamadi", "Taşeron firma bulunamadı", { denetle: true, neden: "firma-izni-yok", tablo: "taseron_firma", kayitId: tfId });
}
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};

/* ---------------------------------------------------------------- kayit:* kontrolleri (kayit.ts çağırır) */

/** Genel kayıt kanalı için taşeron tablolarının tutarlılık kontrolü (masaüstü `taseronKontrol` ile aynı). `eski`: güncellemede mevcut satır. */
export async function taseronKayitKontrol(q: Db, tablo: string, kayit: Record<string, unknown>, eski: Record<string, unknown> | null): Promise<void> {
  const y = { ...(eski ?? {}), ...kayit };
  const metin = (v: unknown) => String(v ?? "").trim();
  if (tablo === "taseron_firma" && !metin(y.ad)) throw hata422("Taşeron firma adı boş olamaz");
  if (tablo === "taseron_iliski") {
    if (!(await q.query("SELECT 1 FROM firma WHERE id = $1", [y.firma_id])).rowCount) throw hata422("Firma bulunamadı");
    if (!(await q.query("SELECT 1 FROM taseron_firma WHERE id = $1", [y.taseron_firma_id])).rowCount) throw hata422("Taşeron firma bulunamadı");
    if (eski && (Number(eski.firma_id) !== Number(y.firma_id) || Number(eski.taseron_firma_id) !== Number(y.taseron_firma_id))) {
      throw hata422("İlişkinin firması/taşeronu değiştirilemez; yeni ilişki ekleyin");
    }
  }
  if (tablo === "taseron_yer") {
    if (!(await q.query("SELECT 1 FROM taseron_iliski WHERE id = $1", [y.iliski_id])).rowCount) throw hata422("İlişki bulunamadı");
    if (!metin(y.ad)) throw hata422("Yer adı boş olamaz");
    if (!metin(y.grup)) throw hata422("Fiyat grubu boş olamaz");
  }
  if (tablo === "taseron_sozlesme" && !metin(y.ad)) throw hata422("Sözleşme adı boş olamaz");
  if (tablo === "taseron_puantaj") {
    const i = (await q.query<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = $1", [y.iliski_id])).rows[0];
    if (!i) throw hata422("İlişki bulunamadı");
    const p = (await q.query<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_personel WHERE id = $1", [y.personel_id])).rows[0];
    if (!p || Number(p.taseron_firma_id) !== Number(i.taseron_firma_id)) throw hata422("Personel bu taşerona ait değil");
    if (y.yer_id != null) {
      const yer = (await q.query<{ iliski_id: number }>("SELECT iliski_id FROM taseron_yer WHERE id = $1", [y.yer_id])).rows[0];
      if (!yer || Number(yer.iliski_id) !== Number(y.iliski_id)) throw hata422("Yer bu ilişkiye ait değil");
    }
    if (!tarihGecerli(metin(y.tarih))) throw hata422("Tarih geçersiz (YYYY-AA-GG)");
  }
  if (tablo === "taseron_personel") {
    if (!metin(y.ad_soyad)) throw hata422("Ad soyad boş olamaz");
    // anahtar kayıt kanalında da tutarlı kalsın: ad değişince yeniden üretilir (kayit.ts bu alanı yazar)
  }
}

/* ---------------------------------------------------------------- sözleşme sürümleri */

interface SurumHam { id: number; iliski_id: number; sozlesme_id: number | null; gecerli_from: string; parametre: unknown; aciklama: string | null }
function surumSatiri(r: SurumHam): TaseronSurumu {
  return {
    id: Number(r.id), iliskiId: Number(r.iliski_id), sozlesmeId: r.sozlesme_id === null ? null : Number(r.sozlesme_id), gecerliFrom: r.gecerli_from, aciklama: r.aciklama,
    parametre: taseronParametreDogrula(typeof r.parametre === "string" ? JSON.parse(r.parametre) : r.parametre),
  };
}
async function surumleri(db: Db, iliskiId: number): Promise<TaseronSurumu[]> {
  return (await db.query<SurumHam>("SELECT * FROM taseron_surum WHERE iliski_id = $1 ORDER BY gecerli_from DESC", [iliskiId])).rows.map(surumSatiri);
}
async function aktifSurum(db: Db, iliskiId: number, tarih: string): Promise<TaseronSurumu | null> {
  const r = (await db.query<SurumHam>("SELECT * FROM taseron_surum WHERE iliski_id = $1 AND gecerli_from <= $2 ORDER BY gecerli_from DESC LIMIT 1", [iliskiId, tarih])).rows[0];
  return r ? surumSatiri(r) : null;
}

/* ---------------------------------------------------------------- puantaj */

interface PuantajHam {
  id: number; personel_id: number; ad_soyad: string; yer_id: number | null; yer_ad: string | null; grup: string | null;
  tarih: string; giris: string | null; cikis: string | null; mesai_saat: number | null; excel_tutar_kurus: number | null;
}
async function puantajSatirlari(db: Db, iliskiId: number, bas: string, bit: string): Promise<PuantajHam[]> {
  const r = await db.query<PuantajHam>(
    `SELECT p.id, p.personel_id, k.ad_soyad, p.yer_id, y.ad AS yer_ad, y.grup, p.tarih, p.giris, p.cikis, p.mesai_saat, p.excel_tutar_kurus
       FROM taseron_puantaj p
       JOIN taseron_personel k ON k.id = p.personel_id
       LEFT JOIN taseron_yer y ON y.id = p.yer_id
      WHERE p.iliski_id = $1 AND p.tarih BETWEEN $2 AND $3
      ORDER BY p.tarih, k.ad_soyad COLLATE "tr-TR-x-icu", p.id`, [iliskiId, bas, bit]);
  return r.rows.map((x) => ({
    ...x, id: Number(x.id), personel_id: Number(x.personel_id), yer_id: x.yer_id === null ? null : Number(x.yer_id),
    mesai_saat: x.mesai_saat === null ? null : Number(x.mesai_saat), excel_tutar_kurus: x.excel_tutar_kurus === null ? null : Number(x.excel_tutar_kurus),
  }));
}
const girdiye = (r: PuantajHam): TaseronPuantajGirdisi => ({
  personelId: r.personel_id, ad: r.ad_soyad, yerId: r.yer_id, yer: r.yer_ad ?? "", grup: r.grup ?? "A",
  tarih: r.tarih, giris: r.giris, cikis: r.cikis, mesaiSaat: r.mesai_saat,
});

async function puantajOnizle(db: Db, iliskiId: number, dosya: TaseronPuantajDosyasi): Promise<TaseronPuantajOnizleme> {
  const il = (await db.query<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = $1", [iliskiId])).rows[0];
  if (!il) throw hata422("İlişki bulunamadı");
  if (dosya.satirlar.length === 0) throw hata422("Dosyada puantaj satırı yok");
  const tarihler = dosya.satirlar.map((s) => s.tarih).sort();
  const yerler = (await db.query<{ id: number; ad: string; grup: string }>("SELECT id, ad, grup FROM taseron_yer WHERE iliski_id = $1", [iliskiId])).rows;
  const yerHarita = new Map(yerler.map((y) => [taseronAnahtar(y.ad), y]));
  const yerSay = new Map<string, number>();
  const kisiGun = new Map<string, { ad: string; gunler: Set<string> }>();
  const mukerrer = new Map<string, { ad: string; tarih: string; yer: string; adet: number }>();
  for (const s of dosya.satirlar) {
    yerSay.set(s.yer, (yerSay.get(s.yer) ?? 0) + 1);
    const k = taseronAnahtar(s.ad);
    const kg = kisiGun.get(k) ?? { ad: temizAd(s.ad), gunler: new Set<string>() };
    kg.gunler.add(s.tarih);
    kisiGun.set(k, kg);
    const mk = `${k}|${s.tarih}|${s.yer}`;
    const m = mukerrer.get(mk);
    if (m) m.adet += 1; else mukerrer.set(mk, { ad: temizAd(s.ad), tarih: s.tarih, yer: s.yer, adet: 1 });
  }
  const mevcut = new Set((await db.query<{ anahtar: string }>("SELECT anahtar FROM taseron_personel WHERE taseron_firma_id = $1", [il.taseron_firma_id])).rows.map((r) => r.anahtar));
  const mevcutSatir = Number((await db.query<{ n: number }>(
    "SELECT COUNT(*) AS n FROM taseron_puantaj WHERE iliski_id = $1 AND tarih BETWEEN $2 AND $3 AND kaynak LIKE 'excel%'", [iliskiId, tarihler[0], tarihler.at(-1)])).rows[0]!.n);
  return {
    satir: dosya.satirlar.length,
    bas: tarihler[0]!,
    bit: tarihler.at(-1)!,
    excelToplamKurus: dosya.sayfalar.reduce((t, s) => t + s.excelToplamKurus, 0),
    yerler: [...yerSay].map(([ad, satir]) => {
      const y = yerHarita.get(taseronAnahtar(ad));
      return { ad, satir, yerId: y ? Number(y.id) : null, grup: y?.grup ?? "A" };
    }),
    kisiler: [...kisiGun].map(([k, v]) => ({ ad: v.ad, gun: v.gunler.size, var: mevcut.has(k) })).sort((a, b) => a.ad.localeCompare(b.ad, "tr")),
    mukerrer: [...mukerrer.values()].filter((m) => m.adet > 1),
    mevcutSatir,
  };
}

/** Dosyadaki tarih aralığında önceki Excel kaynaklı satırlar silinip yeniden yazılır; elle girilenlere dokunulmaz. */
async function puantajAktar(db: Havuz, k: Kimlik, ip: string | null, iliskiId: number, dosya: TaseronPuantajDosyasi, yerEslesmeleri: TaseronYerEslesmesi[], kaynakAdi: string) {
  if (dosya.satirlar.length === 0) throw hata422("Dosyada puantaj satırı yok");
  for (const s of dosya.satirlar) if (!tarihGecerli(s.tarih)) throw hata422(`Geçersiz tarih: ${s.tarih}`);
  return islem(db, async (q) => {
    const il = (await q.query<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = $1 FOR UPDATE", [iliskiId])).rows[0];
    if (!il) throw hata422("İlişki bulunamadı");
    let yeniYer = 0;
    const yerId = new Map<string, number | null>();
    const mevcutYerler = (await q.query<{ id: number; ad: string }>("SELECT id, ad FROM taseron_yer WHERE iliski_id = $1", [iliskiId])).rows.map((y) => ({ id: Number(y.id), ad: y.ad }));
    for (const e of yerEslesmeleri) {
      if (e.yerId) {
        if (!mevcutYerler.some((y) => y.id === e.yerId)) throw hata422(`Yer bulunamadı: ${e.ad}`);
        yerId.set(e.ad, e.yerId);
        continue;
      }
      const bulunan = mevcutYerler.find((y) => taseronAnahtar(y.ad) === taseronAnahtar(e.ad));
      if (bulunan) { yerId.set(e.ad, bulunan.id); continue; }
      if (!e.ad.trim()) { yerId.set(e.ad, null); continue; }
      const yid = Number((await q.query<{ id: number }>("INSERT INTO taseron_yer (iliski_id, ad, grup) VALUES ($1,$2,$3) RETURNING id", [iliskiId, e.ad.trim(), e.grup.trim() || "A"])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_yer", kayitId: yid, islem: "EKLE", yeni: { iliski_id: iliskiId, ad: e.ad, grup: e.grup }, ip });
      mevcutYerler.push({ id: yid, ad: e.ad });
      yerId.set(e.ad, yid);
      yeniYer += 1;
    }
    let yeniKisi = 0;
    const kisiId = new Map<string, number>();
    for (const s of dosya.satirlar) {
      const an = taseronAnahtar(s.ad);
      if (kisiId.has(an)) continue;
      const var_ = (await q.query<{ id: number }>("SELECT id FROM taseron_personel WHERE taseron_firma_id = $1 AND anahtar = $2", [il.taseron_firma_id, an])).rows[0];
      if (var_) { kisiId.set(an, Number(var_.id)); continue; }
      const pid = Number((await q.query<{ id: number }>("INSERT INTO taseron_personel (taseron_firma_id, ad_soyad, anahtar) VALUES ($1,$2,$3) RETURNING id", [il.taseron_firma_id, temizAd(s.ad), an])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_personel", kayitId: pid, islem: "EKLE", yeni: { ad_soyad: temizAd(s.ad) }, ip });
      kisiId.set(an, pid);
      yeniKisi += 1;
    }
    const tarihler = dosya.satirlar.map((s) => s.tarih).sort();
    const silinen = (await q.query("DELETE FROM taseron_puantaj WHERE iliski_id = $1 AND tarih BETWEEN $2 AND $3 AND kaynak LIKE 'excel%'", [iliskiId, tarihler[0], tarihler.at(-1)])).rowCount ?? 0;
    // tek sorguda toplu ekleme (UNNEST): binlerce satırda tur sayısını azaltır
    const sutun = <T>(f: (s: TaseronPuantajDosyasi["satirlar"][number]) => T) => dosya.satirlar.map(f);
    await q.query(
      `INSERT INTO taseron_puantaj (iliski_id, personel_id, yer_id, tarih, giris, cikis, mesai_saat, excel_tutar_kurus, kaynak)
       SELECT $1, p, y, t::date, g, c, m, x, $9 FROM unnest($2::bigint[], $3::bigint[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::bigint[]) AS u(p, y, t, g, c, m, x)`,
      [iliskiId, sutun((s) => kisiId.get(taseronAnahtar(s.ad))!), sutun((s) => yerId.get(s.yer) ?? null), sutun((s) => s.tarih), sutun((s) => s.giris), sutun((s) => s.cikis),
        sutun((s) => s.mesaiSaat), sutun((s) => s.excelTutarKurus), `excel:${kaynakAdi}`]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_puantaj", kayitId: iliskiId, islem: "EKLE", yeni: { aktarim: kaynakAdi, satir: dosya.satirlar.length, bas: tarihler[0], bit: tarihler.at(-1), silinen }, ip });
    return { yazilan: dosya.satirlar.length, yeniKisi, yeniYer, silinen };
  });
}

/* ---------------------------------------------------------------- dönem hesabı ve fatura */

interface FaturaHam {
  id: number; iliski_id: number; bas: string; bit: string; fatura_no: string | null; tarih: string | null;
  matrah_kurus: number; kdv_kurus: number; tevkifat_kurus: number; odenecek_kurus: number; aciklama: string | null;
}
const faturaSatiri = (r: FaturaHam): TaseronFaturaSatiri => ({
  id: Number(r.id), iliskiId: Number(r.iliski_id), bas: r.bas, bit: r.bit, faturaNo: r.fatura_no, tarih: r.tarih, matrahKurus: Number(r.matrah_kurus),
  kdvKurus: Number(r.kdv_kurus), tevkifatKurus: Number(r.tevkifat_kurus), odenecekKurus: Number(r.odenecek_kurus), aciklama: r.aciklama,
});

async function donemHesabi(db: Db, iliskiId: number, bas: string): Promise<TaseronDonemHesabi> {
  if (!tarihGecerli(bas)) throw hata422("Dönem başlangıcı geçersiz");
  const { bas: b, bit } = faturaDonemi(bas);
  if (b !== bas) throw hata422("Dönem başlangıcı ayın 1'i veya 16'sı olmalı");
  const surum = await aktifSurum(db, iliskiId, bas);
  const rows = await puantajSatirlari(db, iliskiId, bas, bit);
  const hesap = surum ? taseronHesapla(rows.map(girdiye), surum.parametre) : null;
  const satirlar: TaseronPuantajSatiri[] = rows.map((r) => {
    const t = surum ? satirTutari(girdiye(r), surum.parametre) : { gunKurus: 0, mesaiSaat: r.mesai_saat ?? 0, mesaiKurus: 0 };
    return {
      id: r.id, personelId: r.personel_id, ad: r.ad_soyad, yerId: r.yer_id, yer: r.yer_ad ?? "", tarih: r.tarih, giris: r.giris, cikis: r.cikis,
      mesaiSaat: r.mesai_saat, hesapMesaiSaat: t.mesaiSaat, gunTutarKurus: t.gunKurus, mesaiTutarKurus: t.mesaiKurus,
      toplamKurus: t.gunKurus + t.mesaiKurus, excelTutarKurus: r.excel_tutar_kurus,
    };
  });
  const f = (await db.query<FaturaHam>("SELECT * FROM taseron_fatura WHERE iliski_id = $1 AND bas = $2", [iliskiId, bas])).rows[0];
  const fatura = f ? faturaSatiri(f) : null;
  return {
    iliskiId, bas, bit, surum, hesap, satirlar, fatura,
    fark: fatura && hesap ? {
      matrahKurus: fatura.matrahKurus - hesap.matrahKurus, kdvKurus: fatura.kdvKurus - hesap.kdvKurus,
      tevkifatKurus: fatura.tevkifatKurus - hesap.tevkifatKurus, odenecekKurus: fatura.odenecekKurus - hesap.odenecekKurus,
    } : null,
  };
}

const faturaGirdisi = z.object({
  iliskiId: id, bas: bosTarih, bit: bosTarih, faturaNo: z.string().max(100).nullish(), tarih: bosTarih.nullish(),
  matrahKurus: z.number().int().min(0), kdvKurus: z.number().int().min(0), tevkifatKurus: z.number().int().min(0), odenecekKurus: z.number().int().min(0),
  aciklama: z.string().max(2000).nullish(),
});

/* ---------------------------------------------------------------- özet */

async function ozet(db: Db, k: Kimlik, firmaId: number, bas: string): Promise<TaseronOzeti> {
  firmaKapisi(k, firmaId);
  if (!tarihGecerli(bas)) throw hata422("Dönem başlangıcı geçersiz");
  const { bit } = faturaDonemi(bas);
  const iliskiler = (await db.query<{ id: number; firma_id: number; taseron_firma_id: number; ad: string; hizmet: string; vergi_no: string | null; aktif: boolean; baslangic: string | null; bitis: string | null }>(
    `SELECT i.id, i.firma_id, i.taseron_firma_id, f.ad, i.hizmet, f.vergi_no, i.aktif, i.baslangic, i.bitis
       FROM taseron_iliski i JOIN taseron_firma f ON f.id = i.taseron_firma_id
      WHERE i.firma_id = $1 ORDER BY i.aktif DESC, f.ad, i.hizmet`, [firmaId])).rows.map((i) => ({ ...i, id: Number(i.id), firma_id: Number(i.firma_id), taseron_firma_id: Number(i.taseron_firma_id) }));
  const ids = iliskiler.map((i) => i.id);
  const yerlerHam = ids.length ? (await db.query<{ id: number; iliski_id: number; ad: string; grup: string; lokasyon_id: number | null }>(
    "SELECT id, iliski_id, ad, grup, lokasyon_id FROM taseron_yer WHERE iliski_id = ANY($1) ORDER BY ad", [ids])).rows : [];
  const surumSayilari = new Map((ids.length ? (await db.query<{ iliski_id: number; n: number }>("SELECT iliski_id, COUNT(*) AS n FROM taseron_surum WHERE iliski_id = ANY($1) GROUP BY iliski_id", [ids])).rows : []).map((r) => [Number(r.iliski_id), Number(r.n)]));
  const personelSayilari = new Map((ids.length ? (await db.query<{ iliski_id: number; n: number }>("SELECT iliski_id, COUNT(DISTINCT personel_id) AS n FROM taseron_puantaj WHERE iliski_id = ANY($1) GROUP BY iliski_id", [ids])).rows : []).map((r) => [Number(r.iliski_id), Number(r.n)]));
  const satirlar: TaseronFirmaSatiri[] = [];
  for (const i of iliskiler) {
    satirlar.push({
      iliskiId: i.id, firmaId: i.firma_id, taseronFirmaId: i.taseron_firma_id, taseron: i.ad, hizmet: i.hizmet, vergiNo: i.vergi_no,
      aktif: i.aktif, baslangic: i.baslangic, bitis: i.bitis,
      yerler: yerlerHam.filter((y) => Number(y.iliski_id) === i.id).map((y) => ({ id: Number(y.id), ad: y.ad, grup: y.grup, lokasyonId: y.lokasyon_id === null ? null : Number(y.lokasyon_id) })),
      surumSayisi: surumSayilari.get(i.id) ?? 0,
      aktifSurum: (await aktifSurum(db, i.id, bas))?.gecerliFrom ?? null,
      personelSayisi: personelSayilari.get(i.id) ?? 0,
    });
  }
  const sozlesmeler: TaseronSozlesmeSatiri[] = ids.length === 0 ? [] : (await db.query<{ id: number; iliski_id: number; ad: string; baslangic: string | null; bitis: string | null; otomatik_uzama: boolean; dosya_yolu: string | null; aciklama: string | null }>(
    "SELECT * FROM taseron_sozlesme WHERE iliski_id = ANY($1) ORDER BY bitis DESC NULLS LAST, id DESC", [ids])).rows.map((s) => ({
    id: Number(s.id), iliskiId: Number(s.iliski_id), ad: s.ad, baslangic: s.baslangic, bitis: s.bitis, otomatikUzama: s.otomatik_uzama,
    dosyaYolu: s.dosya_yolu, aciklama: s.aciklama,
    kalanGun: s.bitis ? Math.round((new Date(`${s.bitis}T00:00:00Z`).getTime() - new Date(`${bugun()}T00:00:00Z`).getTime()) / 86_400_000) : null,
  }));
  const surumler: TaseronSurumu[] = [];
  for (const i of ids) surumler.push(...(await surumleri(db, i)));
  const donemler: TaseronDonemOzeti[] = [];
  for (const i of iliskiler.filter((x) => x.aktif)) {
    const h = await donemHesabi(db, i.id, bas);
    const gun = h.satirlar.length;
    const kisi = new Set(h.satirlar.map((s) => s.personelId)).size;
    let durum: TaseronDonemOzeti["durum"];
    if (gun === 0) durum = "PUANTAJ_YOK";
    else if (!h.hesap) durum = "PARAMETRE_YOK";
    else if (!h.fatura) durum = "FATURA_YOK";
    else durum = h.fark && h.fark.matrahKurus === 0 && h.fark.odenecekKurus === 0 ? "UYUMLU" : "FARKLI";
    donemler.push({ iliskiId: i.id, taseron: i.ad, gun, kisi, hesapMatrahKurus: h.hesap?.matrahKurus ?? null, fatura: h.fatura, durum });
  }
  return { iliskiler: satirlar, sozlesmeler, surumler, donem: { bas, bit }, donemler };
}

/* ---------------------------------------------------------------- SGK hizmet listesi */

async function sgkKaydet(db: Havuz, k: Kimlik, ip: string | null, taseronFirmaId: number, d: TaseronSgkDosyasi): Promise<{ satir: number }> {
  if (!DONEM.test(d.donem)) throw hata422("SGK listesi dönemi geçersiz");
  return islem(db, async (q) => {
    const belge = d.belgeCesidi ?? "";
    const eski = (await q.query<{ id: number }>("SELECT id FROM taseron_sgk_liste WHERE taseron_firma_id = $1 AND donem = $2 AND belge_cesidi = $3 FOR UPDATE", [taseronFirmaId, d.donem, belge])).rows[0];
    if (eski) await q.query("DELETE FROM taseron_sgk_liste WHERE id = $1", [eski.id]);
    const lid = Number((await q.query<{ id: number }>("INSERT INTO taseron_sgk_liste (taseron_firma_id, donem, belge_cesidi, isyeri_sicil) VALUES ($1,$2,$3,$4) RETURNING id", [taseronFirmaId, d.donem, belge, d.isyeriSicil])).rows[0]!.id);
    const ad = d.satirlar.map((s) => temizAd(`${s.ad} ${s.soyad}`));
    if (d.satirlar.length) {
      await q.query(
        `INSERT INTO taseron_sgk_satir (liste_id, tc, ad_soyad, anahtar, prim_gun, eksik_gun, ucret_kurus, ikramiye_kurus, giris_gg, cikis_gg, cikis_nedeni)
         SELECT $1, tc, ad, an, p, e, u, i, g, c, n FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::int[], $7::bigint[], $8::bigint[], $9::int[], $10::int[], $11::text[]) AS x(tc, ad, an, p, e, u, i, g, c, n)`,
        [lid, d.satirlar.map((s) => s.tc), ad, ad.map(taseronAnahtar), d.satirlar.map((s) => s.primGun), d.satirlar.map((s) => s.eksikGun), d.satirlar.map((s) => s.ucretKurus),
          d.satirlar.map((s) => s.ikramiyeKurus), d.satirlar.map((s) => s.girisGg), d.satirlar.map((s) => s.cikisGg), d.satirlar.map((s) => s.cikisNedeni)]);
    }
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_sgk_liste", kayitId: lid, islem: "EKLE", yeni: { donem: d.donem, belge, satir: d.satirlar.length, degisen: eski ? "yerine yazıldı" : "yeni" }, ip });
    return { satir: d.satirlar.length };
  });
}

async function sgkMutabakat(db: Db, iliskiId: number, donem: string): Promise<TaseronSgkMutabakati> {
  if (!DONEM.test(donem)) throw hata422("Dönem geçersiz (YYYY-AA)");
  const il = (await db.query<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = $1", [iliskiId])).rows[0];
  if (!il) throw hata422("İlişki bulunamadı");
  const listeler = (await db.query<{ id: number; belge_cesidi: string }>("SELECT id, belge_cesidi FROM taseron_sgk_liste WHERE taseron_firma_id = $1 AND donem = $2 ORDER BY belge_cesidi", [il.taseron_firma_id, donem])).rows.map((l) => ({ id: Number(l.id), belge_cesidi: l.belge_cesidi }));
  const sgk = listeler.length === 0 ? [] : (await db.query<{ tc: string; ad_soyad: string; anahtar: string; prim_gun: number; ucret_kurus: number; belge: string }>(
    `SELECT s.tc, s.ad_soyad, s.anahtar, s.prim_gun, s.ucret_kurus, l.belge_cesidi AS belge
       FROM taseron_sgk_satir s JOIN taseron_sgk_liste l ON l.id = s.liste_id WHERE s.liste_id = ANY($1) ORDER BY s.id`, [listeler.map((l) => l.id)])).rows
    .map((s) => ({ ...s, prim_gun: Number(s.prim_gun), ucret_kurus: Number(s.ucret_kurus) }));
  const pu = (await db.query<{ personel_id: number; ad_soyad: string; anahtar: string; tc: string | null; gun: number }>(
    `SELECT p.personel_id, k.ad_soyad, k.anahtar, k.tc, COUNT(DISTINCT p.tarih) AS gun
       FROM taseron_puantaj p JOIN taseron_personel k ON k.id = p.personel_id
      WHERE p.iliski_id = $1 AND to_char(p.tarih, 'YYYY-MM') = $2 GROUP BY p.personel_id, k.ad_soyad, k.anahtar, k.tc ORDER BY p.personel_id`, [iliskiId, donem])).rows
    .map((p) => ({ ...p, gun: Number(p.gun) }));

  const kullanilan = new Set<number>();
  const satirlar: TaseronSgkMutabakatSatiri[] = [];
  for (const p of pu) {
    const idx = sgk.findIndex((s, n) => !kullanilan.has(n) && ((p.tc && s.tc === p.tc) || s.anahtar === p.anahtar));
    if (idx < 0) {
      satirlar.push({ ad: p.ad_soyad, tc: p.tc, puantajGun: p.gun, sgkPrimGun: 0, fark: -p.gun, sgkUcretKurus: 0, belge: "", durum: "SGK_YOK" });
      continue;
    }
    kullanilan.add(idx);
    const s = sgk[idx]!;
    const fark = s.prim_gun - p.gun;
    satirlar.push({
      ad: p.ad_soyad, tc: s.tc, puantajGun: p.gun, sgkPrimGun: s.prim_gun, fark, sgkUcretKurus: s.ucret_kurus, belge: s.belge,
      durum: fark === 0 ? "UYUMLU" : fark > 0 ? "SGK_FAZLA" : "PUANTAJ_FAZLA",
    });
  }
  let sifirGun = 0;
  sgk.forEach((s, n) => {
    if (kullanilan.has(n)) return;
    if (s.prim_gun === 0) { sifirGun += 1; return; }
    satirlar.push({ ad: s.ad_soyad, tc: s.tc, puantajGun: 0, sgkPrimGun: s.prim_gun, fark: s.prim_gun, sgkUcretKurus: s.ucret_kurus, belge: s.belge, durum: "PUANTAJ_YOK" });
  });
  satirlar.sort((a, b) => Number(a.durum === "UYUMLU") - Number(b.durum === "UYUMLU") || a.ad.localeCompare(b.ad, "tr"));
  return {
    iliskiId, donem,
    listeler: listeler.map((l) => ({ belgeCesidi: l.belge_cesidi, satir: sgk.filter((s) => s.belge === l.belge_cesidi).length })),
    satirlar,
    ozet: {
      uyumlu: satirlar.filter((s) => s.durum === "UYUMLU").length,
      fark: satirlar.filter((s) => s.durum === "SGK_FAZLA" || s.durum === "PUANTAJ_FAZLA" || s.durum === "PUANTAJ_YOK").length,
      sifirGun,
      puantajdaSgkYok: satirlar.filter((s) => s.durum === "SGK_YOK").length,
    },
  };
}

/* ---------------------------------------------------------------- bellekte tutulan okunmuş puantaj dosyası (kullanıcı başına 1, 1 saat) */

const okunanlar = new Map<string, { dosya: TaseronPuantajDosyasi; ad: string; zaman: number }>();
function sakla(kullaniciId: number, anahtar: string, v: { dosya: TaseronPuantajDosyasi; ad: string }): void {
  const simdi = Date.now();
  for (const [a, x] of okunanlar) if (simdi - x.zaman > 3_600_000) okunanlar.delete(a);
  for (const a of [...okunanlar.keys()]) if (a.startsWith(`${kullaniciId}|`)) okunanlar.delete(a);   // yalnız son okunan dosya
  okunanlar.set(`${kullaniciId}|${anahtar}`, { ...v, zaman: simdi });
}

/* ---------------------------------------------------------------- kanallar */

const personelGirdisi = z.object({
  id: id.optional(), taseronFirmaId: id, adSoyad: z.string().max(200), tc: z.string().max(20).nullish(), iseGiris: bosTarih.nullish(), cikis: bosTarih.nullish(),
  aktif: z.boolean().optional(), aciklama: z.string().max(2000).nullish(),
});
const yerEslesmesi = z.object({ ad: z.string().max(200), yerId: id.nullable(), grup: z.string().max(40) }) as unknown as z.ZodType<TaseronYerEslesmesi>;
const parametre = z.custom<TaseronParametreleri>((v) => typeof v === "object" && v !== null, "parametre gerekli");
const yukT = z.string().regex(/^yukleme:\d+$/, "Önce dosyayı seçin (tarayıcıdan yükleme gerekir)");

/** İşçi hatasını (bozuk dosya) kullanıcıya anlaşılır 422'ye çevirir. */
const okumaHatasi = (e: unknown, ne: string): never => {
  if (e instanceof HttpHatasi) throw e;
  const m = e instanceof Error ? e.message.replace(/^\w+Error: /, "") : String(e);
  throw hata422(`${ne} okunamadı: ${m}`.slice(0, 300));
};

export const taseronKanallari = {
  async ozet(c: Ctx, a: unknown[]) {
    const [firmaId, bas] = dogrula(z.tuple([id, bosTarih]), a);
    return ozet(c.db, c.kimlik!, firmaId, bas);
  },
  async donem(c: Ctx, a: unknown[]) {
    const [iliskiId, bas] = dogrula(z.tuple([id, bosTarih]), a);
    await iliskiKapisi(c.db, c.kimlik!, iliskiId);
    return donemHesabi(c.db, iliskiId, bas);
  },
  async faturalar(c: Ctx, a: unknown[]) {
    const [iliskiId] = dogrula(z.tuple([id]), a);
    await iliskiKapisi(c.db, c.kimlik!, iliskiId);
    return (await c.db.query<FaturaHam>("SELECT * FROM taseron_fatura WHERE iliski_id = $1 ORDER BY bas DESC", [iliskiId])).rows.map(faturaSatiri);
  },
  async sgkMutabakat(c: Ctx, a: unknown[]) {
    const [iliskiId, donem] = dogrula(z.tuple([id, z.string().regex(DONEM)]), a);
    await iliskiKapisi(c.db, c.kimlik!, iliskiId);
    return sgkMutabakat(c.db, iliskiId, donem);
  },

  async surumKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [g] = dogrula(z.tuple([z.object({ iliskiId: id, gecerliFrom: bosTarih, parametre, sozlesmeId: id.nullish(), aciklama: z.string().max(2000).nullish() })]), a);
    const k = c.kimlik!;
    await iliskiKapisi(c.db, k, g.iliskiId);
    if (!tarihGecerli(g.gecerliFrom)) throw hata422("Geçerlilik tarihi geçersiz (YYYY-AA-GG)");
    let p: TaseronParametreleri;
    try { p = taseronParametreDogrula(g.parametre); } catch (e) { throw hata422(e instanceof Error ? e.message : "Hesap parametreleri geçersiz"); }
    return islem(c.db, async (q) => {
      if (g.sozlesmeId != null) {
        const s = (await q.query<{ iliski_id: number }>("SELECT iliski_id FROM taseron_sozlesme WHERE id = $1", [g.sozlesmeId])).rows[0];
        if (!s || Number(s.iliski_id) !== g.iliskiId) throw hata422("Sözleşme bu ilişkiye ait değil");
      }
      const eski = (await q.query<{ id: number; parametre: unknown }>("SELECT id, parametre FROM taseron_surum WHERE iliski_id = $1 AND gecerli_from = $2 FOR UPDATE", [g.iliskiId, g.gecerliFrom])).rows[0];
      if (eski) {
        await q.query("UPDATE taseron_surum SET sozlesme_id = $2, parametre = $3::jsonb, aciklama = $4 WHERE id = $1", [eski.id, g.sozlesmeId ?? null, JSON.stringify(p), g.aciklama?.trim() || null]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_surum", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: { parametre: eski.parametre }, yeni: { parametre: p }, ip: c.ip });
        return Number(eski.id);
      }
      const yeni = Number((await q.query<{ id: number }>(
        "INSERT INTO taseron_surum (iliski_id, sozlesme_id, gecerli_from, parametre, aciklama) VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING id",
        [g.iliskiId, g.sozlesmeId ?? null, g.gecerliFrom, JSON.stringify(p), g.aciklama?.trim() || null])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_surum", kayitId: yeni, islem: "EKLE", yeni: { iliski_id: g.iliskiId, gecerli_from: g.gecerliFrom, parametre: p }, ip: c.ip });
      return yeni;
    });
  },
  async surumSil(c: Ctx, a: unknown[]): Promise<null> {
    const [sid] = dogrula(z.tuple([id]), a);
    const k = c.kimlik!;
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ id: number; iliski_id: number }>("SELECT * FROM taseron_surum WHERE id = $1 FOR UPDATE", [sid])).rows[0];
      if (!eski) return;
      await iliskiKapisi(q, k, Number(eski.iliski_id));
      await q.query("DELETE FROM taseron_surum WHERE id = $1", [sid]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_surum", kayitId: sid, islem: "SİL", eski, ip: c.ip });
    });
    return null;
  },

  async personelKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [g] = dogrula(z.tuple([personelGirdisi]), a);
    const k = c.kimlik!;
    await taseronFirmaKapisi(c.db, k, g.taseronFirmaId);
    const ad = temizAd(g.adSoyad);
    if (!ad) throw hata422("Ad soyad boş olamaz");
    const tc = g.tc?.trim() || null;
    if (tc && !/^\d{11}$/.test(tc)) throw hata422("TC kimlik no 11 haneli olmalı");
    for (const t of [g.iseGiris, g.cikis]) if (t && !tarihGecerli(t)) throw hata422("Tarih geçersiz (YYYY-AA-GG)");
    const anahtar = taseronAnahtar(ad);
    return islem(c.db, async (q) => {
      const ayni = (await q.query<{ id: number }>("SELECT id FROM taseron_personel WHERE taseron_firma_id = $1 AND anahtar = $2", [g.taseronFirmaId, anahtar])).rows[0];
      if (ayni && Number(ayni.id) !== g.id) throw new HttpHatasi(409, "tekrar-kayit", "Bu taşeronda aynı adlı personel zaten var");
      const veri = { ad_soyad: ad, anahtar, tc, ise_giris: g.iseGiris || null, cikis: g.cikis || null, aktif: g.aktif !== false, aciklama: g.aciklama?.trim() || null };
      if (g.id) {
        const eski = (await q.query<Record<string, unknown>>("SELECT * FROM taseron_personel WHERE id = $1 FOR UPDATE", [g.id])).rows[0];
        if (!eski || Number(eski.taseron_firma_id) !== g.taseronFirmaId) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
        await q.query("UPDATE taseron_personel SET ad_soyad=$2, anahtar=$3, tc=$4, ise_giris=$5, cikis=$6, aktif=$7, aciklama=$8, guncelleme=now() WHERE id=$1",
          [g.id, veri.ad_soyad, veri.anahtar, veri.tc, veri.ise_giris, veri.cikis, veri.aktif, veri.aciklama]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_personel", kayitId: g.id, islem: "GÜNCELLE", eski, yeni: veri, ip: c.ip });
        return g.id;
      }
      const yeni = Number((await q.query<{ id: number }>(
        "INSERT INTO taseron_personel (taseron_firma_id, ad_soyad, anahtar, tc, ise_giris, cikis, aktif, aciklama) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [g.taseronFirmaId, veri.ad_soyad, veri.anahtar, veri.tc, veri.ise_giris, veri.cikis, veri.aktif, veri.aciklama])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_personel", kayitId: yeni, islem: "EKLE", yeni: { taseron_firma_id: g.taseronFirmaId, ...veri }, ip: c.ip });
      return yeni;
    });
  },

  /** Puantaj Excel'ini okur ve özetler (DB'ye yazmaz); okunan veri `anahtar` ile bellekte tutulur. */
  async puantajOku(c: Ctx, a: unknown[]) {
    const [iliskiId, yol] = dogrula(z.tuple([id, yukT]), a);
    await iliskiKapisi(c.db, c.kimlik!, iliskiId);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "taseron");
    let dosya: TaseronPuantajDosyasi;
    try { dosya = await c.isci.cagir<TaseronPuantajDosyasi>("taseron.puantaj_oku", { yol: g.yol }, 300_000); }
    catch (e) { return okumaHatasi(e, "Puantaj dosyası"); }
    finally { await g.bitir(); }
    const anahtar = `${iliskiId}|${yol}|${Date.now()}`;
    sakla(c.kimlik!.kullaniciId, anahtar, { dosya, ad: g.dosyaAdi });
    try { return { anahtar, dosya: g.dosyaAdi, onizleme: await puantajOnizle(c.db, iliskiId, dosya) }; }
    catch (e) { return okumaHatasi(e, "Puantaj dosyası"); }
  },
  async puantajAktar(c: Ctx, a: unknown[]) {
    const [iliskiId, anahtar, yerler] = dogrula(z.tuple([id, z.string().max(300), z.array(yerEslesmesi).max(500)]), a);
    await iliskiKapisi(c.db, c.kimlik!, iliskiId);
    const v = okunanlar.get(`${c.kimlik!.kullaniciId}|${anahtar}`);
    if (!v || Date.now() - v.zaman > 3_600_000) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Puantaj dosyası yeniden seçilmeli (süre doldu ya da sunucu yeniden başladı).");
    const s = await puantajAktar(c.db, c.kimlik!, c.ip, iliskiId, v.dosya, yerler, v.ad);
    okunanlar.delete(`${c.kimlik!.kullaniciId}|${anahtar}`);
    return s;
  },

  /** SGK hizmet listesi PDF'ini okur ve KAYDEDER (aynı taşeron/dönem/belge çeşidi yerine geçer). */
  async sgkOku(c: Ctx, a: unknown[]) {
    const [taseronFirmaId, yol] = dogrula(z.tuple([id, yukT]), a);
    await taseronFirmaKapisi(c.db, c.kimlik!, taseronFirmaId);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "taseron");
    try {
      const d = await c.isci.cagir<TaseronSgkDosyasi>("taseron.sgk_oku", { yol: g.yol }, 300_000);
      const { satir } = await sgkKaydet(c.db, c.kimlik!, c.ip, taseronFirmaId, d);
      return { dosya: g.dosyaAdi, donem: d.donem, belgeCesidi: d.belgeCesidi, satir };
    } catch (e) {
      return { dosya: g.dosyaAdi, hata: e instanceof Error ? e.message.replace(/^\w+Error: /, "").slice(0, 300) : String(e) };
    } finally { await g.bitir(); }
  },
  async faturaOku(c: Ctx, a: unknown[]): Promise<{ dosya: string; fatura: TaseronFaturaDosyasi }> {
    const [yol] = dogrula(z.tuple([yukT]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "taseron");
    try { return { dosya: g.dosyaAdi, fatura: await c.isci.cagir<TaseronFaturaDosyasi>("taseron.fatura_oku", { yol: g.yol }, 120_000) }; }
    catch (e) { return okumaHatasi(e, "e-Fatura"); }
    finally { await g.bitir(); }
  },

  async faturaKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [g] = dogrula(z.tuple([faturaGirdisi]), a);
    const k = c.kimlik!;
    await iliskiKapisi(c.db, k, g.iliskiId);
    const { bas, bit } = faturaDonemi(g.bas);
    if (bas !== g.bas || bit !== g.bit) throw hata422("Fatura dönemi 1–15 veya 16–ay sonu olmalı");
    if (g.tarih && !tarihGecerli(g.tarih)) throw hata422("Fatura tarihi geçersiz");
    return islem(c.db, async (q) => {
      const veri = { fatura_no: g.faturaNo?.trim() || null, tarih: g.tarih || null, matrah_kurus: g.matrahKurus, kdv_kurus: g.kdvKurus, tevkifat_kurus: g.tevkifatKurus, odenecek_kurus: g.odenecekKurus, aciklama: g.aciklama?.trim() || null };
      const eski = (await q.query<Record<string, unknown>>("SELECT * FROM taseron_fatura WHERE iliski_id = $1 AND bas = $2 FOR UPDATE", [g.iliskiId, g.bas])).rows[0];
      if (eski) {
        await q.query("UPDATE taseron_fatura SET fatura_no=$2, tarih=$3, matrah_kurus=$4, kdv_kurus=$5, tevkifat_kurus=$6, odenecek_kurus=$7, aciklama=$8, guncelleme=now() WHERE id=$1",
          [eski.id, veri.fatura_no, veri.tarih, veri.matrah_kurus, veri.kdv_kurus, veri.tevkifat_kurus, veri.odenecek_kurus, veri.aciklama]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_fatura", kayitId: Number(eski.id), islem: "GÜNCELLE", eski, yeni: veri, ip: c.ip });
        return Number(eski.id);
      }
      const yeni = Number((await q.query<{ id: number }>(
        "INSERT INTO taseron_fatura (iliski_id, bas, bit, fatura_no, tarih, matrah_kurus, kdv_kurus, tevkifat_kurus, odenecek_kurus, aciklama) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
        [g.iliskiId, g.bas, g.bit, veri.fatura_no, veri.tarih, veri.matrah_kurus, veri.kdv_kurus, veri.tevkifat_kurus, veri.odenecek_kurus, veri.aciklama])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_fatura", kayitId: yeni, islem: "EKLE", yeni: { iliski_id: g.iliskiId, bas: g.bas, ...veri }, ip: c.ip });
      return yeni;
    });
  },
  async faturaSil(c: Ctx, a: unknown[]): Promise<null> {
    const [fid] = dogrula(z.tuple([id]), a);
    const k = c.kimlik!;
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ iliski_id: number }>("SELECT * FROM taseron_fatura WHERE id = $1 FOR UPDATE", [fid])).rows[0];
      if (!eski) return;
      await iliskiKapisi(q, k, Number(eski.iliski_id));
      await q.query("DELETE FROM taseron_fatura WHERE id = $1", [fid]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "taseron_fatura", kayitId: fid, islem: "SİL", eski, ip: c.ip });
    });
    return null;
  },
};
