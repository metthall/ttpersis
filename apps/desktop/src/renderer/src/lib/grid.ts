/** AG Grid (Community) ortak ayarları: modüller, tema, yoğunluk, Türkçe yerelleştirme ve sütun normalleştirme. */
import { useSyncExternalStore } from "react";
import { olcekAl, olcekle } from "./olcek";
import { AG_GRID_LOCALE_TR } from "@ag-grid-community/locale";
import { AllCommunityModule, ModuleRegistry, themeQuartz, type CellClassFunc, type ColDef, type ColGroupDef, type ColTypeDef, type GridApi, type IRowNode, type Theme } from "ag-grid-community";

ModuleRegistry.registerModules([AllCommunityModule]);

export type TabloYogunluk = "kompakt" | "standart" | "rahat";

/** px ile verilen tablo ölçüleri üst çubuktaki arayüz ölçeğiyle (lib/olcek.ts) çarpılır. */
const ol = olcekle;

const YOGUNLUK_TEMEL: Record<TabloYogunluk, { etiket: string; rowHeight: number; headerHeight: number; groupHeaderHeight: number; floatingFilterHeight: number; fontSize: number }> = {
  kompakt: { etiket: "Kompakt", rowHeight: 28, headerHeight: 30, groupHeaderHeight: 26, floatingFilterHeight: 28, fontSize: 12 },
  standart: { etiket: "Standart", rowHeight: 34, headerHeight: 34, groupHeaderHeight: 28, floatingFilterHeight: 32, fontSize: 12.5 },
  rahat: { etiket: "Rahat", rowHeight: 42, headerHeight: 38, groupHeaderHeight: 30, floatingFilterHeight: 36, fontSize: 13 },
};

/** Geçerli ölçekle çarpılmış yoğunluk ölçüleri. */
export function yogunlukAyari(y: TabloYogunluk) {
  const t = YOGUNLUK_TEMEL[y];
  return { etiket: t.etiket, rowHeight: ol(t.rowHeight), headerHeight: ol(t.headerHeight), groupHeaderHeight: ol(t.groupHeaderHeight), floatingFilterHeight: ol(t.floatingFilterHeight), fontSize: ol(t.fontSize) };
}

const YOGUNLUK_ANAHTARI = "bordro.tablo.yogunluk";
const yogunlukDinleyicileri = new Set<() => void>();

function yogunlukOku(): TabloYogunluk {
  try {
    const v = localStorage.getItem(YOGUNLUK_ANAHTARI);
    if (v === "kompakt" || v === "standart" || v === "rahat") return v;
  } catch { /* depo yoksa varsayılan */ }
  return "standart";
}

let mevcutYogunluk: TabloYogunluk = yogunlukOku();

export function tabloYogunlukDegistir(y: TabloYogunluk) {
  mevcutYogunluk = y;
  try { localStorage.setItem(YOGUNLUK_ANAHTARI, y); } catch { /* sessiz */ }
  yogunlukDinleyicileri.forEach((d) => d());
}

export function useTabloYogunluk(): TabloYogunluk {
  return useSyncExternalStore(
    (d) => {
      yogunlukDinleyicileri.add(d);
      return () => yogunlukDinleyicileri.delete(d);
    },
    () => mevcutYogunluk,
  );
}

