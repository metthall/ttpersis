/**
 * Norm Kadro gelişmiş servis katmanı:
 * - Dönemli/sezonluk ve kalıcı norm hedefleri (`norm_kadro_hedef`, `lokasyon.norm_kadro`)
 * - Lokasyon × görev bazlı norm ve gizli pozisyon açığı (`norm_kadro_gorev_hedef`)
 * - Kısmi süreli (FTE) ve uzun izinli (≥15 gün) etkin fiili kadro
 * - PDKS destek (ödünç işgücü) matrisi ve bölgesel dengeleme önerileri
 * - 3–24 aylık toplu trend ve fazla mesai / işveren maliyeti bağı (KVKK: alan.ucret + bordro.oku)
 * - Açık pozisyon / işe alım talepleri ve kadro karar/rotasyon geçmişi
 * Tüm sorgular topludur (N+1 yok). Bordroya yazmaz.
 */
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import {
  dengelemeOnerileriHesapla,
  destekMatrisiHesapla,
  dolulukOraniHesapla,
  farkMaliyetiHesapla,
  gorevKarsilastir,
  izinGunleriBirlesikHesapla,
  kisiFteHesapla,
} from "@bordro/db/norm-kadro-saf";
import type {
  NormGorevHedefGirdi,
  NormKadroKisi,
  NormKadroOzeti,
  NormKadroSatiri,
  NormKararKaydi,
  NormTalep,
  NormTalepDurum,
  NormTalepOncelik,
  NormTrendNoktasi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { GOREV_ADI, GOREV_ANAHTARI, GOREVLER_SQL, anahtarSql, bugun } from "../rpc/gorev-anahtar.js";
import type { Ctx } from "../sunucu.js";

const iki = (n: number) => String(n).padStart(2, "0");
export const ayAraligi = (yil: number, ay: number) => ({
  bas: `${yil}-${iki(ay)}-01`,
  son: `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`,
});
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const normT = z.number().int().min(0).max(10000);
const tarihT = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const oncelikT = z.enum(["DÜŞÜK", "NORMAL", "YÜKSEK", "ACİL"]);
const durumT = z.enum(["TALEP", "İLANDA", "GÖRÜŞME", "TEKLİF", "KAPANDI", "İPTAL"]);

export const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};

const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};

const ucretIzniVar = (k: Kimlik): boolean => izinVar(k, "alan.ucret") && izinVar(k, "bordro.oku");
/** Maliyet saklanan kalemlerden toplanır (uclar.ts ile aynı: eski kilitli aylarda işsizlik/istisna eksik). */
const TOPLAM_MALIYET_SQL = `COALESCE((b.sonuc->>'brutToplam')::numeric + (b.sonuc->>'isverenSgk')::numeric + COALESCE((b.sonuc->>'isverenIssizlik')::numeric, 0) - COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0), (b.sonuc->>'toplamMaliyet')::numeric, 0)`;

const yuvarla1 = (v: number): number => Math.round(v * 10) / 10;

async function lokasyonFirma(q: Sorgulayici, k: Kimlik, lokasyonId: number): Promise<{ id: number; firmaId: number; kod: string; ad: string; norm: number | null }> {
  const r = (await q.query<{ id: number; firma_id: number; kod: string; ad: string; norm_kadro: number | null }>(
    "SELECT id, firma_id, kod, ad, norm_kadro FROM lokasyon WHERE id = $1",
    [lokasyonId],
  )).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Lokasyon bulunamadı");
  firmaKapisi(k, Number(r.firma_id));
  return { id: Number(r.id), firmaId: Number(r.firma_id), kod: r.kod, ad: r.ad, norm: r.norm_kadro === null ? null : Number(r.norm_kadro) };
}

