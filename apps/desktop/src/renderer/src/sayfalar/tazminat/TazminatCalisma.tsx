import { useCallback, useEffect, useRef, useState } from 'react';
import type { ColDef } from 'ag-grid-community';
import { Check, FileSpreadsheet, FileText, Pencil, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { CIKIS_KODLARI } from '@bordro/db/tipler';
import type { Personel, RaporTablosu, TazminatBordrosu, TazminatGirdi, TazminatHesabi } from '../../../../shared/api';
import { Secim } from '@/components/Secim';
import { VeriTablosu } from '@/components/VeriTablosu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { islemIzni } from '@/lib/alan-izin';
import { hataMesaji, tl } from '@/lib/bicim';
import { kurustanMetin, metindenKurus, tarihGoster } from '@/lib/dogrulama';
import { useVeriTazele } from '@/lib/tazele';
import { useCalisma } from '../../calisma';
import { useSaltOkunur } from '../../uygulama';
import { BilgiSeridi, FiltreCubugu, KpiKart } from '../yanhaklar/YanHaklarOrtak';
const bugun=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'});
const para=(k:number)=>tl((k/100).toFixed(2));
const kutu='rounded-lg border bg-card p-4 space-y-3';
const yazabilir=()=>islemIzni('cikis.yaz')&&islemIzni('bordro.yaz')&&islemIzni('alan.ucret.degistir');

function ParaGirdi({etiket,deger,degisti,kapali=false}:{etiket:string;deger:number|null|undefined;degisti:(n:number|null)=>void;kapali?:boolean}) {
  const [metin,setMetin]=useState(kurustanMetin(deger));
  useEffect(()=>setMetin(kurustanMetin(deger)),[deger]);
  return <label className="grid gap-1 text-xs">{etiket}<Input aria-label={etiket} inputMode="decimal" disabled={kapali} value={metin} onChange={e=>setMetin(e.target.value)} onBlur={()=>{
    try { const n=metin.trim()?metindenKurus(metin):null; if(n!==null&&n<0) throw new Error('Tutar negatif olamaz'); degisti(n); } catch(e) { toast.error(hataMesaji(e));setMetin(kurustanMetin(deger)); }
  }}/></label>;
}
const Satir=({ad,deger}:{ad:string;deger:string})=><div className="flex justify-between gap-4 text-sm"><span className="text-muted-foreground">{ad}</span><span className="text-right tabular-nums">{deger}</span></div>;

export function TazminatCalisma({kayit,kaydedildi,yeni,kirliDegisti,silindi}:{silindi:()=>void;kayit:TazminatBordrosu|null;kaydedildi:(b:TazminatBordrosu)=>void;yeni:()=>void;kirliDegisti:(v:boolean)=>void}) {
  const {firma,firmalar}=useCalisma(),salt=useSaltOkunur();
  const [kisiler,setKisiler]=useState<Personel[]>([]),[pid,setPid]=useState<string|null>(kayit?String(kayit.personelId):null);
  const [g,setG]=useState<TazminatGirdi|null>(kayit?.girdi??null),[h,setH]=useState<TazminatHesabi|null>(kayit?.hesap??null);
  const [hata,setHata]=useState<string|null>(null),[bekliyor,setBekliyor]=useState(false),[mesgul,setMesgul]=useState(false),[kirli,setKirli]=useState(false);
  const [kisiEtiketi,setKisiEtiketi]=useState(kayit?`${kayit.personelAd} · ${kayit.firmaKod}`:'');
  const kaynakFirma=useRef(kayit?.firmaKod??'');
  useEffect(()=>{kirliDegisti(kirli);},[kirli,kirliDegisti]);
  useEffect(()=>{const koru=(e:BeforeUnloadEvent)=>{if(kirli){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',koru);return()=>window.removeEventListener('beforeunload',koru);},[kirli]);
  const sira=useRef(0), kesin=kayit?.durum==='KESINLESEN',kapali=salt||!yazabilir()||kesin;
  useEffect(()=>{ let etkin=true; window.api['kayit:liste']('personel',firma?{firma_id:firma.id}:{},['ad','soyad']).then(p=>{if(etkin)setKisiler(p);}).catch(e=>{if(etkin)setHata(hataMesaji(e));});return()=>{etkin=false;}; },[firma]);
  const kisi=pid?kisiler.find(p=>String(p.id)===pid):null;
  const degistir=(d:Partial<TazminatGirdi>)=>{setG(x=>x?{...x,...d}:x);setKirli(true);};
  useEffect(()=>{
    if(!g||kesin)return;
    const n=++sira.current;setBekliyor(true);setHata(null);
    const z=setTimeout(()=>{window.api['tazminat:onizle'](g).then(x=>{if(n===sira.current){setH(x);setBekliyor(false);}}).catch(e=>{if(n===sira.current){setH(null);setHata(hataMesaji(e));setBekliyor(false);}});},350);
    return()=>{clearTimeout(z);sira.current++;};
  },[g,kesin]);
  const primGuncelle=(i:number,d:Partial<NonNullable<TazminatGirdi['primAylar']>[number]>)=>{
    setG(x=>x&&h?{...x,primAylar:(x.primAylar??h.primAylar).map((a,j)=>j===i?{...a,...d}:a)}:x);setKirli(true);
  };
  const sec=(id:string|null)=>{
    if(kirli&&!confirm('Kaydedilmemiş hesap değişiklikleri var. Personel değiştirilsin mi?'))return;
    setPid(id);setH(null);setHata(null);setKirli(true);
    const p=kisiler.find(p=>String(p.id)===id);
    kaynakFirma.current=firmalar.find(f=>f.id===p?.firma_id)?.kod??'';
    setKisiEtiketi(p?`${p.ad} ${p.soyad} · ${kaynakFirma.current}`:'');
    setG(p?{personelId:p.id,cikis:{cikisTarihi:p.isten_cikis??bugun(),cikisKodu:CIKIS_KODLARI.some(k=>k.kod===p.cikis_nedeni?.padStart(2,'0'))?p.cikis_nedeni!.padStart(2,'0'):'04',kidemBaslangic:p.kidem_baslangic??p.ise_giris},hesapAyiDahil:false}:null);
  };
  const kaydet=async()=>{
    if(!g||!h||bekliyor)return;
    setMesgul(true);
    try {const b=await window.api['tazminat:kaydet'](g,kayit?.id??null,kayit?.surum??null);setKirli(false);kaydedildi(b);toast.success('Tazminat taslağı kaydedildi');}catch(e){toast.error(hataMesaji(e));}finally{setMesgul(false);}
  };
  const durum=async()=>{
    if(!kayit)return;
    if(!confirm(kesin?'Tazminat taslağa alınsın mı? Ödenmemiş bağlı ödeme planları iptal edilip arabulucu anlaşması yeniden düzenlemeye açılacak.':'Tutarları kontrol ettiniz mi? Bordro kesinleşince arabulucuya alınabilir ve ödeme planlanabilir.'))return;
    setMesgul(true);try {const b=await window.api['tazminat:durum'](kayit.id,kayit.surum,kesin?'TASLAK':'KESINLESEN');kaydedildi(b);toast.success(kesin?'Bordro taslağa alındı':'Bordro kesinleşti');}catch(e){toast.error(hataMesaji(e));}finally{setMesgul(false);}
  };
  const sil=async()=>{
    if(!kayit||!confirm('Tazminat bordrosu silinsin mi? İşten çıkış ve izin ücreti korunur. Ödenmemiş bağlı planlar iptal edilip arabulucu anlaşması yeniden düzenlemeye açılır.'))return;
    setMesgul(true);try{await window.api['tazminat:sil'](kayit.id,kayit.surum);silindi();toast.success('Tazminat bordrosu silindi');}catch(e){toast.error(hataMesaji(e));}finally{setMesgul(false);}
  };
  return <>
    <FiltreCubugu>
      <Secim etiket="Personel" className="w-[420px] max-w-full" aramali deger={pid} degisti={sec} devreDisi={!!kayit} yerTutucu="Personel seçin — planlanan çıkış da hesaplanabilir" secenekler={[...(pid&&!kisiler.some(p=>String(p.id)===pid)?[{deger:pid,etiket:kisiEtiketi}]:[]),...kisiler.map(p=>({deger:String(p.id),etiket:`${p.ad} ${p.soyad} · ${firmalar.find(f=>f.id===p.firma_id)?.kod??''} · ${p.sicil_no??''}`}))]}/>
      {kaynakFirma.current&&<span className="text-xs font-medium">Çalışma firması: {kaynakFirma.current}</span>}
      {kayit&&<span className="text-sm font-medium">{kesin?'Kesinleşen':'Taslak'} · #{kayit.id}</span>}
      <div className="ml-auto flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={yeni}><Plus/> Yeni hesap</Button>
        {!kapali&&<Button size="sm" disabled={!h||bekliyor||mesgul} onClick={()=>void kaydet()}><Save/> Taslak kaydet</Button>}
        {kayit&&!salt&&yazabilir()&&<Button size="sm" variant="outline" disabled={mesgul||bekliyor||kirli} onClick={()=>void durum()}>{kesin?<Undo2/>:<Check/>}{kesin?'Taslağa al':'Kesinleştir'}</Button>}
        {kayit&&!salt&&yazabilir()&&<Button size="sm" variant="outline" disabled={mesgul} onClick={()=>void sil()}><Trash2/> Sil</Button>}
      </div>
    </FiltreCubugu>
    {!g?<BilgiSeridi>Personel seçin. Hesap ve taslak kaydı personelin çıkışını yapmaz. Aylık brüt, yemek ve teşvik önerilerini kontrol edip düzenleyin.</BilgiSeridi>:<>
      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <section className={kutu}><h3 className="font-semibold">Çalışma ve hesap bilgileri</h3>
          <p className="text-xs text-muted-foreground">{kisiEtiketi} · Ücret bordrosundan bağımsız tazminat kaydı</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1 text-xs">Hesap / planlanan çıkış tarihi<Input aria-label="Hesap / planlanan çıkış tarihi" type="date" value={g.cikis.cikisTarihi} disabled={kapali} onChange={e=>degistir({cikis:{...g.cikis,cikisTarihi:e.target.value},primAylar:undefined})}/></label>
            <label className="grid gap-1 text-xs">Kıdem başlangıcı<Input type="date" aria-label="Kıdem başlangıcı" value={g.cikis.kidemBaslangic??''} disabled={kapali} onChange={e=>degistir({cikis:{...g.cikis,kidemBaslangic:e.target.value||null}})}/></label>
            <div className="col-span-2"><Secim etiket="SGK çıkış nedeni" deger={g.cikis.cikisKodu} devreDisi={kapali} degisti={v=>degistir({cikis:{...g.cikis,cikisKodu:v??'',kidemHak:null,ihbarHak:null}})} secenekler={CIKIS_KODLARI.map(k=>({deger:k.kod,etiket:`${k.kod} — ${k.ad}`}))}/></div>
            {(['kidemHak','ihbarHak'] as const).map(a=><label key={a} className="flex items-center gap-2 text-sm"><Checkbox disabled={kapali} checked={g.cikis[a]??h?.cikis.girdi[a]??false} onCheckedChange={v=>degistir({cikis:{...g.cikis,[a]:v===true}})}/>{a==='kidemHak'?'Kıdem hakkı':'İhbar hakkı'}</label>)}
            <label className="grid gap-1 text-xs">İhbar günü (boş: yasal süre)<Input type="number" min={0} max={365} value={g.cikis.ihbarGun??''} disabled={kapali} onChange={e=>degistir({cikis:{...g.cikis,ihbarGun:e.target.value===''?null:Number(e.target.value)}})}/></label>
            <label className="grid gap-1 text-xs">Açıklama<Input value={g.cikis.aciklama??''} disabled={kapali} maxLength={500} onChange={e=>degistir({cikis:{...g.cikis,aciklama:e.target.value}})}/></label>
          </div>
        </section>
        <section className={kutu}><h3 className="font-semibold">Giydirilmiş ücret</h3>
          <div className="grid grid-cols-2 gap-3">
            <ParaGirdi etiket="Aylık brüt ücret (TL)" deger={g.aylikBrutKurus??h?.aylikBrutKurus} kapali={kapali} degisti={n=>degistir({aylikBrutKurus:n})}/>
            <ParaGirdi etiket="Aylık yemek (TL)" deger={g.yemekKurus??h?.yemekKurus} kapali={kapali} degisti={n=>degistir({yemekKurus:n})}/>
          </div>
          <p className="text-xs text-muted-foreground">{h?.yemekKaynagi}. Tutarlar öneridir; alanları düzenleyebilirsiniz.</p>
          {h&&<><Satir ad={`Teşvik brüt ortalaması (${h.dahilAySayisi} ay)`} deger={para(h.primOrtalamasiKurus)}/><Satir ad="Giydirilmiş aylık brüt" deger={para(h.giydirilmisBrutKurus)}/><Satir ad="Hizmet süresi" deger={`${h.cikis.hizmet.yil} yıl ${h.cikis.hizmet.ay} ay ${h.cikis.hizmet.gun} gün`}/></>}
          <Button size="sm" variant="outline" disabled={kapali} onClick={()=>degistir({aylikBrutKurus:null,yemekKurus:null,primAylar:undefined})}>Kaynak önerilerini yenile</Button>
        </section>
      </div>
      {bekliyor&&<p role="status" className="text-sm text-muted-foreground">Hesap güncelleniyor…</p>}
      {hata&&<div role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{hata}</div>}
      {h&&<>
        <section className={kutu}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-semibold">Son 12 ay teşvik dökümü</h3><p className="text-xs text-muted-foreground">Yalnız satış operasyonu · Brüt 1.000 TL üzerindeki seçili aylar · Toplam / uygun ay sayısı</p></div>
          <label className="flex items-center gap-2 text-sm"><Checkbox disabled={kapali} checked={g.hesapAyiDahil} onCheckedChange={v=>degistir({hesapAyiDahil:v===true,primAylar:undefined})}/>Hesap ayını dahil et</label></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{(g.primAylar??h.primAylar).map((a,i)=><div key={a.donem} className="flex items-end gap-2 rounded border p-2">
            <Checkbox aria-label={`${a.donem} ortalamaya dahil`} className="mb-3" disabled={kapali||!h.satisOperasyonu} checked={a.dahil} onCheckedChange={v=>primGuncelle(i,{dahil:v===true})}/>
            <div className="flex-1"><ParaGirdi etiket={a.donem} deger={a.brutKurus} kapali={kapali||!h.satisOperasyonu} degisti={n=>primGuncelle(i,{brutKurus:n??0})}/><p className="mt-1 text-[10px] text-muted-foreground">Kaynak: {para(a.kaynakBrutKurus)}</p></div>
          </div>)}</div>
        </section>
        <div className="grid gap-4 lg:grid-cols-3">
          <section className={kutu}><h3 className="font-semibold">Kıdem tazminatı</h3><Satir ad="Tavan" deger={tl(h.cikis.kidem?.tavan??'0')}/><Satir ad="Hesaba esas ücret" deger={tl(h.cikis.kidem?.esasUcret??'0')}/><Satir ad="Brüt" deger={tl(h.cikis.kidem?.brut??'0')}/><Satir ad="Damga vergisi" deger={tl(h.cikis.kidem?.damga??'0')}/><Satir ad="Net kıdem" deger={tl(h.cikis.kidem?.net??'0')}/></section>
          <section className={kutu}><h3 className="font-semibold">İhbar tazminatı</h3><Satir ad="Süre / yasal süre" deger={`${h.cikis.ihbar?.gun??0} / ${h.cikis.ihbar?.yasalGun??0} gün`}/><Satir ad="Brüt ihbar" deger={tl(h.cikis.ihbar?.brut??'0')}/><Satir ad="Hesaplanan GV" deger={tl(h.vergi.hesaplananGv)}/><Satir ad="GV istisnası" deger={tl(h.vergi.istisna)}/><Satir ad="Ödenecek GV" deger={tl(h.vergi.odenecekGv)}/><Satir ad="Damga vergisi" deger={tl(h.vergi.damga)}/><Satir ad="Net ihbar" deger={tl(h.cikis.ihbar?.vergi?.net??'0')}/></section>
          <section className={kutu}><h3 className="font-semibold">Kümülatif matrah ve vergi dilimleri</h3><Satir ad="Önceki aylar GV matrahı" deger={tl(h.vergi.devir)}/><Satir ad="Bu ay ücret GV matrahı" deger={tl(h.vergi.ucretMatrahi)}/><Satir ad="İhbar GV matrahı" deger={tl(h.vergi.ihbarMatrahi)}/>{h.vergi.dilimler.map((d,i)=><div key={i} className="border-t pt-2 text-xs"><p>{tl(d.alt)} – {tl(d.ust)} · %{d.oran}</p><p>Matrah {tl(d.matrah)} · Vergi {tl(d.vergi)}</p></div>)}</section>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><KpiKart etiket="Net kıdem" deger={tl(h.cikis.kidem?.net??'0')}/><KpiKart etiket="Net ihbar" deger={tl(h.cikis.ihbar?.vergi?.net??'0')}/><KpiKart etiket="Net tazminat toplamı" deger={para(h.netKurus)}/></div>
        {!!h.uyarilar.length&&<div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">{[...new Set(h.uyarilar)].map(u=><p key={u}>{u}</p>)}</div>}
        <BilgiSeridi>İzin, maaş, mesai ve prim ücret bordrosundadır. Burada yalnız kıdem ve ihbar kaydedilir. Taslak ödeme üretmez; kesinleşen kayıt vergi ve ödeme planına kaynak olur. Finans’ta gerçekleşmiş ödeme yoksa taslağa alabilir veya silebilirsiniz. Kilitli ayda önce ücret bordrosu kilidini açın.</BilgiSeridi>
      </>}
    </>}
  </>;
}

export function TazminatBordrolari({donem,donemDegisti,ac}:{donem:string;donemDegisti:(s:string)=>void;ac:(b:TazminatBordrosu)=>void}) {
  const {firma}=useCalisma();const [liste,setListe]=useState<TazminatBordrosu[]>([]),[hata,setHata]=useState<string|null>(null),[bekliyor,setBekliyor]=useState(false),[filtre,setFiltre]=useState<string|null>(null);
  const istek=useRef(0);
  const yukle=useCallback(async()=>{const no=++istek.current;setBekliyor(true);setHata(null);setListe([]);try{const v=await window.api['tazminat:liste'](firma?.id??null,donem);if(no===istek.current)setListe(v);}catch(e){if(no===istek.current)setHata(hataMesaji(e));}finally{if(no===istek.current)setBekliyor(false);}},[firma,donem]);
  useEffect(()=>{void yukle();},[yukle]);useVeriTazele(yukle);
  const kolonlar:ColDef<TazminatBordrosu>[]=[
    {field:'firmaKod',headerName:'Firma',width:95},{field:'sicil',headerName:'Sicil',width:95},{field:'personelAd',headerName:'Personel',pinned:'left',minWidth:180,flex:1},
    {field:'sube',headerName:'SGK şubesi',minWidth:140},{field:'cikisTarihi',headerName:'Hesap / çıkış tarihi',width:150,valueFormatter:p=>tarihGoster(p.value)},
    {field:'durum',headerName:'Durum',width:125,valueFormatter:p=>p.value==='KESINLESEN'?'Kesinleşen':'Taslak'},
    {headerName:'Giydirilmiş brüt',width:145,valueGetter:p=>p.data?.hesap.giydirilmisBrutKurus,valueFormatter:p=>para(p.value??0)},
    {headerName:'Net kıdem',width:140,comparator:(a,b)=>Number(a)-Number(b),valueGetter:p=>p.data?.hesap.cikis.kidem?.net??'0',valueFormatter:p=>tl(p.value)},
    {headerName:'Net ihbar',width:140,comparator:(a,b)=>Number(a)-Number(b),valueGetter:p=>p.data?.hesap.cikis.ihbar?.vergi?.net??'0',valueFormatter:p=>tl(p.value)},
    {headerName:'Net toplam',width:150,valueGetter:p=>p.data?.hesap.netKurus,valueFormatter:p=>para(p.value??0)},
    {headerName:'',width:105,sortable:false,filter:false,cellRenderer:(p:{data?:TazminatBordrosu})=>p.data?<Button size="sm" variant="ghost" onClick={()=>ac(p.data!)}><Pencil/> Aç</Button>:null},
  ];
  const gorunen=liste.filter(b=>!filtre||b.durum===filtre);
  const indir=async(bicim:'excel'|'pdf')=>{try{
    for(const f of [...new Set(gorunen.map(b=>b.firmaId))]) {
      const r:RaporTablosu={toplam:null,baslik:`Tazminat Bordroları ${donem}`,kolonlar:[{alan:'personel',baslik:'Personel',tur:'metin'},{alan:'tarih',baslik:'Hesap tarihi',tur:'tarih'},{alan:'durum',baslik:'Durum',tur:'metin'},{alan:'kidem',baslik:'Net kıdem',tur:'para'},{alan:'ihbar',baslik:'Net ihbar',tur:'para'},{alan:'net',baslik:'Net toplam',tur:'para'}],satirlar:gorunen.filter(b=>b.firmaId===f).map(b=>({personel:b.personelAd,tarih:b.cikisTarihi,durum:b.durum==='KESINLESEN'?'Kesinleşen':'Taslak',kidem:b.hesap.cikis.kidem?.net??'0',ihbar:b.hesap.cikis.ihbar?.vergi?.net??'0',net:(b.hesap.netKurus/100).toFixed(2)})),uyarilar:['Taslak kayıtlar tahakkuk ve ödeme değildir.']};
      await window.api[bicim==='excel'?'rapor:excel':'rapor:pdf'](f,r);
    }
  }catch(e){toast.error(hataMesaji(e));}};
  return <><FiltreCubugu><Input type="month" aria-label="Tazminat dönemi" className="w-44" value={donem} onChange={e=>{if(e.target.value)donemDegisti(e.target.value);}}/><Secim etiket="Durum" className="w-44" deger={filtre} bos="Tüm durumlar" degisti={setFiltre} yerTutucu="Tüm durumlar" secenekler={[{deger:'TASLAK',etiket:'Taslak'},{deger:'KESINLESEN',etiket:'Kesinleşen'}]}/>{islemIzni('rapor.indir')&&<div className="ml-auto flex gap-2"><Button size="sm" variant="outline" disabled={!gorunen.length} onClick={()=>void indir('excel')}><FileSpreadsheet/> Excel</Button><Button size="sm" variant="outline" disabled={!gorunen.length} onClick={()=>void indir('pdf')}><FileText/> PDF</Button></div>}</FiltreCubugu>
    {hata&&<div role="alert" className="text-sm text-destructive">{hata}<Button size="sm" variant="outline" onClick={()=>void yukle()}>Yeniden dene</Button></div>}
    <div className="flex min-h-96 min-w-0 flex-1 flex-col"><VeriTablosu<TazminatBordrosu> gorunumAnahtari="tazminat-bordrolari-v2" rowData={gorunen} columnDefs={kolonlar} defaultColDef={{sortable:true,filter:true,resizable:true}} getRowId={p=>String(p.data.id)} onRowDoubleClicked={p=>{if(p.data)ac(p.data);}} overlayNoRowsTemplate={bekliyor?'Yükleniyor…':'Bu dönemde kayıtlı tazminat bordrosu yok.'}/></div>
  </>;
}
