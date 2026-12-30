/**
 * Multinet kart numarası + yükleme Excel'i (`yemek:kart*`, `yemek:yuklemeKontrol`, `yemek:yuklemeExcel`).
 * Kart numarası HASSAS: metin saklanır (baştaki 0 korunur), kişide tek aktif kart, aynı firmada tek aktif numara, değişimde eski kart kapanır (geçmiş).
 * Görme: `multinet.oku` maskeli (son 4), tam numara `multinet.kartgor`; yazma `multinet.kartyaz`; Excel indirme `multinet.yukle`.
 * Denetim izine/günlüğe yalnız maskeli numara yazılır. Yükleme Excel'i yalnız ONAYLI satırlardan, Multinet şablonuyla birebir üretilir
 * (KartYukleme: A "Kart Numarası" metin, B "Tutar" 0.00; tutar = o ay karta yüklenecek net, mahsup düşülmüş; 0/eksi yazılmaz).
 * Kart eksik/yinelenen kişi varsa dosya ÜRETİLMEZ (liste döner). Ayrı yemek/yol dosyasında mahsup önce yemekten düşülür (varsayım, AÇIK).
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { bosMu, sade } from "@bordro/db/ice-alanlar";
import type {
  IceKaynak, MultinetKartExcelDosya, MultinetKartExcelOnizleme, MultinetKartExcelSatiri, MultinetKartGecmisSatiri, MultinetKartSatiri,
  MultinetYuklemeKontrolu, MultinetYuklemeSorunu, MultinetYuklemeTuru,
} from "@bordro/db/tipler";
import ExcelJS from "exceljs";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

export const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
export const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
export const idT = z.number().int().positive();
export const yilT = z.number().int().min(2000).max(2100);
export const ayT = z.number().int().min(1).max(12);
const turT = z.enum(["TOPLAM", "YEMEK", "YOL"]);

/** Kart numarası: yalnız rakam, 8–32 hane (metin; boşluk/tire temizlenir). Geçersizse null. */
export function kartNoTemizle(ham: unknown): string | null {
  if (ham === null || ham === undefined) return null;
  const s = (typeof ham === "number" ? (Number.isSafeInteger(ham) ? String(ham) : "") : String(ham)).replace(/[\s-]/g, "");
  return /^[0-9]{8,32}$/.test(s) ? s : null;
}
export const kartMaskele = (no: string): string => `•••• ${no.slice(-4)}`;

interface KartDb { id: number; personel_id: number; kisi_id: number | null; kart_no: string; baslangic: string }

/** Kart sahibi anahtarı: kişi kartı (kisi_id) varsa kişi — yeniden giriş/nakil yeni personel kaydı açsa da aynı kart; yoksa personel kaydı. */
export const kartAnahtari = (kisiId: number | null | undefined, personelId: number): string => (kisiId ? `k${Number(kisiId)}` : `p${personelId}`);

/** Firmadaki aktif kartlar: kart sahibi anahtarı → kart. */
async function aktifKartlar(db: Havuz | Istemci, firmaId: number): Promise<Map<string, KartDb>> {
  const r = await db.query<KartDb>("SELECT id, personel_id, kisi_id, kart_no, to_char(baslangic, 'YYYY-MM-DD') AS baslangic FROM multinet_kart WHERE firma_id = $1 AND bitis IS NULL", [firmaId]);
  return new Map(r.rows.map((x) => {
    const kart = { ...x, id: Number(x.id), personel_id: Number(x.personel_id), kisi_id: x.kisi_id == null ? null : Number(x.kisi_id) };
    return [kartAnahtari(kart.kisi_id, kart.personel_id), kart];
  }));
}

/* ---- Excel okuma önbelleği (kullanıcı başına 2, 1 saat) ---- */
const kaynaklar = new Map<string, { k: IceKaynak; zaman: number; firmaId: number }>();
export function sakla(kullaniciId: number, anahtar: string, firmaId: number, k: IceKaynak): void {
  const simdi = Date.now();
  for (const [a, v] of kaynaklar) if (simdi - v.zaman > 3_600_000) kaynaklar.delete(a);
  kaynaklar.delete(`${kullaniciId}|${anahtar}`);
  kaynaklar.set(`${kullaniciId}|${anahtar}`, { k, zaman: simdi, firmaId });
  const benim = [...kaynaklar.keys()].filter((x) => x.startsWith(`${kullaniciId}|`));
  while (benim.length > 2) kaynaklar.delete(benim.shift()!);
}
export function getir(kullaniciId: number, anahtar: string, firmaId: number): IceKaynak {
  const v = kaynaklar.get(`${kullaniciId}|${anahtar}`);
  if (!v || Date.now() - v.zaman > 3_600_000) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Dosya yeniden okunmalı (süre doldu ya da sunucu yeniden başladı).");
  if (v.firmaId !== firmaId) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Dosya başka bir firma için okunmuştu; yeniden seçin.");
  return v.k;
}

