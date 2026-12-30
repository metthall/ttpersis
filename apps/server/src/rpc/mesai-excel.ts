/**
 * Mesai Excel sonucu işleme ve "Onayla → bordroya" kanalları:
 * `mesai:excelOku/excelOnizle/excelKaydet/excelSil`, `mesai:onayla/onayGeriAl` (packages/db/src/mesai.ts ile aynı kurallar).
 * Excel tarayıcıdan `POST /api/yukle?amac=excel` ile yüklenir, kanala `yukleme:<kimlik>` olarak verilir; Python `excel.oku` okur.
 * Onay, bordrodaki "FAZLA MESAİ" ödeme kalemini yazar (ay bitmiş ve bordro kilitli değilse); geri alınabilir; her adım denetim izinde.
 * Fark: masaüstü onay öncesi otomatik dosya yedeği alır; sunucuda zamanlanmış yedek (her gün 20:00) esastır, onay öncesi ayrı yedek AÇIK.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { bosMu, hucreCoz, sade, type AlanTanimi } from "@bordro/db/ice-alanlar";
import type { IceKaynak, MesaiExcelEslesme, MesaiExcelOnizleme, MesaiExcelOnizlemeSatiri } from "@bordro/db/tipler";
import { z } from "zod";
import { bordroGetir } from "../bordro/servis.js";
import { puantajYaz } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { kilitSahibiMi, kilitYokHatasi } from "../rotalar/kilit.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { onayOncesiYedekAl } from "../yedek-zamanlayici.js";
import { FM_ODEMESI, ayBitti, kurallariOku, mesaiAyiAcik, mesaiAyiHesapla, mesaiTutari, netAylik } from "./mesai.js";
import { yuklemeKimligi } from "./pdks.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const idler = z.array(id).max(5000);
const eslesmeT = z.object({
  tc: z.number().int().min(0).nullish(), sicil: z.number().int().min(0).nullish(), fazlaSaat: z.number().int().min(0).nullish(),
  tatilSaat: z.number().int().min(0).nullish(), tutar: z.number().int().min(0).nullish(),
}) as unknown as z.ZodType<MesaiExcelEslesme>;

const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
async function kilitGerekli(db: Havuz, k: Kimlik, firmaId: number, yil: number, ay: number): Promise<void> {
  if (!(await kilitSahibiMi(db, k, firmaId, yil, ay))) throw kilitYokHatasi(firmaId, [[yil, ay]]);
}
async function bordroKilitliDegil(db: Havuz | Istemci, firmaId: number, yil: number, ay: number): Promise<void> {
  if ((await bordroGetir(db, firmaId, yil, ay)).durum === "KİLİTLİ") throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; önce kilidi açın");
}

/* ---- Bellekte tutulan okunmuş dosyalar (kullanıcı başına 3, 1 saat) ---- */
const kaynaklar = new Map<string, { k: IceKaynak; zaman: number }>();
function sakla(kullaniciId: number, anahtar: string, k: IceKaynak): void {
  const simdi = Date.now();
  for (const [a, v] of kaynaklar) if (simdi - v.zaman > 3_600_000) kaynaklar.delete(a);
  const tam = `${kullaniciId}|${anahtar}`;
  kaynaklar.delete(tam);
  kaynaklar.set(tam, { k, zaman: simdi });
  const benim = [...kaynaklar.keys()].filter((x) => x.startsWith(`${kullaniciId}|`));
  while (benim.length > 3) kaynaklar.delete(benim.shift()!);
}
function getir(kullaniciId: number, anahtar: string): IceKaynak {
  const v = kaynaklar.get(`${kullaniciId}|${anahtar}`);
  if (!v || Date.now() - v.zaman > 3_600_000) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Dosya yeniden okunmalı (süre doldu ya da sunucu yeniden başladı).");
  return v.k;
}

