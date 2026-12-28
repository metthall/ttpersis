/**
 * İcra (haciz) ve nafaka dosyaları (şema v8, `icra_dosyasi`).
 *
 * Bordroda personelin o ay geçerli (aktif, başlangıç ≤ ay ≤ bitiş) dosyaları için HACİZ KESİNTİSİ ve
 * NAFAKA KESİNTİSİ motorun `icraKesintileri` kuralıyla otomatik hesaplanır (İİK 83; ayrıntı motor icra.ts).
 * Kalan borç = toplam borç − bu aydan önceki kayıtlı bordro satırlarında o dosyadan kesilenler
 * (`bordro_satiri.girdi.icra[<dosya id>]`, kuruş).
 */
import type { IcraDosyasi } from "@bordro/motor";
import type { Kayit } from "./kayitlar.js";
import { kurustan } from "./para.js";
import type { Veritabani } from "./veritabani.js";

export const HACIZ_KESINTISI = "HACİZ KESİNTİSİ";
export const NAFAKA_KESINTISI = "NAFAKA KESİNTİSİ";

interface IcraSatiri {
  id: number;
  tur: "HACİZ" | "NAFAKA";
  sira: number;
  toplam_borc_kurus: number | null;
  oran: string;
  aylik_tutar_kurus: number | null;
}

const iki = (n: number) => String(n).padStart(2, "0");

/** Personelin o ay için geçerli dosyaları ve kalan borçları (motor girdisi). */
export function aylikIcraDosyalari(vt: Veritabani, personelId: number, yil: number, ay: number): IcraDosyasi[] {
  const donem = `${yil}-${iki(ay)}`;
  const dosyalar = vt.tum<IcraSatiri>(
    `SELECT id, tur, sira, toplam_borc_kurus, oran, aylik_tutar_kurus FROM icra_dosyasi
     WHERE personel_id = :p AND aktif = 1 AND baslangic <= :d AND (bitis IS NULL OR bitis >= :d) ORDER BY sira, id`,
    { p: personelId, d: donem });
  return dosyalar.map((d) => {
    let kalan: number | null = null;
    if (d.toplam_borc_kurus != null) {
      const kesilen = vt.tek<{ t: number | null }>(
        `SELECT SUM(j.value) AS t
         FROM bordro_satiri b JOIN bordro_donemi dn ON dn.id = b.donem_id, json_each(b.girdi, '$.icra') j
         WHERE b.personel_id = :p AND dn.yil * 100 + dn.ay < :ya AND j.key = :k`,
        { k: String(d.id), p: personelId, ya: yil * 100 + ay })?.t ?? 0;
      kalan = Math.max(0, d.toplam_borc_kurus - kesilen);
    }
    return {
      anahtar: String(d.id), tur: d.tur, sira: d.sira, oran: d.oran,
      aylikTutar: d.aylik_tutar_kurus == null ? null : kurustan(d.aylik_tutar_kurus),
      kalan: kalan == null ? null : kurustan(kalan),
    };
  });
}

/** Kayıt öncesi kontrol (ana süreç kayit:* kanalları). */
export function icraDosyasiKontrol(vt: Veritabani, kayit: Kayit | null, id?: number): void {
  if (!kayit) return;
  const eski = id ? vt.tek<Kayit>("SELECT * FROM icra_dosyasi WHERE id = :id", { id }) : undefined;
  if (id && !eski) throw new Error("Kayıt bulunamadı");
  const y = { ...(eski ?? {}), ...kayit };
  if (!vt.tek("SELECT 1 FROM personel WHERE id = :p", { p: Number(y.personel_id) })) throw new Error("Personel bulunamadı");
  if (eski && Number(eski.personel_id) !== Number(y.personel_id)) throw new Error("Dosyanın personeli değiştirilemez");
  const oran = Number(y.oran ?? "0.25");
  if (!(oran > 0 && oran <= 1)) throw new Error("Kesinti oranı 0 ile 1 arasında olmalı (ör. 0,25 = 1/4)");
  if (y.tur === "NAFAKA" && !(Number(y.aylik_tutar_kurus) > 0)) throw new Error("Nafaka dosyasında aylık tutar gerekli");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(y.baslangic ?? ""))) throw new Error("Başlangıç ayı geçersiz (YYYY-AA)");
  if (y.bitis != null && y.bitis !== "" && String(y.bitis) < String(y.baslangic)) throw new Error("Bitiş ayı başlangıçtan önce olamaz");
  for (const [alan, ad] of [["teblig_tarihi", "Tebliğ tarihi"], ["cevap_son_tarihi", "Cevap son tarihi"], ["cevap_tarihi", "Cevap tarihi"]] as const) {
    const v = y[alan];
    if (v != null && v !== "" && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(v))) {
      throw new Error(`${ad} geçersiz (YYYY-AA-GG)`);
    }
  }
}
