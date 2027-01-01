/**
 * Muhasebe raporları: `muhasebe:konsolide` (aylık konsolide maliyet), `muhasebe:yillik` (yıllık maliyet/ciro), `muhasebe:reel` (mağaza/lokasyon reel maliyet).
 * packages/db/src/muhasebe.ts ile AYNI kurallar (birebir çevirisi, PostgreSQL üzerinde); sayılar bordro motorunun sonuçlarından ve yan hak / ticari / tazminat kayıtlarından gelir.
 * Firma kapsamı: firma verilmezse yalnız kullanıcının erişebildiği aktif firmalar; verilirse erişim şart. Bordroya yazmaz.
 * Excel: `muhasebe:aylikExcel` (6 sekmeli kapanış paketi), `muhasebe:yillikExcel` (2 sekme) — `cikti/muhasebe-excel.ts`, canlı SUM/oran formüllü, base64 döner.
 */
import type { Sorgulayici } from "@bordro/db-pg";
import type {
  DepartmanAyMaliyet, KonsolideMaliyetVerisi, KonsolideMetrik, LokasyonBirim, LokasyonDurum, MaliyetTicariSatiri, MaliyetYanHakSatiri, ReelMaliyetDagilimi,
  ReelMaliyetSatiri, ReelMaliyetVerisi, TazminatDokumSatiri, YillikMaliyetVerisi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { D } from "@bordro/motor";
import { kurusa } from "@bordro/db/para";
import { tazminatSonucu, type TazminatSonucu } from "@bordro/db/bordro-saf";
import { CIKISLAR_PG } from "@bordro/db/tazminat-saf";
import { aylikKapanisExcel, yillikMaliyetExcel } from "../cikti/muhasebe-excel.js";
import { muhasebeKanallari } from "./muhasebe.js";

const IHBAR_TAZMINATI = "İHBAR TAZMİNATI";
const kurus = (v: unknown) => kurusa(v == null ? "0" : String(v));

/** packages/db/src/muhasebe.ts `satirMetrikleri` ile aynı (satır başına ayrıştırma). */
function satirMetrikleri(s: SatirB) {
  const r = s.sonuc!;
  const netOdenecekKurus = kurus(r.netOdenecek), kesintilerKurus = kurus(r.sairKesinti);
  const odenecekGvKurus = kurus(r.odenecekGv), damgaKurus = kurus(r.damga);
  const netSgkPrimiKurus = kurusa(D(String(r.isciSgk ?? "0")).plus(String(r.isciIssizlik ?? "0")).plus(String(r.isverenSgk ?? "0")).plus(String(r.isverenIssizlik ?? "0")).minus(String(r.isverenIstisna ?? "0")).toFixed(2));
  const isverenMaliyetiKurus = netOdenecekKurus + netSgkPrimiKurus + odenecekGvKurus + damgaKurus + kesintilerKurus;
  let primNetKurus = (s.puantaj.odemeler["TEŞVİK PRİMİ"] ?? 0) + (s.puantaj.odemeler["GEÇMİŞ DÖNEM TEŞVİK PRİMİ"] ?? 0);
  const kalemler = Array.isArray(r.kalemler) ? (r.kalemler as Array<{ ad?: string; net?: string; brut?: string }>) : [];
  if (primNetKurus === 0 && kalemler.length > 0) {
    for (const k of kalemler) if ((k.ad ?? "").toLocaleUpperCase("tr-TR").includes("PRİM")) primNetKurus += kurus(k.net);
  }
  let mesaiNetKurus = 0;
  for (const k of kalemler) {
    const ad = k.ad ?? "";
    if (ad === "F.MESAİ 1" || ad === "F.MESAİ 2" || ad === "FAZLA MESAİ" || ad === "GEÇMİŞ DÖNEM FAZLA MESAİ") mesaiNetKurus += kurus(k.net);
  }
  const fmSaat = (Number(s.puantaj.fm1Saat || 0) || 0) + (Number(s.puantaj.fm2Saat || 0) || 0);
  const ihbarBordroda = (s.puantaj.odemeler[IHBAR_TAZMINATI] ?? 0) > 0 || kalemler.some((k) => k.ad === IHBAR_TAZMINATI && kurus(k.brut) > 0);
  return {
    odenecekGvKurus, damgaKurus, netOdenecekKurus, netSgkPrimiKurus, kesintilerKurus, isverenMaliyetiKurus, primNetKurus, mesaiNetKurus, fmSaat,
    eleGecenKurus: netOdenecekKurus + kesintilerKurus, ihbarBordroda,
  };
}

type SatirB = Awaited<ReturnType<typeof bordroGetir>>["satirlar"][number];
const iki = (n: number) => String(n).padStart(2, "0");
const num = (v: unknown): number => (v == null ? 0 : Number(v));

interface FirmaRow { id: number; kod: string; unvan: string }
interface PersonelEk { id: number; firma_id: number; sicil_no: string | null; departman: string | null; gorev: string | null }
interface LokasyonRow {
  id: number; firma_id: number; kod: string; ad: string; birim: LokasyonBirim; konsept: string | null; kategori: string | null; bolge: string | null;
  derece: string | null; il: string | null; m2: number | null; norm_kadro: number | null; durum: LokasyonDurum; aktif: boolean;
}

const firmaOpsT = z.number().int().positive().nullable();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};

async function hedefFirmalar(q: Sorgulayici, k: Kimlik, firmaId: number | null): Promise<FirmaRow[]> {
  if (firmaId !== null) {
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    const f = (await q.query<FirmaRow>("SELECT id, kod, unvan FROM firma WHERE id = $1", [firmaId])).rows[0];
    if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    return [{ ...f, id: Number(f.id) }];
  }
  const izinli = firmaSuzgeci(k);
  return (await q.query<FirmaRow>("SELECT id, kod, unvan FROM firma WHERE aktif ORDER BY kod, id")).rows
    .map((f) => ({ ...f, id: Number(f.id) })).filter((f) => !izinli || izinli.includes(f.id));
}

async function personelEkHaritasi(q: Sorgulayici, firmalar: FirmaRow[]): Promise<Map<number, PersonelEk>> {
  const r = (await q.query<PersonelEk>("SELECT id, firma_id, sicil_no, departman, gorev FROM personel WHERE firma_id = ANY($1::bigint[])", [firmalar.map((f) => f.id)])).rows;
  return new Map(r.map((x) => [Number(x.id), { ...x, id: Number(x.id), firma_id: Number(x.firma_id) }]));
}