export async function normKadroDetay(c: Ctx, yil: number, ay: number): Promise<NormKadroOzeti> {
  const k = c.kimlik!;
  const q = c.db;
  const f = firmaSuzgeci(k);
  const { bas, son } = ayAraligi(yil, ay);
  const ucretGorunur = ucretIzniVar(k);
  const kaliciNormYazabilir = izinVar(k, "lokasyon.yaz");

  const [
    kisiRows,
    lokRows,
    hedefRows,
    gorevHedefRows,
    gunRows,
    elleRows,
    izinRows,
    bordroRows,
    talepRows,
    gorevSecRows,
  ] = await Promise.all([
    q.query<{
      personel_id: number; firma_id: number; firma_kod: string; ad: string; soyad: string;
      sicil: string | null; kart_lok: number | null; sube_kod: string; departman: string | null;
      gorev: string | null; gorev_anahtar: string | null; sozlesme_turu: string | null; disi: boolean;
    }>(
      `SELECT p.id AS personel_id, p.firma_id, f.kod AS firma_kod, p.ad, p.soyad, p.sicil_no AS sicil,
              p.lokasyon_id AS kart_lok, s.kod AS sube_kod, p.departman,
              ${GOREV_ADI} AS gorev, ${GOREV_ANAHTARI} AS gorev_anahtar,
              p.sozlesme_turu, p.norm_kadro_disi AS disi
         FROM personel p
         JOIN firma f ON f.id = p.firma_id
         JOIN sube s ON s.id = p.sube_id
         LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
        WHERE p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date)
          AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[]))
        ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`,
      [bas, son, f],
    ),
    q.query<{
      id: number; firma_id: number; firma_kod: string; kod: string; ad: string;
      norm: number | null; birim: string | null; konsept: string | null; kategori: string | null;
      bolge: string | null; derece: string | null; il: string | null; m2: number | null; durum: string | null;
    }>(
      `SELECT l.id, l.firma_id, f.kod AS firma_kod, l.kod, l.ad, l.norm_kadro AS norm,
              l.birim, l.konsept, l.kategori, l.bolge, l.derece, l.il, l.m2, l.durum
         FROM lokasyon l JOIN firma f ON f.id = l.firma_id
        WHERE l.aktif AND ($1::bigint[] IS NULL OR l.firma_id = ANY($1::bigint[]))
        ORDER BY l.kod`,
      [f],
    ),
    q.query<{ lokasyon_id: number; norm: number; not_metni: string | null }>(
      `SELECT h.lokasyon_id, h.norm, h.not_metni
         FROM norm_kadro_hedef h JOIN lokasyon l ON l.id = h.lokasyon_id
        WHERE h.yil = $1 AND h.ay = $2 AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))`,
      [yil, ay, f],
    ),
    q.query<{ id: number; lokasyon_id: number; yil: number; ay: number; gorev_anahtar: string; gorev_ad: string; norm: number }>(
      `SELECT gh.id, gh.lokasyon_id, gh.yil, gh.ay, gh.gorev_anahtar, gh.gorev_ad, gh.norm
         FROM norm_kadro_gorev_hedef gh JOIN lokasyon l ON l.id = gh.lokasyon_id
        WHERE ((gh.yil = 0 AND gh.ay = 0) OR (gh.yil = $1 AND gh.ay = $2))
          AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))
        ORDER BY gh.yil ASC, gh.gorev_ad COLLATE "tr-TR-x-icu"`,
      [yil, ay, f],
    ),
    q.query<{ personel_id: number; lokasyon_id: number; gun: string }>(
      `SELECT k.personel_id, b.lokasyon_id, COUNT(*) AS gun
         FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
        WHERE b.id IN (SELECT MAX(id) FROM pdks_basim WHERE tarih BETWEEN $1::date AND $2::date GROUP BY kisi_id, tarih)
          AND k.personel_id IS NOT NULL AND b.lokasyon_id IS NOT NULL AND (b.giris IS NOT NULL OR b.kod IS NULL)
          AND ($3::bigint[] IS NULL OR k.firma_id = ANY($3::bigint[]))
        GROUP BY k.personel_id, b.lokasyon_id`,
      [bas, son, f],
    ),
    q.query<{ personel_id: number; lokasyon_id: number }>(
      `SELECT n.personel_id, n.lokasyon_id
         FROM norm_kadro_donem n JOIN personel p ON p.id = n.personel_id
        WHERE n.yil = $1 AND n.ay = $2 AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[]))`,
      [yil, ay, f],
    ),
    q.query<{ personel_id: number; baslangic: string; bitis: string }>(
      `SELECT i.personel_id, to_char(i.baslangic,'YYYY-MM-DD') AS baslangic, to_char(i.bitis,'YYYY-MM-DD') AS bitis
         FROM personel_izni i JOIN personel p ON p.id = i.personel_id
        WHERE i.tur IN ('RAPOR', 'ÜCRETSİZ', 'DEVAMSIZLIK')
          AND i.baslangic <= $2::date AND i.bitis >= $1::date
          AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[]))`,
      [bas, son, f],
    ),
    q.query<{ personel_id: number; fm_saat: string; maliyet_kurus: string | null }>(
      `SELECT b.personel_id,
              SUM(COALESCE(NULLIF(b.girdi->'puantaj'->>'fm1Saat','')::numeric, 0) + COALESCE(NULLIF(b.girdi->'puantaj'->>'fm2Saat','')::numeric, 0))::float8 AS fm_saat,
              ${ucretGorunur ? `SUM(round(${TOPLAM_MALIYET_SQL} * 100))::text` : "NULL::text"} AS maliyet_kurus
         FROM bordro_satiri b
         JOIN bordro_donemi d ON d.id = b.donem_id
         JOIN sube s ON s.id = d.sube_id
        WHERE d.yil = $1 AND d.ay = $2 AND ($3::bigint[] IS NULL OR s.firma_id = ANY($3::bigint[]))
        GROUP BY b.personel_id`,
      [yil, ay, f],
    ),
    q.query<{ lokasyon_id: number; adet: string }>(
      `SELECT t.lokasyon_id, COALESCE(SUM(t.adet), 0)::int AS adet
         FROM norm_kadro_talep t JOIN lokasyon l ON l.id = t.lokasyon_id
        WHERE t.durum NOT IN ('KAPANDI', 'İPTAL') AND ($1::bigint[] IS NULL OR l.firma_id = ANY($1::bigint[]))
        GROUP BY t.lokasyon_id`,
      [f],
    ),
    q.query<{ anahtar: string; ad: string; kisi: number }>(GOREVLER_SQL, [f, bugun()]),
  ]);

  const loklar = lokRows.rows.map((l) => ({
    id: Number(l.id),
    firmaId: Number(l.firma_id),
    firmaKod: l.firma_kod,
    kod: l.kod,
    ad: l.ad,
    sabitNorm: l.norm === null ? null : Number(l.norm),
    birim: l.birim,
    konsept: l.konsept,
    kategori: l.kategori,
    bolge: l.bolge,
    derece: l.derece,
    il: l.il,
    m2: l.m2 === null ? null : Number(l.m2),
    durum: l.durum,
  }));
  const lokKod = new Map(loklar.map((l) => [l.id, l.kod]));
  const donemHedef = new Map(hedefRows.rows.map((h) => [Number(h.lokasyon_id), { norm: Number(h.norm), notMetni: h.not_metni }]));

  // Lokasyon başına görev hedefleri (aynı görevde dönem varsa kalıcıyı ezer)
  const gorevHedefHarita = new Map<number, Map<string, NormGorevHedefGirdi>>();
  for (const r of gorevHedefRows.rows) {
    const lid = Number(r.lokasyon_id);
    let m = gorevHedefHarita.get(lid);
    if (!m) { m = new Map(); gorevHedefHarita.set(lid, m); }
    m.set(r.gorev_anahtar, {
      id: Number(r.id),
      gorevAnahtar: r.gorev_anahtar,
      gorevAd: r.gorev_ad,
      norm: Number(r.norm),
      kaynak: r.yil > 0 ? "DONEM" : "KALICI",
    });
  }

  const dagilim = new Map<number, Array<{ lokasyonId: number; gun: number }>>();
  for (const g of gunRows.rows) {
    const pid = Number(g.personel_id);
    const l = dagilim.get(pid) ?? [];
    l.push({ lokasyonId: Number(g.lokasyon_id), gun: Number(g.gun) });
    dagilim.set(pid, l);
  }
  const elle = new Map(elleRows.rows.map((r) => [Number(r.personel_id), Number(r.lokasyon_id)]));

  const izinHarita = new Map<number, Array<{ baslangic: string; bitis: string }>>();
  for (const i of izinRows.rows) {
    const pid = Number(i.personel_id);
    const l = izinHarita.get(pid) ?? [];
    l.push({ baslangic: i.baslangic, bitis: i.bitis });
    izinHarita.set(pid, l);
  }

  const bordroHarita = new Map(
    bordroRows.rows.map((r) => [
      Number(r.personel_id),
      { fmSaat: Number(r.fm_saat) || 0, maliyetKurus: ucretGorunur && r.maliyet_kurus !== null ? Number(r.maliyet_kurus) : null },
    ]),
  );
  const talepHarita = new Map(talepRows.rows.map((r) => [Number(r.lokasyon_id), Number(r.adet)]));

  const sonuc: NormKadroKisi[] = kisiRows.rows.map((r) => {
    const pid = Number(r.personel_id);
    const kart = r.kart_lok === null ? null : Number(r.kart_lok);
    const d = (dagilim.get(pid) ?? []).sort((x, y) => y.gun - x.gun || x.lokasyonId - y.lokasyonId);
    const metin = d.map((x) => `${lokKod.get(x.lokasyonId) ?? x.lokasyonId} ${x.gun} gün`).join(", ");
    const el = elle.get(pid);
    const izinGun = izinGunleriBirlesikHesapla(izinHarita.get(pid) ?? [], bas, son);
    const { fte, etkinFte, uzunIzinli } = kisiFteHesapla(r.sozlesme_turu, izinGun);
    const b = bordroHarita.get(pid);
    const base = {
      personelId: pid,
      firmaId: Number(r.firma_id),
      firmaKod: r.firma_kod,
      ad: r.ad,
      soyad: r.soyad,
      sicil: r.sicil,
      kartLokasyonId: kart,
      subeKod: r.sube_kod,
      departman: r.departman,
      gorev: r.gorev,
      gorevAnahtar: r.gorev_anahtar,
      sozlesmeTuru: r.sozlesme_turu,
      fte,
      etkinFte,
      izinGun,
      uzunIzinli,
      disi: r.disi ? 1 : 0,
      dagilim: metin,
      calisilanGunler: d,
      fmSaat: b ? yuvarla1(b.fmSaat) : 0,
      maliyetKurus: ucretGorunur ? (b?.maliyetKurus ?? null) : null,
    };
    if (el) return { ...base, lokasyonId: el, kaynak: "ELLE" as const };
    if (d.length) return { ...base, lokasyonId: d[0]!.lokasyonId, kaynak: "PUANTAJ" as const };
    return { ...base, lokasyonId: kart, kaynak: kart ? "KART" as const : "YOK" as const };
  });

  const sayilan = sonuc.filter((x) => !x.disi);
  const destek = destekMatrisiHesapla(sayilan, loklar);

  // Genel kişi başı ortalama maliyet (yalnız yetkili kullanıcıya)
  let genelMaliyetToplam = 0;
  let genelMaliyetKisi = 0;
  if (ucretGorunur) {
    for (const k of sayilan) {
      if (k.maliyetKurus !== null && k.maliyetKurus !== undefined && k.maliyetKurus > 0) {
        genelMaliyetToplam += k.maliyetKurus;
        genelMaliyetKisi += 1;
      }
    }
  }
  const genelKisiBasiMaliyetKurus = ucretGorunur && genelMaliyetKisi > 0 ? Math.round(genelMaliyetToplam / genelMaliyetKisi) : null;

  const satirlar: NormKadroSatiri[] = loklar.map((l) => {
    const bu = sayilan.filter((x) => x.lokasyonId === l.id);
    const dh = donemHedef.get(l.id);
    const etkinNorm = dh ? dh.norm : l.sabitNorm;
    const hedefKaynak: "DONEM" | "SABIT" | "YOK" = dh ? "DONEM" : l.sabitNorm !== null ? "SABIT" : "YOK";
    const fark = bu.length - (etkinNorm ?? 0);
    const toplamFte = yuvarla1(bu.reduce((t, x) => t + (x.fte ?? 1), 0));
    const etkinFiili = yuvarla1(bu.reduce((t, x) => t + (x.etkinFte ?? 1), 0));
    const kismiSureliSayisi = bu.filter((x) => x.sozlesmeTuru === "KISMİ SÜRELİ").length;
    const uzunIzinliSayisi = bu.filter((x) => x.uzunIzinli).length;
    const gorevHedefleri = gorevHedefHarita.get(l.id);
    const { satirlar: gorevKirilimi, gizliAcik } = gorevKarsilastir(gorevHedefleri ? [...gorevHedefleri.values()] : [], bu);
    const dOzet = destek.ozet.get(l.id) ?? { alinanGun: 0, verilenGun: 0, netGun: 0 };
    const fmSaat = yuvarla1(bu.reduce((t, x) => t + (x.fmSaat ?? 0), 0));

    let lokMaliyet: number | null = null;
    let lokKisiBasi: number | null = null;
    if (ucretGorunur) {
      let mTop = 0;
      let mSayi = 0;
      for (const x of bu) {
        if (x.maliyetKurus !== null && x.maliyetKurus !== undefined && x.maliyetKurus > 0) {
          mTop += x.maliyetKurus;
          mSayi += 1;
        }
      }
      if (mSayi > 0) {
        lokMaliyet = mTop;
        lokKisiBasi = Math.round(mTop / mSayi);
      }
    }
    const farkMaliyetiKurus =
      ucretGorunur && etkinNorm !== null
        ? farkMaliyetiHesapla(fark, lokKisiBasi, genelKisiBasiMaliyetKurus)
        : null;

    return {
      id: l.id,
      firmaId: l.firmaId,
      firmaKod: l.firmaKod,
      kod: l.kod,
      ad: l.ad,
      birim: l.birim,
      konsept: l.konsept,
      kategori: l.kategori,
      bolge: l.bolge,
      derece: l.derece,
      il: l.il,
      m2: l.m2,
      durum: l.durum,
      norm: etkinNorm,
      sabitNorm: l.sabitNorm,
      hedefKaynak,
      hedefNot: dh?.notMetni ?? null,
      fiili: bu.length,
      etkinFiili,
      toplamFte,
      kismiSureliSayisi,
      uzunIzinliSayisi,
      fark,
      dolulukOrani: dolulukOraniHesapla(bu.length, etkinNorm),
      gorevKirilimi,
      gizliAcik,
      destekAlinanGun: dOzet.alinanGun,
      destekVerilenGun: dOzet.verilenGun,
      netDestekGun: dOzet.netGun,
      fmSaat,
      maliyetKurus: ucretGorunur ? lokMaliyet : null,
      farkMaliyetiKurus,
      acikTalepSayisi: talepHarita.get(l.id) ?? 0,
      kisiler: bu,
    };
  });

  const dengelemeOnerileri = dengelemeOnerileriHesapla(satirlar);
  const toplamNorm = satirlar.reduce((t, l) => t + (l.norm ?? 0), 0);
  const toplamFiili = satirlar.reduce((t, l) => t + l.fiili, 0);
  const toplamEtkinFiili = yuvarla1(satirlar.reduce((t, l) => t + (l.etkinFiili ?? l.fiili), 0));
  const toplamFte = yuvarla1(satirlar.reduce((t, l) => t + (l.toplamFte ?? l.fiili), 0));
  const toplamUzunIzinli = satirlar.reduce((t, l) => t + (l.uzunIzinliSayisi ?? 0), 0);
  const eksikLokasyonSayisi = satirlar.filter((l) => l.norm !== null && l.fark < 0).length;
  const fazlaLokasyonSayisi = satirlar.filter((l) => l.norm !== null && l.fark > 0).length;
  const eksikKisiToplam = satirlar.filter((l) => l.norm !== null && l.fark < 0).reduce((t, l) => t + -l.fark, 0);
  const fazlaKisiToplam = satirlar.filter((l) => l.norm !== null && l.fark > 0).reduce((t, l) => t + l.fark, 0);
  const gizliAcikLokasyonSayisi = satirlar.filter((l) => l.gizliAcik).length;
  const toplamFmSaat = yuvarla1(satirlar.reduce((t, l) => t + (l.fmSaat ?? 0), 0));
  const acikTalepSayisi = [...talepHarita.values()].reduce((t, n) => t + n, 0);

  let toplamMaliyetKurus: number | null = null;
  let toplamFarkMaliyetiKurus: number | null = null;
  if (ucretGorunur) {
    const mVar = satirlar.filter((l) => l.maliyetKurus !== null && l.maliyetKurus !== undefined);
    toplamMaliyetKurus = mVar.length ? mVar.reduce((t, l) => t + (l.maliyetKurus ?? 0), 0) : null;
    const fVar = satirlar.filter((l) => l.farkMaliyetiKurus !== null && l.farkMaliyetiKurus !== undefined);
    toplamFarkMaliyetiKurus = fVar.length ? fVar.reduce((t, l) => t + (l.farkMaliyetiKurus ?? 0), 0) : null;
  }

  return {
    yil,
    ay,
    lokasyonlar: satirlar,
    kadrosuz: sayilan.filter((x) => x.lokasyonId === null),
    sayilmayan: sonuc.filter((x) => x.disi),
    toplamNorm,
    toplamFiili,
    toplamEtkinFiili,
    toplamFte,
    toplamUzunIzinli,
    dolulukOrani: dolulukOraniHesapla(toplamFiili, toplamNorm),
    eksikLokasyonSayisi,
    fazlaLokasyonSayisi,
    eksikKisiToplam,
    fazlaKisiToplam,
    gizliAcikLokasyonSayisi,
    toplamFmSaat,
    toplamMaliyetKurus,
    toplamFarkMaliyetiKurus,
    genelKisiBasiMaliyetKurus,
    acikTalepSayisi,
    ucretGorunur,
    kaliciNormYazabilir,
    destekHareketleri: destek.hareketler,
    dengelemeOnerileri,
    gorevSecenekleri: gorevSecRows.rows.map((g) => ({ anahtar: g.anahtar, ad: g.ad, kisi: Number(g.kisi) })),
  };
}

