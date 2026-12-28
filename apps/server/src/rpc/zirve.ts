/**
 * Zirve Müşavir Excel'i ile karşılaştırma ve aktarım (`zirve:*`, `aktarim:*`) — packages/db/src/karsilastirma.ts ve aktarim.ts ile
 * aynı kurallar (karşılaştırma mantığı `@bordro/db/karsilastirma-saf` ve `@bordro/db/aktarim-saf` içinde ortak), PostgreSQL üzerinde.
 * Dosya tarayıcıdan `/api/yukle?amac=zirve` ile gelir; Python okur, sonuç bellekte tutulur (kişisel veri; kullanıcı başına 3, 1 saat).
 * Okuyan (YAZMAZ): zirve:dosyaOku|oku|karsilastir, aktarim:dosyaOku|onizle|eslesmeler (+ eşleştirme şablonu kaydı: yalnız `ayar`).
 * Yazan: aktarim:uygula (şube/personel/kişi kartı/önceki dönem; önce yedek, tek işlem, denetim izi).
 * Yazan: zirve:puantajAktar (puantaj; aylar sırayla, dönem düzenleme kilidi şart).
 */
import { hariciAdlar } from "./pdks-lokasyon.js";
import { islem, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import {
  DONEM, aktarimKarsilastirCekirdek, degisiklik, donemDegerleri, donemFarklariListeden, izinliYazilanlar, kartBul, kartDegerleri,
  lokasyonHaritasiListeden, subeHaritasiListeden, type Kayit,
  aktarimFirmasiBul, type FirmaAdayi, type KartOzeti,
} from "@bordro/db/aktarim-saf";
import { DONEM as AY_DONEM, aylar, ayaOzelUcret, satirSec, zirveKarsilastirCekirdek, type DigerFirmaBilgisi, type KarsilastirmaKarti } from "@bordro/db/karsilastirma-saf";
import type {
  AktarimFirmaOzeti, AktarimKisi, AktarimOnizleme, AktarimPersonel, AktarimSonucu, AktarimSube, BordroSatiri, KarsilastirmaSecenekleri, PuantajAktarimSonucu, PuantajGirdi, KarsilastirmaSonucu, ZirveExcelDosyaOzeti, ZirveKarsilastirmaVerisi,
  ZirveOnizleme, ZirveSablon,
} from "@bordro/db/tipler";
import { zirveOtomatikEslestir } from "@bordro/db/zirve-alanlar";
import { z } from "zod";
import { bordroGetir, puantajYaz, tanimlar } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { onayOncesiYedekAl } from "../yedek-zamanlayici.js";
import { kayitEkleTx, kayitGuncelleTx } from "./kayit.js";
import { KISI_ALANLARI, durumSenkronize, kisiKaydetTx, tcGecerli, tcTemizle } from "./kisi.js";
import { yuklemeKimligi } from "./pdks.js";
import { gecmisYaz } from "./personel-gecmis.js";

interface ZirveDosyaOzeti {
  anahtar: string; dosya: string; donemler: string[]; alanlar: string[]; puantajli: boolean; satirSayisi: number; kisiSayisi: number; uyarilar: string[];
}
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const secenekT = z.object({
  sayfa: z.string().max(100).nullish(), baslikSatiri: z.number().int().min(1).max(200).optional(),
  eslesme: z.record(z.string().max(60), z.unknown()).optional(), lokasyonKaynakId: z.number().int().nullish(),
  firmaAtama: z.record(z.string().max(80), z.number().int()).optional(),
}).strict().nullish();

function firmaKapisi(k: Kimlik, firmaId: number): void {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firma için yetkiniz yok");
}

/* ---------------- Bellekte tutulan Zirve verisi (kullanıcı başına 3, 1 saat) ---------------- */
const SURE = 3_600_000;
const veriler = new Map<string, { v: ZirveKarsilastirmaVerisi; zaman: number }>();
function sakla(kullaniciId: number, anahtar: string, v: ZirveKarsilastirmaVerisi): void {
  const simdi = Date.now();
  for (const [a, x] of veriler) if (simdi - x.zaman > SURE) veriler.delete(a);
  const tam = `${kullaniciId}|${anahtar}`;
  veriler.delete(tam);
  veriler.set(tam, { v, zaman: simdi });
  const benim = [...veriler.keys()].filter((x) => x.startsWith(`${kullaniciId}|`));
  while (benim.length > 3) veriler.delete(benim.shift()!);
}
function getir(kullaniciId: number, anahtar: string): ZirveKarsilastirmaVerisi {
  const x = veriler.get(`${kullaniciId}|${anahtar}`);
  if (!x || Date.now() - x.zaman > SURE) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Zirve dosyası yeniden okunmalı (süre doldu ya da sunucu yeniden başladı).");
  return x.v;
}

/** Yüklenen dosyayı geçici klasöre açıp Python'a verir; iş bitince siler. */
async function pythonOku<T>(c: Ctx, yol: string, yontem: string, girdi: Record<string, unknown>): Promise<T> {
  const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "zirve");
  try { return await c.isci.cagir<T>(yontem, { yol: g.yol, ...girdi }, 300_000); } finally { await g.bitir(); }
}

/* ---------------- Eşleştirme şablonları (ayar tablosu) ---------------- */
const SABLON_ANAHTARI = "zirve_aktarim_eslesmeleri";
async function sablonOku(q: Sorgulayici): Promise<ZirveSablon[]> {
  const r = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [SABLON_ANAHTARI])).rows[0];
  try { const a = r ? JSON.parse(r.deger) as ZirveSablon[] : []; return Array.isArray(a) ? a : []; } catch { return []; }
}
const sablonYaz = (q: Sorgulayici, l: ZirveSablon[]) =>
  q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [SABLON_ANAHTARI, JSON.stringify(l)]);
const sablonT = z.object({
  ad: z.string().max(100), tur: z.enum(["aktarim", "karsilastirma"]), baslikSatiri: z.number().int().min(1).max(200),
  eslesme: z.record(z.string().max(60), z.union([z.object({ baslik: z.string().max(300) }), z.object({ sabit: z.string().max(500) })])),
}) as unknown as z.ZodType<ZirveSablon>;

/* ---------------- Veri okuma yardımcıları (PostgreSQL) ---------------- */
const tarihMetni = "to_char(%s, 'YYYY-MM-DD')";
const t = (kolon: string) => tarihMetni.replace("%s", kolon);

/** `firmalar`: tek firma ya da firma listesi (Tüm firmalar karşılaştırmasında kullanıcının erişebildikleri; null = hepsi). */
const firmaKosulu = (firmalar: number | number[] | null) =>
  firmalar === null ? { sart: "TRUE", p: [] as unknown[] }
    : { sart: "p.firma_id = ANY($1::bigint[])", p: [typeof firmalar === "number" ? [firmalar] : firmalar] as unknown[] };