const EXCEL_ALANLARI = {
  tc: { alan: "tc", ad: "TC kimlik no", tip: "tc" } as AlanTanimi,
  sicil: { alan: "sicil", ad: "Sicil no", tip: "metin" } as AlanTanimi,
  fazlaSaat: { alan: "fazlaSaat", ad: "Fazla saat", tip: "saat" } as AlanTanimi,
  tatilSaat: { alan: "tatilSaat", ad: "Resmi tatil saati", tip: "saat" } as AlanTanimi,
  tutar: { alan: "tutar", ad: "Net tutar", tip: "tutar" } as AlanTanimi,
};
const EXCEL_ES_ADLAR: Record<keyof MesaiExcelEslesme, string[]> = {
  tc: ["tc", "tc no", "tckn", "tc kimlik", "tc kimlik no", "tc kimlik numarasi", "kimlik no"],
  sicil: ["sicil", "sicil no", "personel no", "musteri no personel", "musteri personel no", "kart no"],
  fazlaSaat: ["fazla saat", "fazla mesai", "fazla mesai saati", "fm1", "fm 1", "fm saat", "mesai saati", "odenecek saat", "mesai"],
  tatilSaat: ["resmi tatil", "resmi tatil saati", "tatil saati", "bayram saati", "bayram mesaisi", "fm2", "fm 2", "tatil"],
  tutar: ["net tutar", "mesai tutari", "fazla mesai tutari", "odenecek tutar", "tutar", "mesai ucreti"],
};
export function mesaiExcelOtomatikEslestir(basliklar: readonly string[]): MesaiExcelEslesme {
  const sutunlar = basliklar.map(sade);
  const kullanilan = new Set<number>();
  const sonuc: MesaiExcelEslesme = {};
  for (const alan of Object.keys(EXCEL_ES_ADLAR) as Array<keyof MesaiExcelEslesme>) {
    for (const ad of EXCEL_ES_ADLAR[alan].map(sade)) {
      const i = sutunlar.findIndex((s, n) => s === ad && !kullanilan.has(n));
      if (i >= 0) { sonuc[alan] = i; kullanilan.add(i); break; }
    }
  }
  return sonuc;
}

interface Kart { id: number; ad: string; soyad: string; tc_kimlik_no: string | null; sicil_no: string | null }

