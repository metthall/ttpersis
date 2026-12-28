/**
 * Taşeron personel takibi (şema v47): taşeron firmalar, hizmeti alan firmayla ilişki (eş çalışma), yerler, sözleşme sürümleri
 * (parametrik hesap), gün gün puantaj, 15 günlük fatura mutabakatı ve SGK hizmet listesi karşılaştırması.
 * Taşeron personelin maaşı bizim bordromuzda hesaplanmaz; burada yalnız puantaj → fatura → SGK zinciri izlenir.
 */
import { denetle, type Kayit } from "./kayitlar.js";
import { VARSAYILAN_TASERON_PARAMETRELERI, faturaDonemi, satirTutari, taseronAnahtar, taseronHesapla, taseronParametreDogrula } from "./taseron-hesap.js";
import type {
  TaseronDonemHesabi, TaseronDonemOzeti, TaseronExcelSatiri, TaseronFaturaGirdisi, TaseronFaturaSatiri, TaseronFirmaSatiri,
  TaseronOzeti, TaseronParametreleri, TaseronPuantajDosyasi, TaseronPuantajGirdisi, TaseronPuantajOnizleme, TaseronPuantajSatiri,
  TaseronSgkDosyasi, TaseronSgkMutabakatSatiri, TaseronSgkMutabakati, TaseronSozlesmeSatiri, TaseronSurumu, TaseronYerEslesmesi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

function tarihGecerli(t: string): boolean {
  if (!TARIH.test(t)) return false;
  return new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
}

export { taseronAnahtar };

const temizAd = (ad: string) => ad.replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- kayit:* kontrolleri

/** Genel kayıt kanalları için taşeron tablolarının tutarlılık kontrolü. */
export function taseronKontrol(vt: Veritabani, tablo: string, kayit: Kayit | null, id?: number): void {
  if (!kayit) return;
  const eski = id ? vt.tek<Kayit>(`SELECT * FROM ${tablo} WHERE id = :id`, { id }) : undefined;
  if (id && !eski) throw new Error("Kayıt bulunamadı");
  const y = { ...(eski ?? {}), ...kayit };
  if (tablo === "taseron_firma" && !String(y.ad ?? "").trim()) throw new Error("Taşeron firma adı boş olamaz");
  if (tablo === "taseron_iliski") {
    if (!vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: Number(y.firma_id) })) throw new Error("Firma bulunamadı");
    if (!vt.tek("SELECT 1 FROM taseron_firma WHERE id = :f", { f: Number(y.taseron_firma_id) })) throw new Error("Taşeron firma bulunamadı");
    if (eski && (Number(eski.firma_id) !== Number(y.firma_id) || Number(eski.taseron_firma_id) !== Number(y.taseron_firma_id))) {
      throw new Error("İlişkinin firması/taşeronu değiştirilemez; yeni ilişki ekleyin");
    }
    if (y.baslangic && y.bitis && String(y.bitis) < String(y.baslangic)) throw new Error("Bitiş tarihi başlangıçtan önce olamaz");
  }
  if (tablo === "taseron_yer") {
    if (!vt.tek("SELECT 1 FROM taseron_iliski WHERE id = :i", { i: Number(y.iliski_id) })) throw new Error("İlişki bulunamadı");
    if (!String(y.ad ?? "").trim()) throw new Error("Yer adı boş olamaz");
    if (!String(y.grup ?? "").trim()) throw new Error("Fiyat grubu boş olamaz");
  }
  if (tablo === "taseron_sozlesme" && !String(y.ad ?? "").trim()) throw new Error("Sözleşme adı boş olamaz");
  if (tablo === "taseron_puantaj") {
    const i = vt.tek<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = :i", { i: Number(y.iliski_id) });
    if (!i) throw new Error("İlişki bulunamadı");
    const p = vt.tek<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_personel WHERE id = :p", { p: Number(y.personel_id) });
    if (!p || p.taseron_firma_id !== i.taseron_firma_id) throw new Error("Personel bu taşerona ait değil");
    if (y.yer_id != null) {
      const yer = vt.tek<{ iliski_id: number }>("SELECT iliski_id FROM taseron_yer WHERE id = :y", { y: Number(y.yer_id) });
      if (!yer || yer.iliski_id !== Number(y.iliski_id)) throw new Error("Yer bu ilişkiye ait değil");
    }
    if (!tarihGecerli(String(y.tarih ?? ""))) throw new Error("Tarih geçersiz (YYYY-AA-GG)");
    for (const a of ["giris", "cikis"] as const) {
      if (y[a] != null && y[a] !== "" && !/^\d{1,2}:\d{2}$/.test(String(y[a]))) throw new Error(`${a === "giris" ? "Giriş" : "Çıkış"} saati geçersiz (SS:DD)`);
    }
  }
}