async function lokasyonHaritasi(q: Sorgulayici): Promise<Map<number, LokasyonRow>> {
  const r = (await q.query<LokasyonRow>(
    `SELECT id, firma_id, kod, ad, birim, konsept, kategori, bolge, derece, il, m2, norm_kadro, durum, aktif FROM lokasyon`)).rows;
  return new Map(r.map((x) => [Number(x.id), { ...x, id: Number(x.id), firma_id: Number(x.firma_id), m2: x.m2 === null ? null : Number(x.m2), norm_kadro: x.norm_kadro === null ? null : Number(x.norm_kadro) }]));
}

/* ---------------- ortak metrik işlemleri (muhasebe.ts) ---------------- */

function bosMetrik(): KonsolideMetrik {
  return {
    bordroKurus: 0, netOdenecekKurus: 0, sgkPrimiKurus: 0, vergiKurus: 0, gvKurus: 0, damgaKurus: 0, kesintilerKurus: 0,
    yanHakKurus: 0, yanHakMagazaKurus: 0, yanHakMerkezKurus: 0, yanHakDepoKurus: 0, yanHakDigerKurus: 0,
    tazminatKurus: 0, kidemKurus: 0, ihbarKurus: 0, arabulucuUcretKurus: 0,
    toplamMaliyetKurus: 0,
    magazaPrimNetKurus: 0, mesaiNetKurus: 0, mesaiMagazaNetKurus: 0, mesaiDepoNetKurus: 0, mesaiMerkezNetKurus: 0,
    ortMesaiSaat: 0, kisiSayisi: 0,
    genelCiroKurus: 0, magazaCiroKurus: 0, onlineCiroKurus: 0, kotaKurus: 0,
    kotaAlti80Sayisi: 0, kotaUstu100Sayisi: 0,
    magazaSayisi: 0, magazaNormalSayisi: 0, magazaTadilatSayisi: 0, magazaYeniSayisi: 0,
    maliyetCiroOrani: null, primCiroOrani: null, kotaBasariOrani: null,
  };
}

function metrikOranla(m: KonsolideMetrik): KonsolideMetrik {
  m.vergiKurus = m.gvKurus + m.damgaKurus;
  m.bordroKurus = m.netOdenecekKurus + m.sgkPrimiKurus + m.vergiKurus + m.kesintilerKurus;
  m.yanHakKurus = m.yanHakMagazaKurus + m.yanHakMerkezKurus + m.yanHakDepoKurus + m.yanHakDigerKurus;
  m.tazminatKurus = m.kidemKurus + m.ihbarKurus + m.arabulucuUcretKurus;
  m.toplamMaliyetKurus = m.bordroKurus + m.yanHakKurus + m.tazminatKurus;
  m.genelCiroKurus = m.magazaCiroKurus + m.onlineCiroKurus;
  m.maliyetCiroOrani = m.genelCiroKurus > 0 ? m.toplamMaliyetKurus / m.genelCiroKurus : null;
  m.primCiroOrani = m.magazaCiroKurus > 0 ? m.magazaPrimNetKurus / m.magazaCiroKurus : null;
  m.kotaBasariOrani = m.kotaKurus > 0 ? m.magazaCiroKurus / m.kotaKurus : null;
  return m;
}

function metrikTopla(hedef: KonsolideMetrik, k: KonsolideMetrik): void {
  hedef.netOdenecekKurus += k.netOdenecekKurus;
  hedef.sgkPrimiKurus += k.sgkPrimiKurus;
  hedef.gvKurus += k.gvKurus;
  hedef.damgaKurus += k.damgaKurus;
  hedef.kesintilerKurus += k.kesintilerKurus;
  hedef.yanHakMagazaKurus += k.yanHakMagazaKurus;
  hedef.yanHakMerkezKurus += k.yanHakMerkezKurus;
  hedef.yanHakDepoKurus += k.yanHakDepoKurus;
  hedef.yanHakDigerKurus += k.yanHakDigerKurus;
  hedef.kidemKurus += k.kidemKurus;
  hedef.ihbarKurus += k.ihbarKurus;
  hedef.arabulucuUcretKurus += k.arabulucuUcretKurus;
  hedef.magazaPrimNetKurus += k.magazaPrimNetKurus;
  hedef.mesaiNetKurus += k.mesaiNetKurus;
  hedef.mesaiMagazaNetKurus += k.mesaiMagazaNetKurus;
  hedef.mesaiDepoNetKurus += k.mesaiDepoNetKurus;
  hedef.mesaiMerkezNetKurus += k.mesaiMerkezNetKurus;
  hedef.kisiSayisi += k.kisiSayisi;
  hedef.magazaCiroKurus += k.magazaCiroKurus;
  hedef.onlineCiroKurus += k.onlineCiroKurus;
  hedef.kotaKurus += k.kotaKurus;
  hedef.kotaAlti80Sayisi += k.kotaAlti80Sayisi;
  hedef.kotaUstu100Sayisi += k.kotaUstu100Sayisi;
  hedef.magazaSayisi += k.magazaSayisi;
  hedef.magazaNormalSayisi += k.magazaNormalSayisi;
  hedef.magazaTadilatSayisi += k.magazaTadilatSayisi;
  hedef.magazaYeniSayisi += k.magazaYeniSayisi;
}

/** "firma:ay:personel" → ihbar ücret bordrosunda mı, Tazminat Bordrosu'ndaysa vergileri. */
type IhbarHaritasi = Map<string, { bordroda: boolean; tazminat: TazminatSonucu | null }>;
function ihbarlariTopla(h: IhbarHaritasi, satirlar: ReadonlyArray<SatirB>, onek: string): void {
  for (const s of satirlar) {
    if (!s.sonuc) continue;
    const k = `${onek}:${s.personelId}`, tazminat = tazminatSonucu(s.sonuc), bordroda = satirMetrikleri(s).ihbarBordroda;
    if (bordroda || tazminat) h.set(k, { bordroda: bordroda || !!h.get(k)?.bordroda, tazminat: tazminat ?? h.get(k)?.tazminat ?? null });
  }
}

