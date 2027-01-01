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

async function bagKontrol(q:Sorgulayici,k:Kimlik,ip:string|null,pid:number,donem:string) {
  const arablar=(await q.query<{id:number;durum:string}>(`SELECT a.id,a.durum FROM arabuluculuk a
    WHERE a.personel_id=$1 AND COALESCE(a.bordro_donemi,to_char(COALESCE(a.anlasma_tarihi,a.basvuru_tarihi),'YYYY-MM'))=$2
    AND a.durum IN ('ANLAŞMA','KAPANDI') AND EXISTS (SELECT 1 FROM arabuluculuk_kalem ak WHERE ak.arabuluculuk_id=a.id
      AND ak.yon='HAKEDİŞ' AND ak.tur IN ('KIDEM','IHBAR') AND ak.tutar_kurus>0) FOR UPDATE`,[pid,donem])).rows;
  const vadeler=(await q.query<{id:number}>('SELECT id FROM arabuluculuk_vade WHERE arabuluculuk_id=ANY($1::bigint[])',[arablar.map(a=>a.id)])).rows;
  const anahtarlar=[...arablar.flatMap(a=>[`ARABULUCULUK:tek:${a.id}`,`ARABULUCU_UCRET:arab:${a.id}`]),...vadeler.map(v=>`ARABULUCULUK:vade:${v.id}`)];
  const planlar=(await q.query<{id:number;durum:string;odenen_kurus:number}>(`SELECT f.id,f.durum,f.odenen_kurus FROM finans_odeme f WHERE
    (f.personel_id=$1 AND f.donem=$2 AND f.tur IN ('TAZMINAT','ARABULUCULUK'))
    OR f.kaynak_anahtar=ANY($3::text[]) FOR UPDATE`,[pid,donem,anahtarlar])).rows;
  if(planlar.some(p=>Number(p.odenen_kurus)>0)||(await q.query('SELECT 1 FROM finans_hareket WHERE odeme_id=ANY($1::bigint[]) AND tutar_kurus>0',[planlar.map(p=>p.id)])).rowCount)
    throw new HttpHatasi(409,'odeme-var','Finans’ta gerçekleşmiş tazminat/arabulucu ödemesi var; tazminat değiştirilemez veya silinemez.');
  for(const p of planlar.filter(p=>p.durum!=='IPTAL')) {
    await q.query("UPDATE finans_odeme SET durum='IPTAL',aciklama='Tazminat yeniden düzenlemeye açıldı; ödeme planını yeniden aktarın',guncelleme=now() WHERE id=$1",[p.id]);
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'finans_odeme',kayitId:p.id,islem:'GÜNCELLE',eski:{durum:p.durum},yeni:{durum:'IPTAL'},ip});
  }
  for(const a of arablar) {
    await q.query("UPDATE arabuluculuk SET durum='GÖRÜŞME',guncelleme=now() WHERE id=$1",[a.id]);
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'arabuluculuk',kayitId:a.id,islem:'GÜNCELLE',eski:{durum:a.durum},yeni:{durum:'GÖRÜŞME',neden:'Tazminat yeniden düzenlemeye açıldı'},ip});
  }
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
    for(const d of aylar) await bagKontrol(q,k,ip,g.personelId,d);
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
    await bagKontrol(q,k,ip,b.personelId,donem);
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