// ---------------------------------------------------------------- personel

export interface TaseronPersonelGirdisi {
  id?: number;
  taseronFirmaId: number;
  adSoyad: string;
  tc?: string | null;
  iseGiris?: string | null;
  cikis?: string | null;
  aktif?: boolean;
  aciklama?: string | null;
}

export function taseronPersonelKaydet(vt: Veritabani, g: TaseronPersonelGirdisi): number {
  const ad = temizAd(g.adSoyad);
  if (!ad) throw new Error("Ad soyad boş olamaz");
  const tc = g.tc?.trim() || null;
  if (tc && !/^\d{11}$/.test(tc)) throw new Error("TC kimlik no 11 haneli olmalı");
  for (const t of [g.iseGiris, g.cikis]) if (t && !tarihGecerli(t)) throw new Error("Tarih geçersiz (YYYY-AA-GG)");
  const anahtar = taseronAnahtar(ad);
  return vt.islem(() => {
    const ayni = vt.tek<{ id: number }>("SELECT id FROM taseron_personel WHERE taseron_firma_id = :f AND anahtar = :a", { f: g.taseronFirmaId, a: anahtar });
    if (ayni && ayni.id !== g.id) throw new Error("Bu taşeronda aynı adlı personel zaten var");
    const veri = {
      taseron_firma_id: g.taseronFirmaId, ad_soyad: ad, anahtar, tc, ise_giris: g.iseGiris || null, cikis: g.cikis || null,
      aktif: g.aktif === false ? 0 : 1, aciklama: g.aciklama?.trim() || null,
    };
    if (g.id) {
      const eski = vt.tek<Kayit>("SELECT * FROM taseron_personel WHERE id = :id", { id: g.id });
      if (!eski) throw new Error("Personel bulunamadı");
      vt.calistir(`UPDATE taseron_personel SET ${Object.keys(veri).map((k) => `${k} = :${k}`).join(", ")}, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id`, { ...veri, id: g.id });
      denetle(vt, "taseron_personel", g.id, "GÜNCELLE", eski, veri);
      return g.id;
    }
    const { sonId } = vt.calistir(`INSERT INTO taseron_personel (${Object.keys(veri).join(", ")}) VALUES (${Object.keys(veri).map((k) => `:${k}`).join(", ")})`, veri);
    denetle(vt, "taseron_personel", sonId, "EKLE", undefined, veri);
    return sonId;
  });
}

// ---------------------------------------------------------------- sözleşme sürümleri

function surumSatiri(r: { id: number; iliski_id: number; sozlesme_id: number | null; gecerli_from: string; parametre: string; aciklama: string | null }): TaseronSurumu {
  return {
    id: r.id, iliskiId: r.iliski_id, sozlesmeId: r.sozlesme_id, gecerliFrom: r.gecerli_from, aciklama: r.aciklama,
    parametre: taseronParametreDogrula(JSON.parse(r.parametre)),
  };
}

export function taseronSurumleri(vt: Veritabani, iliskiId: number): TaseronSurumu[] {
  return vt.tum<Parameters<typeof surumSatiri>[0]>("SELECT * FROM taseron_surum WHERE iliski_id = :i ORDER BY gecerli_from DESC", { i: iliskiId }).map(surumSatiri);
}

/** Verilen tarihte geçerli sürüm (gecerli_from ≤ tarih olan en yenisi). */
export function taseronAktifSurum(vt: Veritabani, iliskiId: number, tarih: string): TaseronSurumu | null {
  const r = vt.tek<Parameters<typeof surumSatiri>[0]>(
    "SELECT * FROM taseron_surum WHERE iliski_id = :i AND gecerli_from <= :t ORDER BY gecerli_from DESC LIMIT 1", { i: iliskiId, t: tarih });
  return r ? surumSatiri(r) : null;
}

