/**
 * Belge Okuyucu: belgeyi okur (Python işçisi + yerel OCR), kayıtlı şablonla eşler ve `belge_gelen` tablosuna koyar.
 * İzlenen klasör artımlı okunur; uyan TEK şablon yoksa belge tahmin edilmez, "elle bak" listesine girer. İş tablolarına burada yazılmaz.
 * Belgenin içeriği günlüğe ve denetim izine yazılmaz.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { sablonSec, type AdaySablon, type BelgeHedef, type BelgeIcerigi, type BelgeSayfa } from "@bordro/db/belge-okuyucu";
import type { Isci } from "../cikti/isci.js";
import { denetimYaz } from "../denetim.js";
import { hataMetni } from "../kaynak/baglayici.js";
import { gercekKlasor } from "../kaynak/klasor.js";
import { sayfaOku } from "./ocr.js";

const OKUMA_SINIRI_MS = 180_000;
/** Bir turda en çok bu kadar dosya okunur (OCR yavaş olabilir); kalanı sonraki turda. */
const TUR_AZAMI = 40;
export const BELGE_AZAMI = 25 * 1024 * 1024;
/** İşi biten belgenin dosyası ve okunan içeriği bu kadar gün sonra silinir; kayıt (ad, sonuç) kalır. */
const SAKLAMA_GUN = 30;
/** Onaylanmayan ve okunamayan belge bu kadar gün sonra kapatılır, dosyası silinir (Metin, 30 Aralık 2026). */
const BEKLEME_GUN = 90;

type HamSayfa = BelgeSayfa | { ad: string; tur: "METIN"; en: number; boy: number; resim: string; olcek: number };

/** Dosyayı okur; yazısı olmayan sayfalar yerel OCR'dan geçer. */
export async function belgeCoz(isci: Isci, yol: string): Promise<BelgeIcerigi> {
  const klasor = await mkdtemp(join(tmpdir(), "hr-belge-"));
  try {
    const ham = await isci.cagir<{ sayfalar: HamSayfa[] }>("belgeoku.oku", { yol, klasor }, OKUMA_SINIRI_MS);
    const sayfalar: BelgeSayfa[] = [];
    for (const s of ham.sayfalar) {
      if ("resim" in s) sayfalar.push({ ad: s.ad, tur: "METIN", en: s.en, boy: s.boy, ocr: true, kelimeler: await sayfaOku(s.resim, s.olcek) });
      else sayfalar.push(s);
    }
    return { sayfalar };
  } finally { await rm(klasor, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined); }
}

export async function sablonlar(q: Sorgulayici, hedef?: BelgeHedef | null): Promise<AdaySablon[]> {
  return (await q.query<AdaySablon>("SELECT id, ad, tanim FROM belge_okuma_sablonu WHERE aktif AND ($1::text IS NULL OR hedef = $1) ORDER BY id", [hedef ?? null])).rows.map((s) => ({ ...s, id: Number(s.id) }));
}
/** PostgreSQL metni NUL karakteri ve eşi olmayan Unicode yarımı taşıyamaz (bozuk PDF yazı tiplerinde çıkabilir). */
const jsonb = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (typeof x === "string" ? x.replaceAll("\0", "").replace(/\p{Surrogate}/gu, "\ufffd") : x));

interface Yerlesim { durum: "HAZIR" | "ELLE_BAK"; neden: string | null; sablonId: number | null; satir: number }
export function yerlestir(b: BelgeIcerigi, adaylar: readonly AdaySablon[], dosyaAdi: string): Yerlesim {
  if (!b.sayfalar.some((s) => (s.tur === "TABLO" ? s.satirlar.length : s.kelimeler.length))) return { durum: "ELLE_BAK", neden: "Belgede okunabilir yazı bulunamadı", sablonId: null, satir: 0 };
  const s = sablonSec(b, adaylar, dosyaAdi);
  return "neden" in s ? { durum: "ELLE_BAK", neden: s.neden, sablonId: null, satir: 0 } : { durum: "HAZIR", neden: null, sablonId: s.sablon.id, satir: s.sonuc.satirlar.length };
}

