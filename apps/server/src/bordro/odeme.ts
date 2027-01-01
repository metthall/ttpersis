/**
 * İkinci ödeme takibi — PostgreSQL uygulaması (packages/db/src/odeme.ts ile aynı kurallar).
 * 1. ödeme = ayın son günü; 2. ödeme farkı = bordro son neti − 1. ödeme. Eksi farkta 196 avans ya da net ek ödemeyle tamamlama.
 * Çözülmemiş eksi fark (1. ödemesi sabitlenmiş aylarda) ay kilitlemeyi engeller (`odemeKilitKontrol`).
 */
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { iki } from "@bordro/db/bordro-saf";
import { kurusa } from "@bordro/db/para";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { izinAvansKontrol } from "../rpc/izin-avans.js";
import { bordroGetir, puantajYaz, tanimlar } from "./servis.js";

const VARSAYILAN_IKINCI = new Set(["F.MESAİ 1", "F.MESAİ 2"]);
const sonrakiDonem = (yil: number, ay: number) => (ay === 12 ? `${yil + 1}-01` : `${yil}-${iki(ay + 1)}`);
const ayinSonGunu = (yil: number, ay: number) => `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`;

interface OdemeTanimiSatir { ad: string; net_mi: boolean | number; tekrar: boolean | number; odeme_sirasi: 1 | 2 }
interface Kayit {
  id: number; personel_id: number; birinci_kurus: string | null; eksi_karar: "AVANS" | "TAMAMLA" | null; avans_id: number | null;
  tamamla_kalem: string | null; tamamla_kurus: string | null;
}
const sayi = (v: string | number | null) => (v === null ? null : Number(v));

export type OdemeSirasi = 1 | 2;
export interface OdemeKalemDurumu { ad: string; netKurus: number; varsayilan: OdemeSirasi; sira: OdemeSirasi; degisti: boolean }
export interface OdemeEksiKarar {
  tur: "AVANS" | "TAMAMLA"; avansId: number | null; avansKesintiDonemi: string | null; avansTutarKurus: number | null;
  tamamlaKalem: string | null; tamamlaKurus: number | null; zaman: string | null; kullanici: string | null; guncel: boolean;
}
export interface OdemeSatiriCikti {
  personelId: number; sicil: string; ad: string; subeAdi: string; sonNetKurus: number; kalemler: OdemeKalemDurumu[];
  ikinciKalemNetKurus: number; onerilenBirinciKurus: number; birinciKurus: number | null; birinciZaman: string | null; birinciKullanici: string | null;
  ikinciKurus: number; eksiKarar: OdemeEksiKarar | null; cozulmemisEksi: boolean; istisnaSayisi: number;
}
export interface OdemeAyiCikti { firmaId: number; yil: number; ay: number; bordroKilitli: boolean; netOdemeKalemleri: string[]; satirlar: OdemeSatiriCikti[] }

function istisnalarCoz(v: unknown): Record<string, OdemeSirasi> {
  const ham = typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return {}; } })() : v;
  const out: Record<string, OdemeSirasi> = {};
  if (ham && typeof ham === "object") for (const [k, x] of Object.entries(ham as Record<string, unknown>)) if (x === 1 || x === 2) out[k] = x;
  return out;
}
const kalemVarsayilani = (ad: string, tm: Map<string, { odeme_sirasi: 1 | 2 }>): OdemeSirasi => (VARSAYILAN_IKINCI.has(ad) ? 2 : (tm.get(ad)?.odeme_sirasi ?? 1));

