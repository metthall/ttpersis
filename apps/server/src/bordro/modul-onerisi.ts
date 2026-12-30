/**
 * Modül → bordro sözleşmesi (PG migration 0028). Bordro çekirdektir: modüller kişi-ay-kalem için tek NET tutar önerir (`oner`), bordro tarafı
 * onaylar, reddeder ya da geri alır. Bordro kalemine yazan tek yer burasıdır; brütleştirme, vergi ve SGK bordro motorunun işidir.
 *  - Aynı modül + kaynak + sürüm + kişi ikinci kez gönderilirse kayıt çoğalmaz. Yeni sürüm bekleyen eskisini düşürür; onaylı eskisi, yeni sürüm
 *    onaylanınca yerini bırakır.
 *  - Kalemde bu önerinin yazmadığı başka bir tutar varsa onay DURUR ve iki tutarı döndürür; üstüne yazmak ayrıca istenir. Önceki değer saklanır.
 *  - Geri alma yalnız kalemde hâlâ bizim yazdığımız tutar varsa yapılır; değişmişse o kişiye dokunulmaz ve bildirilir.
 *  - Kilit: bordro kilidi şube kayıtlarında tutulur ama firma-ay için birlikte uygulanır (bkz. servis.ts puantajYaz); biri kilitliyse yazılmaz.
 *  - Ay içinde çıkıp yeniden girende tutar ayın son dönemine (istihdamId null) yazılır.
 */
import type { Istemci } from "@bordro/db-pg";
import type { ModulOnerisiSatiri, OneriCakismasi, OneriDurumu } from "@bordro/db/tipler";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { bordroGetir, puantajYaz } from "./servis.js";

export interface ModulOnerisi { firmaId: number; personelId: number; istihdamId?: number | null; yil: number; ay: number; kalem: string; netKurus: number; dokumBaglantisi?: string }
export interface OneriKaynagi { modul: string; id: number; surum: number }
export interface Yapan { kullanici: string; ip: string | null }
export interface OneriKaydi { id: number; modul: string; kaynakId: number; kaynakSurum: number; firmaId: number; personelId: number; istihdamId: number | null; yil: number; ay: number; kalem: string; netKurus: number; dokumBaglantisi: string; durum: OneriDurumu; oncekiKurus: number | null }

/** Modülün kendi kayıtlarını onay/geri alma ile aynı işlemde güncelleyen kancaları (ör. Prim: sayım borcu). */
export interface OneriKancasi {
  onaylandi?(q: Istemci, o: OneriKaydi, y: Yapan): Promise<void>;
  geriAlindi?(q: Istemci, o: OneriKaydi, y: Yapan): Promise<void>;
}
const kancalar = new Map<string, OneriKancasi>();
export const kancaKaydet = (modul: string, k: OneriKancasi): void => { kancalar.set(modul, k); };

interface Satir { id: number; kaynak_modul: string; kaynak_id: number; kaynak_surum: number; firma_id: number; personel_id: number; istihdam_id: number | null; yil: number; ay: number; kalem: string; net_kurus: number; dokum_baglantisi: string; durum: OneriDurumu; onceki_kurus: number | null }
const cevir = (r: Satir): OneriKaydi => ({
  id: Number(r.id), modul: r.kaynak_modul, kaynakId: Number(r.kaynak_id), kaynakSurum: r.kaynak_surum, firmaId: Number(r.firma_id), personelId: Number(r.personel_id),
  istihdamId: r.istihdam_id == null ? null : Number(r.istihdam_id), yil: r.yil, ay: r.ay, kalem: r.kalem, netKurus: Number(r.net_kurus),
  dokumBaglantisi: r.dokum_baglantisi ?? "", durum: r.durum, oncekiKurus: r.onceki_kurus == null ? null : Number(r.onceki_kurus),
});

const satirAnahtari = (personelId: number, istihdamId: number | null) => `${personelId}:${istihdamId ?? 0}`;

