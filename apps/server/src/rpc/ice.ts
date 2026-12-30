/**
 * Excel'den eşleştirmeli içe aktarma (`ice:*`) — packages/db/src/ice-aktarim.ts ile aynı kurallar, PostgreSQL üzerinde.
 * Sunucuda olan türler: izin, avans, puantaj (gün/FM saat/FM tutar), ek ödeme/kesinti (kalem), icra/nafaka, SGK işyeri (şube), çalışma lokasyonu, kişi kartı (TC ile eşleşir).
 * Personel türü de var (yeni kart / güncelle / asgari ücret önerisi / lokasyon eşleştirme), yeniden işe giriş (istihdam geçmişine arşivleme).
 * Dosya tarayıcıdan `/api/yukle?amac=excel` ile gelir; Python `excel.oku` okur, bellekte tutulur (kişisel veri; kullanıcı başına 3, 1 saat).
 * `ice:denetle` YAZMAZ. `ice:uygula`: önce şifreli yedek (ayarlıysa), tek işlem, etkilenen her ay için dönem düzenleme kilidi şart, denetim izi.
 */
import { hariciAdlar } from "./pdks-lokasyon.js";
import { islem, type Havuz, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import { acikFirma, bosMu, firmaCoz, hucreCoz, sade, turTanimi, TIP_ADI, type AlanTanimi, type FirmaAday, type FirmaBaglami } from "@bordro/db/ice-alanlar";
import { iseDonus } from "@bordro/db/belge-saf";
import { izinGunuOner } from "@bordro/db/izin";
import type { IceAlanOzeti, IceDenetim, IceHucre, IceKaynak, IceSablon, IceSatir, IceSecim, IceSonuc } from "@bordro/db/tipler";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import ExcelJS from "exceljs";
import { AVANS_KESINTISI, BES_KESINTISI, HACIZ_KESINTISI, NAFAKA_KESINTISI } from "../bordro/cekirdek.js";
import { bordroGetir, puantajYaz } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { onayOncesiYedekAl } from "../yedek-zamanlayici.js";
import { kayitEkleTx, kayitGuncelleTx } from "./kayit.js";
import { kisiKaydetTx } from "./kisi.js";
import { kisiSenkronize } from "./zirve.js";
import { yenidenIseGirisTx } from "./istihdam.js";
import { Decimal, hesapla, parametre } from "@bordro/motor";
import { kurusa } from "@bordro/db/para";
import { etkilenenAylar, icraDosyasiKontrol, izinAvansKontrol } from "./izin-avans.js";
import { yuklemeKimligi } from "./pdks.js";

type Bordro = Awaited<ReturnType<typeof bordroGetir>>;
type Puantaj = Bordro["satirlar"][number]["puantaj"];
type SatirB = Bordro["satirlar"][number];

const CIKIS_ODEMELERI = ["İHBAR TAZMİNATI", "YILLIK İZİN ÜCRETİ", "YILLIK İZİN ÜCRETİ (BRÜT)"];
const FM_ODEMESI = "FAZLA MESAİ";
const DESTEKLENEN = ["izin", "avans", "puantaj", "kalem", "icra", "sube", "lokasyon", "kisi", "personel"] as const;

type Degistir = (p: Puantaj, d: Bordro) => Puantaj;
interface Plan extends IceSatir {
  yaz?: (q: Istemci) => Promise<void>;
  aylik?: { yil: number; ay: number; personelId: number; degistir: Degistir };
  /** Yazma için dönem düzenleme kilidi gereken aylar */
  aylar?: Array<[number, number]>;
  /** Satırın yazılacağı firma (Tüm firmalar modunda satırdan çözülür) */
  firmaId?: number;
}
interface CozulenSatir {
  no: number; v: Record<string, string | number>; ham: Record<string, string>;
  hatali: Map<string, { alan: AlanTanimi; mesaj: string }>; uyarilar: string[];
}
type Cozulmus = ReturnType<typeof coz>;
interface Kim { ad: string; ip: string | null; kimlik?: Kimlik; db?: Havuz }
interface Kisi { id: number; ad: string; soyad: string; sube_id: number | null; ise_giris: string; isten_cikis: string | null }

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const iki = (n: number) => String(n).padStart(2, "0");
const trDonem = (d: string) => `${d.slice(5, 7)}.${d.slice(0, 4)}`;
const trTarih = (t: string) => t.slice(0, 10).split("-").reverse().join(".");
const trTutar = (k: number) => `${k < 0 ? "-" : ""}${String(Math.floor(Math.abs(k) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${iki(Math.abs(k) % 100)}`;
const trSayi = (n: string | number) => String(n).replace(".", ",");
const hamMetin = (h: IceHucre | undefined) => (h === null || h === undefined ? "" : String(h));

function goster(a: AlanTanimi, v: string | number): string {
  if (a.tip === "tarih") return trTarih(String(v));
  if (a.tip === "donem") return trDonem(String(v));
  if (a.tip === "tutar") return trTutar(Number(v));
  if (a.tip === "sayi" || a.tip === "saat" || a.tip === "oran") return trSayi(v);
  if (a.tip === "evethayir") return v ? "Evet" : "Hayır";
  return String(v);
}
function uyumsuz(o: IceAlanOzeti, no: number, ham: string, hata: string) {
  o.uyumsuz++;
  if (o.ornekler.length < 3) o.ornekler.push(`satır ${no}: «${ham}» — ${hata}`);
}

/** Eşleştirme eksikleri ve hücrelerin tipe çevrilmesi (saf). */
function coz(kaynak: IceKaynak, secim: IceSecim) {
  const tanim = turTanimi(secim.tur);
  const eslesen = tanim.alanlar.filter((a) => secim.eslesme[a.alan]);
  const genelHatalar: string[] = [];
  for (const a of tanim.alanlar) if (a.zorunlu === true && !secim.eslesme[a.alan]) genelHatalar.push(`Zorunlu alan eşleştirilmedi: ${a.ad}`);
  if (tanim.enAzBiri && !tanim.enAzBiri.some((x) => secim.eslesme[x])) {
    genelHatalar.push(`Şu alanlardan en az biri eşleştirilmeli: ${tanim.enAzBiri.map((x) => tanim.alanlar.find((a) => a.alan === x)!.ad).join(", ")}`);
  }
  for (const a of eslesen) {
    const e = secim.eslesme[a.alan]!;
    if ("sutun" in e) {
      if (!(e.sutun >= 0 && e.sutun < kaynak.basliklar.length)) genelHatalar.push(`${a.ad}: seçilen sütun dosyada yok`);
    } else if (bosMu(e.sabit)) genelHatalar.push(`${a.ad}: sabit değer boş`);
    else {
      const c = hucreCoz(a, e.sabit);
      if (!c.tamam) genelHatalar.push(`${a.ad} sabit değeri «${e.sabit}»: ${c.hata}`);
    }
  }
  const ozet = new Map<string, IceAlanOzeti>(eslesen.map((a) => [a.alan, { alan: a.alan, dolu: 0, bos: 0, uyumsuz: 0, ornekler: [] }]));
  const satirlar: CozulenSatir[] = kaynak.satirlar.map((s) => {
    const r: CozulenSatir = { no: s.no, v: {}, ham: {}, hatali: new Map(), uyarilar: [] };
    for (const a of eslesen) {
      const e = secim.eslesme[a.alan]!;
      const h = "sutun" in e ? s.h[e.sutun] : e.sabit;
      const o = ozet.get(a.alan)!;
      if (bosMu(h)) {
        o.bos++;
        if (a.zorunlu) r.hatali.set(a.alan, { alan: a, mesaj: `${a.ad} boş` });
        continue;
      }
      o.dolu++;
      r.ham[a.alan] = hamMetin(h);
      const c = hucreCoz(a, h!);
      if (c.tamam) {
        r.v[a.alan] = c.deger;
        if (c.uyari) r.uyarilar.push(`${a.ad}: ${c.uyari}`);
      } else {
        uyumsuz(o, s.no, hamMetin(h), c.hata);
        r.hatali.set(a.alan, { alan: a, mesaj: `${a.ad} «${hamMetin(h)}»: ${c.hata}` });
      }
    }
    return r;
  });
  return { tanim, satirlar, ozet, genelHatalar };
}

function yeniPlan(s: CozulenSatir, alanlar: AlanTanimi[]): Plan {
  const degerler: Record<string, string> = {};
  for (const a of alanlar) {
    if (a.alan in s.v) degerler[a.alan] = goster(a, s.v[a.alan]!);
    else if (s.ham[a.alan] !== undefined) degerler[a.alan] = s.ham[a.alan]!;
  }
  return { id: s.no, satirlar: [s.no], durum: "YENİ", tc: String(s.v.tc ?? s.ham.tc ?? ""), kisi: "", ozet: "", degerler, hatalar: [], uyarilar: [...s.uyarilar] };
}
function alanHatalari(p: Plan, s: CozulenSatir, yeniKayit: boolean) {
  for (const { alan, mesaj } of s.hatali.values()) {
    if (alan.zorunlu === true || (alan.zorunlu === "yeni" && yeniKayit)) p.hatalar.push(mesaj);
    else p.uyarilar.push(`${mesaj} (alan atlandı)`);
  }
}
function bitir(p: Plan): Plan {
  if (p.hatalar.length) { p.durum = "HATA"; p.ozet = "Aktarılmayacak"; delete p.yaz; delete p.aylik; delete p.aylar; }
  return p;
}
function ayni(p: Plan, neden: string): Plan { p.durum = "AYNI"; p.ozet = neden; return bitir(p); }
async function dene(p: Plan, fn: () => Promise<unknown>): Promise<void> {
  try { await fn(); } catch (e) { p.hatalar.push(e instanceof Error ? e.message : String(e)); }
}

async function kisiler(q: Sorgulayici, firmaId: number): Promise<Map<string, Kisi[]>> {
  const kartlar = new Map<string, Kisi[]>();
  const r = await q.query<Kisi & { tc_kimlik_no: string }>(
    `SELECT id, ad, soyad, sube_id, tc_kimlik_no, to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis
       FROM personel WHERE firma_id = $1 AND tc_kimlik_no IS NOT NULL ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC, id`, [firmaId]);
  for (const p of r.rows) kartlar.set(String(p.tc_kimlik_no), [...(kartlar.get(String(p.tc_kimlik_no)) ?? []), { ...p, id: Number(p.id), sube_id: p.sube_id == null ? null : Number(p.sube_id) }]);
  return kartlar;
}
function kodAdBul(liste: Array<{ id: number; kod: string; ad: string }>, deger: string) {
  const s = sade(deger);
  const sayi = /^\d+$/.test(deger) ? Number(deger) : null;
  return liste.find((x) => sade(x.kod) === s) ?? liste.find((x) => sade(x.ad) === s || sade(`${x.kod} ${x.ad}`) === s)
    ?? (sayi === null ? undefined : liste.find((x) => /^\d+$/.test(x.kod) && Number(x.kod) === sayi));
}

function kisiPlani(s: CozulenSatir, alanlar: AlanTanimi[], mevcutlar: Map<string, Kisi[]>, subeler: Array<{ id: number; kod: string; ad: string }> = []): { p: Plan; k: Kisi | null } {
  const p = yeniPlan(s, alanlar);
  alanHatalari(p, s, true);
  if (s.v.tc === undefined) return { p, k: null };
  const kartlar = mevcutlar.get(String(s.v.tc)) ?? [];
  const aktifler = kartlar.filter((x) => !x.isten_cikis);
  const subeMetni = s.v.sube === undefined || s.v.sube === "" ? null : String(s.v.sube);
  const sube = subeMetni ? kodAdBul(subeler, subeMetni) : undefined;
  let k: Kisi | undefined;
  if (aktifler.length > 1) {
    if (!subeMetni) { p.hatalar.push("Birden fazla şubede aktif kayıt var. Satırda SGK lokasyon (şube) belirtin."); return { p, k: null }; }
    const secilen = sube ? aktifler.filter((x) => x.sube_id === sube.id) : [];
    if (secilen.length !== 1) {
      p.hatalar.push(sube ? `Bu TC'nin «${sube.kod} ${sube.ad}» şubesinde ${secilen.length ? "birden fazla" : "aktif"} kaydı yok` : `SGK lokasyon «${subeMetni}» firmada bulunamadı`);
      return { p, k: null };
    }
    k = secilen[0];
  } else {
    k = sube ? kartlar.find((x) => x.sube_id === sube.id) ?? kartlar[0] : kartlar[0];
  }
  if (!k) { p.hatalar.push("Bu TC ile firmada personel yok (önce personeli aktarın)"); return { p, k: null }; }
  p.kisi = `${k.ad} ${k.soyad}`;
  return { p, k };
}

async function izinPlani(q: Sorgulayici, firmaId: number, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const mevcutlar = await kisiler(q, firmaId);
  const subeler = (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM sube WHERE firma_id = $1", [firmaId])).rows;
  const dosyadaki: Array<{ personel_id: number; tur: string; baslangic: string; bitis: string; no: number }> = [];
  const odemeler = new Map<string, number>();
  const yazici = (kayit: Record<string, string | number | null>) => async (t: Sorgulayici) => {
    const adlar = Object.keys(kayit);
    const id = Number((await t.query<{ id: number }>(
      `INSERT INTO personel_izni (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, Object.values(kayit))).rows[0]!.id);
    await denetimYaz(t, { kullanici: kim.ad, tablo: "personel_izni", kayitId: id, islem: "EKLE", olay: "EXCEL_AKTARIMI", yeni: kayit, ip: kim.ip });
  };
  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar, subeler);
    sonuc.push(p);
    if (!k || p.hatalar.length) { bitir(p); continue; }
    const aciklama = s.v.aciklama === undefined ? null : String(s.v.aciklama);
    if (s.v.kullanim === "ÖDEME") {
      const donem = s.v.odeme_donemi !== undefined ? String(s.v.odeme_donemi) : s.v.baslangic !== undefined ? String(s.v.baslangic).slice(0, 7) : null;
      if (s.v.gun === undefined) p.hatalar.push("Ödemede gün sayısı gerekli");
      if (!donem) p.hatalar.push("Ödemede ödeme ayı gerekli (sütun yoksa eşleştirmede sabit değer seçin)");
      if (p.hatalar.length || !donem) { bitir(p); continue; }
      const kayit = { personel_id: k.id, tur: String(s.v.tur), kullanim: "ÖDEME", odeme_donemi: donem, gun: Number(s.v.gun), aciklama };
      const anahtar = `${k.id}|${donem}|${kayit.gun}`;
      p.degerler.odeme_donemi = donem;
      if ((await q.query("SELECT 1 FROM personel_izni WHERE personel_id = $1 AND kullanim = 'ÖDEME' AND odeme_donemi = $2 AND gun = $3", [k.id, donem, kayit.gun])).rowCount) { ayni(p, "Bu izin ödemesi zaten kayıtlı"); continue; }
      if (odemeler.has(anahtar)) { ayni(p, `Satır ${odemeler.get(anahtar)} ile aynı`); continue; }
      await dene(p, () => izinAvansKontrol(q as Istemci, "personel_izni", null, kayit));
      if (s.v.baslangic !== undefined || s.v.bitis !== undefined || s.v.isbasi !== undefined) p.uyarilar.push("Ödemede izin tarihleri kaydedilmez");
      if (!p.hatalar.length) odemeler.set(anahtar, s.no);
      p.ozet = `Yıllık izin ödemesi: ${trSayi(kayit.gun)} gün, ${donem.slice(5)}.${donem.slice(0, 4)}`;
      p.yaz = yazici(kayit);
      bitir(p);
      continue;
    }
    if (s.v.baslangic === undefined || s.v.bitis === undefined) { p.hatalar.push("Başlangıç ve bitiş tarihi gerekli"); bitir(p); continue; }
    const tur = String(s.v.tur), baslangic = String(s.v.baslangic), bitis = String(s.v.bitis);
    if (bitis < baslangic) { p.hatalar.push("Bitiş tarihi başlangıçtan önce olamaz"); bitir(p); continue; }
    const kayit = {
      personel_id: k.id, tur, baslangic, bitis, gun: s.v.gun === undefined ? izinGunuOner(tur, baslangic, bitis) : Number(s.v.gun),
      aciklama, isbasi: s.v.isbasi === undefined ? iseDonus(bitis) : String(s.v.isbasi),
    };
    p.degerler.gun = trSayi(kayit.gun);
    if (s.v.odeme_donemi !== undefined) p.uyarilar.push("Ödeme ayı yalnız «Ödeme» satırlarında kullanılır, alınmadı");
    if ((await q.query("SELECT 1 FROM personel_izni WHERE personel_id = $1 AND tur = $2 AND baslangic = $3::date AND bitis = $4::date", [k.id, tur, baslangic, bitis])).rowCount) { ayni(p, "Bu izin zaten kayıtlı"); continue; }
    const cakisan = dosyadaki.find((x) => x.personel_id === k.id && x.baslangic <= bitis && x.bitis >= baslangic);
    if (cakisan) {
      if (cakisan.tur === tur && cakisan.baslangic === baslangic && cakisan.bitis === bitis) { ayni(p, `Satır ${cakisan.no} ile aynı`); continue; }
      p.hatalar.push(`Dosyadaki satır ${cakisan.no} ile tarih çakışıyor`);
    }
    await dene(p, () => izinAvansKontrol(q as Istemci, "personel_izni", null, kayit));
    if (baslangic < k.ise_giris || (k.isten_cikis && bitis > k.isten_cikis)) p.uyarilar.push("İzin çalışma dönemi dışına taşıyor");
    const takvim = (Date.parse(bitis) - Date.parse(baslangic)) / 86_400_000 + 1;
    if (kayit.gun > takvim) p.uyarilar.push(`Gün sayısı (${trSayi(kayit.gun)}) tarih aralığından (${takvim}) fazla`);
    if (!p.hatalar.length) dosyadaki.push({ ...kayit, no: s.no });
    p.ozet = `Yeni izin: ${tur}, ${trSayi(kayit.gun)} gün`;
    p.aylar = etkilenenAylar("personel_izni", null, kayit);
    p.yaz = yazici(kayit);
    bitir(p);
  }
  return sonuc;
}

async function avansPlani(q: Sorgulayici, firmaId: number, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const mevcutlar = await kisiler(q, firmaId);
  const gorulen = new Map<string, number>();
  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar);
    sonuc.push(p);
    if (!k || p.hatalar.length) { bitir(p); continue; }
    const kayit = {
      personel_id: k.id, tarih: String(s.v.tarih), tutar_kurus: Number(s.v.tutar),
      kesinti_donemi: String(s.v.kesinti_donemi ?? String(s.v.tarih).slice(0, 7)),
      aciklama: s.v.aciklama === undefined ? null : String(s.v.aciklama),
    };
    p.degerler.kesinti_donemi = trDonem(kayit.kesinti_donemi);
    if (kayit.tutar_kurus <= 0) p.hatalar.push("Tutar sıfırdan büyük olmalı");
    if ((await q.query("SELECT 1 FROM avans WHERE personel_id = $1 AND tarih = $2::date AND tutar_kurus = $3 AND kesinti_donemi = $4", [k.id, kayit.tarih, kayit.tutar_kurus, kayit.kesinti_donemi])).rowCount) { ayni(p, "Bu avans zaten kayıtlı"); continue; }
    const anahtar = [k.id, kayit.tarih, kayit.tutar_kurus, kayit.kesinti_donemi].join("|");
    if (gorulen.has(anahtar)) { ayni(p, `Satır ${gorulen.get(anahtar)} ile aynı; bir kez alınır`); continue; }
    await dene(p, () => izinAvansKontrol(q as Istemci, "avans", null, kayit));
    if (!p.hatalar.length) gorulen.set(anahtar, s.no);
    p.ozet = `Yeni avans: ${trTutar(kayit.tutar_kurus)} TL, kesinti ${trDonem(kayit.kesinti_donemi)}`;
    p.aylar = etkilenenAylar("avans", null, kayit);
    p.yaz = async (t) => {
      const id = Number((await t.query<{ id: number }>(
        "INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi, aciklama) VALUES ($1,$2::date,$3,$4,$5) RETURNING id",
        [kayit.personel_id, kayit.tarih, kayit.tutar_kurus, kayit.kesinti_donemi, kayit.aciklama])).rows[0]!.id);
      await denetimYaz(t, { kullanici: kim.ad, tablo: "avans", kayitId: id, islem: "EKLE", olay: "EXCEL_AKTARIMI", yeni: kayit, ip: kim.ip });
    };
    bitir(p);
  }
  return sonuc;
}


/* ---------------- İcra / nafaka, SGK işyeri (şube), çalışma lokasyonu ---------------- */
const ICRA_KOLONLARI = [
  ["bitis", "bitis"], ["toplam_borc", "toplam_borc_kurus"], ["aylik_tutar", "aylik_tutar_kurus"], ["oran", "oran"], ["sira", "sira"],
  ["icra_dairesi", "icra_dairesi"], ["dosya_no", "dosya_no"], ["alacakli", "alacakli"], ["aciklama", "aciklama"],
] as const;

async function icraPlani(q: Sorgulayici, firmaId: number, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const mevcutlar = await kisiler(q, firmaId);
  const gorulen = new Map<string, number>();
  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar);
    sonuc.push(p);
    if (!k || p.hatalar.length) { bitir(p); continue; }
    const kayit: Record<string, unknown> = { personel_id: k.id, tur: String(s.v.tur), baslangic: String(s.v.baslangic) };
    for (const [alan, kolon] of ICRA_KOLONLARI) if (s.v[alan] !== undefined) kayit[kolon] = alan === "oran" ? String(s.v[alan]) : s.v[alan]!;
    const anahtar = { p: k.id, t: String(kayit.tur), b: String(kayit.baslangic), n: String(kayit.dosya_no ?? ""), u: Number(kayit.toplam_borc_kurus ?? -1) };
    if ((await q.query(`SELECT 1 FROM icra_dosyasi WHERE personel_id = $1 AND tur = $2 AND baslangic = $3 AND COALESCE(dosya_no, '') = $4
                AND COALESCE(toplam_borc_kurus, -1) = $5`, [anahtar.p, anahtar.t, anahtar.b, anahtar.n, anahtar.u])).rowCount) { ayni(p, "Bu dosya zaten kayıtlı"); continue; }
    const metin = Object.values(anahtar).join("|");
    if (gorulen.has(metin)) { ayni(p, `Satır ${gorulen.get(metin)} ile aynı; bir kez alınır`); continue; }
    await dene(p, () => icraDosyasiKontrol(q as Istemci, null, kayit));
    if (!p.hatalar.length) gorulen.set(metin, s.no);
    p.ozet = `Yeni ${kayit.tur === "NAFAKA" ? "nafaka" : "icra"} dosyası`;
    p.yaz = async (t) => {
      const adlar = Object.keys(kayit);
      const id = Number((await t.query<{ id: number }>(`INSERT INTO icra_dosyasi (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        adlar.map((a) => kayit[a]))).rows[0]!.id);
      await denetimYaz(t, { kullanici: kim.ad, tablo: "icra_dosyasi", kayitId: id, islem: "EKLE", olay: "EXCEL_AKTARIMI", yeni: kayit, ip: kim.ip });
    };
    bitir(p);
  }
  return sonuc;
}

type Satir1 = Record<string, unknown>;
const norm1 = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : v ?? null);

async function kodluTabloPlani(q: Sorgulayici, firmaId: number, tablo: "sube" | "lokasyon", secim: IceSecim, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const mevcutlar = new Map<string, Satir1>();
  const r = tablo === "lokasyon"
    ? await q.query<{ j: Satir1 }>("SELECT to_jsonb(t) AS j FROM lokasyon t")
    : await q.query<{ j: Satir1 }>("SELECT to_jsonb(t) AS j FROM sube t WHERE firma_id = $1", [firmaId]);
  for (const x of r.rows) mevcutlar.set(sade(String(x.j.kod ?? "")), x.j);
  const gorulen = new Map<string, number>();
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => a.alan === kolon)?.ad ?? kolon;
  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    const p = yeniPlan(s, c.tanim.alanlar);
    sonuc.push(p);
    const kod = s.v.kod === undefined ? "" : String(s.v.kod).trim();
    p.tc = kod || String(s.ham.kod ?? "");
    const anahtar = kod ? sade(kod) : "";
    const m = anahtar ? mevcutlar.get(anahtar) : undefined;
    alanHatalari(p, s, !m);
    if (!kod) { bitir(p); continue; }
    if (gorulen.has(anahtar)) p.hatalar.push(`Bu kod dosyada satır ${gorulen.get(anahtar)} ile tekrarlanıyor`);
    else gorulen.set(anahtar, s.no);
    const kayit: Satir1 = {};
    for (const [alan, v] of Object.entries(s.v)) kayit[alan] = alan === "kod" ? kod : v;
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
      if (tablo === "sube" && kayit.isveren_istisna_orani === undefined) kayit.isveren_istisna_orani = "0.02";
      p.kisi = String(kayit.ad ?? "");
      p.ozet = tablo === "sube" ? "Yeni SGK işyeri" : "Yeni çalışma lokasyonu";
      p.yaz = async (t) => { await kayitEkleTx(kim.db!, t, kim.kimlik!, tablo, { ...kayit, firma_id: firmaId }, kim.ip); };
      bitir(p);
      continue;
    }
    p.kisi = String(kayit.ad ?? m.ad ?? "");
    const fark: Satir1 = Object.fromEntries(Object.entries(kayit).filter(([kk, v]) => norm1(m[kk]) !== norm1(v)));
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) { ayni(p, "Değişiklik yok"); continue; }
    if (!secim.guncelle) { ayni(p, `Var olan kayıt güncellenmiyor (fark: ${adlar.join(", ")})`); continue; }
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = async (t) => { await kayitGuncelleTx(kim.db!, t, kim.kimlik!, tablo, Number(m.id), fark, kim.ip); };
    bitir(p);
  }
  return sonuc;
}

