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
import type { Personel, RaporIstegi, RaporTablosu } from "../../../shared/api";
import { Secim } from "@/components/Secim";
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
import { IstenCikis } from "./personel/IstenCikis";
import { BilgiSeridi, FiltreCubugu, KpiKart, SayfaBaslik } from "./yanhaklar/YanHaklarOrtak";

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export default function TazminatSayfa() {
  const { firma } = useCalisma();
  const hesapAcik = islemIzni("cikis.oku") && islemIzni("personel.oku");
  const [sekme, setSekme] = useState("bordro");
  const [ay, setAy] = useState(() => bugun().slice(0, 7));
  const [tarih, setTarih] = useState(bugun);
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-6">
      <SayfaBaslik ikon={HandCoins} baslik="Tazminat" donem={firma ? firma.kod : "Tüm firmalar"} onizleme={false}
        aciklama="Kıdem ve ihbar ücret bordrosuna değil Tazminat Bordrosu'na girer. Kullanılmayan izin ücreti ücret bordrosundadır." />
      <Tabs value={sekme} onValueChange={setSekme} className="flex flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          {hesapAcik && <TabsTrigger value="hesap">Tazminat Hesabı</TabsTrigger>}
          <TabsTrigger value="bordro">Tazminat Bordrosu</TabsTrigger>
          <TabsTrigger value="yuk">Tazminat Yükü</TabsTrigger>
        </TabsList>
        {hesapAcik && <TabsContent value="hesap" className="flex flex-1 flex-col gap-3"><Hesap /></TabsContent>}
        <TabsContent value="bordro" className="flex flex-1 flex-col gap-3">
          <RaporGorunumu istek={ay ? { tur: "tazminat", yil: Number(ay.slice(0, 4)), ay: Number(ay.slice(5, 7)) } : null} bos="Bu ay kıdem ya da ihbar tazminatı doğan çıkış yok."
            secim={<><span className="text-muted-foreground">Çıkış ayı</span><Input type="month" aria-label="Çıkış ayı" className="h-8 w-44" value={ay} onChange={(e) => setAy(e.target.value)} /></>} />
          <BilgiSeridi>Liste, Personel &gt; İşten çıkış penceresinde kaydedilen çıkışlardan kendiliğinden dolar. Vergiler MuhSGK'ya (muhtasar) katılır; net tutar Ödemeler &gt; Finans'ta "Bordro &amp; Hukuktan Çek" deyince tazminat ödemesi olur.</BilgiSeridi>
        </TabsContent>
        <TabsContent value="yuk" className="flex flex-1 flex-col gap-3">
          <RaporGorunumu istek={tarih ? { tur: "karsilik", tarih } : null} bos="Bu tarihte çalışan yok."
            secim={<><span className="text-muted-foreground">Tarih</span><Input type="date" aria-label="Tarih" className="h-8 w-44" value={tarih} onChange={(e) => setTarih(e.target.value)} /></>} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Hesap() {
  const { firma, firmalar } = useCalisma();
  const [liste, setListe] = useState<Personel[] | null>(null);
  const [secili, setSecili] = useState<string | null>(null);
  const yukle = useCallback(async () => setListe(await window.api["kayit:liste"]("personel", firma ? { firma_id: firma.id } : {}, ["ad", "soyad"])), [firma]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  const secenekler = useMemo(() => {
    const kod = new Map(firmalar.map((f) => [f.id, f.kod]));
    return (liste ?? []).filter((p) => !p.isten_cikis || p.isten_cikis >= bugun()).map((p) => ({ deger: String(p.id), etiket: `${p.ad} ${p.soyad} · ${kod.get(p.firma_id) ?? ""}${p.sicil_no ? ` · ${p.sicil_no}` : ""}` }));
  }, [liste, firmalar]);
  const personel = liste?.find((p) => String(p.id) === secili) ?? null;
  return (
    <>
      <FiltreCubugu><span className="text-muted-foreground">Personel</span><Secim etiket="Personel" className="w-96" aramali deger={secili} degisti={setSecili} yerTutucu={liste ? "Personel seçin" : "Yükleniyor…"} secenekler={secenekler} /></FiltreCubugu>
      {personel
        ? <IstenCikis key={personel.id} acik yalnizHesap personel={personel} saltOkunur={false} />
        : <BilgiSeridi>Kişiyi, olası çıkış tarihini ve SGK çıkış kodunu seçin; kıdem, ihbar ve izin ücreti hesaplanır. Bu ekran hiçbir şey kaydetmez, kişi işten çıkmış olmaz.</BilgiSeridi>}
    </>
  );
}

function RaporGorunumu({ istek, secim, bos }: { istek: RaporIstegi | null; secim: React.ReactNode; bos: string }) {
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
  const kolonlar = useMemo<ColDef[]>(() => (rapor?.kolonlar ?? []).map((k) => ({
    field: k.alan, headerName: k.baslik, pinned: k.alan === "personel" || k.alan === "ad" ? "left" as const : undefined,
    ...(k.tur === "para"
      ? { ...SAYI_KOLONU, width: 136, valueFormatter: (p: { value: unknown }) => (p.value == null ? "" : tl(p.value as string)), comparator: (a: unknown, b: unknown) => Number(a ?? 0) - Number(b ?? 0) }
      : k.tur === "sayi" ? { ...SAYI_KOLONU, width: 100 }
      : k.tur === "tarih" ? { ...ORTA_KOLON, width: 124, valueFormatter: (p: { value: unknown }) => (p.value ? tarihGoster(String(p.value)) : "") }
      : { minWidth: k.alan === "not" ? 280 : 120, flex: 1 }),
  })), [rapor]);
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
