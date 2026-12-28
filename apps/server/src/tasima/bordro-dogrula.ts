/**
 * Taşıma sonrası bordro doğrulaması: kaynaktan taşınan KAYITLI bordro sonuçları (bordro_satiri.sonuc) ile sunucu motorunun aynı girdilerle
 * yeniden hesabı ay ay karşılaştırılır. Kişi adı / TC / firma adı ya da tek kişiye ait tutar ÇIKTIYA KONMAZ: yalnız sayılar, alan adları ve fark büyüklüğü.
 *
 * Yöntem: her firma-ay için, aynı işlemde bir SAVEPOINT açılır; o ayın dönemleri geçici olarak TASLAK yapılır (kilitli ay `bordroGetir`de kayıtlı
 * değerleri döndürür, yeniden hesaplatmak için taslak gerekir), `bordroGetir` kayıtlı puantaj girdisiyle satırları yeniden hesaplar, sonra SAVEPOINT
 * geri alınır → veritabanında hiçbir şey değişmez. Önceki ayların devir bilgisi kayıtlı satırlardan okunur (her ay kendi başına sınanır).
 */
import { maliyetiTazele } from "@bordro/db/bordro-saf";
import type { Sorgulayici } from "@bordro/db-pg";
import { bordroGetir } from "../bordro/servis.js";

export interface AlanFarki { alan: string; adet: number; enAzKurus: number; enCokKurus: number }
export interface DonemKarsilastirma {
  donem: string;                // "2026-03" (firma kimliği YAZILMAZ; aynı ay birden çok firmada toplanır)
  firmaSayisi: number;
  satir: number;                // kaynaktaki kayıtlı satır
  esit: number;                 // kuruşu kuruşuna aynı
  farkli: number;               // en az bir alanı farklı
  hesaplanamayan: number;       // sunucu motoru sonuç üretemedi (hata)
  eksik: number;                // kayıtlı satır var ama yeniden hesapta yok
  enCokFarkKurus: number;
  /** Kayıtlı sonuç ↔ sunucu farklı VE masaüstü motorunun bugünkü hesabı sunucuyla AYNI → kayıtlı değer bayat (kart/motor sonradan değişmiş); sunucu hatası değil. Yalnız masaüstü hesabı verildiyse doludur. */
  bayatKayit: number;
  /** Masaüstü motorunun bugünkü hesabı ile sunucu hesabı farklı → GERÇEK sunucu farkı (incelenmeli). */
  sunucuFarki: number;
  kilitliSatir: number;         // kaynakta KİLİTLİ ayın satırları (kayıtlı sonuç resmî sonuçtur)
  kilitliFarkli: number;        // bunlardan farklı olanlar
  /** Farklı satırların en büyük alan farkına göre dağılımı (yalnız sayı): tam 1 kuruş / 2–100 kuruş / 1–100 TL / 100 TL üstü */
  dagilim: { kurus1: number; kurus2_100: number; tl1_100: number; tl100Ustu: number };
  alanlar: AlanFarki[];
}

type Dugum = unknown;
/** Sayısal yaprakları "yol" → sayı olarak düzleştirir (metin olarak saklanan ondalıklar dahil). */
export function duzlestir(v: Dugum, yol: string, cikti: Map<string, number>, derinlik = 0): void {
  if (derinlik > 6 || v === null || v === undefined) return;
  if (typeof v === "number") { if (Number.isFinite(v)) cikti.set(yol, v); return; }
  if (typeof v === "string") { if (/^-?\d+(\.\d+)?$/.test(v)) cikti.set(yol, Number(v)); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => duzlestir(x, `${yol}[${i}]`, cikti, derinlik + 1)); return; }
  if (typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) duzlestir(x, yol ? `${yol}.${k}` : k, cikti, derinlik + 1);
}
/** Alan adı: dizin numaraları atılır (ör. "kalemler[3].brut" → "kalemler[].brut"); kişiye özgü anahtar (ödeme adı) olabilecek yollar yine sayıdır, metin içermez. */
export const alanAdi = (yol: string): string => yol.replace(/\[\d+\]/g, "[]").slice(0, 60);

/** Masaüstü motorunun bugünkü hesabı: anahtar → düzleştirilmiş sonuç (bulunamazsa null). */
export type MasaustuHesabi = (firmaId: number, yil: number, ay: number) => Map<string, Map<string, number>> | null;