export async function ayKilitli(q: Pick<Istemci, "query">, firmaId: number, yil: number, ay: number): Promise<boolean> {
  return !!(await q.query("SELECT 1 FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.durum = 'KİLİTLİ' LIMIT 1", [firmaId, yil, ay])).rows[0];
}
const kilitHatasi = (yil: number, ay: number) => new HttpHatasi(409, "ay-kilitli", `${ay}/${yil} bordrosu kilitli; önce kilidi açın`);

/** Öneri gönderir (modülün kendi işlemi içinde çağrılır). Yeni eklenen öneri sayısını döner. */
export async function oner(q: Istemci, kaynak: OneriKaynagi, oneriler: readonly ModulOnerisi[], y: Yapan): Promise<number> {
  for (const [firmaId, yil, ay] of new Map(oneriler.map((o) => [`${o.firmaId}|${o.yil}|${o.ay}`, [o.firmaId, o.yil, o.ay] as const])).values())
    if (await ayKilitli(q, firmaId, yil, ay)) throw kilitHatasi(yil, ay);
  // Aynı kaynağın daha eski sürümünden bekleyenler düşer (yeni sürümde artık yer almayan kişi dahil)
  await q.query("UPDATE modul_onerisi SET durum = 'dustu', karar_veren = $4, karar_zamani = now() WHERE kaynak_modul = $1 AND kaynak_id = $2 AND kaynak_surum < $3 AND durum = 'onerildi'",
    [kaynak.modul, kaynak.id, kaynak.surum, y.kullanici]);
  let eklenen = 0;
  for (const o of oneriler) {
    if (!Number.isSafeInteger(o.netKurus) || o.netKurus < 0) throw new HttpHatasi(422, "gecersiz-girdi", "Öneri tutarı sıfırdan küçük olamaz");
    if (!(await q.query("SELECT 1 FROM personel WHERE id = $1 AND firma_id = $2", [o.personelId, o.firmaId])).rows[0]) throw new HttpHatasi(404, "bulunamadi", "Personel bu firmada yok");
    const istihdamId = o.istihdamId ?? null;
    const r = (await q.query<{ id: number }>(
      `INSERT INTO modul_onerisi (kaynak_modul, kaynak_id, kaynak_surum, firma_id, personel_id, istihdam_id, yil, ay, kalem, net_kurus, dokum_baglantisi, oneren)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (kaynak_modul, kaynak_id, kaynak_surum, personel_id, COALESCE(istihdam_id, 0), kalem) DO NOTHING RETURNING id`,
      [kaynak.modul, kaynak.id, kaynak.surum, o.firmaId, o.personelId, istihdamId, o.yil, o.ay, o.kalem, o.netKurus, o.dokumBaglantisi ?? "", y.kullanici])).rows[0];
    if (!r) continue;
    eklenen++;
    await denetimYaz(q, { kullanici: y.kullanici, tablo: "modul_onerisi", kayitId: Number(r.id), islem: "EKLE", yeni: { kaynak, ...o, istihdamId }, ip: y.ip });
  }
  return eklenen;
}

export type OneriTutari = Pick<ModulOnerisi, "firmaId" | "personelId" | "kalem" | "netKurus" | "dokumBaglantisi">;
/** Gönderilecekler: onaylısıyla aynı tutar yeniden gitmez; onaylı olup artık hakkı kalmayana sıfır önerilir (onaylanınca kalem boşalır). */
export function degisenOneriler(hedef: readonly OneriTutari[], onayli: readonly OneriTutari[]): OneriTutari[] {
  const a = (o: OneriTutari) => `${o.personelId}|${o.kalem}`, h = new Set(hedef.map(a)), eski = new Map(onayli.map((o) => [a(o), o.netKurus]));
  return [...hedef.filter((x) => eski.get(a(x)) !== x.netKurus), ...onayli.filter((o) => o.netKurus > 0 && !h.has(a(o))).map((o) => ({ ...o, netKurus: 0 }))];
}