const KART_BASLIK = ["kart numarasi", "kart no", "kart numara", "multinet kart no", "multinet kart numarasi", "kartno"].map(sade);
export const SICIL_BASLIK = ["sicil", "sicil no", "personel no", "musteri no personel", "personel sicil no"].map(sade);
const TC_BASLIK = ["tc", "tc no", "tckn", "tc kimlik", "tc kimlik no", "tc kimlik numarasi", "kimlik no"].map(sade);
export const sutunBul = (basliklar: readonly string[], adlar: string[]): number | null => { const i = basliklar.map(sade).findIndex((b) => adlar.includes(b)); return i >= 0 ? i : null; };

interface SicilTc { id: number; kisi_id: number | null; ad: string; soyad: string; tc_kimlik_no: string | null; sicil_no: string | null; isten_cikis: string | null }

async function kartExcelOnizleHesap(db: Havuz | Istemci, firmaId: number, kaynak: IceKaynak, kartSutun: number, sicilSutun: number | null, tcSutun: number | null): Promise<MultinetKartExcelOnizleme> {
  const genel: string[] = [];
  if (sicilSutun == null && tcSutun == null) genel.push("Sicil no ya da TC kimlik no sütunu bulunamadı; kişiyi eşleştirmek için en az biri gerekir.");
  const satirlar: MultinetKartExcelSatiri[] = [];
  if (genel.length) return { dosya: kaynak.dosya, genelHatalar: genel, satirlar, yeni: 0, degisir: 0, ayni: 0, hatali: 0 };
  // Ayrılmış kişiler de eşleşir (geçmiş ay yüklemesi için kart girilebilsin); aynı kişinin birden çok istihdam kaydı tek kişi sayılır.
  const kisiler = (await db.query<SicilTc>("SELECT id, kisi_id, ad, soyad, tc_kimlik_no, sicil_no, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis FROM personel WHERE firma_id = $1", [firmaId])).rows.map((p) => ({ ...p, id: Number(p.id), kisi_id: p.kisi_id == null ? null : Number(p.kisi_id) }));
  const tekKisi = (liste: SicilTc[]): SicilTc[] => {
    const harita = new Map<string, SicilTc>();
    for (const p of liste) {
      const a = kartAnahtari(p.kisi_id, p.id), o = harita.get(a);
      // tercih: çalışan kayıt, yoksa en yeni kayıt
      if (!o || (!p.isten_cikis && !!o.isten_cikis) || ((!!p.isten_cikis === !!o.isten_cikis) && p.id > o.id)) harita.set(a, p);
    }
    return [...harita.values()];
  };
  const tc = new Map<string, SicilTc[]>(), sicil = new Map<string, SicilTc[]>();
  for (const p of kisiler) {
    const a = p.tc_kimlik_no?.trim(); if (a) tc.set(a, [...(tc.get(a) ?? []), p]);
    const b = p.sicil_no?.trim(); if (b) sicil.set(b, [...(sicil.get(b) ?? []), p]);
  }
  const aktif = await aktifKartlar(db, firmaId);
  const dosyadaNo = new Map<string, number>(), dosyadaKisi = new Map<string, number>();
  for (const r of kaynak.satirlar) {
    const hamKart = r.h[kartSutun];
    const hamSicil = sicilSutun != null ? r.h[sicilSutun] : null, hamTc = tcSutun != null ? r.h[tcSutun] : null;
    if (bosMu(hamKart) && bosMu(hamSicil) && bosMu(hamTc)) continue;
    const kimlik = !bosMu(hamSicil) ? `Sicil ${String(hamSicil).trim()}` : !bosMu(hamTc) ? "TC •••" + String(hamTc).trim().slice(-3) : "?";
    const hata = (m: string, ad: string | null = null, maske: string | null = null, pid: number | null = null): MultinetKartExcelSatiri => ({ satir: r.no, durum: "HATA", kimlik, ad, kartMaske: maske, personelId: pid, hata: m });
    const no = kartNoTemizle(hamKart);
    if (!no) { satirlar.push(hata(bosMu(hamKart) ? "Kart numarası boş" : "Kart numarası geçersiz (yalnız rakam, 8–32 hane)")); continue; }
    let aday: SicilTc[] = [];
    if (!bosMu(hamSicil)) aday = sicil.get(String(hamSicil).trim()) ?? [];
    if (!aday.length && !bosMu(hamTc)) aday = tc.get(String(hamTc).trim()) ?? [];
    aday = tekKisi(aday);
    if (aday.length === 0) { satirlar.push(hata("Kişi firmada bulunamadı (sicil/TC eşleşmedi)", null, kartMaskele(no))); continue; }
    if (aday.length > 1) { satirlar.push(hata("Birden çok kişiyle eşleşti", null, kartMaskele(no))); continue; }
    const p = aday[0]!; const ad = `${p.ad} ${p.soyad}`;
    const sahip = kartAnahtari(p.kisi_id, p.id);
    if (dosyadaKisi.has(sahip)) { satirlar.push(hata(`Aynı kişi dosyada ${dosyadaKisi.get(sahip)}. satırda da var`, ad, kartMaskele(no), p.id)); continue; }
    if (dosyadaNo.has(no)) { satirlar.push(hata(`Aynı kart numarası dosyada ${dosyadaNo.get(no)}. satırda da var`, ad, kartMaskele(no), p.id)); continue; }
    const baska = [...aktif.entries()].find(([a, x]) => x.kart_no === no && a !== sahip);
    if (baska) { satirlar.push(hata("Bu numara firmada başka bir kişide aktif", ad, kartMaskele(no), p.id)); continue; }
    dosyadaKisi.set(sahip, r.no); dosyadaNo.set(no, r.no);
    const mevcut = aktif.get(sahip);
    const durum = !mevcut ? "YENI" : mevcut.kart_no === no ? "AYNI" : "DEGISIR";
    satirlar.push({ satir: r.no, durum, kimlik, ad, kartMaske: kartMaskele(no), personelId: p.id, hata: null });
  }
  const say = (d: MultinetKartExcelSatiri["durum"]) => satirlar.filter((s) => s.durum === d).length;
  return { dosya: kaynak.dosya, genelHatalar: genel, satirlar, yeni: say("YENI"), degisir: say("DEGISIR"), ayni: say("AYNI"), hatali: say("HATA") };
}

