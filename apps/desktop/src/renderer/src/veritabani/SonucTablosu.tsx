/** Sorgu sonucunu AG Grid'de gösterir (kolonlar dinamik; satırlar dizi). */
import { useMemo } from "react";
import type { ColDef } from "ag-grid-community";
import type { SorguSonucu } from "../../../shared/api";
import { VeriTablosu } from "@/components/VeriTablosu";

type Satir = Record<string, unknown>;

export function SonucTablosu({ sonuc }: { sonuc: SorguSonucu }) {
  const { satirlar, kolonlar } = useMemo(() => {
    // Aynı adlı kolonlar (ör. iki tablodan "id") ayrı alan adı alır
    const alanlar = sonuc.kolonlar.map((k, i) => `c${i}`);
    const kolonlar: ColDef<Satir>[] = sonuc.kolonlar.map((k, i) => ({
      field: alanlar[i], headerName: k, headerTooltip: k,
      valueFormatter: (p) => (p.value === null ? "NULL" : String(p.value)),
      cellClass: (p) => (p.value === null ? "italic text-muted-foreground" : typeof p.value === "number" ? "tabular ag-right-aligned-cell" : undefined),
      comparator: (a, b) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1),
    }));
    const satirlar = sonuc.satirlar.map((r) => Object.fromEntries(r.map((v, i) => [alanlar[i]!, v])));
    return { satirlar, kolonlar };
  }, [sonuc]);

  return (
    <VeriTablosu<Satir>
      baslik="Sorgu Sonucu"
      aramaYerTutucu="Sonuçlarda ara…"
      suzgecteBasla
      rowData={satirlar}
      columnDefs={kolonlar}
      defaultColDef={{ sortable: true, filter: true, resizable: true, minWidth: 80 }}
      autoSizeStrategy={{ type: "fitCellContents" }}
      enableCellTextSelection
      overlayNoRowsTemplate="Sonuç yok"
    />
  );
}
