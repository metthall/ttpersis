/** Bağımsız tazminat bordrosu; personel kartına çıkış yazmaz. */
import { islem, type Havuz, type Sorgulayici } from '@bordro/db-pg';
import { D, gelirVergisiDokumu, parametre } from '@bordro/motor';
import { kurusa, kurustan } from '@bordro/db/para';
import type { TazminatBordrosu, TazminatGirdi, TazminatHesabi } from '@bordro/db/tazminat-tipler';
import { denetimYaz } from '../denetim.js';
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from '../kimlik.js';
import { cikisOnizle } from './cikis.js';
import { tazminatUcretHesabi } from './tazminat-ucret.js';
import { bordroGetir, puantajYaz } from './servis.js';
import { tazminatSonucu } from '@bordro/db/bordro-saf';
import { tazminatKaynakImzasi } from './tazminat-kaynak.js';

const hata = (m: string) => new HttpHatasi(422,'gecersiz-girdi',m);
export async function tazminatPersonelYetki(q: Sorgulayici, k: Kimlik, pid: number): Promise<number> {
  const p = (await q.query<{firma_id:number}>('SELECT firma_id FROM personel WHERE id=$1',[pid])).rows[0];
  if (!p || !firmaErisimi(k,Number(p.firma_id))) throw new HttpHatasi(404,'bulunamadi','Personel bulunamadı');
  return Number(p.firma_id);
}

export async function tazminatHesapla(q: Sorgulayici, g: TazminatGirdi): Promise<TazminatHesabi> {
  const {p,donem,yil,ay,u,aylik,yemek,primAylar,son,yemekKalem}=await tazminatUcretHesabi(q,g);
  const cikis=await cikisOnizle(q,g.personelId,{...g.cikis,giydirilmisBrutKurus:kurusa(u.giydirilmis.toFixed(2)),izinGun:'0',ihbarBordroyaYaz:false},true);
  // Aynı puantaj üzerinde, çalışma gününü değiştirmeden ihbarın marjinal vergisi motorla hesaplanır.
  const bd=await bordroGetir(q,p.firma_id,yil,ay,g.personelId,{
    personelId:g.personelId,cikisTarihi:g.cikis.cikisTarihi,cikisNedeni:g.cikis.cikisKodu,yalnizTazminat:true,
    kayit:{ihbar_kurus:cikis.ihbar?kurusa(cikis.ihbar.brut):0,izin_kurus:0,izin_tanimi:null,ihbar_bordroya_yaz:false},puantaj:x=>x,
  });
  const satir=bd.satirlar.find(s=>s.personelId===g.personelId&&s.istenCikis===g.cikis.cikisTarihi)??bd.satirlar.find(s=>s.personelId===g.personelId&&s.istihdamId===null), sonuc=satir?.sonuc;
  const tz=tazminatSonucu(sonuc);
  const uyarilar=[...cikis.uyarilar];
  if(g.yemekKurus==null&&!yemekKalem.length) uyarilar.push('Bordroda yemek brütü bulunamadı. Aylık yemek tutarını kontrol edip girin.');
  if(!p.satis) uyarilar.push('Satış operasyon grubunda olmadığı için teşvik ortalaması eklenmedi.');
  if(cikis.ihbar && !tz) uyarilar.push('İhbar vergisi için hesaplanabilir ücret bordrosu bulunamadı; bu kayıt kesinleştirilemez.');
  if(cikis.ihbar) cikis.ihbar.vergi=tz?{gelirVergisi:tz.odenecekGv,damga:tz.damga,net:tz.net}:null;
  const devir=satir?.devirMatrah??'0', ucretMatrahi=String(sonuc?.gvMatrahi??'0');
  return {kaynakImzasi:tazminatKaynakImzasi(satir),cikis,aylikBrutKurus:aylik,yemekKurus:yemek,yemekKaynagi:g.yemekKurus!=null?'Elle girildi':son?`${son.donem.slice(0,7)} bordrosu yemek brütü`:'Kaynak yok',
    satisOperasyonu:p.satis,primAylar,primOrtalamasiKurus:kurusa(u.ortalama.toFixed(2)),dahilAySayisi:u.aySayisi,giydirilmisBrutKurus:kurusa(u.giydirilmis.toFixed(2)),
    netKurus:kurusa(D(cikis.kidem?.net??0).plus(tz?.net??0).toFixed(2)),
    vergi:{devir,ucretMatrahi,ihbarMatrahi:tz?.gvMatrahi??'0',hesaplananGv:tz?.gelirVergisi??'0',istisna:tz?.asgariIstisna??'0',odenecekGv:tz?.odenecekGv??'0',damga:tz?.damga??'0',
      dilimler:gelirVergisiDokumu(D(devir).plus(ucretMatrahi),tz?.gvMatrahi??0,parametre(yil,ay).gvDilimleri)},uyarilar};
}

