/**
 * Tazminat (Bordro grubu): işten çıkışta doğan kıdem ve ihbarın ücret bordrosundan ayrı akışı.
 * - Tazminat Hesabı: kişi seçilir, olası çıkışın tutarları görülür; hiçbir şey kaydedilmez.
 * - Tazminat Bordrosu: seçilen ayda çıkanların kıdem ve ihbarı, vergileri, neti; dosyalar firma başına ayrıdır.
 * - Tazminat Yükü: bugün herkes çıkarılsa doğacak kıdem, ihbar ve izin yükü.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { FileSpreadsheet, FileText, HandCoins, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { TazminatBordrosu, RaporIstegi, RaporTablosu } from "../../../shared/api";

import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji, tl } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { tazminatDosyalari } from "@/lib/tazminat-cikti";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../calisma";
import { TazminatCalisma, TazminatBordrolari } from "./tazminat/TazminatCalisma";
import { BilgiSeridi, FiltreCubugu, KpiKart, SayfaBaslik } from "./yanhaklar/YanHaklarOrtak";

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export default function TazminatSayfa() {
  const { firma } = useCalisma();
  const hesapAcik = islemIzni("cikis.oku") && islemIzni("personel.oku");
  const [sekme, setSekme] = useState("bordro");
  const [kayit, setKayit] = useState<TazminatBordrosu | null>(null);
  const [yeniNo, setYeniNo] = useState(0);
  const [kirli,setKirli] = useState(false);
  const ayrilabilir=()=>!kirli||confirm("Kaydedilmemiş hesap değişiklikleri var. Çalışma bırakılsın mı?");
  const [ay, setAy] = useState(() => bugun().slice(0, 7));
  const [tarih, setTarih] = useState(bugun);
  const [duzenleniyor,setDuzenleniyor]=useState(false);
  const eskiAc=async(personelId:number,tarih:string)=>{
    if(!ayrilabilir()||!confirm('Kayıt taslağa alınacak. Ödenmemiş tazminat ve arabulucu ödeme planları iptal edilip bağlı anlaşma yeniden düzenlemeye açılacak. Devam edilsin mi?'))return;
    setDuzenleniyor(true);
    try {const b=await window.api['tazminat:eskiTaslak'](personelId,tarih);setKirli(false);setKayit(b);setSekme('hesap');toast.success('Kayıt düzenlenebilir taslak olarak açıldı');}
    catch(e){toast.error(hataMesaji(e));}finally{setDuzenleniyor(false);}
  };
  return (
    <div className="flex h-full min-w-0 flex-col gap-3 overflow-auto p-6">
      <SayfaBaslik ikon={HandCoins} baslik="Tazminat" donem={firma ? firma.kod : "Tüm firmalar"} onizleme={false}
        aciklama="Planlanan veya gerçekleşen çıkışlar için düzenlenebilir kıdem ve ihbar bordroları. Taslak hazırlayın, kontrol edip kesinleştirin." />
      <Tabs value={sekme} onValueChange={setSekme} className="flex min-w-0 flex-1 flex-col gap-3">
        <TabsList className="max-w-full w-fit justify-start overflow-x-auto overflow-y-hidden">
          {hesapAcik && <TabsTrigger value="hesap">Tazminat Hesabı</TabsTrigger>}
          <TabsTrigger value="bordro">Tazminat Bordroları</TabsTrigger>
          <TabsTrigger value="tahakkuk">Tahakkuk dökümü</TabsTrigger>
          <TabsTrigger value="yuk">Tazminat Yükü</TabsTrigger>
        </TabsList>
        {hesapAcik && <TabsContent forceMount value="hesap" className="flex flex-1 flex-col gap-3 data-[state=inactive]:hidden"><TazminatCalisma key={`${kayit?.id ?? "yeni"}-${kayit?.surum ?? yeniNo}`} silindi={()=>{setKirli(false);setKayit(null);setYeniNo(n=>n+1);setSekme("bordro");}} kirliDegisti={setKirli} kayit={kayit} yeni={() => { if(!ayrilabilir())return;setKirli(false);setKayit(null);setYeniNo(n=>n+1); }} kaydedildi={b=>{setKirli(false);setKayit(b);setAy(b.cikisTarihi.slice(0,7));}} /></TabsContent>}
        <TabsContent value="bordro" className="flex flex-1 flex-col gap-3"><TazminatBordrolari donem={ay} donemDegisti={setAy} ac={b=>{if(!ayrilabilir())return;setKirli(false);setKayit(b);setSekme("hesap");}} /></TabsContent>
        <TabsContent value="tahakkuk" className="flex flex-1 flex-col gap-3">
          <RaporGorunumu duzenle={hesapAcik&&islemIzni("cikis.yaz")&&islemIzni("bordro.yaz")&&islemIzni("alan.ucret.degistir")?(pid,t)=>{void eskiAc(pid,t);}:undefined} duzenleniyor={duzenleniyor} istek={ay ? { tur: "tazminat", yil: Number(ay.slice(0, 4)), ay: Number(ay.slice(5, 7)) } : null} bos="Bu ay kıdem ya da ihbar tazminatı doğan çıkış yok."
            secim={<><span className="text-muted-foreground">Çıkış ayı</span><Input type="month" aria-label="Çıkış ayı" className="h-8 w-44" value={ay} onChange={(e) => setAy(e.target.value)} /></>} />
          <BilgiSeridi>Eski çıkış kayıtları sizin tarafınızdan kesinleştirilmiş sayılmaz; onay durumu sütununda ayrılır. Satırdaki Düzenle ile taslağa alabilir, hesap ekranında değiştirebilir veya silebilirsiniz. Kesinleşen kayıtlar vergi ve ödeme planına kaynak olur; plan oluşması ödeme yapıldığı anlamına gelmez. Vergiler MuhSGK'ya (muhtasar) katılır; net tutar Ödemeler &gt; Finans'ta "Bordro &amp; Hukuktan Çek" ile ödeme planına alınır. Ödeme, Finans hareketi kaydedilince gerçekleşir.</BilgiSeridi>
        </TabsContent>
        <TabsContent value="yuk" className="flex flex-1 flex-col gap-3">
          <RaporGorunumu istek={tarih ? { tur: "karsilik", tarih } : null} bos="Bu tarihte çalışan yok."
            secim={<><span className="text-muted-foreground">Tarih</span><Input type="date" aria-label="Tarih" className="h-8 w-44" value={tarih} onChange={(e) => setTarih(e.target.value)} /></>} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RaporGorunumu({ istek, secim, bos, duzenle, duzenleniyor }: { duzenle?:(pid:number,tarih:string)=>void; duzenleniyor?:boolean; istek: RaporIstegi | null; secim: React.ReactNode; bos: string }) {
  const { firma, firmalar } = useCalisma();
  const firmaId = firma?.id ?? null;
  const [rapor, setRapor] = useState<RaporTablosu | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const no = useRef(0);
  const anahtar = JSON.stringify(istek);
  const yukle = useCallback(async () => {
    const i = JSON.parse(anahtar) as RaporIstegi | null, bu = ++no.current;
    setRapor(null); setHata(null); setYukleniyor(!!i); // önceki ayın ya da firmanın tablosu ekranda kalmasın
    if (!i) return;
    try {
      const r = await window.api["rapor:getir"](firmaId, i);
      if (bu === no.current) setRapor(r);
    } catch (e) {
      if (bu === no.current) setHata(hataMesaji(e));
    } finally { if (bu === no.current) setYukleniyor(false); }
  }, [firmaId, anahtar]);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  const kolonlar = useMemo<ColDef[]>(() => [...(rapor?.kolonlar ?? []).map((k) => ({
    field: k.alan, headerName: k.baslik, pinned: k.alan === "personel" || k.alan === "ad" ? "left" as const : undefined,
    ...(k.tur === "para"
      ? { ...SAYI_KOLONU, width: 136, valueFormatter: (p: { value: unknown }) => (p.value == null ? "" : tl(p.value as string)), comparator: (a: unknown, b: unknown) => Number(a ?? 0) - Number(b ?? 0) }
      : k.tur === "sayi" ? { ...SAYI_KOLONU, width: 100 }
      : k.tur === "tarih" ? { ...ORTA_KOLON, width: 124, valueFormatter: (p: { value: unknown }) => (p.value ? tarihGoster(String(p.value)) : "") }
      : { minWidth: k.alan === "not" ? 280 : 120, flex: 1 }),
  })), ...(duzenle?[{headerName:'İşlem',width:130,pinned:'right' as const,sortable:false,filter:false,cellRenderer:(p:{data?:Record<string,unknown>;node:{rowPinned?:string|null}})=>p.data&&!p.node.rowPinned?<Button size="sm" variant="ghost" disabled={duzenleniyor} onClick={()=>duzenle(Number(p.data!.personelId),String(p.data!.cikis))}>Düzenle</Button>:null}]:[])], [rapor,duzenle,duzenleniyor]);
  const cikti = async (bicim: "excel" | "pdf") => {
    if (!rapor || !istek) return;
    setMesgul(true);
    try {
      const yollar = istek.tur === "tazminat"
        ? await tazminatDosyalari({ bicim, firmaId, firmalar, getir: (f) => window.api["rapor:getir"](f, istek) })
        : [await window.api[bicim === "excel" ? "rapor:excel" : "rapor:pdf"](firmaId, rapor)].filter((x): x is string => !!x);
      if (yollar.length) toast.success(yollar.length === 1 ? "Dosya kaydedildi" : `${yollar.length} firma için ayrı dosya kaydedildi`);
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const bosMu = !rapor?.satirlar.length;
  return (
    <>
      <FiltreCubugu>
        {secim}
        {islemIzni("rapor.indir") && (
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" disabled={bosMu || mesgul} onClick={() => void cikti("excel")}><FileSpreadsheet /> Excel</Button>
            <Button size="sm" variant="outline" disabled={bosMu || mesgul} onClick={() => void cikti("pdf")}><FileText /> PDF</Button>
          </div>
        )}
      </FiltreCubugu>
      {!bosMu && !!rapor?.kpiler?.length && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-5">{rapor.kpiler.map((k) => <KpiKart key={k.etiket} etiket={k.etiket} deger={k.deger} alt={k.alt} />)}</div>}
      {!bosMu && !!rapor?.uyarilar.length && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          {rapor.uyarilar.map((u) => <div key={u} className="flex gap-1.5"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{u}</div>)}
        </div>
      )}
      {hata && (
        <div role="alert" className="flex items-center gap-3 rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
          Liste alınamadı: {hata} <Button size="sm" variant="outline" onClick={() => void yukle()}>Yeniden dene</Button>
        </div>
      )}
      <div className="flex min-h-80 flex-1 flex-col">
        <VeriTablosu gorunumAnahtari={`tazminat-${istek?.tur ?? ""}`} baslik={rapor?.baslik ?? "Tazminat"} rowData={rapor?.satirlar ?? []} columnDefs={kolonlar}
          defaultColDef={{ sortable: true, filter: true, resizable: true }} pinnedBottomRowData={!bosMu && rapor?.toplam ? [rapor.toplam] : []}
          getRowStyle={(p) => (p.node.rowPinned ? { fontWeight: 600 } : undefined)} overlayNoRowsTemplate={hata ? "Liste alınamadı." : yukleniyor ? "Yükleniyor…" : istek ? bos : "Önce dönem seçin."} />
      </div>
    </>
  );
}