/** Kişi Kartı aktarımı (masaüstü `kisiKartiPlani` ile aynı kurallar): TC ile eşleşir; yeni kart açar, var olanı yalnız "güncelle" seçiliyse değiştirir. */
async function kisiKartiPlani(q: Sorgulayici, secim: IceSecim, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const k = kim.kimlik!;
  const suzgec = firmaSuzgeci(k);
  const r = await q.query<{ j: Satir1 }>(
    `SELECT to_jsonb(t) AS j FROM kisi t WHERE ($1::bigint[] IS NULL OR EXISTS (SELECT 1 FROM personel p WHERE p.kisi_id = t.id AND p.firma_id = ANY($1)))`, [suzgec]);
  const mevcutlar = new Map<string, Satir1>(r.rows.map((x) => [String(x.j.tc_kimlik_no), x.j]));
  const gorulen = new Map<string, number>();
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => (kolon === "tc_kimlik_no" ? "tc" : a.alan) === kolon)?.ad ?? kolon;
  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    const p = yeniPlan(s, c.tanim.alanlar);
    sonuc.push(p);
    const tc = s.v.tc === undefined ? null : String(s.v.tc);
    const m = tc ? mevcutlar.get(tc) : undefined;
    alanHatalari(p, s, !m);
    if (!tc) { bitir(p); continue; }
    if (gorulen.has(tc)) p.hatalar.push(`Bu TC dosyada satır ${gorulen.get(tc)} ile tekrarlanıyor`);
    else gorulen.set(tc, s.no);
    const kayit: Satir1 = {};
    for (const [alan, v] of Object.entries(s.v)) kayit[alan === "tc" ? "tc_kimlik_no" : alan] = v;
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
    }
    const son: Satir1 = { ...(m ?? {}), ...kayit };
    if (Number(son.cocuk_0_6_sayisi ?? 0) > Number(son.cocuk_sayisi ?? 0)) p.hatalar.push("0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");
    const yazilacak = (v: Satir1) => v as Record<string, string | number | boolean | null>;
    if (!m) {
      p.kisi = `${s.v.ad ?? ""} ${s.v.soyad ?? ""}`.trim();
      p.ozet = "Yeni kişi kartı";
      p.yaz = async (t) => { await kisiKaydetTx(t, k, kim.ip, yazilacak(kayit)); };
      bitir(p);
      continue;
    }
    p.kisi = `${String(m.ad)} ${String(m.soyad)}`;
    if (kayit.durum === "PASİF" && m.durum === "AKTİF") {
      delete kayit.durum;
      p.uyarilar.push("Kişinin aktif çalışması olduğu için durumu AKTİF olarak korundu");
    }
    const fark: Satir1 = Object.fromEntries(Object.entries(kayit).filter(([kk, v]) => norm1(m[kk]) !== norm1(v)));
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) { ayni(p, "Değişiklik yok"); continue; }
    if (!secim.guncelle) { ayni(p, `Var olan kişi kartı güncellenmiyor (fark: ${adlar.join(", ")})`); continue; }
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = async (t) => { await kisiKaydetTx(t, k, kim.ip, yazilacak(fark), Number(m.id)); };
    bitir(p);
  }
  return sonuc;
}