const SECIM=`SELECT b.id,b.personel_id AS "personelId",p.firma_id AS "firmaId",f.kod AS "firmaKod",
  p.ad||' '||p.soyad AS "personelAd",coalesce(p.sicil_no,'') AS sicil,s.ad AS sube,
  b.cikis_tarihi::text AS "cikisTarihi",b.durum,b.surum,b.girdi,b.hesap
  FROM tazminat_bordrosu b JOIN personel p ON p.id=b.personel_id JOIN firma f ON f.id=p.firma_id JOIN sube s ON s.id=p.sube_id`;
export async function tazminatListe(q:Sorgulayici,k:Kimlik,firmaId:number|null,donem:string):Promise<TazminatBordrosu[]> {
  if(firmaId!==null&&!firmaErisimi(k,firmaId)) throw new HttpHatasi(403,'firma-izni-yok','Bu firmaya erişim izniniz yok');
  return (await q.query<TazminatBordrosu>(`${SECIM} WHERE ($1::bigint IS NULL OR p.firma_id=$1)
    AND ($2::bigint[] IS NULL OR p.firma_id=ANY($2)) AND b.cikis_tarihi >= $3::date
    AND b.cikis_tarihi < $3::date + INTERVAL '1 month' ORDER BY f.kod,b.cikis_tarihi,b.id`,[firmaId,firmaSuzgeci(k),`${donem}-01`])).rows;
}
export async function tazminatGetir(q:Sorgulayici,k:Kimlik,id:number):Promise<TazminatBordrosu> {
  const b=(await q.query<TazminatBordrosu>(`${SECIM} WHERE b.id=$1`,[id])).rows[0];
  if(!b||!firmaErisimi(k,b.firmaId)) throw new HttpHatasi(404,'bulunamadi','Tazminat bordrosu bulunamadı');
  return b;
}

async function ayKontrol(q:Sorgulayici,firma:number,donem:string,pid:number) {
  const [y,a]=donem.split('-').map(Number);
  await q.query('SELECT pg_advisory_xact_lock($1,$2)',[firma,y!*12+a!]);
  const r=await q.query<{durum:string}>(`SELECT d.durum FROM bordro_donemi d JOIN sube s ON s.id=d.sube_id
    WHERE s.firma_id=$1 AND d.yil=$2 AND d.ay=$3 FOR UPDATE OF d`,[firma,y,a]);
  const kisi=(await q.query(`SELECT 1 FROM bordro_kisi_kilidi WHERE yil=$1 AND ay=$2 AND personel_id=$3`,[y,a,pid])).rowCount;
  if(r.rows.some(d=>d.durum==='KİLİTLİ')||kisi) throw new HttpHatasi(409,'ay-kilitli','İlgili ücret bordrosunun kilidini açmadan tazminat değiştirilemez');
}

async function bagKontrol(q:Sorgulayici,pid:number,donem:string) {
  if((await q.query(`SELECT 1 FROM arabuluculuk a JOIN arabuluculuk_kalem k ON k.arabuluculuk_id=a.id
    WHERE a.personel_id=$1 AND a.bordro_donemi=$2 AND a.durum IN ('ANLAŞMA','KAPANDI')
    AND k.yon='HAKEDİŞ' AND k.tur IN ('KIDEM','IHBAR') AND k.tutar_kurus>0`,[pid,donem])).rowCount)
    throw new HttpHatasi(409,'arabulucu-bagli','Önce bağlı arabulucu anlaşmasını yeniden düzenlemeye açın; sonra tazminatı taslağa alın');
  if((await q.query(`SELECT 1 FROM finans_odeme WHERE personel_id=$1 AND donem=$2 AND tur IN ('TAZMINAT','ARABULUCULUK') AND odenen_kurus>0`,[pid,donem])).rowCount)
    throw new HttpHatasi(409,'odeme-var','Tazminat ödemesi var; ödeme kaydı düzeltilmeden tahakkuk değiştirilemez');
}

