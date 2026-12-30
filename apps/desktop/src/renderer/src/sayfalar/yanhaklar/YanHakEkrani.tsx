/** Yan Haklar ekranlarının ortak gövdesi: ay seçimi, sekmeler, özet kartları, tablo, form ve işlemler. Ne gösterileceği `yanHakGorunum.ts` tanımındadır. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FileUp, Plus, type LucideIcon } from "lucide-react";
import type { ColDef } from "ag-grid-community";
import type { YanHakAyi } from "@bordro/db/yan-hak-kayit";
import { Onay } from "@/components/Onay";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, tarihGoster } from "@/lib/dogrulama";
import { AY_ADI } from "@/lib/donem";
import { SAYI_KOLONU } from "@/lib/grid";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { YanHakExcel } from "./YanHakExcel";
import { YanHakFormu, type YhFormIstegi } from "./YanHakFormu";
import { BilgiSeridi, DurumRozeti, KpiKart, SayfaBaslik } from "./YanHaklarOrtak";
import { firmayaSuz, type YhEkran, type YhIslem, type YhSatir } from "./yanHakGorunum";

// Ay, yan hak ekranları arasında geçerken korunur; oturumluktur
let sonDonem = "";
const buAy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

export function YanHakEkrani({ ekran, ikon }: { ekran: YhEkran; ikon: LucideIcon }) {
  const { firma } = useCalisma();
  const salt = useSaltOkunur();
  const [donem, setDonem] = useState(() => sonDonem || buAy());
  const [ham, setHam] = useState<YanHakAyi | null>(null);
  const [sira, setSira] = useState(0);
  const [secili, setSecili] = useState<YhSatir[]>([]);
  const [form, setForm] = useState<YhFormIstegi | null>(null);
  const [excel, setExcel] = useState(false);
  const [sil, setSil] = useState<YhSatir | null>(null);
  const [onay, setOnay] = useState<YhIslem | null>(null);
  const [yil, ay] = donem.split("-").map(Number) as [number, number];
  const yukle = useCallback(async () => { try { setHam(await window.api["yanhak:ay"](yil, ay)); } catch (e) { toast.error(hataMesaji(e)); } }, [yil, ay]);
  useEffect(() => { sonDonem = donem; void yukle(); }, [donem, yukle]);
  useVeriTazele(yukle);

  const v = useMemo(() => (ham && ham.yil === yil && ham.ay === ay ? firmayaSuz(ham, firma?.id ?? null) : null), [ham, yil, ay, firma]);
  const s = ekran.sekmeler[sira]!;
  const satirlar = useMemo(() => (v ? s.satirlar(v) : []), [v, s]);
  // Tablo, seçimi satır kimliğiyle korur; düğmeler de aynı seçimin güncel satırlarını görsün
  useEffect(() => setSecili((o) => (o.length ? satirlar.filter((r) => o.some((x) => x.anahtar === r.anahtar)) : o)), [satirlar]);
  useEffect(() => setSecili([]), [sira]);
  const kolonlar = useMemo(() => s.kolonlar.map(([headerName, alan, tur]): ColDef<YhSatir> => ({
    headerName, colId: alan, minWidth: /^(Personel|Zimmetli)/.test(headerName) ? 170 : headerName === "Dönem" || headerName === "Sözleşme" ? 175 : alan === "hesap" ? 210 : ["Firma", "Sicil"].includes(headerName) ? 80 : 90, flex: tur ? undefined : /^(Personel|Zimmetli)/.test(headerName) ? 2 : 1, width: tur === "durum" ? 190 : 130,
    valueGetter: (p) => p.data?.h[alan] ?? null,
    ...(tur === "kurus" ? { ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) } : tur === "sayi" ? SAYI_KOLONU : tur === "tarih" ? { valueFormatter: (p) => tarihGoster(p.value) }
      : tur === "durum" ? { cellRenderer: (p: { value: string; data?: YhSatir }) => <DurumRozeti ton={p.data?.ton}>{p.value}</DurumRozeti> } : {}),
  })), [s]);

  const calistir = async (i: YhIslem) => { if (!v) return; try { toast.success(await i.calis(v, secili), { duration: 10000 }); await yukle(); } catch (e) { toast.error(hataMesaji(e), { duration: 12000 }); } };
  const duzenle = (r: YhSatir) => { if (!salt && r.kayit && r.tablo && r.id) setForm({ tablo: r.tablo, ad: s.ad, id: r.id, ilk: r.kayit }); };
  const silinecek = async () => { if (!sil?.tablo || !sil.id) return; try { await window.api["yanhak:sil"](sil.tablo, sil.id); toast.success("Silindi"); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } };
  const islemler = salt ? [] : (s.islemler ?? []).filter((i) => !i.izin || islemIzni(i.izin));
  const tek = secili.length === 1 && secili[0]!.kayit ? secili[0]! : null;
  const cokluSecim = islemler.some((i) => !i.genel);

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik ikon={ikon} baslik={ekran.baslik} aciklama={ekran.aciklama} onizleme={false} donem={`${AY_ADI[ay - 1]} ${yil}`}
        aksiyonlar={<>
          <Input type="month" aria-label="Ay" className="h-8 w-40" value={donem} onChange={(e) => e.target.value && setDonem(e.target.value)} />
          {!salt && s.excel && <Button size="sm" variant="outline" onClick={() => setExcel(true)}><FileUp className="size-3.5" /> Excel'den al</Button>}
          {!salt && s.yeni?.map((y, i) => <Button key={y.ad} size="sm" variant={i ? "outline" : "default"} disabled={!v} onClick={() => setForm({ tablo: y.tablo, ad: y.ad, id: null, ilk: { ...(firma ? { firma_id: firma.id } : {}), ...(tek && y.tablo !== tek.tablo ? { varlik_id: tek.tablo === "varlik" ? tek.id : undefined } : {}) }, sabit: y.sabit })}><Plus className="size-3.5" /> {y.ad}</Button>)}
          {islemler.filter((i) => i.genel).map((i) => <Button key={i.ad} size="sm" disabled={!v} onClick={() => setOnay(i)}>{i.ad}</Button>)}
        </>} />
      <Tabs value={String(sira)} onValueChange={(x) => setSira(Number(x))}><TabsList className="w-fit">{ekran.sekmeler.map((x, i) => <TabsTrigger key={x.ad} value={String(i)}>{x.ad}</TabsTrigger>)}</TabsList></Tabs>
      {v && s.kpi && <div className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">{s.kpi(v).map((k) => <KpiKart key={k.etiket} {...k} />)}</div>}
      {s.not && <BilgiSeridi>{s.not}</BilgiSeridi>}
      {!!v?.uyarilar.length && <BilgiSeridi>{v.uyarilar.join(" ")}</BilgiSeridi>}
      <VeriTablosu<YhSatir>
        key={s.ad} gorunumAnahtari={s.ad} baslik={s.ad} rowData={v ? satirlar : undefined} columnDefs={kolonlar} getRowId={(p) => p.data.anahtar} sinif="min-h-0 flex-1"
        defaultColDef={{ sortable: true, filter: true, resizable: true }}
        rowSelection={cokluSecim ? { mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: true } : { mode: "singleRow", checkboxes: false, enableClickSelection: true }}
        onSelectionChanged={(e) => setSecili(e.api.getSelectedRows())} onRowDoubleClicked={(e) => e.data && duzenle(e.data)} overlayNoRowsTemplate={s.bos}
        araclar={!salt && <>
          {satirlar.some((r) => r.kayit) && <><Button size="sm" variant="outline" className="h-7" disabled={!tek} onClick={() => tek && duzenle(tek)}>Düzenle</Button><Button size="sm" variant="ghost" className="h-7" disabled={!tek} onClick={() => setSil(tek)}>Sil</Button></>}
          {islemler.filter((i) => !i.genel).map((i) => <Button key={i.ad} size="sm" variant="outline" className="h-7" disabled={!secili.length} onClick={() => (i.onay ? setOnay(i) : void calistir(i))}>{i.ad}</Button>)}
        </>} />
      {form && v && <YanHakFormu istek={form} v={v} kapat={() => setForm(null)} bitti={yukle} />}
      {excel && s.excel && <YanHakExcel tur={s.excel} kapat={() => setExcel(false)} bitti={yukle} />}
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Kayıt silinsin mi?" aciklama="Silinen kayıt denetim izinde kalır. Hak sona erdiyse silmek yerine bitiş tarihi verin." onayla={silinecek} />
      <Onay acik={!!onay} kapat={() => setOnay(null)} baslik={onay?.ad ?? ""} aciklama={<>{onay?.onay}{ham && onay?.ozet && <b className="mt-2 block">{onay.ozet(ham)}</b>}{secili.length > 0 && !onay?.genel && <b className="mt-2 block">{secili.length} kayıt seçili.</b>}</>} onayMetni="Onayla" onayla={() => (onay ? calistir(onay) : undefined)} />
    </div>
  );
}