export interface GelenDosya { dosyaAdi: string; icerik: Buffer; kaynakId: number | null; firmaId: number | null; yukleyenId: number | null; hedef?: BelgeHedef | null }
/** Belgeyi okuyup kaydeder. Aynı kaynaktan aynı içerik ikinci kez gelirse kaydedilmez (null); önceki okuma başarısızsa yeniden okunur. */
export async function gelenEkle(db: Havuz, isci: Isci, d: GelenDosya): Promise<{ id: number; durum: string } | null> {
  const sha = createHash("sha256").update(d.icerik).digest("hex"), uzanti = extname(d.dosyaAdi).slice(1).toLowerCase();
  if (d.kaynakId !== null && (await db.query("SELECT 1 FROM belge_gelen WHERE kaynak_id = $1 AND sha256 = $2 AND durum <> 'OKUNAMADI'", [d.kaynakId, sha])).rowCount) return null;
  let okuma: BelgeIcerigi | null = null, y: { durum: string; neden: string | null; sablonId: number | null; satir: number };
  const klasor = await mkdtemp(join(tmpdir(), "hr-belge-"));
  try {
    const yol = join(klasor, `${randomUUID()}.${uzanti}`);
    await writeFile(yol, d.icerik, { mode: 0o600 });
    okuma = await belgeCoz(isci, yol);
    y = yerlestir(okuma, await sablonlar(db, d.hedef), d.dosyaAdi);
  } catch (e) { y = { durum: "OKUNAMADI", neden: hataMetni(e, null).slice(0, 500), sablonId: null, satir: 0 }; }
  finally { await rm(klasor, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined); }
  const r = await db.query<{ id: number }>(
    `INSERT INTO belge_gelen (kaynak_id, firma_id, yukleyen_id, dosya_adi, uzanti, boyut, sha256, icerik, okuma, ocr, durum, neden, sablon_id, satir_sayisi)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (kaynak_id, sha256) WHERE kaynak_id IS NOT NULL DO UPDATE SET
       dosya_adi = excluded.dosya_adi, icerik = excluded.icerik, okuma = excluded.okuma, ocr = excluded.ocr, durum = excluded.durum, neden = excluded.neden,
       sablon_id = excluded.sablon_id, satir_sayisi = excluded.satir_sayisi, bekleme_basi = now() WHERE belge_gelen.durum = 'OKUNAMADI' RETURNING id`,
    [d.kaynakId, d.firmaId, d.yukleyenId, d.dosyaAdi, uzanti, d.icerik.length, sha, d.icerik, okuma ? jsonb(okuma) : null,
      okuma?.sayfalar.some((s) => s.tur === "METIN" && s.ocr) ?? false, y.durum, y.neden, y.sablonId, y.satir]);
  return r.rows[0] ? { id: Number(r.rows[0].id), durum: y.durum } : null;
}

/** Şablon eklenince ya da değişince "elle bak" bekleyen belgeler yeniden denenir. Eşleşen belge sayısı döner. */
export async function bekleyenleriDene(db: Havuz): Promise<number> {
  const adaylar = await sablonlar(db);
  const l = (await db.query("SELECT id FROM belge_gelen WHERE durum = 'ELLE_BAK' AND okuma IS NOT NULL ORDER BY id DESC")).rows;
  let n = 0;
  for (const { id } of l) {
    const b = (await db.query<{ dosya_adi: string; okuma: BelgeIcerigi }>("SELECT dosya_adi, okuma FROM belge_gelen WHERE id = $1 AND durum = 'ELLE_BAK'", [id])).rows[0];
    if (!b) continue;
    const y = yerlestir(b.okuma, adaylar, b.dosya_adi);
    n += y.durum === "HAZIR" ? 1 : 0;
    await db.query("UPDATE belge_gelen SET durum = $2, neden = $3, sablon_id = $4, satir_sayisi = $5 WHERE id = $1 AND durum = 'ELLE_BAK'", [id, y.durum, y.neden, y.sablonId, y.satir]);
  }
  return n;
}