async function tazminatlariTopla(q: Sorgulayici, firmalar: FirmaRow[], yil: number, ay: number | null, ihbarlar: IhbarHaritasi): Promise<TazminatDokumSatiri[]> {
  const firmaIdler = firmalar.map((f) => f.id);
  const firmaKodlari = new Map(firmalar.map((f) => [f.id, f.kod]));
  const donemSql = (kolon: string) => (ay === null ? `to_char(${kolon}, 'YYYY') = $2` : `to_char(${kolon}, 'YYYY-MM') = $2`);
  const donemDeger = ay === null ? String(yil) : `${yil}-${iki(ay)}`;

  const arabKalemler = new Set((await q.query<{ k: string }>(
    `SELECT DISTINCT k.tur || ':' || a.personel_id || ':' || COALESCE(a.bordro_donemi,to_char(COALESCE(a.anlasma_tarihi,a.basvuru_tarihi),'YYYY-MM')) AS k FROM arabuluculuk a JOIN arabuluculuk_kalem k ON k.arabuluculuk_id = a.id
      WHERE a.firma_id = ANY($1::bigint[]) AND a.personel_id IS NOT NULL AND a.durum IN ('ANLAŞMA', 'KAPANDI')
        AND k.yon = 'HAKEDİŞ' AND k.tur IN ('KIDEM', 'IHBAR') AND k.tutar_kurus > 0`, [firmaIdler])).rows.map((r) => r.k));

  const sonuc: TazminatDokumSatiri[] = [];
  const arablar = (await q.query<{ id: number; firma_id: number; personel_id: number | null; kisi_ad: string; donem: string; durum: string; arabulucu_ucret_payi: string | null; arabulucu_ucret_kurus: number | null }>(
    `SELECT a.id, a.firma_id, a.personel_id, COALESCE(p.ad || ' ' || p.soyad, a.basvurucu, 'Başvurucu') AS kisi_ad,
            COALESCE(a.bordro_donemi,to_char(COALESCE(a.anlasma_tarihi, a.basvuru_tarihi), 'YYYY-MM')) AS donem, a.durum, a.arabulucu_ucret_payi, a.arabulucu_ucret_kurus
       FROM arabuluculuk a LEFT JOIN personel p ON p.id = a.personel_id
      WHERE a.firma_id = ANY($1::bigint[]) AND a.durum IN ('ANLAŞMA', 'KAPANDI') AND ${donemSql("COALESCE((a.bordro_donemi || '-01')::date,a.anlasma_tarihi,a.basvuru_tarihi)")}`, [firmaIdler, donemDeger])).rows;

  for (const a of arablar) {
    const firmaId = Number(a.firma_id);
    const fKod = firmaKodlari.get(firmaId) ?? "";
    const y = Number(a.donem.slice(0, 4));
    const m = Number(a.donem.slice(5, 7));
    const kalemler = (await q.query<{ tur: "KIDEM" | "IHBAR"; ad: string; tutar_kurus: number }>(
      `SELECT tur, ad, tutar_kurus FROM arabuluculuk_kalem WHERE arabuluculuk_id = $1 AND yon = 'HAKEDİŞ' AND tur IN ('KIDEM', 'IHBAR') AND tutar_kurus > 0`, [a.id])).rows;
    for (const k of kalemler) {
      sonuc.push({
        kaynak: "ARABULUCULUK", kaynakId: Number(a.id), yil: y, ay: m, donem: a.donem, firmaId, firmaKod: fKod,
        personelId: a.personel_id === null ? null : Number(a.personel_id), adSoyad: a.kisi_ad, neden: `Arabuluculuk (${k.ad})`, tur: k.tur,
        bordroyaDahil: false, netKurus: num(k.tutar_kurus), damgaKurus: 0, gvKurus: 0, toplamKurus: num(k.tutar_kurus),
      });
    }
    const ucret = num(a.arabulucu_ucret_kurus);
    if (ucret > 0 && (a.arabulucu_ucret_payi === "İŞVEREN" || a.arabulucu_ucret_payi === "ORTAK")) {
      const pay = a.arabulucu_ucret_payi === "İŞVEREN" ? ucret : Math.round(ucret / 2);
      if (pay > 0) {
        sonuc.push({
          kaynak: "ARABULUCULUK", kaynakId: Number(a.id), yil: y, ay: m, donem: a.donem, firmaId, firmaKod: fKod,
          personelId: a.personel_id === null ? null : Number(a.personel_id), adSoyad: a.kisi_ad,
          neden: a.arabulucu_ucret_payi === "ORTAK" ? "Arabulucu Ücreti (1/2)" : "Arabulucu Ücreti", tur: "ARABULUCU_UCRET",
          bordroyaDahil: false, netKurus: pay, damgaKurus: 0, gvKurus: 0, toplamKurus: pay,
        });
      }
    }
  }

  const cikislar = (await q.query<{ id: number; firma_id: number; personel_id: number; donem: string; cikis_kodu: string; kidem_brut_kurus: number; kidem_damga_kurus: number; ihbar_kurus: number; ihbar_bordroya_yaz: boolean; kisi_ad: string }>(
    `SELECT c.id, p.firma_id, c.personel_id, to_char(c.cikis_tarihi, 'YYYY-MM') AS donem, c.cikis_kodu, c.kidem_brut_kurus, c.kidem_damga_kurus, c.ihbar_kurus, c.ihbar_bordroya_yaz, p.ad || ' ' || p.soyad AS kisi_ad
       FROM ${CIKISLAR_PG} c JOIN personel p ON p.id = c.personel_id
      WHERE p.firma_id = ANY($1::bigint[]) AND ${donemSql("c.cikis_tarihi")}`, [firmaIdler, donemDeger])).rows;
  for (const c of cikislar) {
    const firmaId = Number(c.firma_id), personelId = Number(c.personel_id);
    const fKod = firmaKodlari.get(firmaId) ?? "";
    const y = Number(c.donem.slice(0, 4));
    const m = Number(c.donem.slice(5, 7));
    const kidemBrut = num(c.kidem_brut_kurus), kidemDamga = num(c.kidem_damga_kurus), ihbar = num(c.ihbar_kurus);
    if (kidemBrut > 0 && !arabKalemler.has(`KIDEM:${personelId}:${c.donem}`)) {
      sonuc.push({
        kaynak: "CIKIS", kaynakId: Number(c.id), yil: y, ay: m, donem: c.donem, firmaId, firmaKod: fKod, personelId, adSoyad: c.kisi_ad,
        neden: `İşten Çıkış (${c.cikis_kodu})`, tur: "KIDEM", bordroyaDahil: false, netKurus: Math.max(0, kidemBrut - kidemDamga), damgaKurus: kidemDamga, gvKurus: 0, toplamKurus: kidemBrut,
      });
    }
    if(kidemBrut>0 && kidemDamga>0 && arabKalemler.has(`KIDEM:${personelId}:${c.donem}`)) {
      sonuc.push({kaynak:'CIKIS',kaynakId:Number(c.id),yil:y,ay:m,donem:c.donem,firmaId,firmaKod:fKod,personelId,adSoyad:c.kisi_ad,
        neden:'Kıdem damga vergisi (neti arabuluculukta)',tur:'KIDEM',bordroyaDahil:false,netKurus:0,damgaKurus:kidemDamga,gvKurus:0,toplamKurus:kidemDamga});
    }
    // Tazminat Bordrosu'ndaki ihbar vergisiyle gider sayılır; arabuluculukta ihbar kalemi varsa neti oradan sayılmıştır, burada yalnız vergisi
    const kayit = ihbarlar.get(`${firmaId}:${c.donem}:${personelId}`);
    const tz = c.ihbar_bordroya_yaz ? null : kayit?.tazminat;
    if (ihbar > 0 && (c.ihbar_bordroya_yaz || !arabKalemler.has(`IHBAR:${personelId}:${c.donem}`))) {
      sonuc.push({
        kaynak: "CIKIS", kaynakId: Number(c.id), yil: y, ay: m, donem: c.donem, firmaId, firmaKod: fKod, personelId, adSoyad: c.kisi_ad,
        neden: `İşten Çıkış (${c.cikis_kodu})`, tur: "IHBAR", bordroyaDahil: c.ihbar_bordroya_yaz && !!kayit?.bordroda,
        netKurus: tz ? kurusa(tz.net) : ihbar, damgaKurus: tz ? kurusa(tz.damga) : 0, gvKurus: tz ? kurusa(tz.odenecekGv) : 0, toplamKurus: ihbar,
      });
    } else if (tz && kurusa(tz.odenecekGv) + kurusa(tz.damga) > 0) {
      const gv = kurusa(tz.odenecekGv), damga = kurusa(tz.damga);
      sonuc.push({
        kaynak: "CIKIS", kaynakId: Number(c.id), yil: y, ay: m, donem: c.donem, firmaId, firmaKod: fKod, personelId, adSoyad: c.kisi_ad,
        neden: "İhbar vergisi (neti arabuluculukta)", tur: "IHBAR", bordroyaDahil: false, netKurus: 0, damgaKurus: damga, gvKurus: gv, toplamKurus: gv + damga,
      });
    }
  }
  return sonuc.sort((a, b) => a.donem.localeCompare(b.donem) || a.firmaKod.localeCompare(b.firmaKod, "tr") || a.adSoyad.localeCompare(b.adSoyad, "tr"));
}