export async function normHedefKaydet(c: Ctx, a: unknown[]): Promise<{ guncellenen: number }> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        lokasyonId: idT,
        yil: yilT,
        ay: ayT,
        norm: normT.nullable(),
        kalici: z.boolean().default(false),
        notMetni: z.string().max(500).nullish(),
        cokluAylar: z.array(ayT).max(12).optional(),
      }),
    ]),
    a,
  );
  const k = c.kimlik!;
  if (g.kalici && !izinVar(k, "lokasyon.yaz")) {
    throw new HttpHatasi(403, "izin-yok", "Kalıcı lokasyon normunu değiştirmek için lokasyon.yaz izni gerekir");
  }
  return islem(c.db as Havuz, async (q) => {
    const lok = await lokasyonFirma(q, k, g.lokasyonId);
    let guncellenen = 0;
    if (g.kalici) {
      await q.query("UPDATE lokasyon SET norm_kadro = $1, guncelleme = now() WHERE id = $2", [g.norm, lok.id]);
      await denetimYaz(q, {
        kullanici: k.kullaniciAdi, tablo: "lokasyon", kayitId: lok.id, islem: "GÜNCELLE",
        eski: { norm_kadro: lok.norm }, yeni: { norm_kadro: g.norm, kaynak: "NORM_KADRO" }, ip: c.ip,
      });
      guncellenen++;
    } else {
      const aylar = [...new Set(g.cokluAylar?.length ? g.cokluAylar : [g.ay])];
      for (const ay of aylar) {
        const eski = (await q.query<{ id: number; norm: number; not_metni: string | null }>(
          "SELECT id, norm, not_metni FROM norm_kadro_hedef WHERE lokasyon_id = $1 AND yil = $2 AND ay = $3",
          [lok.id, g.yil, ay],
        )).rows[0];
        if (g.norm === null) {
          if (eski) {
            await q.query("DELETE FROM norm_kadro_hedef WHERE id = $1", [eski.id]);
            await denetimYaz(q, {
              kullanici: k.kullaniciAdi, tablo: "norm_kadro_hedef", kayitId: eski.id, islem: "SİL",
              eski: { lokasyon_id: lok.id, yil: g.yil, ay, norm: eski.norm, not: eski.not_metni }, ip: c.ip,
            });
            guncellenen++;
          }
        } else {
          const r = (await q.query<{ id: number }>(
            `INSERT INTO norm_kadro_hedef (lokasyon_id, yil, ay, norm, not_metni, kullanici)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (lokasyon_id, yil, ay) DO UPDATE
               SET norm = EXCLUDED.norm, not_metni = EXCLUDED.not_metni, kullanici = EXCLUDED.kullanici, zaman = now()
             RETURNING id`,
            [lok.id, g.yil, ay, g.norm, g.notMetni?.trim() || null, k.kullaniciAdi],
          )).rows[0]!;
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi, tablo: "norm_kadro_hedef", kayitId: Number(r.id),
            islem: eski ? "GÜNCELLE" : "EKLE",
            eski: eski ? { norm: eski.norm, not: eski.not_metni } : undefined,
            yeni: { lokasyon_id: lok.id, yil: g.yil, ay, norm: g.norm, not: g.notMetni?.trim() || null },
            ip: c.ip,
          });
          guncellenen++;
        }
      }
    }
    return { guncellenen };
  });
}