export async function odemeAyi(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<OdemeAyiCikti> {
  const donem = `${yil}-${iki(ay)}`;
  const bordro = await bordroGetir(q, firmaId, yil, ay);
  const tanim = await tanimlar<OdemeTanimiSatir & { ad: string }>(q, "odeme_tanimi", firmaId, donem);
  const netOdemeKalemleri = [...tanim.values()].filter((t) => t.net_mi).map((t) => t.ad);
  const kayitlar = new Map((await q.query<Kayit & { istisnalar: unknown; birinci_zaman: string | null; birinci_kullanici: string | null; karar_zaman: string | null; karar_kullanici: string | null }>(
    "SELECT o.* FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = $1 AND o.yil = $2 AND o.ay = $3", [firmaId, yil, ay])).rows.map((r) => [Number(r.personel_id), r]));
  const siciller = new Map((await q.query<{ id: number; sicil_no: string | null }>("SELECT id, sicil_no FROM personel WHERE firma_id = $1", [firmaId])).rows.map((p) => [Number(p.id), p.sicil_no ?? ""]));
  const avanslar = new Map((await q.query<{ id: number; tutar_kurus: string; kesinti_donemi: string }>(
    `SELECT a.id, a.tutar_kurus, a.kesinti_donemi FROM avans a JOIN bordro_odeme o ON o.avans_id = a.id JOIN personel p ON p.id = o.personel_id
      WHERE p.firma_id = $1 AND o.yil = $2 AND o.ay = $3`, [firmaId, yil, ay])).rows.map((a) => [Number(a.id), { tutar: Number(a.tutar_kurus), donem: a.kesinti_donemi }]));
  const gruplar = new Map<number, typeof bordro.satirlar>();
  for (const s of bordro.satirlar) gruplar.set(s.personelId, [...(gruplar.get(s.personelId) ?? []), s]);
  const satirlar: OdemeSatiriCikti[] = [];
  for (const [personelId, grup] of gruplar) {
    const son = grup.find((x) => x.istihdamId === null) ?? grup.at(-1)!;
    const sonNet = grup.reduce((t, s) => t + (s.sonuc ? kurusa(String(s.sonuc.netOdenecek)) : 0), 0);
    const kayit = kayitlar.get(personelId);
    const ist = istisnalarCoz(kayit?.istisnalar);
    const netKalem = new Map<string, number>();
    for (const s of grup) for (const k of ((s.sonuc?.kalemler as Array<{ ad: string; net: string }> | undefined) ?? [])) {
      const kr = kurusa(k.net);
      if (kr > 0) netKalem.set(k.ad, (netKalem.get(k.ad) ?? 0) + kr);
    }
    const kalemler: OdemeKalemDurumu[] = [...netKalem].map(([ad, netKurus]) => {
      const varsayilan = kalemVarsayilani(ad, tanim);
      const sira = ist[ad] ?? varsayilan;
      return { ad, netKurus, varsayilan, sira, degisti: sira !== varsayilan };
    });
    const ikinciKalem = kalemler.filter((k) => k.sira === 2).reduce((t, k) => t + k.netKurus, 0);
    const onerilen = Math.max(0, sonNet - ikinciKalem);
    const birinci = sayi(kayit?.birinci_kurus ?? null);
    const ikinci = birinci !== null ? sonNet - birinci : sonNet - onerilen;
    let eksiKarar: OdemeEksiKarar | null = null;
    if (kayit?.eksi_karar) {
      const av = kayit.avans_id !== null ? avanslar.get(Number(kayit.avans_id)) : undefined;
      const guncel = kayit.eksi_karar === "AVANS" ? birinci !== null && ikinci < 0 && !!av && av.tutar === -ikinci : birinci !== null && ikinci >= 0;
      eksiKarar = {
        tur: kayit.eksi_karar, avansId: kayit.avans_id === null ? null : Number(kayit.avans_id), avansKesintiDonemi: av?.donem ?? null, avansTutarKurus: av?.tutar ?? null,
        tamamlaKalem: kayit.tamamla_kalem, tamamlaKurus: sayi(kayit.tamamla_kurus), zaman: kayit.karar_zaman ? String(kayit.karar_zaman) : null, kullanici: kayit.karar_kullanici, guncel,
      };
    }
    satirlar.push({
      personelId, sicil: siciller.get(personelId) ?? "", ad: `${son.ad} ${son.soyad}`, subeAdi: son.subeAdi, sonNetKurus: sonNet, kalemler,
      ikinciKalemNetKurus: ikinciKalem, onerilenBirinciKurus: onerilen, birinciKurus: birinci, birinciZaman: kayit?.birinci_zaman ? String(kayit.birinci_zaman) : null,
      birinciKullanici: kayit?.birinci_kullanici ?? null, ikinciKurus: ikinci, eksiKarar,
      cozulmemisEksi: birinci !== null && ikinci < 0 && !(eksiKarar?.tur === "AVANS" && eksiKarar.guncel), istisnaSayisi: kalemler.filter((k) => k.degisti).length,
    });
  }
  satirlar.sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  return { firmaId, yil, ay, bordroKilitli: bordro.durum === "KİLİTLİ", netOdemeKalemleri, satirlar };
}

/** Kişi-ay bazında bir ek ödemenin 1./2. ödeme dilimini değiştirir (`null` = varsayılana dön). */
export function kalemSirasiDegistir(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, personelId: number, kalemAdi: string, sira: OdemeSirasi | null) {
  if (sira !== null && sira !== 1 && sira !== 2) throw new HttpHatasi(422, "gecersiz-girdi", "Ödeme sırası 1 ya da 2 olmalı");
  return islem(havuz, async (q) => {
    await personelDenetle(q, firmaId, personelId);
    await kilitliDegil(q, firmaId, yil, ay);
    const eski = await kayitOku(q, personelId, yil, ay) as (Kayit & { istisnalar: unknown }) | undefined;
    if (eski && eski.birinci_kurus !== null) throw new HttpHatasi(409, "birinci-sabit", "1. ödemesi sabitlenmiş personelde ödeme zamanı değiştirilemez; önce 1. ödemeyi açın");
    const tm = await tanimlar<OdemeTanimiSatir & { ad: string }>(q, "odeme_tanimi", firmaId, `${yil}-${iki(ay)}`);
    const ist = istisnalarCoz(eski?.istisnalar);
    if (sira === null || sira === kalemVarsayilani(kalemAdi, tm)) delete ist[kalemAdi]; else ist[kalemAdi] = sira;
    const json = JSON.stringify(ist);
    if (eski) {
      await q.query("UPDATE bordro_odeme SET istisnalar = $1::jsonb WHERE id = $2", [json, eski.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: { istisnalar: eski.istisnalar }, yeni: { istisnalar: ist }, ip });
    } else if (Object.keys(ist).length > 0) {
      const id = (await q.query<{ id: number }>("INSERT INTO bordro_odeme (personel_id, yil, ay, istisnalar) VALUES ($1,$2,$3,$4::jsonb) RETURNING id", [personelId, yil, ay, json])).rows[0]!.id;
      await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(id), islem: "EKLE", yeni: { personel_id: personelId, yil, ay, istisnalar: ist }, ip });
    }
  });
}