export async function bordroKarsilastir(q: Sorgulayici, masaustu?: MasaustuHesabi): Promise<DonemKarsilastirma[]> {
  const aylar = (await q.query<{ firma_id: number; yil: number; ay: number }>(
    `SELECT DISTINCT s.firma_id, d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE d.puantaj_no = 1 ORDER BY d.yil, d.ay, s.firma_id`)).rows;
  const sonuc = new Map<string, DonemKarsilastirma & { _alan: Map<string, AlanFarki> }>();
  for (const { firma_id: firmaId, yil, ay } of aylar) {
    const anahtar = `${yil}-${String(ay).padStart(2, "0")}`;
    const d = sonuc.get(anahtar) ?? { donem: anahtar, firmaSayisi: 0, satir: 0, esit: 0, farkli: 0, hesaplanamayan: 0, eksik: 0, enCokFarkKurus: 0, bayatKayit: 0, sunucuFarki: 0, kilitliSatir: 0, kilitliFarkli: 0, dagilim: { kurus1: 0, kurus2_100: 0, tl1_100: 0, tl100Ustu: 0 }, alanlar: [], _alan: new Map() };
    sonuc.set(anahtar, d); d.firmaSayisi++;
    const kayitli = (await q.query<{ personel_id: number; istihdam_id: number | null; kilitli: boolean; sonuc: Record<string, unknown> }>(
      `SELECT b.personel_id, b.istihdam_id, (d.durum = 'KİLİTLİ') AS kilitli, b.sonuc FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
        WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [firmaId, yil, ay])).rows;
    d.satir += kayitli.length;
    d.kilitliSatir += kayitli.filter((k) => k.kilitli).length;
    if (!kayitli.length) continue;
    await q.query("SAVEPOINT bordro_dogrula");
    try {
      await q.query(`UPDATE bordro_donemi d SET durum = 'TASLAK' FROM sube s WHERE s.id = d.sube_id AND s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [firmaId, yil, ay]);
      const yeni = await bordroGetir(q, firmaId, yil, ay);
      const yeniSatir = new Map(yeni.satirlar.map((s) => [s.anahtar, s]));
      const bHesap = masaustu ? masaustu(firmaId, yil, ay) : null;
      for (const k of kayitli) {
        const anahtarSatir = k.istihdam_id == null ? String(k.personel_id) : `${k.personel_id}-${k.istihdam_id}`;
        const y = yeniSatir.get(anahtarSatir);
        if (!y) { d.eksik++; continue; }
        if (!y.sonuc || y.hata) { d.hesaplanamayan++; continue; }
        const a = new Map<string, number>(), b = new Map<string, number>();
        duzlestir(maliyetiTazele(k.sonuc), "", a); duzlestir(y.sonuc, "", b);
        const bh = bHesap?.get(anahtarSatir);
        const bFark = bh ? [...bh].some(([yol, v]) => Math.round(Math.abs(v - (b.get(yol) ?? 0)) * 100) >= 1) : false;
        if (bFark) d.sunucuFarki++;
        let farkVar = false, satirMax = 0;
        for (const [yol, av] of a) {
          const bv = b.get(yol);
          const fark = bv === undefined ? Math.abs(av) : Math.abs(av - bv);
          const kurus = Math.round(fark * 100);
          if (kurus < 1) continue;
          farkVar = true; satirMax = Math.max(satirMax, kurus);
          const ad = alanAdi(yol);
          const f = d._alan.get(ad) ?? { alan: ad, adet: 0, enAzKurus: Number.POSITIVE_INFINITY, enCokKurus: 0 };
          f.adet++; f.enAzKurus = Math.min(f.enAzKurus, kurus); f.enCokKurus = Math.max(f.enCokKurus, kurus);
          d._alan.set(ad, f); d.enCokFarkKurus = Math.max(d.enCokFarkKurus, kurus);
        }
        if (farkVar) {
          d.farkli++; if (k.kilitli) d.kilitliFarkli++;
          if (bh && !bFark) d.bayatKayit++;
          if (satirMax === 1) d.dagilim.kurus1++; else if (satirMax <= 100) d.dagilim.kurus2_100++; else if (satirMax <= 10_000) d.dagilim.tl1_100++; else d.dagilim.tl100Ustu++;
        } else d.esit++;
      }
    } finally {
      await q.query("ROLLBACK TO SAVEPOINT bordro_dogrula");
      await q.query("RELEASE SAVEPOINT bordro_dogrula");
    }
  }
  return [...sonuc.values()].map(({ _alan, ...d }) => ({ ...d, alanlar: [..._alan.values()].sort((x, y) => y.adet - x.adet).slice(0, 12) }));
}