async function bordroYenile(q:Sorgulayici,k:Kimlik,ip:string|null,firma:number,pid:number,donem:string) {
  const [y,a]=donem.split('-').map(Number) as [number,number];
  const b=await bordroGetir(q,firma,y,a,pid);
  const kayitlar=b.satirlar.filter(s=>s.personelId===pid&&s.kayitli).map(s=>({personelId:pid,istihdamId:s.istihdamId,puantaj:s.puantaj}));
  if(kayitlar.length) await puantajYaz(q,k.kullaniciAdi,ip,firma,y,a,kayitlar,false);
}

async function odemePlanlariniKaldir(q:Sorgulayici,k:Kimlik,ip:string|null,pid:number,donem:string) {
  const planlar=(await q.query<{id:number;durum:string}>(`SELECT id,durum FROM finans_odeme WHERE personel_id=$1 AND donem=$2 AND tur='TAZMINAT' AND odenen_kurus=0 AND durum<>'IPTAL' FOR UPDATE`,[pid,donem])).rows;
  for(const p of planlar) {
    await q.query(`UPDATE finans_odeme SET durum='IPTAL',aciklama=$2,guncelleme=now() WHERE id=$1`,[p.id,"Otomatik iptal: Tazminat Bordrosu'nda ödenecek tutar kalmadı"]);
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'finans_odeme',kayitId:p.id,islem:'GÜNCELLE',eski:{durum:p.durum},yeni:{durum:'IPTAL'},ip});
  }
}

