import type { Sorgulayici } from '@bordro/db-pg';
export const ONCEKI_ODEME_KALEMI='Önceden ödenen maaş (Finans)';

/** Kişiye kesin olarak eşlenmiş maaş ödemeleri; kısmi toplu ödeme oransal tahmin edilmez. */
export async function maasGerceklesen(q:Sorgulayici,firma:number,donem:string):Promise<Map<number,number>> {
  const r=await q.query<{personel_id:number;tutar:number}>(`SELECT personel_id,SUM(tutar)::bigint AS tutar FROM (
    SELECT e.personel_id,e.tutar_kurus AS tutar FROM finans_maas_esleme e JOIN finans_hareket h ON h.id=e.hareket_id
      JOIN finans_odeme o ON o.id=h.odeme_id WHERE o.firma_id=$1 AND o.donem=$2 AND o.durum<>'IPTAL'
    UNION ALL SELECT k.personel_id,k.tutar_kurus FROM maas_odeme_sutunu s JOIN maas_odeme_kalemi k ON k.sutun_id=s.id
      JOIN finans_odeme o ON o.id=s.finans_odeme_id WHERE o.firma_id=$1 AND o.donem=$2 AND o.durum='ODENDI' AND o.odenen_kurus=o.tutar_kurus
      AND NOT EXISTS(SELECT 1 FROM finans_hareket h JOIN finans_maas_esleme e ON e.hareket_id=h.id WHERE h.odeme_id=o.id)
    UNION ALL SELECT o.personel_id,o.odenen_kurus FROM finans_odeme o WHERE o.firma_id=$1 AND o.donem=$2
      AND o.personel_id IS NOT NULL AND o.tur IN ('MAAS_1','MAAS_2') AND o.durum<>'IPTAL'
      AND NOT EXISTS(SELECT 1 FROM maas_odeme_sutunu s WHERE s.finans_odeme_id=o.id)
    ) x GROUP BY personel_id`,[firma,donem]);
  return new Map(r.rows.map(x=>[Number(x.personel_id),Number(x.tutar)]));
}

export async function odemeMutabakatlari(q:Sorgulayici,firma:number,donem:string) {
  const maas=await maasGerceklesen(q,firma,donem);
  const tz=(await q.query<{personel_id:number;tutar:number}>(`SELECT personel_id,SUM(net_kurus)::bigint AS tutar FROM tazminat_bordrosu
    WHERE durum='KESINLESEN' AND cikis_tarihi >= $2::date AND cikis_tarihi < $2::date+INTERVAL '1 month'
    AND personel_id IN(SELECT id FROM personel WHERE firma_id=$1) GROUP BY personel_id`,[firma,`${donem}-01`])).rows;
  const ek=(await q.query<{personel_id:number;tutar:number}>(`SELECT a.personel_id,SUM(k.tutar_kurus)::bigint AS tutar
    FROM arabuluculuk a JOIN arabuluculuk_kalem k ON k.arabuluculuk_id=a.id
    WHERE a.firma_id=$1 AND a.bordro_donemi=$2 AND a.durum IN ('ANLAŞMA','KAPANDI') AND k.yon='KESİNTİ'
      AND k.kaynak<>'BORDRO' AND k.ad<>$3 GROUP BY a.personel_id`,[firma,donem,ONCEKI_ODEME_KALEMI])).rows;
  const odeme=(await q.query<{personel_id:number;tutar:number}>(`SELECT personel_id,SUM(odenen_kurus)::bigint AS tutar FROM finans_odeme
    WHERE firma_id=$1 AND donem=$2 AND personel_id IS NOT NULL AND tur IN ('ARABULUCULUK','TAZMINAT') AND durum<>'IPTAL'
    GROUP BY personel_id`,[firma,donem])).rows;
  return {maas,tazminat:new Map(tz.map(x=>[Number(x.personel_id),Number(x.tutar)])),mahsup:new Map(ek.map(x=>[Number(x.personel_id),Number(x.tutar)])),odeme:new Map(odeme.map(x=>[Number(x.personel_id),Number(x.tutar)]))};
}