export function taseronSurumKaydet(vt: Veritabani, g: {
  iliskiId: number; gecerliFrom: string; parametre: TaseronParametreleri; sozlesmeId?: number | null; aciklama?: string | null;
}): number {
  if (!tarihGecerli(g.gecerliFrom)) throw new Error("Geçerlilik tarihi geçersiz (YYYY-AA-GG)");
  const p = taseronParametreDogrula(g.parametre);
  if (!vt.tek("SELECT 1 FROM taseron_iliski WHERE id = :i", { i: g.iliskiId })) throw new Error("İlişki bulunamadı");
  return vt.islem(() => {
    const eski = vt.tek<{ id: number; parametre: string }>("SELECT id, parametre FROM taseron_surum WHERE iliski_id = :i AND gecerli_from = :t", { i: g.iliskiId, t: g.gecerliFrom });
    const veri = { sozlesme_id: g.sozlesmeId ?? null, parametre: JSON.stringify(p), aciklama: g.aciklama?.trim() || null };
    if (eski) {
      vt.calistir("UPDATE taseron_surum SET sozlesme_id = :sozlesme_id, parametre = :parametre, aciklama = :aciklama WHERE id = :id", { ...veri, id: eski.id });
      denetle(vt, "taseron_surum", eski.id, "GÜNCELLE", { parametre: eski.parametre }, { parametre: veri.parametre });
      return eski.id;
    }
    const { sonId } = vt.calistir(
      "INSERT INTO taseron_surum (iliski_id, sozlesme_id, gecerli_from, parametre, aciklama) VALUES (:i, :sozlesme_id, :t, :parametre, :aciklama)",
      { ...veri, i: g.iliskiId, t: g.gecerliFrom });
    denetle(vt, "taseron_surum", sonId, "EKLE", undefined, { iliski_id: g.iliskiId, gecerli_from: g.gecerliFrom, ...veri });
    return sonId;
  });
}

export function taseronSurumSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<Kayit>("SELECT * FROM taseron_surum WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM taseron_surum WHERE id = :id", { id });
    denetle(vt, "taseron_surum", id, "SİL", eski);
  });
}

// ---------------------------------------------------------------- puantaj

interface PuantajSorguSatiri {
  id: number; personel_id: number; ad_soyad: string; yer_id: number | null; yer_ad: string | null; grup: string | null;
  tarih: string; giris: string | null; cikis: string | null; mesai_saat: number | null; excel_tutar_kurus: number | null;
}

function puantajSatirlari(vt: Veritabani, iliskiId: number, bas: string, bit: string): PuantajSorguSatiri[] {
  return vt.tum<PuantajSorguSatiri>(
    `SELECT p.id, p.personel_id, k.ad_soyad, p.yer_id, y.ad AS yer_ad, y.grup, p.tarih, p.giris, p.cikis, p.mesai_saat, p.excel_tutar_kurus
       FROM taseron_puantaj p
       JOIN taseron_personel k ON k.id = p.personel_id
       LEFT JOIN taseron_yer y ON y.id = p.yer_id
      WHERE p.iliski_id = :i AND p.tarih BETWEEN :b AND :s
      ORDER BY p.tarih, k.ad_soyad, p.id`, { i: iliskiId, b: bas, s: bit });
}

const girdiye = (r: PuantajSorguSatiri): TaseronPuantajGirdisi => ({
  personelId: r.personel_id, ad: r.ad_soyad, yerId: r.yer_id, yer: r.yer_ad ?? "", grup: r.grup ?? "A",
  tarih: r.tarih, giris: r.giris, cikis: r.cikis, mesaiSaat: r.mesai_saat,
});