/** Modül bekleyen önerisini geri çeker (bordroya hiç yazılmamış olanlar). */
export async function oneriGeriCek(q: Istemci, modul: string, kaynakId: number, y: Yapan): Promise<number> {
  const r = await q.query("UPDATE modul_onerisi SET durum = 'dustu', karar_veren = $3, karar_zamani = now(), karar_notu = 'Modül geri çekti' WHERE kaynak_modul = $1 AND kaynak_id = $2 AND durum = 'onerildi'", [modul, kaynakId, y.kullanici]);
  return r.rowCount ?? 0;
}

export async function oneriListe(q: Pick<Istemci, "query">, firmaId: number, yil: number, ay: number): Promise<ModulOnerisiSatiri[]> {
  return (await q.query<Satir & { ad: string; soyad: string; oneren: string; oneri_zamani: Date; karar_veren: string | null; karar_zamani: Date | null }>(
    `SELECT o.*, p.ad, p.soyad FROM modul_onerisi o JOIN personel p ON p.id = o.personel_id
      WHERE o.firma_id = $1 AND o.yil = $2 AND o.ay = $3 AND o.durum <> 'dustu' ORDER BY p.ad COLLATE "C", p.soyad COLLATE "C", o.id DESC`, [firmaId, yil, ay])).rows
    .map((r) => ({ ...cevir(r), adSoyad: `${r.ad} ${r.soyad}`, oneren: r.oneren, oneriZamani: r.oneri_zamani.toISOString(), kararVeren: r.karar_veren, kararZamani: r.karar_zamani?.toISOString() ?? null }));
}

async function secilenler(q: Istemci, firmaId: number, yil: number, ay: number, idler: readonly number[], durum: OneriDurumu): Promise<OneriKaydi[]> {
  const tekil = [...new Set(idler)];
  const r = (await q.query<Satir>("SELECT * FROM modul_onerisi WHERE id = ANY($1) AND firma_id = $2 AND yil = $3 AND ay = $4 ORDER BY id FOR UPDATE", [tekil, firmaId, yil, ay])).rows.map(cevir);
  if (r.length !== tekil.length) throw new HttpHatasi(404, "bulunamadi", "Öneri bu firmada/ayda yok");
  if (r.some((o) => o.durum !== durum)) throw new HttpHatasi(409, "oneri-durumu", "Önerilerden birinin durumu değişmiş; listeyi yenileyin");
  return r;
}

export type OnaySonucu = { onaylanan: number; toplamKurus: number; cakisan: OneriCakismasi[] };

