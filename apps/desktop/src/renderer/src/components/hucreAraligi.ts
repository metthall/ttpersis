/**
 * Excel benzeri hücre aralığı seçimi (AG Grid Community'de aralık seçimi yok; Enterprise özelliği).
 * Fareyle sürükleme, Shift+tık, Esc ile temizleme, Ctrl+C ile Excel'e (sekmeli metin) kopyalama ve sağ tık menüsü ögeleri.
 * Seçim görüntü satır dizini + sütun sırasıdır; sıralama/süzgeç değişince temizlenir. Hücreler DOM sınıfıyla boyanır
 * (sanal kaydırmada yeniden çizilen hücreler MutationObserver ile tekrar boyanır).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { GridApi } from "ag-grid-community";
import { toast } from "sonner";
import { Copy, ImageDown, Rows3, Sigma, Table2, X } from "lucide-react";
import type { SagTikOgesi } from "./SagTikMenusu";

interface Nokta { r: number; c: number }
interface Ayrim { r1: number; r2: number; c1: number; c2: number }

const SINIF = ["hucre-aralik", "hucre-aralik-ust", "hucre-aralik-alt", "hucre-aralik-sol", "hucre-aralik-sag"];
const SAYI = /^[-−]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;

const sayiCoz = (m: string): number | null => {
  const t = m.trim();
  if (!SAYI.test(t) || /^\d{10,}$/.test(t)) return null;
  const n = Number(t.replace("−", "-").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const sayiYaz = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const kac = (v: unknown) => String(v ?? "").replace(/\r?\n|\t/g, " ");

export function useHucreAraligi<T>(kapRef: RefObject<HTMLDivElement | null>, apiRef: RefObject<GridApi<T> | null>, satirSecimiVar: boolean) {
  const anchor = useRef<Nokta | null>(null);
  const odak = useRef<Nokta | null>(null);
  const suruklen = useRef(false);
  const kareTalebi = useRef(0);
  const [ozet, setOzet] = useState("");
  const [, yenile] = useState(0);

  const kolonlar = useCallback((): string[] => {
    const api = apiRef.current;
    if (!api) return [];
    return api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => !id.startsWith("ag-Grid-"));
  }, [apiRef]);

  const ayrim = useCallback((): Ayrim | null => {
    const a = anchor.current, o = odak.current;
    if (!a || !o) return null;
    return { r1: Math.min(a.r, o.r), r2: Math.max(a.r, o.r), c1: Math.min(a.c, o.c), c2: Math.max(a.c, o.c) };
  }, []);

  const cokluMu = useCallback(() => {
    const g = ayrim();
    return !!g && (g.r1 !== g.r2 || g.c1 !== g.c2);
  }, [ayrim]);

  const boya = useCallback(() => {
    cancelAnimationFrame(kareTalebi.current);
    kareTalebi.current = requestAnimationFrame(() => {
      const kap = kapRef.current;
      if (!kap) return;
      const g = cokluMu() ? ayrim() : null;
      const ids = kolonlar();
      kap.querySelectorAll<HTMLElement>(".ag-cell").forEach((el) => {
        const ac = SINIF.some((s) => el.classList.contains(s));
        if (!g) {
          if (ac) el.classList.remove(...SINIF);
          return;
        }
        const satir = el.closest<HTMLElement>(".ag-row");
        const r = satir && !satir.closest(".ag-floating-top, .ag-floating-bottom") ? Number(satir.getAttribute("row-index")) : NaN;
        const c = ids.indexOf(el.getAttribute("col-id") ?? "");
        const icinde = Number.isFinite(r) && c >= 0 && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
        if (!icinde) {
          if (ac) el.classList.remove(...SINIF);
          return;
        }
        el.classList.toggle("hucre-aralik", true);
        el.classList.toggle("hucre-aralik-ust", r === g.r1);
        el.classList.toggle("hucre-aralik-alt", r === g.r2);
        el.classList.toggle("hucre-aralik-sol", c === g.c1);
        el.classList.toggle("hucre-aralik-sag", c === g.c2);
      });
    });
  }, [kapRef, cokluMu, ayrim, kolonlar]);

  /** Seçili hücrelerin görünen metinleri (satır × sütun). */
  const degerler = useCallback((baslikla: boolean): string[][] => {
    const api = apiRef.current;
    const g = ayrim();
    if (!api || !g) return [];
    const ids = kolonlar().slice(g.c1, g.c2 + 1);
    const sonuc: string[][] = [];
    if (baslikla) sonuc.push(ids.map((id) => kac(api.getColumn(id)?.getColDef().headerName ?? id)));
    for (let r = g.r1; r <= g.r2; r++) {
      const node = api.getDisplayedRowAtIndex(r);
      if (!node) continue;
      sonuc.push(ids.map((id) => {
        const col = api.getColumn(id);
        return kac(api.getCellValue({ rowNode: node, colKey: id, useFormatter: typeof col?.getColDef().valueFormatter === "function" }));
      }));
    }
    return sonuc;
  }, [apiRef, ayrim, kolonlar]);

  const istatistik = useCallback(() => {
    const tum = degerler(false).flat();
    const sayilar = tum.map(sayiCoz).filter((n): n is number => n !== null);
    const toplam = sayilar.reduce((a, b) => a + b, 0);
    return {
      adet: tum.length,
      dolu: tum.filter((m) => m.trim()).length,
      sayisal: sayilar.length,
      toplam, ortalama: sayilar.length ? toplam / sayilar.length : 0,
      en_kucuk: sayilar.length ? Math.min(...sayilar) : 0,
      en_buyuk: sayilar.length ? Math.max(...sayilar) : 0,
    };
  }, [degerler]);

  const ozetle = useCallback(() => {
    if (!cokluMu()) { setOzet(""); return; }
    const s = istatistik();
    setOzet(s.sayisal ? `${s.adet} hücre · Toplam ${sayiYaz(s.toplam)} · Ort. ${sayiYaz(s.ortalama)} · Say ${s.sayisal}` : `${s.adet} hücre`);
  }, [cokluMu, istatistik]);

  const temizle = useCallback(() => {
    anchor.current = null; odak.current = null; suruklen.current = false;
    setOzet("");
    boya();
    yenile((x) => x + 1);
  }, [boya]);

  const kopyala = useCallback(async (baslikla: boolean) => {
    const v = degerler(baslikla);
    if (!v.length) return;
    try {
      await navigator.clipboard.writeText(v.map((s) => s.join("\t")).join("\n"));
      toast.success(`${(v.length - (baslikla ? 1 : 0)) * (v[0]?.length ?? 0)} hücre panoya kopyalandı`);
    } catch {
      toast.error("Panoya kopyalanamadı");
    }
  }, [degerler]);

  const bul = (hedef: EventTarget | null) => {
    if (!(hedef instanceof Element)) return null;
    const el = hedef.closest<HTMLElement>(".ag-cell");
    const satir = el?.closest<HTMLElement>(".ag-row");
    if (!el || !satir || satir.closest(".ag-floating-top, .ag-floating-bottom")) return null;
    return { el, r: Number(satir.getAttribute("row-index")), id: el.getAttribute("col-id") ?? "" };
  };

  useEffect(() => {
    const kap = kapRef.current;
    if (!kap) return;
    const noktaAl = (b: NonNullable<ReturnType<typeof bul>>): Nokta | null => {
      const c = kolonlar().indexOf(b.id);
      return c >= 0 && Number.isFinite(b.r) ? { r: b.r, c } : null;
    };
    const asagi = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest(".ag-selection-checkbox, .ag-checkbox, input, textarea, button, .ag-cell-inline-editing, .ag-cell-wrapper a")) return;
      const b = bul(e.target);
      if (!b) { if (cokluMu()) temizle(); return; }
      const n = noktaAl(b);
      if (!n) return;
      if (e.shiftKey && anchor.current) odak.current = n;
      else { anchor.current = n; odak.current = n; }
      suruklen.current = true;
      boya();
    };
    const hareket = (e: MouseEvent) => {
      if (!suruklen.current) return;
      const b = bul(document.elementFromPoint(e.clientX, e.clientY));
      const n = b && noktaAl(b);
      if (!n || (odak.current && n.r === odak.current.r && n.c === odak.current.c)) return;
      odak.current = n;
      if (cokluMu()) {
        kap.classList.add("hucre-aralik-suruk");
        window.getSelection()?.removeAllRanges();
      }
      boya();
    };
    const yukari = () => {
      if (!suruklen.current) return;
      suruklen.current = false;
      kap.classList.remove("hucre-aralik-suruk");
      ozetle();
      boya();
      yenile((x) => x + 1);
    };
    const tus = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, .ag-cell-inline-editing")) return;
      if (e.key === "Escape" && cokluMu()) { temizle(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && cokluMu()) {
        e.preventDefault();
        void kopyala(e.shiftKey);
      }
    };
    const gozlemci = new MutationObserver(() => { if (cokluMu()) boya(); });
    gozlemci.observe(kap, { childList: true, subtree: true });
    kap.addEventListener("mousedown", asagi);
    kap.addEventListener("mousemove", hareket);
    window.addEventListener("mouseup", yukari);
    kap.addEventListener("keydown", tus);
    return () => {
      gozlemci.disconnect();
      kap.removeEventListener("mousedown", asagi);
      kap.removeEventListener("mousemove", hareket);
      window.removeEventListener("mouseup", yukari);
      kap.removeEventListener("keydown", tus);
      cancelAnimationFrame(kareTalebi.current);
    };
  }, [kapRef, kolonlar, cokluMu, boya, ozetle, temizle, kopyala]);

  /** Sağ tıklanan hücre seçimin dışındaysa seçimi o hücreye indirger. */
  const sagTikHazirla = useCallback((r: number | null, colId: string) => {
    const g = cokluMu() ? ayrim() : null;
    const c = kolonlar().indexOf(colId);
    if (g && r !== null && c >= 0 && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return;
    if (cokluMu()) temizle();
    if (r !== null && c >= 0) { anchor.current = { r, c }; odak.current = { r, c }; }
  }, [cokluMu, ayrim, kolonlar, temizle]);

  const sec = useCallback((g: Ayrim) => {
    anchor.current = { r: g.r1, c: g.c1 };
    odak.current = { r: g.r2, c: g.c2 };
    ozetle();
    boya();
    yenile((x) => x + 1);
  }, [ozetle, boya]);

  const sutunuSec = useCallback((colId: string) => {
    const api = apiRef.current;
    const c = kolonlar().indexOf(colId);
    const n = api?.getDisplayedRowCount() ?? 0;
    if (c >= 0 && n > 0) sec({ r1: 0, r2: n - 1, c1: c, c2: c });
  }, [apiRef, kolonlar, sec]);

  const tumunuSec = useCallback(() => {
    const api = apiRef.current;
    const n = api?.getDisplayedRowCount() ?? 0;
    const k = kolonlar().length;
    if (n > 0 && k > 0) sec({ r1: 0, r2: n - 1, c1: 0, c2: k - 1 });
  }, [apiRef, kolonlar, sec]);

  /** Çok hücreli seçim varken sağ tık menüsüne eklenecek ögeler. */
  const menuOgeleri = useCallback((gorselAc?: (v: { basliklar: string[]; satirlar: string[][] }) => void): SagTikOgesi[] => {
    if (!cokluMu()) return [];
    const s = istatistik();
    const panoya = (m: string) => async () => {
      await navigator.clipboard.writeText(m).catch(() => undefined);
      toast.success("Panoya kopyalandı");
    };
    const g = ayrim()!;
    const ogeler: SagTikOgesi[] = [
      { etiket: `Seçili ${s.adet} hücreyi kopyala (Excel)`, ikon: Table2, kisayol: "Ctrl+C", onClick: () => kopyala(false) },
      { etiket: "Başlıklarla birlikte kopyala", ikon: Copy, kisayol: "Ctrl+Shift+C", onClick: () => kopyala(true) },
      ...(gorselAc ? [{
        etiket: "Görsel olarak kopyala…", ikon: ImageDown,
        onClick: () => { const v = degerler(true); if (v.length > 1) gorselAc({ basliklar: v[0]!, satirlar: v.slice(1) }); },
      } satisfies SagTikOgesi] : []),
    ];
    if (s.sayisal) {
      ogeler.push({
        etiket: "Seçim özeti", ikon: Sigma,
        altOgeler: [
          { etiket: `Toplam: ${sayiYaz(s.toplam)}`, onClick: panoya(sayiYaz(s.toplam)) },
          { etiket: `Ortalama: ${sayiYaz(s.ortalama)}`, onClick: panoya(sayiYaz(s.ortalama)) },
          { etiket: `En küçük: ${sayiYaz(s.en_kucuk)}`, onClick: panoya(sayiYaz(s.en_kucuk)) },
          { etiket: `En büyük: ${sayiYaz(s.en_buyuk)}`, onClick: panoya(sayiYaz(s.en_buyuk)) },
          { etiket: `Sayısal hücre: ${s.sayisal} / Dolu: ${s.dolu}`, devreDisi: true },
        ],
      });
    }
    if (satirSecimiVar) {
      ogeler.push({
        etiket: `Aralıktaki ${g.r2 - g.r1 + 1} satırı işaretle`, ikon: Rows3,
        onClick: () => {
          const api = apiRef.current;
          if (!api) return;
          const nodlar = [];
          for (let r = g.r1; r <= g.r2; r++) { const n = api.getDisplayedRowAtIndex(r); if (n) nodlar.push(n); }
          api.setNodesSelected({ nodes: nodlar, newValue: true });
        },
      });
    }
    ogeler.push({ etiket: "Seçimi temizle", ikon: X, kisayol: "Esc", onClick: temizle });
    return ogeler;
  }, [cokluMu, istatistik, ayrim, kopyala, temizle, satirSecimiVar, apiRef, degerler]);

  return { ozet, temizle, sagTikHazirla, menuOgeleri, sutunuSec, tumunuSec };
}