/** Eksi fark kararını geri alır (varsa açılan avans ya da ek ödeme tutarını kaldırır). */
export function eksiGeriAl(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, personelIdler: number[]) {
  return islem(havuz, async (q) => {
    await kilitliDegil(q, firmaId, yil, ay);
    let geriAlinan = 0;
    for (const pid of new Set(personelIdler)) {
      await personelDenetle(q, firmaId, pid);
      const kayit = await kayitOku(q, pid, yil, ay);
      if (kayit?.eksi_karar) { await eksiKararTemizle(q, kullanici, ip, firmaId, yil, ay, kayit); geriAlinan++; }
    }
    return { geriAlinan };
  });
}

/** Ay kilitlemeden önce: 1. ödemesi sabitlenmiş aylarda çözülmemiş eksi fark varsa reddeder. */
export async function odemeKilitKontrol(q: Sorgulayici, firmaId: number, yil: number, ay: number, personelIdler?: readonly number[]): Promise<void> {
  const var_ = (await q.query(
    `SELECT 1 FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = $1 AND o.yil = $2 AND o.ay = $3 AND o.birinci_kurus IS NOT NULL LIMIT 1`, [firmaId, yil, ay])).rows.length;
  if (!var_) return;
  const sorunlu = (await odemeAyi(q, firmaId, yil, ay)).satirlar.filter((s) => s.cozulmemisEksi && (!personelIdler || personelIdler.includes(s.personelId)));
  if (sorunlu.length) throw new HttpHatasi(409, "odeme-eksi-fark", `${sorunlu[0]!.ad}${sorunlu.length > 1 ? ` ve ${sorunlu.length - 1} kişi` : ""}: 2. ödeme farkı eksi; kilitlemeden önce 196 avans ya da ek ödemeyle tamamlama seçin.`);
}