export async function normDonemKopyala(c: Ctx, a: unknown[]): Promise<{ kopyalananLokasyon: number; kopyalananGorev: number }> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        kaynakYil: yilT,
        kaynakAy: ayT,
        hedefYil: yilT,
        hedefAy: ayT,
        uzerineYaz: z.boolean().default(false),
        gorevleriKopyala: z.boolean().default(true),
      }),
    ]),
    a,
  );
  if (g.kaynakYil === g.hedefYil && g.kaynakAy === g.hedefAy) {
    throw hata422("Kaynak ve hedef dönem aynı olamaz");
  }
  const k = c.kimlik!;
  const f = firmaSuzgeci(k);
  return islem(c.db as Havuz, async (q) => {
    const konflik = g.uzerineYaz
      ? "DO UPDATE SET norm = EXCLUDED.norm, not_metni = EXCLUDED.not_metni, kullanici = EXCLUDED.kullanici, zaman = now()"
      : "DO NOTHING";
    const oncekiHedefler = g.uzerineYaz
      ? (await q.query<{ id: number; lokasyon_id: number; norm: number }>(
          `SELECT h.id, h.lokasyon_id, h.norm FROM norm_kadro_hedef h JOIN lokasyon l ON l.id = h.lokasyon_id
            WHERE h.yil = $1 AND h.ay = $2 AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))`,
          [g.hedefYil, g.hedefAy, f],
        )).rows
      : [];
    const lokR = await q.query(
      `INSERT INTO norm_kadro_hedef (lokasyon_id, yil, ay, norm, not_metni, kullanici)
       SELECT l.id, $3, $4, COALESCE(h.norm, l.norm_kadro),
              COALESCE(h.not_metni, $5), $6
         FROM lokasyon l
         LEFT JOIN norm_kadro_hedef h ON h.lokasyon_id = l.id AND h.yil = $1 AND h.ay = $2
        WHERE l.aktif AND ($7::bigint[] IS NULL OR l.firma_id = ANY($7::bigint[]))
          AND COALESCE(h.norm, l.norm_kadro) IS NOT NULL
       ON CONFLICT (lokasyon_id, yil, ay) ${konflik}`,
      [g.kaynakYil, g.kaynakAy, g.hedefYil, g.hedefAy, `${g.kaynakYil}-${iki(g.kaynakAy)} döneminden kopyalandı`, k.kullaniciAdi, f],
    );
    let gorevSayi = 0;
    if (g.gorevleriKopyala) {
      const ghKonflik = g.uzerineYaz
        ? "DO UPDATE SET norm = EXCLUDED.norm, gorev_ad = EXCLUDED.gorev_ad, kullanici = EXCLUDED.kullanici, zaman = now()"
        : "DO NOTHING";
      const ghR = await q.query(
        `INSERT INTO norm_kadro_gorev_hedef (lokasyon_id, yil, ay, gorev_anahtar, gorev_ad, norm, kullanici)
         SELECT gh.lokasyon_id, $3, $4, gh.gorev_anahtar, gh.gorev_ad, gh.norm, $5
           FROM (
             SELECT DISTINCT ON (x.lokasyon_id, x.gorev_anahtar) x.lokasyon_id, x.gorev_anahtar, x.gorev_ad, x.norm
               FROM norm_kadro_gorev_hedef x JOIN lokasyon l ON l.id = x.lokasyon_id
              WHERE ((x.yil = $1 AND x.ay = $2) OR (x.yil = 0 AND x.ay = 0))
                AND l.aktif AND ($6::bigint[] IS NULL OR l.firma_id = ANY($6::bigint[]))
              ORDER BY x.lokasyon_id, x.gorev_anahtar, x.yil DESC
           ) gh
         ON CONFLICT (lokasyon_id, yil, ay, gorev_anahtar) ${ghKonflik}`,
        [g.kaynakYil, g.kaynakAy, g.hedefYil, g.hedefAy, k.kullaniciAdi, f],
      );
      gorevSayi = ghR.rowCount ?? 0;
    }
    const lokSayi = lokR.rowCount ?? 0;
    await denetimYaz(q, {
      kullanici: k.kullaniciAdi, tablo: "norm_kadro_hedef", kayitId: 0, islem: "EKLE",
      eski: oncekiHedefler.length ? { onceki: oncekiHedefler.map((x) => ({ lokasyon_id: Number(x.lokasyon_id), norm: x.norm })) } : undefined,
      yeni: { kaynak: `${g.kaynakYil}-${iki(g.kaynakAy)}`, hedef: `${g.hedefYil}-${iki(g.hedefAy)}`, lokSayi, gorevSayi, uzerineYaz: g.uzerineYaz },
      ip: c.ip,
    });
    return { kopyalananLokasyon: lokSayi, kopyalananGorev: gorevSayi };
  });
}

