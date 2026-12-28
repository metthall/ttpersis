/** Excel tarzı çoklu seçimli AG Grid sütun süzgeci ve kayan süzgeç bileşeni. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGridFilter, type CustomFilterProps, type CustomFloatingFilterProps } from "ag-grid-react";
import type { ColDef, IDoesFilterPassParams, IFilter, IRowNode, ValueFormatterParams } from "ag-grid-community";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { trAramaMetni } from "@/lib/grid";
import { cn } from "@/lib/utils";

export const BOS_DEGER = "(Boş)";

export interface ListeSuzgecModel {
  values: string[];
}

export interface ListeSuzgecParams {
  etiket?: (v: unknown) => string;
}

interface SecenekOgesi {
  deger: string;
  toplam: number;
  gecerli: number;
}

function degeriMetneCevir<T>(
  ham: unknown,
  node: IRowNode<T>,
  colDef: ColDef<T>,
  api: CustomFilterProps<T>["api"],
  column: CustomFilterProps<T>["column"],
  etiket?: (v: unknown) => string,
): string {
  if (etiket) {
    try {
      const m = etiket(ham);
      return m?.trim() ? m.trim() : BOS_DEGER;
    } catch { /* devam */ }
  }
  if (typeof colDef.valueFormatter === "function") {
    try {
      const p = {
        value: ham,
        data: node.data,
        node,
        colDef,
        column,
        api,
        context: undefined,
      } as unknown as ValueFormatterParams<T>;
      const m = colDef.valueFormatter(p);
      if (m != null && String(m).trim() !== "") return String(m).trim();
      return BOS_DEGER;
    } catch { /* devam */ }
  }
  if (ham == null) return BOS_DEGER;
  const s = String(ham).trim();
  return s === "" ? BOS_DEGER : s;
}