function ayFirmaMetrigiHesapla(
  satirlar: SatirB[], lokHarita: Map<number, LokasyonRow>, yanHaklar: MaliyetYanHakSatiri[], ticariler: MaliyetTicariSatiri[],
  tazminatlar: TazminatDokumSatiri[], firmaLokasyonlar: LokasyonRow[],
): { metrik: KonsolideMetrik; mesaiSaatToplam: number; mesaiSaatKisi: number } {
  const m = bosMetrik();
  let mesaiSaatToplam = 0;
  let mesaiSaatKisi = 0;
  const kisiler = new Set<number>();
  for (const s of satirlar) {
    if (!s.sonuc) continue;
    const sm = satirMetrikleri(s);
    kisiler.add(s.personelId);
    m.netOdenecekKurus += sm.netOdenecekKurus;
    m.sgkPrimiKurus += sm.netSgkPrimiKurus;
    m.gvKurus += sm.odenecekGvKurus;
    m.damgaKurus += sm.damgaKurus;
    m.kesintilerKurus += sm.kesintilerKurus;
    m.mesaiNetKurus += sm.mesaiNetKurus;
    const lok = s.lokasyonId ? lokHarita.get(s.lokasyonId) : undefined;
    const birim: LokasyonBirim = lok?.birim ?? "MAĞAZA";
    if (birim === "MAĞAZA") {
      m.magazaPrimNetKurus += sm.primNetKurus;
      m.mesaiMagazaNetKurus += sm.mesaiNetKurus;
    } else if (birim === "DEPO") m.mesaiDepoNetKurus += sm.mesaiNetKurus;
    else if (birim === "MERKEZ") m.mesaiMerkezNetKurus += sm.mesaiNetKurus;
    if (s.puantaj.primGunu > 25 && sm.fmSaat > 0) { mesaiSaatToplam += sm.fmSaat; mesaiSaatKisi++; }
    else if (s.puantaj.primGunu > 25) mesaiSaatKisi++;
  }
  m.kisiSayisi = kisiler.size;
  m.ortMesaiSaat = mesaiSaatKisi > 0 ? Number((mesaiSaatToplam / mesaiSaatKisi).toFixed(2)) : 0;
  for (const yh of yanHaklar) {
    if (yh.birim === "MAĞAZA") m.yanHakMagazaKurus += yh.netKurus;
    else if (yh.birim === "MERKEZ") m.yanHakMerkezKurus += yh.netKurus;
    else if (yh.birim === "DEPO") m.yanHakDepoKurus += yh.netKurus;
    else m.yanHakDigerKurus += yh.netKurus;
  }
  for (const t of tazminatlar) {
    if (t.bordroyaDahil) continue;
    if (t.tur === "KIDEM") m.kidemKurus += t.toplamKurus;
    else if (t.tur === "IHBAR") m.ihbarKurus += t.toplamKurus;
    else if (t.tur === "ARABULUCU_UCRET") m.arabulucuUcretKurus += t.toplamKurus;
  }
  const ticariLokHarita = new Map<number, MaliyetTicariSatiri>();
  for (const tc of ticariler) {
    if (tc.kanal === "ONLINE" || tc.lokasyonId === null) m.onlineCiroKurus += tc.ciroKurus;
    else {
      m.magazaCiroKurus += tc.ciroKurus;
      m.kotaKurus += tc.kotaKurus;
      ticariLokHarita.set(tc.lokasyonId, tc);
      if (tc.kotaKurus > 0) {
        const oran = tc.ciroKurus / tc.kotaKurus;
        if (oran < 0.8) m.kotaAlti80Sayisi++;
        else if (oran >= 1.0) m.kotaUstu100Sayisi++;
      }
    }
  }
  for (const l of firmaLokasyonlar) {
    if (l.birim !== "MAĞAZA" || !l.aktif) continue;
    if ((l.konsept ?? "").toLocaleUpperCase("tr-TR") === "ONLINE") continue;
    const durum = ticariLokHarita.get(l.id)?.durum ?? l.durum;
    if (durum === "KAPALI") continue;
    m.magazaSayisi++;
    if (durum === "TADİLAT") m.magazaTadilatSayisi++;
    else if (durum === "YENİ") m.magazaYeniSayisi++;
    else m.magazaNormalSayisi++;
  }
  metrikOranla(m);
  return { metrik: m, mesaiSaatToplam, mesaiSaatKisi };
}