async function kilitliDegil(q: Sorgulayici, firmaId: number, yil: number, ay: number): Promise<void> {
  if ((await odemeAyi(q, firmaId, yil, ay)).bordroKilitli) throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; önce kilidi açın");
}
async function personelDenetle(q: Sorgulayici, firmaId: number, personelId: number): Promise<void> {
  const f = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0]?.firma_id;
  if (f === undefined || Number(f) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "Personel bu firmada bulunamadı");
}
async function kayitOku(q: Sorgulayici, personelId: number, yil: number, ay: number): Promise<Kayit | undefined> {
  return (await q.query<Kayit>("SELECT * FROM bordro_odeme WHERE personel_id = $1 AND yil = $2 AND ay = $3", [personelId, yil, ay])).rows[0];
}

export function birinciSabitle(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, kayitlar: ReadonlyArray<{ personelId: number; tutarKurus?: number }>) {
  return islem(havuz, async (q) => {
    await kilitliDegil(q, firmaId, yil, ay);
    const harita = new Map((await odemeAyi(q, firmaId, yil, ay)).satirlar.map((s) => [s.personelId, s]));
    let toplam = 0;
    for (const k of kayitlar) {
      const s = harita.get(k.personelId);
      if (!s) throw new HttpHatasi(404, "bulunamadi", `Personel #${k.personelId} bu ayın bordrosunda yok`);
      const tutar = k.tutarKurus ?? s.onerilenBirinciKurus;
      if (!Number.isSafeInteger(tutar) || tutar < 0) throw new HttpHatasi(422, "gecersiz-girdi", `${s.ad}: 1. ödeme tutarı geçersiz`);
      const eski = await kayitOku(q, k.personelId, yil, ay);
      if (eski) {
        await q.query("UPDATE bordro_odeme SET birinci_kurus = $1, birinci_zaman = now(), birinci_kullanici = $2 WHERE id = $3", [tutar, kullanici, eski.id]);
        await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: { birinci_kurus: sayi(eski.birinci_kurus) }, yeni: { birinci_kurus: tutar }, ip });
      } else {
        const id = (await q.query<{ id: number }>("INSERT INTO bordro_odeme (personel_id, yil, ay, birinci_kurus, birinci_zaman, birinci_kullanici) VALUES ($1,$2,$3,$4,now(),$5) RETURNING id", [k.personelId, yil, ay, tutar, kullanici])).rows[0]!.id;
        await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(id), islem: "EKLE", yeni: { personel_id: k.personelId, yil, ay, birinci_kurus: tutar }, ip });
      }
      toplam += tutar;
    }
    return { sabitlenen: kayitlar.length, toplamKurus: toplam };
  });
}

