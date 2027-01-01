import type { Sorgulayici } from '@bordro/db-pg';
import { D,hesapla,tazminatUcretBilesenleri } from '@bordro/motor';
import { kurusa,kurustan } from '@bordro/db/para';
import type { TazminatGirdi,TazminatPrimAyi } from '@bordro/db/tazminat-tipler';
import { HttpHatasi } from '../kimlik.js';
const hata=(m:string)=>new HttpHatasi(422,'gecersiz-girdi',m);
const ayKaydir=(t:string,n:number)=>{const d=new Date(`${t}-01T00:00:00Z`);d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7);};
/** Çıkış önerisi ve bağımsız bordro aynı kaynakları ve motor kuralını kullanır. */
export async function tazminatUcretHesabi(q:Sorgulayici,g:TazminatGirdi) {
  const p = (await q.query<{firma_id:number; ucret_kurus:number; ucret_sekli:'AYLIK'|'GÜNLÜK'; tahakkuk_sekli:'NET'|'BRÜT'; grup:string; engelli_derece:1|2|3|null; satis:boolean}>(
    `SELECT p.firma_id,p.ucret_kurus,p.ucret_sekli,p.tahakkuk_sekli,p.grup,p.engelli_derece,
      EXISTS(SELECT 1 FROM lokasyon_grup_uye u JOIN lokasyon_grup lg ON lg.id=u.grup_id
        JOIN lokasyon_tipi t ON t.id=lg.tip_id WHERE u.lokasyon_id=p.lokasyon_id
        AND t.kod='OPERASYON' AND lg.kod='MAGAZA_OP' AND lg.aktif=1 AND t.aktif=1) AS satis
     FROM personel p WHERE p.id=$1`,[g.personelId])).rows[0];
  if (!p) throw new HttpHatasi(404,'bulunamadi','Personel bulunamadı');
  const donem = g.cikis.cikisTarihi.slice(0,7), yil=Number(donem.slice(0,4)), ay=Number(donem.slice(5,7));
  const sonAy = ayKaydir(donem,g.hesapAyiDahil ? 0 : -1), ilkAy=ayKaydir(sonAy,-11);
  const gecmis = (await q.query<{donem:string; girdi:{puantaj?:{primGunu?:number}}; sonuc:{aylikBrut:string; kalemler?:Array<{ad:string;brut:string}>}}>(
    `SELECT make_date(d.yil,d.ay,1)::text AS donem,b.girdi,b.sonuc FROM bordro_satiri b
      JOIN bordro_donemi d ON d.id=b.donem_id JOIN sube s ON s.id=d.sube_id
      WHERE b.personel_id=$1 AND s.firma_id=$2 AND d.puantaj_no=1 AND b.sonuc IS NOT NULL
      AND make_date(d.yil,d.ay,1) BETWEEN $3::date AND $4::date
      ORDER BY d.yil,d.ay,b.id`,[g.personelId,p.firma_id,`${ilkAy}-01`,`${sonAy}-01`])).rows;
  const aylik = g.aylikBrutKurus ?? kurusa(hesapla({yil,ay,ucret:kurustan(p.ucret_kurus),ucretSekli:p.ucret_sekli,
    tahakkukSekli:p.tahakkuk_sekli,grup:p.grup,primGunu:30,engelliDerece:p.engelli_derece}).aylikBrut.toFixed(2));
  const son = gecmis.at(-1);
  const yemekKalem = son?.sonuc.kalemler?.filter(k=>['YEMEK ÜCRETİ','YEMEK BEDELİ (KART)'].includes(k.ad)) ?? [];
  const yemek = g.yemekKurus ?? kurusa(yemekKalem.reduce((t,k)=>t.plus(k.brut),D(0)).toFixed(2));
  const aylara = new Map<string,ReturnType<typeof D>>();
  for (const b of gecmis) {
    const a=b.donem.slice(0,7);
    const prim=(b.sonuc.kalemler??[]).filter(k=>k.ad==='TEŞVİK PRİMİ').reduce((t,k)=>t.plus(k.brut),D(0));
    aylara.set(a,(aylara.get(a)??D(0)).plus(prim));
  }
  const duzeltmeler = new Map((g.primAylar??[]).map(a=>[a.donem,a]));
  if (duzeltmeler.size !== (g.primAylar??[]).length) throw hata('Aynı teşvik ayı iki kez gönderilemez');
  const primAylar:TazminatPrimAyi[]=[];
  for(let i=0;i<12;i++) {
    const a=ayKaydir(ilkAy,i), kaynak=kurusa((aylara.get(a)??D(0)).toFixed(2)), elle=duzeltmeler.get(a);
    primAylar.push({donem:a,kaynakBrutKurus:kaynak,brutKurus:elle?.brutKurus??kaynak,dahil:elle?.dahil??(p.satis&&kaynak>100000)});
    duzeltmeler.delete(a);
  }
  if (duzeltmeler.size) throw hata('Teşvik ayları seçilen 12 aylık aralıkta olmalı');
  const u=tazminatUcretBilesenleri(kurustan(aylik),kurustan(yemek),primAylar.map(a=>({brut:kurustan(a.brutKurus),dahil:a.dahil})),p.satis);
  return {p,donem,yil,ay,u,aylik,yemek,primAylar,son,yemekKalem};
}
