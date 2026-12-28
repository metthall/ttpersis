/** Ortak AG Grid kapsayıcısı: araç çubuğu, Türkçe arama, kayan süzgeç satırı, sütun seçici, yoğunluk, kopyalama ve tek pop-up Genişlet. */
import { useOlcek } from "@/lib/olcek";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEventHandler,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { GorselKopya, type GorselVerisi } from "./GorselKopya";
import { useHucreAraligi } from "./hucreAraligi";
import { AgGridReact, type AgGridReactProps } from "ag-grid-react";
import type {
  CellContextMenuEvent,
  ColDef,
  ColGroupDef,
  ColTypeDefs,
  ColumnVisibleEvent,
  FilterChangedEvent,
  GridApi,
  GridPreDestroyedEvent,
  GridReadyEvent,
  IRowNode,
  ModelUpdatedEvent,
} from "ag-grid-community";
import { toast } from "sonner";
import {
  ArrowDownAZ,
  ArrowLeftRight,
  ArrowUpAZ,
  Check,
  Columns3,
  Copy,
  EyeOff,
  Filter,
  FilterX,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  RotateCcw,
  Rows3,
  Search,
  Table2,
  X,
} from "lucide-react";
import {
  GRID_KOLON_TIPLERI,
  yogunlukAyari,
  gridHizliAramaAyarlari,
  gridTemaOlustur,
  gridYerel,
  kolonlariNormalle,
  sutunlariIcerigeSigdir,
  tabloYogunlukDegistir,
  trAramaMetni,
  useTabloYogunluk,
  type TabloYogunluk,
} from "@/lib/grid";
import { cn } from "@/lib/utils";
import { kolonImzasi, useGorunumBagla } from "@/lib/gorunum-tablo";
import { ModulBaglami } from "../uygulama";
import { sagTikIslendi, useSagTik, type SagTikOgesi } from "./SagTikMenusu";
import { kolonlaraIkonEkle } from "./TabloBaslik";
import { BOS_DEGER, ListeSuzgeci } from "./TabloSuzgeci";

const YOGUNLUK_SIRASI: TabloYogunluk[] = ["kompakt", "standart", "rahat"];

type KasaProps = HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | number | boolean | undefined>;

export interface SatirMenuBaglami<TData> {
  satir: TData;
  seciliSatirlar: TData[];
  colId: string;
  deger: unknown;
  bicimliDeger: string;
  api: GridApi<TData>;
}

export interface VeriTablosuProps<TData = unknown> extends Omit<AgGridReactProps<TData>, "theme" | "localeText" | "columnDefs"> {
  columnDefs: Array<ColDef<TData> | ColGroupDef<TData>>;
  baslik?: string;
  altBaslik?: string;
  arama?: string;
  aramaDegisti?: (yeni: string) => void;
  aramaGizle?: boolean;
  aramaYerTutucu?: string;
  araclar?: ReactNode;
  suzgecteBasla?: boolean;
  aracCubuguGizle?: boolean;
  sinif?: string;
  kapsayiciOzellik?: KasaProps;
  gridRef?: RefObject<AgGridReact<TData> | null>;
  onPaste?: ClipboardEventHandler<HTMLDivElement>;
  satirMenusu?: (baglam: SatirMenuBaglami<TData>) => SagTikOgesi[];
  /** Araç çubuğundaki kayıt sayısına girmeyen satırlar (ör. grup başlığı) için false döner. */
  satirSayilir?: (satir: TData) => boolean;
  /** Görünüm kaydı için tablo adı (aynı modülde sütun kümesi aynı olan iki tablo varsa ayırır). */
  gorunumAnahtari?: string;
}

interface AktifSuzgecCipi {
  colId: string;
  baslik: string;
  ozet: string;
}

interface SutunBilgisi {
  colId: string;
  baslik: string;
  gorunur: boolean;
}

function suzgecModelOzet(model: unknown): string {
  if (!model || typeof model !== "object") return "Etkin";
  const m = model as Record<string, unknown>;
  if (Array.isArray(m.values)) {
    if (m.values.length === 0) return "Hiçbiri";
    if (m.values.length === 1) return String(m.values[0]);
    return `${m.values.length} seçili`;
  }
  if (m.filterType === "number" || m.filterType === "text") {
    const tipMap: Record<string, string> = {
      contains: "içerir",
      notContains: "içermez",
      equals: "=",
      notEqual: "≠",
      startsWith: "başlar",
      endsWith: "biter",
      greaterThan: ">",
      greaterThanOrEqual: "≥",
      lessThan: "<",
      lessThanOrEqual: "≤",
      inRange: "aralık",
      blank: "boş",
      notBlank: "dolu",
    };
    const t = typeof m.type === "string" ? (tipMap[m.type] ?? m.type) : "";
    if (m.type === "blank" || m.type === "notBlank") return t;
    if (m.type === "inRange" && m.filter != null && m.filterTo != null) return `${String(m.filter)}–${String(m.filterTo)}`;
    if (m.filter != null) return `${t ? `${t} ` : ""}${String(m.filter)}`;
  }
  if (m.operator && Array.isArray(m.conditions)) {
    return `${m.conditions.length} koşul`;
  }
  return "Etkin";
}

