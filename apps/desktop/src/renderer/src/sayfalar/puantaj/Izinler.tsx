/**
 * Puantajdaki izin, rapor ve devamsızlık günlerinden bulunan dönemler: üstte bildirim, tıklanınca onay listesi.
 * Onaylanan dönem İzin & Avans'a kayıt olur; yok sayılan bir daha sorulmaz (listeden geri alınabilir).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, GridApi, RowSelectionOptions } from "ag-grid-community";
import { BellRing, CalendarCheck } from "lucide-react";
import { toast } from "sonner";
import { IZIN_TURU_ADI, type PuantajIzinOnerisi } from "../../../../shared/api";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { GUN_KODLARI } from "@bordro/db/puantaj-hesap";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";

type Oneri = PuantajIzinOnerisi;
const anahtar = (o: Oneri) => `${o.kisiId}|${o.tur}|${o.baslangic}|${o.bitis}`;
const DURUM_ADI: Record<Oneri["durum"], string> = { "YENİ": "Hazır", "ÇAKIŞMA": "Çakışıyor", "KİLİTLİ": "Ay kilitli", "EŞLEŞMEMİŞ": "Kart eşleşmemiş", "YOK SAYILDI": "Yok sayıldı" };
const durumMetni = (o: Oneri) => (o.durum === "YENİ" && o.uyari ? "Süreyi aşıyor" : o.durum === "YENİ" && !o.isbasi ? "İşbaşı görünmüyor" : DURUM_ADI[o.durum]);
const varsayilan: ColDef = { sortable: true, filter: true, resizable: true, suppressMovable: true };
const tarihKolonu = (field: "baslangic" | "bitis" | "isbasi", headerName: string): ColDef<Oneri> =>
  ({ field, headerName, width: 108, ...ORTA_KOLON, valueFormatter: (p) => (p.value ? tarihGoster(p.value as string) : "") });

export function PuantajIzinleri() {
  const { firma } = useCalisma();
  const [liste, setListe] = useState<Oneri[]>([]);
  const [acik, setAcik] = useState(false);
  const firmaId = firma?.id ?? null;
  const istek = useRef(0);
  const yenile = useCallback(async () => {
    const no = ++istek.current;
    const l = await window.api["puantaj:izinOnerileri"](firmaId).catch(() => [] as Oneri[]);
    if (no === istek.current) setListe(l);
  }, [firmaId]);
  useEffect(() => { void yenile(); }, [yenile]);
  useVeriTazele(yenile);

  if (!liste.length) return null;
  const bekleyen = liste.filter((o) => o.durum === "YENİ").length;
  return (
    <>
      <button
        type="button" onClick={() => setAcik(true)} data-puantaj-izin
        className={cn("flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold",
          bekleyen ? "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300" : "text-muted-foreground hover:text-foreground")}
        title="Puantajda Yİ, Aİ, R, Üİ, DZ, Dİ, Cİ ve Eİ yazan günlerden bulunan, izin kaydı olmayan dönemler"
      >
        {bekleyen ? <><BellRing className="size-3.5" /> Puantajda {bekleyen} izin bulundu, onay bekliyor</> : <><CalendarCheck className="size-3.5" /> Puantajdan bulunan izinler ({liste.length})</>}
      </button>
      {acik && <IzinPenceresi liste={liste} cokFirma={!firma} kapat={() => setAcik(false)} yenile={yenile} />}
    </>
  );
}

function IzinPenceresi({ liste, cokFirma, kapat, yenile }: { liste: Oneri[]; cokFirma: boolean; kapat: () => void; yenile: () => Promise<void> }) {
  const saltOkunur = useSaltOkunur() || !islemIzni("puantaj.yaz") || !islemIzni("izin.ekle");
  const [yokSayilan, setYokSayilan] = useState(false);
  const [suruyor, setSuruyor] = useState(false);
  const [secilen, setSecilen] = useState<Oneri[]>([]);
  const izgara = useRef<GridApi<Oneri> | null>(null);
  /** Kullanıcının elle değiştirdiği işaretler; liste yenilenince korunur */
  const elle = useRef(new Map<string, boolean>());
  const satirlar = useMemo(() => liste.filter((o) => (o.durum === "YOK SAYILDI") === yokSayilan), [liste, yokSayilan]);
  const yokSayilanSayisi = liste.filter((o) => o.durum === "YOK SAYILDI").length;
  const secilebilir = (o: Oneri) => !saltOkunur && (o.durum === "YENİ" || o.durum === "YOK SAYILDI");

  /** Yalnız ekrandaki (süzgece uyan) satırlar işlenir */
  const topla = () => {
    const l: Oneri[] = [];
    izgara.current?.forEachNodeAfterFilter((n) => { if (n.data && n.isSelected()) l.push(n.data); });
    setSecilen(l);
  };
  const secimiUygula = () => {
    // İşbaşısı görünmeyen izin sürüyor olabilir, yasal süreyi aşan kontrol ister: kendiliğinden işaretlenmez
    izgara.current?.forEachNode((n) => n.setSelected(!!n.data && secilebilir(n.data) && (elle.current.get(anahtar(n.data)) ?? (n.data.durum === "YENİ" && !!n.data.isbasi && !n.data.uyari)), false, "api"));
    topla();
  };
  const secimAyari = useMemo<RowSelectionOptions<Oneri>>(() => ({
    mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: false,
    isRowSelectable: (n) => !!n.data && !saltOkunur && (n.data.durum === "YENİ" || n.data.durum === "YOK SAYILDI"),
  }), [saltOkunur]);

  const karar = async (k: "ONAY" | "RET" | null) => {
    setSuruyor(true);
    try {
      const r = await window.api["puantaj:izinKarar"](secilen.map(({ kisiId, tur, baslangic, bitis }) => ({ kisiId, tur, baslangic, bitis })), k);
      if (r.islenen) toast.success(k === "ONAY" ? `${r.islenen} izin kaydedildi` : k === "RET" ? `${r.islenen} izin yok sayıldı` : `${r.islenen} izin yeniden listeye alındı`);
      if (r.atlanan.length) toast.warning(`${r.atlanan.length} izin aktarılmadı. ${r.atlanan[0]!.ad}: ${r.atlanan[0]!.neden}`);
      elle.current.clear();
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSuruyor(false);
    }
  };

  const kolonlar = useMemo<ColDef<Oneri>[]>(() => [
    ...(cokFirma ? [{ field: "firmaKod", headerName: "Firma", width: 88, ...LISTE_SUZGEC } satisfies ColDef<Oneri>] : []),
    { field: "sicil", headerName: "Sicil", width: 76, ...ORTA_KOLON },
    { field: "ad", headerName: "Ad soyad", width: 170 },
    { field: "lokasyon", headerName: "Lokasyon", width: 130, ...LISTE_SUZGEC },
    { headerName: "Tür", width: 150, ...LISTE_SUZGEC, valueGetter: (p) => (p.data!.tur === "MAZERET" ? GUN_KODLARI[p.data!.kod] : IZIN_TURU_ADI[p.data!.tur]) },
    tarihKolonu("baslangic", "Başlangıç"), tarihKolonu("bitis", "Bitiş"), tarihKolonu("isbasi", "İşbaşı"),
    { field: "gun", headerName: "Gün", width: 66, ...SAYI_KOLONU },
    {
      headerName: "Durum", width: 140, ...LISTE_SUZGEC, valueGetter: (p) => durumMetni(p.data!),
      cellClass: (p) => (p.data!.durum === "YENİ" && p.data!.isbasi && !p.data!.uyari ? "" : "text-amber-700 dark:text-amber-400"),
    },
    { headerName: "Not", flex: 1, minWidth: 180, valueGetter: (p) => p.data!.neden ?? p.data!.uyari ?? (p.data!.arada ? `Arada: ${p.data!.arada}` : ""), tooltipValueGetter: (p) => p.value as string },
  ], [cokFirma]);

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex h-[85vh] flex-col sm:max-w-[min(1240px,95vw)]">
        <DialogHeader>
          <DialogTitle>Puantajdan bulunan izinler</DialogTitle>
          <DialogDescription>
            Rapor, ücretsiz izin ve devamsızlık onaylanınca prim gününden düşer; yalnız kod yazan günler sayılır, aradaki tatil düşmez. Yıllık ve alacak izni aradaki tek gün ya da tatil bölmez.
            Babalık, cenaze ve evlilik izni ücretlidir; yasal süreyi (10, 3 ve 3 gün) aşan satır işaretsiz gelir. İşbaşı, izinden sonra basımı olan ilk gündür;
            görünmüyorsa izin sürüyor olabilir, bu satırlar işaretsiz gelir.
          </DialogDescription>
        </DialogHeader>
        <VeriTablosu<Oneri>
          baslik="Puantajdan bulunan izinler" aramaYerTutucu="Ad, sicil, lokasyon ara…"
          rowData={satirlar} columnDefs={kolonlar} defaultColDef={varsayilan} getRowId={(p) => anahtar(p.data)}
          rowSelection={secimAyari} tooltipShowDelay={400}
          onGridReady={(e) => { izgara.current = e.api; }}
          onFirstDataRendered={secimiUygula} onRowDataUpdated={secimiUygula} onFilterChanged={topla} onSelectionChanged={topla}
          onRowSelected={(e) => { if (e.data && !e.source.startsWith("api") && e.source !== "rowDataChanged") elle.current.set(anahtar(e.data), !!e.node.isSelected()); }}
          overlayNoRowsTemplate={yokSayilan ? "Yok sayılan izin yok" : "Bekleyen izin yok"}
        />
        <DialogFooter className="items-center sm:justify-between">
          <label className="flex items-center gap-1.5 text-sm">
            <Checkbox checked={yokSayilan} onCheckedChange={(v) => { elle.current.clear(); setYokSayilan(v === true); }} /> Yok sayılanlar ({yokSayilanSayisi})
          </label>
          <div className="flex gap-2">
            <Button variant="outline" onClick={kapat}>Kapat</Button>
            {!saltOkunur && (yokSayilan
              ? <Button disabled={suruyor || !secilen.length} onClick={() => void karar(null)}>Listeye geri al ({secilen.length})</Button>
              : <>
                <Button variant="outline" disabled={suruyor || !secilen.length} onClick={() => void karar("RET")}>Yok say</Button>
                <Button disabled={suruyor || !secilen.length} onClick={() => void karar("ONAY")}>Onayla, izinlere aktar ({secilen.length})</Button>
              </>)}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
