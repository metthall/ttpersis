/**
 * Aylık Bordro — PostgreSQL uygulaması. Hesabı yalnız motor yapar (`cekirdek.ts` → `@bordro/motor`).
 * Her yazma tek işlemde: satır + denetim izi (eski/yeni); satır sürümü (surum) uyuşmazlığında 409.
 * Satıra motor sürümü ve parametre özeti yazılır (aynı girdi, aynı sonuç: yeniden üretilebilirlik).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import type { IzinSatiri } from "@bordro/db/izin";
import { aydakiDonemler, ayAraligi, bosPuantaj, firmaBesKapsamindaMi, iki, maliyetiTazele, puantajDogrula, tanimlariBirlestir, tekrarAnahtarlari, type CikisTutarlari, type DonemCikisi, type OtomatikBesKapsam } from "@bordro/db/bordro-saf";
import { bordroKodu, siraAta } from "@bordro/db/bordro-kodu";
import { CIKISLAR_PG } from "@bordro/db/tazminat-saf";
import { sgkAnahtari } from "@bordro/db/sgk-devir";
import { kurusa, kurustan } from "@bordro/db/para";
import type { BordroDonemi, BordroSatiri, DonemDurumu, PuantajGirdi, PuantajKaydi, SgkBakiye, SgkDevirOzeti } from "@bordro/db/tipler";
import type { BordroKilitHedefi } from "@bordro/db/tipler";
import { D, parametre, r2, type BordroSonuc, type IcraDosyasi } from "@bordro/motor";
import { denetimYaz, denetimYazCoklu, type DenetimKaydi } from "../denetim.js";
import { odemeKilitKontrol } from "./odeme.js";
import { HttpHatasi } from "../kimlik.js";
import { kesinTazminatImzalari, kesinTazminatKaynakKontrol } from './tazminat-kaynak.js';
import {
  ayIciOnceki, bosGirdi, satirAnahtari, satirHesapla, type AyIciOnceki, type Baglam, type KayitliGirdi, type KesintiTanim, type OdemeTanim, type OncekiSatir, type PersonelSatiri,
} from "./cekirdek.js";

export const MOTOR_SURUMU: string = (() => {
  try { return String(JSON.parse(readFileSync(new URL("../../../../packages/motor/package.json", import.meta.url), "utf8")).version); } catch { return "?"; }
})();

/** Yılın/ayın motor parametrelerinin özeti: aynı özet = aynı parametre seti. */
export function parametreOzeti(yil: number, ay: number): string {
  return createHash("sha256").update(JSON.stringify(parametre(yil, ay))).digest("hex").slice(0, 16);
}

export type SatirCikti = BordroSatiri & { kayitSurum: number | null };
export interface BordroCikti extends Omit<BordroDonemi, "satirlar"> { satirlar: SatirCikti[]; motorSurumu: string; parametreOzeti: string }

/** boolean → 0/1 (SQLite satır biçimi; çekirdek aynı kuralları kullanır) */
const sayisal = <T>(r: Record<string, unknown>): T =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "boolean" ? Number(v) : v])) as T;

export async function tanimlar<T extends { ad: string }>(q: Sorgulayici, tablo: "odeme_tanimi" | "kesinti_tanimi", firmaId: number, donem: string): Promise<Map<string, T>> {
  const satirlar = (await q.query(
    `SELECT * FROM ${tablo} WHERE (firma_id IS NULL OR firma_id = $1) AND baslangic <= $2 ORDER BY (firma_id IS NOT NULL), baslangic`, [firmaId, donem])).rows.map((r) => sayisal<T>(r));
  const sistemAdlari = new Set((await q.query<{ ad: string }>(`SELECT DISTINCT ad FROM ${tablo} WHERE firma_id IS NULL`)).rows.map((x) => x.ad));
  const zaten = new Set(satirlar.map((s) => s.ad));
  const erkenler = [...sistemAdlari].some((ad) => !zaten.has(ad))
    ? (await q.query(`SELECT * FROM ${tablo} WHERE firma_id IS NULL OR firma_id = $1 ORDER BY baslangic ASC, (firma_id IS NOT NULL) ASC`, [firmaId])).rows.map((r) => sayisal<T & { baslangic: string }>(r))
    : [];
  return tanimlariBirlestir(satirlar, sistemAdlari, erkenler);
}

/** Kaydedilmemiş çıkışın bordroya etkisi (önizleme): kişinin satırı bu değerlerle hesaplanır, hiçbir şey yazılmaz. */
export interface CikisDenemesi {
  personelId: number; cikisTarihi: string; cikisNedeni: string; kayit: CikisTutarlari; puantaj: (p: PuantajGirdi) => PuantajGirdi;
  yalnizTazminat?: boolean;
}