/** Çakışma varsa ve `ustuneYaz` değilse hiçbir şey yazılmaz; `cakisan` döner. */
export async function onayla(q: Istemci, firmaId: number, yil: number, ay: number, idler: readonly number[], ustuneYaz: boolean, y: Yapan): Promise<OnaySonucu> {
  const secilen = await secilenler(q, firmaId, yil, ay, idler, "onerildi");
  if (!secilen.length) return { onaylanan: 0, toplamKurus: 0, cakisan: [] };
  const bordro = await bordroGetir(q, firmaId, yil, ay);
  if (bordro.durum === "KİLİTLİ") throw kilitHatasi(yil, ay);
  const satirlar = new Map(bordro.satirlar.map((s) => [satirAnahtari(s.personelId, s.istihdamId), s]));
  const odemeler = new Map<string, { personelId: number; istihdamId: number | null; od: Record<string, number> }>();
  const cakisan: OneriCakismasi[] = [];
  const isler: Array<{ o: OneriKaydi; eskiOnay: OneriKaydi | null; onceki: number | null }> = [];
  for (const o of secilen) {
    const anahtar = satirAnahtari(o.personelId, o.istihdamId);
    const s = satirlar.get(anahtar);
    if (!s) {
      const p = (await q.query<{ ad: string; soyad: string }>("SELECT ad, soyad FROM personel WHERE id = $1", [o.personelId])).rows[0];
      throw new HttpHatasi(422, "bordroda-yok", `${p?.ad ?? ""} ${p?.soyad ?? ""}: bu ayın bordrosunda yok`);
    }
    const mevcutKayit = odemeler.get(anahtar) ?? { personelId: o.personelId, istihdamId: o.istihdamId, od: { ...s.puantaj.odemeler } };
    const od = mevcutKayit.od;
    const mevcut = od[o.kalem] ?? null;
    const e = (await q.query<Satir>(
      "SELECT * FROM modul_onerisi WHERE kaynak_modul = $1 AND personel_id = $2 AND COALESCE(istihdam_id, 0) = COALESCE($3::bigint, 0) AND yil = $4 AND ay = $5 AND kalem = $6 AND durum = 'onaylandi' FOR UPDATE",
      [o.modul, o.personelId, o.istihdamId, yil, ay, o.kalem],
    )).rows[0];
    const eskiOnay = e ? cevir(e) : null;
    const bizim = !!eskiOnay && (mevcut ?? 0) === eskiOnay.netKurus;
    // Aynı kalemi başka bir modül doldurmuşsa tutar eşit olsa da sorulur: yoksa iki ödemeden biri sessizce kaybolurdu
    const baskaModul = !!mevcut && !bizim && !!(await q.query("SELECT 1 FROM modul_onerisi WHERE kaynak_modul <> $1 AND personel_id = $2 AND COALESCE(istihdam_id, 0) = COALESCE($3::bigint, 0) AND yil = $4 AND ay = $5 AND kalem = $6 AND durum = 'onaylandi' AND net_kurus > 0 LIMIT 1", [o.modul, o.personelId, o.istihdamId, yil, ay, o.kalem])).rowCount;
    if (mevcut && !bizim && (mevcut !== o.netKurus || baskaModul)) cakisan.push({ oneriId: o.id, personelId: o.personelId, adSoyad: `${s.ad} ${s.soyad}`, kalem: o.kalem, mevcutKurus: mevcut, yeniKurus: o.netKurus });
    if (o.netKurus > 0) od[o.kalem] = o.netKurus; else delete od[o.kalem];
    odemeler.set(anahtar, mevcutKayit);
    isler.push({ o, eskiOnay, onceki: bizim ? eskiOnay!.oncekiKurus : mevcut });
  }
  if (cakisan.length && !ustuneYaz) return { onaylanan: 0, toplamKurus: 0, cakisan };
  await puantajYaz(q, y.kullanici, y.ip, firmaId, yil, ay, [...odemeler].map(([anahtar, x]) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: { ...satirlar.get(anahtar)!.puantaj, odemeler: x.od } })), false);
  let toplamKurus = 0;
  for (const { o, eskiOnay, onceki } of isler) {
    if (eskiOnay) {
      await q.query("UPDATE modul_onerisi SET durum = 'dustu', karar_notu = $2 WHERE id = $1", [eskiOnay.id, `Yerine sürüm ${o.kaynakSurum} geçti`]);
      await kancalar.get(o.modul)?.geriAlindi?.(q, eskiOnay, y);
    }
    await q.query("UPDATE modul_onerisi SET durum = 'onaylandi', onceki_kurus = $2, karar_veren = $3, karar_zamani = now() WHERE id = $1", [o.id, onceki, y.kullanici]);
    await kancalar.get(o.modul)?.onaylandi?.(q, o, y);
    await denetimYaz(q, { kullanici: y.kullanici, tablo: "modul_onerisi", kayitId: o.id, islem: "GÜNCELLE", olay: "ONERI_ONAYLANDI", eski: { durum: "onerildi", kalemdeki: onceki }, yeni: { ...o, durum: "onaylandi", oncekiKurus: onceki }, ip: y.ip });
    toplamKurus += o.netKurus;
  }
  return { onaylanan: isler.length, toplamKurus, cakisan: [] };
}