async function eksiKararTemizle(q: Sorgulayici, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, kayit: Kayit): Promise<void> {
  if (!kayit.eksi_karar) return;
  if (kayit.eksi_karar === "AVANS" && kayit.avans_id !== null) {
    await q.query("DELETE FROM avans WHERE id = $1", [kayit.avans_id]);
    await denetimYaz(q, { kullanici, tablo: "avans", kayitId: Number(kayit.avans_id), islem: "SİL", ip });
  }
  if (kayit.eksi_karar === "TAMAMLA" && kayit.tamamla_kalem && kayit.tamamla_kurus) {
    const bs = (await bordroGetir(q, firmaId, yil, ay)).satirlar.find((s) => s.personelId === Number(kayit.personel_id) && s.istihdamId === null);
    if (bs) {
      const kalan = Math.max(0, (bs.puantaj.odemeler[kayit.tamamla_kalem] ?? 0) - Number(kayit.tamamla_kurus));
      const odemeler = { ...bs.puantaj.odemeler };
      if (kalan > 0) odemeler[kayit.tamamla_kalem] = kalan; else delete odemeler[kayit.tamamla_kalem];
      await puantajYaz(q, kullanici, ip, firmaId, yil, ay, [{ personelId: Number(kayit.personel_id), istihdamId: null, surum: bs.kayitSurum, puantaj: { ...bs.puantaj, odemeler } }], false);
    }
  }
  await q.query("UPDATE bordro_odeme SET eksi_karar = NULL, avans_id = NULL, tamamla_kalem = NULL, tamamla_kurus = NULL, karar_zaman = NULL, karar_kullanici = NULL WHERE id = $1", [kayit.id]);
  await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(kayit.id), islem: "GÜNCELLE", eski: { eksi_karar: kayit.eksi_karar }, yeni: { eksi_karar: null }, ip });
}

export function birinciAc(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, personelIdler: number[]) {
  return islem(havuz, async (q) => {
    await kilitliDegil(q, firmaId, yil, ay);
    let acilan = 0;
    for (const pid of new Set(personelIdler)) {
      await personelDenetle(q, firmaId, pid);
      const eski = await kayitOku(q, pid, yil, ay);
      if (!eski || eski.birinci_kurus === null) continue;
      await eksiKararTemizle(q, kullanici, ip, firmaId, yil, ay, eski);
      await q.query("UPDATE bordro_odeme SET birinci_kurus = NULL, birinci_zaman = NULL, birinci_kullanici = NULL WHERE id = $1", [eski.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(eski.id), islem: "GÜNCELLE", eski: { birinci_kurus: sayi(eski.birinci_kurus) }, yeni: { birinci_kurus: null }, ip });
      acilan++;
    }
    return { acilan };
  });
}

export type EksiSecim = { personelId: number; tur: "AVANS"; kesintiDonemi?: string } | { personelId: number; tur: "TAMAMLA"; kalem?: string };