async function baglamKur(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<Baglam> {
  const donem = `${yil}-${iki(ay)}`;
  const { bas, son } = ayAraligi(yil, ay);
  const [odeme, kesinti, subeler, lokasyonlar, onceki, kisiler, izin, avans, icraSatirlari, icraKesilen, sgkSatirlari, cikisSatirlari, ciftFirma, firmaBes, firmaSigortali] = await Promise.all([
    tanimlar<OdemeTanim>(q, "odeme_tanimi", firmaId, donem),
    tanimlar<KesintiTanim>(q, "kesinti_tanimi", firmaId, donem),
    q.query<{ id: number; kod: string; ad: string; isveren_istisna_orani: string }>("SELECT id, kod, ad, isveren_istisna_orani FROM sube WHERE firma_id = $1", [firmaId]),
    q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon"),
    q.query<OncekiSatir>(
      `SELECT b.id, b.personel_id, d.ay, d.durum, b.devir_sonra_kurus AS devir, b.au_devir_sonra_kurus AS au,
              (b.girdi->'puantaj'->>'primGunu')::int AS gun, b.girdi->'puantaj' AS puantaj, d.yil
         FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
         LEFT JOIN istihdam_gecmisi ig ON ig.id = b.istihdam_id
        WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay < $3 AND d.puantaj_no = 1
        ORDER BY d.ay DESC, (b.istihdam_id IS NULL) DESC, ig.ise_giris DESC NULLS LAST, b.id DESC`, [firmaId, yil, ay]),
    q.query<{ id: number; kisi_id: number | null; isten_cikis: string | null }>("SELECT id, kisi_id, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis FROM personel WHERE firma_id = $1", [firmaId]),
    q.query<IzinSatiri>(
      `SELECT i.id, i.personel_id, i.tur, to_char(i.baslangic,'YYYY-MM-DD') AS baslangic, to_char(i.bitis,'YYYY-MM-DD') AS bitis, i.gun::float8 AS gun
         FROM personel_izni i JOIN personel p ON p.id = i.personel_id
        WHERE p.firma_id = $1 AND i.baslangic <= $3::date AND i.bitis >= $2::date ORDER BY i.baslangic`, [firmaId, bas, son]),
    q.query<{ personel_id: number; t: string }>(
      `SELECT a.personel_id, sum(a.tutar_kurus)::text AS t FROM avans a JOIN personel p ON p.id = a.personel_id
        WHERE p.firma_id = $1 AND a.kesinti_donemi = $2 GROUP BY a.personel_id`, [firmaId, donem]),
    q.query<{ id: number; personel_id: number; tur: "HACİZ" | "NAFAKA"; sira: number; toplam_borc_kurus: string | null; oran: string; aylik_tutar_kurus: string | null }>(
      `SELECT d.id, d.personel_id, d.tur, d.sira, d.toplam_borc_kurus, d.oran, d.aylik_tutar_kurus FROM icra_dosyasi d JOIN personel p ON p.id = d.personel_id
        WHERE p.firma_id = $1 AND d.aktif AND d.baslangic <= $2 AND (d.bitis IS NULL OR d.bitis >= $2) ORDER BY d.sira, d.id`, [firmaId, donem]),
    // Kalan borç: bordrodaki otomatik kesintiler + bordro dışı girilenler (v_icra_kesinti); yalnız bu aydan önceki aylar
    q.query<{ personel_id: number; dosya: string; t: string }>(
      `SELECT v.personel_id, v.dosya_id::text AS dosya, sum(v.tutar_kurus)::text AS t
         FROM v_icra_kesinti v JOIN personel p ON p.id = v.personel_id
        WHERE p.firma_id = $1 AND v.donem < $2 GROUP BY v.personel_id, v.dosya_id`, [firmaId, donem]),
    // SGK tavan aşımı devri açılışı: son iki aydaki son satır (sgk-devir.ts sgkAcilislari ile aynı sıra)
    q.query<{ personel_id: number; sube_id: number; kisi_id: number | null; sgk_devir: SgkDevirOzeti | null; durum: string }>(
      `SELECT b.personel_id, p.sube_id, p.kisi_id, b.sgk_devir, d.durum
         FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN bordro_satiri b ON b.donem_id = d.id JOIN personel p ON p.id = b.personel_id
        WHERE s.firma_id = $1 AND d.puantaj_no = 1 AND d.yil * 12 + d.ay BETWEEN $2 - 2 AND $2 - 1
        ORDER BY d.yil DESC, d.ay DESC, ((b.sgk_devir->>'sonSatir')::boolean) DESC NULLS LAST, p.ise_giris DESC, (b.istihdam_id IS NULL) DESC, b.id DESC`,
      [firmaId, yil * 12 + ay]),
    q.query<DonemCikisi & { personel_id: number }>(
      `SELECT c.personel_id, c.istihdam_id, to_char(c.cikis_tarihi,'YYYY-MM-DD') AS cikis_tarihi, c.ihbar_kurus, c.izin_kurus, c.izin_tanimi, c.ihbar_bordroya_yaz FROM ${CIKISLAR_PG} c JOIN personel p ON p.id = c.personel_id
        WHERE p.firma_id = $1 AND to_char(c.cikis_tarihi,'YYYY-MM') = $2`, [firmaId, donem]),
    // Aynı kişinin başka bir firmadaki kartı bu ayda bu kartla tarih olarak çakışıyor (eski firmada çıkış girilmemiş olabilir)
    q.query<{ n: number }>(
      `SELECT count(DISTINCT p.kisi_id)::int AS n FROM personel p JOIN personel o ON o.kisi_id = p.kisi_id AND o.firma_id <> p.firma_id
        WHERE p.firma_id = $1 AND p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date)
          AND o.ise_giris <= $3::date AND (o.isten_cikis IS NULL OR o.isten_cikis >= $2::date)
          AND o.ise_giris <= coalesce(p.isten_cikis, 'infinity'::date) AND p.ise_giris <= coalesce(o.isten_cikis, 'infinity'::date)`, [firmaId, bas, son]),
    q.query<{ kod: string; kisa_kod: string | null; otomatik_bes: OtomatikBesKapsam }>("SELECT kod, kisa_kod, otomatik_bes FROM firma WHERE id = $1", [firmaId]),
    // 4632 s. K. ek m.2: tüm SGK şubelerinde o ayki tekil sigortalı çalışan sayısı (SGK dışı YÖNETİM hariç)
    q.query<{ n: number }>(
      `SELECT count(DISTINCT COALESCE('k:' || p.kisi_id::text, 'p:' || p.id::text))::int AS n
         FROM personel p
        WHERE p.firma_id = $1 AND p.grup <> 'YÖNETİM'
          AND (
            (p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date))
            OR EXISTS (
              SELECT 1 FROM istihdam_gecmisi g
               WHERE g.personel_id = p.id AND g.ise_giris <= $3::date AND g.isten_cikis >= $2::date
            )
          )`, [firmaId, bas, son]),
  ]);
  const cikislar = new Map<number, DonemCikisi[]>();
  for (const k of cikisSatirlari.rows) {
    const pid = Number(k.personel_id);
    cikislar.set(pid, [...(cikislar.get(pid) ?? []), k]);
  }
  const sgkAcilis = new Map<string, { gelen: SgkBakiye[]; taslak: boolean }>();
  for (const r of sgkSatirlari.rows) {
    const anahtar = sgkAnahtari(r.kisi_id == null ? null : Number(r.kisi_id), Number(r.personel_id), Number(r.sube_id));
    if (sgkAcilis.has(anahtar)) continue;
    sgkAcilis.set(anahtar, { gelen: (r.sgk_devir?.kalan ?? []).filter((k) => k.yil * 12 + k.ay >= yil * 12 + ay - 2), taslak: r.durum === "TASLAK" });
  }
  const kesilen = new Map(icraKesilen.rows.map((r) => [`${r.personel_id}:${r.dosya}`, Number(r.t)]));
  const icra = new Map<number, IcraDosyasi[]>();
  for (const d of icraSatirlari.rows) {
    const pid = Number(d.personel_id);
    let kalan: number | null = null;
    if (d.toplam_borc_kurus != null) kalan = Math.max(0, Number(d.toplam_borc_kurus) - (kesilen.get(`${pid}:${d.id}`) ?? 0));
    const k: IcraDosyasi = {
      anahtar: String(d.id), tur: d.tur, sira: Number(d.sira), oran: d.oran,
      aylikTutar: d.aylik_tutar_kurus == null ? null : kurustan(Number(d.aylik_tutar_kurus)),
      kalan: kalan == null ? null : kurustan(kalan),
    };
    icra.set(pid, [...(icra.get(pid) ?? []), k]);
  }
  const izinler = new Map<number, IzinSatiri[]>();
  for (const i of izin.rows) { const k = Number(i.personel_id); izinler.set(k, [...(izinler.get(k) ?? []), { ...i, id: Number(i.id), personel_id: k }]); }
  const ciftKisi = Number(ciftFirma.rows[0]?.n ?? 0);
  const firmaRow = firmaBes.rows[0];
  const firmaKod = firmaRow?.kisa_kod?.trim() || (firmaRow?.kod ?? "").trim().slice(0, 4);
  const firmaBesKapsam: OtomatikBesKapsam = firmaRow?.otomatik_bes ?? "OTOMATIK";
  const firmaSigortaliSayisi = Number(firmaSigortali.rows[0]?.n ?? 0);
  const b: Baglam = {
    firmaKod,
    yil, ay, odemeTanimlari: odeme, kesintiTanimlari: kesinti,
    subeler: new Map(subeler.rows.map((s) => [s.id, s])),
    lokasyonlar: new Map(lokasyonlar.rows.map((l) => [l.id, l.ad])),
    uyarilar: new Set(), onceki: onceki.rows, izinler, icra, sgkAcilis, cikislar,
    avanslar: new Map(avans.rows.map((a) => [Number(a.personel_id), Number(a.t)])),
    kisiler: new Map(kisiler.rows.map((k) => [k.id, { kisi_id: k.kisi_id, isten_cikis: k.isten_cikis }])),
    firmaBesKapsam,
    firmaSigortaliSayisi,
    firmaBesAktif: firmaBesKapsamindaMi(firmaBesKapsam, firmaSigortaliSayisi),
  };
  if (ciftKisi) b.uyarilar.add(`${ciftKisi} kişinin bu ayda başka bir firmada da tarih olarak çakışan kartı var (eski firmada çıkış tarihi girilmemiş olabilir). Veri kontrolü > "iki farklı firmada birden açık kart" ve Personel kartı > Sicil ve iş bölümünü kontrol edin.`);
  return b;
}

interface GecmisSatiri {
  id: number; personel_id: number; ise_giris: string; isten_cikis: string; cikis_nedeni: string | null; sube_id: number | null; grup: string | null;
  ucret_kurus: number | null; ucret_sekli: "AYLIK" | "GÜNLÜK" | null; ise_giris_devir_kurus: number | null; ise_giris_au_devir_kurus: number | null;
}

/** Ayda çalışan (ya da kaydı olan) personel; o aya düşen her istihdam dönemi için bir satır (bordro.ts personeller ile aynı kural). */
async function personeller(q: Sorgulayici, firmaId: number, yil: number, ay: number, dahil: number[]): Promise<PersonelSatiri[]> {
  const { bas, son } = ayAraligi(yil, ay);
  const liste = (await q.query(
    `SELECT * FROM personel p WHERE firma_id = $1 AND ((ise_giris <= $3::date AND (isten_cikis IS NULL OR isten_cikis >= $2::date))
       OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= $3::date AND g.isten_cikis >= $2::date) OR id = ANY($4::bigint[]))
      ORDER BY ad COLLATE "tr-TR-x-icu", soyad COLLATE "tr-TR-x-icu", ise_giris, id`, [firmaId, bas, son, [...new Set(dahil)]])).rows.map((x) => sayisal<PersonelSatiri>(x));
  const gecmis = new Map<number, GecmisSatiri[]>();
  for (const g of (await q.query<GecmisSatiri>(
    `SELECT g.id, g.personel_id, to_char(g.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(g.isten_cikis,'YYYY-MM-DD') AS isten_cikis, g.cikis_nedeni, g.sube_id, g.grup,
            g.ucret_kurus, g.ucret_sekli, g.ise_giris_devir_kurus, g.ise_giris_au_devir_kurus
       FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE p.firma_id = $1 ORDER BY g.ise_giris`, [firmaId])).rows) {
    const pid = Number(g.personel_id);
    gecmis.set(pid, [...(gecmis.get(pid) ?? []), g]);
  }
  const sonuc: PersonelSatiri[] = [];
  for (const p of liste) {
    const donemler = aydakiDonemler(p, gecmis.get(p.id), bas, son);
    if (!donemler.length) { sonuc.push({ ...p, istihdam_id: null, ay_ici_onceki: false }); continue; }
    donemler.forEach((d, i) => {
      const r: PersonelSatiri = { ...p, kart_sube_id: p.sube_id, ise_giris: d.ise_giris, isten_cikis: d.isten_cikis, cikis_nedeni: d.cikis_nedeni, istihdam_id: null, ay_ici_onceki: i > 0 };
      if (d !== p) {
        const g = d as GecmisSatiri;
        if (i < donemler.length - 1) r.istihdam_id = Number(g.id);
        if (g.sube_id != null) r.sube_id = Number(g.sube_id);
        if (g.grup) r.grup = g.grup;
        if (g.ucret_kurus != null) r.ucret_kurus = Number(g.ucret_kurus);
        if (g.ucret_sekli) r.ucret_sekli = g.ucret_sekli;
        r.ise_giris_devir_kurus = g.ise_giris_devir_kurus == null ? 0 : Number(g.ise_giris_devir_kurus);
        r.ise_giris_au_devir_kurus = g.ise_giris_au_devir_kurus == null ? 0 : Number(g.ise_giris_au_devir_kurus);
      }
      sonuc.push(r);
    });
  }
  // Aynı kişinin dönemleri ardışık hesaplanır
  const gruplar = new Map<string, PersonelSatiri[]>();
  for (const p of sonuc) {
    const key = sgkAnahtari(p.kisi_id, p.id, p.kart_sube_id ?? p.sube_id);
    gruplar.set(key, [...(gruplar.get(key) ?? []), p]);
  }
  return [...gruplar.values()].flatMap((grup) => {
    grup.sort((a, b) => a.ise_giris.localeCompare(b.ise_giris) || a.id - b.id);
    for (let i = 0; i < grup.length - 1; i++) grup[i]!.sgk_ara_satir = true;
    return grup;
  });
}

interface DonemSatiri { id: number; sube_id: number; durum: DonemDurumu; kilit_zamani: Date | null }
const donemler = async (q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<DonemSatiri[]> =>
  (await q.query<DonemSatiri>(
    `SELECT d.id, d.sube_id, d.durum, d.kilit_zamani FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
      WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [firmaId, yil, ay])).rows;

interface KayitliSatir { id: number; donem_id: number; personel_id: number; istihdam_id: number | null; girdi: KayitliGirdi; sonuc: Record<string, unknown>; surum: number; sgk_devir: SgkDevirOzeti | null }
async function kayitliSatirlar(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<Map<string, KayitliSatir>> {
  const r = await q.query<KayitliSatir>(
    `SELECT b.id, b.donem_id, b.personel_id, b.istihdam_id, b.girdi, b.sonuc, b.surum, b.sgk_devir FROM bordro_satiri b
       JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
      WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [firmaId, yil, ay]);
  return new Map(r.rows.map((x) => [satirAnahtari(Number(x.personel_id), x.istihdam_id == null ? null : Number(x.istihdam_id)), x]));
}

const kayitliPuantaj = (p: PersonelSatiri, k: KayitliSatir | undefined, yil: number, ay: number): PuantajGirdi => (k ? k.girdi.puantaj : bosGirdi(p, yil, ay));
const zamanMetni = (d: Date | null): string | null => (d ? d.toISOString() : null);

/**
 * Firma-ay bordrosu (yazmaz). `kisi` verilirse yalnız o personelin (ve aynı Kişi Kartına bağlı kayıtlarının, çünkü
 * ay içi devir onlardan gelir) satırları hesaplanır; satırlar tam listedekiyle aynıdır, uyarılar yalnız bu satırlara aittir.
 */
export async function bordroGetir(q: Sorgulayici, firmaId: number, yil: number, ay: number, kisi?: number, deneme?: CikisDenemesi): Promise<BordroCikti> {
  const b = await baglamKur(q, firmaId, yil, ay);
  let denemeIstihdamId:number|null=null;
  if (deneme) {
    const eski=b.cikislar.get(deneme.personelId)??[];
    const mevcut=(deneme.yalnizTazminat?eski.find(x=>x.cikis_tarihi===deneme.cikisTarihi):undefined)??eski.find(x=>x.istihdam_id==null);
    denemeIstihdamId=mevcut?.istihdam_id==null?null:Number(mevcut.istihdam_id);
    const kayit=deneme.yalnizTazminat&&mevcut?{...mevcut,ihbar_kurus:deneme.kayit.ihbar_kurus,ihbar_bordroya_yaz:false}:deneme.kayit;
    b.cikislar.set(deneme.personelId,[{...kayit,istihdam_id:denemeIstihdamId,cikis_tarihi:deneme.cikisTarihi},...eski.filter(x=>x.istihdam_id!==denemeIstihdamId)]);
  }
  const dl = await donemler(q, firmaId, yil, ay);
  const kilitli = dl.some((d) => d.durum === "KİLİTLİ");
  const kayitli = await kayitliSatirlar(q, firmaId, yil, ay);
  const kisiKilitli = new Set(await kisiKilitleri(q, firmaId, yil, ay));
  let ps = await personeller(q, firmaId, yil, ay, [...[...kayitli.values()].map((k) => k.personel_id), ...(deneme ? [deneme.personelId] : [])]);
  if (kisi !== undefined) {
    const kisiId = b.kisiler.get(kisi)?.kisi_id ?? null;
    const ilgili = (id: number): boolean => id === kisi || (kisiId !== null && b.kisiler.get(id)?.kisi_id === kisiId);
    ps = ps.filter((p) => ilgili(p.id));
    for (const [a, k] of kayitli) if (!ilgili(Number(k.personel_id))) kayitli.delete(a);
  }
  const satirlar: SatirCikti[] = [];
  if (kilitli || kisiKilitli.size) {
    const anahtarla = new Map(ps.map((p) => [satirAnahtari(p.id, p.istihdam_id), p]));
    for (const [anahtar, k] of kayitli) {
      if (!kilitli && !kisiKilitli.has(Number(k.personel_id))) continue;
      const p = anahtarla.get(anahtar) ?? ps.find((x) => x.id === Number(k.personel_id))!;
      const g = k.girdi;
      const subeId = dl.find((d) => d.id === k.donem_id)?.sube_id ?? p.sube_id;
      const sube = b.subeler.get(subeId);
      const lok = g.lokasyonId !== undefined ? g.lokasyonId : (p.lokasyon_id ?? null);
      satirlar.push({
        personelId: p.id, kilitli: true, sicilNo: p.sicil_no ?? null, istihdamId: k.istihdam_id == null ? null : Number(k.istihdam_id), anahtar, ad: p.ad, soyad: p.soyad, subeId, subeKodu: sube?.kod ?? "", subeAdi: sube ? sube.ad : "",
        lokasyonId: lok, lokasyonAdi: lok ? (b.lokasyonlar.get(lok) ?? "") : "",
        grup: g.grup ?? p.grup, ucretKurus: g.ucretKurus ?? g.puantaj.ucretKurus ?? p.ucret_kurus, tahakkukSekli: g.tahakkukSekli ?? p.tahakkuk_sekli, ucretSekli: g.ucretSekli ?? g.puantaj.ucretSekli ?? p.ucret_sekli,
        iseGiris: p.ise_giris, istenCikis: p.isten_cikis, cikisNedeni: p.cikis_nedeni, puantaj: g.puantaj, kayitli: true,
        devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah, devirKaynagi: g.devirKaynagi,
        sgkDevir: k.sgk_devir ?? undefined,
        izin: (g.izin ?? null) as BordroSatiri["izin"], otomatikGun: g.otomatikGun ?? g.puantaj.primGunu, avansKurus: g.avansKurus ?? 0, tekrar: (g.tekrar ?? {}) as BordroSatiri["tekrar"], icra: g.icra ?? {}, istisnaGunu: g.istisnaGunu,
        kanunNo: p.kanun_no ?? "", engelliDerece: p.engelli_derece ?? null, asgariIstisnaUygula: p.asgari_istisna_uygula === 1, besUygula: p.bes_uygula === 1,
        sonuc: maliyetiTazele(k.sonuc), hata: null, kayitSurum: Number(k.surum),
      });
    }
  }
  if (!kilitli) {
    const donmus = new Map(satirlar.map((s) => [s.anahtar, s]));
    let onceki = null as { id: number; kisiId: number | null; subeId: number; ayIci: AyIciOnceki | null } | null;
    let islenen = 0;
    for (const kart of ps) {
      const denenen = !!deneme && kart.id === deneme.personelId && (deneme.yalnizTazminat?(kart.isten_cikis===deneme.cikisTarihi||kart.istihdam_id===denemeIstihdamId):kart.istihdam_id===null);
      const p: PersonelSatiri = denenen && !deneme.yalnizTazminat ? { ...kart, isten_cikis: deneme.cikisTarihi, cikis_nedeni: deneme.cikisNedeni } : kart;
      // Hesap tek iş parçacığında koşar: her 25 satırda olay döngüsüne nefes aldırılır ki ağır bir bordro okuması
      // sırasında hafif istekler (giriş, özet, liste) saniyelerce beklemesin (ölçüm: docs/arsiv/faz-notlari.md)
      if (++islenen % 25 === 0) await new Promise<void>((coz) => setImmediate(coz));
      const ayniKisiFarkliKayit: boolean = p.kisi_id != null && onceki?.kisiId === p.kisi_id && onceki.id !== p.id && onceki.subeId === p.sube_id;
      const ayIci = (p.ay_ici_onceki && onceki?.id === p.id) || ayniKisiFarkliKayit ? onceki!.ayIci : null;
      const k = kayitli.get(satirAnahtari(p.id, p.istihdam_id));
      const sabit = donmus.get(satirAnahtari(p.id, p.istihdam_id));
      if (sabit) {
        const s = sabit.sonuc!;
        onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki({ asgariIstisna: s.asgariIstisna, devirMatrahSonra: s.devirMatrahSonra, tazminat: s.tazminat }, sabit, yil, ay, ayIci) };
        continue;
      }
      if (kisiKilitli.has(p.id) && !k) {
        const { satir } = satirHesapla(b, p, kayitliPuantaj(p, k, yil, ay), false, ayIci);
        satirlar.push({ ...satir, kilitli: true, sonuc: null, hata: "Kilitli bordronun kayıtlı hesabı yok. Bordro kilidini yeniden uygulayın.", kayitSurum: null });
        onceki = null;
        continue;
      }
      if (p.ay_ici_onceki && !ayIci) {
        const { satir } = satirHesapla(b, { ...p, ay_ici_onceki: false }, kayitliPuantaj(p, k, yil, ay), !!k);
        satirlar.push({ ...satir, sonuc: null, hata: "Aynı ayın önceki dönem satırı hesaplanamadı; önce onu düzeltin.", kayitSurum: k ? Number(k.surum) : null });
        continue;
      }
      const puantaj = kayitliPuantaj(p, k, yil, ay);
      const { satir, sonuc } = satirHesapla(b, p, denenen && !deneme.yalnizTazminat ? deneme.puantaj(puantaj) : puantaj, !!k, ayIci);
      satirlar.push({ ...satir, kilitli: kisiKilitli.has(p.id), kayitSurum: k ? Number(k.surum) : null });
      onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki(sonuc, satir, yil, ay, ayIci) };
    }
    if (!b.subeler.size) b.uyarilar.add("Firmanın şubesi yok.");
  }
  satirlar.sort((x, y) => x.ad.localeCompare(y.ad, "tr") || x.soyad.localeCompare(y.soyad, "tr") || x.personelId - y.personelId || x.iseGiris.localeCompare(y.iseGiris));
  {
    const sira = siraAta(satirlar);
    for (const s of satirlar) {
      s.brd = bordroKodu({
        firmaKod: b.firmaKod,
        subeKod: s.subeKodu || b.subeler.get(s.subeId)?.kod || "",
        yil,
        ay,
        sicil: s.sicilNo?.trim() || `P${s.personelId}`,
        sira: sira.get(s.anahtar) ?? 1,
      });
    }
  }
  const kullanilan = (sec: (p: PuantajGirdi) => Record<string, number>) => [...new Set(satirlar.flatMap((s) => Object.keys(sec(s.puantaj))))];
  if(!deneme) {
    const imzalar=await kesinTazminatImzalari(q,firmaId,yil,ay);
    for(const s of satirlar) kesinTazminatKaynakKontrol(imzalar,s);
  }
  return {
    firmaId, yil, ay, durum: kilitli ? "KİLİTLİ" : "TASLAK",
    kilitZamani: zamanMetni(dl.find((d) => d.kilit_zamani)?.kilit_zamani ?? null),
    odemeTanimlari: [...b.odemeTanimlari.keys()], kesintiTanimlari: [...b.kesintiTanimlari.keys()],
    tekrarKalemleri: tekrarAnahtarlari(b.odemeTanimlari, b.kesintiTanimlari),
    kullanilanOdemeler: kullanilan((p) => p.odemeler), kullanilanKesintiler: kullanilan((p) => p.kesintiler),
    satirlar, uyarilar: [...b.uyarilar],
    motorSurumu: MOTOR_SURUMU, parametreOzeti: parametreOzeti(yil, ay),
  };
}