/** Excel dosyasını DB'ye yazmadan özetler: aralık, yerler (eşleşme), kişiler, mükerrer satırlar. */
export function taseronPuantajOnizle(vt: Veritabani, iliskiId: number, dosya: TaseronPuantajDosyasi): TaseronPuantajOnizleme {
  const il = vt.tek<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = :i", { i: iliskiId });
  if (!il) throw new Error("İlişki bulunamadı");
  if (dosya.satirlar.length === 0) throw new Error("Dosyada puantaj satırı yok");
  const tarihler = dosya.satirlar.map((s) => s.tarih).sort();
  const yerler = vt.tum<{ id: number; ad: string; grup: string }>("SELECT id, ad, grup FROM taseron_yer WHERE iliski_id = :i", { i: iliskiId });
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
  const mevcut = new Set(vt.tum<{ anahtar: string }>("SELECT anahtar FROM taseron_personel WHERE taseron_firma_id = :f", { f: il.taseron_firma_id }).map((r) => r.anahtar));
  const mevcutSatir = vt.tek<{ n: number }>(
    "SELECT COUNT(*) AS n FROM taseron_puantaj WHERE iliski_id = :i AND tarih BETWEEN :b AND :s AND kaynak LIKE 'excel%'",
    { i: iliskiId, b: tarihler[0]!, s: tarihler.at(-1)! })!.n;
  return {
    satir: dosya.satirlar.length,
    bas: tarihler[0]!,
    bit: tarihler.at(-1)!,
    excelToplamKurus: dosya.sayfalar.reduce((t, s) => t + s.excelToplamKurus, 0),
    yerler: [...yerSay].map(([ad, satir]) => {
      const y = yerHarita.get(taseronAnahtar(ad));
      return { ad, satir, yerId: y?.id ?? null, grup: y?.grup ?? "A" };
    }),
    kisiler: [...kisiGun].map(([k, v]) => ({ ad: v.ad, gun: v.gunler.size, var: mevcut.has(k) })).sort((a, b) => a.ad.localeCompare(b.ad, "tr")),
    mukerrer: [...mukerrer.values()].filter((m) => m.adet > 1),
    mevcutSatir,
  };
}

/**
 * Excel puantajını yazar: dosyadaki tarih aralığında önceki Excel kaynaklı satırlar silinip yeniden yazılır (aynı dosya ikinci
 * kez yüklenirse çoğalmaz, düzeltilmiş dosya eskisinin yerine geçer); elle girilen satırlara dokunulmaz.
 */