async function kartlar(q: Sorgulayici, firmalar: number | number[] | null): Promise<Map<number, KarsilastirmaKarti>> {
  const f = firmaKosulu(firmalar);
  const r = await q.query<{ id: number; firma_id: number; firma_kod: string; ad: string; soyad: string; ise_giris: string; isten_cikis: string | null }>(
    `SELECT p.id, p.firma_id, fr.kod AS firma_kod, p.ad, p.soyad, ${t("p.ise_giris")} AS ise_giris, ${t("p.isten_cikis")} AS isten_cikis
       FROM personel p JOIN firma fr ON fr.id = p.firma_id WHERE ${f.sart}`, f.p);
  return new Map(r.rows.map((p) => [Number(p.id), { id: Number(p.id), ise_giris: p.ise_giris, isten_cikis: p.isten_cikis, firmaId: Number(p.firma_id), firmaKod: p.firma_kod, ad: p.ad, soyad: p.soyad }]));
}
async function tcHaritasi(q: Sorgulayici, firmalar: number | number[] | null): Promise<Map<string, number[]>> {
  const m = new Map<string, number[]>();
  const f = firmaKosulu(firmalar);
  for (const p of (await q.query<{ id: number; tc: string | null }>(`SELECT p.id, p.tc_kimlik_no AS tc FROM personel p WHERE ${f.sart}`, f.p)).rows) {
    if (p.tc) m.set(p.tc, [...(m.get(p.tc) ?? []), Number(p.id)]);
  }
  return m;
}

/** to_jsonb satırını masaüstündeki (SQLite) biçime çevirir: mantıksal değer 1/0, tarih "YYYY-AA-GG", sayı alanları sayı. */
const TARIH_ALANLARI = ["ise_giris", "isten_cikis", "kidem_baslangic", "dogum_tarihi"];
function satirCevir(r: Record<string, unknown>): Kayit {
  const o: Kayit = {};
  for (const [a, v] of Object.entries(r)) {
    if (typeof v === "boolean") o[a] = v ? 1 : 0;
    else o[a] = v as Kayit[string];
  }
  for (const a of TARIH_ALANLARI) if (typeof o[a] === "string") o[a] = String(o[a]).slice(0, 10);
  return o;
}
const SAYI_KOLONLARI = new Set(["id", "firma_id", "sube_id", "lokasyon_id", "kisi_id", "personel_id", "ucret_kurus", "aktarim_devir_kurus",
  "aktarim_au_devir_kurus", "ise_giris_devir_kurus", "ise_giris_au_devir_kurus"]);
function sayiYap(r: Kayit): Kayit {
  for (const a of SAYI_KOLONLARI) if (a in r && r[a] !== null && r[a] !== undefined) r[a] = Number(r[a]);
  return r;
}


/* ---------------- aktarim:uygula (yazar) ---------------- */
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
type Satir = Record<string, unknown>;
const bosDeger = (v: unknown): boolean => v === null || v === undefined || v === "";

/** `personel` satırından Kişi Kartı + başlangıç GİRİŞ geçmişi eşitler (packages/db/src/kisi.ts `kisiSenkronizePersonelden` ile aynı kurallar). */
export async function kisiSenkronize(db: Ctx["db"], q: Istemci, k: Kimlik, ip: string | null, personelId: number, kaynak: string): Promise<void> {
  const p = (await q.query<{ j: Satir }>("SELECT to_jsonb(p) AS j FROM personel p WHERE id = $1", [personelId])).rows[0]?.j;
  if (!p) return;
  const tc = String(p.tc_kimlik_no ?? "").trim();
  if (tc) {
    const kisi = (await q.query<{ j: Satir }>("SELECT to_jsonb(k) AS j FROM kisi k WHERE tc_kimlik_no = $1 FOR UPDATE", [tc])).rows[0]?.j;
    let kisiId: number;
    if (!kisi) {
      const veri: Record<string, string | number | boolean | null> = {};
      for (const a of KISI_ALANLARI) if (a in p && p[a] !== undefined) veri[a] = (p[a] as string | number | boolean | null) ?? null;
      Object.assign(veri, { tc_kimlik_no: tc, ad: String(p.ad), soyad: String(p.soyad) });
      kisiId = await kisiKaydetTx(q, k, ip, veri);
    } else {
      kisiId = Number(kisi.id);
      const guncel: Satir = {};
      for (const a of KISI_ALANLARI) {
        if (a === "tc_kimlik_no") continue;
        if (bosDeger(kisi[a]) && !bosDeger(p[a])) guncel[a] = p[a];
      }
      const kol = Object.keys(guncel);
      if (kol.length) {
        await q.query(`UPDATE kisi SET ${kol.map((c, i) => `${c} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [kisiId, ...kol.map((c) => guncel[c])]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kisi", kayitId: kisiId, islem: "GÜNCELLE", eski: Object.fromEntries(kol.map((c) => [c, kisi[c] ?? null])), yeni: guncel, ip });
      }
    }
    if (Number(p.kisi_id ?? 0) !== kisiId) await q.query("UPDATE personel SET kisi_id = $1 WHERE id = $2", [kisiId, personelId]);
    await durumSenkronize(q, k.kullaniciAdi, ip, kisiId);
  }
  const girisVar = (await q.query("SELECT 1 FROM personel_gecmis WHERE personel_id = $1 AND tur = 'GİRİŞ'", [personelId])).rowCount;
  if (!girisVar && p.ise_giris) {
    const sube = p.sube_id != null ? (await q.query<{ kod: string; ad: string }>("SELECT kod, ad FROM sube WHERE id = $1", [p.sube_id])).rows[0] : undefined;
    await gecmisYaz(q, k.kullaniciAdi, ip, {
      personelId, tarih: String(p.ise_giris), tur: "GİRİŞ", yeni: sube ? sube.ad : null,
      lokasyonId: p.lokasyon_id == null ? null : Number(p.lokasyon_id), subeId: p.sube_id == null ? null : Number(p.sube_id),
      ucretKurus: Number(p.ucret_kurus ?? 0), kaynak, aciklama: kaynak === "AKTARIM" ? "Aktarımla işe giriş" : "İşe giriş",
    });
  }
  void db;
}

/** Önceki çalışma dönemi kuralları (packages/db/src/istihdam.ts `istihdamKontrol` ile aynı). */
async function istihdamKontrol(q: Istemci, kayit: Satir): Promise<void> {
  const p = (await q.query<{ ise_giris: string }>("SELECT to_char(ise_giris, 'YYYY-MM-DD') AS ise_giris FROM personel WHERE id = $1", [kayit.personel_id])).rows[0];
  if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  const giris = String(kayit.ise_giris ?? ""), cikis = String(kayit.isten_cikis ?? "");
  if (!TARIH.test(giris) || !TARIH.test(cikis)) throw hata422("Giriş ve çıkış tarihi gerekli (YYYY-AA-GG)");
  if (cikis < giris) throw hata422("Çıkış tarihi girişten önce olamaz");
  if (cikis >= p.ise_giris) throw hata422(`Önceki dönem, karttaki işe giriş tarihinden (${p.ise_giris}) önce bitmeli`);
  const c = (await q.query<{ g: string; c: string }>(
    `SELECT to_char(ise_giris, 'YYYY-MM-DD') AS g, to_char(isten_cikis, 'YYYY-MM-DD') AS c FROM istihdam_gecmisi
      WHERE personel_id = $1 AND ise_giris <= $3::date AND isten_cikis >= $2::date`, [kayit.personel_id, giris, cikis])).rows[0];
  if (c) throw hata422(`Bu dönem ${c.g} – ${c.c} dönemiyle çakışıyor`);
}

const personelSemasi = z.object({
  tc_kimlik_no: z.string().min(1).max(20), ad: z.string().max(200), soyad: z.string().max(200),
  ise_giris: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), sube_kod: z.string().max(50),
}).passthrough();
const subeSemasi = z.object({ kod: z.string().max(50), isveren_istisna_orani: z.string().max(10), oranTespit: z.boolean().optional() }).passthrough();