/** Kartı yaz: eski aktif kart kapanır (geçmiş), yenisi açılır; denetim izine yalnız maskeli numara. */
async function kartYaz(q: Istemci, k: Kimlik, ip: string | null, firmaId: number, personelId: number, no: string | null, neden: string | null): Promise<"YOK" | "YENI" | "DEGISTI" | "AYNI" | "KALDIRILDI"> {
  const kisiId = (await q.query<{ kisi_id: number | null }>("SELECT kisi_id FROM personel WHERE id = $1", [personelId])).rows[0]?.kisi_id ?? null;
  const mevcut = (await q.query<{ id: number; kart_no: string }>(
    kisiId ? "SELECT id, kart_no FROM multinet_kart WHERE firma_id = $2 AND kisi_id = $1 AND bitis IS NULL FOR UPDATE" : "SELECT id, kart_no FROM multinet_kart WHERE personel_id = $1 AND kisi_id IS NULL AND bitis IS NULL FOR UPDATE",
    kisiId ? [kisiId, firmaId] : [personelId])).rows[0];
  if (mevcut && no === mevcut.kart_no) return "AYNI";
  if (!mevcut && no === null) return "YOK";
  if (no) {
    const baska = (await q.query<{ id: number }>("SELECT id FROM multinet_kart WHERE firma_id = $1 AND kart_no = $2 AND bitis IS NULL AND id <> $3", [firmaId, no, mevcut?.id ?? 0])).rows[0];
    if (baska) throw new HttpHatasi(409, "kart-yinelenen", "Bu kart numarası firmada başka bir kişide aktif");
  }
  if (mevcut) await q.query("UPDATE multinet_kart SET bitis = CURRENT_DATE WHERE id = $1", [mevcut.id]);
  let yeniId = 0;
  if (no) yeniId = Number((await q.query<{ id: number }>("INSERT INTO multinet_kart (firma_id, personel_id, kisi_id, kart_no, neden, olusturan) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [firmaId, personelId, kisiId, no, neden, k.kullaniciAdi])).rows[0]!.id);
  await denetimYaz(q, {
    kullanici: k.kullaniciAdi, tablo: "multinet_kart", kayitId: yeniId || Number(mevcut?.id ?? 0), islem: mevcut ? "GÜNCELLE" : "EKLE", olay: "MULTINET_KART",
    eski: mevcut ? { personelId, kart: kartMaskele(mevcut.kart_no) } : undefined, yeni: { personelId, kart: no ? kartMaskele(no) : null, neden }, ip,
  });
  return !no ? "KALDIRILDI" : mevcut ? "DEGISTI" : "YENI";
}

export interface KartGrubu { personelId: number; ad: string; sicilNo: string | null; tutar: number }

/** Kart sahibi başına toplanmış tutarları aktif kartlara dağıtır; kartı olmayan ya da yinelenen kişi sorun listesine düşer, 0/eksi tutar atlanır. */
export async function kartlaraDagit<G extends KartGrubu>(db: Havuz | Istemci, firmaId: number, gruplar: Map<string, G>) {
  const kartlar = await aktifKartlar(db, firmaId);
  const no = new Map<string, number>();
  for (const c of kartlar.values()) no.set(c.kart_no, (no.get(c.kart_no) ?? 0) + 1);   // tekil indeks var; yine de güvenlik ağı
  const kalemler: Array<{ personelId: number; kartNo: string; kurus: number; grup: G }> = [];
  const sorunlar: MultinetYuklemeSorunu[] = [];
  let sifir = 0;
  for (const [a, g] of gruplar) {
    if (g.tutar <= 0) { sifir++; continue; }
    const kart = kartlar.get(a);
    if (!kart) { sorunlar.push({ personelId: g.personelId, ad: g.ad, sicilNo: g.sicilNo, sorun: "KART_YOK", ayrinti: "Kart numarası girilmemiş" }); continue; }
    if ((no.get(kart.kart_no) ?? 0) > 1) { sorunlar.push({ personelId: g.personelId, ad: g.ad, sicilNo: g.sicilNo, sorun: "KART_YINELENEN", ayrinti: `Kart ${kartMaskele(kart.kart_no)} birden çok kişide` }); continue; }
    kalemler.push({ personelId: g.personelId, kartNo: kart.kart_no, kurus: g.tutar, grup: g });
  }
  return { kalemler, sorunlar, sifir };
}

/** Onaylı satırlardan dosya kalemleri ve sorunlar (ekran kontrolü ve dosya aynı hesabı kullanır). */
async function yuklemeHazirla(db: Havuz | Istemci, firmaId: number, yil: number, ay: number, tur: MultinetYuklemeTuru) {
  const satirlar = (await db.query<{ personel_id: number; kisi_id: number | null; ad: string; soyad: string; sicil_no: string | null; yemek_kurus: number; yol_kurus: number; mahsup_kurus: number; yuklenecek_kurus: number }>(
    `SELECT y.personel_id, p.kisi_id, p.ad, p.soyad, p.sicil_no, y.yemek_kurus, y.yol_kurus, y.mahsup_kurus, y.yuklenecek_kurus
       FROM yemek_yukleme y JOIN personel p ON p.id = y.personel_id
      WHERE y.firma_id = $1 AND y.yil = $2 AND y.ay = $3 AND y.durum = 'ONAYLI' ORDER BY p.ad COLLATE "C", p.soyad COLLATE "C", p.id`, [firmaId, yil, ay])).rows;
  // Aynı kişinin (yeniden giriş / nakil / aynı ay çift istihdam) satırları tek karta TEK satır olarak toplanır.
  const gruplar = new Map<string, KartGrubu & { yemekNet: number; yolNet: number }>();
  for (const s of satirlar) {
    const yemek = Number(s.yemek_kurus), yol = Number(s.yol_kurus), mahsup = Number(s.mahsup_kurus), net = Number(s.yuklenecek_kurus);
    // Ayrı dosyada mahsup önce yemekten düşülür (AÇIK varsayım); iki parçanın toplamı her zaman net yüklemeye eşittir.
    const yemekNet = Math.max(yemek - mahsup, 0), yolNet = Math.max(yol - Math.max(mahsup - yemek, 0), 0);
    const tutar = tur === "TOPLAM" ? net : tur === "YEMEK" ? yemekNet : yolNet;
    const a = kartAnahtari(s.kisi_id, Number(s.personel_id));
    const g = gruplar.get(a) ?? { personelId: Number(s.personel_id), ad: `${s.ad} ${s.soyad}`, sicilNo: s.sicil_no, tutar: 0, yemekNet: 0, yolNet: 0 };
    g.tutar += tutar; g.yemekNet += yemekNet; g.yolNet += yolNet;
    gruplar.set(a, g);
  }
  const { kalemler, sorunlar, sifir } = await kartlaraDagit(db, firmaId, gruplar);
  const topla = (f: "yemekNet" | "yolNet") => (tur === "TOPLAM" ? kalemler.reduce((t, x) => t + x.grup[f], 0) : 0);
  const yemekT = topla("yemekNet"), yolT = topla("yolNet");
  return { satirSayisi: satirlar.length, kalemler, sorunlar, sifir, yemekT, yolT };
}

export async function excelUret(kalemler: Array<{ kartNo: string; kurus: number }>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sayfa = wb.addWorksheet("KartYukleme");
  sayfa.columns = [{ header: "Kart Numarası", key: "kart", width: 25, style: { numFmt: "@" } }, { header: "Tutar", key: "tutar", width: 13.6, style: { numFmt: "0.00" } }];
  sayfa.getRow(1).font = { bold: true };
  for (const x of kalemler) {
    const r = sayfa.addRow({ kart: x.kartNo, tutar: Math.round(x.kurus) / 100 });
    r.getCell(1).numFmt = "@"; r.getCell(1).value = x.kartNo;      // metin: baştaki 0'lar ve uzun numara bozulmaz
    r.getCell(2).numFmt = "0.00";
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const ayAdi = (yil: number, ay: number) => `01.${String(ay).padStart(2, "0")}.${yil}`;

export const multinetKartKanallari = {
  async kartlar(c: Ctx, a: unknown[]): Promise<MultinetKartSatiri[]> {
    const [firmaId] = dogrula(z.tuple([idT]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const tamGor = izinVar(k, "multinet.kartgor");
    const kartlar = await aktifKartlar(c.db, firmaId);
    const sayim = new Map<string, number>();
    for (const x of kartlar.values()) sayim.set(x.kart_no, (sayim.get(x.kart_no) ?? 0) + 1);
    // Çalışanlar + (ayrılmış olup yüklemesi ya da kartı olanlar: geçmiş ay yüklemesi için kart girilebilsin)
    const kisiler = (await c.db.query<{ id: number; kisi_id: number | null; ad: string; soyad: string; sicil_no: string | null; ayrildi: boolean }>(
      `SELECT p.id, p.kisi_id, p.ad, p.soyad, p.sicil_no, (p.isten_cikis IS NOT NULL) AS ayrildi FROM personel p
        WHERE p.firma_id = $1 AND (p.isten_cikis IS NULL OR EXISTS (SELECT 1 FROM yemek_yukleme y WHERE y.personel_id = p.id) OR EXISTS (SELECT 1 FROM multinet_kart m WHERE m.personel_id = p.id))
        ORDER BY p.ad COLLATE "C", p.soyad COLLATE "C", p.id`, [firmaId])).rows;
    // Aynı kişinin birden çok istihdam kaydı tek satır: çalışan kayıt tercih edilir
    const secili = new Map<string, (typeof kisiler)[number]>();
    for (const p of kisiler) {
      const a = kartAnahtari(p.kisi_id == null ? null : Number(p.kisi_id), Number(p.id)), o = secili.get(a);
      if (!o || (o.ayrildi && !p.ayrildi) || (o.ayrildi === p.ayrildi && Number(p.id) > Number(o.id))) secili.set(a, p);
    }
    return [...secili.entries()].map(([a, p]) => {
      const kart = kartlar.get(a);
      return {
        personelId: Number(p.id), ad: `${p.ad} ${p.soyad}`, sicilNo: p.sicil_no, kartMaske: kart ? kartMaskele(kart.kart_no) : null,
        kartNo: kart && tamGor ? kart.kart_no : null, baslangic: kart?.baslangic ?? null, yinelenen: !!kart && (sayim.get(kart.kart_no) ?? 0) > 1, ayrildi: p.ayrildi,
      };
    }).sort((x, y) => x.ad.localeCompare(y.ad, "tr"));
  },

  async kartGecmisi(c: Ctx, a: unknown[]): Promise<MultinetKartGecmisSatiri[]> {
    const [firmaId, personelId] = dogrula(z.tuple([idT, idT]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    return (await c.db.query<{ id: number; kart_no: string; baslangic: string; bitis: string | null; neden: string | null; olusturan: string | null }>(
      `SELECT id, kart_no, to_char(baslangic,'YYYY-MM-DD') AS baslangic, to_char(bitis,'YYYY-MM-DD') AS bitis, neden, olusturan
         FROM multinet_kart WHERE firma_id = $1 AND (personel_id = $2 OR kisi_id = (SELECT kisi_id FROM personel WHERE id = $2)) ORDER BY id DESC`, [firmaId, personelId])).rows
      .map((r) => ({ id: Number(r.id), kartMaske: kartMaskele(r.kart_no), baslangic: r.baslangic, bitis: r.bitis, neden: r.neden, olusturan: r.olusturan }));
  },

  /** Kişiye kart numarası yazar/değiştirir; `kartNo` null = kartı kaldırır. */
  async kartKaydet(c: Ctx, a: unknown[]): Promise<{ sonuc: string }> {
    const [firmaId, personelId, ham, neden] = dogrula(z.tuple([idT, idT, z.string().max(64).nullable(), z.string().max(200).nullish()]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const no = ham === null || ham.trim() === "" ? null : kartNoTemizle(ham);
    if (ham !== null && ham.trim() !== "" && !no) throw new HttpHatasi(422, "gecersiz-girdi", "Kart numarası yalnız rakamlardan oluşmalı (8–32 hane)");
    const sonuc = await islem(c.db, async (q) => {
      const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0];
      if (!p || Number(p.firma_id) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "Kişi bu firmada yok");
      return kartYaz(q, k, c.ip, firmaId, personelId, no, neden ?? null);
    });
    return { sonuc };
  },

  /** Excel'i okur ve ön izleme verir (hiçbir şey yazmaz). Sütunlar başlıktan bulunur ("Kart Numarası", "Sicil", "TC"). */
  async kartExcelOnizle(c: Ctx, a: unknown[]): Promise<{ dosya: MultinetKartExcelDosya; onizleme: MultinetKartExcelOnizleme }> {
    const [firmaId, yol] = dogrula(z.tuple([idT, z.string()]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "multinet");
    let kaynak: IceKaynak;
    try { kaynak = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 300_000); } finally { await g.bitir(); }
    kaynak = { ...kaynak, dosya: g.dosyaAdi };      // işçi geçici dosyanın adını ("dosya.xlsx") döner; kullanıcının dosya adını göster
    const anahtar = `${yol}|${kaynak.sayfa}`;
    sakla(k.kullaniciId, anahtar, firmaId, kaynak);
    const kartS = sutunBul(kaynak.basliklar, KART_BASLIK), sicilS = sutunBul(kaynak.basliklar, SICIL_BASLIK), tcS = sutunBul(kaynak.basliklar, TC_BASLIK);
    const dosya: MultinetKartExcelDosya = { anahtar, dosya: kaynak.dosya, sayfa: kaynak.sayfa, basliklar: kaynak.basliklar, satirSayisi: kaynak.satirlar.length, kartSutunu: kartS, sicilSutunu: sicilS, tcSutunu: tcS };
    if (kartS == null) return { dosya, onizleme: { dosya: kaynak.dosya, genelHatalar: ["'Kart Numarası' başlıklı sütun bulunamadı (ilk satır başlık olmalı)."], satirlar: [], yeni: 0, degisir: 0, ayni: 0, hatali: 0 } };
    return { dosya, onizleme: await kartExcelOnizleHesap(c.db, firmaId, kaynak, kartS, sicilS, tcS) };
  },

  /** Ön izlemedeki geçerli satırları yazar. Aynı dosya ikinci kez kayıt çoğaltmaz (AYNI satırlar atlanır). */
  async kartExcelUygula(c: Ctx, a: unknown[]): Promise<{ yeni: number; degisen: number; atlanan: number }> {
    const [firmaId, anahtar] = dogrula(z.tuple([idT, z.string()]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const kaynak = getir(k.kullaniciId, anahtar, firmaId);
    const kartS = sutunBul(kaynak.basliklar, KART_BASLIK);
    if (kartS == null) throw new HttpHatasi(422, "gecersiz-girdi", "Kart Numarası sütunu bulunamadı");
    const on = await kartExcelOnizleHesap(c.db, firmaId, kaynak, kartS, sutunBul(kaynak.basliklar, SICIL_BASLIK), sutunBul(kaynak.basliklar, TC_BASLIK));
    if (on.genelHatalar.length) throw new HttpHatasi(422, "gecersiz-girdi", on.genelHatalar[0]!);
    const noByRow = new Map(kaynak.satirlar.map((r) => [r.no, kartNoTemizle(r.h[kartS])]));
    let yeni = 0, degisen = 0, atlanan = 0;
    await islem(c.db, async (q) => {
      for (const s of on.satirlar) {
        const no = noByRow.get(s.satir);
        if (s.durum === "HATA" || s.durum === "AYNI" || !no || s.personelId === null) { atlanan++; continue; }
        const r = await kartYaz(q, k, c.ip, firmaId, s.personelId, no, "Excel'den toplu alım");
        if (r === "YENI") yeni++; else if (r === "DEGISTI") degisen++; else atlanan++;
      }
    });
    return { yeni, degisen, atlanan };
  },

  /** Ekranda gösterilen kişi sayısı ve toplam; Excel'le aynı hesabı kullanır. */
  async yuklemeKontrol(c: Ctx, a: unknown[]): Promise<MultinetYuklemeKontrolu> {
    const [firmaId, yil, ay, tur] = dogrula(z.tuple([idT, yilT, ayT, turT.nullish()]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const h = await yuklemeHazirla(c.db, firmaId, yil, ay, tur ?? "TOPLAM");
    const toplam = h.kalemler.reduce((t, x) => t + x.kurus, 0);
    return { firmaId, yil, ay, onayliSatir: h.satirSayisi, kisi: h.kalemler.length, toplamKurus: toplam, yemekKurus: h.yemekT, yolKurus: h.yolT, sifirAtlanan: h.sifir, sorunlar: h.sorunlar };
  },

  /** Multinet "KartYukleme" şablonunu üretir (yalnız ONAYLI ay listesi). Kart eksik/yinelenen kişi varsa üretmez. İndirme denetim izine yazılır (kart no olmadan). */
  async yuklemeExcel(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string; kisi: number; toplamKurus: number }> {
    const [firmaId, yil, ay, tur] = dogrula(z.tuple([idT, yilT, ayT, turT.nullish()]), a);
    const k = c.kimlik!; firmaKapisi(k, firmaId);
    const t = tur ?? "TOPLAM";
    const h = await yuklemeHazirla(c.db, firmaId, yil, ay, t);
    if (!h.satirSayisi) throw new HttpHatasi(422, "onayli-yok", "Bu ay için ONAYLI yükleme listesi yok; önce listeyi onaylayın.");
    if (h.sorunlar.length) throw new HttpHatasi(409, "kart-sorunu", `${h.sorunlar.length} kişide kart numarası sorunu var; dosya üretilmedi.`, { sorunlar: h.sorunlar });
    if (!h.kalemler.length) throw new HttpHatasi(422, "tutar-yok", "Yüklenecek tutarı sıfırdan büyük kimse yok.");
    const tampon = await excelUret(h.kalemler);
    const toplam = h.kalemler.reduce((x, y) => x + y.kurus, 0);
    const firma = (await c.db.query<{ kisa_kod: string | null }>("SELECT kisa_kod FROM firma WHERE id = $1", [firmaId])).rows[0];
    const ek = t === "TOPLAM" ? "" : t === "YEMEK" ? " Yemek" : " Yol";
    const dosyaAdi = `${ayAdi(yil, ay)} Multinet${firma?.kisa_kod ? ` ${firma.kisa_kod}` : ""}${ek}.xlsx`;
    await islem(c.db, async (q) => {
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_yukleme", kayitId: firmaId, islem: "EKLE", olay: "MULTINET_EXCEL_INDIR", yeni: { firmaId, yil, ay, tur: t, kisi: h.kalemler.length, toplamKurus: toplam }, ip: c.ip });
    });
    return { dosyaAdi, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: tampon.toString("base64"), kisi: h.kalemler.length, toplamKurus: toplam };
  },
};