export function taseronPuantajAktar(vt: Veritabani, iliskiId: number, dosya: TaseronPuantajDosyasi, yerEslesmeleri: TaseronYerEslesmesi[], kaynakAdi: string):
  { yazilan: number; yeniKisi: number; yeniYer: number; silinen: number } {
  return vt.islem(() => {
    const il = vt.tek<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = :i", { i: iliskiId });
    if (!il) throw new Error("İlişki bulunamadı");
    if (dosya.satirlar.length === 0) throw new Error("Dosyada puantaj satırı yok");
    for (const s of dosya.satirlar) if (!tarihGecerli(s.tarih)) throw new Error(`Geçersiz tarih: ${s.tarih}`);

    let yeniYer = 0;
    const yerId = new Map<string, number | null>();
    const mevcutYerler = vt.tum<{ id: number; ad: string }>("SELECT id, ad FROM taseron_yer WHERE iliski_id = :i", { i: iliskiId });
    for (const e of yerEslesmeleri) {
      if (e.yerId) {
        if (!mevcutYerler.some((y) => y.id === e.yerId)) throw new Error(`Yer bulunamadı: ${e.ad}`);
        yerId.set(e.ad, e.yerId);
        continue;
      }
      const bulunan = mevcutYerler.find((y) => taseronAnahtar(y.ad) === taseronAnahtar(e.ad));
      if (bulunan) { yerId.set(e.ad, bulunan.id); continue; }
      if (!e.ad.trim()) { yerId.set(e.ad, null); continue; }
      const { sonId } = vt.calistir("INSERT INTO taseron_yer (iliski_id, ad, grup) VALUES (:i, :ad, :g)", { i: iliskiId, ad: e.ad.trim(), g: e.grup.trim() || "A" });
      denetle(vt, "taseron_yer", sonId, "EKLE", undefined, { iliski_id: iliskiId, ad: e.ad, grup: e.grup });
      mevcutYerler.push({ id: sonId, ad: e.ad });
      yerId.set(e.ad, sonId);
      yeniYer += 1;
    }

    let yeniKisi = 0;
    const kisiId = new Map<string, number>();
    for (const s of dosya.satirlar) {
      const k = taseronAnahtar(s.ad);
      if (kisiId.has(k)) continue;
      const var_ = vt.tek<{ id: number }>("SELECT id FROM taseron_personel WHERE taseron_firma_id = :f AND anahtar = :a", { f: il.taseron_firma_id, a: k });
      if (var_) { kisiId.set(k, var_.id); continue; }
      const { sonId } = vt.calistir("INSERT INTO taseron_personel (taseron_firma_id, ad_soyad, anahtar) VALUES (:f, :ad, :a)", { f: il.taseron_firma_id, ad: temizAd(s.ad), a: k });
      denetle(vt, "taseron_personel", sonId, "EKLE", undefined, { ad_soyad: temizAd(s.ad) });
      kisiId.set(k, sonId);
      yeniKisi += 1;
    }

    const tarihler = dosya.satirlar.map((s) => s.tarih).sort();
    const { degisen: silinen } = vt.calistir(
      "DELETE FROM taseron_puantaj WHERE iliski_id = :i AND tarih BETWEEN :b AND :s AND kaynak LIKE 'excel%'",
      { i: iliskiId, b: tarihler[0]!, s: tarihler.at(-1)! });
    for (const s of dosya.satirlar) {
      vt.calistir(
        `INSERT INTO taseron_puantaj (iliski_id, personel_id, yer_id, tarih, giris, cikis, mesai_saat, excel_tutar_kurus, kaynak)
         VALUES (:i, :p, :y, :t, :g, :c, :m, :x, :k)`,
        { i: iliskiId, p: kisiId.get(taseronAnahtar(s.ad))!, y: yerId.get(s.yer) ?? null, t: s.tarih, g: s.giris, c: s.cikis, m: s.mesaiSaat, x: s.excelTutarKurus, k: `excel:${kaynakAdi}` });
    }
    denetle(vt, "taseron_puantaj", iliskiId, "EKLE", undefined, { aktarim: kaynakAdi, satir: dosya.satirlar.length, bas: tarihler[0], bit: tarihler.at(-1), silinen });
    return { yazilan: dosya.satirlar.length, yeniKisi, yeniYer, silinen };
  });
}

// ---------------------------------------------------------------- dönem hesabı ve fatura

const faturaSatiri = (r: Record<string, unknown>): TaseronFaturaSatiri => ({
  id: Number(r.id), iliskiId: Number(r.iliski_id), bas: String(r.bas), bit: String(r.bit), faturaNo: (r.fatura_no as string | null) ?? null,
  tarih: (r.tarih as string | null) ?? null, matrahKurus: Number(r.matrah_kurus), kdvKurus: Number(r.kdv_kurus),
  tevkifatKurus: Number(r.tevkifat_kurus), odenecekKurus: Number(r.odenecek_kurus), aciklama: (r.aciklama as string | null) ?? null,
});

export function taseronFaturalar(vt: Veritabani, iliskiId: number): TaseronFaturaSatiri[] {
  return vt.tum<Record<string, unknown>>("SELECT * FROM taseron_fatura WHERE iliski_id = :i ORDER BY bas DESC", { i: iliskiId }).map(faturaSatiri);
}