/* ---------------- Aylık konsolide ---------------- */

async function konsolide(c: Ctx, firmaId: number | null, yil: number, ay: number): Promise<KonsolideMaliyetVerisi> {
  const q = c.db, k = c.kimlik!;
  const firmalar = await hedefFirmalar(q, k, firmaId);
  const lokHarita = await lokasyonHaritasi(q);
  const tumYanHak = await muhasebeKanallari.yanHakListe(q as never, k, [firmaId, yil, ay]);
  const tumTicari = await muhasebeKanallari.ticariListe(q as never, k, [firmaId, yil, ay]);
  const uyarilar: string[] = [];
  const bordroSonuclari = new Map<number, Awaited<ReturnType<typeof bordroGetir>>>();
  const ihbarlar: IhbarHaritasi = new Map();
  let taslak = 0;
  for (const f of firmalar) {
    const donem = await bordroGetir(q, f.id, yil, ay);
    bordroSonuclari.set(f.id, donem);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    ihbarlariTopla(ihbarlar, donem.satirlar, `${f.id}:${yil}-${iki(ay)}`);
  }
  if (taslak > 0) uyarilar.push(`${taslak} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`);
  const tumTazminat = await tazminatlariTopla(q, firmalar, yil, ay, ihbarlar);
  const firmaKolonlari: KonsolideMaliyetVerisi["firmalar"] = [];
  const toplam = bosMetrik();
  let topSaat = 0, topSaatKisi = 0;
  for (const f of firmalar) {
    const donem = bordroSonuclari.get(f.id)!;
    const fLok = [...lokHarita.values()].filter((l) => l.firma_id === f.id);
    const fYh = tumYanHak.filter((y) => y.firmaId === f.id);
    const fTc = tumTicari.filter((t) => t.firmaId === f.id);
    const fTz = tumTazminat.filter((t) => t.firmaId === f.id);
    const hasData = donem.satirlar.some((s) => s.sonuc) || fYh.length > 0 || fTc.length > 0 || fTz.length > 0;
    if (firmaId === null && !hasData) continue;
    const r = ayFirmaMetrigiHesapla(donem.satirlar, lokHarita, fYh, fTc, fTz, fLok);
    firmaKolonlari.push({ firmaId: f.id, firmaKod: f.kod, firmaUnvan: f.unvan, metrik: r.metrik });
    metrikTopla(toplam, r.metrik);
    topSaat += r.mesaiSaatToplam;
    topSaatKisi += r.mesaiSaatKisi;
  }
  toplam.ortMesaiSaat = topSaatKisi > 0 ? Number((topSaat / topSaatKisi).toFixed(2)) : 0;
  metrikOranla(toplam);
  return { firmaId, yil, ay, firmalar: firmaKolonlari, toplam, yanHaklar: tumYanHak, tazminatlar: tumTazminat, uyarilar };
}

/* ---------------- Yıllık ---------------- */