/** Maliyet raporunun kilitli ay için ihtiyaç duyduğu dar satır (bordroGetir satırının ilgili alanları). */
export interface MaliyetSatiri {
  personelId: number; ad: string; soyad: string; subeId: number; subeAdi: string; lokasyonId: number | null; lokasyonAdi: string;
  puantaj: { primGunu: number }; sonuc: Record<string, unknown>;
}

/**
 * Kilitli firma-ay için maliyet satırları: bordroGetir'in kilitli dalıyla aynı alanlar (aynı `maliyetiTazele`, aynı şube/lokasyon
 * çözümü, aynı sıralama) ama parametre/izin/avans/önceki ay bağlamı kurmadan, tek sorguyla. Ay kilitli değilse `null` döner
 * (çağıran bordroGetir ile taslak hesabına düşer). Kilitli sonuç kayıtlıdır; hesap yapılmaz.
 */
export async function kilitliMaliyetSatirlari(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<MaliyetSatiri[] | null> {
  const dl = await donemler(q, firmaId, yil, ay);
  if (!dl.some((d) => d.durum === "KİLİTLİ")) return null;
  const r = await q.query<{
    personel_id: number; ad: string; soyad: string; sube_id: number; sube_kod: string; sube_ad: string; lok_var: boolean; lok_girdi: number | null; lok_kart: number | null;
    lok_kod: string | null; lok_ad: string | null; prim_gunu: number; sonuc: Record<string, unknown>;
  }>(
    `SELECT b.personel_id, p.ad, p.soyad, d.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
            jsonb_exists(b.girdi, 'lokasyonId') AS lok_var, (b.girdi->>'lokasyonId')::bigint AS lok_girdi, p.lokasyon_id AS lok_kart,
            l.kod AS lok_kod, l.ad AS lok_ad, (b.girdi->'puantaj'->>'primGunu')::float8 AS prim_gunu, b.sonuc
       FROM bordro_satiri b
       JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id AND s.firma_id = $1
       JOIN personel p ON p.id = b.personel_id
       LEFT JOIN lokasyon l ON l.id = CASE WHEN jsonb_exists(b.girdi, 'lokasyonId') THEN (b.girdi->>'lokasyonId')::bigint ELSE p.lokasyon_id END
      WHERE d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [firmaId, yil, ay]);
  const satirlar = r.rows.filter((x) => x.sonuc).map((x): MaliyetSatiri => {
    const lok = x.lok_var ? (x.lok_girdi == null ? null : Number(x.lok_girdi)) : (x.lok_kart == null ? null : Number(x.lok_kart));
    return {
      personelId: Number(x.personel_id), ad: x.ad, soyad: x.soyad, subeId: Number(x.sube_id), subeAdi: x.sube_ad,
      lokasyonId: lok, lokasyonAdi: lok && x.lok_ad != null ? x.lok_ad : "",
      puantaj: { primGunu: Number(x.prim_gunu) }, sonuc: maliyetiTazele(x.sonuc),
    };
  });
  // bordroGetir ile aynı sıra (ad, soyad Türkçe sıralama, sonra personel kimliği; bkz. yukarıdaki satirlar.sort)
  satirlar.sort((x, y) => x.ad.localeCompare(y.ad, "tr") || x.soyad.localeCompare(y.soyad, "tr") || x.personelId - y.personelId);
  return satirlar;
}

async function donemAlVeyaOlustur(q: Sorgulayici, subeId: number, yil: number, ay: number): Promise<number> {
  const r = await q.query<{ id: number }>(
    `INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1,$2,$3)
     ON CONFLICT (sube_id, yil, ay, puantaj_no) DO UPDATE SET sube_id = EXCLUDED.sube_id RETURNING id`, [subeId, yil, ay]);
  return r.rows[0]!.id;
}

/** Dönem açma: firmanın her şubesi için o ayın dönem kaydı. */
export async function donemAc(havuz: Havuz, firmaId: number, yil: number, ay: number, kullanici: string, ip: string | null): Promise<number> {
  return islem(havuz, async (q) => {
    const subeler = (await q.query<{ id: number }>("SELECT id FROM sube WHERE firma_id = $1 ORDER BY id", [firmaId])).rows;
    if (!subeler.length) throw new HttpHatasi(422, "sube-yok", "Firmanın şubesi yok; önce şube ekleyin");
    let yeni = 0;
    for (const s of subeler) {
      const var_ = (await q.query("SELECT 1 FROM bordro_donemi WHERE sube_id=$1 AND yil=$2 AND ay=$3 AND puantaj_no=1", [s.id, yil, ay])).rowCount;
      if (!var_) {
        const id = await donemAlVeyaOlustur(q, s.id, yil, ay);
        yeni++;
        await denetimYaz(q, { kullanici, tablo: "bordro_donemi", kayitId: id, islem: "EKLE", olay: "DONEM_ACILDI", yeni: { firmaId, subeId: s.id, yil, ay }, ip });
      }
    }
    return yeni;
  });
}

const hataCevir = (e: unknown): never => {
  if (e instanceof HttpHatasi) throw e;
  const kod = (e as { code?: string }).code;
  if (kod === "23503") throw new HttpHatasi(409, "bagli-kayit", "İlişkili kayıt bulunamadı");
  throw e;
};

/** Hesaplanmış satırı yazar; şube değiştiyse eski şube dönemindeki satırı kaldırır. */
async function satirYaz(q: Sorgulayici, kullanici: string, ip: string | null, eski: KayitliSatir | undefined, satir: BordroSatiri, sonuc: NonNullable<ReturnType<typeof satirHesapla>["sonuc"]>, yil: number, ay: number, beklenenSurum: number | null): Promise<number> {
  const donemId = await donemAlVeyaOlustur(q, satir.subeId, yil, ay);
  if (eski && eski.donem_id !== donemId) await q.query("DELETE FROM bordro_satiri WHERE id = $1", [eski.id]);
  const girdi: KayitliGirdi = {
    puantaj: satir.puantaj, devirMatrah: satir.devirMatrah, auDevirMatrah: satir.auDevirMatrah, devirKaynagi: satir.devirKaynagi,
    ucretKurus: satir.ucretKurus, ucretSekli: satir.ucretSekli, tahakkukSekli: satir.tahakkukSekli,
    izin: satir.izin, otomatikGun: satir.otomatikGun, avansKurus: satir.avansKurus, tekrar: satir.tekrar, icra: satir.icra ?? {},
    istisnaGunu: satir.istisnaGunu, lokasyonId: satir.lokasyonId, grup: satir.grup,
  };
  const d = [JSON.stringify(girdi), JSON.stringify(satir.sonuc), kurusa(sonuc.brutToplam), kurusa(sonuc.netOdenecek), kurusa(sonuc.gvMatrahi),
    kurusa(sonuc.devirMatrahSonra), kurusa(sonuc.auDevirMatrahSonra), MOTOR_SURUMU, parametreOzeti(yil, ay), JSON.stringify(satir.sgkDevir ?? null)];
  const ayni = eski && eski.donem_id === donemId ? eski.id : null;
  let id: number, surum: number;
  if (ayni) {
    const r = await q.query<{ surum: number }>(
      `UPDATE bordro_satiri SET girdi=$1::jsonb, sonuc=$2::jsonb, brut_toplam_kurus=$3, net_odenecek_kurus=$4, gv_matrahi_kurus=$5, devir_sonra_kurus=$6,
         au_devir_sonra_kurus=$7, motor_surumu=$8, parametre_ozeti=$9, sgk_devir=$10::jsonb, hesap_zamani=now() WHERE id=$11 AND ($12::bigint IS NULL OR surum=$12) RETURNING surum`,
      [...d, ayni, beklenenSurum]);
    if (!r.rowCount) {
      const guncel = (await q.query<{ surum: number }>("SELECT surum FROM bordro_satiri WHERE id=$1", [ayni])).rows[0]?.surum;
      throw new HttpHatasi(409, "surum-cakismasi", "Satır başkası tarafından değiştirilmiş; yeniden okuyun", { guncelSurum: guncel === undefined ? undefined : Number(guncel), personelId: satir.personelId });
    }
    id = ayni; surum = Number(r.rows[0]!.surum);
  } else {
    const r = await q.query<{ id: number; surum: number }>(
      `INSERT INTO bordro_satiri (donem_id, personel_id, istihdam_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus,
         au_devir_sonra_kurus, motor_surumu, parametre_ozeti, sgk_devir) VALUES ($11,$12,$13,$1::jsonb,$2::jsonb,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) RETURNING id, surum`,
      [...d, donemId, satir.personelId, satir.istihdamId]);
    id = r.rows[0]!.id; surum = Number(r.rows[0]!.surum);
  }
  const eskiPuantaj = eski?.girdi.puantaj;
  if (JSON.stringify(eskiPuantaj) !== JSON.stringify(satir.puantaj)) {
    await denetimYaz(q, {
      kullanici, tablo: "bordro_satiri", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski: eskiPuantaj && { puantaj: eskiPuantaj },
      yeni: { yil, ay, personel_id: satir.personelId, ...(satir.istihdamId ? { istihdam_id: satir.istihdamId } : {}), puantaj: satir.puantaj, motorSurumu: MOTOR_SURUMU }, ip,
    });
  }
  return surum;
}

/** Bu firmada, bu ay için kilitli kişilerin (personel) kimlikleri. */
export async function kisiKilitleri(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<number[]> {
  return (await q.query<{ personel_id: string | number }>(
    `SELECT k.personel_id FROM bordro_kisi_kilidi k JOIN personel p ON p.id = k.personel_id JOIN sube s ON s.id = p.sube_id
      WHERE s.firma_id = $1 AND k.yil = $2 AND k.ay = $3
      UNION SELECT b.personel_id FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id JOIN sube s ON s.id=d.sube_id
      WHERE s.firma_id=$1 AND d.yil=$2 AND d.ay=$3 AND d.puantaj_no=1 AND d.durum='KİLİTLİ' ORDER BY personel_id`, [firmaId, yil, ay])).rows.map((r) => Number(r.personel_id));
}

/** Tüm kapsamlar aynı kişi-ay bordro kilidini kullanır; dar kapsam açılırken diğer kayıtlar dondurulmuş kalır. */
export function kisiKilidi(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, personelIdler: BordroKilitHedefi, kilitle: boolean): Promise<void> {
  return islem(havuz, (q) => kisiKilidiYaz(q, kullanici, ip, firmaId, yil, ay, personelIdler, kilitle)).catch(hataCevir);
}

/** Çağıran işlemin içinde, dönem sürüm kontrolü yapan eski HTTP ucu da aynı motoru kullanır. */
export async function kisiKilidiYaz(q: Sorgulayici, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, personelIdler: BordroKilitHedefi, kilitle: boolean): Promise<void> {
    await q.query("SELECT pg_advisory_xact_lock($1,$2)", [firmaId, yil * 12 + ay]);
    const once = await bordroGetir(q, firmaId, yil, ay);
    const kapsam = "kapsam" in personelIdler ? personelIdler : null;
    if (kapsam?.kapsam === "SUBE" && !(await q.query("SELECT 1 FROM sube WHERE id=$1 AND firma_id=$2", [kapsam.subeId, firmaId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Şube bu firmada bulunamadı");
    const idler = [...new Set(kapsam ? once.satirlar.filter((s) => kapsam.kapsam === "FIRMA" || s.subeId === kapsam.subeId).map((s) => s.personelId) : personelIdler as readonly number[])];
    if (!idler.length) throw new HttpHatasi(422, "personel-yok", "Bu kapsamda kilit uygulanacak bordro yok");
    const kartlar = (await q.query("SELECT id FROM personel WHERE firma_id=$1 AND id=ANY($2::bigint[])", [firmaId, idler])).rows;
    if (kartlar.length !== idler.length) throw new HttpHatasi(404, "bulunamadi", "Seçili kişiler bu firmada bulunamadı");
    const onceHesaplar = await kayitliSatirlar(q, firmaId, yil, ay);
    if (idler.some((id) => !once.satirlar.some((s) => s.personelId === id))) throw new HttpHatasi(404, "bulunamadi", "Seçili kişinin bu ay bordrosu yok");
    const eskiKilitler = new Set(await kisiKilitleri(q, firmaId, yil, ay));
    if (idler.every((id) => eskiKilitler.has(id) === kilitle) && (!kilitle || once.satirlar.filter((s) => idler.includes(s.personelId)).every((s) => s.kayitli))) return;
    // Firma kilidinden tek kişi/şube açılırsa üst kilidi kişi kilitlerine ayır; hesaplara dokunma.
    if ((await donemler(q, firmaId, yil, ay)).some((d) => d.durum === "KİLİTLİ")) {
      await q.query("INSERT INTO bordro_kisi_kilidi (personel_id,yil,ay,kullanici) SELECT id,$2,$3,$4 FROM unnest($1::bigint[]) id ON CONFLICT DO NOTHING", [[...eskiKilitler], yil, ay, kullanici]);
      for (const d of await donemler(q, firmaId, yil, ay)) {
        if (d.durum !== "KİLİTLİ") continue;
        await q.query("UPDATE bordro_donemi SET durum='TASLAK',kilit_zamani=NULL WHERE id=$1", [d.id]);
        await denetimYaz(q, { kullanici, tablo: "bordro_donemi", kayitId: d.id, islem: "GÜNCELLE", olay: "KILIT_KAPSAMI_AYRILDI", eski: { durum: d.durum }, yeni: { durum: "TASLAK", yil, ay }, ip });
      }
    }
    if (kilitle) {
      await odemeKilitKontrol(q, firmaId, yil, ay, idler);
      const yazilacak = once.satirlar.filter((s) => idler.includes(s.personelId) && (!s.kilitli || !s.kayitli));
      if (yazilacak.some((s) => s.hata && (!s.kilitli || s.kayitli))) throw new HttpHatasi(422, "hesap-hatasi", "Seçili bordrolarda hesap hatası var; önce düzeltin");
      const onar = [...new Set(yazilacak.map((s) => s.personelId))];
      if (onar.length) await q.query("DELETE FROM bordro_kisi_kilidi WHERE yil=$1 AND ay=$2 AND personel_id=ANY($3::bigint[])", [yil, ay, onar]);
      if (yazilacak.length) await puantajYaz(q, kullanici, ip, firmaId, yil, ay, yazilacak.map((s) => ({ personelId: s.personelId, istihdamId: s.istihdamId, puantaj: s.puantaj, surum: s.kayitSurum })), true);
    }
    const sonraHesaplar = await kayitliSatirlar(q, firmaId, yil, ay);
    if (kilitle) await q.query("INSERT INTO bordro_kisi_kilidi (personel_id,yil,ay,kullanici) SELECT id,$2,$3,$4 FROM unnest($1::bigint[]) id ON CONFLICT DO NOTHING", [idler, yil, ay, kullanici]);
    else await q.query("DELETE FROM bordro_kisi_kilidi WHERE personel_id=ANY($1::bigint[]) AND yil=$2 AND ay=$3", [idler, yil, ay]);
    const izler: DenetimKaydi[] = [];
    for (const id of idler) {
      if (eskiKilitler.has(id) === kilitle) continue;
      izler.push({ kullanici, tablo: "bordro_kisi_kilidi", kayitId: id, islem: "GÜNCELLE", olay: kilitle ? "BORDRO_KILITLENDI" : "BORDRO_KILIDI_ACILDI",
        eski: { firmaId, kilitli: eskiKilitler.has(id), hesaplar: [...onceHesaplar.values()].filter((s) => Number(s.personel_id) === id).map((s) => ({ girdi: s.girdi, sonuc: s.sonuc })) },
        yeni: { firmaId, kilitli: kilitle, yil, ay, hesaplar: [...sonraHesaplar.values()].filter((s) => Number(s.personel_id) === id).map((s) => ({ girdi: s.girdi, sonuc: s.sonuc })) }, ip });
    }
    await denetimYazCoklu(q, izler);
    const kalan = new Set(await kisiKilitleri(q, firmaId, yil, ay));
    const hepsiKilitli = once.satirlar.length > 0 && once.satirlar.every((s) => kalan.has(s.personelId));
    if (hepsiKilitli) for (const d of await donemler(q, firmaId, yil, ay)) {
      await q.query("UPDATE bordro_donemi SET durum='KİLİTLİ',kilit_zamani=COALESCE(kilit_zamani,now()) WHERE id=$1", [d.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_donemi", kayitId: d.id, islem: "GÜNCELLE", olay: "BORDRO_TAMAMI_KILITLI", eski: { durum: d.durum }, yeni: { durum: "KİLİTLİ", yil, ay }, ip });
    }
}

export interface PuantajYazKaydi extends PuantajKaydi { surum?: number | null }

export async function puantajYaz(q: Sorgulayici, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, kayitlar: ReadonlyArray<PuantajYazKaydi>, surumKontrolu: boolean): Promise<SatirCikti[]> {
  await q.query("SELECT pg_advisory_xact_lock($1,$2)", [firmaId, yil * 12 + ay]);
  const tazminatImzalari=await kesinTazminatImzalari(q,firmaId,yil,ay);
  if ((await donemler(q, firmaId, yil, ay)).some((d) => d.durum === "KİLİTLİ")) throw new HttpHatasi(409, "ay-kilitli", `${ay}/${yil} bordrosu kilitli; değişiklik için önce kilidi açın.`);
  const kk = new Set(await kisiKilitleri(q, firmaId, yil, ay));
  const kilitliKisi = kayitlar.find((k) => kk.has(k.personelId));
  if (kilitliKisi) throw new HttpHatasi(409, "kisi-kilitli", `Personel #${kilitliKisi.personelId} bu ay için kilitli; değişiklik için önce kişi kilidini açın.`);
  const b = await baglamKur(q, firmaId, yil, ay);
  const ps = await personeller(q, firmaId, yil, ay, kayitlar.map((k) => k.personelId));
  const kayitli = await kayitliSatirlar(q, firmaId, yil, ay);
  const girilen = new Map<string, { puantaj: PuantajGirdi; surum: number | null | undefined }>();
  for (const k of kayitlar) {
    const anahtar = satirAnahtari(k.personelId, k.istihdamId);
    if (!ps.some((p) => satirAnahtari(p.id, p.istihdam_id) === anahtar)) {
      const kisi = ps.find((p) => p.id === k.personelId);
      throw new HttpHatasi(404, "bulunamadi", kisi ? `${kisi.ad} ${kisi.soyad}: bu ayda bu çalışma dönemi yok` : "Personel bu firmada/ayda yok");
    }
    let puantaj: PuantajGirdi;
    try { puantaj = puantajDogrula(k.puantaj); } catch (e) { throw new HttpHatasi(422, "gecersiz-puantaj", e instanceof Error ? e.message : "Puantaj geçersiz"); }
    girilen.set(anahtar, { puantaj, surum: k.surum });
  }
  // Aynı kişinin diğer satırları (çift bordro / eşzamanlı kayıt) da giriş sırasıyla hesaplanır
  const kisiler = new Set(kayitlar.map((k) => k.personelId));
  const girilenKisiIdler = new Set(ps.filter((p) => kisiler.has(p.id) && p.kisi_id != null).map((p) => p.kisi_id!));
  for (const p of ps) if (p.kisi_id != null && girilenKisiIdler.has(p.kisi_id)) kisiler.add(p.id);
  const donmus = kk.size ? new Map((await bordroGetir(q, firmaId, yil, ay)).satirlar.filter((s) => s.kilitli).map((s) => [s.anahtar, s])) : new Map<string, SatirCikti>();
  const sonuc = new Map<string, SatirCikti>();
  let onceki = null as { id: number; kisiId: number | null; subeId: number; ayIci: AyIciOnceki | null; yazildi: boolean } | null;
  for (const p of ps) {
    if (!kisiler.has(p.id)) continue;
    const anahtar = satirAnahtari(p.id, p.istihdam_id);
    const ayniKisiFarkliKayit: boolean = p.kisi_id != null && onceki?.kisiId === p.kisi_id && onceki.id !== p.id && onceki.subeId === p.sube_id;
    const ayIci: AyIciOnceki | null = (p.ay_ici_onceki && onceki?.id === p.id) || ayniKisiFarkliKayit ? onceki!.ayIci : null;
    const yeni = girilen.get(anahtar);
    const eski = kayitli.get(anahtar);
    if (!yeni && kk.has(p.id) && eski) {
      if ((p.ay_ici_onceki || ayniKisiFarkliKayit) && onceki?.yazildi) throw new HttpHatasi(409, "kisi-kilitli", "Bağlı bordro satırı kilitli; önce kilidini açın.");
      const sabit = donmus.get(anahtar);
      if (!sabit?.sonuc) throw new HttpHatasi(409, "kisi-kilitli", "Kilitli bordronun kayıtlı hesabı bulunamadı");
      const s = sabit.sonuc;
      onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki({ asgariIstisna: s.asgariIstisna, devirMatrahSonra: s.devirMatrahSonra, tazminat: s.tazminat }, sabit, yil, ay, ayIci), yazildi: false };
      continue;
    }
    let beklenen: number | null = null;
    if (yeni && eski && surumKontrolu) {
      if (!Number.isSafeInteger(yeni.surum)) throw new HttpHatasi(400, "surum-gerekli", "Kayıtlı satırı güncellemek için surum gerekli");
      if (Number(eski.surum) !== yeni.surum) throw new HttpHatasi(409, "surum-cakismasi", "Satır başkası tarafından değiştirilmiş; yeniden okuyun", { guncelSurum: Number(eski.surum), personelId: p.id });
      beklenen = Number(eski.surum);
    }
    let puantaj = yeni?.puantaj ?? kayitliPuantaj(p, eski, yil, ay);
    if (yeni && eski) {
      // Zirve dönem açılışı yalnızca içe aktarmayla eklenir; elle düzenleme kayıtlı kaynağı korur (masaüstü puantajKaydet ile aynı kural)
      const kp = eski.girdi.puantaj;
      if (kp.zirveAcilis?.donem === `${yil}-${iki(ay)}` && !puantaj.zirveAcilis) puantaj = { ...puantaj, zirveAcilis: kp.zirveAcilis };
      if (kp.zirveIstisnaKurus != null && puantaj.zirveIstisnaKurus == null) puantaj = { ...puantaj, zirveIstisnaKurus: kp.zirveIstisnaKurus };
    }
    const { satir, sonuc: s } = satirHesapla(b, p, puantaj, !!eski, ayIci);
    kesinTazminatKaynakKontrol(tazminatImzalari,satir);
    satir.kayitli = true;
    const yaz: boolean = !!yeni || ((p.ay_ici_onceki || ayniKisiFarkliKayit) && !!onceki?.yazildi && (!!eski || !!ayIci?.sgkKalan.length));
    let yeniSurum = eski ? Number(eski.surum) : null;
    if (yaz) {
        if (kk.has(p.id)) throw new HttpHatasi(409, "kisi-kilitli", "Bağlı bordro satırı kilitli; önce kilidini açın.");
      if (!s) throw new HttpHatasi(422, "hesap-hatasi", `${p.ad} ${p.soyad}: ${satir.hata}`);
      yeniSurum = await satirYaz(q, kullanici, ip, eski, satir, s, yil, ay, yeni ? beklenen : null);
    }
    if (yeni) sonuc.set(anahtar, { ...satir, kayitSurum: yeniSurum });
    onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki(s, satir, yil, ay, ayIci), yazildi: yaz };
  }
  return kayitlar.map((k) => sonuc.get(satirAnahtari(k.personelId, k.istihdamId))!);
}