/** Bir 15 günlük dönemin puantajını sözleşme sürümüyle hesaplar ve kayıtlı faturayla karşılaştırır. */
export function taseronDonemHesabi(vt: Veritabani, iliskiId: number, bas: string): TaseronDonemHesabi {
  if (!tarihGecerli(bas)) throw new Error("Dönem başlangıcı geçersiz");
  const { bas: b, bit } = faturaDonemi(bas);
  if (b !== bas) throw new Error("Dönem başlangıcı ayın 1'i veya 16'sı olmalı");
  const surum = taseronAktifSurum(vt, iliskiId, bas);
  const rows = puantajSatirlari(vt, iliskiId, bas, bit);
  const hesap = surum ? taseronHesapla(rows.map(girdiye), surum.parametre) : null;
  const satirlar: TaseronPuantajSatiri[] = rows.map((r) => {
    const t = surum ? satirTutari(girdiye(r), surum.parametre) : { gunKurus: 0, mesaiSaat: r.mesai_saat ?? 0, mesaiKurus: 0 };
    return {
      id: r.id, personelId: r.personel_id, ad: r.ad_soyad, yerId: r.yer_id, yer: r.yer_ad ?? "", tarih: r.tarih, giris: r.giris, cikis: r.cikis,
      mesaiSaat: r.mesai_saat, hesapMesaiSaat: t.mesaiSaat, gunTutarKurus: t.gunKurus, mesaiTutarKurus: t.mesaiKurus,
      toplamKurus: t.gunKurus + t.mesaiKurus, excelTutarKurus: r.excel_tutar_kurus,
    };
  });
  const f = vt.tek<Record<string, unknown>>("SELECT * FROM taseron_fatura WHERE iliski_id = :i AND bas = :b", { i: iliskiId, b: bas });
  const fatura = f ? faturaSatiri(f) : null;
  return {
    iliskiId, bas, bit, surum, hesap, satirlar, fatura,
    fark: fatura && hesap ? {
      matrahKurus: fatura.matrahKurus - hesap.matrahKurus, kdvKurus: fatura.kdvKurus - hesap.kdvKurus,
      tevkifatKurus: fatura.tevkifatKurus - hesap.tevkifatKurus, odenecekKurus: fatura.odenecekKurus - hesap.odenecekKurus,
    } : null,
  };
}

export function taseronFaturaKaydet(vt: Veritabani, g: TaseronFaturaGirdisi): number {
  const { bas, bit } = faturaDonemi(g.bas);
  if (bas !== g.bas || bit !== g.bit) throw new Error("Fatura dönemi 1–15 veya 16–ay sonu olmalı");
  if (g.tarih && !tarihGecerli(g.tarih)) throw new Error("Fatura tarihi geçersiz");
  for (const k of [g.matrahKurus, g.kdvKurus, g.tevkifatKurus, g.odenecekKurus]) {
    if (!Number.isInteger(k) || k < 0) throw new Error("Fatura tutarları kuruş cinsinden, negatif olmayan tam sayı olmalı");
  }
  if (!vt.tek("SELECT 1 FROM taseron_iliski WHERE id = :i", { i: g.iliskiId })) throw new Error("İlişki bulunamadı");
  return vt.islem(() => {
    const veri = {
      fatura_no: g.faturaNo?.trim() || null, tarih: g.tarih || null, matrah_kurus: g.matrahKurus, kdv_kurus: g.kdvKurus,
      tevkifat_kurus: g.tevkifatKurus, odenecek_kurus: g.odenecekKurus, aciklama: g.aciklama?.trim() || null,
    };
    const eski = vt.tek<Kayit & { id: number }>("SELECT * FROM taseron_fatura WHERE iliski_id = :i AND bas = :b", { i: g.iliskiId, b: g.bas });
    if (eski) {
      vt.calistir(`UPDATE taseron_fatura SET ${Object.keys(veri).map((k) => `${k} = :${k}`).join(", ")}, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id`, { ...veri, id: eski.id });
      denetle(vt, "taseron_fatura", eski.id, "GÜNCELLE", eski, veri);
      return eski.id;
    }
    const { sonId } = vt.calistir(
      `INSERT INTO taseron_fatura (iliski_id, bas, bit, ${Object.keys(veri).join(", ")}) VALUES (:i, :b, :s, ${Object.keys(veri).map((k) => `:${k}`).join(", ")})`,
      { ...veri, i: g.iliskiId, b: g.bas, s: g.bit });
    denetle(vt, "taseron_fatura", sonId, "EKLE", undefined, { iliski_id: g.iliskiId, bas: g.bas, ...veri });
    return sonId;
  });
}

export function taseronFaturaSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<Kayit>("SELECT * FROM taseron_fatura WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM taseron_fatura WHERE id = :id", { id });
    denetle(vt, "taseron_fatura", id, "SİL", eski);
  });
}

// ---------------------------------------------------------------- özet