/* ---------------- Personel (masaüstü `personelPlani` ile aynı kurallar) ---------------- */
const PERSONEL_KOLON: Record<string, string> = {
  tc: "tc_kimlik_no", ucret: "ucret_kurus", sube: "sube_id", lokasyon: "lokasyon_id", aktarim_devir: "aktarim_devir_kurus",
  aktarim_au_devir: "aktarim_au_devir_kurus", ise_giris_devir: "ise_giris_devir_kurus", ise_giris_au_devir: "ise_giris_au_devir_kurus",
};
function asgariUcretAta(s: CozulenSatir, p: Plan) {
  // Uyumsuz hücreyi boş sanıp kendiliğinden ücret üretme.
  if (s.ham.ucret !== undefined || !s.v.ise_giris) return;
  const donem = String(s.v.ise_giris).slice(0, 7);
  try {
    const yil = Number(donem.slice(0, 4));
    const ay = Number(donem.slice(5));
    const set = parametre(yil, ay);
    if (!set.baslangic.startsWith(`${yil}-`)) throw new Error(`${yil} asgari ücreti henüz tanımlanmamış. Ücreti girin.`);
    if (s.v.ucret_tipi === "DİĞER") throw new Error("Asgari ücret için Ücret tipi alanını kontrol edin veya ücret girin.");
    if (["tahakkuk_sekli", "ucret_sekli", "ucret_tipi"].some((a) => s.hatali.has(a))) throw new Error("Asgari ücret uygulanmadan önce hatalı ücret alanlarını düzeltin.");
    const gunluk = s.v.ucret_sekli === "GÜNLÜK";
    // 2026'dan itibaren aylık kart önerisi, standart net ücretin tam TL'ye yuvarlanmış halidir (masaüstüyle aynı).
    const net = s.v.tahakkuk_sekli === "NET" || (!s.v.tahakkuk_sekli && !gunluk && yil >= 2026);
    const aylik = net ? hesapla({ yil, ay, ucret: set.asgariBrut, tahakkukSekli: "BRÜT" }, set).netOdenecek : set.asgariBrut;
    const tutar = kurusa(gunluk ? aylik.div(30) : net && yil >= 2026 ? aylik.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : aylik);
    const alanlar = { tahakkuk_sekli: net ? "NET" : "BRÜT", ucret_tipi: "ASGARİ", ucret_sekli: gunluk ? "GÜNLÜK" : "AYLIK" };
    s.hatali.delete("ucret");
    Object.assign(s.v, alanlar, { ucret: tutar });
    Object.assign(p.degerler, alanlar, { ucret: trTutar(tutar) });
    p.asgariUygulandi = true;
  } catch (e) { p.hatalar.push(e instanceof Error ? e.message : String(e)); }
}