async function onizle(db: Havuz | Istemci, firmaId: number, yil: number, ay: number, kaynak: IceKaynak, eslesme: MesaiExcelEslesme): Promise<MesaiExcelOnizleme> {
  const genelHatalar: string[] = [];
  const secili = (Object.entries(eslesme) as Array<[keyof MesaiExcelEslesme, number | null | undefined]>).filter(([, v]) => v !== null && v !== undefined);
  if (eslesme.tc == null && eslesme.sicil == null) genelHatalar.push("TC kimlik no ya da Sicil no sütunu seçilmeli");
  if (eslesme.fazlaSaat == null && eslesme.tatilSaat == null && eslesme.tutar == null) genelHatalar.push("Fazla saat, Resmi tatil saati ya da Net tutar sütunlarından en az biri seçilmeli");
  for (const [alan, sutun] of secili) if (!Number.isInteger(sutun) || sutun! < 0 || sutun! >= kaynak.basliklar.length) genelHatalar.push(`${EXCEL_ALANLARI[alan].ad}: seçilen sütun dosyada yok`);
  if (genelHatalar.length) return { dosya: kaynak.dosya, sayfa: kaynak.sayfa, genelHatalar, satirlar: [], gecerli: 0, hatali: 0 };

  const personeller = (await db.query<Kart>("SELECT id, ad, soyad, tc_kimlik_no, sicil_no FROM personel WHERE firma_id = $1", [firmaId])).rows.map((p) => ({ ...p, id: Number(p.id) }));
  const tcHarita = new Map<string, Kart[]>(), sicilHarita = new Map<string, Kart[]>();
  for (const p of personeller) {
    const tc = p.tc_kimlik_no?.trim(); if (tc) tcHarita.set(tc, [...(tcHarita.get(tc) ?? []), p]);
    const sc = p.sicil_no?.trim(); if (sc) sicilHarita.set(sc, [...(sicilHarita.get(sc) ?? []), p]);
  }
  const mevcutExcel = new Set((await db.query<{ personel_id: number }>(
    "SELECT e.personel_id FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = $1 AND e.yil = $2 AND e.ay = $3", [firmaId, yil, ay])).rows.map((r) => Number(r.personel_id)));
  const bordro = new Map((await bordroGetir(db, firmaId, yil, ay)).satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
  const k = await kurallariOku(db);

  const birlesik = new Map<number, MesaiExcelOnizlemeSatiri>();
  const hataliSatirlar: MesaiExcelOnizlemeSatiri[] = [];
  for (const r of kaynak.satirlar) {
    const hucre = (alan: keyof MesaiExcelEslesme) => (eslesme[alan] != null ? r.h[eslesme[alan]!] : undefined);
    if (secili.every(([alan]) => bosMu(hucre(alan)))) continue;
    const notlar: string[] = [];
    let tc: string | null = null, sicil: string | null = null, kisi: Kart | null = null;
    if (eslesme.tc != null && !bosMu(hucre("tc"))) {
      const c = hucreCoz(EXCEL_ALANLARI.tc, hucre("tc")!);
      if (!c.tamam) notlar.push(`Satır ${r.no}: ${c.hata}`);
      else {
        tc = String(c.deger);
        const aday = tcHarita.get(tc) ?? [];
        if (aday.length === 1) kisi = aday[0]!; else if (aday.length > 1) notlar.push(`Satır ${r.no}: aynı TC ile birden çok kart var`); else notlar.push(`Satır ${r.no}: TC firmada bulunamadı`);
      }
    }
    if (!kisi && !tc && eslesme.sicil != null && !bosMu(hucre("sicil"))) {
      const c = hucreCoz(EXCEL_ALANLARI.sicil, hucre("sicil")!);
      if (!c.tamam) notlar.push(`Satır ${r.no}: ${c.hata}`);
      else {
        sicil = String(c.deger);
        const aday = sicilHarita.get(sicil) ?? [];
        if (aday.length === 1) kisi = aday[0]!; else if (aday.length > 1) notlar.push(`Satır ${r.no}: sicil (${sicil}) birden çok kartta tanımlı`); else notlar.push(`Satır ${r.no}: sicil (${sicil}) firmada bulunamadı`);
      }
    }
    if (!kisi && !notlar.length) notlar.push(`Satır ${r.no}: TC veya sicil boş`);
    let fazlaDk = 0, tatilDk = 0, tutarKurus: number | null = null, degerVar = false;
    if (eslesme.fazlaSaat != null && !bosMu(hucre("fazlaSaat"))) { degerVar = true; const c = hucreCoz(EXCEL_ALANLARI.fazlaSaat, hucre("fazlaSaat")!); if (!c.tamam) notlar.push(`Satır ${r.no} fazla saat: ${c.hata}`); else fazlaDk = Math.round(Number(c.deger) * 60); }
    if (eslesme.tatilSaat != null && !bosMu(hucre("tatilSaat"))) { degerVar = true; const c = hucreCoz(EXCEL_ALANLARI.tatilSaat, hucre("tatilSaat")!); if (!c.tamam) notlar.push(`Satır ${r.no} resmi tatil: ${c.hata}`); else tatilDk = Math.round(Number(c.deger) * 60); }
    if (eslesme.tutar != null && !bosMu(hucre("tutar"))) { degerVar = true; const c = hucreCoz(EXCEL_ALANLARI.tutar, hucre("tutar")!); if (!c.tamam) notlar.push(`Satır ${r.no} tutar: ${c.hata}`); else tutarKurus = Number(c.deger); }
    if (!degerVar) notlar.push(`Satır ${r.no}: saat ya da tutar boş`);
    if (!kisi || notlar.length) {
      hataliSatirlar.push({ personelId: kisi?.id ?? null, tc: tc ?? kisi?.tc_kimlik_no ?? null, sicil: sicil ?? kisi?.sicil_no ?? null, ad: kisi ? `${kisi.ad} ${kisi.soyad}` : (tc ?? sicil ?? `Satır ${r.no}`), fazlaDk, tatilDk, tutarKurus, hesapTutarKurus: 0, durum: "HATA", notlar });
      continue;
    }
    const onceki = birlesik.get(kisi.id);
    if (onceki) {
      onceki.fazlaDk += fazlaDk; onceki.tatilDk += tatilDk;
      if (tutarKurus !== null) onceki.tutarKurus = (onceki.tutarKurus ?? 0) + tutarKurus;
      if (!onceki.notlar.includes("Birden çok satır birleştirildi")) onceki.notlar.push("Birden çok satır birleştirildi");
    } else {
      birlesik.set(kisi.id, { personelId: kisi.id, tc: kisi.tc_kimlik_no, sicil: kisi.sicil_no, ad: `${kisi.ad} ${kisi.soyad}`, fazlaDk, tatilDk, tutarKurus, hesapTutarKurus: 0, durum: mevcutExcel.has(kisi.id) ? "GÜNCELLE" : "YENİ", notlar: [] });
    }
  }
  for (const s of birlesik.values()) {
    const na = netAylik(bordro.get(s.personelId!));
    if (s.tutarKurus !== null) s.hesapTutarKurus = s.tutarKurus;
    else if (na === null) { s.hesapTutarKurus = 0; if (s.fazlaDk > 0 || s.tatilDk > 0) s.notlar.push("Net maaş bulunamadı; tutar 0"); }
    else s.hesapTutarKurus = mesaiTutari(na, s.fazlaDk, k.fazlaSaatYuzde) + mesaiTutari(na, s.tatilDk, k.resmiTatilYuzde);
  }
  return { dosya: kaynak.dosya, sayfa: kaynak.sayfa, genelHatalar, satirlar: [...birlesik.values(), ...hataliSatirlar], gecerli: birlesik.size, hatali: hataliSatirlar.length };
}

export const mesaiExcelKanallari = {
  async excelOku(c: Ctx, a: unknown[]) {
    const [yol, sayfa, baslikSatiri] = dogrula(z.tuple([z.string(), z.string().nullish(), z.number().int().min(1).max(200).nullish()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "excel");
    let k: IceKaynak;
    try { k = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 }, 300_000); } finally { await g.bitir(); }
    const anahtar = `${yol}|${k.sayfa}|${k.baslikSatiri}`;
    sakla(c.kimlik!.kullaniciId, anahtar, k);
    const ornekler = k.basliklar.map((_, i) => {
      const o: string[] = [];
      for (const s of k.satirlar) { const h = s.h[i]; if (h !== null && h !== undefined) o.push(String(h)); if (o.length === 3) break; }
      return o;
    });
    return { anahtar, dosya: k.dosya, sayfalar: k.sayfalar, sayfa: k.sayfa, baslikSatiri: k.baslikSatiri, basliklar: k.basliklar, ornekler, satirSayisi: k.satirlar.length, oneri: mesaiExcelOtomatikEslestir(k.basliklar) };
  },

  async excelOnizle(c: Ctx, a: unknown[]): Promise<MesaiExcelOnizleme> {
    const [firmaId, yil, ay, anahtar, eslesme] = dogrula(z.tuple([id, yilT, ayT, z.string(), eslesmeT]), a);
    firmaKapisi(c.kimlik!, firmaId);
    return onizle(c.db, firmaId, yil, ay, getir(c.kimlik!.kullaniciId, anahtar), eslesme);
  },

  async excelKaydet(c: Ctx, a: unknown[], bugun = new Date()): Promise<{ yazilan: number; atlanan: number }> {
    const [firmaId, yil, ay, anahtar, eslesme, secim] = dogrula(z.tuple([id, yilT, ayT, z.string(), eslesmeT, idler.nullish()]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    if (!ayBitti(yil, ay, bugun)) throw new HttpHatasi(409, "ay-bitmedi", "Ay bitmeden mesai işlenemez");
    await bordroKilitliDegil(c.db, firmaId, yil, ay);
    await mesaiAyiAcik(c.db, firmaId, yil, ay);
    const kaynak = getir(k.kullaniciId, anahtar);
    const on = await onizle(c.db, firmaId, yil, ay, kaynak, eslesme);
    if (on.genelHatalar.length) throw new HttpHatasi(422, "gecersiz-girdi", on.genelHatalar[0]!);
    const sec = secim ? new Set(secim) : null;
    return islem(c.db, async (q) => {
      await mesaiAyiAcik(q, firmaId, yil, ay);
      let yazilan = 0, atlanan = 0;
      for (const s of on.satirlar) {
        if (s.durum === "HATA" || s.personelId === null) { atlanan++; continue; }
        if (sec && !sec.has(s.personelId)) continue;
        const eski = (await q.query("SELECT * FROM mesai_excel WHERE personel_id = $1 AND yil = $2 AND ay = $3", [s.personelId, yil, ay])).rows[0];
        const yeni = { personel_id: s.personelId, yil, ay, fazla_dk: s.fazlaDk, tatil_dk: s.tatilDk, tutar_kurus: s.tutarKurus, dosya: kaynak.dosya, kullanici: k.kullaniciAdi };
        const kid = Number((await q.query<{ id: number }>(
          `INSERT INTO mesai_excel (personel_id, yil, ay, fazla_dk, tatil_dk, tutar_kurus, dosya, kullanici) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (personel_id, yil, ay) DO UPDATE SET fazla_dk = EXCLUDED.fazla_dk, tatil_dk = EXCLUDED.tatil_dk, tutar_kurus = EXCLUDED.tutar_kurus,
             dosya = EXCLUDED.dosya, kullanici = EXCLUDED.kullanici, zaman = now() RETURNING id`,
          [s.personelId, yil, ay, s.fazlaDk, s.tatilDk, s.tutarKurus, kaynak.dosya, k.kullaniciAdi])).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_excel", kayitId: kid, islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni, ip: c.ip });
        yazilan++;
      }
      return { yazilan, atlanan };
    });
  },

  async excelSil(c: Ctx, a: unknown[]): Promise<number> {
    const [firmaId, yil, ay, secim] = dogrula(z.tuple([id, yilT, ayT, idler.nullish()]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    await bordroKilitliDegil(c.db, firmaId, yil, ay);
    await mesaiAyiAcik(c.db, firmaId, yil, ay);
    const sec = secim ? new Set(secim) : null;
    return islem(c.db, async (q) => {
      await mesaiAyiAcik(q, firmaId, yil, ay);
      const tumu = (await q.query<{ id: number; personel_id: number }>(
        "SELECT e.* FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = $1 AND e.yil = $2 AND e.ay = $3", [firmaId, yil, ay])).rows;
      let silinen = 0;
      for (const e of tumu) {
        if (sec && !sec.has(Number(e.personel_id))) continue;
        await q.query("DELETE FROM mesai_excel WHERE id = $1", [e.id]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_excel", kayitId: Number(e.id), islem: "SİL", eski: e, ip: c.ip });
        silinen++;
      }
      return silinen;
    });
  },

  /** Seçili kişilerin hesaplanan mesai tutarını bordroya "FAZLA MESAİ" ödemesi olarak yazar; onay kaydı tutulur. */
  async onayla(c: Ctx, a: unknown[], bugun = new Date()): Promise<{ onaylanan: number; toplamKurus: number; yedek: string }> {
    const [firmaId, yil, ay, secim] = dogrula(z.tuple([id, yilT, ayT, idler]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    if (!izinVar(k, "alan.ucret.degistir")) throw new HttpHatasi(403, "alan-izni-yok", "Tutar girişi için ücret değiştirme izni (alan.ucret.degistir) gerekli");
    const tekil = [...new Set(secim)];
    if (!tekil.length) return { onaylanan: 0, toplamKurus: 0, yedek: "" };
    await kilitGerekli(c.db, k, firmaId, yil, ay);
    await mesaiAyiAcik(c.db, firmaId, yil, ay);
    // Masaüstündeki güvence: bordroya yazmadan ÖNCE şifreli yedek (ayarlıysa; alınamazsa işlem yapılmaz)
    let yedekDurumu = "Yedek ayarlı olmadığı için işlem öncesi yedek alınmadı";
    try {
      const y = await onayOncesiYedekAl(c.log);
      if (y.durum === "alindi") yedekDurumu = "İşlem öncesi yedek alındı";
    } catch (e) {
      const kod = (e as { yedekKodu?: number }).yedekKodu;
      throw new HttpHatasi(kod === 4 ? 409 : 503, kod === 4 ? "yedek-suruyor" : "yedek-alinamadi", (e as Error).message);
    }
    return islem(c.db, async (q) => {
      await mesaiAyiAcik(q, firmaId, yil, ay); // yedek alınırken ay kapatılmış olabilir
      const m = await mesaiAyiHesapla(q, k, firmaId, yil, ay, bugun);
      if (!m.bitti) throw new HttpHatasi(409, "ay-bitmedi", "Ay bitmeden mesai onaylanmaz");
      if (m.bordroKilitli) throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; mesai onaylamak için önce kilidi açın");
      const bordro = await bordroGetir(q, firmaId, yil, ay);
      const sonSatirlar = new Map(bordro.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
      const mesaiMap = new Map(m.satirlar.filter((s) => s.personelId !== null).map((s) => [s.personelId!, s]));
      const kayitlar: Array<{ personelId: number; istihdamId: null; puantaj: (typeof bordro.satirlar)[number]["puantaj"] }> = [];
      const onaylar: Array<(typeof m.satirlar)[number]> = [];
      let toplamKurus = 0;
      for (const pid of tekil) {
        const s = mesaiMap.get(pid);
        if (!s) throw new HttpHatasi(404, "bulunamadi", `Personel #${pid} bu ayın mesai listesinde yok`);
        const bs = sonSatirlar.get(pid);
        if (!bs) throw new HttpHatasi(422, "gecersiz-girdi", `${s.ad}: bu ayın bordrosunda yok`);
        if (!s.excelTutarMi && (s.odenecekDk > 0 || s.tatilDk > 0) && s.netAylikKurus === null) throw new HttpHatasi(422, "gecersiz-girdi", `${s.ad}: net maaş bulunamadığı için tutar hesaplanamadı`);
        const odemeler = { ...bs.puantaj.odemeler };
        if (s.tutarKurus > 0) odemeler[FM_ODEMESI] = s.tutarKurus; else delete odemeler[FM_ODEMESI];
        kayitlar.push({ personelId: pid, istihdamId: null, puantaj: { ...bs.puantaj, odemeler } });
        onaylar.push(s);
        toplamKurus += s.tutarKurus;
      }
      await puantajYaz(q, k.kullaniciAdi, c.ip, firmaId, yil, ay, kayitlar, false);
      for (const s of onaylar) {
        const pid = s.personelId!;
        const eski = (await q.query("SELECT * FROM mesai_onay WHERE personel_id = $1 AND yil = $2 AND ay = $3", [pid, yil, ay])).rows[0];
        const yeni = { personel_id: pid, yil, ay, kaynak: s.kaynak, fazla_dk: s.odenecekDk, tatil_dk: s.tatilDk, tutar_kurus: s.tutarKurus, kullanici: k.kullaniciAdi };
        const kid = Number((await q.query<{ id: number }>(
          `INSERT INTO mesai_onay (personel_id, yil, ay, kaynak, fazla_dk, tatil_dk, tutar_kurus, kullanici) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (personel_id, yil, ay) DO UPDATE SET kaynak = EXCLUDED.kaynak, fazla_dk = EXCLUDED.fazla_dk, tatil_dk = EXCLUDED.tatil_dk,
             tutar_kurus = EXCLUDED.tutar_kurus, kullanici = EXCLUDED.kullanici, zaman = now() RETURNING id`,
          [pid, yil, ay, s.kaynak, s.odenecekDk, s.tatilDk, s.tutarKurus, k.kullaniciAdi])).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_onay", kayitId: kid, islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni, ip: c.ip });
      }
      return { onaylanan: onaylar.length, toplamKurus, yedek: yedekDurumu };
    });
  },

  async onayGeriAl(c: Ctx, a: unknown[]): Promise<{ geriAlinan: number }> {
    const [firmaId, yil, ay, secim] = dogrula(z.tuple([id, yilT, ayT, idler]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    const tekil = [...new Set(secim)];
    if (!tekil.length) return { geriAlinan: 0 };
    await kilitGerekli(c.db, k, firmaId, yil, ay);
    await mesaiAyiAcik(c.db, firmaId, yil, ay);
    return islem(c.db, async (q) => {
      await mesaiAyiAcik(q, firmaId, yil, ay);
      const bordro = await bordroGetir(q, firmaId, yil, ay);
      if (bordro.durum === "KİLİTLİ") throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; önce kilidi açın");
      const sonSatirlar = new Map(bordro.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
      const kayitlar: Array<{ personelId: number; istihdamId: null; puantaj: (typeof bordro.satirlar)[number]["puantaj"] }> = [];
      let geriAlinan = 0;
      for (const pid of tekil) {
        const eski = (await q.query<{ id: number }>(
          "SELECT o.* FROM mesai_onay o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = $1 AND o.personel_id = $2 AND o.yil = $3 AND o.ay = $4", [firmaId, pid, yil, ay])).rows[0];
        if (!eski) continue;
        const bs = sonSatirlar.get(pid);
        if (bs && FM_ODEMESI in bs.puantaj.odemeler) {
          const odemeler = { ...bs.puantaj.odemeler };
          delete odemeler[FM_ODEMESI];
          kayitlar.push({ personelId: pid, istihdamId: null, puantaj: { ...bs.puantaj, odemeler } });
        }
        await q.query("DELETE FROM mesai_onay WHERE id = $1", [eski.id]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_onay", kayitId: Number(eski.id), islem: "SİL", eski, ip: c.ip });
        geriAlinan++;
      }
      if (kayitlar.length) await puantajYaz(q, k.kullaniciAdi, c.ip, firmaId, yil, ay, kayitlar, false);
      return { geriAlinan };
    });
  },
};