export async function normGorevKaydet(c: Ctx, a: unknown[]): Promise<{ id: number }> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        lokasyonId: idT,
        yil: yilT,
        ay: ayT,
        kalici: z.boolean().default(true),
        gorevAd: z.string().trim().min(1).max(120),
        norm: z.number().int().min(0).max(5000),
      }),
    ]),
    a,
  );
  const k = c.kimlik!;
  if (g.kalici && !izinVar(k, "lokasyon.yaz")) {
    throw new HttpHatasi(403, "izin-yok", "Kalıcı görev normunu değiştirmek için lokasyon.yaz izni gerekir");
  }
  return islem(c.db as Havuz, async (q) => {
    const lok = await lokasyonFirma(q, k, g.lokasyonId);
    const gorevAd = g.gorevAd.trim().replace(/\s+/g, " ").slice(0, 120);
    const anahtar = (await q.query<{ a: string | null }>(`SELECT ${anahtarSql("$1::text")} AS a`, [gorevAd])).rows[0]?.a;
    if (!anahtar) throw hata422("Geçerli bir görev adı girin");
    const yil = g.kalici ? 0 : g.yil;
    const ay = g.kalici ? 0 : g.ay;
    const eski = (await q.query<{ id: number; norm: number; gorev_ad: string }>(
      "SELECT id, norm, gorev_ad FROM norm_kadro_gorev_hedef WHERE lokasyon_id = $1 AND yil = $2 AND ay = $3 AND gorev_anahtar = $4",
      [lok.id, yil, ay, anahtar],
    )).rows[0];
    const r = (await q.query<{ id: number }>(
      `INSERT INTO norm_kadro_gorev_hedef (lokasyon_id, yil, ay, gorev_anahtar, gorev_ad, norm, kullanici)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (lokasyon_id, yil, ay, gorev_anahtar) DO UPDATE
         SET gorev_ad = EXCLUDED.gorev_ad, norm = EXCLUDED.norm, kullanici = EXCLUDED.kullanici, zaman = now()
       RETURNING id`,
      [lok.id, yil, ay, anahtar, gorevAd, g.norm, k.kullaniciAdi],
    )).rows[0]!;
    await denetimYaz(q, {
      kullanici: k.kullaniciAdi, tablo: "norm_kadro_gorev_hedef", kayitId: Number(r.id),
      islem: eski ? "GÜNCELLE" : "EKLE",
      eski: eski ? { norm: eski.norm, gorev_ad: eski.gorev_ad } : undefined,
      yeni: { lokasyon_id: lok.id, yil, ay, gorev_ad: gorevAd, norm: g.norm },
      ip: c.ip,
    });
    return { id: Number(r.id) };
  });
}

export async function normGorevSil(c: Ctx, a: unknown[]): Promise<void> {
  const [id] = dogrula(z.tuple([idT]), a);
  const k = c.kimlik!;
  await islem(c.db as Havuz, async (q) => {
    const r = (await q.query<{ id: number; lokasyon_id: number; gorev_ad: string; norm: number; yil: number; ay: number }>(
      "SELECT id, lokasyon_id, gorev_ad, norm, yil, ay FROM norm_kadro_gorev_hedef WHERE id = $1",
      [id],
    )).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Görev norm hedefi bulunamadı");
    if (r.yil === 0 && r.ay === 0 && !izinVar(k, "lokasyon.yaz")) {
      throw new HttpHatasi(403, "izin-yok", "Kalıcı görev normunu silmek için lokasyon.yaz izni gerekir");
    }
    await lokasyonFirma(q, k, Number(r.lokasyon_id));
    await q.query("DELETE FROM norm_kadro_gorev_hedef WHERE id = $1", [id]);
    await denetimYaz(q, {
      kullanici: k.kullaniciAdi, tablo: "norm_kadro_gorev_hedef", kayitId: id, islem: "SİL",
      eski: { lokasyon_id: Number(r.lokasyon_id), gorev_ad: r.gorev_ad, norm: r.norm, yil: r.yil, ay: r.ay },
      ip: c.ip,
    });
  });
}