export function tazminatKaydet(db:Havuz,k:Kimlik,ip:string|null,g:TazminatGirdi,id:number|null,surum:number|null):Promise<TazminatBordrosu> {
  return islem(db,async q=>{
    const firma=await tazminatPersonelYetki(q,k,g.personelId);
    const ilk=id?await tazminatGetir(q,k,id):null;
    const aylar=[...new Set([g.cikis.cikisTarihi.slice(0,7),...(ilk?[ilk.cikisTarihi.slice(0,7)]:[])])].sort();
    for(const d of aylar) await ayKontrol(q,firma,d,g.personelId);
    await q.query('SELECT id FROM personel WHERE id=$1 FOR UPDATE',[g.personelId]);
    if(id) await q.query('SELECT id FROM tazminat_bordrosu WHERE id=$1 FOR UPDATE',[id]);
    const eski=id?await tazminatGetir(q,k,id):null;
    if(eski&&(eski.personelId!==g.personelId||eski.surum!==surum)) throw new HttpHatasi(409,'surum-farki','Kayıt değişti; listeyi yenileyin');
    if(eski?.durum==='KESINLESEN') throw new HttpHatasi(409,'kesinlesen','Önce Taslağa al düğmesini kullanın');
    for(const d of aylar) await bagKontrol(q,g.personelId,d);
    if((await q.query(`SELECT 1 FROM tazminat_bordrosu WHERE personel_id=$1
      AND date_trunc('month',cikis_tarihi::timestamp)=date_trunc('month',$2::date::timestamp)
      AND ($3::bigint IS NULL OR id<>$3)`,[g.personelId,g.cikis.cikisTarihi,id])).rowCount) throw new HttpHatasi(409,'kayit-var','Bu kişi ve ay için tazminat bordrosu var; listeden düzenleyin');
    const h=await tazminatHesapla(q,g);
    const kayitGirdi={...g,aylikBrutKurus:h.aylikBrutKurus,yemekKurus:h.yemekKurus,primAylar:h.primAylar};
    const v=[g.personelId,g.cikis.cikisTarihi,JSON.stringify(kayitGirdi),JSON.stringify(h),kurusa(h.cikis.kidem?.brut??'0'),kurusa(h.cikis.kidem?.damga??'0'),kurusa(h.cikis.ihbar?.brut??'0'),h.netKurus];
    let yeniId:number;
    if(eski) {
      const yaz=await q.query(`UPDATE tazminat_bordrosu SET personel_id=$1,cikis_tarihi=$2,girdi=$3,hesap=$4,kidem_brut_kurus=$5,kidem_damga_kurus=$6,ihbar_kurus=$7,net_kurus=$8,surum=surum+1,guncelleme=now() WHERE id=$9 AND surum=$10`,[...v,id,surum]);
      if(!yaz.rowCount) throw new HttpHatasi(409,'surum-farki','Kayıt değişti; listeyi yenileyin');
      yeniId=eski.id;
    } else {
      if((await q.query('SELECT 1 FROM tazminat_bordrosu WHERE personel_id=$1 AND cikis_tarihi=$2',[g.personelId,g.cikis.cikisTarihi])).rowCount) throw new HttpHatasi(409,'kayit-var','Bu çıkış tarihi için bordro var; listeden düzenleyin');
      yeniId=(await q.query<{id:number}>(`INSERT INTO tazminat_bordrosu(personel_id,cikis_tarihi,girdi,hesap,kidem_brut_kurus,kidem_damga_kurus,ihbar_kurus,net_kurus) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,v)).rows[0]!.id;
    }
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'tazminat_bordrosu',kayitId:yeniId,islem:eski?'GÜNCELLE':'EKLE',eski:eski?{girdi:eski.girdi,hesap:eski.hesap,durum:eski.durum}:undefined,yeni:{girdi:kayitGirdi,hesap:h,durum:'TASLAK'},ip});
    for(const d of aylar) {
      await odemePlanlariniKaldir(q,k,ip,g.personelId,d);
      await bordroYenile(q,k,ip,firma,g.personelId,d);
    }
    return tazminatGetir(q,k,yeniId);
  });
}

export function tazminatDurum(db:Havuz,k:Kimlik,ip:string|null,id:number,surum:number,durum:'TASLAK'|'KESINLESEN'):Promise<TazminatBordrosu> {
  return islem(db,async q=>{
    const ilk=await tazminatGetir(q,k,id),donem=ilk.cikisTarihi.slice(0,7);
    await ayKontrol(q,ilk.firmaId,donem,ilk.personelId);
    await q.query('SELECT id FROM personel WHERE id=$1 FOR UPDATE',[ilk.personelId]);
    await q.query('SELECT id FROM tazminat_bordrosu WHERE id=$1 FOR UPDATE',[id]);
    const b=await tazminatGetir(q,k,id);
    if(b.surum!==surum) throw new HttpHatasi(409,'surum-farki','Kayıt değişti; listeyi yenileyin');
    if(b.durum===durum) return b;
    await bagKontrol(q,b.personelId,donem);
    let hesap=b.hesap;
    if(durum==='KESINLESEN') {
      hesap=await tazminatHesapla(q,b.girdi);
      if(hesap.cikis.ihbar&&!hesap.cikis.ihbar.vergi) throw hata('İhbar vergisi hesaplanmadan kesinleştirilemez');
      if(b.girdi.yemekKurus==null) throw hata('Aylık yemek tutarını kontrol edip taslağı kaydedin');
    }
    const yaz=await q.query(`UPDATE tazminat_bordrosu SET durum=$1,hesap=$2,net_kurus=$3,surum=surum+1,guncelleme=now(),kidem_brut_kurus=$5,kidem_damga_kurus=$6,ihbar_kurus=$7 WHERE id=$4 AND surum=$8`,[durum,JSON.stringify(hesap),hesap.netKurus,id,kurusa(hesap.cikis.kidem?.brut??'0'),kurusa(hesap.cikis.kidem?.damga??'0'),kurusa(hesap.cikis.ihbar?.brut??'0'),surum]);
    if(!yaz.rowCount) throw new HttpHatasi(409,'surum-farki','Kayıt değişti; listeyi yenileyin');
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'tazminat_bordrosu',kayitId:id,islem:'GÜNCELLE',eski:{durum:b.durum,hesap:b.hesap},yeni:{durum,hesap},ip});
    // Ödenmemiş eski doğrudan tazminat planı yeni onayla yeniden üretilir.
    await odemePlanlariniKaldir(q,k,ip,b.personelId,donem);
    await bordroYenile(q,k,ip,b.firmaId,b.personelId,donem);
    return tazminatGetir(q,k,id);
  });
}