export function ListeSuzgeci<T = unknown>(props: CustomFilterProps<T, unknown, ListeSuzgecModel> & ListeSuzgecParams) {
  const { model, onModelChange, api, column, colDef, getValue, doesRowPassOtherFilter, etiket } = props;
  const [arama, setArama] = useState("");
  const [secenekler, setSecenekler] = useState<SecenekOgesi[]>([]);
  const aramaRef = useRef<HTMLInputElement>(null);

  const oku = useCallback((node: IRowNode<T>) => {
    const ham = getValue(node);
    return degeriMetneCevir(ham, node, colDef, api, column, etiket);
  }, [api, colDef, column, etiket, getValue]);

  const listeyiYenile = useCallback(() => {
    const harita = new Map<string, { toplam: number; gecerli: number }>();
    api.forEachNode((node) => {
      if (node.rowPinned || !node.data) return;
      const metin = oku(node);
      const mevcut = harita.get(metin) ?? { toplam: 0, gecerli: 0 };
      mevcut.toplam += 1;
      if (doesRowPassOtherFilter(node)) mevcut.gecerli += 1;
      harita.set(metin, mevcut);
    });
    const sirali: SecenekOgesi[] = [...harita.entries()]
      .map(([deger, s]) => ({ deger, ...s }))
      .sort((a, b) => {
        if (a.deger === BOS_DEGER) return 1;
        if (b.deger === BOS_DEGER) return -1;
        return a.deger.localeCompare(b.deger, "tr-TR");
      });
    setSecenekler(sirali);
  }, [api, doesRowPassOtherFilter, oku]);

  useEffect(() => {
    listeyiYenile();
  }, [listeyiYenile]);

  const seciliSet = useMemo(() => {
    if (!model) return null;
    return new Set(model.values);
  }, [model]);

  const doesFilterPass = useCallback((params: IDoesFilterPassParams<T>) => {
    if (!model) return true;
    const metin = oku(params.node);
    return model.values.includes(metin);
  }, [model, oku]);

  const getModelAsString = useCallback((m: ListeSuzgecModel | null) => {
    if (!m || !m.values.length) return "";
    if (m.values.length === 1) return m.values[0]!;
    return `${m.values.length} seçili`;
  }, []);

  const afterGuiAttached = useCallback(() => {
    listeyiYenile();
    setTimeout(() => aramaRef.current?.focus(), 0);
  }, [listeyiYenile]);

  useGridFilter({
    doesFilterPass,
    getModelAsString,
    afterGuiAttached,
  });

  const gorunen = useMemo(() => {
    const q = trAramaMetni(arama);
    if (!q) return secenekler;
    return secenekler.filter((o) => trAramaMetni(o.deger).includes(q));
  }, [arama, secenekler]);

  const tumDegerler = useMemo(() => secenekler.map((o) => o.deger), [secenekler]);
  const aktifSeciliSayisi = seciliSet ? tumDegerler.filter((d) => seciliSet.has(d)).length : tumDegerler.length;

  const degistir = (deger: string) => {
    const baz = seciliSet ? new Set(seciliSet) : new Set(tumDegerler);
    if (baz.has(deger)) baz.delete(deger);
    else baz.add(deger);
    if (baz.size === tumDegerler.length) onModelChange(null);
    else onModelChange({ values: [...baz] });
  };

  const tumunuSec = () => {
    if (!arama.trim()) {
      onModelChange(null);
      return;
    }
    const baz = seciliSet ? new Set(seciliSet) : new Set<string>();
    for (const o of gorunen) baz.add(o.deger);
    if (baz.size >= tumDegerler.length) onModelChange(null);
    else onModelChange({ values: [...baz] });
  };

  const temizle = () => {
    if (!arama.trim()) {
      onModelChange({ values: [] });
      return;
    }
    const baz = seciliSet ? new Set(seciliSet) : new Set(tumDegerler);
    for (const o of gorunen) baz.delete(o.deger);
    onModelChange({ values: [...baz] });
  };

  return (
    <div className="flex w-60 flex-col gap-1.5 bg-popover p-2 text-xs text-popover-foreground">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1.5 left-2 size-3.5 text-muted-foreground" />
        <input
          ref={aramaRef}
          type="text"
          value={arama}
          onChange={(e) => setArama(e.target.value)}
          placeholder="Değer ara…"
          className="h-7 w-full rounded-md border border-input bg-background pr-6 pl-7 text-xs outline-none focus:border-ring"
        />
        {arama && (
          <button
            type="button"
            onClick={() => setArama("")}
            className="absolute top-1.5 right-1.5 text-muted-foreground hover:text-foreground"
            title="Aramayı temizle"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
        <div className="flex items-center gap-2">
          <button type="button" onClick={tumunuSec} className="font-medium text-primary hover:underline">
            Tümünü seç
          </button>
          <span className="text-muted-foreground">·</span>
          <button type="button" onClick={temizle} className="text-muted-foreground hover:text-foreground hover:underline">
            Temizle
          </button>
        </div>
        <span className="tabular text-muted-foreground">
          {aktifSeciliSayisi}/{tumDegerler.length}
        </span>
      </div>

      <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-md border bg-card p-1">
        {gorunen.length === 0 ? (
          <div className="px-2 py-3 text-center text-muted-foreground">Eşleşen değer yok</div>
        ) : (
          gorunen.map((o) => {
            const secili = !seciliSet || seciliSet.has(o.deger);
            const pasif = o.gecerli === 0 && !secili;
            return (
              <button
                key={o.deger}
                type="button"
                onClick={() => degistir(o.deger)}
                className={cn(
                  "flex w-full items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-accent/70",
                  pasif && "opacity-55",
                )}
              >
                <span
                  className={cn(
                    "flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border",
                    secili ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background",
                  )}
                >
                  {secili && <Check className="size-2.5 stroke-[3]" />}
                </span>
                <span className={cn("min-w-0 flex-1 truncate", o.deger === BOS_DEGER && "italic text-muted-foreground")}>
                  {o.deger}
                </span>
                <span className="tabular shrink-0 rounded bg-muted px-1.5 py-px text-[10px] text-muted-foreground">
                  {o.gecerli !== o.toplam ? `${o.gecerli}/${o.toplam}` : o.toplam}
                </span>
              </button>
            );
          })
        )}
      </div>

      {model && (
        <button
          type="button"
          onClick={() => onModelChange(null)}
          className="flex items-center justify-center gap-1 rounded-md border py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3" /> Süzgeci kaldır
        </button>
      )}
    </div>
  );
}

export function ListeKayanSuzgec<T = unknown>(props: CustomFloatingFilterProps<IFilter, T, unknown, ListeSuzgecModel>) {
  const { model, onModelChange, showParentFilter } = props;
  const aktif = model != null;
  const etiket = !aktif
    ? "Tümü"
    : model.values.length === 0
      ? "Hiçbiri"
      : model.values.length === 1
        ? model.values[0]!
        : `${model.values.length} seçili`;

  return (
    <div className="flex h-full w-full items-center gap-1">
      <button
        type="button"
        onClick={() => showParentFilter()}
        className={cn(
          "flex h-6 min-w-0 flex-1 items-center justify-between gap-1 rounded-md border px-2 text-left text-[11px] transition-colors",
          aktif
            ? "border-primary/50 bg-primary/10 font-medium text-primary hover:bg-primary/15"
            : "border-input bg-card text-muted-foreground hover:border-ring/60 hover:text-foreground",
        )}
        title={aktif ? model.values.join(", ") || "Hiçbiri" : "Listeden seç"}
      >
        <span className="truncate">{etiket}</span>
        <ChevronDown className="size-3 shrink-0 opacity-70" />
      </button>
      {aktif && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onModelChange(null);
          }}
          className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Süzgeci temizle"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

export const LISTE_SUZGEC = {
  filter: ListeSuzgeci,
  floatingFilterComponent: ListeKayanSuzgec,
  suppressFloatingFilterButton: true,
} as const;
