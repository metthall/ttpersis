/** VeriTablosu ↔ Görünümler bağı: tablonun durumunu canlı kayda yazar, görünüm uygulanınca canlı kayıttan uygular. */
import { useEffect, useRef, type RefObject } from "react";
import type { ColDef, ColGroupDef, GridApi } from "ag-grid-community";
import { tabloCanliOku, tabloCanliYaz, tabloVarsayilanKaydet, useGorunum, type TabloDurumu } from "./gorunum";

const DAHILI = new Set(["ag-Grid-SelectionColumn", "ag-Grid-AutoColumn"]);

export function tabloDurumuOku(api: GridApi | null): TabloDurumu {
  if (!api) return { sutunlar: [], suzgec: null };
  const sutunlar = api.getColumnState().filter((c) => !DAHILI.has(c.colId)).map((c) => {
    // hide/pinned/sort her zaman yazılır: aksi halde geri uygularken AG Grid alanı değiştirmez
    const d: TabloDurumu["sutunlar"][number] = {
      colId: c.colId, hide: !!c.hide, pinned: c.pinned === "left" || c.pinned === "right" ? c.pinned : null,
      sort: c.sort ?? null, sortIndex: c.sortIndex ?? null,
    };
    if (c.width) d.width = Math.round(c.width);
    return d;
  });
  const m = api.getFilterModel() as Record<string, unknown> | null;
  return { sutunlar, suzgec: m && Object.keys(m).length ? structuredClone(m) : null };
}

/** Sütun kümesinden kısa, kararlı imza (anahtar verilmeyen tablolar için). */
export function kolonImzasi(defs: Array<ColDef | ColGroupDef>): string {
  const ids: string[] = [];
  const gez = (liste: Array<ColDef | ColGroupDef>) => {
    for (const d of liste) {
      if ("children" in d && d.children) gez(d.children);
      else {
        const c = d as ColDef;
        ids.push(c.colId ?? (typeof c.field === "string" ? c.field : c.headerName ?? ""));
      }
    }
  };
  gez(defs);
  let h = 2166136261;
  for (const ch of ids.join("|")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

function uygula(api: GridApi, d: TabloDurumu) {
  api.applyColumnState({
    state: d.sutunlar.map((s) => ({ colId: s.colId, hide: s.hide, pinned: s.pinned, width: s.width, sort: s.sort ?? null, sortIndex: s.sortIndex ?? null })),
    applyOrder: true,
  });
  try { api.setFilterModel(d.suzgec); } catch { /* artık olmayan sütunun süzgeci */ }
}

export function useGorunumBagla(apiRef: RefObject<GridApi | null>, anahtar: string, hazir: boolean, imza: string) {
  const gorunum = useGorunum();
  const baskila = useRef(0);

  useEffect(() => {
    const api = apiRef.current;
    if (!api || !hazir) return;
    // Önce kod tanımındaki hâl (ilk kez), sonra varsa bilinen canlı durum
    tabloVarsayilanKaydet(anahtar, tabloDurumuOku(api));
    const d = tabloCanliOku(anahtar);
    if (d) { baskila.current = Date.now() + 700; uygula(api, d); } else tabloCanliYaz(anahtar, tabloDurumuOku(api));
  }, [gorunum.surum, hazir, anahtar, imza, apiRef]);

  useEffect(() => {
    const api = apiRef.current;
    if (!api || !hazir) return;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    const degisti = (e: object) => {
      if ("finished" in e && e.finished === false) return; // sürükleme sürerken yazma
      if (Date.now() < baskila.current) return;
      clearTimeout(zamanlayici);
      zamanlayici = setTimeout(() => { if (!api.isDestroyed()) tabloCanliYaz(anahtar, tabloDurumuOku(api)); }, 150);
    };
    const olaylar = ["columnMoved", "columnVisible", "columnResized", "columnPinned", "sortChanged", "filterChanged"] as const;
    for (const o of olaylar) api.addEventListener(o, degisti);
    return () => {
      clearTimeout(zamanlayici);
      if (!api.isDestroyed()) for (const o of olaylar) api.removeEventListener(o, degisti);
    };
  }, [anahtar, hazir, apiRef]);
}