/** Türkçe karakter/büyük-küçük harf duyarsız arama normalleştiricisi. */
export function trAramaMetni(s: string | null | undefined): string {
  if (s == null) return "";
  return String(s)
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr-TR")
    .replace(/[ıi]/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .trim();
}

const temaCache = new Map<string, Theme>();

export function gridTemaOlustur(yogunluk: TabloYogunluk = "standart", cercevesiz = false): Theme {
  const anahtar = `${yogunluk}:${cercevesiz ? "0" : "1"}:${olcekAl()}`;
  const varOlan = temaCache.get(anahtar);
  if (varOlan) return varOlan;
  const a = yogunlukAyari(yogunluk);
  const tema = themeQuartz.withParams({
    fontFamily: '"IBM Plex Mono", "JetBrains Mono", Consolas, monospace',
    headerFontFamily: '"IBM Plex Mono", "JetBrains Mono", Consolas, monospace',
    fontSize: a.fontSize,
    headerFontSize: ol(11),
    headerFontWeight: 500,
    rowHeight: a.rowHeight,
    headerHeight: a.headerHeight,
    spacing: ol(6),
    borderRadius: 4,
    wrapperBorder: !cercevesiz,
    wrapperBorderRadius: 0,
    accentColor: "var(--primary)",
    backgroundColor: "var(--card)",
    foregroundColor: "var(--foreground)",
    borderColor: "var(--border)",
    headerBackgroundColor: "var(--card)",
    headerTextColor: "var(--muted-foreground)",
    headerCellHoverBackgroundColor: "var(--accent)",
    headerRowBorder: { width: 1, color: "var(--input)" },
    headerColumnBorder: false,
    headerColumnBorderHeight: "62%",
    headerColumnResizeHandleColor: "transparent",
    headerColumnResizeHandleHeight: "64%",
    headerColumnResizeHandleWidth: 2,
    iconSize: 14,
    iconButtonBackgroundSpread: 2,
    iconButtonBorderRadius: 4,
    iconButtonActiveColor: "var(--primary)",
    iconButtonActiveBackgroundColor: "var(--ed-accent-subtle)",
    iconButtonActiveIndicatorColor: "transparent",
    columnBorder: false,
    rowBorder: { style: "dotted", width: 1, color: "var(--border)" },
    oddRowBackgroundColor: "transparent",
    rowHoverColor: "var(--accent)",
    selectedRowBackgroundColor: "var(--secondary)",
    pinnedColumnBorder: { width: 1, color: "var(--border)" },
    pinnedRowBorder: { width: 1, color: "var(--input)" },
    pinnedRowBackgroundColor: "var(--card)",
    pinnedRowFontWeight: 600,
    cellHorizontalPadding: 12,
    browserColorScheme: "inherit",
  });
  temaCache.set(anahtar, tema);
  return tema;
}

export const gridTema = gridTemaOlustur("standart", false);

export const gridYerel = {
  ...AG_GRID_LOCALE_TR,
  filterOoo: "Süz…",
  noRowsToShow: "Kayıt yok",
  loadingOoo: "Yükleniyor…",
  blank: "Boş",
  notBlank: "Dolu",
  resetFilter: "Temizle",
  applyFilter: "Uygula",
};

/** Türkçe karakter ve büyük/küçük harf duyarsız hızlı arama ayarları. */
export const gridHizliAramaAyarlari = {
  quickFilterParser: (t: string) => trAramaMetni(t).split(/\s+/).filter(Boolean),
  quickFilterMatcher: (parcalar: string[], satirMetni: string) => {
    const n = trAramaMetni(satirMetni);
    return parcalar.every((p) => n.includes(p));
  },
} as const;

/** Sayı kolonu: başlık ve değer sağa yaslı, sayısal süzgeç açık. */
export const SAYI_KOLONU = { type: "rightAligned", filter: "agNumberColumnFilter" } as const;

/** Ortalanmış kolon: sicil, tarih, kod, durum vb. */
export const ORTA_KOLON = { type: "centerAligned" } as const;

/** Sağda sabit işlem (düzenle/sil/buton) kolonu. */
export const ISLEM_KOLONU = {
  type: "centerAligned",
  pinned: "right" as const,
  sortable: false,
  filter: false,
  floatingFilter: false,
  resizable: false,
  suppressMovable: true,
  lockPinned: true,
};

/** Tarih kolonu yardımcısı. */
export function tarihKolon<T>(ek?: ColDef<T>): ColDef<T> {
  return {
    type: "centerAligned",
    cellClass: "tabular",
    filter: "agTextColumnFilter",
    ...ek,
  };
}

export const GRID_KOLON_TIPLERI: Record<string, ColTypeDef> = {
  rightAligned: {
    headerClass: "ag-right-aligned-header",
    cellClass: ["ag-right-aligned-cell", "tabular"],
  },
  numericColumn: {
    headerClass: "ag-right-aligned-header",
    cellClass: ["ag-right-aligned-cell", "tabular"],
  },
  centerAligned: {
    headerClass: "ag-center-aligned-header",
    cellClass: "ag-center-aligned-cell",
  },
};

function sinifBirlestir<T>(
  mevcut: ColDef<T>["cellClass"],
  ekler: string[],
): ColDef<T>["cellClass"] {
  if (!mevcut) return ekler.length === 1 ? ekler[0] : ekler;
  if (typeof mevcut === "string") {
    const parcalar = mevcut.split(/\s+/).filter(Boolean);
    return [...new Set([...parcalar, ...ekler])];
  }
  if (Array.isArray(mevcut)) {
    return [...new Set([...mevcut, ...ekler])];
  }
  const fn = mevcut as CellClassFunc<T>;
  return (p) => {
    const s = fn(p);
    if (!s) return ekler;
    if (typeof s === "string") return [...new Set([...s.split(/\s+/).filter(Boolean), ...ekler])];
    return [...new Set([...s, ...ekler])];
  };
}

function baslikSinifBirlestir<T>(
  mevcut: ColDef<T>["headerClass"],
  ek: string,
): ColDef<T>["headerClass"] {
  if (!mevcut) return ek;
  if (typeof mevcut === "string") {
    const parcalar = mevcut.split(/\s+/).filter(Boolean);
    return parcalar.includes(ek) ? mevcut : [...parcalar, ek];
  }
  if (Array.isArray(mevcut)) {
    return mevcut.includes(ek) ? mevcut : [...mevcut, ek];
  }
  const fn = mevcut;
  return (p) => {
    const s = fn(p);
    if (!s) return ek;
    if (typeof s === "string") return s.includes(ek) ? s : [...s.split(/\s+/).filter(Boolean), ek];
    return s.includes(ek) ? s : [...s, ek];
  };
}

function tipIcerir(tip: ColDef["type"], aranan: string): boolean {
  if (!tip) return false;
  return Array.isArray(tip) ? tip.includes(aranan) : tip === aranan;
}

function kurusAlaniMi(field: unknown): field is string {
  return typeof field === "string" && (field.endsWith("Kurus") || field.endsWith("_kurus"));
}

const YAZIM_KISALTMALARI = new Set([
  "SGK", "GV", "BES", "TC", "IBAN", "PDKS", "VD", "TL", "AGİ", "APHB",
  "MUHSGK", "GSM", "FM", "FM1", "FM2", "PM", "KDV", "A.Ü.", "G.D.",
  "Hİ", "Yİ", "Aİ", "Bİ", "Mİ", "Dİ", "Cİ", "Eİ", "R", "Üİ", "DZ", "Kİ", "Gİ",
  "ÇG", "ÇS", "HT", "SQL", "PDF", "XML", "ID", "B",
]);

const YAZIM_KUCUKLERI = new Set(["ve", "ile", "veya", "için", "s", "saat"]);

function tekParcaYazimDuzeni(parca: string, ilkKelime: boolean): string {
  if (!parca) return parca;
  const esles = /^([(\[{]*)(.*?)([)\]}.,;:!?]*)$/.exec(parca);
  if (!esles) return parca;
  const [, on, ic, son] = esles;
  if (!ic) return parca;
  // "A.Ü." / "G.D." gibi noktalı kısaltmalarda sondaki noktayı koru
  const adayNoktali = son === "." ? `${ic}.` : ic;
  const ustNoktali = adayNoktali.toLocaleUpperCase("tr-TR");
  if (son === "." && YAZIM_KISALTMALARI.has(ustNoktali)) {
    return `${on}${ustNoktali}`;
  }
  const ust = ic.toLocaleUpperCase("tr-TR");
  if (YAZIM_KISALTMALARI.has(ust)) {
    return `${on}${ust}${son}`;
  }
  const kucuk = ic.toLocaleLowerCase("tr-TR");
  if (!ilkKelime && YAZIM_KUCUKLERI.has(kucuk)) {
    return `${on}${kucuk}${son}`;
  }
  const harfler = [...kucuk];
  if (!harfler.length) return parca;
  return `${on}${harfler[0]!.toLocaleUpperCase("tr-TR")}${harfler.slice(1).join("")}${son}`;
}

/** Türkçe yazım düzenine (Title Case) çevirir; kısaltmaları (SGK, GV, TC, A.Ü. vb.) ve bağlaçları korur. */
export function trYazimDuzeni(metin: string): string {
  const temiz = metin.trim();
  if (!temiz) return metin;
  return temiz
    .split(/\s+/)
    .map((kelime, idx) =>
      kelime
        .split("/")
        .map((parca, pIdx) => tekParcaYazimDuzeni(parca, idx === 0 && pIdx === 0))
        .join("/"),
    )
    .join(" ");
}

function kolonNormalle<T>(k: ColDef<T>): ColDef<T> {
  const sag = tipIcerir(k.type, "rightAligned") || tipIcerir(k.type, "numericColumn");
  const orta = tipIcerir(k.type, "centerAligned") || k.cellDataType === "boolean";
  let next: ColDef<T> = { ...k };
  // Genel arayüz ölçeği: sütun genişlikleri (px) da aynı oranda küçülür
  for (const a of ["width", "minWidth", "maxWidth", "initialWidth"] as const) {
    if (typeof next[a] === "number") next[a] = Math.round((next[a] as number) * olcekAl());
  }

  if (typeof next.headerName === "string" && next.headerName.trim()) {
    next.headerName = trYazimDuzeni(next.headerName);
  }

  if (sag) {
    next.headerClass = baslikSinifBirlestir(next.headerClass, "ag-right-aligned-header");
    next.cellClass = sinifBirlestir(next.cellClass, ["ag-right-aligned-cell", "tabular"]);
    if (next.filter === undefined) next.filter = "agNumberColumnFilter";
    if (kurusAlaniMi(next.field) && !next.filterValueGetter && !next.valueGetter) {
      const alan = next.field;
      next.filterValueGetter = (p) => {
        const d = p.data as Record<string, unknown> | undefined;
        const v = d?.[alan];
        return typeof v === "number" ? v / 100 : null;
      };
    }
  } else if (orta) {
    next.headerClass = baslikSinifBirlestir(next.headerClass, "ag-center-aligned-header");
    next.cellClass = sinifBirlestir(next.cellClass, ["ag-center-aligned-cell"]);
  }

  const metinSuzgeci = next.filter === true || next.filter === "agTextColumnFilter" || (next.filter === undefined && !sag && next.cellDataType !== "boolean");
  const sayiSuzgeci = next.filter === "agNumberColumnFilter";

  if (metinSuzgeci && next.filter !== false) {
    const mevcutParams = (next.filterParams && typeof next.filterParams === "object") ? (next.filterParams as Record<string, unknown>) : {};
    next.filterParams = {
      textFormatter: trAramaMetni,
      debounceMs: 150,
      buttons: ["reset"],
      ...mevcutParams,
    };
  } else if (sayiSuzgeci) {
    const mevcutParams = (next.filterParams && typeof next.filterParams === "object") ? (next.filterParams as Record<string, unknown>) : {};
    next.filterParams = {
      debounceMs: 150,
      buttons: ["reset"],
      ...mevcutParams,
    };
  }

  return next;
}

/** Sütun tanımlarını yazım düzeni, hizalama, Türkçe süzgeç ve kuruş→TL filtre değeri açısından özyinelemeli normalleştirir (girdiyi değiştirmez). */
export function kolonlariNormalle<T>(kolonlar: Array<ColDef<T> | ColGroupDef<T>>): Array<ColDef<T> | ColGroupDef<T>> {
  return kolonlar.map((item) => {
    if ("children" in item && Array.isArray(item.children)) {
      return {
        ...item,
        headerName: typeof item.headerName === "string" && item.headerName.trim() ? trYazimDuzeni(item.headerName) : item.headerName,
        children: kolonlariNormalle(item.children as Array<ColDef<T> | ColGroupDef<T>>),
      };
    }
    return kolonNormalle(item as ColDef<T>);
  });
}

export interface AkilliSigdirSecenek {
  kapsayiciGenislik?: number;
  yaziTipiBoyutu?: number;
  maksGenislik?: number;
  colIds?: string[];
}

let onbellekCanvasCtx: CanvasRenderingContext2D | null = null;
function olcumBaglami(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!onbellekCanvasCtx) {
    onbellekCanvasCtx = document.createElement("canvas").getContext("2d");
  }
  return onbellekCanvasCtx;
}

