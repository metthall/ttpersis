/**
 * Yan Haklar kanalları (`yanhak:*`): araç ve GSM varlıkları, zimmet, gider; yol, sağlık, lojman hakları; zeyil; hediye, giyim, özel gün destekleri; kurallar.
 * Hesap `@bordro/db/yan-hak-kayit` içindedir. Kayıt ekleme/değiştirme tek yoldan geçer (`yazTx`): form ve Excel aynı doğrulamayı kullanır.
 * Bordroya YAZMAZ: nakit haklar `modul_onerisi` ile önerilir, Aylık Bordro'da onaylanır. Maliyete aktarım yalnız bu modülün yazdığı satırı günceller;
 * elle girilmiş satırın üstüne yazmaz. Firma kapsamı: varlık firmasından, hak ve destek kişinin firmasından denetlenir.
 */
import { pgHatasi } from "./kayit.js";
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { bosMu, hucreCoz, sade } from "@bordro/db/ice-alanlar";
import type { IceHucre, IceKaynak, LokasyonBirim } from "@bordro/db/tipler";
import {
  aySiniri, bordroOnerisi, yanHakAlaniGecerli, yanHakHesapla, YANHAK_ALANLARI, YANHAK_MALIYET_TURLERI,
  type YanHakAlani, type YanHakAyi, type YanHakDestek, type YanHakExcelSonucu, type YanHakExcelTuru, type YanHakGirdisi, type YanHakTablosu,
} from "@bordro/db/yan-hak-kayit";
import ExcelJS from "exceljs";
import { z } from "zod";
import { ayKilitli, degisenOneriler, oner } from "../bordro/modul-onerisi.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yanHakKaydet } from "./muhasebe.js";
import { ayT, dogrula, firmaKapisi, getir, idT, sakla, yilT } from "./multinet-kart.js";
import { yuklemeKimligi } from "./pdks.js";
import { bugunIstanbul, fiiliGunler } from "./yemek.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const yok = () => new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı");
const tarihT = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((t) => { const d = new Date(`${t}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(t); }, "Tarih geçersiz");
const tabloT = z.enum(Object.keys(YANHAK_ALANLARI) as [YanHakTablosu, ...YanHakTablosu[]]);
const excelTurT = z.enum(["varlik", "gider", "hak"]);
const MODUL = "yanhak";
const KAYNAK_NOTU = "Yan Haklar modülünden";
const gosterTarih = (t: string) => t.split("-").reverse().join(".");
const bugunMetni = (): string => { const d = bugunIstanbul(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

type Kayit = Record<string, unknown>;
const TARIHLER = new Set(["baslangic", "bitis", "tarih", "teslim"]);
/** Tanımdaki sütunlar; tarihler metin, tutar ve kimlikler sayı olarak gelir. */
const sutunlar = (tablo: YanHakTablosu, on = "x"): string => ["id", ...YANHAK_ALANLARI[tablo].map((a) => a.alan)].map((a) => (TARIHLER.has(a) ? `to_char(${on}.${a}, 'YYYY-MM-DD') AS ${a}` : `${on}.${a}`)).join(", ");
const cevir = <T>(r: Kayit): T => { for (const [a, v] of Object.entries(r)) if (v != null && (a === "id" || a.endsWith("_id") || a.endsWith("_kurus") || a === "kidem_ay")) r[a] = Number(v); return r as T; };

/** Girdiyi alan tanımına göre denetler; bilinmeyen alan reddedilir, türe uymayan alan boşaltılır. */
function duzelt(tablo: YanHakTablosu, veri: unknown): Kayit {
  const g = dogrula(z.record(z.string(), z.unknown()), veri);
  const tanim = YANHAK_ALANLARI[tablo];
  const bilinmeyen = Object.keys(g).find((a) => !tanim.some((t) => t.alan === a));
  if (bilinmeyen) throw hata422(`Bilinmeyen alan: ${bilinmeyen}`);
  const s: Kayit = {};
  for (const a of tanim) {
    let v = g[a.alan];
    if (typeof v === "string") v = v.trim();
    if (!yanHakAlaniGecerli(a, g.tur)) v = null;
    if (v === "" || v === undefined || v === null) v = a.varsayilan === undefined ? null : a.tip === "sayi" ? Number(a.varsayilan) : a.varsayilan;
    if (v === null) { if (a.zorunlu && !(a.tip === "secim" && !yanHakAlaniGecerli(a, g.tur))) throw hata422(`${a.ad} gerekli`); s[a.alan] = null; continue; }
    const kural: z.ZodType = a.tip === "tarih" ? tarihT : a.tip === "secim" ? z.enum(a.secenekler as [string, ...string[]]) : a.tip === "metin" ? z.string().max(200) : a.tip === "uzun" ? z.string().max(2000)
      : a.tip === "sayi" ? z.number().int().min(0).max(600) : a.tip === "tutar" ? z.number().int().min(a.eksiOlur ? -1e12 : 0).max(1e12) : idT;
    const r = kural.safeParse(v);
    if (!r.success) throw hata422(`${a.ad} geçersiz`);
    s[a.alan] = r.data;
  }
  if (s.bitis && String(s.bitis) < String(s.baslangic)) throw hata422("Bitiş, başlangıçtan önce olamaz");
  return s;
}

async function varlikKapisi(q: Istemci, k: Kimlik, id: number, kilitle = false): Promise<{ firma_id: number; kod: string }> {
  const v = (await q.query<{ firma_id: number; kod: string }>(`SELECT firma_id, kod FROM yanhak_varlik WHERE id = $1${kilitle ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!v || !firmaErisimi(k, Number(v.firma_id))) throw yok();
  return { firma_id: Number(v.firma_id), kod: v.kod };
}
async function kisiKapisi(q: Istemci, k: Kimlik, id: number): Promise<{ firmaId: number; giris: string; cikis: string | null }> {
  const p = (await q.query<{ f: number; giris: string; cikis: string | null }>("SELECT firma_id AS f, to_char(ise_giris,'YYYY-MM-DD') AS giris, to_char(isten_cikis,'YYYY-MM-DD') AS cikis FROM personel WHERE id = $1", [id])).rows[0];
  if (!p || !firmaErisimi(k, Number(p.f))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  return { firmaId: Number(p.f), giris: p.giris, cikis: p.cikis };
}
const tumFirmaKapisi = (k: Kimlik, m: string): void => { if (!k.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", m); };
const destekKapisi = (k: Kimlik, firmaId: unknown): void => { if (firmaId == null) tumFirmaKapisi(k, "Bütün firmaları kapsayan desteği yalnız bütün firmalara yetkili kullanıcı değiştirir"); else firmaKapisi(k, Number(firmaId)); };

/** Tabloya özgü kurallar ve firma kapsamı. `s` yazılacak satırdır; gerekirse burada tamamlanır. */
async function denetle(q: Istemci, k: Kimlik, tablo: YanHakTablosu, s: Kayit, id: number | null): Promise<void> {
  switch (tablo) {
    case "varlik":
      firmaKapisi(k, s.firma_id as number);
      s.kod = String(s.kod).toLocaleUpperCase("tr-TR").replace(/\s+/g, " ");
      if (String(s.kod).length > 40) throw hata422("Plaka / hat no en çok 40 karakter olabilir");
      await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`yanhak-varlik|${s.tur}|${s.kod}`]);
      // Aynı plaka ya da hat başka firmaya geçebilir; tarihleri çakışmamalı
      if ((await q.query("SELECT 1 FROM yanhak_varlik WHERE tur = $1 AND kod = $2 AND id IS DISTINCT FROM $3 AND baslangic <= COALESCE($5::date, 'infinity') AND COALESCE(bitis, 'infinity') >= $4::date", [s.tur, s.kod, id, s.baslangic, s.bitis])).rowCount)
        throw new HttpHatasi(409, "cakisma", `${s.kod} bu tarihlerde zaten kayıtlı. Başka firmaya geçtiyse önce eski kayda bitiş tarihi verin.`);
      return;
    case "zimmet": {
      const v = await varlikKapisi(q, k, s.varlik_id as number, true);
      const p = await kisiKapisi(q, k, s.personel_id as number);
      if (p.cikis && String(s.baslangic) > p.cikis) throw hata422(`Kişi ${gosterTarih(p.cikis)} tarihinde ayrılmış; zimmet daha sonra başlayamaz`);
      const c = (await q.query<{ ad: string; firma_id: number; bas: string; bit: string | null }>(
        `SELECT p.ad || ' ' || p.soyad AS ad, p.firma_id, to_char(z.baslangic,'YYYY-MM-DD') AS bas, to_char(z.bitis,'YYYY-MM-DD') AS bit FROM yanhak_zimmet z JOIN personel p ON p.id = z.personel_id
          WHERE z.varlik_id = $1 AND z.id IS DISTINCT FROM $2 AND z.baslangic <= COALESCE($4::date, 'infinity') AND COALESCE(z.bitis, 'infinity') >= $3::date LIMIT 1`, [s.varlik_id, id, s.baslangic, s.bitis])).rows[0];
      if (c) throw new HttpHatasi(409, "cakisma", `${v.kod} bu tarihlerde ${firmaErisimi(k, Number(c.firma_id)) ? c.ad : "başka bir firmanın çalışanı"} üzerinde (${gosterTarih(c.bas)} – ${c.bit ? gosterTarih(c.bit) : "sürüyor"}). Önce o zimmete bitiş tarihi verin.`);
      return;
    }
    case "gider":
      await varlikKapisi(q, k, s.varlik_id as number);
      if (!s.tutar_kurus) throw hata422("Tutar sıfır olamaz");
      return;
    case "hak":
      await kisiKapisi(q, k, s.personel_id as number);
      if (s.tur === "SAĞLIK" && s.odeme === "NAKİT") throw hata422("Sağlık sigortası nakit ödenemez");
      if (s.calisan_kurus != null && Number(s.calisan_kurus) > Number(s.tutar_kurus)) throw hata422("Çalışan payı tutardan büyük olamaz");
      if ((await q.query("SELECT 1 FROM yanhak_hak WHERE personel_id = $1 AND tur = $2 AND baslangic = $3 AND COALESCE(plan,'') = COALESCE($4,'') AND id IS DISTINCT FROM $5", [s.personel_id, s.tur, s.baslangic, s.plan, id])).rowCount)
        throw new HttpHatasi(409, "cakisma", "Bu kişide aynı tür, plan ve başlangıçla kayıt var");
      if (s.odeme === "NAKİT") {
        const c = (await q.query<{ bas: string; bit: string | null }>(
          `SELECT to_char(baslangic,'YYYY-MM-DD') AS bas, to_char(bitis,'YYYY-MM-DD') AS bit FROM yanhak_hak WHERE personel_id = $1 AND tur = $2 AND odeme = 'NAKİT' AND id IS DISTINCT FROM $3
              AND baslangic <= COALESCE($5::date, 'infinity') AND COALESCE(bitis, 'infinity') >= $4::date LIMIT 1`, [s.personel_id, s.tur, id, s.baslangic, s.bitis])).rows[0];
        if (c) throw new HttpHatasi(409, "cakisma", `Bu kişide aynı tarihlerde başka bir nakit kayıt var (${gosterTarih(c.bas)} – ${c.bit ? gosterTarih(c.bit) : "sürüyor"}); ikisi birden bordroya önerilirdi. Önce o kayda bitiş tarihi verin.`);
      }
      return;
    case "zeyil": await kisiKapisi(q, k, s.personel_id as number); return;
    case "destek":
      destekKapisi(k, s.firma_id);
      if (s.odeme === "NAKİT" && !s.kalem) throw hata422("Nakit ödemede bordro kalemi seçin");
      if (s.odeme !== "NAKİT") s.kalem = null;
      return;
    case "destek_kisi": {
      const d = (await q.query<{ firma_id: number | null; tur: string }>("SELECT firma_id, tur FROM yanhak_destek WHERE id = $1", [s.destek_id])).rows[0];
      if (!d) throw yok();
      const p = await kisiKapisi(q, k, s.personel_id as number);
      if (d.firma_id != null && Number(d.firma_id) !== p.firmaId) throw hata422("Kişi bu desteğin firmasında değil");
      if ((await q.query("SELECT 1 FROM yanhak_destek_kisi WHERE destek_id = $1 AND personel_id = $2 AND id IS DISTINCT FROM $3", [s.destek_id, s.personel_id, id])).rowCount) throw new HttpHatasi(409, "cakisma", "Kişi listede zaten var");
      return;
    }
    case "kural": tumFirmaKapisi(k, "Hak kuralları bütün firmalar içindir; değiştirmek için bütün firmalara yetki gerekir");
  }
}

/** Var olan satır (kilitli) ve firma kapsamı denetimi. */
async function eskiKayit(q: Istemci, k: Kimlik, tablo: YanHakTablosu, id: number): Promise<Kayit> {
  const e = (await q.query<Kayit>(`SELECT ${sutunlar(tablo)} FROM yanhak_${tablo} x WHERE x.id = $1 FOR UPDATE`, [id])).rows[0];
  if (!e) throw yok();
  cevir(e);
  if (tablo === "varlik") { if (!firmaErisimi(k, e.firma_id as number)) throw yok(); }
  else if (tablo === "destek") destekKapisi(k, e.firma_id);
  else if (tablo === "kural") tumFirmaKapisi(k, "Hak kurallarını değiştirmek için bütün firmalara yetki gerekir");
  else if (e.varlik_id != null) await varlikKapisi(q, k, e.varlik_id as number);
  else await kisiKapisi(q, k, e.personel_id as number);
  return e;
}

type YazSonucu = { id: number; sonuc: "YENİ" | "DEĞİŞİR" | "AYNI"; degisen?: string };
const goster = (a: YanHakAlani, v: unknown): string => (v == null ? "boş" : a.tip === "tutar" ? (Number(v) / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 }) : a.tip === "tarih" ? gosterTarih(String(v)) : a.tip === "firma" ? "başka firma" : String(v));
/** Ekler ya da değiştirir; değişen yoksa yazmaz. `ek`: tanımda olmayan sütun (gider sırası). `koru`: verilmeyen alan eski değerinde kalır (Excel). */
async function yazTx(...a: Parameters<typeof yazIc>): Promise<YazSonucu> {
  // Veritabanı kısıtına takılan girdi anlaşılır hata olur; Excel'de yalnız o satırı düşürür
  try { return await yazIc(...a); } catch (e) { throw pgHatasi(e); }
}
async function yazIc(q: Istemci, c: Ctx, tablo: YanHakTablosu, id: number | null, veri: unknown, ek: Record<string, number> = {}, koru = false): Promise<YazSonucu> {
  const k = c.kimlik!;
  const eski = id === null ? null : await eskiKayit(q, k, tablo, id);
  if (eski) for (const a of ["varlik_id", "destek_id"]) if (eski[a] != null && Number((veri as Kayit)?.[a]) !== eski[a]) throw hata422("Kayıt başka bir varlığa ya da desteğe taşınamaz");
  const s = duzelt(tablo, eski && koru ? { ...Object.fromEntries(YANHAK_ALANLARI[tablo].map((t) => [t.alan, eski[t.alan]])), ...(veri as Kayit) } : veri);
  await denetle(q, k, tablo, s, id);
  if (tablo === "destek" && eski && s.firma_id !== eski.firma_id && (await q.query("SELECT 1 FROM yanhak_destek_kisi WHERE destek_id = $1 LIMIT 1", [id])).rowCount) throw new HttpHatasi(409, "bagli-kayit", "Kişisi olan desteğin firması değiştirilemez; yeni destek açın");
  if (tablo === "varlik" && eski && s.firma_id !== eski.firma_id && (await q.query("SELECT 1 FROM yanhak_gider WHERE varlik_id = $1 UNION ALL SELECT 1 FROM yanhak_zimmet WHERE varlik_id = $1 LIMIT 1", [id])).rowCount)
    throw new HttpHatasi(409, "bagli-kayit", "Gideri ya da zimmeti olan kaydın firması değiştirilemez; geçmiş ayların maliyeti öbür firmaya kayardı. Bu kayda bitiş tarihi verip yeni firmada yeni kayıt açın.");
  if (eski && Object.keys(s).every((a) => s[a] === eski[a])) return { id: id!, sonuc: "AYNI" };
  const yaz = { ...s, ...(eski ? {} : ek) }, adlar = Object.keys(yaz), degerler = Object.values(yaz);
  if (!eski && tablo === "gider" && (await q.query("SELECT 1 FROM yanhak_gider WHERE varlik_id = $1 AND tarih = $2 AND tur = $3 AND tutar_kurus = $4 AND COALESCE(belge_no,'') = COALESCE($5,'') AND sira = $6",
    [s.varlik_id, s.tarih, s.tur, s.tutar_kurus, s.belge_no, ek.sira ?? 1])).rowCount) throw new HttpHatasi(409, "cakisma", "Aynı tarih, tür, tutar ve belge no ile gider var; gerçekten ikinci bir giderse belge no yazın");
  const yeniId = eski
    ? (await q.query(`UPDATE yanhak_${tablo} SET ${adlar.map((a, i) => `${a} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [id, ...degerler]), id!)
    : Number((await q.query<{ id: number }>(`INSERT INTO yanhak_${tablo} (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, degerler)).rows[0]!.id);
  if (tablo === "destek" && eski && s.birim_kurus !== eski.birim_kurus) {
    // Yeni tutar, teslim edilmemiş ve elle değiştirilmemiş kişilere de uygulanır
    const r = await q.query<{ id: number }>("UPDATE yanhak_destek_kisi SET hak_kurus = $2, guncelleme = now() WHERE destek_id = $1 AND hak_kurus = $3 AND teslim IS NULL RETURNING id", [id, s.birim_kurus, eski.birim_kurus]);
    if (r.rowCount) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yanhak_destek", kayitId: yeniId, islem: "GÜNCELLE", olay: "KISI_TUTARI", eski: { hak_kurus: eski.birim_kurus }, yeni: { hak_kurus: s.birim_kurus, kisiler: r.rows.map((x) => Number(x.id)) }, ip: c.ip });
  }
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: `yanhak_${tablo}`, kayitId: yeniId, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ?? undefined, yeni: s, ip: c.ip });
  return eski ? { id: yeniId, sonuc: "DEĞİŞİR", degisen: YANHAK_ALANLARI[tablo].filter((t) => s[t.alan] !== eski[t.alan]).map((t) => `${t.ad}: ${goster(t, eski[t.alan])} → ${goster(t, s[t.alan])}`).join(", ") } : { id: yeniId, sonuc: "YENİ" };
}

/* ------------------------------------------------------------------ Okuma */
async function ayOku(db: Havuz, k: Kimlik, yil: number, ay: number): Promise<YanHakGirdisi & { uyarilar: string[] }> {
  const [bas, son] = aySiniri(yil, ay), f = firmaSuzgeci(k), bugun = bugunMetni();
  const oku = async <T>(sql: string, p: unknown[] = [f]): Promise<T[]> => (await db.query<Kayit>(sql, p)).rows.map((r) => cevir<T>(r));
  const FV = "($1::bigint[] IS NULL OR v.firma_id = ANY($1::bigint[]))", FP = "($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[]))";
  const [varliklar, zimmetler, giderler, haklar, zeyiller, destekler, destekKisileri, kurallar] = await Promise.all([
    oku<YanHakGirdisi["varliklar"][number]>(`SELECT ${sutunlar("varlik", "v")} FROM yanhak_varlik v WHERE ${FV} ORDER BY v.tur, v.kod COLLATE "tr-TR-x-icu"`),
    oku<YanHakGirdisi["zimmetler"][number]>(`SELECT ${sutunlar("zimmet")} FROM yanhak_zimmet x JOIN yanhak_varlik v ON v.id = x.varlik_id WHERE ${FV} ORDER BY x.varlik_id, x.baslangic DESC`),
    oku<YanHakGirdisi["giderler"][number]>(`SELECT ${sutunlar("gider")} FROM yanhak_gider x JOIN yanhak_varlik v ON v.id = x.varlik_id WHERE ${FV} AND x.tarih BETWEEN $2 AND $3 ORDER BY x.tarih, x.id`, [f, bas, son]),
    oku<YanHakGirdisi["haklar"][number]>(`SELECT ${sutunlar("hak")} FROM yanhak_hak x JOIN personel p ON p.id = x.personel_id WHERE ${FP} ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", x.tur, x.baslangic DESC`),
    oku<YanHakGirdisi["zeyiller"][number]>(`SELECT ${sutunlar("zeyil")} FROM yanhak_zeyil x JOIN personel p ON p.id = x.personel_id WHERE ${FP} ORDER BY x.tarih DESC, x.id DESC`),
    oku<YanHakDestek>(`SELECT ${sutunlar("destek", "v")} FROM yanhak_destek v WHERE v.firma_id IS NULL OR ${FV} ORDER BY v.tarih DESC, v.id DESC`),
    oku<YanHakGirdisi["destekKisileri"][number]>(`SELECT ${sutunlar("destek_kisi")} FROM yanhak_destek_kisi x JOIN personel p ON p.id = x.personel_id WHERE ${FP} ORDER BY x.destek_id, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`),
    oku<YanHakGirdisi["kurallar"][number]>(`SELECT ${sutunlar("kural")} FROM yanhak_kural x ORDER BY x.tur, x.baslangic DESC, x.id`, []),
  ]);
  const gecen = [...new Set([...zimmetler, ...haklar, ...zeyiller, ...destekKisileri].map((x) => x.personel_id))];
  const kisiler = (await db.query<Kayit>(
    `SELECT p.id AS "personelId", p.ad || ' ' || p.soyad AS ad, p.sicil_no AS "sicilNo", p.firma_id AS "firmaId", f.kod AS "firmaKod", l.birim, l.ad AS lokasyon, COALESCE(g.ad, p.gorev) AS gorev,
            to_char(p.ise_giris,'YYYY-MM-DD') AS giris, to_char(COALESCE(p.kidem_baslangic, p.ise_giris),'YYYY-MM-DD') AS "kidemBaslangic", to_char(p.isten_cikis,'YYYY-MM-DD') AS cikis
       FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
      WHERE ${FP} AND (p.isten_cikis IS NULL OR p.isten_cikis >= LEAST($2::date, $3::date) OR p.id = ANY($4::bigint[]))
      ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, [f, bas, bugun, gecen])).rows
    .map((r) => ({ ...r, personelId: Number(r.personelId), firmaId: Number(r.firmaId) }) as unknown as YanHakGirdisi["kisiler"][number]);

  // Günlük tutarlı hak olan firmaların puantajı
  const uyarilar: string[] = [], gunler: YanHakGirdisi["gunler"] = {};
  const kisi = new Map(kisiler.map((x) => [x.personelId, x]));
  const gunluk = new Map<number, string>();
  for (const h of haklar) if (h.sekil === "GÜNLÜK" && h.baslangic <= son && (!h.bitis || h.bitis >= bas)) { const p = kisi.get(h.personel_id); if (p) gunluk.set(p.firmaId, p.firmaKod); }
  for (const [firmaId, kod] of gunluk) {
    const p = izinVar(k, "puantaj.oku") ? await fiiliGunler(db, k, firmaId, yil, ay, bugunIstanbul()) : null;
    gunler[firmaId] = p?.sonGun ? Object.fromEntries(p.gunler) : null;
    if (!p) uyarilar.push(`${kod}: puantaj görme izniniz yok; günlük tutarlar hesaplanmadı.`);
    else if (!p.sonGun) uyarilar.push(`${kod}: bu ayın puantajı yok; günlük tutarlar hesaplanmadı.`);
    else if (!p.ayBitti || p.sonGun < p.gunSayisi) uyarilar.push(`${kod}: puantaj ${p.sonGun}. güne kadar dolu; günlük tutarlar ay sonunda değişir.`);
  }
  return { yil, ay, bugun, kisiler, varliklar, zimmetler, giderler, haklar, zeyiller, destekler, destekKisileri, kurallar, gunler, uyarilar };
}

/* ------------------------------------------------------------------ Excel */
interface ExcelSutunu { baslik: string; alan: YanHakAlani }
const HAK_KISI: YanHakAlani[] = [{ alan: "_firma", ad: "Firma kodu", tip: "metin", ipucu: "Aynı sicil birden çok firmada varsa gerekir" }, { alan: "_sicil", ad: "Sicil no", tip: "metin", zorunlu: true }];
function excelSutunlari(tur: YanHakExcelTuru): ExcelSutunu[] {
  const l = YANHAK_ALANLARI[tur].filter((a) => !["firma", "personel", "bagli"].includes(a.tip));
  const alanlar: YanHakAlani[] = tur === "varlik"
    ? [{ alan: "_firma", ad: "Firma kodu", tip: "metin", zorunlu: true }, ...l, { alan: "_sicil", ad: "Zimmetli sicil no", tip: "metin" }, { alan: "_zimmet", ad: "Zimmet başlangıcı", tip: "tarih", ipucu: "Boşsa varlığın başlangıcı" }]
    : tur === "gider" ? [{ alan: "_kod", ad: "Plaka / hat no", tip: "metin", zorunlu: true }, ...l] : [...HAK_KISI, ...l];
  return alanlar.map((alan) => ({ baslik: alan.ad, alan }));
}
const hucre = (a: YanHakAlani, h: IceHucre): string | number => {
  const r = hucreCoz({ alan: a.alan, ad: a.ad, tip: a.tip === "uzun" ? "metin" : a.tip === "sayi" ? "tamsayi" : a.tip as "metin" | "tarih" | "tutar" | "secim", eksiOlur: a.eksiOlur, secenekler: a.secenekler?.map((deger) => ({ deger, esler: [] })) }, h);
  if (!r.tamam) throw hata422(`${a.ad}: ${r.hata}`);
  return r.deger;
};
/** Bulunan kişi: sicil (ve verilmişse firma kodu) ile; çalışan kayıt, yoksa en yeni kayıt seçilir. */
async function kisiBul(q: Istemci, k: Kimlik, firmaKod: string | null, sicil: string): Promise<number> {
  const r = (await q.query<{ id: number; firma_id: number }>(
    `SELECT DISTINCT ON (p.firma_id) p.id, p.firma_id FROM personel p JOIN firma f ON f.id = p.firma_id
      WHERE p.sicil_no = $1 AND ($2::text IS NULL OR lower(f.kod) = lower($2)) AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[])) ORDER BY p.firma_id, (p.isten_cikis IS NULL) DESC, p.id DESC`, [sicil, firmaKod, firmaSuzgeci(k)])).rows;
  if (!r.length) throw hata422(`Sicil ${sicil} bulunamadı`);
  if (r.length > 1) throw hata422(`Sicil ${sicil} birden çok firmada var; firma kodunu yazın`);
  return Number(r[0]!.id);
}

/** Satırları sırayla yazar. Hatalı satır yalnız kendini geri alır. Ön izleme aynı işi yapıp tamamını geri alır, böylece ikisi hiç ayrışmaz. */
async function excelIsle(q: Istemci, c: Ctx, tur: YanHakExcelTuru, kaynak: IceKaynak): Promise<YanHakExcelSonucu["satirlar"]> {
  const k = c.kimlik!, basliklar = kaynak.basliklar.map((b) => sade(String(b ?? "")));
  const sutun = excelSutunlari(tur).map((s) => ({ ...s, i: basliklar.indexOf(sade(s.baslik)) }));
  const eksik = sutun.filter((s) => s.alan.zorunlu && !s.alan.varsayilan && s.i < 0);
  if (eksik.length) throw hata422(`Sütun bulunamadı: ${eksik.map((s) => s.baslik).join(", ")}. Boş şablonu indirip kullanın.`);
  const sonuc: YanHakExcelSonucu["satirlar"] = [], ayniGider = new Map<string, number>();
  for (const satir of kaynak.satirlar) {
    if (satir.h.every((h) => bosMu(h))) continue;
    const v: Kayit = {};
    let konu = "";
    await q.query("SAVEPOINT satir");
    try {
      for (const s of sutun) { const h = s.i < 0 ? null : satir.h[s.i]; if (!bosMu(h)) v[s.alan.alan] = hucre(s.alan, h!); }
      konu = String(v._kod ?? v.kod ?? v._sicil ?? "");
      const { _firma, _sicil, _zimmet, _kod, ...kayit } = v;
      const firmaKod = _firma ? String(_firma) : null;
      let r: YazSonucu;
      if (tur === "varlik") {
        const f = (await q.query<{ id: number }>("SELECT id FROM firma WHERE lower(kod) = lower($1)", [firmaKod])).rows[0];
        if (!f) throw hata422(`Firma kodu bulunamadı: ${firmaKod ?? "boş"}`);
        const kod = String(kayit.kod ?? "").trim().toLocaleUpperCase("tr-TR").replace(/\s+/g, " ");
        const m = (await q.query<{ id: number }>("SELECT id FROM yanhak_varlik WHERE tur = $1 AND kod = $2 AND firma_id = $3 AND baslangic <= COALESCE($5::date, 'infinity') AND COALESCE(bitis, 'infinity') >= COALESCE($4::date, '-infinity') ORDER BY (baslangic = $4::date) DESC, baslangic DESC LIMIT 1", [kayit.tur, kod, Number(f.id), kayit.baslangic ?? null, kayit.bitis ?? null])).rows[0];
        r = await yazTx(q, c, "varlik", m ? Number(m.id) : null, { ...kayit, firma_id: Number(f.id) }, {}, true);
        if (_sicil) {
          const personelId = await kisiBul(q, k, null, String(_sicil)).catch(() => kisiBul(q, k, firmaKod, String(_sicil)));
          const acik = (await q.query<{ personel_id: number }>("SELECT personel_id FROM yanhak_zimmet WHERE varlik_id = $1 AND bitis IS NULL", [r.id])).rows[0];
          if (Number(acik?.personel_id) !== personelId) { await yazTx(q, c, "zimmet", null, { varlik_id: r.id, personel_id: personelId, baslangic: _zimmet ?? kayit.baslangic ?? (await q.query<{ b: string }>("SELECT to_char(baslangic,'YYYY-MM-DD') AS b FROM yanhak_varlik WHERE id = $1", [r.id])).rows[0]!.b }); if (r.sonuc !== "YENİ") r = { ...r, sonuc: "DEĞİŞİR", degisen: [r.degisen, `Zimmetli sicil: ${_sicil}`].filter(Boolean).join(", ") }; }
        }
      } else if (tur === "gider") {
        const kod = String(_kod ?? "").trim().toLocaleUpperCase("tr-TR").replace(/\s+/g, "");
        const hepsi = (await q.query<{ id: number; icinde: boolean }>("SELECT id, COALESCE(baslangic <= $3::date AND COALESCE(bitis, 'infinity') >= $3::date, FALSE) AS icinde FROM yanhak_varlik WHERE replace(kod, ' ', '') = $1 AND ($2::bigint[] IS NULL OR firma_id = ANY($2::bigint[]))", [kod, firmaSuzgeci(k), kayit.tarih ?? null])).rows;
        // Firma değiştiren araçta gider, o tarihte geçerli kayda yazılır
        const icinde = hepsi.filter((x) => x.icinde), m = icinde.length ? icinde : hepsi;
        if (m.length !== 1) throw hata422(m.length ? `${_kod} birden çok kayıtta var ve gider tarihi hangisine ait belli değil; gideri ekrandan girin` : `${_kod ?? "Boş plaka"} kayıtlı değil; önce varlığı ekleyin`);
        const varlikId = Number(m[0]!.id), a = JSON.stringify([varlikId, kayit.tarih, kayit.tur, kayit.tutar_kurus, kayit.belge_no ?? ""]), sira = (ayniGider.get(a) ?? 0) + 1;
        ayniGider.set(a, sira);
        await varlikKapisi(q, k, varlikId);
        const var_ = (await q.query("SELECT 1 FROM yanhak_gider WHERE varlik_id = $1 AND tarih = $2 AND tur = $3 AND tutar_kurus = $4 AND COALESCE(belge_no,'') = $5 AND sira = $6", [varlikId, kayit.tarih, kayit.tur, kayit.tutar_kurus, kayit.belge_no ?? "", sira])).rowCount;
        r = var_ ? { id: 0, sonuc: "AYNI" } : await yazTx(q, c, "gider", null, { ...kayit, varlik_id: varlikId }, { sira });
      } else {
        const personelId = await kisiBul(q, k, firmaKod, String(_sicil ?? ""));
        const m = (await q.query<{ id: number }>("SELECT id FROM yanhak_hak WHERE personel_id = $1 AND tur = $2 AND baslangic = $3 AND COALESCE(plan,'') = COALESCE($4,'')", [personelId, kayit.tur ?? null, kayit.baslangic ?? null, kayit.plan ?? null])).rows[0];
        r = await yazTx(q, c, "hak", m ? Number(m.id) : null, { ...kayit, personel_id: personelId }, {}, true);
      }
      await q.query("RELEASE SAVEPOINT satir");
      sonuc.push({ satir: satir.no, durum: r.sonuc, konu, hata: null, ...(r.degisen ? { degisen: r.degisen } : {}) });
    } catch (ham) {
      const e = pgHatasi(ham);
      if (!(e instanceof HttpHatasi)) throw e;
      await q.query("ROLLBACK TO SAVEPOINT satir");
      sonuc.push({ satir: satir.no, durum: "HATA", konu, hata: e.message });
    }
  }
  return sonuc;
}
const excelOzet = (anahtar: string, dosya: string, satirlar: YanHakExcelSonucu["satirlar"]): YanHakExcelSonucu => {
  const say = (d: string) => satirlar.filter((s) => s.durum === d).length;
  return { anahtar, dosya, satirlar, yeni: say("YENİ"), degisir: say("DEĞİŞİR"), ayni: say("AYNI"), hatali: say("HATA") };
};
class GeriAl extends Error {}

/* ------------------------------------------------------------------ Kanallar */
export const yanHakKanallari = {
  async ay(c: Ctx, a: unknown[]): Promise<YanHakAyi> {
    const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a), k = c.kimlik!, f = firmaSuzgeci(k);
    const { gunler, uyarilar, ...g } = await ayOku(c.db, k, yil, ay);
    const multinet = izinVar(k, "multinet.oku") ? (await c.db.query<{ firma_id: number; birim: LokasyonBirim; kurus: string }>(
      `SELECT y.firma_id, COALESCE(l.birim, 'MAĞAZA') AS birim, SUM(y.kurus) AS kurus
         FROM (SELECT firma_id, personel_id, yuklenecek_kurus AS kurus FROM yemek_yukleme WHERE yil = $1 AND ay = $2 AND durum = 'ONAYLI'
               UNION ALL SELECT firma_id, personel_id, tutar_kurus FROM multinet_ek WHERE yil = $1 AND ay = $2 AND durum = 'ONAYLI') y
         JOIN personel p ON p.id = y.personel_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE $3::bigint[] IS NULL OR y.firma_id = ANY($3::bigint[]) GROUP BY 1, 2`, [yil, ay, f])).rows
      .map((r) => ({ firmaId: Number(r.firma_id), birim: r.birim, kurus: Number(r.kurus) })) : [];
    const o = (await c.db.query<{ durum: string; n: number }>("SELECT durum, count(*)::int AS n FROM modul_onerisi WHERE kaynak_modul = $1 AND yil = $2 AND ay = $3 AND ($4::bigint[] IS NULL OR firma_id = ANY($4::bigint[])) GROUP BY durum", [MODUL, yil, ay, f])).rows;
    const say = (d: string) => o.find((x) => x.durum === d)?.n ?? 0;
    return { ...g, ...yanHakHesapla({ ...g, gunler }), multinet, uyarilar, oneri: { bekleyen: say("onerildi"), onayli: say("onaylandi") } };
  },

  async kaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [tablo, id, veri] = dogrula(z.tuple([tabloT, idT.nullable(), z.unknown()]), a);
    return islem(c.db, async (q) => (await yazTx(q, c, tablo, id, veri)).id);
  },

  async sil(c: Ctx, a: unknown[]): Promise<null> {
    const [tablo, id] = dogrula(z.tuple([tabloT, idT]), a), k = c.kimlik!;
    await islem(c.db, async (q) => {
      const eski = await eskiKayit(q, k, tablo, id);
      if (tablo === "varlik" && (await q.query("SELECT 1 FROM yanhak_zimmet WHERE varlik_id = $1 UNION ALL SELECT 1 FROM yanhak_gider WHERE varlik_id = $1 LIMIT 1", [id])).rowCount)
        throw new HttpHatasi(409, "bagli-kayit", "Zimmeti ya da gideri olan varlık silinmez; bitiş tarihi verin");
      if (tablo === "destek") eski.kisiler = (await q.query("SELECT personel_id, hak_kurus, kullanilan_kurus, to_char(teslim,'YYYY-MM-DD') AS teslim FROM yanhak_destek_kisi WHERE destek_id = $1", [id])).rows;
      await q.query(`DELETE FROM yanhak_${tablo} WHERE id = $1`, [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: `yanhak_${tablo}`, kayitId: id, islem: "SİL", eski, ip: c.ip });
    });
    return null;
  },

  /** İşten ayrılanda açık kalan zimmet ya da hakkı çıkış tarihinde kapatır. */
  async kapat(c: Ctx, a: unknown[]): Promise<number> {
    const [liste] = dogrula(z.tuple([z.array(z.object({ tablo: z.enum(["zimmet", "hak"]), id: idT }).strict()).min(1).max(5000)]), a), k = c.kimlik!;
    return islem(c.db, async (q) => {
      let n = 0;
      for (const { tablo, id } of liste) {
        const eski = await eskiKayit(q, k, tablo, id), p = await kisiKapisi(q, k, eski.personel_id as number);
        if (!p.cikis || (eski.bitis && String(eski.bitis) <= p.cikis)) continue;
        if (String(eski.baslangic) > p.cikis) throw hata422("Kayıt, çıkış tarihinden sonra başlamış; kapatmak yerine silin ya da düzeltin");
        await q.query(`UPDATE yanhak_${tablo} SET bitis = $2, guncelleme = now() WHERE id = $1`, [id, p.cikis]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: `yanhak_${tablo}`, kayitId: id, islem: "GÜNCELLE", olay: "CIKISTA_KAPANDI", eski: { bitis: eski.bitis }, yeni: { bitis: p.cikis }, ip: c.ip });
        n++;
      }
      return n;
    });
  },

  /** Desteğin tarihinde çalışan, kıdem ve birim şartını sağlayan ve listede olmayan kişileri ekler. */
  async destekDoldur(c: Ctx, a: unknown[]): Promise<number> {
    const [id] = dogrula(z.tuple([idT]), a), k = c.kimlik!;
    return islem(c.db, async (q) => {
      const d = (await q.query<{ firma_id: number | null }>("SELECT firma_id FROM yanhak_destek WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!d || (d.firma_id != null && !firmaErisimi(k, Number(d.firma_id)))) throw yok();
      const r = await q.query<{ personel_id: number }>(
        `INSERT INTO yanhak_destek_kisi (destek_id, personel_id, hak_kurus)
         SELECT d.id, p.id, d.birim_kurus FROM yanhak_destek d JOIN personel p ON (d.firma_id IS NULL OR p.firma_id = d.firma_id) LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
          WHERE d.id = $1 AND ($2::bigint[] IS NULL OR p.firma_id = ANY($2::bigint[])) AND p.ise_giris <= d.tarih AND (p.isten_cikis IS NULL OR p.isten_cikis >= d.tarih)
            AND COALESCE(p.kidem_baslangic, p.ise_giris) + make_interval(months => d.kidem_ay) <= d.tarih AND (d.birim IS NULL OR COALESCE(l.birim, 'DİĞER') = d.birim)
         ON CONFLICT (destek_id, personel_id) DO NOTHING RETURNING personel_id`, [id, firmaSuzgeci(k)]);
      if (r.rowCount) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yanhak_destek", kayitId: id, islem: "GÜNCELLE", olay: "KISI_EKLENDI", yeni: { personelIdler: r.rows.map((x) => Number(x.personel_id)) }, ip: c.ip });
      return r.rowCount ?? 0;
    });
  },

  /** Seçilen kişilerin teslim tarihini yazar (null: teslimi geri alır). */
  async destekTeslim(c: Ctx, a: unknown[]): Promise<number> {
    const [id, idler, tarih] = dogrula(z.tuple([idT, z.array(idT).min(1).max(20000), tarihT.nullable()]), a), k = c.kimlik!;
    return islem(c.db, async (q) => {
      const once = new Map((await q.query<{ id: number; t: string | null }>("SELECT id, to_char(teslim,'YYYY-MM-DD') AS t FROM yanhak_destek_kisi WHERE destek_id = $1 AND id = ANY($2::bigint[]) FOR UPDATE", [id, idler])).rows.map((x) => [Number(x.id), x.t]));
      const r = await q.query<{ id: number }>(
        `UPDATE yanhak_destek_kisi x SET teslim = $3, guncelleme = now() FROM personel p
          WHERE x.destek_id = $1 AND x.id = ANY($2::bigint[]) AND p.id = x.personel_id AND x.teslim IS DISTINCT FROM $3::date AND ($4::bigint[] IS NULL OR p.firma_id = ANY($4::bigint[])) RETURNING x.id`, [id, idler, tarih, firmaSuzgeci(k)]);
      if (r.rowCount) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yanhak_destek", kayitId: id, islem: "GÜNCELLE", olay: "TESLIM", eski: { kisiler: r.rows.map((x) => ({ id: Number(x.id), teslim: once.get(Number(x.id)) ?? null })) }, yeni: { teslim: tarih, kisiler: r.rows.map((x) => Number(x.id)) }, ip: c.ip });
      return r.rowCount ?? 0;
    });
  },

  async sablon(_c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string }> {
    const [tur] = dogrula(z.tuple([excelTurT]), a);
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Liste", { views: [{ state: "frozen", ySplit: 1 }] }), bilgi = wb.addWorksheet("Açıklama");
    const s = excelSutunlari(tur);
    ws.columns = s.map((x) => ({ header: x.baslik, width: Math.max(14, x.baslik.length + 3), style: { numFmt: x.alan.tip === "tarih" ? "dd.mm.yyyy" : x.alan.tip === "tutar" ? "#,##0.00" : "@" } }));
    ws.getRow(1).font = { bold: true };
    s.forEach((x, i) => { if (x.alan.secenekler) for (let r = 2; r <= 1000; r++) ws.getCell(r, i + 1).dataValidation = { type: "list", allowBlank: true, formulae: [`"${x.alan.secenekler.join(",")}"`] }; });
    bilgi.columns = [{ header: "Sütun", width: 28 }, { header: "Zorunlu", width: 10 }, { header: "Açıklama", width: 90 }];
    bilgi.getRow(1).font = { bold: true };
    for (const x of s) bilgi.addRow([x.baslik, x.alan.zorunlu && !x.alan.varsayilan ? "Evet" : "", [x.alan.secenekler?.join(", "), x.alan.turler ? `Yalnız ${x.alan.turler.join(", ")}` : null, x.alan.ipucu].filter(Boolean).join(". ")]);
    return { dosyaAdi: `Yan haklar ${{ varlik: "araç ve GSM", gider: "giderler", hak: "yol sağlık lojman" }[tur]} şablonu.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64") };
  },

  async excelOku(c: Ctx, a: unknown[]): Promise<YanHakExcelSonucu> {
    const [tur, yol] = dogrula(z.tuple([excelTurT, z.string()]), a), k = c.kimlik!;
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "yanhak");
    let kaynak: IceKaynak;
    try { kaynak = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 300_000); } finally { await g.bitir(); }
    kaynak.dosya = g.dosyaAdi;
    const anahtar = `yanhak:${tur}:${yol}`;
    sakla(k.kullaniciId, anahtar, 0, kaynak);
    let satirlar: YanHakExcelSonucu["satirlar"] = [];
    await islem(c.db, async (q) => { satirlar = await excelIsle(q, c, tur, kaynak); throw new GeriAl(); }).catch((e) => { if (!(e instanceof GeriAl)) throw e; });
    return excelOzet(anahtar, kaynak.dosya, satirlar);
  },

  async excelUygula(c: Ctx, a: unknown[]): Promise<YanHakExcelSonucu> {
    const [tur, anahtar] = dogrula(z.tuple([excelTurT, z.string()]), a);
    if (!anahtar.startsWith(`yanhak:${tur}:`)) throw hata422("Dosya başka bir liste için okunmuştu; yeniden seçin");
    const kaynak = getir(c.kimlik!.kullaniciId, anahtar, 0);
    return excelOzet(anahtar, kaynak.dosya, await islem(c.db, (q) => excelIsle(q, c, tur, kaynak)));
  },

  /** Bordrodan ödenmeyen yan hakları firma × tür × birim toplamıyla Konsolide Maliyet'e yazar. */
  async maliyeteAktar(c: Ctx, a: unknown[]): Promise<{ yazilan: number; atlanan: string[] }> {
    const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a), k = c.kimlik!;
    const g = await ayOku(c.db, k, yil, ay), { satirlar } = yanHakHesapla(g);
    const firmaKod = new Map((await c.db.query<{ id: number; kod: string }>("SELECT id, kod FROM firma")).rows.map((r) => [Number(r.id), r.kod]));
    const anahtar = (s: { firmaId: number; tur: string; birim: string }) => `${s.firmaId}|${s.tur}|${s.birim}`;
    // Günü bilinmeyen kişi varsa yalnız o firma, tür ve birimin toplamı aktarılmaz
    const eksikGun = new Map(satirlar.filter((s) => s.kaynak === "hak" && !s.bordroKalemi && s.uyari).map((s) => [anahtar(s), s]));
    const atlanan = [...eksikGun.values()].map((s) => `${firmaKod.get(s.firmaId)} ${s.tur} ${s.birim}: puantaj günü olmadığı için aktarılmadı`);
    const hedef = new Map<string, { firmaId: number; tur: string; birim: LokasyonBirim; kurus: number; iade: number }>();
    for (const s of satirlar) {
      const an = anahtar(s);
      if (s.bordroKalemi || eksikGun.has(an)) continue;
      const h = hedef.get(an) ?? { firmaId: s.firmaId, tur: s.tur, birim: s.birim, kurus: 0, iade: 0 };
      h.kurus += s.kurus; h.iade += s.iadeKurus; hedef.set(an, h);
    }
    return islem(c.db, async (q) => {
      const mevcut = new Map((await q.query<{ firma_id: number; tur: string; birim: LokasyonBirim; toplam_kurus: number; indirim_kurus: number; aciklama: string | null }>(
        "SELECT firma_id, tur, birim, toplam_kurus, indirim_kurus, aciklama FROM maliyet_yan_hak WHERE yil = $1 AND ay = $2 AND tur = ANY($3) AND ($4::bigint[] IS NULL OR firma_id = ANY($4::bigint[])) FOR UPDATE", [yil, ay, YANHAK_MALIYET_TURLERI, firmaSuzgeci(k)])).rows
        .map((r) => [`${r.firma_id}|${r.tur}|${r.birim}`, r]));
      // Önceki aktarımdan kalıp artık tutarı olmayan satır sıfırlanır
      for (const [an, m] of mevcut) if (!hedef.has(an) && m.aciklama === KAYNAK_NOTU && !eksikGun.has(an)) hedef.set(an, { firmaId: Number(m.firma_id), tur: m.tur, birim: m.birim, kurus: 0, iade: 0 });
      let yazilan = 0;
      for (const [an, h] of hedef) {
        const m = mevcut.get(an);
        if (m && m.aciklama !== KAYNAK_NOTU) { atlanan.push(`${firmaKod.get(h.firmaId)} ${h.tur} ${h.birim}: elle girilmiş kayıt var, değiştirilmedi`); continue; }
        if (h.iade > h.kurus) atlanan.push(`${firmaKod.get(h.firmaId)} ${h.tur} ${h.birim}: iade giderden büyük; net 0 yazıldı`);
        if (m ? Number(m.toplam_kurus) === h.kurus && Number(m.indirim_kurus) === h.iade : !h.kurus && !h.iade) continue;
        await yanHakKaydet(q, k, c.ip, { firmaId: h.firmaId, yil, ay, tur: h.tur, birim: h.birim, toplamKurus: h.kurus, indirimKurus: h.iade, aciklama: KAYNAK_NOTU });
        yazilan++;
      }
      return { yazilan, atlanan };
    });
  },

  /** Nakit verilen hakları Aylık Bordro'ya net ödeme olarak önerir. Kesinti önermez (ceza, limit aşımı: AÇIK). */
  async bordroyaOner(c: Ctx, a: unknown[]): Promise<{ onerilen: number; atlanan: string[] }> {
    const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a), k = c.kimlik!, y = { kullanici: k.kullaniciAdi, ip: c.ip };
    const g = await ayOku(c.db, k, yil, ay), { satirlar } = yanHakHesapla(g), aybitti = g.bugun > aySiniri(yil, ay)[1];
    const firmaKod = new Map((await c.db.query<{ id: number; kod: string }>("SELECT id, kod FROM firma")).rows.map((r) => [Number(r.id), r.kod]));
    const yeni = bordroOnerisi(satirlar), sorunlu = new Map<string, { firmaId: number; neden: string }>();
    // Tutarı kesin olmayan kişi önerilmez; onaylı tutarına da dokunulmaz
    for (const s of satirlar) if (s.bordroKalemi && s.personelId !== null) {
      const neden = s.uyari ?? (s.gun !== null && !aybitti ? "ay bitmeden günlük tutar önerilmez" : null);
      if (neden) sorunlu.set(`${s.personelId}|${s.bordroKalemi}`, { firmaId: s.firmaId, neden });
    }
    const kesin = (x: { personelId: number; kalem: string }) => !sorunlu.has(`${x.personelId}|${x.kalem}`);
    return islem(c.db, async (q) => {
      const eski = (await q.query<{ firma_id: number; personel_id: number; kalem: string; net_kurus: number; durum: string }>(
        "SELECT firma_id, personel_id, kalem, net_kurus, durum FROM modul_onerisi WHERE kaynak_modul = $1 AND yil = $2 AND ay = $3 AND durum IN ('onerildi', 'onaylandi') AND ($4::bigint[] IS NULL OR firma_id = ANY($4::bigint[]))", [MODUL, yil, ay, firmaSuzgeci(k)])).rows;
      const atlanan: string[] = [];
      let onerilen = 0;
      for (const f of new Set([...yeni.map((x) => x.firmaId), ...eski.map((x) => Number(x.firma_id)), ...[...sorunlu.values()].map((x) => x.firmaId)])) {
        if (await ayKilitli(q, f, yil, ay)) { atlanan.push(`${firmaKod.get(f)}: bordro kilitli`); continue; }
        const gonder = degisenOneriler(yeni.filter((x) => x.firmaId === f && kesin(x)), eski.filter((x) => Number(x.firma_id) === f && x.durum === "onaylandi").map((o) => ({ firmaId: f, personelId: Number(o.personel_id), kalem: o.kalem, netKurus: Number(o.net_kurus) })).filter(kesin));
        const nedenler = new Map<string, number>();
        for (const x of sorunlu.values()) if (x.firmaId === f) nedenler.set(x.neden, (nedenler.get(x.neden) ?? 0) + 1);
        for (const [neden, n] of nedenler) atlanan.push(`${firmaKod.get(f)}: ${n} kişi önerilmedi (${neden})`);
        const b = (await q.query<{ id: number; surum: number }>("INSERT INTO yanhak_bordro (firma_id, yil, ay) VALUES ($1,$2,$3) ON CONFLICT (firma_id, yil, ay) DO UPDATE SET surum = yanhak_bordro.surum + 1 RETURNING id, surum", [f, yil, ay])).rows[0]!;
        onerilen += await oner(q, { modul: MODUL, id: Number(b.id), surum: Number(b.surum) }, gonder.map((x) => ({ ...x, yil, ay })), y);
      }
      return { onerilen, atlanan };
    });
  },
};