export function eksiCoz(havuz: Havuz, kullanici: string, ip: string | null, firmaId: number, yil: number, ay: number, secim: EksiSecim) {
  return islem(havuz, async (q) => {
    await personelDenetle(q, firmaId, secim.personelId);
    await kilitliDegil(q, firmaId, yil, ay);
    const kayit = await kayitOku(q, secim.personelId, yil, ay);
    if (!kayit || kayit.birinci_kurus === null) throw new HttpHatasi(409, "birinci-yok", "Önce 1. ödemeyi sabitleyin");
    await eksiKararTemizle(q, kullanici, ip, firmaId, yil, ay, kayit);
    const durum = (await odemeAyi(q, firmaId, yil, ay)).satirlar.find((s) => s.personelId === secim.personelId);
    if (!durum) throw new HttpHatasi(404, "bulunamadi", "Personel bu ayın bordrosunda yok");
    if (durum.ikinciKurus >= 0) throw new HttpHatasi(422, "eksi-degil", "Kişinin 2. ödeme farkı eksi değil");
    const birinci = Number(kayit.birinci_kurus);

    if (secim.tur === "AVANS") {
      const donem = secim.kesintiDonemi?.trim() || sonrakiDonem(yil, ay);
      const veri = { personel_id: secim.personelId, tarih: ayinSonGunu(yil, ay), tutar_kurus: -durum.ikinciKurus, kesinti_donemi: donem, aciklama: `${yil}/${iki(ay)} 2. ödeme eksi farkı (196 avans)` };
      const ek = await izinAvansKontrol(q, "avans", null, veri);
      const v = { ...veri, ...ek };
      const id = (await q.query<{ id: number }>(
        "INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi, aciklama) VALUES ($1,$2,$3,$4,$5) RETURNING id", [v.personel_id, v.tarih, v.tutar_kurus, v.kesinti_donemi, v.aciklama])).rows[0]!.id;
      await denetimYaz(q, { kullanici, tablo: "avans", kayitId: Number(id), islem: "EKLE", yeni: v, ip });
      await q.query("UPDATE bordro_odeme SET eksi_karar = 'AVANS', avans_id = $1, tamamla_kalem = NULL, tamamla_kurus = NULL, karar_zaman = now(), karar_kullanici = $2 WHERE id = $3", [id, kullanici, kayit.id]);
      await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(kayit.id), islem: "GÜNCELLE", yeni: { eksi_karar: "AVANS", avans_id: Number(id), tutar_kurus: v.tutar_kurus }, ip });
      return { tur: "AVANS" as const, tutarKurus: v.tutar_kurus };
    }

    const kalem = secim.kalem?.trim() || "EK ÖDEME";
    const tm = (await tanimlar<OdemeTanimiSatir & { ad: string }>(q, "odeme_tanimi", firmaId, `${yil}-${iki(ay)}`)).get(kalem);
    if (!tm || !tm.net_mi) throw new HttpHatasi(422, "gecersiz-girdi", `"${kalem}" net ödeme tanımı değil veya bulunamadı`);
    const bs = (await bordroGetir(q, firmaId, yil, ay)).satirlar.find((s) => s.personelId === secim.personelId && s.istihdamId === null);
    if (!bs) throw new HttpHatasi(404, "bulunamadi", "Personelin bu ayda düzenlenebilir bordro satırı yok");
    const taban = bs.puantaj.odemeler[kalem] ?? 0;
    const elleTekrar = new Set(bs.puantaj.elleTekrar ?? []);
    if (tm.tekrar) elleTekrar.add(`o:${kalem}`);
    let eklenen = -durum.ikinciKurus, kapandi = false;
    for (let adim = 0; adim < 8; adim++) {
      await puantajYaz(q, kullanici, ip, firmaId, yil, ay, [{ personelId: secim.personelId, istihdamId: null, puantaj: { ...bs.puantaj, odemeler: { ...bs.puantaj.odemeler, [kalem]: taban + eklenen }, elleTekrar: [...elleTekrar] } }], false);
      const yeni = (await bordroGetir(q, firmaId, yil, ay)).satirlar.filter((s) => s.personelId === secim.personelId).reduce((t, s) => t + (s.sonuc ? kurusa(String(s.sonuc.netOdenecek)) : 0), 0);
      const fark = birinci - yeni;
      if (fark <= 0) { kapandi = true; break; }
      eklenen += fark;
    }
    if (!kapandi) throw new HttpHatasi(422, "yakinsamadi", "Kesintiler nedeniyle tamamlama tutarı yakınsamadı");
    await q.query("UPDATE bordro_odeme SET eksi_karar = 'TAMAMLA', avans_id = NULL, tamamla_kalem = $1, tamamla_kurus = $2, karar_zaman = now(), karar_kullanici = $3 WHERE id = $4", [kalem, eklenen, kullanici, kayit.id]);
    await denetimYaz(q, { kullanici, tablo: "bordro_odeme", kayitId: Number(kayit.id), islem: "GÜNCELLE", yeni: { eksi_karar: "TAMAMLA", tamamla_kalem: kalem, tamamla_kurus: eklenen }, ip });
    return { tur: "TAMAMLA" as const, tutarKurus: eklenen };
  });
}