/** Tazminatı kaldırmak işten çıkışı veya izin ücretini kaldırmaz. */
export function tazminatSil(db:Havuz,k:Kimlik,ip:string|null,id:number,surum:number):Promise<void> {
  return islem(db,async q=>{
    const ilk=await tazminatGetir(q,k,id),donem=ilk.cikisTarihi.slice(0,7);
    await ayKontrol(q,ilk.firmaId,donem,ilk.personelId);
    await q.query('SELECT id FROM personel WHERE id=$1 FOR UPDATE',[ilk.personelId]);
    await q.query('SELECT id FROM tazminat_bordrosu WHERE id=$1 FOR UPDATE',[id]);
    const b=await tazminatGetir(q,k,id);
    if(b.surum!==surum) throw new HttpHatasi(409,'surum-farki','Kayıt değişti; listeyi yenileyin');
    await bagKontrol(q,k,ip,b.personelId,donem);
    // Eski çıkıştaki tahakkuk, bağımsız kayıt silinince kendiliğinden geri gelmesin.
    const cikislar=(await q.query('SELECT * FROM cikis_kaydi WHERE personel_id=$1 AND cikis_tarihi=$2 FOR UPDATE',[b.personelId,b.cikisTarihi])).rows;
    for(const c of cikislar) {
      await q.query('UPDATE cikis_kaydi SET tazminat_oneri=TRUE WHERE id=$1',[c.id]);
      await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'cikis_kaydi',kayitId:c.id,islem:'GÜNCELLE',eski:{tazminat_oneri:c.tazminat_oneri},yeni:{tazminat_oneri:true},ip});
    }
    const arsivler=(await q.query("SELECT id,cikis_kaydi FROM istihdam_gecmisi WHERE personel_id=$1 AND cikis_kaydi->>'cikis_tarihi'=$2 FOR UPDATE",[b.personelId,b.cikisTarihi])).rows;
    for(const a of arsivler) {
      const yeni={...a.cikis_kaydi,tazminat_oneri:true};
      await q.query('UPDATE istihdam_gecmisi SET cikis_kaydi=$2 WHERE id=$1',[a.id,JSON.stringify(yeni)]);
      await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'istihdam_gecmisi',kayitId:a.id,islem:'GÜNCELLE',eski:{cikis_kaydi:a.cikis_kaydi},yeni:{cikis_kaydi:yeni},ip});
    }
    await q.query('DELETE FROM tazminat_bordrosu WHERE id=$1 AND surum=$2',[id,surum]);
    await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'tazminat_bordrosu',kayitId:id,islem:'SİL',eski:b,ip});
    await bordroYenile(q,k,ip,b.firmaId,b.personelId,donem);
  });
}

/** Eski çıkış kaydı kullanıcı isteğiyle düzenlenebilir taslağa dönüştürülür. */
export async function tazminatEskiTaslak(db:Havuz,k:Kimlik,ip:string|null,pid:number,tarih:string):Promise<TazminatBordrosu> {
  await tazminatPersonelYetki(db,k,pid);
  const mevcut=(await db.query<{id:number}>('SELECT id FROM tazminat_bordrosu WHERE personel_id=$1 AND cikis_tarihi=$2',[pid,tarih])).rows[0];
  if(mevcut) {
    const b=await tazminatGetir(db,k,mevcut.id);
    return b.durum==='TASLAK'?b:tazminatDurum(db,k,ip,b.id,b.surum,'TASLAK');
  }
  const eski=(await db.query<{g:Record<string,unknown>}>(`SELECT to_jsonb(c) AS g FROM cikis_kaydi c WHERE personel_id=$1 AND cikis_tarihi=$2::date
    UNION ALL SELECT cikis_kaydi FROM istihdam_gecmisi WHERE personel_id=$1 AND cikis_kaydi->>'cikis_tarihi'=$2::text`,[pid,tarih])).rows[0]?.g;
  if(!eski) throw new HttpHatasi(404,'bulunamadi','Eski çıkış kaydı bulunamadı');
  const g:TazminatGirdi={personelId:pid,hesapAyiDahil:false,aylikBrutKurus:Number(eski.giydirilmis_brut_kurus),yemekKurus:0,
    cikis:{cikisTarihi:tarih,cikisKodu:String(eski.cikis_kodu),kidemBaslangic:String(eski.kidem_baslangic).slice(0,10),
      kidemHak:eski.kidem_hak==null?Number(eski.kidem_brut_kurus)>0:Boolean(eski.kidem_hak),
      ihbarHak:eski.ihbar_hak==null?Number(eski.ihbar_kurus)>0:Boolean(eski.ihbar_hak),ihbarGun:eski.ihbar_gun==null?null:Number(eski.ihbar_gun),
      aciklama:'Eski çıkıştan taslak: giydirilmiş brüt başlangıçta aylık brüte alındı; ücret/yemek/teşvik bileşenlerini kontrol edin.'}};
  const h=await tazminatHesapla(db,{...g,aylikBrutKurus:g.aylikBrutKurus||null});
  g.aylikBrutKurus=g.aylikBrutKurus||h.aylikBrutKurus;
  g.primAylar=h.primAylar.map(a=>({...a,dahil:false}));
  return tazminatKaydet(db,k,ip,g,null,null);
}