async function personelPlani(q: Sorgulayici, firmaId: number, secim: IceSecim, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const k = kim.kimlik!;
  const mevcutlar = new Map<string, Satir1[]>();
  const mevcutIdMap = new Map<number, Satir1>();
  for (const x of (await q.query<{ j: Satir1 }>(
    `SELECT to_jsonb(p) AS j FROM personel p WHERE firma_id = $1 ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC, id`, [firmaId])).rows) {
    mevcutIdMap.set(Number(x.j.id), x.j);
    if (x.j.tc_kimlik_no != null) {
      const tc = String(x.j.tc_kimlik_no);
      mevcutlar.set(tc, [...(mevcutlar.get(tc) ?? []), x.j]);
    }
  }
  const subeler = (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM sube WHERE firma_id = $1", [firmaId])).rows.map((x) => ({ ...x, id: Number(x.id) }));
  const lokasyonlar = (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY id")).rows.map((x) => ({ ...x, id: Number(x.id) }));
  let hariciLok: Map<string, { id: number; kod: string; ad: string }> | null = null;
  if (secim.lokasyonKaynakId) {
    hariciLok = new Map();
    for (const r of (await q.query<{ id: number; kod: string; ad: string; harici_ad: string }>(
      `SELECT l.id, l.kod, l.ad, e.harici_ad FROM lokasyon_eslesme e JOIN lokasyon l ON l.id = e.lokasyon_id WHERE e.kaynak_id = $1 ORDER BY e.id`, [secim.lokasyonKaynakId])).rows) {
      for (const anahtar of hariciAdlar(r.harici_ad).map(sade)) if (anahtar && !hariciLok.has(anahtar)) hariciLok.set(anahtar, { id: Number(r.id), kod: r.kod, ad: r.ad });
    }
  }
  const gorulen = new Map<string, number>();
  const tekrarlar = new Map<string, number>();
  for (const s of c.satirlar) { const tc = String(s.v.tc); tekrarlar.set(tc, (tekrarlar.get(tc) ?? 0) + 1); }
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => (PERSONEL_KOLON[a.alan] ?? a.alan) === kolon)?.ad ?? kolon;

  const sonuc: Plan[] = [];
  for (const s of c.satirlar) {
    // Şube / lokasyon metni -> id
    for (const [alan, liste, ne] of [["sube", subeler, "şube"], ["lokasyon", lokasyonlar, "lokasyon"]] as const) {
      if (!(alan in s.v)) continue;
      const degerStr = String(s.v[alan]);
      const bulunan = (alan === "lokasyon" && hariciLok ? hariciLok.get(sade(degerStr)) : undefined) ?? kodAdBul(liste, degerStr);
      if (bulunan) {
        s.v[alan] = bulunan.id;
        s.ham[alan] = `${bulunan.kod} ${bulunan.ad}`;
      } else {
        const a = c.tanim.alanlar.find((x) => x.alan === alan)!;
        const hata = alan === "lokasyon"
          ? (hariciLok
            ? "seçilen lokasyon eşleştirme sütununda bulunamadı (Parametreler > Lokasyon Tanım Eşleştirme)"
            : "sistemde böyle bir lokasyon yok (Parametreler > Lokasyon Tanımları'ndan açın)")
          : `firmada böyle bir ${ne} yok (önce Firmalar ekranında açın)`;
        uyumsuz(c.ozet.get(alan)!, s.no, degerStr, hata);
        s.hatali.set(alan, { alan: a, mesaj: `${a.ad} «${degerStr}»: ${hata}` });
        delete s.v[alan];
      }
    }
    const p = yeniPlan(s, c.tanim.alanlar.filter((a) => a.alan !== "sube" && a.alan !== "lokasyon"));
    sonuc.push(p);
    for (const alan of ["sube", "lokasyon"]) if (s.ham[alan] !== undefined) p.degerler[alan] = s.ham[alan]!;
    const tc = s.v.tc === undefined ? null : String(s.v.tc);
    const kartId = s.v.kart_id == null ? null : Number(s.v.kart_id);
    const kartlar = tc ? mevcutlar.get(tc) ?? [] : [];
    const coklu = kartId === null && kartlar.filter((x) => !x.isten_cikis).length > 1;
    const tekrarlanan = kartId === null && (tekrarlar.get(String(tc)) ?? 0) > 1;
    const m = kartId !== null ? mevcutIdMap.get(kartId) : (coklu || tekrarlanan ? kartlar.find((x) => x.sube_id === s.v.sube) : kartlar[0]);
    if (kartId !== null && !m) p.hatalar.push(`Kart ID ${kartId} bu firmada bulunamadı`);
    if (coklu && !s.v.sube) p.hatalar.push("Aynı kişi birden fazla şubede çalışıyor. Şube belirtin.");
    const yeniden = !!(m?.isten_cikis && s.v.ise_giris && String(s.v.ise_giris) > String(m.isten_cikis));
    if (!m && secim.bosUcreteAsgari) asgariUcretAta(s, p);
    if (m && s.ham.ucret === undefined) {
      s.hatali.delete("ucret");
      if (yeniden) p.degerler.ucret = trTutar(Number(m.ucret_kurus));
    }
    if (m?.isten_cikis && s.ham.ise_giris !== undefined) {
      for (const alan of ["ise_giris", "sube", "isten_cikis", "ucret"]) {
        const hata = s.hatali.get(alan);
        if (hata && s.ham[alan] !== undefined) { p.hatalar.push(hata.mesaj); s.hatali.delete(alan); }
      }
    }
    alanHatalari(p, s, !m);
    if (!tc && kartId === null) { bitir(p); continue; }
    const anahtar = kartId !== null ? `id:${kartId}` : tc + ":" + (s.v.sube ?? "");
    if (tekrarlanan && (!s.v.sube || gorulen.has(tc + ":"))) p.hatalar.push("Bu TC tekrarlanıyor. Her satırda geçerli bir şube belirtin.");
    if (gorulen.has(anahtar)) p.hatalar.push(kartId !== null ? `Bu Kart ID (${kartId}) dosyada satır ${gorulen.get(anahtar)} ile tekrarlanıyor` : `Bu TC aynı şubede satır ${gorulen.get(anahtar)} ile tekrarlanıyor`);
    else gorulen.set(anahtar, s.no);

    const kayit: Satir1 = {};
    for (const [alan, v] of Object.entries(s.v)) kayit[PERSONEL_KOLON[alan] ?? alan] = alan === "engelli_derece" ? Number(v) : v;
    delete kayit.kart_id;
    if (yeniden && kayit.ucret_kurus == null) {
      // Eski tutar yeni birimle (ör. aylıktan günlüğe) yorumlanmasın.
      for (const alan of ["tahakkuk_sekli", "ucret_sekli", "ucret_tipi"]) {
        if (kayit[alan] != null && kayit[alan] !== m?.[alan]) p.hatalar.push(`${alanAdi(alan)} değişiyorsa yeni ücreti de girin`);
        p.degerler[alan] = String(m?.[alan] ?? "");
      }
    }
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
    }
    // Önceki çıkış ve devirler arşivlenecek. Karşılaştırmayı yeni dönemin ilk haliyle yap.
    const temel: Satir1 = yeniden ? { ...m, ise_giris: String(kayit.ise_giris), isten_cikis: null, cikis_nedeni: null,
      ise_giris_devir_kurus: 0, ise_giris_au_devir_kurus: 0 } : m ?? {};
    const son: Satir1 = { grup: "NORMAL", ...temel, ...kayit };
    if (son.engelli_derece != null && son.grup === "NORMAL" && !("grup" in kayit)) {
      kayit.grup = son.grup = "ENGELLİ";
      p.uyarilar.push("Engelli derecesi var; grup ENGELLİ yapılacak");
    }
    if (son.grup === "ENGELLİ" && son.engelli_derece == null) p.hatalar.push("ENGELLİ grubunda engelli derecesi gerekli");
    if (son.isten_cikis && son.ise_giris && String(son.isten_cikis) < String(son.ise_giris)) p.hatalar.push("Çıkış tarihi işe girişten önce olamaz");
    if (son.cikis_nedeni && !son.isten_cikis) p.hatalar.push("Çıkış nedeni var, çıkış tarihi yok");
    if (Number(son.cocuk_0_6_sayisi ?? 0) > Number(son.cocuk_sayisi ?? 0)) p.hatalar.push("0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");
    if ("yillik_izin_devir_gun" in kayit && !son.yillik_izin_devir_tarihi) p.hatalar.push("Yıllık izin kalan günü için bakiye tarihi gerekli");
    if (("aktarim_devir_kurus" in kayit || "aktarim_au_devir_kurus" in kayit) && !son.aktarim_donemi) p.uyarilar.push("Devir başlangıç ayı yok; devreden matrahlar kullanılmaz");
    const yazilacak = (v: Satir1) => v as Record<string, string | number | boolean | null>;

    if (!m) {
      p.kisi = `${s.v.ad ?? ""} ${s.v.soyad ?? ""}`.trim();
      p.ozet = p.asgariUygulandi
        ? `Yeni kart · ${kayit.ucret_sekli === "GÜNLÜK" ? "Günlük" : "Aylık"} ${kayit.tahakkuk_sekli === "NET" ? "net" : "brüt"} ${p.degerler.ucret} TL`
        : "Yeni personel kartı";
      p.yaz = async (t) => {
        const id = await kayitEkleTx(kim.db!, t, k, "personel", { ...yazilacak(kayit), firma_id: firmaId }, kim.ip);
        await kisiSenkronize(kim.db!, t, k, kim.ip, id, "AKTARIM");
      };
      bitir(p);
      continue;
    }
    p.kisi = `${String(m.ad)} ${String(m.soyad)}`;
    const fark: Satir1 = Object.fromEntries(Object.entries(kayit).filter(([kk, v]) => norm1(temel[kk]) !== norm1(v)));
    if (yeniden) {
      if (!secim.guncelle) { ayni(p, "Yeniden işe giriş için var olan kayıtları güncellemeyi açın"); continue; }
      const id = Number(m.id);
      const giris = String(kayit.ise_giris);
      p.durum = "YENİDEN İŞE GİRİŞ";
      p.ozet = `Çıkış ${trTarih(String(m.isten_cikis))} → giriş ${trTarih(giris)}`
        + (kayit.ucret_kurus == null ? " · Ücret korunur" : "")
        + (Object.keys(fark).length ? ` · ${Object.keys(fark).map(alanAdi).join(", ")}` : "");
      p.yaz = async (t) => {
        if (m.kisi_id == null) await kisiSenkronize(kim.db!, t, k, kim.ip, id, "AKTARIM");
        await yenidenIseGirisTx(t, k, kim.ip, id, giris, "AKTARIM");
        if (Object.keys(fark).length) await kayitGuncelleTx(kim.db!, t, k, "personel", id, fark, kim.ip, "AKTARIM");
      };
      bitir(p);
      continue;
    }
    if ("ise_giris" in fark) {
      if (m.isten_cikis && !kayit.isten_cikis) {
        p.hatalar.push(`Yeni işe giriş, önceki çıkış tarihinden (${trTarih(String(m.isten_cikis))}) sonra olmalı`);
      } else {
        const onceki = (await q.query<{ c: string | null }>("SELECT to_char(max(isten_cikis),'YYYY-MM-DD') AS c FROM istihdam_gecmisi WHERE personel_id = $1", [Number(m.id)])).rows[0]?.c;
        if (onceki && String(fark.ise_giris) <= onceki) p.hatalar.push(`İşe giriş, önceki çalışma döneminin bitişinden (${trTarih(onceki)}) sonra olmalı`);
        else p.uyarilar.push(`İşe giriş tarihi değişiyor (${trTarih(String(m.ise_giris))} → ${trTarih(String(fark.ise_giris))})`);
      }
    }
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) { ayni(p, "Değişiklik yok"); continue; }
    if (!secim.guncelle) { ayni(p, `Var olan kart güncellenmiyor (fark: ${adlar.join(", ")})`); continue; }
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = async (t) => {
      await kayitGuncelleTx(kim.db!, t, k, "personel", Number(m.id), fark, kim.ip, "AKTARIM");
      if (m.kisi_id == null) await kisiSenkronize(kim.db!, t, k, kim.ip, Number(m.id), "AKTARIM");
    };
    bitir(p);
  }
  return sonuc;
}