export async function reddet(q: Istemci, firmaId: number, yil: number, ay: number, idler: readonly number[], neden: string, y: Yapan): Promise<number> {
  const secilen = await secilenler(q, firmaId, yil, ay, idler, "onerildi");
  for (const o of secilen) {
    await q.query("UPDATE modul_onerisi SET durum = 'reddedildi', karar_veren = $2, karar_zamani = now(), karar_notu = $3 WHERE id = $1", [o.id, y.kullanici, neden]);
    await denetimYaz(q, { kullanici: y.kullanici, tablo: "modul_onerisi", kayitId: o.id, islem: "GÜNCELLE", olay: "ONERI_REDDEDILDI", eski: { durum: "onerildi" }, yeni: { durum: "reddedildi", neden }, ip: y.ip });
  }
  return secilen.length;
}

/** Kalemde hâlâ bizim tutarımız varsa önceki değeri geri koyar; sonradan değiştirilmişse o kişiyi atlar ve `degisen` içinde bildirir. */
export async function geriAl(q: Istemci, firmaId: number, yil: number, ay: number, idler: readonly number[], y: Yapan): Promise<{ geriAlinan: number; degisen: OneriCakismasi[] }> {
  const secilen = await secilenler(q, firmaId, yil, ay, idler, "onaylandi");
  if (!secilen.length) return { geriAlinan: 0, degisen: [] };
  const bordro = await bordroGetir(q, firmaId, yil, ay);
  if (bordro.durum === "KİLİTLİ") throw kilitHatasi(yil, ay);
  const satirlar = new Map(bordro.satirlar.map((s) => [satirAnahtari(s.personelId, s.istihdamId), s]));
  const odemeler = new Map<string, { personelId: number; istihdamId: number | null; od: Record<string, number> }>();
  const degisen: OneriCakismasi[] = [];
  const alinacak: OneriKaydi[] = [];
  for (const o of secilen) {
    const anahtar = satirAnahtari(o.personelId, o.istihdamId);
    const s = satirlar.get(anahtar);
    const mevcutKayit = s ? (odemeler.get(anahtar) ?? { personelId: o.personelId, istihdamId: o.istihdamId, od: { ...s.puantaj.odemeler } }) : null;
    const od = mevcutKayit?.od ?? null;
    const mevcut = od?.[o.kalem] ?? 0;
    if (!s || !od || !mevcutKayit || mevcut !== o.netKurus) { degisen.push({ oneriId: o.id, personelId: o.personelId, adSoyad: s ? `${s.ad} ${s.soyad}` : `#${o.personelId}`, kalem: o.kalem, mevcutKurus: mevcut, yeniKurus: o.netKurus }); continue; }
    if (o.oncekiKurus) od[o.kalem] = o.oncekiKurus; else delete od[o.kalem];
    odemeler.set(anahtar, mevcutKayit);
    alinacak.push(o);
  }
  if (odemeler.size && alinacak.length) await puantajYaz(q, y.kullanici, y.ip, firmaId, yil, ay, [...odemeler].map(([anahtar, x]) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: { ...satirlar.get(anahtar)!.puantaj, odemeler: x.od } })), false);
  for (const o of alinacak) {
    await q.query("UPDATE modul_onerisi SET durum = 'geri_alindi', karar_veren = $2, karar_zamani = now() WHERE id = $1", [o.id, y.kullanici]);
    await kancalar.get(o.modul)?.geriAlindi?.(q, o, y);
    await denetimYaz(q, { kullanici: y.kullanici, tablo: "modul_onerisi", kayitId: o.id, islem: "GÜNCELLE", olay: "ONERI_GERI_ALINDI", eski: { durum: "onaylandi", netKurus: o.netKurus }, yeni: { durum: "geri_alindi", kalemdeki: o.oncekiKurus }, ip: y.ip });
  }
  return { geriAlinan: alinacak.length, degisen };
}