function sutunBasligiBul<TData>(api: GridApi<TData>, colId: string): string {
  const col = api.getColumn(colId);
  if (!col) return colId;
  const def = col.getColDef();
  return def.headerName?.trim() || colId;
}

export function VeriTablosu<TData = unknown>({
  columnDefs,
  baslik,
  altBaslik,
  arama,
  aramaDegisti,
  aramaGizle = false,
  aramaYerTutucu = "Tabloda ara…",
  araclar,
  suzgecteBasla = false,
  aracCubuguGizle = false,
  sinif,
  kapsayiciOzellik,
  gridRef,
  onPaste,
  satirMenusu,
  onCellContextMenu: disOnCellContextMenu,
  defaultColDef: disDefaultColDef,
  columnTypes: disColumnTypes,
  quickFilterText,
  onGridReady,
  satirSayilir,
  onGridPreDestroyed,
  onFilterChanged,
  onModelUpdated,
  onColumnVisible,
  floatingFiltersHeight,
  groupHeaderHeight,
  popupParent,
  gorunumAnahtari,
  ...gridProps
}: VeriTablosuProps<TData>) {
  const icGridRef = useRef<AgGridReact<TData> | null>(null);
  const apiRef = useRef<GridApi<TData> | null>(null);
  const sutunPanelRef = useRef<HTMLDivElement>(null);
  const gridKapsayiciRef = useRef<HTMLDivElement>(null);
  const satirMenusuRef = useRef(satirMenusu);
  satirMenusuRef.current = satirMenusu;
  const satirSayilirRef = useRef(satirSayilir);
  satirSayilirRef.current = satirSayilir;
  const { ac: sagTikAc } = useSagTik();

  const [genis, setGenis] = useState(false);
  const [suzgecAcik, setSuzgecAcik] = useState(suzgecteBasla);
  const [icAra, setIcAra] = useState("");
  const [sutunAcik, setSutunAcik] = useState(false);
  const [sutunAra, setSutunAra] = useState("");
  const [sutunlar, setSutunlar] = useState<SutunBilgisi[]>([]);
  const [satirDurumu, setSatirDurumu] = useState({ toplam: 0, gorunen: 0 });
  const [aktifSuzgecler, setAktifSuzgecler] = useState<AktifSuzgecCipi[]>([]);

  const [apiHazir, setApiHazir] = useState(false);
  const [gorsel, setGorsel] = useState<GorselVerisi | null>(null);
  const aralikTemizleRef = useRef<() => void>(() => undefined);
  const aralik = useHucreAraligi<TData>(gridKapsayiciRef, apiRef, Boolean(gridProps.rowSelection));

  aralikTemizleRef.current = aralik.temizle;
  const yogunluk = useTabloYogunluk();
  const olcek = useOlcek();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ölçek değişince tema yeniden kurulur
  const tema = useMemo(() => gridTemaOlustur(yogunluk, true), [yogunluk, olcek]);
  const etkinYogunluk = yogunlukAyari(yogunluk);

  const disAramaYonetimli = arama !== undefined && aramaDegisti !== undefined;
  const etkinArama = disAramaYonetimli ? arama : icAra;
  const aramaGuncelle = useCallback((v: string) => {
    if (aramaDegisti) aramaDegisti(v);
    if (!disAramaYonetimli) setIcAra(v);
  }, [aramaDegisti, disAramaYonetimli]);

  const etkinQuickFilter = useMemo(() => {
    if (disAramaYonetimli) return arama;
    return [arama, quickFilterText, icAra].filter(Boolean).join(" ");
  }, [disAramaYonetimli, arama, quickFilterText, icAra]);

  const durumGuncelle = useCallback((api: GridApi<TData> | null) => {
    if (!api) return;
    let toplam = 0, sayilmayan = 0;
    const sayilir = satirSayilirRef.current;
    api.forEachNode((n) => {
      if (n.rowPinned) return;
      if (!sayilir || !n.data || sayilir(n.data)) toplam += 1;
      else if (n.displayed) sayilmayan += 1;
    });
    setSatirDurumu({ toplam, gorunen: api.getDisplayedRowCount() - sayilmayan });

    const model = api.getFilterModel() as Record<string, unknown> | null;
    const cipler: AktifSuzgecCipi[] = [];
    if (model) {
      for (const [colId, val] of Object.entries(model)) {
        if (val != null) {
          cipler.push({
            colId,
            baslik: sutunBasligiBul(api, colId),
            ozet: suzgecModelOzet(val),
          });
        }
      }
    }
    setAktifSuzgecler(cipler);
  }, []);

  const sutunListesiniOku = useCallback((api: GridApi<TData> | null) => {
    if (!api) return;
    const tum = api.getColumns() ?? [];
    const liste: SutunBilgisi[] = [];
    for (const c of tum) {
      const def = c.getColDef();
      const id = c.getColId();
      if (id === "ag-Grid-SelectionColumn" || id === "ag-Grid-AutoColumn") continue;
      const etiket = def.headerName?.trim();
      if (!etiket) continue;
      liste.push({ colId: id, baslik: etiket, gorunur: c.isVisible() });
    }
    setSutunlar(liste);
  }, []);

  const refBagla = useCallback((inst: AgGridReact<TData> | null) => {
    icGridRef.current = inst;
    if (gridRef) (gridRef as { current: AgGridReact<TData> | null }).current = inst;
  }, [gridRef]);

  const hazir = useCallback((e: GridReadyEvent<TData>) => {
    apiRef.current = e.api;
    setApiHazir(true);
    // Satır dizinleri değişeceği için hücre aralığı sıralama/süzgeçte temizlenir
    e.api.addEventListener("sortChanged", () => aralikTemizleRef.current());
    e.api.addEventListener("filterChanged", () => aralikTemizleRef.current());
    durumGuncelle(e.api);
    sutunListesiniOku(e.api);
    onGridReady?.(e);
  }, [durumGuncelle, sutunListesiniOku, onGridReady]);

  const yokEdildi = useCallback((e: GridPreDestroyedEvent<TData>) => {
    apiRef.current = null;
    setApiHazir(false);
    onGridPreDestroyed?.(e);
  }, [onGridPreDestroyed]);

  const suzgecDegisti = useCallback((e: FilterChangedEvent<TData>) => {
    durumGuncelle(e.api);
    onFilterChanged?.(e);
  }, [durumGuncelle, onFilterChanged]);

  const modelDegisti = useCallback((e: ModelUpdatedEvent<TData>) => {
    durumGuncelle(e.api);
    onModelUpdated?.(e);
  }, [durumGuncelle, onModelUpdated]);

  const sutunGorunurDegisti = useCallback((e: ColumnVisibleEvent<TData>) => {
    sutunListesiniOku(e.api);
    onColumnVisible?.(e);
  }, [sutunListesiniOku, onColumnVisible]);

  // Sütun seçici panel dışına tıklayınca kapat
  useEffect(() => {
    if (!sutunAcik) return;
    const dinle = (e: MouseEvent) => {
      if (sutunPanelRef.current && !sutunPanelRef.current.contains(e.target as Node)) {
        setSutunAcik(false);
      }
    };
    window.addEventListener("mousedown", dinle);
    return () => window.removeEventListener("mousedown", dinle);
  }, [sutunAcik]);

  // Genişletilmiş modda Escape (açık üst katman yoksa)
  useEffect(() => {
    if (!genis) return;
    const dinle = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (sutunAcik) {
        setSutunAcik(false);
        return;
      }
      if (
        document.querySelector('[role="dialog"], [role="alertdialog"], [data-slot="select-content"], .ag-popup-child, .ag-cell-inline-editing')
      ) {
        return;
      }
      setGenis(false);
    };
    window.addEventListener("keydown", dinle);
    return () => window.removeEventListener("keydown", dinle);
  }, [genis, sutunAcik]);

  const normallanmisKolonlar = useMemo(() => kolonlaraIkonEkle(kolonlariNormalle(columnDefs)), [columnDefs, olcek]);

  // Görünümler (üst çubuk): sütun düzeni etkin görünümden gelir, değişiklikler geri yazılır
  const modulId = useContext(ModulBaglami);
  const gorunumImza = useMemo(() => kolonImzasi(columnDefs), [columnDefs]);
  useGorunumBagla(apiRef, `${modulId}:${gorunumAnahtari ?? gorunumImza}`, apiHazir, gorunumImza);

  const disDefaultRef = useRef(disDefaultColDef);
  const disDefaultStabil = useMemo(() => {
    const onceki = disDefaultRef.current;
    if (onceki === disDefaultColDef) return onceki;
    if (!onceki || !disDefaultColDef) {
      disDefaultRef.current = disDefaultColDef;
      return disDefaultColDef;
    }
    const k1 = Object.keys(onceki) as Array<keyof ColDef<TData>>;
    const k2 = Object.keys(disDefaultColDef) as Array<keyof ColDef<TData>>;
    if (k1.length === k2.length && k1.every((k) => Object.is(onceki[k], disDefaultColDef[k]))) {
      return onceki;
    }
    disDefaultRef.current = disDefaultColDef;
    return disDefaultColDef;
  }, [disDefaultColDef]);

  const etkinKolonTipleri = useMemo<ColTypeDefs<TData>>(
    () => ({ ...(GRID_KOLON_TIPLERI as ColTypeDefs<TData>), ...disColumnTypes }),
    [disColumnTypes],
  );

  const etkinVarsayilan = useMemo<ColDef<TData>>(() => ({
    sortable: true,
    filter: true,
    resizable: true,
    floatingFilter: suzgecAcik,
    ...disDefaultStabil,
  }), [suzgecAcik, disDefaultStabil]);

  const tumunuTemizle = () => {
    apiRef.current?.setFilterModel(null);
    if (etkinArama) aramaGuncelle("");
  };

  const tekSuzgecTemizle = (colId: string) => {
    const api = apiRef.current;
    if (!api) return;
    void api.setColumnFilterModel(colId, null).then(() => api.onFilterChanged());
  };

  const yogunlukSonraki = () => {
    const idx = YOGUNLUK_SIRASI.indexOf(yogunluk);
    const yeni = YOGUNLUK_SIRASI[(idx + 1) % YOGUNLUK_SIRASI.length]!;
    tabloYogunlukDegistir(yeni);
  };

  const sigdir = useCallback((colIds?: string[]) => {
    const api = apiRef.current;
    if (!api) return;
    sutunlariIcerigeSigdir(api, {
      kapsayiciGenislik: gridKapsayiciRef.current?.clientWidth,
      yaziTipiBoyutu: etkinYogunluk.fontSize,
      colIds,
    });
  }, [etkinYogunluk.fontSize]);

  const kopyalaTsvSatirlar = useCallback(async (api: GridApi<TData>, nodlar: IRowNode<TData>[]) => {
    const cols = api.getAllDisplayedColumns().filter((c) => {
      const id = c.getColId();
      if (id === "ag-Grid-SelectionColumn" || id === "ag-Grid-AutoColumn") return false;
      return Boolean(c.getColDef().headerName?.trim());
    });
    if (!cols.length || !nodlar.length) return;
    const kac = (v: unknown) => String(v ?? "").replace(/\r?\n|\t/g, " ");
    const baslikSatiri = cols.map((c) => kac(c.getColDef().headerName ?? c.getColId())).join("\t");
    const satirlar: string[] = [baslikSatiri];
    for (const node of nodlar) {
      const hucreler = cols.map((c) => {
        const def = c.getColDef();
        const ham = api.getCellValue({ rowNode: node, colKey: c, useFormatter: typeof def.valueFormatter === "function" });
        return kac(ham);
      });
      satirlar.push(hucreler.join("\t"));
    }
    try {
      await navigator.clipboard.writeText(satirlar.join("\n"));
      toast.success(`${nodlar.length} satır panoya kopyalandı`);
    } catch {
      toast.error("Panoya kopyalanamadı");
    }
  }, []);

  const kopyalaTsv = async () => {
    const api = apiRef.current;
    if (!api) return;
    const nodlar: IRowNode<TData>[] = [];
    api.forEachNodeAfterFilterAndSort((n) => nodlar.push(n));
    const altSayisi = api.getPinnedBottomRowCount?.() ?? 0;
    for (let i = 0; i < altSayisi; i++) {
      const n = api.getPinnedBottomRow(i);
      if (n) nodlar.push(n);
    }
    await kopyalaTsvSatirlar(api, nodlar);
  };

  const sutunAltOgeleri = useCallback((api: GridApi<TData>, colId: string): SagTikOgesi[] => {
    const col = api.getColumn(colId);
    if (!col) return [];
    const def = col.getColDef();
    const sabitlemeUygun = col.getParent() === null && !def.lockPinned;
    const pinned = col.getPinned();
    const gizlenebilir = !def.lockVisible && colId !== "ag-Grid-SelectionColumn";
    const ogeler: SagTikOgesi[] = [];
    if (sabitlemeUygun) {
      ogeler.push(
        {
          etiket: "Sola sabitle",
          ikon: Pin,
          secili: pinned === "left",
          onClick: () => { api.applyColumnState({ state: [{ colId, pinned: "left" }], applyOrder: false }); },
        },
        {
          etiket: "Sağa sabitle",
          ikon: Pin,
          secili: pinned === "right",
          onClick: () => { api.applyColumnState({ state: [{ colId, pinned: "right" }], applyOrder: false }); },
        },
        {
          etiket: "Sabitlemeyi kaldır",
          ikon: PinOff,
          devreDisi: !pinned,
          onClick: () => { api.applyColumnState({ state: [{ colId, pinned: null }], applyOrder: false }); },
        },
      );
    }
    if (gizlenebilir) {
      if (ogeler.length) ogeler.push({ tur: "ayrac" });
      ogeler.push({
        etiket: "Sütunu gizle",
        ikon: EyeOff,
        onClick: () => {
          api.setColumnsVisible([colId], false);
          sutunListesiniOku(api);
        },
      });
    }
    ogeler.push(
      { tur: "ayrac" },
      ...(def.resizable !== false
        ? [{
            etiket: "Bu sütunu içeriğe sığdır",
            ikon: ArrowLeftRight,
            onClick: () => sigdir([colId]),
          }]
        : []),
      {
        etiket: "Sütunları içeriğe sığdır",
        ikon: ArrowLeftRight,
        onClick: () => sigdir(),
      },
      {
        etiket: "Ekrana sığdır",
        ikon: Maximize2,
        onClick: () => api.sizeColumnsToFit(),
      },
      {
        etiket: "Sütun düzenini sıfırla",
        ikon: RotateCcw,
        onClick: () => {
          api.resetColumnState();
          sutunListesiniOku(api);
        },
      },
    );
    return ogeler;
  }, [sutunListesiniOku, sigdir]);

  const hucreSagTik = useCallback((e: CellContextMenuEvent<TData>) => {
    const ev = e.event as MouseEvent | null;
    if (!ev) return;
    if (ev.target instanceof Element && ev.target.closest(".ag-cell-inline-editing, input, textarea")) {
      return;
    }
    ev.preventDefault();
    sagTikIslendi(ev);

    const colId = e.column.getColId();
    const def = e.colDef;
    const api = e.api;

    let etkinSatirlar: TData[] = [];
    let etkinNodlar: IRowNode<TData>[] = [];
    if (!e.node.rowPinned && e.data) {
      const tumSecili = api.getSelectedRows();
      const tiklananSecili = e.node.isSelected();
      if (!tiklananSecili) {
        const mod = gridProps.rowSelection;
        if (typeof mod === "object" && mod?.mode === "singleRow") {
          e.node.setSelected(true, true);
        }
      }
      if (tiklananSecili && tumSecili.length > 0) {
        etkinSatirlar = tumSecili;
        etkinNodlar = api.getSelectedNodes();
      } else {
        etkinSatirlar = [e.data];
        etkinNodlar = [e.node];
      }
    } else if (e.data) {
      etkinNodlar = [e.node];
    }

    const hamBicimli = api.getCellValue({
      rowNode: e.node,
      colKey: e.column,
      useFormatter: typeof def.valueFormatter === "function",
    });
    const bicimliDeger = hamBicimli == null ? "" : String(hamBicimli);

    const ogeler: SagTikOgesi[] = [];
    if (!e.node.rowPinned && e.data && satirMenusuRef.current) {
      const ozel = satirMenusuRef.current({
        satir: e.data,
        seciliSatirlar: etkinSatirlar,
        colId,
        deger: e.value,
        bicimliDeger,
        api,
      });
      if (ozel.length) {
        ogeler.push(...ozel, { tur: "ayrac" });
      }
    }

    aralik.sagTikHazirla(e.node.rowPinned ? null : e.node.rowIndex, colId);
    const aralikOgeleri = aralik.menuOgeleri(setGorsel);
    if (aralikOgeleri.length) ogeler.push(...aralikOgeleri, { tur: "ayrac" });

    ogeler.push(
      {
        etiket: "Hücreyi kopyala",
        ikon: Copy,
        devreDisi: !bicimliDeger,
        onClick: async () => {
          await navigator.clipboard.writeText(bicimliDeger).catch(() => undefined);
          toast.success("Hücre kopyalandı");
        },
      },
      {
        etiket: etkinNodlar.length > 1 ? `Seçili ${etkinNodlar.length} satırı kopyala (Excel)` : "Satırı kopyala (Excel)",
        ikon: Table2,
        devreDisi: etkinNodlar.length === 0,
        onClick: () => kopyalaTsvSatirlar(api, etkinNodlar),
      },
    );

    if (!e.node.rowPinned && def.filter !== false && colId !== "ag-Grid-SelectionColumn") {
      ogeler.push({
        etiket: "Bu değere göre süz",
        ikon: Filter,
        onClick: () => {
          let model: unknown;
          if (def.filter === ListeSuzgeci) {
            model = { values: [bicimliDeger.trim() || BOS_DEGER] };
          } else if (def.filter === "agNumberColumnFilter") {
            let sayiVal: unknown = e.value;
            if (typeof def.filterValueGetter === "function") {
              try {
                sayiVal = def.filterValueGetter({
                  api,
                  colDef: def,
                  column: e.column,
                  context: undefined,
                  data: e.data,
                  getValue: (k) => {
                    const colKey = typeof k === "string" ? k : (api.getColumn(k) ?? e.column);
                    return api.getCellValue({ rowNode: e.node, colKey });
                  },
                  node: e.node,
                });
              } catch {
                sayiVal = e.value;
              }
            }
            if (typeof sayiVal === "number" && Number.isFinite(sayiVal)) {
              model = { filterType: "number", type: "equals", filter: sayiVal };
            } else {
              model = { filterType: "number", type: "blank" };
            }
          } else {
            const temiz = bicimliDeger.trim();
            model = temiz
              ? { filterType: "text", type: "equals", filter: temiz }
              : { filterType: "text", type: "blank" };
          }
          void api.setColumnFilterModel(colId, model).then(() => api.onFilterChanged());
        },
      });
    }

    if (!e.node.rowPinned && colId !== "ag-Grid-SelectionColumn") {
      ogeler.push(
        { tur: "ayrac" },
        { etiket: "Sütundaki tüm hücreleri seç", ikon: Columns3, onClick: () => aralik.sutunuSec(colId) },
        { etiket: "Tablodaki tüm hücreleri seç", ikon: Table2, onClick: () => aralik.tumunuSec() },
      );
    }

    const sutunAlt = sutunAltOgeleri(api, colId);
    if (sutunAlt.length) {
      ogeler.push({ tur: "ayrac" }, { etiket: "Sütun işlemleri", ikon: Columns3, altOgeler: sutunAlt });
    }

    const modelVar = Object.values((api.getFilterModel() as Record<string, unknown> | null) ?? {}).some((v) => v != null);
    if (modelVar || Boolean(etkinArama?.trim())) {
      ogeler.push({
        etiket: "Süzgeçleri temizle",
        ikon: FilterX,
        onClick: () => {
          api.setFilterModel(null);
          if (etkinArama) aramaGuncelle("");
        },
      });
    }

    if (!aracCubuguGizle) {
      ogeler.push({
        etiket: genis ? "Daralt" : "Tabloyu genişlet",
        ikon: genis ? Minimize2 : Maximize2,
        onClick: () => setGenis((v) => !v),
      });
    }

    sagTikAc({ x: ev.clientX, y: ev.clientY, ogeler });
    disOnCellContextMenu?.(e);
  }, [sagTikAc, kopyalaTsvSatirlar, sutunAltOgeleri, etkinArama, aramaGuncelle, aracCubuguGizle, genis, disOnCellContextMenu, gridProps.rowSelection, aralik]);

  const baslikSagTik = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    if (!target || target.closest(".ag-floating-filter, input, textarea, button")) return;
    const baslikHucre = target.closest(".ag-header-cell[col-id]");
    if (!baslikHucre) return;
    const colId = baslikHucre.getAttribute("col-id");
    const api = apiRef.current;
    if (!colId || !api || colId === "ag-Grid-SelectionColumn") return;
    const col = api.getColumn(colId);
    if (!col) return;

    e.preventDefault();
    sagTikIslendi(e.nativeEvent);

    const def = col.getColDef();
    const siralama = col.getSort();
    const ogeler: SagTikOgesi[] = [];

    if (def.sortable !== false) {
      ogeler.push(
        {
          etiket: "Artan sırala",
          ikon: ArrowUpAZ,
          secili: siralama === "asc",
          onClick: () => { api.applyColumnState({ state: [{ colId, sort: "asc" }], defaultState: { sort: null } }); },
        },
        {
          etiket: "Azalan sırala",
          ikon: ArrowDownAZ,
          secili: siralama === "desc",
          onClick: () => { api.applyColumnState({ state: [{ colId, sort: "desc" }], defaultState: { sort: null } }); },
        },
        {
          etiket: "Sıralamayı kaldır",
          devreDisi: !siralama,
          onClick: () => { api.applyColumnState({ state: [{ colId, sort: null }], applyOrder: false }); },
        },
        { tur: "ayrac" },
      );
    }

    ogeler.push(...sutunAltOgeleri(api, colId));
    ogeler.push(
      { tur: "ayrac" },
      {
        etiket: suzgecAcik ? "Süzgeç satırını gizle" : "Süzgeç satırını göster",
        ikon: Filter,
        onClick: () => setSuzgecAcik((v) => !v),
      },
    );

    const modelVar = Object.values((api.getFilterModel() as Record<string, unknown> | null) ?? {}).some((v) => v != null);
    if (modelVar || Boolean(etkinArama?.trim())) {
      ogeler.push({
        etiket: "Süzgeçleri temizle",
        ikon: FilterX,
        onClick: () => {
          api.setFilterModel(null);
          if (etkinArama) aramaGuncelle("");
        },
      });
    }

    if (!aracCubuguGizle) {
      ogeler.push({
        etiket: genis ? "Daralt" : "Tabloyu genişlet",
        ikon: genis ? Minimize2 : Maximize2,
        onClick: () => setGenis((v) => !v),
      });
    }

    sagTikAc({
      x: e.clientX,
      y: e.clientY,
      baslik: def.headerName?.trim() || undefined,
      ogeler,
    });
  }, [sagTikAc, sutunAltOgeleri, suzgecAcik, etkinArama, aramaGuncelle, aracCubuguGizle, genis]);

  const suzulenSutunlar = useMemo(() => {
    const q = trAramaMetni(sutunAra);
    if (!q) return sutunlar;
    return sutunlar.filter((s) => trAramaMetni(s.baslik).includes(q));
  }, [sutunlar, sutunAra]);

  const aramaGoster = !aramaGizle || genis;
  const temizleGoster = aktifSuzgecler.length > 0 || Boolean(etkinArama?.trim());
  const suzulmusMu = satirDurumu.toplam > 0 && satirDurumu.gorunen !== satirDurumu.toplam;

  const etkinPopupParent = popupParent !== undefined
    ? popupParent
    : (typeof document !== "undefined" ? document.body : undefined);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", sinif)} {...kapsayiciOzellik} onPaste={onPaste}>
      {genis && (
        <div
          className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[2px]"
          onClick={() => setGenis(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col bg-card",
          genis
            ? "fixed inset-3 z-40 rounded-2xl border border-border shadow-2xl"
            : "rounded-xl border border-border shadow-xs",
        )}
      >
        {!aracCubuguGizle && (
          <div className={cn("flex flex-wrap items-center gap-1.5 border-b bg-muted/25 px-2.5 py-1.5", genis ? "rounded-t-2xl" : "rounded-t-xl")}>
            {genis && (baslik || altBaslik) && (
              <div className="mr-2 flex min-w-0 items-baseline gap-2 border-r pr-3">
                {baslik && <h2 className="truncate text-sm font-semibold">{baslik}</h2>}
                {altBaslik && <span className="truncate text-xs text-muted-foreground">{altBaslik}</span>}
              </div>
            )}

            {aramaGoster && (
              <div className="relative w-44 sm:w-52">
                <Search className="pointer-events-none absolute top-1.5 left-2 size-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={etkinArama}
                  onChange={(e) => aramaGuncelle(e.target.value)}
                  placeholder={aramaYerTutucu}
                  className="h-7 w-full rounded-md border border-input bg-card pr-6 pl-7 text-xs outline-none focus:border-ring"
                />
                {etkinArama && (
                  <button
                    type="button"
                    onClick={() => aramaGuncelle("")}
                    className="absolute top-1.5 right-1.5 text-muted-foreground hover:text-foreground"
                    title="Aramayı temizle"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}

            {araclar}

            <div className="flex-1" />

            <span
              className={cn(
                "tabular rounded-md px-2 py-0.5 text-[11px] font-medium",
                suzulmusMu ? "bg-primary/10 text-primary" : "text-muted-foreground",
              )}
              title="Görünen / toplam satır"
            >
              {suzulmusMu ? `${satirDurumu.gorunen} / ${satirDurumu.toplam} satır` : `${satirDurumu.toplam} satır`}
            </span>

            {temizleGoster && (
              <button
                type="button"
                onClick={tumunuTemizle}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 text-[11px] font-medium text-primary hover:bg-primary/15"
                title="Tüm süzgeçleri ve aramayı temizle"
              >
                <FilterX className="size-3.5" />
                <span className="hidden sm:inline">Temizle</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSuzgecAcik((v) => !v)}
              aria-pressed={suzgecAcik}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                suzgecAcik || aktifSuzgecler.length > 0
                  ? "border-primary/40 bg-accent text-accent-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
              )}
              title="Sütun süzgeç satırını aç / kapat"
            >
              <Filter className="size-3.5" />
              <span className="hidden md:inline">Süzgeç</span>
              {aktifSuzgecler.length > 0 && (
                <span className="tabular rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground">
                  {aktifSuzgecler.length}
                </span>
              )}
            </button>

            <div className="relative" ref={sutunPanelRef}>
              <button
                type="button"
                onClick={() => {
                  sutunListesiniOku(apiRef.current);
                  setSutunAcik((v) => !v);
                }}
                aria-expanded={sutunAcik}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                  sutunAcik
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
                )}
                title="Sütunları göster / gizle"
              >
                <Columns3 className="size-3.5" />
                <span className="hidden lg:inline">Sütunlar</span>
              </button>

              {sutunAcik && (
                <div className="absolute right-0 z-50 mt-1.5 flex w-60 flex-col gap-1.5 rounded-xl border border-border bg-popover p-2 text-xs text-popover-foreground shadow-xl">
                  {sutunlar.length >= 10 && (
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1.5 left-2 size-3 text-muted-foreground" />
                      <input
                        type="text"
                        value={sutunAra}
                        onChange={(e) => setSutunAra(e.target.value)}
                        placeholder="Sütun ara…"
                        className="h-7 w-full rounded-md border border-input bg-background pr-2 pl-6 text-xs outline-none focus:border-ring"
                      />
                    </div>
                  )}
                  <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto pr-0.5">
                    {suzulenSutunlar.map((s) => (
                      <button
                        key={s.colId}
                        type="button"
                        onClick={() => {
                          apiRef.current?.setColumnsVisible([s.colId], !s.gorunur);
                          sutunListesiniOku(apiRef.current);
                        }}
                        className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent/70"
                      >
                        <span
                          className={cn(
                            "flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border",
                            s.gorunur ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background",
                          )}
                        >
                          {s.gorunur && <Check className="size-2.5 stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{s.baslik}</span>
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-1 border-t pt-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        apiRef.current?.setColumnsVisible(sutunlar.map((s) => s.colId), true);
                        sutunListesiniOku(apiRef.current);
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      Tümünü göster
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        apiRef.current?.resetColumnState();
                        sutunListesiniOku(apiRef.current);
                      }}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="size-3" /> Sıfırla
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={yogunlukSonraki}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
              title={`Satır yoğunluğu: ${etkinYogunluk.etiket} (tıklayarak değiştir)`}
            >
              <Rows3 className="size-3.5" />
            </button>

            <button
              type="button"
              data-tablo-sigdir
              onClick={() => sigdir()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
              title="Sütunları içeriğe sığdır"
            >
              <ArrowLeftRight className="size-3.5" />
              <span className="hidden xl:inline">Sığdır</span>
            </button>

            <button
              type="button"
              onClick={() => void kopyalaTsv()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
              title="Görünen tabloyu panoya kopyala (Excel uyumlu)"
            >
              <Copy className="size-3.5" />
            </button>

            <button
              type="button"
              data-tablo-genislet
              onClick={() => setGenis((v) => !v)}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                genis
                  ? "border-primary/40 bg-primary text-primary-foreground hover:bg-primary/90"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
              )}
              title={genis ? "Daralt (Esc)" : "Tam ekran pop-up olarak genişlet"}
            >
              {genis ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              <span className="hidden sm:inline">{genis ? "Daralt" : "Genişlet"}</span>
            </button>
          </div>
        )}

        {aktifSuzgecler.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b bg-accent/30 px-2.5 py-1 text-[11px]">
            <span className="text-muted-foreground">Aktif süzgeçler:</span>
            {aktifSuzgecler.map((c) => (
              <span
                key={c.colId}
                className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-card px-2 py-0.5 text-foreground"
              >
                <span className="font-medium">{c.baslik}:</span>
                <span className="text-primary">{c.ozet}</span>
                <button
                  type="button"
                  onClick={() => tekSuzgecTemizle(c.colId)}
                  className="ml-0.5 text-muted-foreground hover:text-destructive"
                  title={`${c.baslik} süzgecini kaldır`}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div
          ref={gridKapsayiciRef}
          className={cn("relative min-h-0 flex-1 overflow-hidden", genis ? "rounded-b-2xl" : "rounded-b-xl")}
          onContextMenu={baslikSagTik}
        >
          {gorsel && <GorselKopya veri={gorsel} kapat={() => setGorsel(null)} />}
          {aralik.ozet && (
            <div className="pointer-events-none absolute right-3 bottom-2 z-10 rounded-md border bg-card/95 px-2 py-1 text-[11px] tabular shadow-md">
              {aralik.ozet}
            </div>
          )}
          <AgGridReact<TData>
            ref={refBagla}
            theme={tema}
            localeText={gridYerel}
            columnDefs={normallanmisKolonlar}
            columnTypes={etkinKolonTipleri}
            defaultColDef={etkinVarsayilan}
            floatingFiltersHeight={floatingFiltersHeight ?? etkinYogunluk.floatingFilterHeight}
            groupHeaderHeight={groupHeaderHeight ?? etkinYogunluk.groupHeaderHeight}
            quickFilterText={etkinQuickFilter}
            popupParent={etkinPopupParent}
            {...gridHizliAramaAyarlari}
            onGridReady={hazir}
            onGridPreDestroyed={yokEdildi}
            onFilterChanged={suzgecDegisti}
            onModelUpdated={modelDegisti}
            onColumnVisible={sutunGorunurDegisti}
            onCellContextMenu={hucreSagTik}
            {...gridProps}
          />
        </div>
      </div>
    </div>
  );
}