/** Dosya adına yazılmış TC, IBAN ya da kart numarası; TC göremeyen kullanıcıya ve akış kayıtlarına verilmez. */
export const adiGizle = (ad: string): string => ad.replace(/\d(?:[ ._-]?\d){8,}/g, "…");
/** Günde bir de motor çağırır: ekran açılmasa da süresi dolan içerik silinir. */
export async function belgeTemizle(db: Havuz): Promise<void> {
  await db.query("UPDATE belge_gelen SET icerik = NULL, okuma = NULL WHERE durum IN ('TAMAM','YOKSAYILDI') AND islem_zaman < now() - $1 * interval '1 day' AND (icerik IS NOT NULL OR okuma IS NOT NULL)", [SAKLAMA_GUN]);
  await islem(db, async (q) => {
    const l = (await q.query<{ id: string; eski: string }>(`WITH e AS (SELECT id, durum FROM belge_gelen WHERE durum IN ('HAZIR','ELLE_BAK','OKUNAMADI') AND bekleme_basi < now() - $1 * interval '1 day' FOR UPDATE SKIP LOCKED)
      UPDATE belge_gelen g SET icerik = NULL, okuma = NULL, durum = 'YOKSAYILDI', neden = NULL, sonuc = $2, islem_kullanici = NULL, islem_zaman = now() FROM e WHERE g.id = e.id RETURNING g.id, e.durum AS eski`,
    [BEKLEME_GUN, `${BEKLEME_GUN} gün onaylanmadı; dosyası silindi`])).rows;
    for (const x of l) await denetimYaz(q, { kullanici: "sistem", tablo: "belge_gelen", kayitId: Number(x.id), islem: "GÜNCELLE", olay: "BELGE_SURESI_DOLDU", yeni: { oncekiDurum: x.eski, gun: BEKLEME_GUN } });
  });
}

/** `okundu` boş dosyaları okur. Klasörün dosya listesi önceden `tara` / `nasTara` ile güncellenmiş olmalıdır. Kaynağın son durum yazısını döndürür. */
export async function klasorBelgeleriOku(db: Havuz, isci: Isci, kaynakId: number, klasorAdi: string, dosyaOku?: (ad: string) => Promise<Buffer>): Promise<string> {
  await belgeTemizle(db);
  const klasor = dosyaOku ? null : await gercekKlasor(klasorAdi);
  const firmaId = (await db.query("SELECT firma_id FROM veri_kaynagi WHERE id = $1", [kaynakId])).rows[0]?.firma_id ?? null;
  const bekleyen = (await db.query(
    "SELECT id, ad, boyut, degisim_ms FROM veri_kaynagi_dosya WHERE kaynak_id = $1 AND mevcut AND okundu IS NULL ORDER BY degisim_ms, id LIMIT $2", [kaynakId, TUR_AZAMI])).rows;
  let hazir = 0, elle = 0, tekrar = 0, sorunlu = 0;
  for (const d of bekleyen) {
    let not: string | null = null, sayi = 0;
    try {
      let icerik: Buffer;
      if (dosyaOku) {
        if (Number(d.boyut) > BELGE_AZAMI) throw new Error("Dosya 25 MB'tan büyük");
        icerik = await dosyaOku(d.ad as string);
      } else {
        const yol = join(klasor!, d.ad as string), s = await stat(yol);
        if (!s.isFile() || s.size !== Number(d.boyut) || Math.trunc(s.mtimeMs) !== Number(d.degisim_ms)) continue;   // okunurken değişti: sonraki turda yeni sürümüyle görünür
        if (s.size > BELGE_AZAMI) throw new Error("Dosya 25 MB'tan büyük");
        icerik = await readFile(yol);
      }
      const r = await gelenEkle(db, isci, { dosyaAdi: d.ad as string, icerik, kaynakId, firmaId: firmaId === null ? null : Number(firmaId), yukleyenId: null });
      if (!r) tekrar++;
      else { sayi = 1; if (r.durum === "HAZIR") hazir++; else if (r.durum === "ELLE_BAK") elle++; else { sorunlu++; not = "OKUNAMADI"; } }
    } catch (e) { not = `OKUNAMADI: ${hataMetni(e, null)}`; sorunlu++; }   // bozuk dosya her turda yeniden denenmez
    await db.query("UPDATE veri_kaynagi_dosya SET okundu = now(), okuma_notu = $2, rapor_sayisi = $3 WHERE id = $1", [d.id, not, sayi]);
  }
  if (hazir + elle) await db.query("UPDATE veri_kaynagi SET son_degisim = now(), son_satir = (SELECT count(*) FROM belge_gelen WHERE kaynak_id = $1) WHERE id = $1", [kaynakId]);
  if (!bekleyen.length) return "Yeni belge yok";
  return `${hazir} belge onaya hazır${elle ? `, ${elle} belge elle bakılacak` : ""}${tekrar ? `, ${tekrar} belge daha önce gelmiş` : ""}${sorunlu ? `, ${sorunlu} belge okunamadı` : ""}`;
}