async function yillik(c: Ctx, firmaId: number | null, yil: number): Promise<YillikMaliyetVerisi> {
  const q = c.db, k = c.kimlik!;
  const firmalar = await hedefFirmalar(q, k, firmaId);
  const firmaIdler = firmalar.map((f) => f.id);
  const pEk = await personelEkHaritasi(q, firmalar);
  const lokHarita = await lokasyonHaritasi(q);
  const uyarilar: string[] = [];
  const kayitliDonemler = new Set((await q.query<{ k: string }>(
    `SELECT DISTINCT s.firma_id::text || ':' || d.ay::text AS k FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE d.yil = $1 AND s.firma_id = ANY($2::bigint[])`, [yil, firmaIdler])).rows.map((r) => r.k));
  const yilYanHak = await muhasebeKanallari.yanHakListe(q as never, k, [firmaId, yil, null]);
  const yilTicari: MaliyetTicariSatiri[] = (await q.query<{ id: number; firma_id: number; firma_kod: string; yil: number; ay: number; lokasyon_id: number | null; lokasyon_kod: string; lokasyon_ad: string;
    kanal: "MAGAZA" | "ONLINE"; ciro_kurus: number; kota_kurus: number; adet: number; durum: LokasyonDurum | null; aciklama: string | null }>(
    `SELECT t.id, t.firma_id, f.kod AS firma_kod, t.yil, t.ay, t.lokasyon_id, COALESCE(l.kod, 'ONLINE') AS lokasyon_kod, COALESCE(l.ad, 'Online Satış') AS lokasyon_ad,
            t.kanal, t.ciro_kurus, t.kota_kurus, t.adet, t.durum, t.aciklama
       FROM maliyet_ticari t JOIN firma f ON f.id = t.firma_id LEFT JOIN lokasyon l ON l.id = t.lokasyon_id
      WHERE t.yil = $1 AND t.firma_id = ANY($2::bigint[])`, [yil, firmaIdler])).rows.map((r) => ({
    id: Number(r.id), firmaId: Number(r.firma_id), firmaKod: r.firma_kod, yil: r.yil, ay: r.ay, lokasyonId: r.lokasyon_id === null ? null : Number(r.lokasyon_id),
    lokasyonKod: r.lokasyon_kod, lokasyonAd: r.lokasyon_ad, kanal: r.kanal, ciroKurus: num(r.ciro_kurus), kotaKurus: num(r.kota_kurus), adet: num(r.adet), durum: r.durum, aciklama: r.aciklama,
  }));

  const ihbarlar: IhbarHaritasi = new Map();
  const ayBordrolari = new Map<string, SatirB[]>();
  let taslakAy = 0;
  for (let ay = 1; ay <= 12; ay++) {
    for (const f of firmalar) {
      if (!kayitliDonemler.has(`${f.id}:${ay}`)) continue;
      const donem = await bordroGetir(q, f.id, yil, ay);
      if (donem.durum !== "KİLİTLİ") taslakAy++;
      ayBordrolari.set(`${f.id}:${ay}`, donem.satirlar);
      ihbarlariTopla(ihbarlar, donem.satirlar, `${f.id}:${yil}-${iki(ay)}`);
    }
  }
  if (taslakAy > 0) uyarilar.push(`${taslakAy} firma-ay kilitli değil; taslak bordrodan hesaplandı.`);

  const yilTazminat = await tazminatlariTopla(q, firmalar, yil, null, ihbarlar);
  const aylar: YillikMaliyetVerisi["aylar"] = [];
  const toplam = bosMetrik();
  let topSaat = 0, topSaatKisi = 0;
  let sonKayitliMagaza = { total: 0, normal: 0, tadilat: 0, yeni: 0 };
  const deptHarita = new Map<string, Map<number, { maliyetKurus: number; kisiler: Set<number> }>>();

  for (let ay = 1; ay <= 12; ay++) {
    const ayMetrik = bosMetrik();
    let aySaat = 0, aySaatKisi = 0;
    let kayitli = false;
    for (const f of firmalar) {
      const satirlar = ayBordrolari.get(`${f.id}:${ay}`) ?? [];
      const fLok = [...lokHarita.values()].filter((l) => l.firma_id === f.id);
      const fYh = yilYanHak.filter((y) => y.firmaId === f.id && y.ay === ay);
      const fTc = yilTicari.filter((t) => t.firmaId === f.id && t.ay === ay);
      const fTz = yilTazminat.filter((t) => t.firmaId === f.id && t.ay === ay);
      if (satirlar.length > 0 || fYh.length > 0 || fTc.length > 0 || fTz.length > 0) {
        kayitli = true;
        const r = ayFirmaMetrigiHesapla(satirlar, lokHarita, fYh, fTc, fTz, fLok);
        metrikTopla(ayMetrik, r.metrik);
        aySaat += r.mesaiSaatToplam;
        aySaatKisi += r.mesaiSaatKisi;
      }
      for (const s of satirlar) {
        if (!s.sonuc) continue;
        const deptAd = pEk.get(s.personelId)?.departman?.trim();
        if (!deptAd) continue;
        let aMap = deptHarita.get(deptAd);
        if (!aMap) deptHarita.set(deptAd, (aMap = new Map()));
        let rec = aMap.get(ay);
        if (!rec) aMap.set(ay, (rec = { maliyetKurus: 0, kisiler: new Set() }));
        rec.maliyetKurus += satirMetrikleri(s).isverenMaliyetiKurus;
        rec.kisiler.add(s.personelId);
      }
    }
    ayMetrik.ortMesaiSaat = aySaatKisi > 0 ? Number((aySaat / aySaatKisi).toFixed(2)) : 0;
    metrikOranla(ayMetrik);
    aylar.push({ ay, kayitli, metrik: ayMetrik });
    if (kayitli) {
      metrikTopla(toplam, ayMetrik);
      topSaat += aySaat;
      topSaatKisi += aySaatKisi;
      sonKayitliMagaza = { total: ayMetrik.magazaSayisi, normal: ayMetrik.magazaNormalSayisi, tadilat: ayMetrik.magazaTadilatSayisi, yeni: ayMetrik.magazaYeniSayisi };
    }
  }
  toplam.ortMesaiSaat = topSaatKisi > 0 ? Number((topSaat / topSaatKisi).toFixed(2)) : 0;
  metrikOranla(toplam);
  toplam.magazaSayisi = sonKayitliMagaza.total;
  toplam.magazaNormalSayisi = sonKayitliMagaza.normal;
  toplam.magazaTadilatSayisi = sonKayitliMagaza.tadilat;
  toplam.magazaYeniSayisi = sonKayitliMagaza.yeni;

  const departmanlar: DepartmanAyMaliyet[] = [...deptHarita.entries()].map(([departman, aMap]) => {
    const dAylar = Array.from({ length: 12 }, (_, i) => {
      const a = i + 1;
      const rec = aMap.get(a);
      return { ay: a, maliyetKurus: rec?.maliyetKurus ?? 0, kisiSayisi: rec?.kisiler.size ?? 0 };
    });
    const toplamMaliyetKurus = dAylar.reduce((t, x) => t + x.maliyetKurus, 0);
    const aktifAylar = dAylar.filter((x) => x.kisiSayisi > 0);
    const ortKisiSayisi = aktifAylar.length > 0 ? Number((aktifAylar.reduce((t, x) => t + x.kisiSayisi, 0) / aktifAylar.length).toFixed(1)) : 0;
    return { departman, aylar: dAylar, toplamMaliyetKurus, ortKisiSayisi };
  }).sort((a, b) => b.toplamMaliyetKurus - a.toplamMaliyetKurus);
  return { firmaId, yil, aylar, toplam, departmanlar, tazminatlar: yilTazminat, uyarilar };
}

/* ---------------- Reel maliyet ---------------- */

/** Kuruş tutarını oranlara böler; yuvarlama artığını en yüksek paya vererek toplamı birebir korur. */
function paylastir(tutar: number, paylar: Array<{ lokasyonId: number | null; oran: number }>): number[] {
  if (paylar.length === 1) return [tutar];
  const ham = paylar.map((p) => Math.round(tutar * p.oran));
  const fark = tutar - ham.reduce((a, b) => a + b, 0);
  if (fark !== 0) {
    let enYuksekIdx = 0;
    for (let i = 1; i < paylar.length; i++) if (paylar[i]!.oran > paylar[enYuksekIdx]!.oran) enYuksekIdx = i;
    ham[enYuksekIdx] = ham[enYuksekIdx]! + fark;
  }
  return ham;
}

async function kadroLokasyonuTarihte(q: Sorgulayici, personelId: number, tarih: string): Promise<number | null> {
  const kayit = (await q.query<{ lokasyon_id: number | null }>(
    `SELECT lokasyon_id FROM personel_gecmis WHERE personel_id = $1 AND tur IN ('GİRİŞ', 'LOKASYON') AND tarih <= $2::date ORDER BY tarih DESC, id DESC LIMIT 1`, [personelId, tarih])).rows[0];
  if (kayit && kayit.lokasyon_id !== null) return Number(kayit.lokasyon_id);
  const p = (await q.query<{ lokasyon_id: number | null }>("SELECT lokasyon_id FROM personel WHERE id = $1", [personelId])).rows[0];
  return p?.lokasyon_id == null ? null : Number(p.lokasyon_id);
}