export function taseronOzeti(vt: Veritabani, firmaId: number, bas: string): TaseronOzeti {
  const { bit } = faturaDonemi(bas);
  const iliskiler = vt.tum<{
    id: number; firma_id: number; taseron_firma_id: number; ad: string; hizmet: string; vergi_no: string | null;
    aktif: number; baslangic: string | null; bitis: string | null;
  }>(
    `SELECT i.id, i.firma_id, i.taseron_firma_id, f.ad, i.hizmet, f.vergi_no, i.aktif, i.baslangic, i.bitis
       FROM taseron_iliski i JOIN taseron_firma f ON f.id = i.taseron_firma_id
      WHERE i.firma_id = :f ORDER BY i.aktif DESC, f.ad, i.hizmet`, { f: firmaId });
  const satirlar: TaseronFirmaSatiri[] = iliskiler.map((i) => ({
    iliskiId: i.id, firmaId: i.firma_id, taseronFirmaId: i.taseron_firma_id, taseron: i.ad, hizmet: i.hizmet, vergiNo: i.vergi_no,
    aktif: i.aktif === 1, baslangic: i.baslangic, bitis: i.bitis,
    yerler: vt.tum<{ id: number; ad: string; grup: string; lokasyon_id: number | null }>("SELECT id, ad, grup, lokasyon_id FROM taseron_yer WHERE iliski_id = :i ORDER BY ad", { i: i.id })
      .map((y) => ({ id: y.id, ad: y.ad, grup: y.grup, lokasyonId: y.lokasyon_id })),
    surumSayisi: vt.tek<{ n: number }>("SELECT COUNT(*) AS n FROM taseron_surum WHERE iliski_id = :i", { i: i.id })!.n,
    aktifSurum: taseronAktifSurum(vt, i.id, bas)?.gecerliFrom ?? null,
    personelSayisi: vt.tek<{ n: number }>("SELECT COUNT(DISTINCT personel_id) AS n FROM taseron_puantaj WHERE iliski_id = :i", { i: i.id })!.n,
  }));
  const ids = iliskiler.map((i) => i.id);
  const sozlesmeler: TaseronSozlesmeSatiri[] = ids.length === 0 ? [] : vt.tum<{
    id: number; iliski_id: number; ad: string; baslangic: string | null; bitis: string | null; otomatik_uzama: number; dosya_yolu: string | null; aciklama: string | null;
  }>(`SELECT * FROM taseron_sozlesme WHERE iliski_id IN (${ids.join(",")}) ORDER BY bitis DESC, id DESC`).map((s) => ({
    id: s.id, iliskiId: s.iliski_id, ad: s.ad, baslangic: s.baslangic, bitis: s.bitis, otomatikUzama: s.otomatik_uzama === 1,
    dosyaYolu: s.dosya_yolu, aciklama: s.aciklama,
    kalanGun: s.bitis ? Math.round((new Date(`${s.bitis}T00:00:00Z`).getTime() - new Date(`${bugun()}T00:00:00Z`).getTime()) / 86_400_000) : null,
  }));
  const surumler = ids.flatMap((i) => taseronSurumleri(vt, i));
  const donemler: TaseronDonemOzeti[] = iliskiler.filter((i) => i.aktif === 1).map((i) => {
    const h = taseronDonemHesabi(vt, i.id, bas);
    const gun = h.satirlar.length;
    const kisi = new Set(h.satirlar.map((s) => s.personelId)).size;
    let durum: TaseronDonemOzeti["durum"];
    if (gun === 0) durum = "PUANTAJ_YOK";
    else if (!h.hesap) durum = "PARAMETRE_YOK";
    else if (!h.fatura) durum = "FATURA_YOK";
    else durum = h.fark && h.fark.matrahKurus === 0 && h.fark.odenecekKurus === 0 ? "UYUMLU" : "FARKLI";
    return { iliskiId: i.id, taseron: i.ad, gun, kisi, hesapMatrahKurus: h.hesap?.matrahKurus ?? null, fatura: h.fatura, durum };
  });
  return { iliskiler: satirlar, sozlesmeler, surumler, donem: { bas, bit }, donemler };
}

// ---------------------------------------------------------------- SGK hizmet listesi