export async function normTrend(c: Ctx, a: unknown[]): Promise<{ ucretGorunur: boolean; noktalar: NormTrendNoktasi[] }> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        bitisYil: yilT,
        bitisAy: ayT,
        aySayisi: z.number().int().min(3).max(24).default(12),
        lokasyonId: idT.nullish(),
        firmaId: idT.nullish(),
        bolge: z.string().max(120).nullish(),
        birim: z.string().max(60).nullish(),
      }),
    ]),
    a,
  );
  const k = c.kimlik!;
  const q = c.db;
  if (g.firmaId) firmaKapisi(k, g.firmaId);
  const f = g.firmaId ? [g.firmaId] : firmaSuzgeci(k);
  const ucretGorunur = ucretIzniVar(k);

  const aylar: Array<{ yil: number; ay: number; donem: string; bas: string; son: string }> = [];
  const bitisIdx = g.bitisYil * 12 + (g.bitisAy - 1);
  for (let i = g.aySayisi - 1; i >= 0; i--) {
    const t = bitisIdx - i;
    const yil = Math.floor(t / 12);
    const ay = (t % 12) + 1;
    const ar = ayAraligi(yil, ay);
    aylar.push({ yil, ay, donem: `${yil}-${iki(ay)}`, ...ar });
  }
  const ilkBas = aylar[0]!.bas;
  const sonGun = aylar[aylar.length - 1]!.son;

  const lokRows = (await q.query<{ id: number; norm_kadro: number | null }>(
    `SELECT id, norm_kadro FROM lokasyon
      WHERE aktif AND ($1::bigint[] IS NULL OR firma_id = ANY($1::bigint[]))
        AND ($2::bigint IS NULL OR id = $2)
        AND ($3::text IS NULL OR bolge = $3)
        AND ($4::text IS NULL OR birim = $4)`,
    [f, g.lokasyonId ?? null, g.bolge?.trim() || null, g.birim?.trim() || null],
  )).rows;
  const lokIds = lokRows.map((r) => Number(r.id));
  const lokSet = new Set(lokIds);
  const sabitNormMap = new Map(lokRows.map((r) => [Number(r.id), r.norm_kadro === null ? null : Number(r.norm_kadro)]));

  if (!lokIds.length) {
    return {
      ucretGorunur,
      noktalar: aylar.map((m) => ({
        donem: m.donem, yil: m.yil, ay: m.ay, toplamNorm: 0, toplamFiili: 0, toplamEtkinFiili: 0,
        dolulukOrani: null, fmSaat: 0, maliyetKurus: ucretGorunur ? 0 : null,
      })),
    };
  }

  const ilkAy = aylar[0]!;
  const sonAy = aylar[aylar.length - 1]!;
  const [hedefRows, kisiRows, elleRows, pdksRows, izinRows, bordroRows] = await Promise.all([
    q.query<{ lokasyon_id: number; yil: number; ay: number; norm: number }>(
      "SELECT lokasyon_id, yil, ay, norm FROM norm_kadro_hedef WHERE lokasyon_id = ANY($1::bigint[]) AND (yil, ay) BETWEEN ($2::int, $3::int) AND ($4::int, $5::int)",
      [lokIds, ilkAy.yil, ilkAy.ay, sonAy.yil, sonAy.ay],
    ),
    q.query<{ id: number; lokasyon_id: number | null; ise_giris: string; isten_cikis: string | null; sozlesme_turu: string | null }>(
      `SELECT id, lokasyon_id, to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis, sozlesme_turu
         FROM personel
        WHERE NOT norm_kadro_disi AND ise_giris <= $2::date AND (isten_cikis IS NULL OR isten_cikis >= $1::date)
          AND ($3::bigint[] IS NULL OR firma_id = ANY($3::bigint[]))`,
      [ilkBas, sonGun, f],
    ),
    q.query<{ personel_id: number; yil: number; ay: number; lokasyon_id: number }>(
      `SELECT n.personel_id, n.yil, n.ay, n.lokasyon_id
         FROM norm_kadro_donem n JOIN personel p ON p.id = n.personel_id
        WHERE (n.yil, n.ay) BETWEEN ($1::int, $2::int) AND ($3::int, $4::int) AND ($5::bigint[] IS NULL OR p.firma_id = ANY($5::bigint[]))`,
      [ilkAy.yil, ilkAy.ay, sonAy.yil, sonAy.ay, f],
    ),
    q.query<{ donem: string; personel_id: number; lokasyon_id: number; gun: string }>(
      `SELECT to_char(b.tarih,'YYYY-MM') AS donem, k.personel_id, b.lokasyon_id, COUNT(*) AS gun
         FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
        WHERE b.id IN (SELECT MAX(id) FROM pdks_basim WHERE tarih BETWEEN $1::date AND $2::date GROUP BY kisi_id, tarih)
          AND k.personel_id IS NOT NULL AND b.lokasyon_id IS NOT NULL AND (b.giris IS NOT NULL OR b.kod IS NULL)
          AND ($3::bigint[] IS NULL OR k.firma_id = ANY($3::bigint[]))
        GROUP BY 1, 2, 3`,
      [ilkBas, sonGun, f],
    ),
    q.query<{ personel_id: number; baslangic: string; bitis: string }>(
      `SELECT i.personel_id, to_char(i.baslangic,'YYYY-MM-DD') AS baslangic, to_char(i.bitis,'YYYY-MM-DD') AS bitis
         FROM personel_izni i JOIN personel p ON p.id = i.personel_id
        WHERE i.tur IN ('RAPOR', 'ÜCRETSİZ', 'DEVAMSIZLIK')
          AND i.baslangic <= $2::date AND i.bitis >= $1::date
          AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[]))`,
      [ilkBas, sonGun, f],
    ),
    q.query<{ donem: string; personel_id: number; fm_saat: string; maliyet_kurus: string | null }>(
      `SELECT d.yil || '-' || lpad(d.ay::text, 2, '0') AS donem, b.personel_id,
              SUM(COALESCE(NULLIF(b.girdi->'puantaj'->>'fm1Saat','')::numeric, 0) + COALESCE(NULLIF(b.girdi->'puantaj'->>'fm2Saat','')::numeric, 0))::float8 AS fm_saat,
              ${ucretGorunur ? `SUM(round(${TOPLAM_MALIYET_SQL} * 100))::text` : "NULL::text"} AS maliyet_kurus
         FROM bordro_satiri b
         JOIN bordro_donemi d ON d.id = b.donem_id
         JOIN sube s ON s.id = d.sube_id
        WHERE (d.yil, d.ay) BETWEEN ($1::int, $2::int) AND ($3::int, $4::int) AND ($5::bigint[] IS NULL OR s.firma_id = ANY($5::bigint[]))
        GROUP BY 1, 2`,
      [ilkAy.yil, ilkAy.ay, sonAy.yil, sonAy.ay, f],
    ),
  ]);

  const hedefMap = new Map<string, number>();
  for (const h of hedefRows.rows) hedefMap.set(`${h.lokasyon_id}|${h.yil}|${h.ay}`, Number(h.norm));

  const elleMap = new Map<string, number>();
  for (const e of elleRows.rows) elleMap.set(`${e.personel_id}|${e.yil}|${e.ay}`, Number(e.lokasyon_id));

  // her donem|personel için en çok gün çalışılan lokasyon
  const pdksTop = new Map<string, { lokId: number; gun: number }>();
  for (const p of pdksRows.rows) {
    const key = `${p.donem}|${p.personel_id}`;
    const gun = Number(p.gun);
    const lokId = Number(p.lokasyon_id);
    const cur = pdksTop.get(key);
    if (!cur || gun > cur.gun || (gun === cur.gun && lokId < cur.lokId)) pdksTop.set(key, { lokId, gun });
  }

  const izinMap = new Map<number, Array<{ baslangic: string; bitis: string }>>();
  for (const i of izinRows.rows) {
    const pid = Number(i.personel_id);
    const l = izinMap.get(pid) ?? [];
    l.push({ baslangic: i.baslangic, bitis: i.bitis });
    izinMap.set(pid, l);
  }

  const bordroMap = new Map<string, { fmSaat: number; maliyetKurus: number | null }>();
  for (const b of bordroRows.rows) {
    bordroMap.set(`${b.donem}|${b.personel_id}`, {
      fmSaat: Number(b.fm_saat) || 0,
      maliyetKurus: ucretGorunur && b.maliyet_kurus !== null ? Number(b.maliyet_kurus) : null,
    });
  }

  const kisiler = kisiRows.rows.map((p) => ({
    id: Number(p.id),
    kartLok: p.lokasyon_id === null ? null : Number(p.lokasyon_id),
    iseGiris: p.ise_giris,
    istenCikis: p.isten_cikis,
    sozlesmeTuru: p.sozlesme_turu,
  }));

  const noktalar: NormTrendNoktasi[] = aylar.map((m) => {
    let toplamNorm = 0;
    for (const lid of lokIds) {
      toplamNorm += hedefMap.get(`${lid}|${m.yil}|${m.ay}`) ?? sabitNormMap.get(lid) ?? 0;
    }
    let toplamFiili = 0;
    let toplamEtkin = 0;
    let fmSaat = 0;
    let maliyet = 0;
    let maliyetVar = false;

    for (const p of kisiler) {
      if (p.iseGiris > m.son || (p.istenCikis !== null && p.istenCikis < m.bas)) continue;
      const lokId = elleMap.get(`${p.id}|${m.yil}|${m.ay}`) ?? pdksTop.get(`${m.donem}|${p.id}`)?.lokId ?? p.kartLok;
      if (lokId === null || !lokSet.has(lokId)) continue;
      toplamFiili += 1;
      const izinGun = izinGunleriBirlesikHesapla(izinMap.get(p.id) ?? [], m.bas, m.son);
      toplamEtkin += kisiFteHesapla(p.sozlesmeTuru, izinGun).etkinFte;
      const b = bordroMap.get(`${m.donem}|${p.id}`);
      if (b) {
        fmSaat += b.fmSaat;
        if (ucretGorunur && b.maliyetKurus !== null) {
          maliyet += b.maliyetKurus;
          maliyetVar = true;
        }
      }
    }

    return {
      donem: m.donem,
      yil: m.yil,
      ay: m.ay,
      toplamNorm,
      toplamFiili,
      toplamEtkinFiili: yuvarla1(toplamEtkin),
      dolulukOrani: dolulukOraniHesapla(toplamFiili, toplamNorm),
      fmSaat: yuvarla1(fmSaat),
      maliyetKurus: ucretGorunur ? (maliyetVar ? maliyet : null) : null,
    };
  });

  return { ucretGorunur, noktalar };
}

