/**
 * SGK iş göremezlik raporları: izlenen klasördeki PDF/resimler artımlı okunur (yalnız daha önce okunmamış dosya; ad+boyut+değişim zamanı aynıysa yeniden taranmaz).
 * Python işçisi (`sgkrapor.oku`) metin katmanını okur, taranmış dosyada OCR dener. Sonuç `sgk_rapor` tablosuna yazılır; izin, puantaj ve bordroya YAZILMAZ.
 * Aynı rapor (takip no + sıra no) ikinci kez gelirse çift satır olmaz. Gerçek rapor içeriği günlüğe ve denetime yazılmaz.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { Havuz } from "@bordro/db-pg";
import type { Isci } from "../cikti/isci.js";
import { hataMetni } from "./baglayici.js";
import { gercekKlasor } from "./klasor.js";

const TUR_DOSYA_BASINA_ZAMAN_ASIMI_MS = 120_000;
/** Bir turda en çok bu kadar dosya okunur (OCR yavaş olabilir); kalanı sonraki turda. */
const TUR_AZAMI = 40;

interface Rapor { tc: string; ad_soyad: string | null; takip_no: string; sira_no: number | null; tesis_kodu: string | null; brans_kodu: string | null; vaka: string | null; rapor_durumu: string | null;
  poliklinik_tarihi: string | null; ekrana_dustugu_tarih: string | null; hastane_yatis: string | null; hastane_cikis: string | null; ayakta_baslama: string | null; ayakta_bitis: string | null }
interface Okuma { durum: "METIN" | "OCR" | "OCR_YOK" | "TANINMADI"; raporlar: Rapor[]; mesaj: string | null }

export interface SgkRaporSonuc { dosya: number; yeni: number; tekrar: number; sorunlu: number; bilgi: string }

/** `okundu` boş dosyaları okur. Klasörün dosya listesi önceden `tara` / `nasTara` ile güncellenmiş olmalıdır. */
export async function sgkRaporlariOku(db: Havuz, isci: Isci, kaynakId: number, klasorAdi: string, dosyaIndir?: (ad: string) => Promise<Buffer>): Promise<SgkRaporSonuc> {
  const klasor = dosyaIndir ? null : await gercekKlasor(klasorAdi);
  const bekleyen = (await db.query(
    "SELECT id, ad, boyut, degisim_ms FROM veri_kaynagi_dosya WHERE kaynak_id = $1 AND mevcut AND okundu IS NULL ORDER BY degisim_ms, id LIMIT $2", [kaynakId, TUR_AZAMI])).rows;
  let yeni = 0, tekrar = 0, sorunlu = 0;
  for (const d of bekleyen) {
    let not: string | null = null, sayi = 0, gecici: string | null = null;
    try {
      let yol: string;
      if (dosyaIndir) {
        const icerik = await dosyaIndir(d.ad as string);
        gecici = await mkdtemp(join(tmpdir(), "hr-sgk-"));
        yol = join(gecici, `${randomUUID()}${extname(d.ad as string).toLowerCase()}`);
        await writeFile(yol, icerik, { mode: 0o600 });
      } else {
        yol = join(klasor!, d.ad as string);
        const s = await stat(yol);
        if (!s.isFile() || s.size !== Number(d.boyut) || Math.trunc(s.mtimeMs) !== Number(d.degisim_ms)) continue;   // okunurken değişti: sonraki turda yeni sürümüyle görünür
      }
      const o = await isci.cagir<Okuma>("sgkrapor.oku", { yol }, TUR_DOSYA_BASINA_ZAMAN_ASIMI_MS);
      if (o.durum === "OCR_YOK" || o.durum === "TANINMADI") { not = o.durum === "OCR_YOK" ? "OCR_YOK: " + (o.mesaj ?? "") : "TANINMADI: " + (o.mesaj ?? ""); sorunlu++; }
      for (const r of o.raporlar) {
        const e = await db.query(
          `INSERT INTO sgk_rapor (kaynak_id, dosya_ad, okuma, tc_kimlik_no, ad_soyad, takip_no, sira_no, tesis_kodu, brans_kodu, vaka, rapor_durumu,
             poliklinik_tarihi, ekrana_dustugu_tarih, hastane_yatis, hastane_cikis, ayakta_baslama, ayakta_bitis)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (takip_no, COALESCE(sira_no, 0)) DO NOTHING`,
          [kaynakId, d.ad, o.durum === "OCR" ? "OCR" : "METIN", r.tc, r.ad_soyad, r.takip_no, r.sira_no, r.tesis_kodu, r.brans_kodu, r.vaka, r.rapor_durumu,
            r.poliklinik_tarihi, r.ekrana_dustugu_tarih, r.hastane_yatis, r.hastane_cikis, r.ayakta_baslama, r.ayakta_bitis]);
        if (e.rowCount) { yeni++; sayi++; } else tekrar++;
      }
    } catch (e) { not = `OKUNAMADI: ${hataMetni(e, null)}`; sorunlu++; }   // bozuk dosya her turda yeniden denenmez; "yeniden oku" ile sıfırlanır
    finally { if (gecici) await rm(gecici, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined); }
    await db.query("UPDATE veri_kaynagi_dosya SET okundu = now(), okuma_notu = $2, rapor_sayisi = $3 WHERE id = $1", [d.id, not, sayi]);
  }
  if (yeni) await db.query("UPDATE veri_kaynagi SET son_degisim = now(), son_satir = (SELECT count(*) FROM sgk_rapor WHERE kaynak_id = $1) WHERE id = $1", [kaynakId]);
  const toplam = Number((await db.query("SELECT count(*) AS n FROM sgk_rapor WHERE kaynak_id = $1", [kaynakId])).rows[0].n);
  const bilgi = bekleyen.length
    ? `${yeni} yeni rapor okundu${tekrar ? `, ${tekrar} zaten kayıtlı` : ""}${sorunlu ? `, ${sorunlu} dosya okunamadı` : ""} · toplam ${toplam} rapor`
    : `Yeni dosya yok · toplam ${toplam} rapor`;
  return { dosya: bekleyen.length, yeni, tekrar, sorunlu, bilgi };
}