/** Bir ödeme/kesinti tutarını elle girilmiş sayarak puantaja yazar. */
function kalemYaz(p: Puantaj, d: Bordro, tur: "o" | "k", ad: string, kurus: number): Puantaj {
  const yeni: Puantaj = { ...p, odemeler: { ...p.odemeler }, kesintiler: { ...p.kesintiler } };
  const hedef = tur === "o" ? yeni.odemeler : yeni.kesintiler;
  if (kurus) hedef[ad] = kurus; else delete hedef[ad];
  if (d.tekrarKalemleri.includes(`${tur}:${ad}`)) yeni.elleTekrar = [...new Set([...(yeni.elleTekrar ?? []), `${tur}:${ad}`])];
  if (ad === AVANS_KESINTISI) yeni.avansElle = true;
  if (ad === BES_KESINTISI) yeni.besElle = true;
  if (ad === HACIZ_KESINTISI || ad === NAFAKA_KESINTISI) yeni.icraElle = true;
  if (CIKIS_ODEMELERI.includes(ad)) yeni.cikisElle = true;
  return yeni;
}
interface AylikIs { p: Plan; grup: CozulenSatir[]; d: Bordro; satir: SatirB | undefined; degisiklikler: Degistir[]; notlar: string[] }
const toplam = (grup: CozulenSatir[], alan: string) => {
  const v = grup.filter((s) => s.v[alan] !== undefined).map((s) => Number(s.v[alan]));
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100 : undefined;
};
function kalemIsle(c: Cozulmus, { p, grup, d, satir, degisiklikler, notlar }: AylikIs) {
  const ad = String(grup[0]!.v.kalem);
  const odeme = d.odemeTanimlari.find((x) => sade(x) === sade(ad));
  const resmi = odeme ?? d.kesintiTanimlari.find((x) => sade(x) === sade(ad));
  if (!resmi) {
    const hata = "Tanımlar ekranında bu adla ödeme ya da kesinti yok";
    for (const s of grup) uyumsuz(c.ozet.get("kalem")!, s.no, ad, hata);
    p.hatalar.push(`«${ad}»: ${hata}`);
    return;
  }
  const kurus = toplam(grup, "tutar")!;
  const t = odeme ? "o" : "k";
  const eski = (odeme ? satir?.puantaj.odemeler : satir?.puantaj.kesintiler)?.[resmi] ?? 0;
  p.degerler.kalem = `${resmi} (${odeme ? "ödeme" : "kesinti"})`;
  p.degerler.tutar = trTutar(kurus);
  if (kurus !== eski) {
    notlar.push(`${resmi}: ${trTutar(eski)} → ${trTutar(kurus)}`);
    degisiklikler.push((x, dd) => kalemYaz(x, dd, t, resmi, kurus));
  }
}
function puantajIsle(c: Cozulmus, { p, grup, d, satir, degisiklikler, notlar }: AylikIs) {
  const gunler = [...new Set(grup.filter((s) => s.v.prim_gunu !== undefined).map((s) => Number(s.v.prim_gunu)))];
  if (gunler.length > 1) p.hatalar.push(`Aynı ay için farklı prim günleri: ${gunler.join(", ")}`);
  const gun = gunler[0];
  if (gun !== undefined) {
    p.degerler.prim_gunu = String(gun);
    if (gun > 30) p.hatalar.push("Prim günü 0–30 arası olmalı");
    else if (satir && gun !== satir.puantaj.primGunu) {
      notlar.push(`gün ${satir.puantaj.primGunu} → ${gun}`);
      degisiklikler.push((x) => ({ ...x, primGunu: gun, primGunuElle: true }));
    }
  }
  for (const [alan, kolon, ad] of [["fm1_saat", "fm1Saat", "FM1"], ["fm2_saat", "fm2Saat", "FM2"]] as const) {
    const saat = toplam(grup, alan);
    if (saat === undefined) continue;
    p.degerler[alan] = trSayi(saat);
    const eski = Number(satir?.puantaj[kolon] || 0);
    if (satir && saat !== eski) {
      notlar.push(`${ad} ${trSayi(eski)} → ${trSayi(saat)} saat`);
      degisiklikler.push((x) => ({ ...x, [kolon]: String(saat) }));
    }
  }
  const fm = toplam(grup, "fm_tutar");
  if (fm !== undefined) {
    p.degerler.fm_tutar = trTutar(fm);
    const eski = satir?.puantaj.odemeler[FM_ODEMESI] ?? 0;
    if (!d.odemeTanimlari.includes(FM_ODEMESI)) p.hatalar.push(`"${FM_ODEMESI}" ödeme tanımı yok`);
    else if (satir && fm !== eski) {
      notlar.push(`mesai tutarı ${trTutar(eski)} → ${trTutar(fm)}`);
      degisiklikler.push((x, dd) => kalemYaz(x, dd, "o", FM_ODEMESI, fm));
    }
  }
  if (!c.tanim.enAzBiri!.some((a) => p.degerler[a] !== undefined)) p.hatalar.push("Satırda aktarılacak değer yok");
}

