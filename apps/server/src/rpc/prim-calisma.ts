/** İkramiye ve Merkez – Depo prim çalışmaları (`prim:calisma*`): kişi listesi, akıllı kurallar, maliyet, kıyas, bütçe, Excel ve bordroya öneri. Mağaza Primleri gibi bütün firmaları kapsar. */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import {
  KIST_IZIN_TURLERI,
  PRIM_CALISMA_KALEMI,
  PRIM_DONEM_AYLARI,
  PRIM_YUVARLAMA_ADIMLARI,
  calisilanGunHesapla,
  hakEdisAraligi,
  primCalismaTutariDetay,
  type ButceHedefi,
  type KistIzinTuru,
  type PrimCalismaKisisi,
  type PrimCalismaKopyaGirdisi,
  type PrimCalismaKurallari,
  type PrimCalismaOzeti,
  type PrimCalismaSecenekleri,
  type PrimCalismaTuru,
  type PrimCalismasi,
  type PrimCiktiSecenek,
  type PrimExcelOnizleme,
  type PrimMaliyetAnalizi,
  type PrimSenaryoKiyasSonucu,
  type PrimYuvarlamaAdimi,
} from "@bordro/db/prim-calisma";
import { tamAy } from "@bordro/db/ucret-zam";
import type { Harf } from "@bordro/db/ucret-bant";
import { aySiniri, YANHAK_BIRIMLERI } from "@bordro/db/yan-hak-kayit";
import type { LokasyonBirim } from "@bordro/db/tipler";
import { z } from "zod";
import { degisenOneriler, oner, oneriGeriCek, type Yapan } from "../bordro/modul-onerisi.js";
import { bordroBazNetUcretleri, bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { butceOlcegiCoz, maliyetHesapla, senaryoKiyasla } from "../prim/calisma-analiz.js";
import { calismaExcelOku, calismaExcelUygula, calismaSablonOlustur, calismaSunumCiktisi } from "../prim/calisma-cikti.js";
import { merkezDepoLokasyonlari } from "../prim/servis.js";
import type { Ctx } from "../sunucu.js";
import { GOREV_ANAHTARI, notSql } from "./gorev-anahtar.js";
import { ayT, dogrula, idT, yilT } from "./multinet-kart.js";

export const PRIM_CALISMA_MODULU = "primcalisma";
const turT = z.enum(["IKRAMIYE", "MERKEZ_DEPO"]);
const kurusT = z.number().int().min(0).max(1e11);
const idlerT = z.array(idT).min(1).max(20_000);
const birimT = z.enum(YANHAK_BIRIMLERI as unknown as [LokasyonBirim, ...LokasyonBirim[]]);
const izinTuruT = z.enum(KIST_IZIN_TURLERI as unknown as [KistIzinTuru, ...KistIzinTuru[]]);
const yuvT = z.number().int().refine((v): v is PrimYuvarlamaAdimi => (PRIM_YUVARLAMA_ADIMLARI as readonly number[]).includes(v), "Geçersiz yuvarlama adımı");
const donemAyT = z.number().int().refine((v): v is 1 | 3 | 6 | 12 => (PRIM_DONEM_AYLARI as readonly number[]).includes(v), "Hak ediş süresi 1, 3, 6 veya 12 ay olmalı");
const yuzdeCarpanT = z.number().int().min(0).max(500);
const donemT = z.object({ yil: yilT, ay: ayT }).strict();
const butceHedefT = z.object({ tur: z.enum(["NET", "MALIYET"]), tutarKurus: z.number().int().min(1).max(1e12) }).strict();

const kurallarT = z.object({
  kist: z.object({
    etkin: z.boolean(),
    donemAy: donemAyT,
    izinDus: z.boolean(),
    izinTurleri: z.array(izinTuruT).max(3),
  }).strict().optional(),
  kidemBasamaklari: z.array(z.object({ minAy: z.number().int().min(0).max(600), yuzde: yuzdeCarpanT }).strict()).max(12)
    .refine((l) => new Set(l.map((x) => x.minAy)).size === l.length, "Kıdem basamaklarında aynı ay değeri iki kez olamaz")
    .transform((l) => [...l].sort((a, b) => a.minAy - b.minAy))
    .optional(),
  performansNotu: z.object({
    etkin: z.boolean(),
    yil: yilT,
    carpanlar: z.object({ A: yuzdeCarpanT, B: yuzdeCarpanT, C: yuzdeCarpanT, D: yuzdeCarpanT, YOK: yuzdeCarpanT }).strict(),
  }).strict().optional(),
  birimOranlari: z.record(birimT, yuzdeCarpanT).optional(),
  kademeCarpanlari: z.record(z.string().trim().min(1).max(20), yuzdeCarpanT).optional(),
  tabanKurus: kurusT.nullable().optional(),
  tavanKurus: kurusT.nullable().optional(),
  yuvarlamaKurus: yuvT.optional(),
  olcekOnBinde: z.number().int().min(1).max(100_000).nullable().optional(),
  butceHedef: butceHedefT.nullable().optional(),
  brutUcretliNetCevir: z.boolean().optional(),
}).strict().refine((k) => k.tabanKurus == null || k.tavanKurus == null || k.tabanKurus <= k.tavanKurus, "Taban tutar tavan tutardan büyük olamaz");

const girdiT = z.object({
  tur: turT,
  ad: z.string().trim().min(1).max(120),
  yil: yilT,
  ay: ayT,
  yontem: z.enum(["SABIT", "MAAS", "ELLE"]),
  sabitKurus: kurusT.nullable(),
  maasYuzde: z.number().int().min(1).max(1000).nullable(),
  aciklama: z.string().trim().max(1000).nullable().transform((a) => a || null),
  senaryo: z.boolean().optional().default(false),
  kurallar: kurallarT.optional().default({}),
}).strict()
  .transform((g) => ({ ...g, sabitKurus: g.yontem === "SABIT" ? g.sabitKurus : null, maasYuzde: g.yontem === "MAAS" ? g.maasYuzde : null }))
  .refine((g) => g.yontem !== "SABIT" || !!g.sabitKurus, "Kişi başı tutarı yazın")
  .refine((g) => g.yontem !== "MAAS" || !!g.maasYuzde, "Yüzdeyi yazın");

const kapsamT = z.object({
  firmaId: idT.nullable(),
  birim: birimT.nullable(),
  kidemAy: z.number().int().min(0).max(600),
  lokasyonIdler: z.array(idT).max(500).optional(),
  gorevler: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
  kademeKodlari: z.array(z.string().trim().min(1).max(20)).max(100).optional(),
  sadeceAktif: z.boolean().optional(),
  personelIdler: z.array(idT).max(20_000).optional(),
}).strict();

const kopyaT = z.object({
  ad: z.string().trim().min(1).max(120),
  yil: yilT,
  ay: ayT,
  senaryo: z.boolean(),
  kisileriKopyala: z.boolean(),
  elleTutarlariKopyala: z.boolean(),
}).strict();

const ciktiSecenekT = z.object({
  maliyetDahil: z.boolean().optional(),
  kiyasIdler: z.array(idT).max(6).optional(),
}).strict().optional();

const degisimT = z.object({
  performans: z.number().int().min(0).max(300).optional(),
  elleKurus: kurusT.nullable().optional(),
  notu: z.string().trim().max(500).nullable().optional(),
}).strict().refine((d) => Object.keys(d).length > 0, "Değişiklik yok");

type Q = Pick<Istemci, "query">;
interface Satir {
  id: number; tur: PrimCalismaTuru; ad: string; yil: number; ay: number;
  yontem: PrimCalismaOzeti["yontem"]; sabit_kurus: number | null; maas_yuzde: number | null;
  aciklama: string | null; durum: PrimCalismaOzeti["durum"]; surum: number;
  senaryo: boolean; kurallar: PrimCalismaKurallari | null;
}

const nn = (x: unknown) => (x == null ? null : Number(x));
const cevir = (r: Satir) => ({
  id: Number(r.id), tur: r.tur, ad: r.ad, yil: r.yil, ay: r.ay,
  yontem: r.yontem, sabitKurus: nn(r.sabit_kurus), maasYuzde: r.maas_yuzde,
  aciklama: r.aciklama, durum: r.durum, surum: r.surum,
  senaryo: Boolean(r.senaryo),
  kurallar: (r.kurallar ?? {}) as PrimCalismaKurallari,
});

const kapi = (c: Ctx): Yapan => {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Prim çalışması bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
  return { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip };
};

const kariyerIzinKontrol = (c: Ctx, kurallar?: PrimCalismaKurallari) => {
  if (kurallar?.performansNotu?.etkin && !izinVar(c.kimlik!, "kariyer.oku")) {
    throw new HttpHatasi(403, "kariyer-izni-yok", "Performans notuna göre ikramiye kuralı için Kariyer görme izni gerekir");
  }
};

async function bul(q: Q, id: number, kilitle = false) {
  const r = (await q.query<Satir>(`SELECT * FROM prim_ozel_calisma WHERE id = $1${kilitle ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
  return cevir(r);
}

/** Çalışmalar ve kişileri tek okumada. `oneri`: kişinin bu çalışmadan giden en son önerisi. */
async function oku(q: Q, kosul: string, deger: unknown, kariyerOkur = true): Promise<PrimCalismasi[]> {
  const l = (await q.query<Satir>(`SELECT * FROM prim_ozel_calisma WHERE ${kosul} ORDER BY yil DESC, ay DESC, id DESC`, [deger])).rows.map(cevir);
  if (!l.length) return [];
  const kisiler = (await q.query<Record<string, unknown>>(
    `SELECT k.*, p.ad || ' ' || p.soyad AS ad, p.sicil_no, f.kod AS firma_kod, l.birim, l.ad AS lokasyon, COALESCE(g.ad, p.gorev) AS gorev,
            to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis, o.durum AS oneri
       FROM prim_ozel_kisi k JOIN personel p ON p.id = k.personel_id JOIN firma f ON f.id = k.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
       LEFT JOIN (SELECT DISTINCT ON (kaynak_id, personel_id) kaynak_id, personel_id, durum FROM modul_onerisi WHERE kaynak_modul = '${PRIM_CALISMA_MODULU}' AND kaynak_id = ANY($1::bigint[]) AND durum <> 'dustu' ORDER BY kaynak_id, personel_id, kaynak_surum DESC, id DESC) o ON o.kaynak_id = k.calisma_id AND o.personel_id = k.personel_id
      WHERE k.calisma_id = ANY($1::bigint[]) ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, [l.map((c) => c.id)])).rows;
  const grup = new Map<number, Record<string, unknown>[]>();
  for (const k of kisiler) { const id = Number(k.calisma_id), g = grup.get(id); if (g) g.push(k); else grup.set(id, [k]); }
  return l.map((c) => {
    const harfGoster = kariyerOkur || Boolean(c.kurallar.performansNotu?.etkin);
    const ks = (grup.get(c.id) ?? []).map((r): PrimCalismaKisisi => {
      const k = {
        ucretKurus: nn(r.ucret_kurus),
        performans: Number(r.performans),
        elleKurus: nn(r.elle_kurus),
        kidemAy: nn(r.kidem_ay),
        calisilanGun: nn(r.calisilan_gun),
        donemGun: nn(r.donem_gun),
        dusulenIzinGun: Number(r.dusulen_izin_gun ?? 0),
        birim: r.birim as LokasyonBirim | null,
        kademeKod: r.kademe_kod as string | null,
        performansHarf: harfGoster ? (r.performans_harf as Harf | null) : null,
      };
      const detay = primCalismaTutariDetay(c, k);
      return {
        ...k,
        personelId: Number(r.personel_id),
        ad: r.ad as string,
        sicilNo: r.sicil_no as string | null,
        firmaId: Number(r.firma_id),
        firmaKod: r.firma_kod as string,
        lokasyon: r.lokasyon as string | null,
        gorev: r.gorev as string | null,
        notu: r.notu as string | null,
        brutUcretMi: Boolean(r.brut_ucret_mi),
        istenCikis: r.isten_cikis as string | null,
        tutarKurus: detay.tutarKurus,
        hesapOzeti: detay.hesapOzeti,
        oneri: r.oneri as PrimCalismaKisisi["oneri"],
      };
    });
    const say = (d: string) => ks.filter((k) => k.oneri === d).length;
    return {
      ...c,
      kisiler: ks,
      kisiSayisi: ks.length,
      eksikSayisi: ks.filter((k) => k.tutarKurus === null).length,
      toplamKurus: ks.reduce((t, k) => t + (k.tutarKurus ?? 0), 0),
      oneri: { bekleyen: say("onerildi"), onayli: say("onaylandi"), reddedilen: say("reddedildi") + say("geri_alindi") },
    };
  });
}

const listele = async (q: Q, tur: PrimCalismaTuru, kariyerOkur: boolean): Promise<PrimCalismaOzeti[]> =>
  (await oku(q, "tur = $1", tur, kariyerOkur))
    .filter((c) => kariyerOkur || !c.kurallar.performansNotu?.etkin)
    .map(({ kisiler: _k, ...o }) => o);

/** Karşılama ekranındaki bloklar için türün özeti (yalnız resmî çalışmalar). */
export async function calismaOzeti(q: Q, tur: PrimCalismaTuru): Promise<{ calismaSayisi: number; sonDonem: { yil: number; ay: number } | null; toplamKurus: number; kisiSayisi: number }> {
  const l = (await listele(q, tur, true)).filter((c) => !c.senaryo);
  const son = l[0] ? { yil: l[0].yil, ay: l[0].ay } : null;
  const s = l.filter((c) => c.yil === son?.yil && c.ay === son.ay);
  return {
    calismaSayisi: l.length,
    sonDonem: son,
    toplamKurus: s.reduce((t, c) => t + c.toplamKurus, 0),
    kisiSayisi: s.reduce((t, c) => t + c.kisiSayisi, 0),
  };
}

/** İki YYYY-MM-DD aralığını sıralayıp birleştirerek tekil takvim günü sayısını hesaplar. */
function tekilAralikGunSayisi(araliklar: Array<[string, string]>): number {
  if (!araliklar.length) return 0;
  const sirali = [...araliklar].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const gun = (bas: string, son: string): number => {
    const [y1, m1, g1] = bas.split("-").map(Number) as [number, number, number];
    const [y2, m2, g2] = son.split("-").map(Number) as [number, number, number];
    return Math.floor((Date.UTC(y2, m2 - 1, g2) - Date.UTC(y1, m1 - 1, g1)) / 86_400_000) + 1;
  };
  const ertesi = (t: string): string => {
    const [y, m, g] = t.split("-").map(Number) as [number, number, number];
    const d = new Date(Date.UTC(y, m - 1, g + 1));
    return d.toISOString().slice(0, 10);
  };
  let toplam = 0;
  let [curBas, curSon] = sirali[0]!;
  for (let i = 1; i < sirali.length; i++) {
    const [b, s] = sirali[i]!;
    if (b <= ertesi(curSon)) {
      if (s > curSon) curSon = s;
    } else {
      toplam += gun(curBas, curSon);
      curBas = b;
      curSon = s;
    }
  }
  return toplam + gun(curBas, curSon);
}

/**
 * Kişilerin çalışma anlık verilerini (ücret, brüt->net, kıdem, kıst gün, izin, kademe, performans notu) tek seferde tazeler.
 * `performans_notu.not_aciklamasi` hiçbir zaman okunmaz.
 */
async function kisiVerileriniTazele(
  q: Istemci,
  c: { id: number; yil: number; ay: number; kurallar: PrimCalismaKurallari },
  seciliIdler?: Set<number>,
  notlariOku = true,
): Promise<{
  ucretFarklari: Array<{ personelId: number; eskiUcret: number | null; yeniUcret: number | null }>;
  degisenKisiSayisi: number;
}> {
  const donemAy = c.kurallar.kist?.donemAy ?? 12;
  const aralik = hakEdisAraligi(c.yil, c.ay, donemAy);
  const [, aySonu] = aySiniri(c.yil, c.ay);
  const izinTurleri = c.kurallar.kist?.izinDus && c.kurallar.kist.izinTurleri.length ? c.kurallar.kist.izinTurleri : [];
  const notYili = c.kurallar.performansNotu?.yil ?? c.yil - 1;
  const brutCevir = Boolean(c.kurallar.brutUcretliNetCevir);

  const l = (await q.query<{
    personel_id: number; firma_id: number; ucret_kurus: number | null;
    brut_ucret_mi: boolean; kidem_ay: number | null; calisilan_gun: number | null;
    donem_gun: number | null; dusulen_izin_gun: number; kademe_kod: string | null; performans_harf: Harf | null;
    tahakkuk_sekli: string; ucret_sekli: string; kart_ucret: number | null;
    ise_giris: string; isten_cikis: string | null; kidem_baslangic: string;
    yeni_kademe_kod: string | null; harf: Harf | null;
  }>(
    `SELECT k.personel_id::int AS personel_id, k.firma_id::int AS firma_id, k.ucret_kurus,
            k.brut_ucret_mi, k.kidem_ay, k.calisilan_gun, k.donem_gun, k.dusulen_izin_gun, k.kademe_kod, k.performans_harf,
            p.tahakkuk_sekli, p.ucret_sekli, CASE WHEN p.ucret_kurus > 0 THEN p.ucret_kurus END AS kart_ucret,
            to_char(p.ise_giris, 'YYYY-MM-DD') AS ise_giris,
            to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis,
            to_char(COALESCE(p.kidem_baslangic, p.ise_giris), 'YYYY-MM-DD') AS kidem_baslangic,
            uk.kod AS yeni_kademe_kod,
            ${notlariOku ? "pn.harf" : "NULL::text AS harf"}
       FROM prim_ozel_kisi k
       JOIN personel p ON p.id = k.personel_id
       LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
       LEFT JOIN gorev_kademesi gk ON gk.gorev_anahtar = ${GOREV_ANAHTARI}
       LEFT JOIN ucret_kademesi uk ON uk.id = gk.kademe_id
       ${notlariOku ? notSql("pn", "x.yil = $2") : ""}
      WHERE k.calisma_id = $1`,
    notlariOku ? [c.id, notYili] : [c.id],
  )).rows;

  const hedefler = seciliIdler ? l.filter((x) => seciliIdler.has(x.personel_id)) : l;
  if (!hedefler.length) return { ucretFarklari: [], degisenKisiSayisi: 0 };

  // İzin kesişim aralıkları (tek toplu sorgu; istihdam aralığıyla kırpılır, çakışmalar birleştirilir)
  const izinMap = new Map<number, number>();
  if (izinTurleri.length) {
    const izRows = (await q.query<{ personel_id: number; bas: string; bit: string }>(
      `SELECT i.personel_id::int AS personel_id,
              to_char(GREATEST(i.baslangic, $2::date, p.ise_giris), 'YYYY-MM-DD') AS bas,
              to_char(LEAST(i.bitis, $3::date, COALESCE(p.isten_cikis, $3::date)), 'YYYY-MM-DD') AS bit
         FROM personel_izni i
         JOIN personel p ON p.id = i.personel_id
        WHERE i.personel_id = ANY($1::bigint[]) AND i.kullanim = 'İZİN'
          AND i.tur = ANY($4::text[]) AND i.baslangic IS NOT NULL AND i.bitis IS NOT NULL
          AND i.baslangic <= $3::date AND i.bitis >= $2::date
          AND GREATEST(i.baslangic, $2::date, p.ise_giris) <= LEAST(i.bitis, $3::date, COALESCE(p.isten_cikis, $3::date))`,
      [hedefler.map((x) => x.personel_id), aralik.bas, aralik.son, izinTurleri],
    )).rows;
    const gruplar = new Map<number, Array<[string, string]>>();
    for (const r of izRows) {
      const gl = gruplar.get(r.personel_id) ?? [];
      gl.push([r.bas, r.bit]);
      gruplar.set(r.personel_id, gl);
    }
    for (const [pid, gl] of gruplar) izinMap.set(pid, tekilAralikGunSayisi(gl));
  }

  // Firma bazında bordro ücretleri ve gerekirse brüt/günlük -> baz net çevirisi
  const firmalar = new Set(hedefler.map((x) => x.firma_id));
  const bordroNet = new Map<number, number | null>();
  const brutIdlerFirma = new Map<number, number[]>();
  for (const x of hedefler) {
    if (brutCevir && (x.tahakkuk_sekli !== "NET" || x.ucret_sekli !== "AYLIK")) {
      const fl = brutIdlerFirma.get(x.firma_id) ?? [];
      fl.push(x.personel_id);
      brutIdlerFirma.set(x.firma_id, fl);
    }
  }
  for (const f of firmalar) {
    for (const s of (await bordroGetir(q, f, c.yil, c.ay)).satirlar) {
      if (s.istihdamId === null) {
        bordroNet.set(s.personelId, s.tahakkukSekli === "NET" && s.ucretSekli === "AYLIK" && s.ucretKurus ? s.ucretKurus : null);
      }
    }
  }
  const brutBazNet = new Map<number, number>();
  if (brutCevir) {
    for (const [f, ids] of brutIdlerFirma) {
      for (const [pid, net] of await bordroBazNetUcretleri(q, f, c.yil, c.ay, ids)) {
        brutBazNet.set(pid, net);
      }
    }
  }

  const farklar: Array<{ personelId: number; eskiUcret: number | null; yeniUcret: number | null }> = [];
  let degisenKisiSayisi = 0;
  const pidler: number[] = [];
  const ucretler: Array<number | null> = [];
  const brutMuArr: boolean[] = [];
  const kidemler: number[] = [];
  const calisilanlar: number[] = [];
  const donemler: number[] = [];
  const izinler: number[] = [];
  const kademeler: Array<string | null> = [];
  const harfler: Array<string | null> = [];

  for (const x of hedefler) {
    const netAylik = x.tahakkuk_sekli === "NET" && x.ucret_sekli === "AYLIK";
    let yeniUcret: number | null;
    let brutMi = false;
    if (netAylik) {
      yeniUcret = bordroNet.has(x.personel_id) ? bordroNet.get(x.personel_id)! : nn(x.kart_ucret);
    } else if (brutCevir) {
      yeniUcret = brutBazNet.get(x.personel_id) ?? null;
      brutMi = yeniUcret !== null;
    } else {
      yeniUcret = null;
    }
    const eskiUcret = nn(x.ucret_kurus);
    const yeniKidem = tamAy(x.kidem_baslangic, aySonu);
    const yeniCalisilan = calisilanGunHesapla(x.ise_giris, x.isten_cikis, aralik.bas, aralik.son);
    const yeniDonem = aralik.toplamGun;
    const yeniIzin = Math.min(yeniCalisilan, izinMap.get(x.personel_id) ?? 0);
    const yeniKademe = x.yeni_kademe_kod;
    const yeniHarf = notlariOku ? x.harf : x.performans_harf;

    if (eskiUcret !== yeniUcret) farklar.push({ personelId: x.personel_id, eskiUcret, yeniUcret });
    const kisiDegisti =
      eskiUcret !== yeniUcret ||
      Boolean(x.brut_ucret_mi) !== brutMi ||
      nn(x.kidem_ay) !== yeniKidem ||
      nn(x.calisilan_gun) !== yeniCalisilan ||
      nn(x.donem_gun) !== yeniDonem ||
      Number(x.dusulen_izin_gun ?? 0) !== yeniIzin ||
      (x.kademe_kod ?? null) !== (yeniKademe ?? null) ||
      (notlariOku && (x.performans_harf ?? null) !== (x.harf ?? null));
    if (kisiDegisti) degisenKisiSayisi++;

    pidler.push(x.personel_id);
    ucretler.push(yeniUcret);
    brutMuArr.push(brutMi);
    kidemler.push(yeniKidem);
    calisilanlar.push(yeniCalisilan);
    donemler.push(yeniDonem);
    izinler.push(yeniIzin);
    kademeler.push(yeniKademe);
    harfler.push(notlariOku ? x.harf : yeniHarf);
  }

  await q.query(
    `UPDATE prim_ozel_kisi k
        SET ucret_kurus = x.ucret,
            brut_ucret_mi = x.brut_mi,
            kidem_ay = x.kidem_ay,
            calisilan_gun = x.calisilan_gun,
            donem_gun = x.donem_gun,
            dusulen_izin_gun = x.izin_gun,
            kademe_kod = x.kademe_kod,
            performans_harf = CASE WHEN $11::boolean THEN x.harf ELSE k.performans_harf END
       FROM unnest($2::bigint[], $3::bigint[], $4::boolean[], $5::int[], $6::int[], $7::int[], $8::int[], $9::text[], $10::text[])
            AS x(pid, ucret, brut_mi, kidem_ay, calisilan_gun, donem_gun, izin_gun, kademe_kod, harf)
      WHERE k.calisma_id = $1 AND k.personel_id = x.pid`,
    [c.id, pidler, ucretler, brutMuArr, kidemler, calisilanlar, donemler, izinler, kademeler, harfler, notlariOku],
  );
  return { ucretFarklari: farklar, degisenKisiSayisi };
}

/**
 * "Net ücretin yüzdesi" için kişinin çalışma ayındaki net aylık ücreti: önce o ayın bordrosu, bordroda yoksa kart.
 * `brutUcretliNetCevir` açıksa BRÜT/GÜNLÜK ücretli de baz net ücretiyle karşılaştırılır.
 */
async function ucretFarklari(
  q: Istemci,
  c: { id: number; yil: number; ay: number; kurallar: PrimCalismaKurallari },
): Promise<Array<{ personelId: number; eski: number | null; yeni: number | null }>> {
  const brutCevir = Boolean(c.kurallar.brutUcretliNetCevir);
  const l = (await q.query<{ personel_id: number; firma_id: number; ucret_kurus: number | null; tahakkuk_sekli: string; ucret_sekli: string; kart: number | null }>(
    `SELECT k.personel_id::int AS personel_id, k.firma_id::int AS firma_id, k.ucret_kurus, p.tahakkuk_sekli, p.ucret_sekli,
            CASE WHEN p.tahakkuk_sekli = 'NET' AND p.ucret_sekli = 'AYLIK' AND p.ucret_kurus > 0 THEN p.ucret_kurus END AS kart
       FROM prim_ozel_kisi k JOIN personel p ON p.id = k.personel_id WHERE k.calisma_id = $1`, [c.id])).rows;
  const bordro = new Map<number, number | null>();
  const brutFirmalar = new Map<number, number[]>();
  for (const x of l) {
    if (brutCevir && (x.tahakkuk_sekli !== "NET" || x.ucret_sekli !== "AYLIK")) {
      brutFirmalar.set(x.firma_id, [...(brutFirmalar.get(x.firma_id) ?? []), x.personel_id]);
    }
  }
  for (const f of new Set(l.map((x) => x.firma_id))) {
    for (const s of (await bordroGetir(q, f, c.yil, c.ay)).satirlar) {
      if (s.istihdamId === null) bordro.set(s.personelId, s.tahakkukSekli === "NET" && s.ucretSekli === "AYLIK" && s.ucretKurus ? s.ucretKurus : null);
    }
  }
  const brutNet = new Map<number, number>();
  if (brutCevir) {
    for (const [f, ids] of brutFirmalar) {
      for (const [pid, net] of await bordroBazNetUcretleri(q, f, c.yil, c.ay, ids)) brutNet.set(pid, net);
    }
  }
  return l.map((x) => {
    const netAylik = x.tahakkuk_sekli === "NET" && x.ucret_sekli === "AYLIK";
    const yeni = netAylik ? (bordro.has(x.personel_id) ? bordro.get(x.personel_id)! : nn(x.kart)) : (brutCevir ? (brutNet.get(x.personel_id) ?? null) : null);
    return { personelId: x.personel_id, eski: nn(x.ucret_kurus), yeni };
  }).filter((x) => x.eski !== x.yeni);
}

/** Çalışmayı değiştiren her işlem: kilitler, işi yapar, durumu taslağa çeker, denetim izi yazar. */
const degistir = <T>(c: Ctx, id: number, olay: string, is: (q: Istemci, k: Awaited<ReturnType<typeof bul>>, y: Yapan) => Promise<{ sonuc: T; yeni: Record<string, unknown> | null; eski?: Record<string, unknown> }>): Promise<T> => {
  const y = kapi(c);
  return islem(c.db, async (q) => {
    const r = await is(q, await bul(q, id, true), y);
    if (r.yeni) {
      const dusen = await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y);
      if (dusen) r.yeni = { ...r.yeni, dusenOneri: dusen };
      await q.query("UPDATE prim_ozel_calisma SET durum = 'TASLAK', guncelleme = now() WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "GÜNCELLE", olay, eski: r.eski, yeni: r.yeni, ip: y.ip });
    }
    return r.sonuc;
  });
};

export const primCalismaKanallari = {
  liste: async (c: Ctx, a: unknown[]): Promise<PrimCalismaOzeti[]> => {
    kapi(c);
    return listele(c.db as Havuz, dogrula(z.tuple([turT]), a)[0], izinVar(c.kimlik!, "kariyer.oku"));
  },

  getir: async (c: Ctx, a: unknown[]): Promise<PrimCalismasi> => {
    kapi(c);
    const [id] = dogrula(z.tuple([idT]), a);
    const temel = await bul(c.db as Havuz, id);
    kariyerIzinKontrol(c, temel.kurallar);
    return (await oku(c.db as Havuz, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
  },

  async kaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [id, g] = dogrula(z.tuple([idT.nullable(), girdiT]), a);
    const y = kapi(c);
    kariyerIzinKontrol(c, g.kurallar);
    const deger = [g.ad, g.yil, g.ay, g.yontem, g.sabitKurus, g.maasYuzde, g.aciklama, g.senaryo, JSON.stringify(g.kurallar)];
    const ayni = async (q: Q) => {
      if ((await q.query("SELECT 1 FROM prim_ozel_calisma WHERE tur = $1 AND yil = $2 AND ay = $3 AND ad = $4 AND id IS DISTINCT FROM $5", [g.tur, g.yil, g.ay, g.ad, id])).rowCount) {
        throw new HttpHatasi(409, "cakisma", "Bu ayda aynı adla çalışma var");
      }
    };
    if (id !== null) return degistir(c, id, "PRIM_CALISMA", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      if (k.tur !== g.tur) throw new HttpHatasi(422, "gecersiz-girdi", "Çalışmanın türü değiştirilemez");
      if ((k.yil !== g.yil || k.ay !== g.ay) && k.surum > 0) throw new HttpHatasi(409, "gonderildi", "Bordroya gönderilmiş çalışmanın ayı değiştirilemez; yeni çalışma açın");
      if ((k.yil !== g.yil || k.ay !== g.ay) && (await q.query("SELECT 1 FROM prim_ozel_kisi WHERE calisma_id = $1 LIMIT 1", [id])).rowCount) {
        throw new HttpHatasi(409, "kisi-var", "Listede kişi varken ay değiştirilemez (o ayda çalışanlar farklıdır). Önce kişileri çıkarın ya da yeni çalışma açın");
      }
      if (g.senaryo && k.surum > 0) {
        throw new HttpHatasi(409, "gonderildi", "Bordroya gönderilmiş çalışma senaryoya çevrilemez");
      }
      await ayni(q);
      await q.query(
        "UPDATE prim_ozel_calisma SET ad = $2, yil = $3, ay = $4, yontem = $5, sabit_kurus = $6, maas_yuzde = $7, aciklama = $8, senaryo = $9, kurallar = $10::jsonb WHERE id = $1",
        [id, ...deger],
      );
      const tazeleGerek =
        JSON.stringify(k.kurallar.kist ?? null) !== JSON.stringify(g.kurallar.kist ?? null) ||
        k.kurallar.performansNotu?.yil !== g.kurallar.performansNotu?.yil ||
        k.kurallar.performansNotu?.etkin !== g.kurallar.performansNotu?.etkin ||
        Boolean(k.kurallar.brutUcretliNetCevir) !== Boolean(g.kurallar.brutUcretliNetCevir);
      if (tazeleGerek) {
        await kisiVerileriniTazele(q, { id, yil: g.yil, ay: g.ay, kurallar: g.kurallar }, undefined, izinVar(c.kimlik!, "kariyer.oku"));
      }
      return { sonuc: id, eski: k, yeni: g };
    });
    return islem(c.db, async (q) => {
      await ayni(q);
      const yeni = Number((await q.query<{ id: number }>(
        "INSERT INTO prim_ozel_calisma (tur, ad, yil, ay, yontem, sabit_kurus, maas_yuzde, aciklama, senaryo, kurallar, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING id",
        [g.tur, ...deger, y.kullanici],
      )).rows[0]!.id);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: yeni, islem: "EKLE", yeni: g, ip: y.ip });
      return yeni;
    });
  },

  async sil(c: Ctx, a: unknown[]): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a), y = kapi(c);
    await islem(c.db, async (q) => {
      const k = await bul(q, id, true);
      kariyerIzinKontrol(c, k.kurallar);
      if ((await q.query("SELECT 1 FROM modul_onerisi WHERE kaynak_modul = $1 AND kaynak_id = $2 AND durum = 'onaylandi' LIMIT 1", [PRIM_CALISMA_MODULU, id])).rowCount) {
        throw new HttpHatasi(409, "onayli-oneri", "Bu çalışmadan bordroya onaylanmış tutar var. Önce Aylık Bordro'da onayı geri alın.");
      }
      const kisiler = (await q.query("SELECT personel_id, firma_id, ucret_kurus, performans, elle_kurus, notu FROM prim_ozel_kisi WHERE calisma_id = $1", [id])).rows;
      await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y);
      await q.query("DELETE FROM prim_ozel_calisma WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "SİL", eski: { ...k, kisiler }, ip: y.ip });
    });
    return null;
  },

  async kopyala(c: Ctx, a: unknown[]): Promise<number> {
    const [id, g] = dogrula(z.tuple([idT, kopyaT]), a) as [number, PrimCalismaKopyaGirdisi];
    const y = kapi(c);
    return islem(c.db, async (q) => {
      const k = await bul(q, id);
      kariyerIzinKontrol(c, k.kurallar);
      if ((await q.query("SELECT 1 FROM prim_ozel_calisma WHERE tur = $1 AND yil = $2 AND ay = $3 AND ad = $4", [k.tur, g.yil, g.ay, g.ad])).rowCount) {
        throw new HttpHatasi(409, "cakisma", "Hedef ayda aynı adla çalışma zaten var");
      }
      const yeniId = Number((await q.query<{ id: number }>(
        "INSERT INTO prim_ozel_calisma (tur, ad, yil, ay, yontem, sabit_kurus, maas_yuzde, aciklama, senaryo, kurallar, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING id",
        [k.tur, g.ad, g.yil, g.ay, k.yontem, k.sabitKurus, k.maasYuzde, k.aciklama, g.senaryo, JSON.stringify(k.kurallar), y.kullanici],
      )).rows[0]!.id);
      if (g.kisileriKopyala) {
        const kariyerOkur = izinVar(c.kimlik!, "kariyer.oku");
        await q.query(
          `INSERT INTO prim_ozel_kisi (calisma_id, personel_id, firma_id, ucret_kurus, performans, elle_kurus, notu, kidem_ay, calisilan_gun, donem_gun, dusulen_izin_gun, kademe_kod, performans_harf, brut_ucret_mi)
           SELECT $2, personel_id, firma_id, ucret_kurus, performans, CASE WHEN $3::boolean THEN elle_kurus ELSE NULL END, notu, kidem_ay, calisilan_gun, donem_gun, dusulen_izin_gun, kademe_kod, CASE WHEN $4::boolean THEN performans_harf ELSE NULL END, brut_ucret_mi
             FROM prim_ozel_kisi WHERE calisma_id = $1`,
          [id, yeniId, g.elleTutarlariKopyala, kariyerOkur],
        );
        if (g.yil !== k.yil || g.ay !== k.ay) {
          await kisiVerileriniTazele(q, { id: yeniId, yil: g.yil, ay: g.ay, kurallar: k.kurallar }, undefined, kariyerOkur);
        }
      }
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: yeniId, islem: "EKLE", olay: "CALISMA_KOPYALANDI", yeni: { kaynakId: id, ...g }, ip: y.ip });
      return yeniId;
    });
  },

  async resmilestir(c: Ctx, a: unknown[]): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a);
    const y = kapi(c);
    await islem(c.db, async (q) => {
      const k = await bul(q, id, true);
      kariyerIzinKontrol(c, k.kurallar);
      if (!k.senaryo) return;
      await q.query("UPDATE prim_ozel_calisma SET senaryo = false, guncelleme = now() WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "GÜNCELLE", olay: "SENARYO_RESMILESTI", eski: { senaryo: true }, yeni: { senaryo: false }, ip: y.ip });
    });
    return null;
  },

  async secenekler(c: Ctx, a: unknown[]): Promise<PrimCalismaSecenekleri> {
    kapi(c);
    const [id] = dogrula(z.tuple([idT]), a);
    const k = await bul(c.db as Havuz, id);
    const [bas, son] = aySiniri(k.yil, k.ay);
    const lokFiltre = k.tur === "MERKEZ_DEPO" ? await merkezDepoLokasyonlari(c.db as Havuz) : null;
    const [lokRows, kademeRows, personelRows] = await Promise.all([
      c.db.query<{ id: number; ad: string; birim: LokasyonBirim | null }>(
        "SELECT id::int AS id, ad, birim FROM lokasyon WHERE ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY ad COLLATE \"tr-TR-x-icu\"",
        [lokFiltre],
      ),
      c.db.query<{ kod: string; ad: string }>("SELECT kod, ad FROM ucret_kademesi ORDER BY sira, kod"),
      c.db.query<{ personel_id: number; ad: string; sicil_no: string | null; firma_kod: string; birim: LokasyonBirim | null; lokasyon: string | null; gorev: string | null; isten_cikis: string | null }>(
        `SELECT p.id::int AS personel_id, p.ad || ' ' || p.soyad AS ad, p.sicil_no, f.kod AS firma_kod, l.birim, l.ad AS lokasyon,
                COALESCE(g.ad, p.gorev) AS gorev, to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis
           FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
          WHERE p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date)
            AND ($4::bigint[] IS NULL OR p.lokasyon_id = ANY($4::bigint[]))
            AND NOT EXISTS (SELECT 1 FROM prim_ozel_kisi v JOIN personel vp ON vp.id = v.personel_id WHERE v.calisma_id = $1 AND COALESCE(vp.kisi_id, -vp.id) = COALESCE(p.kisi_id, -p.id))
          ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`,
        [id, bas, son, lokFiltre],
      ),
    ]);
    const gorevSet = new Set<string>();
    for (const p of personelRows.rows) if (p.gorev?.trim()) gorevSet.add(p.gorev.trim());
    return {
      lokasyonlar: lokRows.rows,
      gorevler: [...gorevSet].sort((x, y) => x.localeCompare(y, "tr")),
      kademeler: kademeRows.rows,
      personeller: personelRows.rows.map((p) => ({
        personelId: p.personel_id,
        ad: p.ad,
        sicilNo: p.sicil_no,
        firmaKod: p.firma_kod,
        birim: p.birim,
        lokasyon: p.lokasyon,
        gorev: p.gorev,
        istenCikis: p.isten_cikis,
      })),
      kariyerIzni: izinVar(c.kimlik!, "kariyer.oku"),
    };
  },

  /** O ayda çalışan ve kapsama uyan, listede olmayan kişileri ekler. Ay içinde firma değiştiren kişi bir kez, son kartıyla eklenir. */
  kisiEkle: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, kapsam] = dogrula(z.tuple([idT, kapsamT]), a);
    return degistir(c, id, "KISI_EKLENDI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const [bas, son] = aySiniri(k.yil, k.ay), lok = k.tur === "MERKEZ_DEPO" ? await merkezDepoLokasyonlari(q) : null;
      const r = await q.query<{ personel_id: number }>(
        `INSERT INTO prim_ozel_kisi (calisma_id, personel_id, firma_id, ucret_kurus)
         SELECT DISTINCT ON (COALESCE(p.kisi_id, -p.id)) $1::bigint, p.id, p.firma_id,
                CASE WHEN p.tahakkuk_sekli = 'NET' AND p.ucret_sekli = 'AYLIK' AND p.ucret_kurus > 0 THEN p.ucret_kurus END
           FROM personel p
           LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
           LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
           LEFT JOIN gorev_kademesi gk ON gk.gorev_anahtar = ${GOREV_ANAHTARI}
           LEFT JOIN ucret_kademesi uk ON uk.id = gk.kademe_id
          WHERE p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date)
            AND ($4::bigint[] IS NULL OR p.lokasyon_id = ANY($4::bigint[]))
            AND ($5::bigint IS NULL OR p.firma_id = $5)
            AND ($6::text IS NULL OR COALESCE(l.birim, 'DİĞER') = $6)
            AND COALESCE(p.kidem_baslangic, p.ise_giris) + make_interval(months => $7) <= $3::date
            AND ($8::bigint[] IS NULL OR p.lokasyon_id = ANY($8::bigint[]))
            AND ($9::text[] IS NULL OR btrim(COALESCE(g.ad, p.gorev, '')) = ANY($9::text[]))
            AND ($10::text[] IS NULL OR uk.kod = ANY($10::text[]))
            AND (NOT $11::boolean OR p.isten_cikis IS NULL OR p.isten_cikis >= $3::date)
            AND ($12::bigint[] IS NULL OR p.id = ANY($12::bigint[]))
            AND NOT EXISTS (SELECT 1 FROM prim_ozel_kisi v JOIN personel vp ON vp.id = v.personel_id WHERE v.calisma_id = $1 AND COALESCE(vp.kisi_id, -vp.id) = COALESCE(p.kisi_id, -p.id))
          ORDER BY COALESCE(p.kisi_id, -p.id), p.ise_giris DESC, p.id DESC
         ON CONFLICT DO NOTHING RETURNING personel_id`,
        [
          id, bas, son, lok, kapsam.firmaId, kapsam.birim, kapsam.kidemAy,
          kapsam.lokasyonIdler?.length ? kapsam.lokasyonIdler : null,
          kapsam.gorevler?.length ? kapsam.gorevler : null,
          kapsam.kademeKodlari?.length ? kapsam.kademeKodlari : null,
          Boolean(kapsam.sadeceAktif),
          kapsam.personelIdler?.length ? kapsam.personelIdler : null,
        ],
      );
      if (r.rowCount) {
        const yeniler = new Set(r.rows.map((x) => Number(x.personel_id)));
        await kisiVerileriniTazele(q, k, yeniler, izinVar(c.kimlik!, "kariyer.oku"));
      }
      return { sonuc: r.rowCount ?? 0, yeni: r.rowCount ? { kapsam, personelIdler: r.rows.map((x) => Number(x.personel_id)) } : null };
    });
  },

  /** Listedeki ücret, kıdem, kıst gün, izin, kademe ve performans notu verilerini yeniler; değişen kişi sayısını döner. */
  ucretYenile: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id] = dogrula(z.tuple([idT]), a);
    return degistir(c, id, "UCRET_YENILENDI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const { ucretFarklari: farklar, degisenKisiSayisi } = await kisiVerileriniTazele(q, k, undefined, izinVar(c.kimlik!, "kariyer.oku"));
      return {
        sonuc: degisenKisiSayisi,
        eski: { kisiler: farklar.map((x) => ({ personelId: x.personelId, ucret_kurus: x.eskiUcret })) },
        yeni: degisenKisiSayisi ? { degisenKisiSayisi, kisiler: farklar.map((x) => ({ personelId: x.personelId, ucret_kurus: x.yeniUcret })) } : null,
      };
    });
  },

  kisiYaz: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, idler, d] = dogrula(z.tuple([idT, idlerT, degisimT]), a);
    return degistir(c, id, "KISI_DEGISTI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const eski = (await q.query<{ personel_id: number; performans: number; elle_kurus: number | null; notu: string | null }>(
        "SELECT personel_id, performans, elle_kurus, notu FROM prim_ozel_kisi WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[]) FOR UPDATE",
        [id, idler],
      )).rows;
      if (eski.length !== new Set(idler).size) throw new HttpHatasi(404, "bulunamadi", "Kişi bu çalışmada yok; listeyi yenileyin");
      await q.query(
        "UPDATE prim_ozel_kisi SET performans = COALESCE($3, performans), elle_kurus = CASE WHEN $4 THEN $5::bigint ELSE elle_kurus END, notu = CASE WHEN $6 THEN $7::text ELSE notu END WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[])",
        [id, idler, d.performans ?? null, d.elleKurus !== undefined, d.elleKurus ?? null, d.notu !== undefined, d.notu || null],
      );
      return { sonuc: eski.length, eski: { kisiler: eski }, yeni: { personelIdler: idler, ...d } };
    });
  },

  kisiCikar: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, idler] = dogrula(z.tuple([idT, idlerT]), a);
    return degistir(c, id, "KISI_CIKARILDI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const r = (await q.query("DELETE FROM prim_ozel_kisi WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[]) RETURNING personel_id, performans, elle_kurus, notu", [id, idler])).rows;
      return { sonuc: r.length, eski: { kisiler: r }, yeni: r.length ? { cikarilan: r.length } : null };
    });
  },

  maliyet: async (c: Ctx, a: unknown[]): Promise<PrimMaliyetAnalizi> => {
    kapi(c);
    const [id, kiyasDonem] = dogrula(z.tuple([idT, donemT.nullable().optional()]), a);
    const temel = await bul(c.db as Havuz, id);
    kariyerIzinKontrol(c, temel.kurallar);
    const calisma = (await oku(c.db as Havuz, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
    return maliyetHesapla(c.db, calisma, kiyasDonem ?? null);
  },

  kiyasla: async (c: Ctx, a: unknown[]): Promise<PrimSenaryoKiyasSonucu> => {
    kapi(c);
    const [idler, maliyetDahil] = dogrula(z.tuple([z.array(idT).min(2).max(6), z.boolean().optional()]), a);
    const benzersiz = [...new Set(idler)];
    if (benzersiz.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Karşılaştırmak için en az 2 farklı çalışma seçin");
    const l = await oku(c.db as Havuz, "id = ANY($1::bigint[])", benzersiz, izinVar(c.kimlik!, "kariyer.oku"));
    const harita = new Map(l.map((x) => [x.id, x]));
    const sirali = benzersiz.map((x) => harita.get(x)).filter((x): x is PrimCalismasi => !!x);
    if (sirali.length !== benzersiz.length) throw new HttpHatasi(404, "bulunamadi", "Seçilen çalışmalardan biri bulunamadı");
    for (const cal of sirali) kariyerIzinKontrol(c, cal.kurallar);
    return senaryoKiyasla(c.db, sirali, Boolean(maliyetDahil));
  },

  butceUygula: async (c: Ctx, a: unknown[]): Promise<{ olcekOnBinde: number; sonucKurus: number; uyarilar: string[] }> => {
    const [id, hedef] = dogrula(z.tuple([idT, butceHedefT]), a) as [number, ButceHedefi];
    return degistir(c, id, "BUTCE_UYGULANDI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const calisma = (await oku(q, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
      const sonuc = await butceOlcegiCoz(q, calisma, hedef);
      const yeniKurallar: PrimCalismaKurallari = { ...k.kurallar, olcekOnBinde: sonuc.olcekOnBinde, butceHedef: hedef };
      await q.query("UPDATE prim_ozel_calisma SET kurallar = $2::jsonb WHERE id = $1", [id, JSON.stringify(yeniKurallar)]);
      return {
        sonuc,
        eski: { olcekOnBinde: k.kurallar.olcekOnBinde ?? null, butceHedef: k.kurallar.butceHedef ?? null },
        yeni: { olcekOnBinde: sonuc.olcekOnBinde, butceHedef: hedef, sonucKurus: sonuc.sonucKurus },
      };
    });
  },

  sablon: async (c: Ctx, a: unknown[]) => {
    kapi(c);
    const [id] = dogrula(z.tuple([idT]), a);
    const temel = await bul(c.db as Havuz, id);
    kariyerIzinKontrol(c, temel.kurallar);
    const calisma = (await oku(c.db as Havuz, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
    return calismaSablonOlustur(calisma);
  },

  excelOku: async (c: Ctx, a: unknown[]): Promise<PrimExcelOnizleme> => {
    kapi(c);
    const [id, yol] = dogrula(z.tuple([idT, z.string().min(1)]), a);
    const temel = await bul(c.db as Havuz, id);
    kariyerIzinKontrol(c, temel.kurallar);
    const calisma = (await oku(c.db as Havuz, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
    const lok = calisma.tur === "MERKEZ_DEPO" ? await merkezDepoLokasyonlari(c.db as Havuz) : null;
    return calismaExcelOku(c, calisma, yol, lok);
  },

  excelUygula: async (c: Ctx, a: unknown[]): Promise<{ eklenen: number; guncellenen: number; hataSayisi: number }> => {
    const [id, anahtar] = dogrula(z.tuple([idT, z.string().min(1)]), a);
    return degistir(c, id, "EXCEL_ICE_AKTARILDI", async (q, k) => {
      kariyerIzinKontrol(c, k.kurallar);
      const calisma = (await oku(q, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!;
      const lok = calisma.tur === "MERKEZ_DEPO" ? await merkezDepoLokasyonlari(q) : null;
      const r = await calismaExcelUygula(q, c, calisma, anahtar, lok);
      if (r.eklenenIdler.length) {
        await kisiVerileriniTazele(q, k, new Set(r.eklenenIdler), izinVar(c.kimlik!, "kariyer.oku"));
      }
      const degisti = r.eklenen > 0 || r.guncellenen > 0;
      return {
        sonuc: { eklenen: r.eklenen, guncellenen: r.guncellenen, hataSayisi: r.hataSayisi },
        yeni: degisti ? { eklenen: r.eklenen, guncellenen: r.guncellenen, hataSayisi: r.hataSayisi } : null,
      };
    });
  },

  cikti: async (c: Ctx, a: unknown[]) => {
    const y = kapi(c);
    const [id, bicim, secenek] = dogrula(z.tuple([idT, z.enum(["xlsx", "pdf"]), ciktiSecenekT]), a) as [number, "xlsx" | "pdf", PrimCiktiSecenek | undefined];
    if (secenek?.maliyetDahil && !izinVar(c.kimlik!, "bordro.oku")) {
      throw new HttpHatasi(403, "bordro-izni-yok", "Maliyet dahil sunum çıktısı için Bordro görme izni gerekir");
    }
    const temel = await bul(c.db as Havuz, id);
    kariyerIzinKontrol(c, temel.kurallar);
    const kariyerOkur = izinVar(c.kimlik!, "kariyer.oku");
    const calisma = (await oku(c.db as Havuz, "id = $1", id, kariyerOkur))[0]!;
    let kiyasCalismalar: PrimCalismasi[] = [];
    if (secenek?.kiyasIdler && secenek.kiyasIdler.length >= 2) {
      const ids = [...new Set(secenek.kiyasIdler)];
      if (ids.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Karşılaştırmak için en az 2 farklı çalışma seçin");
      const bulunan = await oku(c.db as Havuz, "id = ANY($1::bigint[])", ids, kariyerOkur);
      const map = new Map(bulunan.map((x) => [x.id, x]));
      kiyasCalismalar = ids.map((x) => map.get(x)).filter((x): x is PrimCalismasi => !!x);
      if (kiyasCalismalar.length !== ids.length) throw new HttpHatasi(404, "bulunamadi", "Karşılaştırılacak çalışmalardan biri bulunamadı");
      for (const kc of kiyasCalismalar) kariyerIzinKontrol(c, kc.kurallar);
    }
    const dosya = await calismaSunumCiktisi(c, calisma, bicim, secenek ?? {}, kiyasCalismalar);
    await denetimYaz(c.db, {
      kullanici: y.kullanici,
      tablo: "prim_ozel_calisma",
      kayitId: id,
      islem: "GÜNCELLE",
      olay: "SUNUM_CIKTISI",
      yeni: { bicim, maliyetDahil: Boolean(secenek?.maliyetDahil), kiyasSayisi: kiyasCalismalar.length, kisiSayisi: calisma.kisiSayisi },
      ip: y.ip,
    });
    return dosya;
  },

  /** Net tutarları bordroya önerir. Senaryo çalışması doğrudan gönderilemez. */
  async gonder(c: Ctx, a: unknown[]): Promise<{ onerilen: number; degismeyen: number; toplamKurus: number }> {
    const [id] = dogrula(z.tuple([idT]), a), y = kapi(c);
    return islem(c.db, async (q) => {
      const { surum, senaryo, kurallar } = await bul(q, id, true);
      kariyerIzinKontrol(c, kurallar);
      if (senaryo) throw new HttpHatasi(409, "senaryo", "Senaryo doğrudan bordroya önerilemez; önce resmî çalışmaya çevirin");
      const k = (await oku(q, "id = $1", id, izinVar(c.kimlik!, "kariyer.oku")))[0]!, kalem = PRIM_CALISMA_KALEMI[k.tur];
      if (k.yontem === "MAAS") {
        const elle = new Set(k.kisiler.filter((x) => x.elleKurus !== null).map((x) => x.personelId));
        const fark = (await ucretFarklari(q, k)).filter((x) => !elle.has(x.personelId));
        if (fark.length) throw new HttpHatasi(409, "ucret-degisti", `${fark.length} kişinin ücreti listeye eklendikten sonra değişmiş. "Ücretleri yenile" ile güncelleyip yeniden gönderin.`);
      }
      if (k.eksikSayisi) throw new HttpHatasi(422, "eksik-veri", `${k.eksikSayisi} kişinin tutarı belli değil (ücreti brüt ya da günlük); tutarlarını elle yazın`);
      await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${PRIM_CALISMA_MODULU}|${k.yil}|${k.ay}`]);
      const hedef = k.kisiler.filter((x) => x.tutarKurus! > 0).map((x) => ({ firmaId: x.firmaId, personelId: x.personelId, kalem, netKurus: x.tutarKurus!, dokumBaglantisi: `prim-calisma:${id}` }));
      const cift = (await q.query<{ ad: string; calisma: string }>(
        `SELECT DISTINCT p.ad || ' ' || p.soyad AS ad, c.ad AS calisma FROM modul_onerisi o JOIN prim_ozel_calisma c ON c.id = o.kaynak_id JOIN personel p ON p.id = o.personel_id
          WHERE o.kaynak_modul = $1 AND o.kaynak_id <> $2 AND o.yil = $3 AND o.ay = $4 AND o.kalem = $5 AND (o.durum = 'onerildi' OR (o.durum = 'onaylandi' AND o.net_kurus > 0)) AND COALESCE(p.kisi_id, -p.id) IN (SELECT COALESCE(kisi_id, -id) FROM personel WHERE id = ANY($6::bigint[])) ORDER BY 1`,
        [PRIM_CALISMA_MODULU, id, k.yil, k.ay, kalem, hedef.map((h) => h.personelId)])).rows;
      if (cift.length) throw new HttpHatasi(409, "cift-calisma", `${cift.length} kişi bu ay başka bir çalışmayla da ${kalem} almış: ${cift.slice(0, 3).map((x) => `${x.ad} (${x.calisma})`).join(", ")}. Kişiyi birinden çıkarın.`);
      const onayli = (await q.query<{ firma_id: number; personel_id: number; kalem: string; net_kurus: number }>(
        "SELECT firma_id, personel_id, kalem, net_kurus FROM modul_onerisi WHERE kaynak_modul = $1 AND kaynak_id = $2 AND durum = 'onaylandi'",
        [PRIM_CALISMA_MODULU, id],
      )).rows.map((o) => ({ firmaId: Number(o.firma_id), personelId: Number(o.personel_id), kalem: o.kalem, netKurus: Number(o.net_kurus) }));
      const gonder = degisenOneriler(hedef, onayli);
      if (!hedef.length && !gonder.length) throw new HttpHatasi(422, "bos-calisma", "Tutarı olan kişi yok");
      const onerilen = await oner(q, { modul: PRIM_CALISMA_MODULU, id, surum: surum + 1 }, gonder.map((g) => ({ ...g, yil: k.yil, ay: k.ay })), y);
      await q.query("UPDATE prim_ozel_calisma SET surum = $2, durum = 'GÖNDERİLDİ', guncelleme = now() WHERE id = $1", [id, surum + 1]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "GÜNCELLE", olay: "BORDROYA_ONERILDI", eski: { surum, durum: k.durum }, yeni: { surum: surum + 1, durum: "GÖNDERİLDİ", onerilen }, ip: y.ip });
      return { onerilen, degismeyen: hedef.length - gonder.filter((g) => g.netKurus > 0).length, toplamKurus: hedef.reduce((t, h) => t + h.netKurus, 0) };
    });
  },

  geriCek: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id] = dogrula(z.tuple([idT]), a);
    return degistir(c, id, "ONERI_GERI_CEKILDI", async (q, k, y) => {
      kariyerIzinKontrol(c, k.kurallar);
      const n = await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y);
      return { sonuc: n, yeni: n ? { geriCekilen: n } : null };
    });
  },
};