async function reel(c: Ctx, firmaId: number | null, yil: number, ay: number, dagilim: ReelMaliyetDagilimi): Promise<ReelMaliyetVerisi> {
  const q = c.db, k = c.kimlik!;
  const firmalar = await hedefFirmalar(q, k, firmaId);
  const firmaIdler = firmalar.map((f) => f.id);
  const firmaKodHarita = new Map(firmalar.map((f) => [f.id, f.kod]));
  const pEk = await personelEkHaritasi(q, firmalar);
  const lokHarita = await lokasyonHaritasi(q);
  const ticariler = await muhasebeKanallari.ticariListe(q as never, k, [firmaId, yil, ay]);
  const uyarilar: string[] = [];
  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const ayBas = `${yil}-${iki(ay)}-01`;
  const aySon = `${yil}-${iki(ay)}-${iki(sonGun)}`;

  const fiiliGunHarita = new Map<number, Array<{ lokasyonId: number; gun: number }>>();
  if (dagilim === "FIILI") {
    const satirlar = (await q.query<{ personel_id: number; lokasyon_id: number; gun: string }>(
      `SELECT k.personel_id, b.lokasyon_id, COUNT(*) AS gun FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
        WHERE k.personel_id IS NOT NULL AND b.lokasyon_id IS NOT NULL AND b.tarih BETWEEN $1::date AND $2::date AND k.firma_id = ANY($3::bigint[])
          AND b.id = (SELECT max(x.id) FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih)
        GROUP BY k.personel_id, b.lokasyon_id`, [ayBas, aySon, firmaIdler])).rows;
    for (const r of satirlar) {
      const list = fiiliGunHarita.get(Number(r.personel_id)) ?? [];
      list.push({ lokasyonId: Number(r.lokasyon_id), gun: Number(r.gun) });
      fiiliGunHarita.set(Number(r.personel_id), list);
    }
  }
  const ticariLok = new Map<string, MaliyetTicariSatiri>();
  for (const tc of ticariler) {
    if (tc.lokasyonId !== null) ticariLok.set(firmaId === null ? `L:${tc.lokasyonId}` : `${tc.firmaId}:${tc.lokasyonId}`, tc);
  }

  interface GrupBirikim {
    firmaId: number; firmaKod: string; lokasyonId: number | null; lok?: LokasyonRow; kisiPaylari: Map<number, number>;
    primNetKurus: number; mesaiNetKurus: number; mesaiSaatTop: number; mesaiSaatKisi: number; personelMaliyetiKurus: number;
    mudur: number[]; mudurYard: number[]; satisTum: number[]; satis15Ustu: number[]; kasa: number[]; depo: number[];
  }
  const gruplar = new Map<string, GrupBirikim>();
  const grupAl = (fId: number, fKod: string, lokId: number | null): GrupBirikim => {
    const lok = lokId ? lokHarita.get(lokId) : undefined;
    const key = firmaId === null ? `L:${lokId ?? 0}` : `${fId}:${lokId ?? 0}`;
    let g = gruplar.get(key);
    if (!g) {
      const sahipFirmaId = firmaId === null && lok ? lok.firma_id : fId;
      const sahipFirmaKod = firmaId === null && lok ? (firmaKodHarita.get(lok.firma_id) ?? fKod) : fKod;
      g = {
        firmaId: sahipFirmaId, firmaKod: sahipFirmaKod, lokasyonId: lokId, lok, kisiPaylari: new Map(), primNetKurus: 0, mesaiNetKurus: 0,
        mesaiSaatTop: 0, mesaiSaatKisi: 0, personelMaliyetiKurus: 0, mudur: [], mudurYard: [], satisTum: [], satis15Ustu: [], kasa: [], depo: [],
      };
      gruplar.set(key, g);
    }
    return g;
  };
  for (const tc of ticariler) if (tc.lokasyonId !== null) grupAl(tc.firmaId, tc.firmaKod, tc.lokasyonId);

  let taslak = 0;
  let kadroyaDusen = 0;
  for (const f of firmalar) {
    const donem = await bordroGetir(q, f.id, yil, ay);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    for (const s of donem.satirlar) {
      if (!s.sonuc) continue;
      const sm = satirMetrikleri(s);
      let paylar: Array<{ lokasyonId: number | null; oran: number }>;
      if (dagilim === "FIILI") {
        const gunler = fiiliGunHarita.get(s.personelId);
        if (gunler && gunler.length > 0) {
          const topGun = gunler.reduce((a, b) => a + b.gun, 0);
          paylar = gunler.map((x) => ({ lokasyonId: x.lokasyonId, oran: x.gun / topGun }));
        } else {
          kadroyaDusen++;
          paylar = [{ lokasyonId: (await kadroLokasyonuTarihte(q, s.personelId, aySon)) ?? s.lokasyonId, oran: 1 }];
        }
      } else {
        paylar = [{ lokasyonId: (await kadroLokasyonuTarihte(q, s.personelId, aySon)) ?? s.lokasyonId, oran: 1 }];
      }
      const pmPay = paylastir(sm.isverenMaliyetiKurus, paylar);
      const primPay = paylastir(sm.primNetKurus, paylar);
      const mesaiPay = paylastir(sm.mesaiNetKurus, paylar);
      let anaIdx = 0;
      for (let i = 1; i < paylar.length; i++) if (paylar[i]!.oran > paylar[anaIdx]!.oran) anaIdx = i;
      for (let i = 0; i < paylar.length; i++) {
        const pay = paylar[i]!;
        const g = grupAl(f.id, f.kod, pay.lokasyonId);
        g.kisiPaylari.set(s.personelId, (g.kisiPaylari.get(s.personelId) ?? 0) + pay.oran);
        g.primNetKurus += primPay[i]!;
        g.mesaiNetKurus += mesaiPay[i]!;
        g.personelMaliyetiKurus += pmPay[i]!;
        if (i === anaIdx) {
          if (s.puantaj.primGunu > 20) { g.mesaiSaatTop += sm.fmSaat; g.mesaiSaatKisi++; }
          const gorev = (pEk.get(s.personelId)?.gorev ?? "").toLocaleLowerCase("tr-TR");
          if (gorev.includes("müdür")) {
            if (gorev.includes("yardımcı") || gorev.includes("yrd")) g.mudurYard.push(sm.eleGecenKurus);
            else g.mudur.push(sm.eleGecenKurus);
          } else if (gorev.includes("satış")) {
            g.satisTum.push(sm.eleGecenKurus);
            if (s.puantaj.primGunu > 15) g.satis15Ustu.push(sm.eleGecenKurus);
          } else if (gorev.includes("kasa")) g.kasa.push(sm.eleGecenKurus);
          else if (gorev.includes("depo")) g.depo.push(sm.eleGecenKurus);
        }
      }
    }
  }
  if (taslak > 0) uyarilar.push(`${taslak} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`);
  if (dagilim === "FIILI" && kadroyaDusen > 0) uyarilar.push(`${kadroyaDusen} personelde bu ay PDKS lokasyon kaydı yok; Norm Kadro lokasyonuna yazıldı.`);

  const ort = (arr: number[]) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const mak = (arr: number[]) => (arr.length ? Math.max(...arr) : null);
  const satirlar: ReelMaliyetSatiri[] = [...gruplar.values()].map((g) => {
    const tcKey = g.lokasyonId !== null ? (firmaId === null ? `L:${g.lokasyonId}` : `${g.firmaId}:${g.lokasyonId}`) : "";
    const tc = tcKey ? ticariLok.get(tcKey) : undefined;
    const ciro = tc?.ciroKurus ?? 0;
    const kota = tc?.kotaKurus ?? 0;
    const mudurArr = g.mudur.length ? g.mudur : g.mudurYard;
    const kisiToplam = [...g.kisiPaylari.values()].reduce((a, b) => a + b, 0);
    return {
      firmaId: g.firmaId, firmaKod: g.firmaKod, lokasyonId: g.lokasyonId, kod: g.lok?.kod ?? "YOK", ad: g.lok?.ad ?? "(Lokasyon atanmamış)",
      birim: g.lok?.birim ?? "DİĞER", konsept: g.lok?.konsept ?? null, kategori: g.lok?.kategori ?? null, bolge: g.lok?.bolge ?? null, derece: g.lok?.derece ?? null,
      il: g.lok?.il ?? null, m2: g.lok?.m2 ?? null, normKadro: g.lok?.norm_kadro ?? null, durum: tc?.durum ?? g.lok?.durum ?? "NORMAL",
      kisiSayisi: Math.round(kisiToplam * 100) / 100, ciroKurus: ciro, kotaKurus: kota, basariOrani: kota > 0 ? ciro / kota : null, adet: tc?.adet ?? 0,
      primNetKurus: g.primNetKurus, mesaiNetKurus: g.mesaiNetKurus,
      ortMesaiSaat: g.mesaiSaatKisi > 0 ? Number((g.mesaiSaatTop / g.mesaiSaatKisi).toFixed(2)) : 0,
      personelMaliyetiKurus: g.personelMaliyetiKurus, pmCiroOrani: ciro > 0 ? g.personelMaliyetiKurus / ciro : null,
      mudurKurus: ort(mudurArr), satisMakKurus: mak(g.satisTum), satisOrtKurus: ort(g.satis15Ustu), kasaKurus: mak(g.kasa), depoKurus: mak(g.depo),
    };
  }).sort((a, b) => a.firmaKod.localeCompare(b.firmaKod, "tr") || a.kod.localeCompare(b.kod, "tr"));

  const toplam = satirlar.reduce((acc, s) => {
    acc.kisiSayisi = Math.round((acc.kisiSayisi + s.kisiSayisi) * 100) / 100;
    acc.normKadro += s.normKadro ?? 0;
    acc.ciroKurus += s.ciroKurus;
    acc.kotaKurus += s.kotaKurus;
    acc.adet += s.adet;
    acc.primNetKurus += s.primNetKurus;
    acc.mesaiNetKurus += s.mesaiNetKurus;
    acc.personelMaliyetiKurus += s.personelMaliyetiKurus;
    return acc;
  }, { kisiSayisi: 0, normKadro: 0, ciroKurus: 0, kotaKurus: 0, basariOrani: null as number | null, adet: 0, primNetKurus: 0, mesaiNetKurus: 0, personelMaliyetiKurus: 0, pmCiroOrani: null as number | null });
  toplam.basariOrani = toplam.kotaKurus > 0 ? toplam.ciroKurus / toplam.kotaKurus : null;
  toplam.pmCiroOrani = toplam.ciroKurus > 0 ? toplam.personelMaliyetiKurus / toplam.ciroKurus : null;
  return { firmaId, yil, ay, dagilim, satirlar, toplam, uyarilar };
}