async function aylikPlan(q: Sorgulayici, firmaId: number, tur: "puantaj" | "kalem", c: Cozulmus): Promise<Plan[]> {
  const mevcutlar = await kisiler(q, firmaId);
  const donemler = new Map<string, Bordro>();
  const donemGetir = async (d: string) => {
    let v = donemler.get(d);
    if (!v) donemler.set(d, (v = await bordroGetir(q, firmaId, Number(d.slice(0, 4)), Number(d.slice(5, 7)))));
    return v;
  };
  const sonuc: Plan[] = [];
  const gruplar = new Map<string, CozulenSatir[]>();
  for (const s of c.satirlar) {
    if ([...s.hatali.values()].some((h) => h.alan.zorunlu === true)) { sonuc.push(bitir(kisiPlani(s, c.tanim.alanlar, mevcutlar).p)); continue; }
    const anahtar = [s.v.tc, s.v.donem, tur === "kalem" ? sade(String(s.v.kalem)) : ""].join("|");
    const g = gruplar.get(anahtar);
    if (g) g.push(s); else gruplar.set(anahtar, [s]);
  }
  for (const grup of gruplar.values()) {
    const ilk = grup[0]!;
    const { p, k } = kisiPlani(ilk, c.tanim.alanlar, mevcutlar);
    p.satirlar = grup.map((s) => s.no);
    for (const s of grup.slice(1)) { p.uyarilar.push(...s.uyarilar); alanHatalari(p, s, true); }
    if (grup.length > 1) p.uyarilar.push(`${grup.length} satır toplandı (${p.satirlar.join(", ")})`);
    sonuc.push(p);
    if (!k) { bitir(p); continue; }
    const donem = String(ilk.v.donem);
    const d = await donemGetir(donem);
    const satir = d.satirlar.find((x) => x.personelId === k.id && x.istihdamId === null);
    if (d.durum === "KİLİTLİ") p.hatalar.push(`${trDonem(donem)} bordrosu kilitli`);
    else if (!satir) p.hatalar.push(`Personel ${trDonem(donem)} bordrosunda yok (işe giriş / çıkış tarihine bakın)`);
    if (satir && d.satirlar.filter((x) => x.personelId === k.id).length > 1) p.uyarilar.push("Ayda iki çalışma dönemi var; son döneme yazılır");
    const is: AylikIs = { p, grup, d, satir, degisiklikler: [], notlar: [] };
    if (tur === "kalem") kalemIsle(c, is); else puantajIsle(c, is);
    if (!is.degisiklikler.length) { p.durum = "AYNI"; p.ozet = "Bordrodaki değerle aynı"; }
    else {
      p.durum = "GÜNCELLE";
      p.ozet = `${trDonem(donem)}: ${is.notlar.join(", ")}`;
      p.aylik = { yil: Number(donem.slice(0, 4)), ay: Number(donem.slice(5, 7)), personelId: k.id, degistir: (x, dd) => is.degisiklikler.reduce((a, f) => f(a, dd), x) };
      p.aylar = [[Number(donem.slice(0, 4)), Number(donem.slice(5, 7))]];
    }
    bitir(p);
  }
  return sonuc.sort((a, b) => a.id - b.id);
}


const FIRMA_SATIRDAN = ["personel", "izin", "avans", "icra", "puantaj", "kalem"];

/** Çözüm kuralları saf `firmaCoz` içindedir (masaüstüyle ortak); burada yalnız kullanıcının erişebildiği firmalardan bağlam kurulur. */
async function firmaBaglami(q: Sorgulayici, secim: IceSecim, kimlik: Kimlik | undefined): Promise<FirmaBaglami> {
  const suzgec = kimlik ? firmaSuzgeci(kimlik) : null;
  const firmalar = (await q.query<FirmaAday>(
    "SELECT id, kod, kisa_kod, unvan FROM firma WHERE aktif AND ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY kod", [suzgec])).rows
    .map((f) => ({ ...f, id: Number(f.id) }));
  const izinli = firmalar.map((f) => f.id);
  const subeler = (await q.query<{ firma_id: number; kod: string; ad: string }>("SELECT firma_id, kod, ad FROM sube WHERE firma_id = ANY($1)", [izinli])).rows
    .map((x) => ({ ...x, firma_id: Number(x.firma_id) }));
  const tcFirmalari = new Map<string, Map<number, boolean>>();
  for (const r of (await q.query<{ tc: string; firma_id: number; aktif: boolean }>(
    "SELECT tc_kimlik_no AS tc, firma_id, (isten_cikis IS NULL) AS aktif FROM personel WHERE tc_kimlik_no IS NOT NULL AND firma_id = ANY($1)", [izinli])).rows) {
    const m = tcFirmalari.get(r.tc) ?? new Map<number, boolean>();
    const id = Number(r.firma_id);
    m.set(id, (m.get(id) ?? false) || r.aktif);
    tcFirmalari.set(r.tc, m);
  }
  return { firmalar, subeler, tcFirmalari, adlaEslestir: !!secim.adlaEslestir, satirFirma: secim.satirFirma };
}

async function firmaliPlan(q: Sorgulayici, firmaId: number, c: Cozulmus, secim: IceSecim, kim: Kim): Promise<Plan[]> {
  switch (secim.tur) {
    case "izin": return izinPlani(q, firmaId, c, kim);
    case "avans": return avansPlani(q, firmaId, c, kim);
    case "icra": return icraPlani(q, firmaId, c, kim);
    case "personel": return personelPlani(q, firmaId, secim, c, kim);
    case "puantaj": case "kalem": return aylikPlan(q, firmaId, secim.tur, c);
    default: return [];
  }
}

/** Tüm firmalar: satırlar firmaya göre ayrılır, her firma kendi planlayıcısıyla işlenir. Kullanıcının erişemediği firma hiç aday olmaz. */
async function cokFirmaliPlan(q: Sorgulayici, secim: IceSecim, c: Cozulmus, kim: Kim): Promise<Plan[]> {
  const b = await firmaBaglami(q, secim, kim.kimlik);
  const gruplar = new Map<number, { f: FirmaAday; satirlar: CozulenSatir[] }>();
  const plan: Plan[] = [];
  for (const s of c.satirlar) {
    const r = firmaCoz(b, s.no, s.v);
    if ("hata" in r) {
      const p = yeniPlan(s, c.tanim.alanlar);
      p.firmaAdaylari = r.adaylar.map((f) => ({ id: f.id, kod: f.kod }));
      p.hatalar.push(r.hata);
      plan.push(bitir(p));
      continue;
    }
    delete s.v.firma; delete s.ham.firma; s.hatali.delete("firma");
    const g = gruplar.get(r.firma.id) ?? { f: r.firma, satirlar: [] };
    g.satirlar.push(s);
    gruplar.set(r.firma.id, g);
  }
  for (const { f, satirlar } of gruplar.values()) {
    for (const p of await firmaliPlan(q, f.id, { ...c, satirlar }, secim, kim)) { p.firma = f.kod; p.firmaId = f.id; plan.push(p); }
  }
  return plan.sort((x, y) => x.id - y.id);
}