/** Puantaj/hücre yazma: satırlar hesaplanıp yazılır; hesaplanmış satırlar döner. */
export function puantajKaydet(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, kayitlar: ReadonlyArray<PuantajYazKaydi>): Promise<SatirCikti[]> {
  if (!kayitlar.length) return Promise.resolve([]);
  return islem(havuz, (q) => puantajYaz(q, kullanici, ip, firmaId, yil, ay, kayitlar, true)).catch(hataCevir);
}

/** Ayı kilitler: sırayla (önceki aylar kilitli olmalı); satırlar güncel haliyle yeniden hesaplanıp yazılır. */
export async function donemKilitle(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number): Promise<void> {
  await islem(havuz, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock($1,$2)", [firmaId, yil * 12 + ay]);
    if ((await donemler(q, firmaId, yil, ay)).some((d) => d.durum === "KİLİTLİ")) throw new HttpHatasi(409, "ay-kilitli", "Bu ay zaten kilitli");
    const once = (await q.query<{ yil: number; ay: number }>(
      `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
        WHERE s.firma_id = $1 AND d.durum = 'TASLAK' AND d.yil * 100 + d.ay < $2 ORDER BY d.yil, d.ay LIMIT 1`, [firmaId, yil * 100 + ay])).rows[0];
    if (once) throw new HttpHatasi(409, "kilit-sirasi", `Önce ${once.ay}/${once.yil} bordrosunu kilitleyin (kümülatif matrahlar sırayla kesinleşir).`);
    await odemeKilitKontrol(q, firmaId, yil, ay);
    const g = await bordroGetir(q, firmaId, yil, ay);
    if (!g.satirlar.length) throw new HttpHatasi(422, "personel-yok", "Bu ayda bordrosu hesaplanacak personel yok");
    const hatali = g.satirlar.find((s) => s.hata);
    if (hatali) throw new HttpHatasi(422, "hesap-hatasi", `${hatali.ad} ${hatali.soyad}: ${hatali.hata}`);
    const acik = g.satirlar.filter((s) => !s.kilitli);
    if (acik.length) await puantajYaz(q, kullanici, ip, firmaId, yil, ay, acik.map((s) => ({ personelId: s.personelId, istihdamId: s.istihdamId, puantaj: s.puantaj })), false);
    for (const d of await donemler(q, firmaId, yil, ay)) {
      await q.query("UPDATE bordro_donemi SET durum = 'KİLİTLİ', kilit_zamani = now() WHERE id = $1", [d.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_donemi", kayitId: d.id, islem: "GÜNCELLE", olay: "AY_KILITLENDI", eski: { durum: "TASLAK" }, yeni: { durum: "KİLİTLİ", yil, ay }, ip });
    }
  }).catch(hataCevir);
}

export async function donemKilidiAc(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number): Promise<void> {
  await islem(havuz, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock($1,$2)", [firmaId, yil * 12 + ay]);
    const sonra = (await q.query<{ yil: number; ay: number }>(
      `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
        WHERE s.firma_id = $1 AND d.durum = 'KİLİTLİ' AND d.yil * 100 + d.ay > $2 ORDER BY d.yil DESC, d.ay DESC LIMIT 1`, [firmaId, yil * 100 + ay])).rows[0];
    if (sonra) throw new HttpHatasi(409, "kilit-sirasi", `Önce ${sonra.ay}/${sonra.yil} bordrosunun kilidini açın.`);
    const kilitliler = (await donemler(q, firmaId, yil, ay)).filter((x) => x.durum === "KİLİTLİ");
    if (!kilitliler.length) throw new HttpHatasi(409, "ay-kilitli-degil", "Bu ay kilitli değil");
    for (const d of kilitliler) {
      await q.query("UPDATE bordro_donemi SET durum = 'TASLAK', kilit_zamani = NULL WHERE id = $1", [d.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_donemi", kayitId: d.id, islem: "GÜNCELLE", olay: "AY_KILIDI_ACILDI", eski: { durum: "KİLİTLİ" }, yeni: { durum: "TASLAK", yil, ay }, ip });
    }
    const kisiler = await kisiKilitleri(q, firmaId, yil, ay);
    await q.query("DELETE FROM bordro_kisi_kilidi WHERE yil=$1 AND ay=$2 AND personel_id=ANY($3::bigint[])", [yil, ay, kisiler]);
    for (const id of kisiler) await denetimYaz(q, { kullanici, tablo: "bordro_kisi_kilidi", kayitId: id, islem: "GÜNCELLE", olay: "BORDRO_KILIDI_ACILDI", eski: { kilitli: true }, yeni: { kilitli: false, yil, ay }, ip });
  }).catch(hataCevir);
}

/** Personelin kayıtlı bordro satırları, en yeni ay önce. */
export async function bordroGecmis(q: Sorgulayici, personelId: number, adet = 6) {
  const r = await q.query(
    `SELECT d.yil, d.ay, d.durum, b.istihdam_id AS "istihdamId", b.girdi, b.brut_toplam_kurus AS "brutToplamKurus", b.net_odenecek_kurus AS "netOdenecekKurus"
       FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id WHERE b.personel_id = $1 AND d.puantaj_no = 1
      ORDER BY d.yil DESC, d.ay DESC, (b.istihdam_id IS NOT NULL), b.istihdam_id DESC LIMIT $2`, [personelId, adet]);
  return r.rows.map(({ girdi, ...s }) => ({ ...s, istihdamId: s.istihdamId ?? null, primGunu: (girdi as KayitliGirdi).puantaj?.primGunu ?? null }));
}

/* ---------- Salt okunur ek ödeme (ikramiye / teşvik primi) işveren maliyeti simülasyonu ---------- */

export interface EkOdemeMaliyetFarki {
  personelId: number;
  netKurus: number;
  brutFarkKurus: number;
  isverenSgkFarkKurus: number;
  isverenIssizlikFarkKurus: number;
  isverenIstisnaFarkKurus: number;
  gelirVergisiFarkKurus: number;
  damgaFarkKurus: number;
  isverenMaliyetFarkKurus: number;
  sgkTavanAsti: boolean;
  sgkDevirArtisKurus: number;
  gvDilimOnce: number;
  gvDilimSonra: number;
}

interface HazirPersonelMaliyet {
  p: PersonelSatiri;
  bazPuantaj: PuantajGirdi;
  kayitli: boolean;
  ayIci: AyIciOnceki | null;
  bazSonuc: BordroSonuc;
}

export interface BordroMaliyetBaglami {
  yil: number;
  ay: number;
  baglam: Baglam;
  kisiler: Map<number, HazirPersonelMaliyet>;
  uyarilar: string[];
}

function parametreGuvenli(yil: number, ay: number) {
  try {
    return parametre(yil, ay);
  } catch (e) {
    if (e instanceof RangeError) {
      throw new HttpHatasi(422, "parametre-yok", `${yil}-${iki(ay)} dönemi için yasal bordro parametreleri tanımlı değil.`);
    }
    throw e;
  }
}

function gvDilimYuzde(devirMatrah: ReturnType<typeof D>, yil: number, ay: number, grup: string): number {
  const p = parametreGuvenli(yil, ay);
  const gOran = p.gruplar[grup] ?? p.gruplar.NORMAL;
  if (gOran?.gvVar === false) return 0;
  for (const [ust, oran] of p.gvDilimleri) {
    if (devirMatrah.lte(ust)) return Math.round(oran.times(100).toNumber());
  }
  const son = p.gvDilimleri.at(-1);
  return son ? Math.round(son[1].times(100).toNumber()) : 0;
}

const puantajKopya = (p: PuantajGirdi): PuantajGirdi => ({
  ...p,
  odemeler: { ...p.odemeler },
  kesintiler: { ...p.kesintiler },
  ...(p.elleTekrar ? { elleTekrar: [...p.elleTekrar] } : {}),
});

const kurusFark = (ek: ReturnType<typeof D>, baz: ReturnType<typeof D>): number =>
  kurusa(ek.minus(baz).toFixed(2));

/**
 * Bir firma-ay için seçili personelin baz bordrosunu (verilen `kalem` çıkarılmış hâliyle) tek seferde belleğe hazırlar.
 * Veritabanına HİÇBİR ŞEY yazmaz. Bütçe çözücü ikili aramada tekrar DB sorgulamadan bu bağlamı yeniden kullanır.
 */
export async function bordroMaliyetBaglamiHazirla(
  q: Sorgulayici,
  firmaId: number,
  yil: number,
  ay: number,
  personelIdler: readonly number[],
  kalem: string,
): Promise<BordroMaliyetBaglami> {
  const uyariSet = new Set<string>();
  const pSet = parametreGuvenli(yil, ay);
  if (Number(pSet.baslangic.slice(0, 4)) < yil) {
    uyariSet.add(`${yil} yılı bordro parametreleri henüz tanımlı değil; en son geçerli parametre seti (${pSet.baslangic}) ile hesaplandı.`);
  }
  if (!personelIdler.length) {
    return {
      yil,
      ay,
      baglam: await baglamKur(q, firmaId, yil, ay),
      kisiler: new Map(),
      uyarilar: [...uyariSet],
    };
  }
  const b = await baglamKur(q, firmaId, yil, ay);
  const dl = await donemler(q, firmaId, yil, ay);
  if (dl.some((d) => d.durum === "KİLİTLİ")) {
    uyariSet.add("Bu bordro dönemi kilitli; maliyet farkı kayıtlı puantaj üzerinde salt okunur simülasyonla hesaplandı.");
  }
  if (b.odemeTanimlari.get(kalem)?.net_mi === 0) {
    uyariSet.add(`"${kalem}" ödeme tanımı BRÜT olarak ayarlı; maliyet farkı tutar brüt kabul edilerek hesaplandı.`);
  }
  const hedef = new Set(personelIdler);
  const kayitli = await kayitliSatirlar(q, firmaId, yil, ay);
  const ps = await personeller(q, firmaId, yil, ay, [...hedef]);
  // Ay içi devir doğru hesaplansın diye aynı Kişi Kartı'na bağlı kayıtlar da sıraya alınır
  const ilgiliKisiIdler = new Set<number>();
  for (const p of ps) if (hedef.has(p.id) && p.kisi_id != null) ilgiliKisiIdler.add(p.kisi_id);
  const suzulu = ps.filter((p) => hedef.has(p.id) || (p.kisi_id != null && ilgiliKisiIdler.has(p.kisi_id)));

  const kisiler = new Map<number, HazirPersonelMaliyet>();
  type OncekiDurum = { id: number; kisiId: number | null; subeId: number; ayIci: AyIciOnceki | null };
  let onceki: OncekiDurum | null = null as OncekiDurum | null;
  let islenen = 0;
  for (const p of suzulu) {
    if (++islenen % 25 === 0) await new Promise<void>((coz) => setImmediate(coz));
    const prev: OncekiDurum | null = onceki;
    const ayniKisiFarkliKayit: boolean = p.kisi_id != null && prev?.kisiId === p.kisi_id && prev.id !== p.id && prev.subeId === p.sube_id;
    const ayIci: AyIciOnceki | null = (p.ay_ici_onceki && prev?.id === p.id) || ayniKisiFarkliKayit ? prev!.ayIci : null;
    const k = kayitli.get(satirAnahtari(p.id, p.istihdam_id));
    const hamPuantaj = kayitliPuantaj(p, k, yil, ay);
    const bazPuantaj = puantajKopya(hamPuantaj);
    // Aynı ayda daha önce girilmiş ikramiye varsa bazdan çıkarılır ki fark net olarak bu çalışmayı göstersin
    delete bazPuantaj.odemeler[kalem];
    const { satir, sonuc } = satirHesapla(b, p, puantajKopya(bazPuantaj), !!k, ayIci);
    onceki = { id: p.id, kisiId: p.kisi_id ?? null, subeId: p.sube_id, ayIci: ayIciOnceki(sonuc, satir, yil, ay, ayIci) };
    if (hedef.has(p.id) && p.istihdam_id === null && sonuc) {
      kisiler.set(p.id, { p, bazPuantaj, kayitli: !!k, ayIci, bazSonuc: sonuc });
    }
  }
  for (const u of b.uyarilar) uyariSet.add(u);
  return {
    yil,
    ay,
    baglam: b,
    kisiler,
    uyarilar: [...uyariSet],
  };
}

/**
 * Hazırlanmış baz bordro bağlamına göre `kalem` için verilen NET tutarların gerçek bordro motoru farkını hesaplar.
 * Saf ve bellek içidir; veritabanına yazmaz.
 */
export function bordroEkOdemeMaliyetiHesapla(
  hazir: BordroMaliyetBaglami,
  kalem: string,
  tutarlar: ReadonlyMap<number, number>,
): { satirlar: EkOdemeMaliyetFarki[]; uyarilar: string[] } {
  const pSet = parametreGuvenli(hazir.yil, hazir.ay);
  const satirlar: EkOdemeMaliyetFarki[] = [];
  const uyariSet = new Set<string>(hazir.uyarilar);
  const eksik: number[] = [];

  for (const [personelId, ekNetKurus] of tutarlar) {
    if (ekNetKurus <= 0) continue;
    const h = hazir.kisiler.get(personelId);
    if (!h) { eksik.push(personelId); continue; }
    const ekPuantaj = puantajKopya(h.bazPuantaj);
    ekPuantaj.odemeler[kalem] = ekNetKurus;
    const { sonuc: ekSonuc } = satirHesapla(hazir.baglam, h.p, ekPuantaj, h.kayitli, h.ayIci);
    if (!ekSonuc) { eksik.push(personelId); continue; }
    const baz = h.bazSonuc;
    const brutFark = kurusFark(ekSonuc.brutToplam, baz.brutToplam);
    const isverenSgkFark = kurusFark(ekSonuc.isverenSgk, baz.isverenSgk);
    const isverenIssizlikFark = kurusFark(ekSonuc.isverenIssizlik, baz.isverenIssizlik);
    const isverenIstisnaFark = kurusFark(ekSonuc.isverenIstisna, baz.isverenIstisna);
    const gelirVergisiFark = kurusFark(ekSonuc.odenecekGv, baz.odenecekGv);
    const damgaFark = kurusFark(ekSonuc.damga, baz.damga);
    const maliyetFark = kurusFark(ekSonuc.toplamMaliyet, baz.toplamMaliyet);
    const sgkDevirArtis = kurusFark(ekSonuc.sgkDevirYeni, baz.sgkDevirYeni);
    const gOran = pSet.gruplar[h.p.grup] ?? pSet.gruplar.NORMAL;
    const kisiTavan = r2(pSet.sgkTavan.times(h.bazPuantaj.primGunu).div(30));
    const sgkTavanAsti = gOran?.sabitMatrahOrani != null
      ? false
      : ekSonuc.sgkDevirYeni.gt(baz.sgkDevirYeni) || (kisiTavan.gt(0) && ekSonuc.sgkMatrahi.gte(kisiTavan) && baz.sgkMatrahi.lt(kisiTavan));
    satirlar.push({
      personelId,
      netKurus: ekNetKurus,
      brutFarkKurus: brutFark,
      isverenSgkFarkKurus: isverenSgkFark,
      isverenIssizlikFarkKurus: isverenIssizlikFark,
      isverenIstisnaFarkKurus: isverenIstisnaFark,
      gelirVergisiFarkKurus: gelirVergisiFark,
      damgaFarkKurus: damgaFark,
      isverenMaliyetFarkKurus: maliyetFark,
      sgkTavanAsti,
      sgkDevirArtisKurus: Math.max(0, sgkDevirArtis),
      gvDilimOnce: gvDilimYuzde(baz.devirMatrahSonra, hazir.yil, hazir.ay, h.p.grup),
      gvDilimSonra: gvDilimYuzde(ekSonuc.devirMatrahSonra, hazir.yil, hazir.ay, h.p.grup),
    });
  }
  for (const u of hazir.baglam.uyarilar) uyariSet.add(u);
  if (eksik.length) {
    uyariSet.add(`${eksik.length} personel bu bordro döneminde bulunamadı veya hesaplanamadı; maliyet toplamına dahil edilmedi.`);
  }
  return { satirlar, uyarilar: [...uyariSet] };
}

/** Tek çağrıda firma-ay bazında ek ödeme işveren maliyeti farkını hesaplar (salt okunur). */
export async function bordroEkOdemeMaliyeti(
  q: Sorgulayici,
  firmaId: number,
  yil: number,
  ay: number,
  kalem: string,
  tutarlar: ReadonlyMap<number, number>,
): Promise<{ satirlar: EkOdemeMaliyetFarki[]; uyarilar: string[] }> {
  const hazir = await bordroMaliyetBaglamiHazirla(q, firmaId, yil, ay, [...tutarlar.keys()], kalem);
  return bordroEkOdemeMaliyetiHesapla(hazir, kalem, tutarlar);
}

/**
 * BRÜT veya GÜNLÜK ücretli personel için tam aylık (30 gün, ek ödemesiz/kesintisiz/tekrarsız/SGK devirsiz)
 * baz NET ücreti gerçek bordro motoruyla hesaplar. Veritabanına yazmaz.
 */
export async function bordroBazNetUcretleri(
  q: Sorgulayici,
  firmaId: number,
  yil: number,
  ay: number,
  personelIdler: readonly number[],
): Promise<Map<number, number>> {
  const sonucMap = new Map<number, number>();
  if (!personelIdler.length) return sonucMap;
  parametreGuvenli(yil, ay);
  const b = await baglamKur(q, firmaId, yil, ay);
  const bBaz: Baglam = { ...b, sgkAcilis: new Map(), avanslar: new Map(), icra: new Map(), cikislar: new Map() };
  const tumTekrarlar = tekrarAnahtarlari(b.odemeTanimlari, b.kesintiTanimlari);
  const hedef = new Set(personelIdler);
  const ps = (await personeller(q, firmaId, yil, ay, [...hedef])).filter((p) => hedef.has(p.id) && p.istihdam_id === null);
  let islenen = 0;
  for (const p of ps) {
    if (++islenen % 25 === 0) await new Promise<void>((coz) => setImmediate(coz));
    if (p.ucret_kurus <= 0) continue;
    // Tam aylık (30 gün) ek ödemesiz, kesintisiz baz net ücret; çift bordroda önceki satır beklenmez
    const pTam: PersonelSatiri = { ...p, isten_cikis: null, bes_uygula: 0, ay_ici_onceki: false };
    const bazGirdi: PuantajGirdi = {
      ...bosPuantaj(30),
      primGunuElle: true,
      avansElle: true,
      besElle: true,
      icraElle: true,
      cikisElle: true,
      elleTekrar: tumTekrarlar,
      ucretSekli: p.ucret_sekli,
      ucretKurus: p.ucret_kurus,
    };
    const { sonuc } = satirHesapla(bBaz, pTam, bazGirdi, false, null);
    if (sonuc && sonuc.netOdenecek.gt(0)) {
      sonucMap.set(p.id, kurusa(sonuc.netOdenecek.toFixed(2)));
    }
  }
  return sonucMap;
}