export const muhasebeRaporKanallari = {
  async konsolide(c: Ctx, a: unknown[]): Promise<KonsolideMaliyetVerisi> {
    const [firmaId, yil, ay] = dogrula(z.tuple([firmaOpsT, yilT, ayT]), a);
    return konsolide(c, firmaId, yil, ay);
  },
  async yillik(c: Ctx, a: unknown[]): Promise<YillikMaliyetVerisi> {
    const [firmaId, yil] = dogrula(z.tuple([firmaOpsT, yilT]), a);
    return yillik(c, firmaId, yil);
  },
  async reel(c: Ctx, a: unknown[]): Promise<ReelMaliyetVerisi> {
    const [firmaId, yil, ay, dagilim] = dogrula(z.tuple([firmaOpsT, yilT, ayT, z.enum(["FIILI", "KADRO"]).nullish()]), a);
    return reel(c, firmaId, yil, ay, (dagilim ?? "FIILI") as ReelMaliyetDagilimi);
  },
  async aylikExcel(c: Ctx, a: unknown[]): Promise<ExcelSonucu> {
    const [firmaId, yil, ay] = dogrula(z.tuple([firmaOpsT, yilT, ayT]), a);
    const kon = await konsolide(c, firmaId, yil, ay);
    const reelV = await reel(c, firmaId, yil, ay, "FIILI");
    const tah = await muhasebeKanallari.tahakkuk(c.db as never, c.kimlik!, [firmaId, yil, ay]);
    const bayt = await aylikKapanisExcel(kon, reelV, tah, firmaId, yil, ay);
    return excelSonucu(c, await firmaKodu(c, firmaId), `${yil}-${iki(ay)} Aylik Kapanis`, bayt, "MUHASEBE_AYLIK_EXCEL", { firmaId, yil, ay });
  },
  async yillikExcel(c: Ctx, a: unknown[]): Promise<ExcelSonucu> {
    const [firmaId, yil] = dogrula(z.tuple([firmaOpsT, yilT]), a);
    const bayt = await yillikMaliyetExcel(await yillik(c, firmaId, yil), firmaId, yil);
    return excelSonucu(c, await firmaKodu(c, firmaId), `${yil} Yillik Maliyet Raporu`, bayt, "MUHASEBE_YILLIK_EXCEL", { firmaId, yil });
  },
};

interface ExcelSonucu { dosyaAdi: string; mime: string; veri: string }
async function firmaKodu(c: Ctx, firmaId: number | null): Promise<string> {
  if (firmaId === null) return "TumFirmalar";
  return (await c.db.query<{ kod: string }>("SELECT kod FROM firma WHERE id = $1", [firmaId])).rows[0]?.kod ?? "Firma";
}
async function excelSonucu(c: Ctx, kod: string, ad: string, bayt: Buffer, olay: string, ayrinti: Record<string, unknown>): Promise<ExcelSonucu> {
  if (bayt.length > 40 * 1024 * 1024) throw new HttpHatasi(422, "gecersiz-girdi", "Excel çıktısı çok büyük");
  await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "muhasebe", olay, yeni: ayrinti, ip: c.ip });
  return { dosyaAdi: `${kod} ${ad}.xlsx`.replace(/[\\/:*?"<>|]/g, "_"), mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: bayt.toString("base64") };
}