async function planla(q: Sorgulayici, firmaId: number | null, kaynak: IceKaynak, secim: IceSecim, kim: Kim) {
  if (!(DESTEKLENEN as readonly string[]).includes(secim.tur)) {
    throw new HttpHatasi(501, "tur-sunucuda-yok", `«${turTanimi(secim.tur).ad}» aktarımı sunucuya taşınmadı (AÇIK).`);
  }
  const cok = firmaId == null && FIRMA_SATIRDAN.includes(secim.tur);
  if (!cok && secim.tur !== "kisi" && (firmaId == null || !(await q.query("SELECT 1 FROM firma WHERE id = $1", [firmaId])).rowCount)) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  const c = coz(kaynak, secim);
  let planlar: Plan[] = [];
  const atlananlar: Plan[] = [];
  if (!c.genelHatalar.length && cok) {
    planlar = await cokFirmaliPlan(q, secim, c, kim);
  } else if (!c.genelHatalar.length) {
    // Tek firma seçiliyken Firma sütunu başka firmayı gösteriyorsa o satır atlanır
    if (FIRMA_SATIRDAN.includes(secim.tur) && firmaId != null) {
      const b = await firmaBaglami(q, secim, kim.kimlik);
      c.satirlar = c.satirlar.filter((s) => {
        const f = acikFirma(b, s.v);
        delete s.v.firma; delete s.ham.firma; s.hatali.delete("firma");
        if (f && f.id !== firmaId) {
          atlananlar.push({ id: s.no, satirlar: [s.no], durum: "AYNI", tc: "", kisi: "", ozet: `Seçili firma değil (${f.kod}); atlandı`, degerler: {}, hatalar: [], uyarilar: [], firma: f.kod });
          return false;
        }
        return true;
      });
    }
    switch (secim.tur) {
      case "izin": planlar = await izinPlani(q, firmaId!, c, kim); break;
      case "avans": planlar = await avansPlani(q, firmaId!, c, kim); break;
      case "icra": planlar = await icraPlani(q, firmaId!, c, kim); break;
      case "kisi": planlar = await kisiKartiPlani(q, secim, c, kim); break;
      case "personel": planlar = await personelPlani(q, firmaId!, secim, c, kim); break;
      case "sube": case "lokasyon": planlar = await kodluTabloPlani(q, firmaId!, secim.tur, secim, c, kim); break;
      case "puantaj": case "kalem": planlar = await aylikPlan(q, firmaId!, secim.tur, c); break;
    }
  }
  return { planlar: [...atlananlar, ...planlar].sort((a, b) => a.id - b.id), alanlar: [...c.ozet.values()], genelHatalar: c.genelHatalar };
}

/* ---------------- Bellekte tutulan okunmuş dosyalar (kullanıcı başına 3, 1 saat) ---------------- */
const kaynaklar = new Map<string, { k: IceKaynak; zaman: number }>();
/** Belge Okuyucu da okuduğu belgeyi buraya koyar; denetim ve yazma aynı kurallardan geçer. */
export function sakla(kullaniciId: number, anahtar: string, k: IceKaynak): void {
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

/* ---------------- Yetki ---------------- */
export function turIzni(k: Kimlik, tur: string): void {
  const gerek: string[] = tur === "sube" || tur === "lokasyon" ? ["parametre.yaz"] : ["bordro.yaz"];
  if (tur === "sube" || tur === "lokasyon") { /* yalnız tanım yetkisi */ }
  else if (tur === "kisi") { gerek.length = 0; gerek.push("personel.yaz", "alan.tc.degistir"); }
  else if (tur === "personel") { gerek.length = 0; gerek.push("personel.yaz", "alan.tc.degistir", "alan.ucret.degistir"); }
  else if (tur === "izin") gerek.push("izin.ekle");
  else if (tur === "avans") gerek.push("avans.ekle", "alan.ucret.degistir");
  else gerek.push("alan.ucret.degistir");
  for (const g of gerek) if (!izinVar(k, g)) throw new HttpHatasi(403, "izin-yok", `Bu aktarım için izniniz yok (${g})`, { izin: g });
}
function firmaKapisi(k: Kimlik, firmaId: number): void {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
}

/* ---------------- Kanallar ---------------- */
const eslesmeT = z.record(z.string().max(60), z.union([z.object({ sutun: z.number().int().min(0).max(1000) }), z.object({ sabit: z.string().max(500) })]));
const turT = z.enum(["sube", "lokasyon", "kisi", "personel", "izin", "avans", "puantaj", "kalem", "icra"]);
const secimT = z.object({
  tur: turT,
  eslesme: eslesmeT, guncelle: z.boolean(), bosUcreteAsgari: z.boolean().optional(), lokasyonKaynakId: z.number().int().nullish(),
  adlaEslestir: z.boolean().optional(), satirFirma: z.record(z.string().max(12), z.number().int().positive()).optional(),
}) as unknown as z.ZodType<IceSecim>;
const idT = z.number().int().positive();

const SABLON_ANAHTARI = "ice_aktarim_eslesmeleri";
async function sablonOku(q: Sorgulayici): Promise<IceSablon[]> {
  const r = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [SABLON_ANAHTARI])).rows[0];
  try { const a = r ? JSON.parse(r.deger) as IceSablon[] : []; return Array.isArray(a) ? a : []; } catch { return []; }
}
const sablonYaz = (q: Sorgulayici, l: IceSablon[]) =>
  q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [SABLON_ANAHTARI, JSON.stringify(l)]);
const sablonT = z.object({
  ad: z.string().max(100), tur: turT, baslikSatiri: z.number().int().min(1).max(200),
  eslesme: z.record(z.string().max(60), z.union([z.object({ baslik: z.string().max(300) }), z.object({ sabit: z.string().max(500) })])),
}) as unknown as z.ZodType<IceSablon>;

