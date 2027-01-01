import type { Sorgulayici } from '@bordro/db-pg';
import type { BordroSatiri } from '@bordro/db/tipler';
import { tazminatSonucu } from '@bordro/db/bordro-saf';
import { HttpHatasi } from '../kimlik.js';

/** Kimlik bilgisi içermez; kesin bordronun dayandığı ücret ve vergi hesabı. */
export function tazminatKaynakImzasi(s: Pick<BordroSatiri,'devirMatrah'|'sonuc'> | undefined):string {
  return JSON.stringify({devir:s?.devirMatrah??null,net:s?.sonuc?.netOdenecek??null,gv:s?.sonuc?.gvMatrahi??null,
    istisna:s?.sonuc?.asgariIstisna??null,ihbar:tazminatSonucu(s?.sonuc)});
}

export async function kesinTazminatImzalari(q:Sorgulayici,firma:number,yil:number,ay:number) {
  return new Map((await q.query<{personel_id:number;imza:string;cikis:string;arsivli:boolean}>(`SELECT t.personel_id,t.hesap->>'kaynakImzasi' AS imza,t.cikis_tarihi::text AS cikis,
    EXISTS(SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id=t.personel_id AND g.isten_cikis=t.cikis_tarihi) AS arsivli
    FROM tazminat_bordrosu t JOIN personel p ON p.id=t.personel_id WHERE p.firma_id=$1 AND t.durum='KESINLESEN'
    AND t.cikis_tarihi >= make_date($2,$3,1) AND t.cikis_tarihi < make_date($2,$3,1)+INTERVAL '1 month'`,[firma,yil,ay])).rows.map(x=>[Number(x.personel_id),{imza:x.imza,cikis:x.cikis,arsivli:x.arsivli}]));
}

export function kesinTazminatKaynakKontrol(imzalar:ReadonlyMap<number,{imza:string;cikis:string;arsivli:boolean}>,s:BordroSatiri) {
  const kayit=imzalar.get(s.personelId);
  const ilgili=kayit&&(kayit.arsivli?s.istenCikis===kayit.cikis:s.istihdamId===null);
  if(ilgili&&kayit.imza&&kayit.imza!==tazminatKaynakImzasi(s)) throw new HttpHatasi(409,'tazminat-kaynak-degisti','Kesinleşen tazminatın ücret veya vergi kaynağı değişti. Önce Tazminat bölümünde kaydı Taslağa alın, ücret bordrosunu düzenleyin ve yeniden kesinleştirin.');
}