/** Tek firmaya yazma (tek firma ve "Tüm firmalar" aktarımı ortak kullanır). Yedek çağıran tarafından alınmıştır. */
async function aktarimFirmayaYaz(
  c: Ctx, firmaId: number, baslangic: string, subelerTum: AktarimSube[], personeller: AktarimPersonel[],
): Promise<AktarimSonucu> {
  const k = c.kimlik!;
  // şubeler: Tüm firmalar önizlemesi şubelere firmaId koyar; yalnız bu firmanınkiler ya da firmasız olanlar geçerli
  const subeler = subelerTum.filter((x) => x.firmaId === undefined || x.firmaId === firmaId);
  const sonuc: AktarimSonucu = { eklenen: 0, guncellenen: 0, degismeyen: 0, subeEklenen: 0, donemEklenen: 0 };
  await islem(c.db, async (q) => {
    const subeSatirlari = async () => (await q.query<{ id: number; kod: string; ad: string; isveren_istisna_orani: string }>(
      "SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = $1", [firmaId])).rows.map((s) => ({ ...s, id: Number(s.id), isveren_istisna_orani: String(s.isveren_istisna_orani) }));
    const harita = subeHaritasiListeden(await subeSatirlari());
    const lokHarita = lokasyonHaritasiListeden(
      (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY id")).rows.map((l) => ({ ...l, id: Number(l.id) })), null);
    for (const s of subeler) {
      if (!s.oranTespit) continue;
      const var_ = harita.bul(s.kod);
      if (var_ && var_.isveren_istisna_orani !== s.isveren_istisna_orani) {
        await kayitGuncelleTx(c.db, q, k, "sube", var_.id, { isveren_istisna_orani: s.isveren_istisna_orani }, c.ip);
        var_.isveren_istisna_orani = s.isveren_istisna_orani;
      }
    }
    const subeId = async (kod: string): Promise<number> => {
      const var_ = harita.bul(kod);
      if (var_) return var_.id;
      const oran = subeler.find((s) => s.kod === kod)?.isveren_istisna_orani ?? "0.02";
      const temizKod = kod.trim() || "0";
      const id = await kayitEkleTx(c.db, q, k, "sube", { firma_id: firmaId, kod: temizKod, ad: `Şube ${temizKod}`, isveren_istisna_orani: oran }, c.ip);
      harita.tam.set(temizKod, { id, kod: temizKod, ad: `Şube ${temizKod}`, isveren_istisna_orani: oran });
      sonuc.subeEklenen++;
      return id;
    };
    // bul() eşzamanlı çalışır: dönem şube kodlarını önceden çözüp (gerekirse ekleyip) bir tabloya koyarız
    const subeKodlari = new Set<string>();
    for (const p of personeller) { subeKodlari.add(p.sube_kod); for (const d of p.onceki_donemler ?? []) if (d.sube_kod !== undefined) subeKodlari.add(d.sube_kod); }
    const cozulen = new Map<string, number>();
    // Masaüstüyle aynı sıra: şube, ilk kullanıldığı yerde (kişi sırası) eklenir; bu yüzden burada yalnız var olanlar çözülür
    for (const kod of subeKodlari) { const v = harita.bul(kod); if (v) cozulen.set(kod, v.id); }

    const donemleriYaz = async (personelId: number, p: AktarimPersonel): Promise<boolean> => {
      for (const d of p.onceki_donemler ?? []) if (d.sube_kod !== undefined && !cozulen.has(d.sube_kod)) cozulen.set(d.sube_kod, await subeId(d.sube_kod));
      const gecmis = (await q.query<{ j: Satir }>("SELECT to_jsonb(g) AS j FROM istihdam_gecmisi g WHERE personel_id = $1", [personelId])).rows.map((r) => sayiYap(satirCevir(r.j)));
      const { eksik: eksikD, guncel } = donemFarklariListeden(gecmis, p, (kod) => cozulen.get(kod) ?? harita.bul(kod)?.id);
      const kartGiris = (await q.query<{ g: string }>("SELECT to_char(ise_giris, 'YYYY-MM-DD') AS g FROM personel WHERE id = $1", [personelId])).rows[0]!.g;
      for (const d of eksikD) {
        const kay: Satir = { personel_id: personelId, ise_giris: d.ise_giris, isten_cikis: d.isten_cikis, cikis_nedeni: d.cikis_nedeni,
          aciklama: "Zirve aktarımı", ...donemDegerleri(d, (kod) => cozulen.get(kod) ?? harita.bul(kod)?.id) };
        await istihdamKontrol(q, kay);
        const gid = await kayitEkleTx(c.db, q, k, "istihdam_gecmisi", kay, c.ip);
        if (d.isten_cikis.slice(0, 7) === kartGiris.slice(0, 7)) {
          const [yil, ay] = d.isten_cikis.split("-").map(Number);
          await q.query(`UPDATE bordro_satiri SET istihdam_id = $1 WHERE personel_id = $2 AND istihdam_id IS NULL
                          AND donem_id IN (SELECT id FROM bordro_donemi WHERE yil = $3 AND ay = $4)`, [gid, personelId, yil, ay]);
        }
        sonuc.donemEklenen!++;
      }
      for (const g of guncel) await kayitGuncelleTx(c.db, q, k, "istihdam_gecmisi", g.id, g.degisiklik, c.ip);
      return eksikD.length > 0 || guncel.length > 0;
    };

    for (const p of personeller) {
      const oncedenCozulen = (p as AktarimPersonel & { lokasyon_id?: number | null }).lokasyon_id;
      const lokId = oncedenCozulen !== undefined && oncedenCozulen !== null
        ? oncedenCozulen
        : (p.lokasyon_kod ? (lokHarita.bul(p.lokasyon_kod)?.id ?? null) : null);
      const sId = harita.bul(p.sube_kod)?.id ?? await subeId(p.sube_kod);
      cozulen.set(p.sube_kod, sId);
      const yeni = { ...kartDegerleri(p, baslangic, lokId), sube_id: sId };
      const mevcutlar = (await q.query<{ j: Satir }>(
        "SELECT to_jsonb(p) AS j FROM personel p WHERE firma_id = $1 AND tc_kimlik_no = $2 ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC", [firmaId, p.tc_kimlik_no])).rows
        .map((r) => sayiYap(satirCevir(r.j)));
      const m = kartBul(mevcutlar, p, yeni.sube_id as number);
      if (!m) {
        const kayit: Satir = Object.fromEntries(Object.entries({ ...yeni, firma_id: firmaId }).filter(([, v]) => v !== undefined));
        const yeniId = await kayitEkleTx(c.db, q, k, "personel", kayit, c.ip);
        await kisiSenkronize(c.db, q, k, c.ip, yeniId, "AKTARIM");
        await donemleriYaz(yeniId, p);
        sonuc.eklenen++;
        continue;
      }
      const d = degisiklik(m, yeni, izinliYazilanlar(p));
      if (Object.keys(d).length) {
        await kayitGuncelleTx(c.db, q, k, "personel", Number(m.id), d, c.ip, "AKTARIM");
        const sonra = (await q.query<{ kisi_id: number | null; tc: string | null }>("SELECT kisi_id, tc_kimlik_no AS tc FROM personel WHERE id = $1", [m.id])).rows[0]!;
        if (sonra.kisi_id == null && sonra.tc) await kisiSenkronize(c.db, q, k, c.ip, Number(m.id), "AKTARIM");
      } else if (m.kisi_id == null) await kisiSenkronize(c.db, q, k, c.ip, Number(m.id), "AKTARIM");
      const donemDegisti = await donemleriYaz(Number(m.id), p);
      if (Object.keys(d).length || donemDegisti) sonuc.guncellenen++; else sonuc.degismeyen++;
    }
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "firma", kayitId: firmaId, islem: "GÜNCELLE", olay: "ZIRVE_AKTARIMI", yeni: { zirveAktarimi: { baslangic, ...sonuc } }, ip: c.ip });
  });
  return sonuc;
}

