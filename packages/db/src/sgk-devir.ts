import type { BordroSonuc } from "@bordro/motor";
import { kurusa } from "./para.js";
import type { SgkBakiye, SgkDevirOzeti } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

/** Eşzamanlı işyerlerinin SGK bakiyeleri ayrıdır. Kişi kartı olmayan eski kayıtlarda personel kartı esas alınır. */
export const sgkAnahtari = (kisiId: number | null, personelId: number, subeId: number) =>
  kisiId == null ? `p:${personelId}` : `k:${kisiId}:${subeId}`;

/** Son iki ayın bakiyeleri birbirine eklenmez. En son bordro zaten önceki tüketimi içerir. */
export function sgkAcilislari(vt: Veritabani, firma: number, yil: number, ay: number) {
  const acilislar = new Map<string, { gelen: SgkBakiye[]; taslak: boolean }>();
  if (vt.surum < 33) return acilislar;
  const donem = yil * 12 + ay;
  const satirlar = vt.tum<{
    personel_id: number; sube_id: number; kisi_id: number | null; sgk_devir: string | null; durum: string;
  }>(`SELECT b.personel_id, p.sube_id, p.kisi_id, b.sgk_devir, d.durum
     FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
     JOIN bordro_satiri b ON b.donem_id = d.id JOIN personel p ON p.id = b.personel_id
     WHERE s.firma_id = :firma AND d.puantaj_no = 1 AND d.yil * 12 + d.ay BETWEEN :donem - 2 AND :donem - 1
     ORDER BY d.yil DESC, d.ay DESC, json_extract(b.sgk_devir, '$.sonSatir') DESC,
       p.ise_giris DESC, b.istihdam_id IS NULL DESC, b.id DESC`, { firma, donem });
  for (const s of satirlar) {
    const key = sgkAnahtari(s.kisi_id, s.personel_id, s.sube_id);
    if (acilislar.has(key)) continue;
    const ozet = s.sgk_devir ? JSON.parse(s.sgk_devir) as SgkDevirOzeti : null;
    const gelen = (ozet?.kalan ?? []).filter(k => k.yil * 12 + k.ay >= donem - 2);
    acilislar.set(key, { gelen, taslak: s.durum === "TASLAK" });
  }
  return acilislar;
}

const toplam = (liste: SgkBakiye[]) => liste.reduce((t, k) => t + k.kurus, 0);

export function sgkOzeti(gelen: SgkBakiye[], sonuc: BordroSonuc, ilkSatir: boolean, sonSatir: boolean): SgkDevirOzeti {
  const kalan = sonuc.sgkDevirKalan.map(k => ({ yil: k.yil, ay: k.ay, kurus: kurusa(k.tutar) }));
  const yeniKurus = kurusa(sonuc.sgkDevirYeni);
  const kullanilanKurus = kurusa(sonuc.sgkDevirKullanilan);
  const suresiDolanKurus = toplam(gelen) + yeniKurus - kullanilanKurus - toplam(kalan);
  return { gelen, kullanilanKurus, yeniKurus, suresiDolanKurus, kalan, ilkSatir, sonSatir };
}
