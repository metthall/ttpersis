/** Yalnız yeni geçici kümede uydurma veriyle çalışır. */
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { havuzOlustur,islem,migrasyonUygula,pgYapilandirmasi,type Havuz } from '@bordro/db-pg';
import type { Kimlik } from '../src/kimlik.js';
import type { TazminatGirdi } from '@bordro/db/tazminat-tipler';
import { tazminatHesapla,tazminatKaydet,tazminatDurum,tazminatListe } from '../src/bordro/tazminat.js';
import { cikisKaydet } from '../src/bordro/cikis.js';
import { bordroGetir,donemAc,puantajYaz } from '../src/bordro/servis.js';
import { hukukKanallari } from '../src/rpc/hukuk.js';
import { finansKanallari } from '../src/rpc/finans.js';
import { maasOdemeKanallari } from '../src/rpc/maas-odeme.js';
import { CIKISLAR_PG } from '@bordro/db/tazminat-saf';
import { odemeMutabakatlari } from '../src/bordro/odeme-mutabakat.js';
import { yenidenIseGirisTx } from '../src/rpc/istihdam.js';
describe.skipIf(process.env.TT_IZOLE_DENEME!=='1')('Bağımsız tazminat ve ödeme eşitliği',()=>{
  let yonetim:Havuz,db:Havuz,firma:number,sube:number,pid:number,merkez:number;
  const sema=`t_tazminat_${Date.now().toString(36)}`;
  const k={kullaniciAdi:'test',tumFirmalar:true,izinler:new Set(['alan.ucret','alan.iban','alan.tc','alan.icra','personel.yaz','personel.iseGiris'])} as unknown as Kimlik;
  const g=():TazminatGirdi=>({personelId:pid,cikis:{cikisTarihi:'2026-12-15',cikisKodu:'04',kidemHak:true,ihbarHak:true},aylikBrutKurus:4000000,yemekKurus:500000,hesapAyiDahil:false});
  beforeAll(async()=>{
    yonetim=havuzOlustur(pgYapilandirmasi());await yonetim.query(`CREATE SCHEMA ${sema}`);db=havuzOlustur(pgYapilandirmasi(),{sema});await migrasyonUygula(db);
    firma=(await db.query(`INSERT INTO firma(kod,unvan) VALUES('TZ','Örnek Firma') RETURNING id`)).rows[0].id;
    sube=(await db.query(`INSERT INTO sube(firma_id,kod,ad,sgk_sicil_no) VALUES($1,'01','Örnek Şube','1') RETURNING id`,[firma])).rows[0].id;
    const lok=(await db.query(`INSERT INTO lokasyon(firma_id,kod,ad) VALUES($1,'TZ1','Örnek Mağaza') RETURNING id`,[firma])).rows[0].id;
    await db.query(`INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) SELECT g.id,$1 FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id=g.tip_id WHERE t.kod='OPERASYON' AND g.kod='MAGAZA_OP'`,[lok]);
    pid=(await db.query(`INSERT INTO personel(firma_id,sube_id,lokasyon_id,ad,soyad,ise_giris,ucret_kurus,tahakkuk_sekli) VALUES($1,$2,$3,'Personel','A','2020-01-01',4000000,'BRÜT') RETURNING id`,[firma,sube,lok])).rows[0].id;
    merkez=(await db.query(`INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris,ucret_kurus,tahakkuk_sekli) VALUES($1,$2,'Personel','B','2020-01-01',4000000,'BRÜT') RETURNING id`,[firma,sube])).rows[0].id;
    await donemAc(db,firma,2026,12,'test',null);
  });
  afterAll(async()=>{await db?.end();await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`);await yonetim?.end();});
  it('çıkış yapmadan öneriyi düzenler; uygun ay sayısı bölen, satış dışı prim yok',async()=>{
    const ilk=await tazminatHesapla(db,g());
    const prim=ilk.primAylar.map((p,i)=>({...p,brutKurus:i===0?99999:i===1?100000:i===2?200000:i===3?300001:0,dahil:true}));
    const h=await tazminatHesapla(db,{...g(),primAylar:prim});
    expect(h.dahilAySayisi).toBe(2);expect(h.primOrtalamasiKurus).toBe(250001);expect(h.giydirilmisBrutKurus).toBe(4750001);
    expect(h.vergi.dilimler.length).toBeGreaterThan(0);
    const m=await tazminatHesapla(db,{...g(),personelId:merkez,primAylar:prim});expect(m.primOrtalamasiKurus).toBe(0);
    expect((await db.query('SELECT isten_cikis FROM personel WHERE id=$1',[pid])).rows[0].isten_cikis).toBeNull();
    const bd=await bordroGetir(db,firma,2026,12,pid);expect(bd.satirlar[0]!.puantaj.primGunu).toBe(30);
  });
  it('taslak / kesin / yeniden taslak; sürüm çakışması ve etkin tahakkuk',async()=>{
    const b=await tazminatKaydet(db,k,null,g(),null,null);expect(b.durum).toBe('TASLAK');
    await expect(tazminatKaydet(db,k,null,{...g(),cikis:{...g().cikis,cikisTarihi:'2026-12-28'}},null,null)).rejects.toMatchObject({durum:409});
    expect((await db.query(`SELECT * FROM ${CIKISLAR_PG} c WHERE c.personel_id=$1 AND c.ihbar_kurus>0`,[pid])).rows).toHaveLength(0);
    let s=await tazminatDurum(db,k,null,b.id,b.surum,'KESINLESEN');expect(s.durum).toBe('KESINLESEN');
    const bd=await bordroGetir(db,firma,2026,12,pid);expect(bd.satirlar[0]!.sonuc!.tazminat).toBeTruthy();expect(bd.satirlar[0]!.puantaj.primGunu).toBe(30);
    await expect(puantajYaz(db,'test',null,firma,2026,12,[{personelId:pid,puantaj:{...bd.satirlar[0]!.puantaj,ucretKurus:5000000}}],false)).rejects.toMatchObject({kod:'tazminat-kaynak-degisti'});
    await expect(tazminatDurum(db,k,null,b.id,b.surum,'TASLAK')).rejects.toMatchObject({durum:409});
    s=await tazminatDurum(db,k,null,s.id,s.surum,'TASLAK');
    expect((await tazminatListe(db,k,firma,'2026-12'))[0]!.durum).toBe('TASLAK');
    const y=await tazminatKaydet(db,k,null,{...g(),yemekKurus:600000},s.id,s.surum);expect(y.hesap.yemekKurus).toBe(600000);
    await tazminatDurum(db,k,null,y.id,y.surum,'KESINLESEN');
  });
  it('arabulucu yalnız kesinleşmiş bordroyu alır, toplam taksit ödemesi kuruşuna kapatır',async()=>{
    const oner=await hukukKanallari.arabuluculukOner(db,k,[firma,pid,'2026-12']);
    const kalemler=oner.kalemler;expect(kalemler.some(x=>x.tur==='KIDEM')).toBe(true);
    const net=kalemler.reduce((t,x)=>t+(x.yon==='HAKEDİŞ'?x.tutarKurus:-x.tutarKurus),0),ilk=Math.floor(net/2);
    const arab={personelId:pid,basvuruTarihi:'2026-12-16',durum:'ANLAŞMA',anlasmaTarihi:'2027-01-05',anlasmaTutarKurus:net,bordroDonemi:'2026-12',arabulucuUcretKurus:null,kalemler,vadeler:[{vadeTarihi:'2027-01-10',tutarKurus:ilk},{vadeTarihi:'2027-02-10',tutarKurus:net-ilk}]};
    const arabId=await hukukKanallari.arabuluculukKaydet(db,k,[firma,arab],null);
    const b=(await tazminatListe(db,k,firma,'2026-12'))[0]!;
    await expect(tazminatDurum(db,k,null,b.id,b.surum,'TASLAK')).rejects.toThrow('arabulucu');
    await finansKanallari.senkronize(db,k,[firma,2026,12],null);
    const planlar=(await db.query(`SELECT id,tutar_kurus FROM finans_odeme WHERE personel_id=$1 AND tur='ARABULUCULUK' AND durum<>'IPTAL' ORDER BY id`,[pid])).rows;
    expect(planlar).toHaveLength(2);
    await finansKanallari.hareketEkle(db,k,[planlar[0].id,{tarih:'2027-01-10',tutarKurus:ilk,odemeKanali:'IK_MAAS_HESABI'}],null);
    let m=await maasOdemeKanallari.donem(db,k,[firma,2026,12]);let s=m.satirlar.find(x=>x.personelId===pid)!;
    expect(s.bordroNetKurus).toBeGreaterThan(0);expect(s.mutabakat!.farkKurus).toBe(net-ilk);
    await finansKanallari.hareketEkle(db,k,[planlar[1].id,{tarih:'2027-02-10',tutarKurus:net-ilk}],null);
    m=await maasOdemeKanallari.donem(db,k,[firma,2026,12]);s=m.satirlar.find(x=>x.personelId===pid)!;expect(s.mutabakat!.farkKurus).toBe(0);
    expect((await odemeMutabakatlari(db,firma,'2026-12')).odeme.get(pid)).toBe(net);
    await expect(hukukKanallari.arabuluculukKaydet(db,k,[firma,{...arab,id:arabId,durum:'GÖRÜŞME'}],null)).rejects.toMatchObject({kod:'odeme-var'});
    expect((await db.query('SELECT count(*)::int AS n FROM arabuluculuk_vade WHERE arabuluculuk_id=$1',[arabId])).rows[0].n).toBe(2);
  });
  it('yeni çıkış kaydı tazminat önerisidir; izin ücreti korunur',async()=>{
    await cikisKaydet(db,'test',null,merkez,{cikisTarihi:'2026-12-20',cikisKodu:'04',kidemHak:true,ihbarHak:true,izinGun:'5'});
    const c=(await db.query(`SELECT * FROM ${CIKISLAR_PG} c WHERE c.personel_id=$1`,[merkez])).rows[0];
    expect(c.kidem_brut_kurus).toBe(0);expect(c.ihbar_kurus).toBe(0);expect(c.izin_kurus).toBeGreaterThan(0);
    const maas=await maasOdemeKanallari.donem(db,k,[firma,2026,12]);expect(maas.satirlar.find(s=>s.personelId===merkez)!.donemBlokesi).toBe(true);
    await maasOdemeKanallari.donemBloke(db,k,[firma,2026,12,merkez,false],null);
    expect((await maasOdemeKanallari.donem(db,k,[firma,2026,12])).satirlar.find(s=>s.personelId===merkez)!.donemBlokesi).toBe(false);
  });
  it('eski tahakkuktan taslağa geçiş aynı işlemde açık ödeme planını kapatır ve izni korur',async()=>{
    await db.query('UPDATE cikis_kaydi SET tazminat_oneri=FALSE WHERE personel_id=$1',[merkez]);
    await finansKanallari.senkronize(db,k,[firma,2026,12],null);
    const plan=(await db.query(`SELECT id FROM finans_odeme WHERE personel_id=$1 AND tur='TAZMINAT' AND durum<>'IPTAL'`,[merkez])).rows[0];expect(plan).toBeTruthy();
    await tazminatKaydet(db,k,null,{...g(),personelId:merkez,cikis:{...g().cikis,cikisTarihi:'2026-12-20'}},null,null);
    expect((await db.query('SELECT durum FROM finans_odeme WHERE id=$1',[plan.id])).rows[0].durum).toBe('IPTAL');
    const c=(await db.query(`SELECT * FROM ${CIKISLAR_PG} c WHERE c.personel_id=$1`,[merkez])).rows[0];expect(c.ihbar_kurus).toBe(0);expect(c.izin_kurus).toBeGreaterThan(0);
  });
  it('iki kişilik maaşta kısmi ödeme kişiyle tam eşlenir; hatalı dağılım reddedilir ve silme bakiyeyi geri getirir',async()=>{
    const f=(await db.query(`INSERT INTO firma(kod,unvan) VALUES('MP','Örnek Maaş Firması') RETURNING id`)).rows[0].id;
    const sub=(await db.query(`INSERT INTO sube(firma_id,kod,ad) VALUES($1,'01','Örnek Şube') RETURNING id`,[f])).rows[0].id;
    const ps=(await db.query(`INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris,ucret_kurus,tahakkuk_sekli)
      VALUES($1,$2,'Personel','X','2020-01-01',4000000,'BRÜT'),($1,$2,'Personel','Y','2020-01-01',4000000,'BRÜT') RETURNING id`,[f,sub])).rows.map(p=>Number(p.id));
    const e=await maasOdemeKanallari.sutunEkle(db,k,[{firmaId:f,yil:2026,ay:12,odemeTarihi:'2026-12-31',odemeKodu:'335',kaynak:'BORDRO_NET'}],null);
    await maasOdemeKanallari.kilitle(db,k,[e.sutunId],null);
    const plan=await maasOdemeKanallari.finansaGonder(db,k,[e.sutunId],null);
    const tutar=12345,ham={tarih:'2026-12-31',tutarKurus:tutar,odemeKanali:'IK_MAAS_HESABI'};
    await expect(finansKanallari.hareketEkle(db,k,[plan.finansOdemeId,{...ham,maasDagilimi:[{personelId:ps[0],tutarKurus:1}]}],null)).rejects.toMatchObject({durum:422});
    await expect(finansKanallari.hareketEkle(db,k,[plan.finansOdemeId,{...ham,maasDagilimi:[{personelId:ps[0],tutarKurus:1},{personelId:ps[0],tutarKurus:tutar-1}]}],null)).rejects.toMatchObject({durum:422});
    const h=await finansKanallari.hareketEkle(db,k,[plan.finansOdemeId,{...ham,maasDagilimi:[{personelId:ps[0],tutarKurus:tutar}]}],null);
    let d=await maasOdemeKanallari.donem(db,k,[f,2026,12]);expect(d.satirlar.find(s=>s.personelId===ps[0])!.mutabakat!.gerceklesenKurus).toBe(tutar);expect(d.satirlar.find(s=>s.personelId===ps[1])!.mutabakat!.gerceklesenKurus).toBe(0);
    await finansKanallari.hareketSil(db,k,[h],null);d=await maasOdemeKanallari.donem(db,k,[f,2026,12]);expect(d.satirlar.every(s=>s.mutabakat!.gerceklesenKurus===0)).toBe(true);
    expect((await db.query('SELECT count(*)::int AS n FROM finans_maas_esleme WHERE hareket_id=$1',[h])).rows[0].n).toBe(0);
  });
  it('aynı ay yeniden giriş eski kesin tazminatın netini ve kaynak korumasını korur',async()=>{
    const p=(await db.query(`INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris,ucret_kurus,tahakkuk_sekli) VALUES($1,$2,'Personel','H','2020-01-01',4000000,'BRÜT') RETURNING id`,[firma,sube])).rows[0].id;
    const cikis={cikisTarihi:'2026-12-10',cikisKodu:'04',kidemHak:true,ihbarHak:true,izinGun:'0'};
    await cikisKaydet(db,'test',null,p,cikis);
    const b=await tazminatKaydet(db,k,null,{...g(),personelId:p,cikis},null,null);const kesin=await tazminatDurum(db,k,null,b.id,b.surum,'KESINLESEN');
    await islem(db,q=>yenidenIseGirisTx(q,k,null,p,'2026-12-11'));
    const bd=await bordroGetir(db,firma,2026,12,p),eski=bd.satirlar.find(s=>s.personelId===p&&s.istihdamId!==null)!;expect(eski).toBeTruthy();
    expect(eski.sonuc!.tazminat).toEqual(JSON.parse(kesin.hesap.kaynakImzasi).ihbar);
    await expect(puantajYaz(db,'test',null,firma,2026,12,[{personelId:p,istihdamId:eski.istihdamId,puantaj:{...eski.puantaj,ucretKurus:5000000}}],false)).rejects.toMatchObject({kod:'tazminat-kaynak-degisti'});
  });
});