async function aktarimUygula(c: Ctx, a: unknown[]): Promise<AktarimSonucu & { yedek: string }> {
  const [firmaId, baslangic, subelerH, personellerH] = dogrula(z.tuple([idT.nullable(), z.string().regex(/^\d{4}-\d{2}$/), z.array(subeSemasi).max(2000), z.array(personelSemasi).max(20_000)]), a);
  const k = c.kimlik!;
  if (firmaId !== null) firmaKapisi(k, firmaId);
  if (!DONEM.test(baslangic)) throw hata422(`Geçersiz başlangıç ayı: ${baslangic}`);
  const subeler = subelerH as unknown as AktarimSube[];
  const personeller = personellerH as unknown as AktarimPersonel[];
  const eksik = personeller.filter((p) => !p.ise_giris || !p.tc_kimlik_no);
  if (eksik.length) throw hata422(`${eksik.length} personelde işe giriş tarihi veya TC yok; aktarılamaz.`);
  const gecersiz = personeller.filter((p) => !tcGecerli(tcTemizle(p.tc_kimlik_no)));
  if (gecersiz.length) throw hata422(`${gecersiz.length} personelde TC kimlik no geçersiz; aktarılamaz (ör. ${gecersiz.slice(0, 3).map((p) => `${p.ad} ${p.soyad}`).join(", ")}).`);
  // Tüm firmalar: her satır önizlemede belirlenen / kullanıcının seçtiği firmayla gelmeli; firmasız satır yazılmaz (tahmin yok)
  const gruplar = new Map<number, AktarimPersonel[]>();
  if (firmaId === null) {
    const firmasiz = personeller.filter((p) => !Number.isSafeInteger((p as AktarimPersonel & { firmaId?: number | null }).firmaId));
    if (firmasiz.length) throw hata422(`${firmasiz.length} personelin firması belirlenmedi; önizlemede Firma sütunundan seçin.`);
    for (const p of personeller) {
      const f = Number((p as AktarimPersonel & { firmaId?: number }).firmaId);
      gruplar.set(f, [...(gruplar.get(f) ?? []), p]);
    }
    for (const f of gruplar.keys()) firmaKapisi(k, f);
  } else gruplar.set(firmaId, personeller);
  for (const f of gruplar.keys()) {
    if (!(await c.db.query("SELECT 1 FROM firma WHERE id = $1", [f])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  }

  // Geri dönüşü zor toplu yazma: önce şifreli yedek (ayarlıysa; alınamazsa işlem yapılmaz)
  let yedek = "Yedek ayarlı olmadığı için işlem öncesi yedek alınmadı";
  try { if ((await onayOncesiYedekAl(c.log)).durum === "alindi") yedek = "İşlem öncesi yedek alındı"; } catch (e) {
    const kod = (e as { yedekKodu?: number }).yedekKodu;
    throw new HttpHatasi(kod === 4 ? 409 : 503, kod === 4 ? "yedek-suruyor" : "yedek-alinamadi", (e as Error).message);
  }

  const toplam: AktarimSonucu = { eklenen: 0, guncellenen: 0, degismeyen: 0, subeEklenen: 0, donemEklenen: 0 };
  const dagilim: Array<{ firmaId: number } & AktarimSonucu> = [];
  for (const [f, liste] of gruplar) {
    const r = await aktarimFirmayaYaz(c, f, baslangic, subeler, liste);
    dagilim.push({ firmaId: f, ...r });
    toplam.eklenen += r.eklenen; toplam.guncellenen += r.guncellenen; toplam.degismeyen += r.degismeyen;
    toplam.subeEklenen += r.subeEklenen; toplam.donemEklenen = (toplam.donemEklenen ?? 0) + (r.donemEklenen ?? 0);
  }
  return { ...toplam, yedek, ...(firmaId === null ? { firmaDagilimi: dagilim } : {}) };
}



/* ---------------- zirve:puantajAktar (yazar) ---------------- */
/**
 * Zirve puantajını (prim günü, FM saatleri, ödemeler, avans/icra/BES kesintileri) programa yazar (packages/db/src/karsilastirma.ts
 * `zirvePuantajAktar` ile aynı kurallar). Aylar sırayla işlenir; kilitli aylar atlanır; her ay bir işlemdir (toplu yazma bir kişide
 * hesap hatasıyla düşerse kişi kişi denenir). Etkilenen her ay için dönem düzenleme kilidi şarttır (423, eksik aylar listelenir).
 * Zirve işveren istisnası fark uyarısı (`zirveIstisnaKurus`) yalnız masaüstü bordro ekranında vardır; sunucuda yok (AÇIK, küçük).
 */
async function puantajAktar(c: Ctx, a: unknown[]): Promise<PuantajAktarimSonucu & { yedek: string }> {
  const [firmaId, anahtar, donemlerH] = dogrula(z.tuple([idT, z.string(), z.array(z.string().regex(/^\d{4}-\d{2}$/)).max(60)]), a);
  const k = c.kimlik!;
  firmaKapisi(k, firmaId);
  for (const g of ["bordro.yaz", "alan.ucret.degistir"]) if (!izinVar(k, g)) throw new HttpHatasi(403, "izin-yok", `Bu aktarım için izniniz yok (${g})`, { izin: g });
  const veri = getir(k.kullaniciId, anahtar);
  if (!veri.puantajli) throw hata422("Excel'de prim günü / fazla mesai sütunları yok; puantaj aktarılamaz.");
  const donemler = [...new Set(donemlerH)].filter((d) => AY_DONEM.test(d)).sort();

  // Etkilenen (kilitli olmayan) her ay için kilit: eksikleri tek seferde bildir
  const eksikKilit: string[] = [];
  for (const donem of donemler) {
    const [yil, ay] = donem.split("-").map(Number) as [number, number];
    const kilitli = (await c.db.query("SELECT 1 FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.durum = 'KİLİTLİ'", [firmaId, yil, ay])).rowCount;
    if (kilitli) continue;
    const kilit = (await c.db.query("SELECT 1 FROM donem_kilidi WHERE firma_id=$1 AND yil=$2 AND ay=$3 AND kullanici_id=$4 AND bitis > now()", [firmaId, yil, ay, k.kullaniciId])).rowCount;
    if (!kilit) eksikKilit.push(`${String(ay).padStart(2, "0")}.${yil}`);
  }
  if (eksikKilit.length) throw new HttpHatasi(423, "donem-kilidi-yok", `Önce şu aylar için dönem düzenleme kilidini alın: ${eksikKilit.join(", ")}`, { firmaId, aylar: eksikKilit });

  let yedek = "Yedek ayarlı olmadığı için işlem öncesi yedek alınmadı";
  try { if ((await onayOncesiYedekAl(c.log)).durum === "alindi") yedek = "İşlem öncesi yedek alındı"; } catch (e) {
    const kod = (e as { yedekKodu?: number }).yedekKodu;
    throw new HttpHatasi(kod === 4 ? 409 : 503, kod === 4 ? "yedek-suruyor" : "yedek-alinamadi", (e as Error).message);
  }

  const tcler = await tcHaritasi(c.db, firmaId);
  const kartlarU = new Map((await c.db.query<{ id: number; ise_giris: string; ucret_kurus: number; ucret_sekli: "AYLIK" | "GÜNLÜK" }>(
    "SELECT id, to_char(ise_giris, 'YYYY-MM-DD') AS ise_giris, ucret_kurus::bigint AS ucret_kurus, ucret_sekli FROM personel WHERE firma_id = $1", [firmaId])).rows
    .map((r) => [Number(r.id), { ...r, id: Number(r.id), ucret_kurus: Number(r.ucret_kurus) }] as const));
  const gecmisler = new Map<number, Array<{ ise_giris: string; ucret_kurus: number | null; ucret_sekli: "AYLIK" | "GÜNLÜK" | null }>>();
  for (const g of (await c.db.query<{ personel_id: number; ise_giris: string; ucret_kurus: number | null; ucret_sekli: "AYLIK" | "GÜNLÜK" | null }>(
    `SELECT g.personel_id, to_char(g.ise_giris, 'YYYY-MM-DD') AS ise_giris, g.ucret_kurus::bigint AS ucret_kurus, g.ucret_sekli
       FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE p.firma_id = $1`, [firmaId])).rows) {
    const l = gecmisler.get(Number(g.personel_id)) ?? [];
    l.push({ ...g, ucret_kurus: g.ucret_kurus == null ? null : Number(g.ucret_kurus) });
    gecmisler.set(Number(g.personel_id), l);
  }
  const bazUcret = (id: number, s: BordroSatiri) => {
    if (s.istihdamId) return undefined;
    const kart = kartlarU.get(id);
    if (!kart) return undefined;
    if (s.iseGiris !== kart.ise_giris) {
      const g = gecmisler.get(id)?.find((x) => x.ise_giris === s.iseGiris);
      if (g) return { ucret_kurus: g.ucret_kurus ?? kart.ucret_kurus, ucret_sekli: g.ucret_sekli ?? kart.ucret_sekli };
    }
    return kart;
  };

  const sonuc: PuantajAktarimSonucu = { aylar: [], uyarilar: [] };
  const tanimsiz = new Set<string>();
  for (const donem of donemler) {
    const [yil, ay] = donem.split("-").map(Number) as [number, number];
    const b = await bordroGetir(c.db, firmaId, yil, ay);
    if (b.durum === "KİLİTLİ") { sonuc.aylar.push({ donem, aktarilan: 0, atlanan: 0, durum: "Kilitli; atlandı" }); continue; }
    const odemeT = await tanimlar<{ ad: string; net_mi: number | boolean }>(c.db, "odeme_tanimi", firmaId, donem);
    const kesintiT = await tanimlar<{ ad: string }>(c.db, "kesinti_tanimi", firmaId, donem);
    const satirlar = new Map<number, BordroSatiri[]>();
    for (const s of b.satirlar as unknown as BordroSatiri[]) satirlar.set(s.personelId, [...(satirlar.get(s.personelId) ?? []), s]);
    const kullanilan = new Set<BordroSatiri>();
    const kayitlar: Array<{ personelId: number; istihdamId: number | null; puantaj: PuantajGirdi }> = [];
    let atlanan = 0;
    for (const zk of veri.satirlar) {
      if (zk.donem !== donem || !zk.puantaj) continue;
      const ids = tcler.get(zk.tc);
      if (!ids) continue;
      const s = satirSec(ids.flatMap((id) => satirlar.get(id) ?? []), zk, kullanilan);
      if (!s) { atlanan++; continue; }
      const id = s.personelId;
      const odemeler: Record<string, number> = {};
      for (const [ad, t] of Object.entries(zk.puantaj.odemeler)) {
        const tanim = odemeT.get(ad);
        if (!tanim) { tanimsiz.add(`ödeme "${ad}"`); continue; }
        const netMi = tanim.net_mi === true || tanim.net_mi === 1;
        odemeler[ad] = !netMi && t.brut > 0 ? t.brut : t.net;
      }
      const kesintiler: Record<string, number> = {};
      for (const [ad, kt] of Object.entries(zk.puantaj.kesintiler)) {
        if (!kesintiT.has(ad)) tanimsiz.add(`kesinti "${ad}"`); else kesintiler[ad] = kt;
      }
      kayitlar.push({
        personelId: id, istihdamId: s.istihdamId,
        puantaj: {
          primGunu: zk.puantaj.primGunu, fm1Saat: zk.puantaj.fm1Saat, fm2Saat: zk.puantaj.fm2Saat, odemeler, kesintiler,
          primGunuElle: true, avansElle: true, besElle: true, icraElle: true, cikisElle: true,
          elleTekrar: [...b.tekrarKalemleri],
          ...(s.puantaj.istisnaGunu !== undefined ? { istisnaGunu: s.puantaj.istisnaGunu } : {}),
          ...ayaOzelUcret(zk.puantaj.ayUcreti, bazUcret(id, s)),
        },
      });
    }
    let hata = 0;
    const yaz = (l: typeof kayitlar) => islem(c.db, (q) => puantajYaz(q, k.kullaniciAdi, c.ip, firmaId, yil, ay, l, false));
    try { await yaz(kayitlar); } catch {
      // Toplu kayıt bir kişide hesap hatasıyla düştü: kişi kişi dene, hatalıyı atla
      for (const kk of kayitlar) {
        try { await yaz([kk]); } catch (e) {
          hata++;
          if (hata <= 5) sonuc.uyarilar.push(`${donem}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    sonuc.aylar.push({ donem, aktarilan: kayitlar.length - hata, atlanan: atlanan + hata, durum: hata ? `${hata} kişi hesaplanamadı` : "Aktarıldı" });
  }
  if (tanimsiz.size) sonuc.uyarilar.push(`Programda tanımı olmayan kalemler aktarılmadı: ${[...tanimsiz].join(", ")}`);
  await islem(c.db, (q) => denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "firma", kayitId: firmaId, islem: "GÜNCELLE", olay: "ZIRVE_PUANTAJ_AKTARIMI", yeni: { zirvePuantajAktarimi: { donemler, aylar: sonuc.aylar } }, ip: c.ip }));
  return { ...sonuc, yedek };
}


/** Tek firma için önizleme: o firmadaki kartlar, geçmişler ve şubelerle karşılaştırma (tek firma ve "Tüm firmalar" ortak kullanır). */
async function firmaOnizle(
  q: Ctx["db"], firmaId: number, o: ZirveOnizleme, lokasyonlar: Array<{ id: number; kod: string; ad: string }>,
  hariciMap: Map<string, { id: number; kod: string; ad: string }> | null,
): Promise<AktarimOnizleme> {
  // to_jsonb: tarih "YYYY-AA-GG" metni, BIGINT sayı olarak gelir (saat dilimi kaymaz)
  const mevcutlar = (await q.query<{ j: Record<string, unknown> }>(
    "SELECT to_jsonb(p) AS j FROM personel p WHERE firma_id = $1 AND tc_kimlik_no IS NOT NULL ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC", [firmaId])).rows
    .map((r) => sayiYap(satirCevir(r.j)));
  const gecmisler = new Map<number, Kayit[]>();
  for (const g of (await q.query<{ j: Record<string, unknown> }>(
    "SELECT to_jsonb(g) AS j FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE p.firma_id = $1", [firmaId])).rows) {
    const k = sayiYap(satirCevir(g.j));
    gecmisler.set(Number(k.personel_id), [...(gecmisler.get(Number(k.personel_id)) ?? []), k]);
  }
  const subeler = (await q.query<{ id: number; kod: string; ad: string; isveren_istisna_orani: string }>(
    "SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = $1", [firmaId])).rows.map((x) => ({ ...x, id: Number(x.id), isveren_istisna_orani: String(x.isveren_istisna_orani) }));
  return aktarimKarsilastirCekirdek(subeler, lokasyonlar, hariciMap, mevcutlar, gecmisler, o);
}

/**
 * Excel'de çıkış tarihi olmayan, ama aynı TC'nin başka bir firmada sonradan giriş yaptığı kişiler için çıkış önerir
 * (o girişten bir gün önce). Kimseye yazmaz; yalnız `onerilenCikis` ve uyarı ekler.
 */
async function cikisOnerileri(q: Ctx["db"], firmaId: number, kisiler: AktarimOnizleme["personeller"]): Promise<void> {
  const adaylar = kisiler.filter((p) => !p.isten_cikis && p.ise_giris);
  if (!adaylar.length) return;
  const r = (await q.query<{ tc: string; kod: string; giris: string }>(
    `SELECT tc_kimlik_no AS tc, f.kod, to_char(p.ise_giris,'YYYY-MM-DD') AS giris
       FROM personel p JOIN firma f ON f.id = p.firma_id
      WHERE p.firma_id <> $1 AND p.tc_kimlik_no = ANY($2::text[])`, [firmaId, adaylar.map((p) => p.tc_kimlik_no)])).rows;
  for (const p of adaylar) {
    const sonraki = r.filter((x) => x.tc === p.tc_kimlik_no && x.giris > p.ise_giris!).sort((a, b) => a.giris.localeCompare(b.giris))[0];
    if (!sonraki) continue;
    const d = new Date(`${sonraki.giris}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
    p.onerilenCikis = d.toISOString().slice(0, 10);
    p.onerilenCikisKaynagi = `${sonraki.kod} ${sonraki.giris}`;
    p.uyarilar = [...(p.uyarilar ?? []), `Çıkış tarihi yok; aynı kişi ${sonraki.kod} firmasında ${sonraki.giris} tarihinde girmiş. Onaylarsanız çıkış ${p.onerilenCikis} yazılır.`];
  }
}

export const zirveKanallari = {
  async dosyaOku(c: Ctx, a: unknown[], tur: "aktarim" | "karsilastirma"): Promise<ZirveExcelDosyaOzeti> {
    const [yol, sayfa, baslikSatiri] = dogrula(z.tuple([z.string(), z.string().nullish(), z.number().int().min(1).max(200).nullish()]), a);
    const r = await pythonOku<Omit<ZirveExcelDosyaOzeti, "anahtar" | "oneri">>(c, yol, "zirve.dosyaOku", { sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 });
    return { ...r, anahtar: `${yol}|${r.sayfa}|${r.baslikSatiri}`, oneri: zirveOtomatikEslestir(tur, r.basliklar) };
  },

  async oku(c: Ctx, a: unknown[]): Promise<ZirveDosyaOzeti> {
    const [yol, secenek] = dogrula(z.tuple([z.string(), secenekT]), a);
    const v = await pythonOku<ZirveKarsilastirmaVerisi>(c, yol, "zirve.karsilastirma", {
      sayfa: secenek?.sayfa ?? null, baslik_satiri: secenek?.baslikSatiri ?? 1, eslesme: secenek?.eslesme ?? null,
    });
    sakla(c.kimlik!.kullaniciId, yol, v);
    return {
      anahtar: yol, dosya: v.dosya ?? yol, donemler: v.donemler, alanlar: v.alanlar, puantajli: v.puantajli,
      satirSayisi: v.satirlar.length, kisiSayisi: new Set(v.satirlar.map((s) => s.tc)).size, uyarilar: v.uyarilar,
    };
  },

  /**
   * `firmaId` null = "Tüm firmalar": kullanıcının erişebildiği bütün firmalar tek havuzda karşılaştırılır; her Zirve satırı o ay açık kartı
   * olan firmanın bordro satırıyla eşleşir (şube kodu iki firmada da varsa ve tarih de ayıramıyorsa tahmin edilmez, "yalnız Zirve" kalır).
   * Tek firma seçiliyken o ay başka firmada çalışan kişiler için neden olarak o firma yazılır.
   */
  async karsilastir(c: Ctx, a: unknown[]): Promise<KarsilastirmaSonucu> {
    const [firmaId, anahtar, sec] = dogrula(z.tuple([idT.nullable(), z.string(), z.object({
      bas: z.string().regex(/^\d{4}-\d{2}$/), son: z.string().regex(/^\d{4}-\d{2}$/), toleransKurus: z.number().min(0).max(1_000_000),
    })]), a);
    const k = c.kimlik!;
    if (firmaId !== null) firmaKapisi(k, firmaId);
    const veri = getir(k.kullaniciId, anahtar);
    const donemler = (() => { try { return aylar(veri, sec.bas, sec.son); } catch (e) { throw hata422((e as Error).message); } })();
    const kapsam: number | number[] | null = firmaId !== null ? firmaId : k.tumFirmalar ? null : [...k.firmalar];
    const firmalar: number[] = firmaId !== null ? [firmaId]
      : (await c.db.query<{ id: number }>("SELECT id FROM firma ORDER BY id")).rows.map((r) => Number(r.id)).filter((id) => firmaErisimi(k, id));
    const bordrolar = new Map<string, { satirlar: Awaited<ReturnType<typeof bordroGetir>>["satirlar"] }>();
    for (const donem of donemler) {
      const [yil, ay] = donem.split("-").map(Number) as [number, number];
      const satirlar: Awaited<ReturnType<typeof bordroGetir>>["satirlar"] = [];
      for (const f of firmalar) satirlar.push(...(await bordroGetir(c.db, f, yil, ay)).satirlar);
      bordrolar.set(donem, { satirlar });
    }
    const s: KarsilastirmaSecenekleri = sec;
    const tcler = await tcHaritasi(c.db, kapsam);
    let diger: DigerFirmaBilgisi | undefined;
    if (firmaId !== null) {
      // Seçili firmadan başka (erişilen) firmalardaki aynı TC'li kartlar ve o dönemlerde bordro satırı var mı
      const digerKartlar = new Map<string, KarsilastirmaKarti[]>();
      const hepsi = await kartlar(c.db, k.tumFirmalar ? null : [...k.firmalar]);
      const tcIdler = await tcHaritasi(c.db, k.tumFirmalar ? null : [...k.firmalar]);
      for (const [tc, idler] of tcIdler) {
        if (!tcler.has(tc)) continue;
        const ds = idler.map((id) => hepsi.get(id)!).filter((x) => x && x.firmaId !== firmaId);
        if (ds.length) digerKartlar.set(tc, ds);
      }
      // Taslak aylarda bordro açık karttan canlı hesaplanır (satır vardır). Yalnız kilitli bir ayda kişinin kayıtlı satırı yoksa "bordrosu yok" denir.
      const bordroVar = new Set<string>();
      const kilitli = new Set<string>();
      const kayitli = new Set<string>();
      const idler = [...digerKartlar.values()].flat();
      if (idler.length && donemler.length) {
        const sayi = donemler.map((x) => Number(x.replace("-", "")));
        for (const x of (await c.db.query<{ firma_id: number; yil: number; ay: number }>(
          `SELECT DISTINCT s.firma_id, d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE d.durum = 'KİLİTLİ' AND (d.yil * 100 + d.ay) = ANY($1::int[])`, [sayi])).rows) {
          kilitli.add(`${x.firma_id}|${x.yil}-${String(x.ay).padStart(2, "0")}`);
        }
        for (const x of (await c.db.query<{ personel_id: number; yil: number; ay: number }>(
          `SELECT DISTINCT b.personel_id, d.yil, d.ay FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
            WHERE b.personel_id = ANY($1::bigint[]) AND (d.yil * 100 + d.ay) = ANY($2::int[])`, [idler.map((i) => i.id), sayi])).rows) {
          kayitli.add(`${x.yil}-${String(x.ay).padStart(2, "0")}|${x.personel_id}`);
        }
        for (const kart of idler) for (const donem of donemler) {
          if (!kilitli.has(`${kart.firmaId}|${donem}`) || kayitli.has(`${donem}|${kart.id}`)) bordroVar.add(`${donem}|${kart.id}`);
        }
      }
      diger = { kartlar: digerKartlar, bordroVar };
    }
    return zirveKarsilastirCekirdek(tcler, await kartlar(c.db, kapsam),
      bordrolar as unknown as Parameters<typeof zirveKarsilastirCekirdek>[2], veri, s, diger);
  },

  /**
   * `firmaId` null = "Tüm firmalar": her satırın firması şube eşlemesinden ya da o ay açık karttan KESİN bulunursa kullanılır;
   * bulunamazsa satır firmasız ve seçenekli döner (kullanıcı seçer, `firmaAtama` ile yeniden istenir). Satırlar firmalarına göre ayrı
   * ayrı karşılaştırılır; `firmaOzeti` firma başına kaç kişinin yazılacağını verir.
   */
  async aktarimOnizle(c: Ctx, a: unknown[]): Promise<AktarimOnizleme> {
    const [firmaId, yol, baslangic, secenek] = dogrula(z.tuple([idT.nullable(), z.string(), z.string().regex(/^\d{4}-\d{2}$/).nullish(), secenekT]), a);
    const k = c.kimlik!;
    if (firmaId !== null) firmaKapisi(k, firmaId);
    const o = await pythonOku<ZirveOnizleme>(c, yol, "zirve.onizle", {
      baslangic: baslangic ?? null, sayfa: secenek?.sayfa ?? null, baslik_satiri: secenek?.baslikSatiri ?? 1, eslesme: secenek?.eslesme ?? null,
    });
    const q = c.db;
    const lokasyonlar = (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY id")).rows.map((l) => ({ ...l, id: Number(l.id) }));
    let hariciMap: Map<string, { id: number; kod: string; ad: string }> | null = null;
    if (secenek?.lokasyonKaynakId) {
      const { sade } = await import("@bordro/db/ice-alanlar");
      hariciMap = new Map();
      for (const r of (await q.query<{ id: number; kod: string; ad: string; harici_ad: string }>(
        `SELECT l.id, l.kod, l.ad, e.harici_ad FROM lokasyon_eslesme e JOIN lokasyon l ON l.id = e.lokasyon_id WHERE e.kaynak_id = $1 ORDER BY e.id`,
        [secenek.lokasyonKaynakId])).rows) {
        for (const k2 of hariciAdlar(r.harici_ad).map(sade)) if (k2 && !hariciMap.has(k2)) hariciMap.set(k2, { id: Number(r.id), kod: r.kod, ad: r.ad });
      }
    }
    if (firmaId !== null) {
      const sonuc = await firmaOnizle(q, firmaId, o, lokasyonlar, hariciMap);
      await cikisOnerileri(q, firmaId, sonuc.personeller);
      return sonuc;
    }

    // ---- Tüm firmalar
    const firmalar = (await q.query<{ id: number; kod: string }>("SELECT id, kod FROM firma ORDER BY id")).rows
      .map((f) => ({ id: Number(f.id), kod: f.kod })).filter((f) => firmaErisimi(k, f.id));
    const subeler = (await q.query<{ id: number; firma_id: number; kod: string; ad: string; isveren_istisna_orani: string }>(
      "SELECT id, firma_id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = ANY($1::bigint[])", [firmalar.map((f) => f.id)])).rows
      .map((x) => ({ ...x, id: Number(x.id), firma_id: Number(x.firma_id), isveren_istisna_orani: String(x.isveren_istisna_orani) }));
    const adaylar: FirmaAdayi[] = firmalar.map((f) => ({ ...f, subeler: subeler.filter((x) => x.firma_id === f.id) }));
    const tcler = [...new Set(o.personeller.map((p) => p.tc_kimlik_no))];
    const kartlarTc = new Map<string, KartOzeti[]>();
    for (const r of (await q.query<{ tc: string; firma_id: number; ise_giris: string; isten_cikis: string | null }>(
      `SELECT tc_kimlik_no AS tc, firma_id, ${t("ise_giris")} AS ise_giris, ${t("isten_cikis")} AS isten_cikis FROM personel
        WHERE tc_kimlik_no = ANY($1::text[]) AND firma_id = ANY($2::bigint[])`, [tcler, firmalar.map((f) => f.id)])).rows) {
      kartlarTc.set(r.tc, [...(kartlarTc.get(r.tc) ?? []), { firmaId: Number(r.firma_id), ise_giris: r.ise_giris, isten_cikis: r.isten_cikis }]);
    }
    const grup = new Map<number, ZirveOnizleme["personeller"]>();
    const kararlar = new Map<ZirveOnizleme["personeller"][number], ReturnType<typeof aktarimFirmasiBul>>();
    const belirsizler: AktarimKisi[] = [];
    for (const p of o.personeller) {
      const karar = aktarimFirmasiBul(p, adaylar, kartlarTc.get(p.tc_kimlik_no) ?? [], secenek?.firmaAtama?.[`${p.tc_kimlik_no}|${p.sube_kod}`]);
      if (karar.firmaId === null) {
        belirsizler.push({
          ...p, durum: "YENİ", personelId: null, farklar: [], firmaId: null, firmaKod: null, firmaSecenekleri: karar.secenekler,
          uyarilar: [...p.uyarilar, `Firma belirlenemedi (şube ${p.sube_kod}); Firma sütunundan seçin: ${karar.secenekler.map((x) => x.kod).join(", ")}. Seçilene kadar yazılmaz.`],
        });
        continue;
      }
      kararlar.set(p, karar);
      grup.set(karar.firmaId, [...(grup.get(karar.firmaId) ?? []), p]);
    }
    const personeller: AktarimKisi[] = [];
    const subeListe: AktarimOnizleme["subeler"] = [];
    const ozet: AktarimFirmaOzeti[] = [];
    for (const f of firmalar) {
      const alt = grup.get(f.id);
      if (!alt?.length) continue;
      const kodlar = new Set(alt.flatMap((p) => [p.sube_kod, ...(p.onceki_donemler ?? []).flatMap((d) => (d.sube_kod !== undefined ? [d.sube_kod] : []))]));
      const oF: ZirveOnizleme = { ...o, personeller: alt, subeler: o.subeler.filter((x) => kodlar.has(x.kod)) };
      const r = await firmaOnizle(q, f.id, oF, lokasyonlar, hariciMap);
      await cikisOnerileri(q, f.id, r.personeller);
      for (const p of r.personeller) personeller.push({ ...p, firmaId: f.id, firmaKod: f.kod, firmaKaynagi: kararlar.get(alt[r.personeller.indexOf(p)]!)?.kaynak ?? null });
      for (const x of r.subeler) subeListe.push({ ...x, firmaId: f.id } as AktarimOnizleme["subeler"][number]);
      ozet.push({ firmaId: f.id, firmaKod: f.kod, kisi: r.personeller.length,
        yeni: r.personeller.filter((p) => p.durum === "YENİ").length, guncelle: r.personeller.filter((p) => p.durum === "GÜNCELLE").length, ayni: r.personeller.filter((p) => p.durum === "AYNI").length });
    }
    if (belirsizler.length) ozet.push({ firmaId: null, firmaKod: "Firma seçilmedi", kisi: belirsizler.length, yeni: 0, guncelle: 0, ayni: 0 });
    return { ...o, subeler: subeListe, personeller: [...personeller, ...belirsizler], firmaOzeti: ozet };
  },

  async eslesmeler(c: Ctx): Promise<ZirveSablon[]> { return sablonOku(c.db); },
  async eslesmeKaydet(c: Ctx, a: unknown[]): Promise<void> {
    const [s] = dogrula(z.tuple([sablonT]), a);
    const ad = s.ad.trim();
    if (!ad) throw hata422("Eşleştirme adı boş olamaz");
    await islem(c.db, async (q) => { await sablonYaz(q, [...(await sablonOku(q)).filter((x) => !(x.tur === s.tur && x.ad === ad)), { ...s, ad }]); });
  },
  async eslesmeSil(c: Ctx, a: unknown[]): Promise<void> {
    const [tur, ad] = dogrula(z.tuple([z.enum(["aktarim", "karsilastirma"]), z.string().max(100)]), a);
    await islem(c.db, async (q) => { await sablonYaz(q, (await sablonOku(q)).filter((x) => !(x.tur === tur && x.ad === ad))); });
  },

  aktarimUygula,
  puantajAktar,

  yazmaYok(): never {
    throw new HttpHatasi(501, "sunucuda-yok", "Bu yazma işlemi sunucu sürümüne henüz taşınmadı (AÇIK). Masaüstü uygulamasını kullanın.");
  },
};