export async function normTalepListe(c: Ctx, a: unknown[]): Promise<NormTalep[]> {
  const [filtre] = dogrula(
    z.tuple([
      z.object({
        durum: durumT.nullish(),
        lokasyonId: idT.nullish(),
      }).optional(),
    ]),
    a,
  );
  const f = firmaSuzgeci(c.kimlik!);
  const rows = (await c.db.query<{
    id: number; lokasyon_id: number; lokasyon_kod: string; lokasyon_ad: string; firma_kod: string; bolge: string | null;
    gorev_anahtar: string | null; gorev_ad: string; adet: number; oncelik: NormTalepOncelik; durum: NormTalepDurum;
    hedef_tarih: string | null; aciklama: string | null; acan_kullanici: string; guncelleyen: string;
    olusturma: Date; guncelleme: Date;
  }>(
    `SELECT t.id, t.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad, f.kod AS firma_kod, l.bolge,
            t.gorev_anahtar, t.gorev_ad, t.adet, t.oncelik, t.durum,
            to_char(t.hedef_tarih,'YYYY-MM-DD') AS hedef_tarih, t.aciklama, t.acan_kullanici, t.guncelleyen,
            t.olusturma, t.guncelleme
       FROM norm_kadro_talep t
       JOIN lokasyon l ON l.id = t.lokasyon_id
       JOIN firma f ON f.id = l.firma_id
      WHERE ($1::bigint[] IS NULL OR l.firma_id = ANY($1::bigint[]))
        AND ($2::text IS NULL OR t.durum = $2)
        AND ($3::bigint IS NULL OR t.lokasyon_id = $3)
      ORDER BY CASE t.durum WHEN 'KAPANDI' THEN 1 WHEN 'İPTAL' THEN 2 ELSE 0 END,
               CASE t.oncelik WHEN 'ACİL' THEN 0 WHEN 'YÜKSEK' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
               t.olusturma DESC`,
    [f, filtre?.durum ?? null, filtre?.lokasyonId ?? null],
  )).rows;
  return rows.map((r) => ({
    id: Number(r.id),
    lokasyonId: Number(r.lokasyon_id),
    lokasyonKod: r.lokasyon_kod,
    lokasyonAd: r.lokasyon_ad,
    firmaKod: r.firma_kod,
    bolge: r.bolge,
    gorevAnahtar: r.gorev_anahtar,
    gorevAd: r.gorev_ad,
    adet: Number(r.adet),
    oncelik: r.oncelik,
    durum: r.durum,
    hedefTarih: r.hedef_tarih,
    aciklama: r.aciklama,
    acanKullanici: r.acan_kullanici,
    guncelleyen: r.guncelleyen,
    olusturma: new Date(r.olusturma).toISOString(),
    guncelleme: new Date(r.guncelleme).toISOString(),
  }));
}