function metinOlc(
  ctx: CanvasRenderingContext2D | null,
  metin: string,
  font: string,
  onbellek: Map<string, number>,
): number {
  if (!metin) return 0;
  let enBuyuk = 0;
  const satirlar = metin.split("\n");
  for (const satir of satirlar) {
    if (!satir) continue;
    const anahtar = `${font}\0${satir}`;
    let w = onbellek.get(anahtar);
    if (w === undefined) {
      if (ctx) {
        if (ctx.font !== font) ctx.font = font;
        w = Math.ceil(ctx.measureText(satir).width);
      } else {
        w = Math.ceil(satir.length * 7.2);
      }
      onbellek.set(anahtar, w);
    }
    if (w > enBuyuk) enBuyuk = w;
  }
  return enBuyuk;
}

/**
 * Sanallaştırmadan bağımsız, Canvas 2D tabanlı akıllı sütun sığdırma:
 * tüm görünür yaprak sütunları (ekran dışı dahil) başlık + hücre içeriğine göre ölçer,
 * üst sınır uygular ve dar tablolarda kalan boşluğu viewport'a orantılı dağıtır.
 */
export function sutunlariIcerigeSigdir<TData>(
  api: GridApi<TData>,
  secenek?: AkilliSigdirSecenek,
): void {
  const ctx = olcumBaglami();
  const fontAilesi =
    (typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "") ||
    '"Segoe UI", system-ui, sans-serif';
  const yaziBoyutu = secenek?.yaziTipiBoyutu ?? 12.5;
  const baslikFont = `600 11.5px ${fontAilesi}`;
  const grupBaslikFont = `600 11.5px ${fontAilesi}`;
  const hucreFont = `400 ${yaziBoyutu}px ${fontAilesi}`;
  const kalinHucreFont = `600 ${yaziBoyutu}px ${fontAilesi}`;
  const onbellek = new Map<string, number>();

  const tumGorunen = api.getAllDisplayedColumns();
  const hedefSet = secenek?.colIds ? new Set(secenek.colIds) : null;

  const nodlar: IRowNode<TData>[] = [];
  api.forEachNodeAfterFilterAndSort((n) => {
    if (nodlar.length < 600) nodlar.push(n);
  });
  const pinNodlar: IRowNode<TData>[] = [];
  const altSayisi = api.getPinnedBottomRowCount?.() ?? 0;
  for (let i = 0; i < altSayisi; i++) {
    const n = api.getPinnedBottomRow?.(i);
    if (n) pinNodlar.push(n);
  }

  let sabitGenislik = 0;
  const olculen: Array<{
    colId: string;
    width: number;
    enCok: number;
    gridMax: number;
    flex: number;
    pinned: boolean;
  }> = [];

  for (const col of tumGorunen) {
    const colId = col.getColId();
    const def = col.getColDef();
    const dokunma =
      colId === "ag-Grid-SelectionColumn" ||
      colId === "ag-Grid-AutoColumn" ||
      def.resizable === false ||
      (hedefSet !== null && !hedefSet.has(colId));
    if (dokunma) {
      sabitGenislik += col.getActualWidth();
      continue;
    }

    const baslik = def.headerName?.trim() ?? "";
    let baslikMetin = baslik ? metinOlc(ctx, baslik, baslikFont, onbellek) : 0;
    const ustGrup = col.getParent();
    if (ustGrup && ustGrup.getDisplayedLeafColumns().length === 1) {
      const grupBaslik = ustGrup.getColGroupDef()?.headerName?.trim() ?? "";
      if (grupBaslik) {
        baslikMetin = Math.max(baslikMetin, metinOlc(ctx, grupBaslik, grupBaslikFont, onbellek));
      }
    }
    const ikonVar = Boolean(
      (def.headerComponentParams as { innerHeaderComponent?: unknown } | undefined)?.innerHeaderComponent,
    );
    const baslikGereken = baslikMetin > 0 ? Math.min(195, baslikMetin + 20 + (ikonVar ? 15 : 0)) : 0;

    let veriGereken = 0;
    if (def.cellDataType === "boolean") {
      veriGereken = 44;
    } else {
      const formatterKullan = typeof def.valueFormatter === "function";
      let maksVeri = 0;
      for (const n of nodlar) {
        let val: unknown;
        try {
          val = api.getCellValue({ rowNode: n, colKey: col, useFormatter: formatterKullan });
        } catch {
          continue;
        }
        if (val == null || val === "") continue;
        const w = metinOlc(ctx, String(val), hucreFont, onbellek);
        if (w > maksVeri) maksVeri = w;
      }
      for (const n of pinNodlar) {
        let val: unknown;
        try {
          val = api.getCellValue({ rowNode: n, colKey: col, useFormatter: formatterKullan });
        } catch {
          continue;
        }
        if (val == null || val === "") continue;
        const w = metinOlc(ctx, String(val), kalinHucreFont, onbellek);
        if (w > maksVeri) maksVeri = w;
      }

      if (def.cellRenderer) {
        veriGereken = maksVeri > 0 ? maksVeri + ol(36) : (def.width ?? col.getActualWidth());
      } else {
        veriGereken = maksVeri > 0 ? maksVeri + 18 : 0;
      }
    }

    const gridMin = col.getMinWidth() ?? ol(46);
    const enAz = Math.max(gridMin, ol(46));
    const gridMax = col.getMaxWidth() ?? Infinity;
    const maksTavan = def.maxWidth ?? secenek?.maksGenislik ?? ol(220);
    const enCok = Math.max(enAz, Math.min(gridMax, maksTavan));
    const ham = Math.max(baslikGereken, veriGereken) || (def.width ?? col.getActualWidth());
    const width = Math.max(enAz, Math.min(enCok, ham));

    olculen.push({
      colId,
      width,
      enCok,
      gridMax,
      flex: typeof def.flex === "number" && def.flex > 0 ? def.flex : 0,
      pinned: Boolean(col.getPinned()),
    });
  }

  if (!olculen.length) return;

  if (!hedefSet) {
    const kullanilabilir = (secenek?.kapsayiciGenislik ?? 0) - 16;
    const mevcutToplam = sabitGenislik + olculen.reduce((t, x) => t + x.width, 0);
    let kalan = kullanilabilir > 0 ? kullanilabilir - mevcutToplam : 0;

    if (kalan > 0) {
      const flexli = olculen.filter((x) => x.flex > 0);
      const adaylar =
        flexli.length > 0
          ? flexli
          : (() => {
              const esnek = olculen.filter((x) => !x.pinned && x.enCok > x.width);
              return esnek.length > 0 ? esnek : olculen.filter((x) => !x.pinned && x.gridMax > x.width);
            })();

      const agirlik = (x: (typeof olculen)[number]) => (flexli.length > 0 ? x.flex : Math.max(1, x.width));

      for (let tur = 0; tur < 4 && kalan > 0.5; tur++) {
        const musait = adaylar.filter((x) => x.width < x.gridMax - 0.5);
        if (!musait.length) break;
        const toplamAgirlik = musait.reduce((t, x) => t + agirlik(x), 0);
        if (toplamAgirlik <= 0) break;
        let dagitilan = 0;
        for (const x of musait) {
          const pay = (kalan * agirlik(x)) / toplamAgirlik;
          const ek = Math.min(pay, x.gridMax - x.width);
          x.width += ek;
          dagitilan += ek;
        }
        if (dagitilan < 0.5) break;
        kalan -= dagitilan;
      }
    }
  }

  api.applyColumnState({
    state: olculen.map((x) => ({ colId: x.colId, width: Math.round(x.width), flex: null })),
    applyOrder: false,
  });
}
