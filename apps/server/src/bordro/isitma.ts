/** Sunucu açılınca son 12 ayın kilitlenmemiş bordrolarını arka planda bir kez hesaplar; ilk raporu açan beklemez. Yazmaz. */
import type { Havuz } from "@bordro/db-pg";
import type { Log } from "../log.js";
import { bordroGetir } from "./servis.js";

export function hesapIsitmaBaslat(havuz: Havuz, log: Log, bekleMs = 5_000): { durdur(): void } {
  let dur = false;
  const calis = async (): Promise<void> => {
    const bas = Date.now();
    let ay = 0;
    try {
      const l = (await havuz.query<{ firma_id: number; yil: number; ay: number }>(
        `SELECT DISTINCT s.firma_id, d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
          WHERE d.puantaj_no = 1 AND d.durum = 'TASLAK' AND make_date(d.yil, d.ay, 1) > (now() - interval '13 months')
          ORDER BY d.yil DESC, d.ay DESC, s.firma_id`)).rows;
      for (const x of l) {
        if (dur) return;
        await bordroGetir(havuz, Number(x.firma_id), Number(x.yil), Number(x.ay));
        ay++;
      }
      if (ay) log("bilgi", "bordro hesapları hazırlandı", { ay, ms: Date.now() - bas });
    } catch (e) {
      if (!dur) log("uyari", "bordro hesapları önceden hazırlanamadı", { hata: (e as Error).message });
    }
  };
  const z = setTimeout(() => void calis(), bekleMs);
  z.unref();
  return { durdur() { dur = true; clearTimeout(z); } };
}