export async function normTalepKaydet(c: Ctx, a: unknown[]): Promise<{ id: number }> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        id: idT.nullish(),
        lokasyonId: idT,
        gorevAd: z.string().trim().min(1).max(120),
        adet: z.number().int().min(1).max(500).default(1),
        oncelik: oncelikT.default("NORMAL"),
        durum: durumT.default("TALEP"),
        hedefTarih: tarihT.nullish(),
        aciklama: z.string().max(1000).nullish(),
      }),
    ]),
    a,
  );
  const k = c.kimlik!;
  return islem(c.db as Havuz, async (q) => {
    const lok = await lokasyonFirma(q, k, g.lokasyonId);
    const anahtar = (await q.query<{ a: string | null }>(`SELECT ${anahtarSql("$1::text")} AS a`, [g.gorevAd])).rows[0]?.a ?? null;
    if (g.id) {
      const eski = (await q.query<{ id: number; lokasyon_id: number; gorev_ad: string; durum: string; adet: number; oncelik: string; hedef_tarih: string | null; aciklama: string | null }>(
        "SELECT id, lokasyon_id, gorev_ad, durum, adet, oncelik, to_char(hedef_tarih,'YYYY-MM-DD') AS hedef_tarih, aciklama FROM norm_kadro_talep WHERE id = $1",
        [g.id],
      )).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Talep bulunamadı");
      await lokasyonFirma(q, k, Number(eski.lokasyon_id));
      await q.query(
        `UPDATE norm_kadro_talep
            SET lokasyon_id = $2, gorev_anahtar = $3, gorev_ad = $4, adet = $5, oncelik = $6, durum = $7,
                hedef_tarih = $8::date, aciklama = $9, guncelleyen = $10, guncelleme = now()
          WHERE id = $1`,
        [g.id, lok.id, anahtar, g.gorevAd, g.adet, g.oncelik, g.durum, g.hedefTarih ?? null, g.aciklama?.trim() || null, k.kullaniciAdi],
      );
      await denetimYaz(q, {
        kullanici: k.kullaniciAdi, tablo: "norm_kadro_talep", kayitId: g.id, islem: "GÜNCELLE",
        eski: { lokasyon_id: Number(eski.lokasyon_id), gorev_ad: eski.gorev_ad, durum: eski.durum, adet: eski.adet, oncelik: eski.oncelik, hedef_tarih: eski.hedef_tarih, aciklama: eski.aciklama },
        yeni: { lokasyon_id: lok.id, gorev_ad: g.gorevAd, durum: g.durum, adet: g.adet, oncelik: g.oncelik, hedef_tarih: g.hedefTarih ?? null, aciklama: g.aciklama?.trim() || null },
        ip: c.ip,
      });
      return { id: g.id };
    }
    const r = (await q.query<{ id: number }>(
      `INSERT INTO norm_kadro_talep (lokasyon_id, gorev_anahtar, gorev_ad, adet, oncelik, durum, hedef_tarih, aciklama, acan_kullanici, guncelleyen)
       VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$9) RETURNING id`,
      [lok.id, anahtar, g.gorevAd, g.adet, g.oncelik, g.durum, g.hedefTarih ?? null, g.aciklama?.trim() || null, k.kullaniciAdi],
    )).rows[0]!;
    await denetimYaz(q, {
      kullanici: k.kullaniciAdi, tablo: "norm_kadro_talep", kayitId: Number(r.id), islem: "EKLE",
      yeni: { lokasyon_id: lok.id, gorev_ad: g.gorevAd, durum: g.durum, adet: g.adet, oncelik: g.oncelik },
      ip: c.ip,
    });
    return { id: Number(r.id) };
  });
}

export async function normTalepSil(c: Ctx, a: unknown[]): Promise<void> {
  const [id] = dogrula(z.tuple([idT]), a);
  const k = c.kimlik!;
  await islem(c.db as Havuz, async (q) => {
    const r = (await q.query<{ id: number; lokasyon_id: number; gorev_ad: string; adet: number; durum: string }>(
      "SELECT id, lokasyon_id, gorev_ad, adet, durum FROM norm_kadro_talep WHERE id = $1",
      [id],
    )).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Talep bulunamadı");
    await lokasyonFirma(q, k, Number(r.lokasyon_id));
    await q.query("DELETE FROM norm_kadro_talep WHERE id = $1", [id]);
    await denetimYaz(q, {
      kullanici: k.kullaniciAdi, tablo: "norm_kadro_talep", kayitId: id, islem: "SİL",
      eski: { lokasyon_id: Number(r.lokasyon_id), gorev_ad: r.gorev_ad, adet: r.adet, durum: r.durum },
      ip: c.ip,
    });
  });
}

export async function normKararGecmisi(c: Ctx, a: unknown[]): Promise<NormKararKaydi[]> {
  const [limit] = dogrula(z.tuple([z.number().int().min(10).max(500).optional()]), a);
  const n = limit ?? 100;
  const f = firmaSuzgeci(c.kimlik!);
  const [kararRows, rotRows] = await Promise.all([
    c.db.query<{
      personel_id: number; ad: string; soyad: string; sicil: string | null; firma_kod: string;
      donem: string; lokasyon_ad: string; karar: string; kullanici: string; zaman: Date;
    }>(
      `SELECT k.personel_id, p.ad, p.soyad, p.sicil_no AS sicil, f.kod AS firma_kod,
              k.donem, l.ad AS lokasyon_ad, k.karar, k.kullanici, k.zaman
         FROM kadro_oneri_karar k
         JOIN personel p ON p.id = k.personel_id
         JOIN firma f ON f.id = p.firma_id
         JOIN lokasyon l ON l.id = k.lokasyon_id
        WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[]))
        ORDER BY k.zaman DESC LIMIT $2`,
      [f, n],
    ),
    c.db.query<{
      id: number; personel_id: number; ad: string; soyad: string; sicil: string | null; firma_kod: string;
      tarih: string; eski_deger: string | null; yeni_deger: string | null; kaynak: string; aciklama: string | null; kullanici: string;
    }>(
      `SELECT g.id, g.personel_id, p.ad, p.soyad, p.sicil_no AS sicil, f.kod AS firma_kod,
              to_char(g.tarih,'YYYY-MM-DD') AS tarih, g.eski_deger, g.yeni_deger, g.kaynak, g.aciklama, g.kullanici
         FROM personel_gecmis g
         JOIN personel p ON p.id = g.personel_id
         JOIN firma f ON f.id = p.firma_id
        WHERE g.tur = 'LOKASYON' AND ($1::bigint[] IS NULL OR p.firma_id = ANY($1::bigint[]))
        ORDER BY g.tarih DESC, g.id DESC LIMIT $2`,
      [f, n],
    ),
  ]);

  const sonuc: NormKararKaydi[] = [
    ...kararRows.rows.map((r, i) => ({
      tur: "KARAR" as const,
      id: -(i + 1),
      personelId: Number(r.personel_id),
      personelAd: `${r.ad} ${r.soyad}`,
      sicil: r.sicil,
      firmaKod: r.firma_kod,
      donem: r.donem,
      tarih: new Date(r.zaman).toISOString().slice(0, 10),
      eskiLokasyon: null,
      yeniLokasyon: r.lokasyon_ad,
      karar: r.karar,
      kaynak: "ÖNERİ",
      aciklama: `${r.donem} dönemi kadro önerisi`,
      kullanici: r.kullanici,
    })),
    ...rotRows.rows.map((r) => ({
      tur: "ROTASYON" as const,
      id: Number(r.id),
      personelId: Number(r.personel_id),
      personelAd: `${r.ad} ${r.soyad}`,
      sicil: r.sicil,
      firmaKod: r.firma_kod,
      donem: r.tarih.slice(0, 7),
      tarih: r.tarih,
      eskiLokasyon: r.eski_deger,
      yeniLokasyon: r.yeni_deger,
      karar: "ROTASYON",
      kaynak: r.kaynak,
      aciklama: r.aciklama,
      kullanici: r.kullanici,
    })),
  ];

  return sonuc.sort((x, y) => y.tarih.localeCompare(x.tarih) || y.id - x.id).slice(0, n);
}