/** SGK hizmet listesini kaydeder; aynı taşeron/dönem/belge çeşidi varsa yerine geçer. */
export function taseronSgkKaydet(vt: Veritabani, taseronFirmaId: number, d: TaseronSgkDosyasi): { satir: number } {
  if (!DONEM.test(d.donem)) throw new Error("SGK listesi dönemi geçersiz");
  if (!vt.tek("SELECT 1 FROM taseron_firma WHERE id = :f", { f: taseronFirmaId })) throw new Error("Taşeron firma bulunamadı");
  return vt.islem(() => {
    const belge = d.belgeCesidi ?? "";
    const eski = vt.tek<{ id: number }>("SELECT id FROM taseron_sgk_liste WHERE taseron_firma_id = :f AND donem = :d AND belge_cesidi = :b", { f: taseronFirmaId, d: d.donem, b: belge });
    if (eski) vt.calistir("DELETE FROM taseron_sgk_liste WHERE id = :id", { id: eski.id });
    const { sonId } = vt.calistir("INSERT INTO taseron_sgk_liste (taseron_firma_id, donem, belge_cesidi, isyeri_sicil) VALUES (:f, :d, :b, :s)",
      { f: taseronFirmaId, d: d.donem, b: belge, s: d.isyeriSicil });
    for (const s of d.satirlar) {
      const ad = temizAd(`${s.ad} ${s.soyad}`);
      vt.calistir(
        `INSERT INTO taseron_sgk_satir (liste_id, tc, ad_soyad, anahtar, prim_gun, eksik_gun, ucret_kurus, ikramiye_kurus, giris_gg, cikis_gg, cikis_nedeni)
         VALUES (:l, :tc, :ad, :a, :p, :e, :u, :i, :g, :c, :n)`,
        { l: sonId, tc: s.tc, ad, a: taseronAnahtar(ad), p: s.primGun, e: s.eksikGun, u: s.ucretKurus, i: s.ikramiyeKurus, g: s.girisGg, c: s.cikisGg, n: s.cikisNedeni });
    }
    denetle(vt, "taseron_sgk_liste", sonId, "EKLE", undefined, { donem: d.donem, belge, satir: d.satirlar.length, degisen: eski ? "yerine yazıldı" : "yeni" });
    return { satir: d.satirlar.length };
  });
}

/** Aydaki puantaj günü ile SGK hizmet listesindeki prim gününü kişi bazında karşılaştırır. */
export function taseronSgkMutabakat(vt: Veritabani, iliskiId: number, donem: string): TaseronSgkMutabakati {
  if (!DONEM.test(donem)) throw new Error("Dönem geçersiz (YYYY-AA)");
  const il = vt.tek<{ taseron_firma_id: number }>("SELECT taseron_firma_id FROM taseron_iliski WHERE id = :i", { i: iliskiId });
  if (!il) throw new Error("İlişki bulunamadı");
  const listeler = vt.tum<{ id: number; belge_cesidi: string }>("SELECT id, belge_cesidi FROM taseron_sgk_liste WHERE taseron_firma_id = :f AND donem = :d ORDER BY belge_cesidi", { f: il.taseron_firma_id, d: donem });
  const sgk = listeler.length === 0 ? [] : vt.tum<{ tc: string; ad_soyad: string; anahtar: string; prim_gun: number; ucret_kurus: number; belge: string }>(
    `SELECT s.tc, s.ad_soyad, s.anahtar, s.prim_gun, s.ucret_kurus, l.belge_cesidi AS belge
       FROM taseron_sgk_satir s JOIN taseron_sgk_liste l ON l.id = s.liste_id
      WHERE s.liste_id IN (${listeler.map((l) => l.id).join(",")})`);
  const pu = vt.tum<{ personel_id: number; ad_soyad: string; anahtar: string; tc: string | null; gun: number }>(
    `SELECT p.personel_id, k.ad_soyad, k.anahtar, k.tc, COUNT(DISTINCT p.tarih) AS gun
       FROM taseron_puantaj p JOIN taseron_personel k ON k.id = p.personel_id
      WHERE p.iliski_id = :i AND substr(p.tarih, 1, 7) = :d GROUP BY p.personel_id`, { i: iliskiId, d: donem });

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

/** Yeni ilişki için başlangıç parametreleri (arayüzde "Yeni sürüm" varsayılanı). */
export const taseronVarsayilanParametre = (): TaseronParametreleri => structuredClone(VARSAYILAN_TASERON_PARAMETRELERI);

export type { TaseronExcelSatiri };