export const iceKanallari = {
  async oku(c: Ctx, a: unknown[]) {
    const [yol, sayfa, baslikSatiri] = dogrula(z.tuple([z.string(), z.string().nullish(), z.number().int().min(1).max(200).nullish()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "excel");
    let k: IceKaynak;
    try { k = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 }, 300_000); k.dosya = g.dosyaAdi; } finally { await g.bitir(); }
    const anahtar = `${yol}|${k.sayfa}|${k.baslikSatiri}`;
    sakla(c.kimlik!.kullaniciId, anahtar, k);
    const ornekler = k.basliklar.map((_, i) => {
      const o: string[] = [];
      for (const s of k.satirlar) { const h = s.h[i]; if (h !== null && h !== undefined) o.push(String(h)); if (o.length === 3) break; }
      return o;
    });
    return { anahtar, dosya: k.dosya, sayfalar: k.sayfalar, sayfa: k.sayfa, baslikSatiri: k.baslikSatiri, basliklar: k.basliklar, ornekler, satirSayisi: k.satirlar.length };
  },

  async denetle(c: Ctx, a: unknown[]): Promise<IceDenetim> {
    const [firmaId, anahtar, secim] = dogrula(z.tuple([idT.nullable(), z.string(), secimT]), a);
    const k = c.kimlik!;
    if (firmaId != null) firmaKapisi(k, firmaId);
    turIzni(k, (DESTEKLENEN as readonly string[]).includes(secim.tur) ? secim.tur : "izin");
    const { planlar, alanlar, genelHatalar } = await planla(c.db, firmaId, getir(k.kullaniciId, anahtar), secim, { ad: k.kullaniciAdi, ip: c.ip, kimlik: k, db: c.db });
    return { satirlar: planlar.map(({ yaz: _y, aylik: _a, aylar: _l, ...s }) => s), alanlar, genelHatalar };
  },

  async uygula(c: Ctx, a: unknown[]): Promise<IceSonuc & { yedek: string }> {
    const [firmaId, anahtar, secim, idler] = dogrula(z.tuple([idT.nullable(), z.string(), secimT, z.array(z.number().int().positive()).max(50_000)]), a);
    const k = c.kimlik!;
    if (firmaId != null) firmaKapisi(k, firmaId);
    if (!(DESTEKLENEN as readonly string[]).includes(secim.tur)) await planla(c.db, firmaId, getir(k.kullaniciId, anahtar), secim, { ad: k.kullaniciAdi, ip: c.ip, kimlik: k, db: c.db });   // 501 fırlatır
    turIzni(k, secim.tur);
    const kaynak = getir(k.kullaniciId, anahtar);
    // Geri dönüşü zor toplu yazma: önce şifreli yedek (ayarlıysa; alınamazsa işlem yapılmaz)
    let yedek = "Yedek ayarlı olmadığı için işlem öncesi yedek alınmadı";
    try { if ((await onayOncesiYedekAl(c.log)).durum === "alindi") yedek = "İşlem öncesi yedek alındı"; } catch (e) {
      const kod = (e as { yedekKodu?: number }).yedekKodu;
      throw new HttpHatasi(kod === 4 ? 409 : 503, kod === 4 ? "yedek-suruyor" : "yedek-alinamadi", (e as Error).message);
    }
    const secilen = new Set(idler);
    const sonuc = await islem(c.db, async (q) => {
      const { planlar, genelHatalar } = await planla(q, firmaId, kaynak, secim, { ad: k.kullaniciAdi, ip: c.ip, kimlik: k, db: c.db });
      if (genelHatalar.length) throw hata422(genelHatalar.join(" · "));
      const yazilacak = planlar.filter((p) => secilen.has(p.id) && (p.durum === "YENİ" || p.durum === "GÜNCELLE" || p.durum === "YENİDEN İŞE GİRİŞ"));
      // Etkilenen her firma-ay için dönem düzenleme kilidi (başka biri o ayı düzenlerken toplu yazma yapılmaz)
      const fid = (p: Plan) => p.firmaId ?? firmaId!;
      const aylar = new Map<string, [number, number, number]>();
      for (const p of yazilacak) for (const [y, m] of p.aylar ?? []) aylar.set(`${fid(p)}-${y}-${m}`, [fid(p), y, m]);
      const eksik: string[] = [], kilitler: Array<{ firmaId: number; yil: number; ay: number }> = [];
      const firmaKodu = firmaId == null ? new Map((await q.query<{ id: number; ad: string }>("SELECT id, coalesce(kisa_kod, kod) AS ad FROM firma")).rows.map((f) => [Number(f.id), f.ad])) : null;
      for (const [f, y, m] of [...aylar.values()].sort((x, z2) => x[0] - z2[0] || x[1] * 100 + x[2] - (z2[1] * 100 + z2[2]))) {
        const r = await q.query("SELECT 1 FROM donem_kilidi WHERE firma_id=$1 AND yil=$2 AND ay=$3 AND kullanici_id=$4 AND bitis > now()", [f, y, m, k.kullaniciId]);
        if (!r.rowCount) { eksik.push(firmaKodu ? `${iki(m)}.${y} (${firmaKodu.get(f) ?? f})` : `${iki(m)}.${y}`); kilitler.push({ firmaId: f, yil: y, ay: m }); }
      }
      if (eksik.length) throw new HttpHatasi(423, "donem-kilidi-yok", `Önce şu aylar için dönem düzenleme kilidini alın: ${eksik.join(", ")}`, { firmaId, aylar: eksik, kilitler });
      const s: IceSonuc = { eklenen: 0, yenidenGiris: 0, guncellenen: 0, atlanan: secilen.size - yazilacak.length };
      for (const p of yazilacak) {
        await p.yaz?.(q);
        if (p.durum === "YENİ") s.eklenen++; else if (p.durum === "YENİDEN İŞE GİRİŞ") s.yenidenGiris++; else s.guncellenen++;
      }
      // Puantaj değişiklikleri firma ve aylar sırayla; her ay öncekinin yazılmış haline göre yeniden okunur
      const ay2 = new Map<string, Array<NonNullable<Plan["aylik"]> & { f: number }>>();
      for (const p of yazilacak) {
        const d = p.aylik;
        if (!d) continue;
        const an = `${String(fid(p)).padStart(12, "0")}|${d.yil * 100 + d.ay}`;
        ay2.set(an, [...(ay2.get(an) ?? []), { ...d, f: fid(p) }]);
      }
      for (const [, liste] of [...ay2].sort((x, y) => x[0].localeCompare(y[0]))) {
        const { yil, ay, f } = liste[0]!;
        const d = await bordroGetir(q, f, yil, ay);
        const kayitlar = new Map<number, Puantaj>();
        for (const x of liste) {
          const mevcut = kayitlar.get(x.personelId) ?? d.satirlar.find((r) => r.personelId === x.personelId && r.istihdamId === null)!.puantaj;
          kayitlar.set(x.personelId, x.degistir(mevcut, d));
        }
        await puantajYaz(q, k.kullaniciAdi, c.ip, f, yil, ay, [...kayitlar].map(([personelId, puantaj]) => ({ personelId, istihdamId: null, puantaj })), false);
      }
      const denetimFirmalari = firmaId != null ? [firmaId] : [...new Set(yazilacak.map(fid))];
      for (const f of denetimFirmalari) {
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "firma", kayitId: f, islem: "GÜNCELLE", olay: "EXCEL_AKTARIMI", yeni: { excelAktarimi: { tur: secim.tur, dosya: kaynak.dosya, ...s } }, ip: c.ip });
      }
      return s;
    });
    return { ...sonuc, yedek };
  },

  /** Veritabanındaki tüm kayıtlı personel kartlarını (çoklu kartlar dahil) Excel olarak indirir. */
  async kayitliListe(c: Ctx, a: unknown[]) {
    const [firmaId] = dogrula(z.tuple([z.number().int().positive().nullable()]), a);
    const k = c.kimlik!;
    if (!izinVar(k, "alan.tc")) throw new HttpHatasi(403, "yetki-yok", "Kayıtlı liste için TC kimlik no görüntüleme izni gerekir");
    if (firmaId !== null && !firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişiminiz yok");
    const suzgec = firmaSuzgeci(k);
    const rows = (await c.db.query<{
      id: number; firma_kod: string; sube_kod: string | null; tc_kimlik_no: string | null; ad: string; soyad: string;
      sicil_no: string | null; satici_kodu: string | null; lokasyon: string; gorev: string | null; departman: string | null;
      ise_giris: string | null; isten_cikis: string | null;
    }>(
      `SELECT p.id, f.kod AS firma_kod, s.kod AS sube_kod, p.tc_kimlik_no, p.ad, p.soyad,
              p.sicil_no, p.satici_kodu, COALESCE(l.kod, l.ad, '') AS lokasyon,
              p.gorev, p.departman,
              to_char(p.ise_giris, 'YYYY-MM-DD') AS ise_giris,
              to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis
         FROM personel p
         JOIN firma f ON f.id = p.firma_id
         LEFT JOIN sube s ON s.id = p.sube_id
         LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
        WHERE ($1::bigint IS NULL OR p.firma_id = $1)
          AND ($2::bigint[] IS NULL OR p.firma_id = ANY($2))
        ORDER BY f.kod, s.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.ise_giris, p.id`,
      [firmaId, suzgec],
    )).rows;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Personel Listesi", { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = [
      { header: "Kart ID", width: 10 },
      { header: "Firma", width: 14, style: { numFmt: "@" } },
      { header: "Şube (SGK işyeri)", width: 18, style: { numFmt: "@" } },
      { header: "TC kimlik no", width: 15, style: { numFmt: "@" } },
      { header: "Ad", width: 18 },
      { header: "Soyad", width: 18 },
      { header: "Sicil no (PDKS)", width: 16, style: { numFmt: "@" } },
      { header: "Satıcı kodu", width: 16, style: { numFmt: "@" } },
      { header: "Çalışma lokasyonu", width: 22, style: { numFmt: "@" } },
      { header: "Görev", width: 22 },
      { header: "Departman", width: 18 },
      { header: "İşe giriş tarihi", width: 14, style: { numFmt: "@" } },
      { header: "İşten çıkış tarihi", width: 14, style: { numFmt: "@" } },
      { header: "Durum", width: 10 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }; });
    for (const r of rows) {
      ws.addRow([
        Number(r.id), r.firma_kod, r.sube_kod ?? "", r.tc_kimlik_no ?? "", r.ad, r.soyad,
        r.sicil_no ?? "", r.satici_kodu ?? "", r.lokasyon ?? "", r.gorev ?? "", r.departman ?? "",
        r.ise_giris ?? "", r.isten_cikis ?? "", r.isten_cikis ? "ÇIKTI" : "AKTİF",
      ]);
    }
    return {
      dosyaAdi: "Kayitli-Personel-Listesi.xlsx",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      veri: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64"),
    };
  },

  /** Boş aktarım şablonu (Python, openpyxl). Tarayıcı indirir. */
  async sablonBos(c: Ctx, a: unknown[]) {
    const [tur] = dogrula(z.tuple([turT]), a);
    const t = turTanimi(tur);
    const alanlar = t.alanlar.map((x) => ({
      ad: x.ad, zorunlu: x.zorunlu === true ? "Zorunlu" : x.zorunlu === "yeni" ? "Yeni kayıtta zorunlu" : "", tip: TIP_ADI[x.tip],
      not: [x.secenekler?.map((y) => y.deger).join(", "), x.aciklama].filter(Boolean).join(" · "),
      bicim: ["tc", "iban", "metin", "donem", "oran"].includes(x.tip) ? "metin" : x.tip === "tarih" ? "tarih" : x.tip === "tutar" ? "tutar" : "",
    }));
    const klasor = await mkdtemp(join(tmpdir(), "hrice-"));
    try {
      const yol = join(klasor, "sablon.xlsx");
      await c.isci.cagir("ice.sablon", { baslik: t.ad, alanlar, yol }, 60_000);
      return {
        dosyaAdi: `${t.ad} aktarım şablonu.xlsx`.replace(/[\\/:*?"<>|]/g, "-"),
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: (await readFile(yol)).toString("base64"),
      };
    } finally { await rm(klasor, { recursive: true, force: true }); }
  },

  async eslesmeler(c: Ctx): Promise<IceSablon[]> { return sablonOku(c.db); },
  async eslesmeKaydet(c: Ctx, a: unknown[]): Promise<void> {
    const [s] = dogrula(z.tuple([sablonT]), a);
    const ad = s.ad.trim();
    if (!ad) throw hata422("Eşleştirme adı boş olamaz");
    await islem(c.db, async (q) => { await sablonYaz(q, [...(await sablonOku(q)).filter((x) => !(x.tur === s.tur && x.ad === ad)), { ...s, ad }]); });
  },
  async eslesmeSil(c: Ctx, a: unknown[]): Promise<void> {
    const [tur, ad] = dogrula(z.tuple([z.string().max(20), z.string().max(100)]), a);
    await islem(c.db, async (q) => { await sablonYaz(q, (await sablonOku(q)).filter((x) => !(x.tur === tur && x.ad === ad))); });
  },
};
