/**
 * Veri modeli sonucunun gösterimi (Keşfet ve Panolar ortak). 26 bileşen türü:
 * - AG Charts Community (MIT): sütun / çubuk (gruplu, yığılmış, %100), çizgi, eğri, alan (yığılmış, %100), birleşik (sütun + çizgi,
 *   iki eksen), halka, pasta, dağılım, kabarcık, histogram.
 * - Kendi çizimimiz (AG'nin ücretli sürümündekilerin yerine): ısı tablosu, gösterge (yarım daire), çizgisel gösterge, sıralama listesi,
 *   trendli KPI, çoklu KPI, metin. Tablo AG Grid Community.
 * Sütun boyutu varsa önce pivotlanır. Satıra çift tıklama / grafik öğesine tıklama → detaya inme (boyut değerleri).
 */
import { useMemo } from "react";
import { AgGridReact } from "ag-grid-react";
import type { ColDef } from "ag-grid-community";
import { AgCharts } from "ag-charts-react";
import type { AgChartOptions } from "ag-charts-community";
import {
  bilesenTuru, pivotla, type BilesenTuru, type KartAyari, type ModelSonucu, type ModelSorgusu, type PivotSonucu, type SonucKolonu,
  type SorguGorunumu, type VeriTuru,
} from "@bordro/db/veri-modeli";
import type { RaporTablosu } from "@bordro/db/tipler";
import { tl } from "@/lib/bicim";
import { GRAFIK_RENKLERI, grafikTemasi } from "@/lib/grafik";
import { gridTema, gridYerel } from "@/lib/grid";
import { cn } from "@/lib/utils";

export function degerYaz(v: unknown, tur: VeriTuru, kisa = false): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v !== "number") return String(v);
  if (tur === "yuzde") return `${v < 0 ? "−" : ""}%${Math.abs(v).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
  if (kisa && (tur === "para" || tur === "sayi") && Math.abs(v) >= 1000) {
    const m = Math.abs(v);
    const [b, ek] = m >= 1e9 ? [1e9, "Mr"] : m >= 1e6 ? [1e6, "Mn"] : [1e3, "B"];
    return `${(v / b).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${ek}${tur === "para" ? " ₺" : ""}`;
  }
  if (tur === "para") return tl(v.toFixed(2));
  if (tur === "sayi") return v.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
  return String(v);
}

/** Pivot kolon anahtarından ("p3_o1") asıl değer kolonunu ("o1") bulur. */
const asilAnahtar = (anahtar: string) => anahtar.replace(/^p\d+_/, "");

/** Toplamı anlamlı kolonlar: toplam/sayı toplamalı ölçüler (hesaplanan alanlar ve ortalamalar toplanmaz). */
function toplanabilir(k: SonucKolonu, sorgu: ModelSorgusu): boolean {
  if (k.tur !== "olcu") return false;
  const o = sorgu.olculer[Number(asilAnahtar(k.anahtar).slice(1))];
  return !!o && (o.toplama === "toplam" || o.toplama === "say");
}

export function toplamSatiri(p: PivotSonucu, sorgu: ModelSorgusu): Record<string, string | number | null> | null {
  if (!p.satirlar.length) return null;
  const t: Record<string, string | number | null> = {};
  p.kolonlar.forEach((k, i) => {
    if (i === 0 && k.tur === "boyut") t[k.anahtar] = "Toplam";
    else if (toplanabilir(k, sorgu)) t[k.anahtar] = Math.round(p.satirlar.reduce((s, r) => s + (Number(r[k.anahtar]) || 0), 0) * 100) / 100;
  });
  return t;
}

/** KPI değeri: tek satırsa o, birden çok satırda toplanabilir ölçü toplanır, değilse son satır. */
function ozetDeger(p: PivotSonucu, k: SonucKolonu, sorgu: ModelSorgusu): number | null {
  if (!p.satirlar.length) return null;
  if (p.satirlar.length === 1 || !toplanabilir(k, sorgu)) {
    const v = p.satirlar.at(-1)![k.anahtar];
    return v === null || v === undefined ? null : Number(v);
  }
  return p.satirlar.reduce((s, r) => s + (Number(r[k.anahtar]) || 0), 0);
}

/** Excel/PDF çıktısı için rapor tablosu (Raporlar'ın çıktı altyapısı kullanılır). */
export function raporTablosu(baslik: string, sonuc: ModelSonucu, sorgu: ModelSorgusu): RaporTablosu {
  const p = pivotla(sonuc);
  return {
    baslik,
    kolonlar: p.kolonlar.map((k) => ({ alan: k.anahtar, baslik: k.ad, tur: k.veriTuru === "yuzde" ? "sayi" : k.veriTuru })),
    satirlar: p.satirlar,
    toplam: toplamSatiri(p, sorgu),
    uyarilar: sonuc.kesildi ? ["Sonuç ilk 1.000 satırla sınırlandı."] : [],
  };
}

const DEGER_KARTLARI = new Set<BilesenTuru>(["kpi", "kpiTrend", "cokluKpi", "gosterge", "cizgiselGosterge"]);
/** Kısa sayı: ayarlanmamışsa değer kartlarında (KPI, gösterge) açık. */
export const kisaMi = (tur: BilesenTuru, ayar?: KartAyari) => ayar?.kisa ?? DEGER_KARTLARI.has(tur);

type DetayDegeri = { alan: string; deger: string | number | null };
type Detay = (degerler: DetayDegeri[]) => void;

const GRAFIK_TURLERI = new Set<BilesenTuru>([
  "sutun", "sutunYigin", "sutunYuzde", "cubuk", "cubukYigin", "cubukYuzde", "cizgi", "cizgiEgri", "alan", "alanYigin", "alanYuzde",
  "birlesik", "halka", "pasta", "dagilim", "kabarcik", "histogram",
]);
/** Türün ölçü gereksinimi. */
export const EN_AZ_OLCU: Partial<Record<BilesenTuru, number>> = { dagilim: 2, kabarcik: 2 };

const kisaEksen = ({ value }: { value: number }) => value.toLocaleString("tr-TR", { notation: "compact", maximumFractionDigits: 1 });

function grafikSecenekleri(tur: BilesenTuru, p: PivotSonucu, o: {
  koyu: boolean; renkler: string[]; zemin?: "tema" | "lacivert"; yukseklik: number; kucuk: boolean; ayar: KartAyari;
  detay?: Detay; detayDegerleri: (r: Record<string, unknown>) => DetayDegeri[];
}): AgChartOptions | null {
  const boyutlar = p.kolonlar.filter((k) => k.tur === "boyut");
  const degerler = p.kolonlar.filter((k) => k.tur !== "boyut");
  if (!p.satirlar.length || !degerler.length) return null;
  const data = p.satirlar.map((r) => ({ ...r, _x: boyutlar.map((b) => r[b.anahtar] ?? "—").join(" · ") || "Tümü" }));
  const tema = grafikTemasi(o.koyu, { renkler: o.renkler, zemin: o.zemin });
  const tikla = o.detay ? { nodeClick: (e: { datum: Record<string, unknown> }) => o.detay!(o.detayDegerleri(e.datum)) } : undefined;
  const ipucu = (d: SonucKolonu) => ({
    renderer: ({ datum }: { datum: Record<string, unknown> }) => ({ content: `${datum._x} · ${d.ad}: ${degerYaz(datum[d.anahtar], d.veriTuru)}` }),
  });
  const etiket = (d: SonucKolonu) => (o.ayar.etiket
    ? { enabled: true, fontSize: 10, formatter: ({ value }: { value: number }) => degerYaz(value, d.veriTuru, true) } : undefined);
  const temel = {
    theme: tema, data, height: o.yukseklik,
    legend: { enabled: !o.ayar.lejantYok && degerler.length > 1, position: "bottom" as const },
  };
  const sayiEksen = (position: "left" | "bottom" | "right", yuzde = false) => ({
    type: "number" as const, position,
    label: { formatter: yuzde ? ({ value }: { value: number }) => `%${value}` : kisaEksen },
  });

  if (tur === "halka" || tur === "pasta") {
    const d = degerler[0]!;
    return {
      ...temel,
      series: [{
        type: tur === "halka" ? "donut" : "pie", angleKey: d.anahtar, legendItemKey: "_x", listeners: tikla,
        ...(tur === "halka" ? { innerRadiusRatio: 0.62 } : {}),
        calloutLabel: { enabled: !!o.ayar.etiket },
        tooltip: { renderer: ({ datum }: { datum: Record<string, unknown> }) => ({ content: `${datum._x}: ${degerYaz(datum[d.anahtar], d.veriTuru)}` }) },
      }],
      legend: { enabled: !o.ayar.lejantYok, position: o.kucuk ? "bottom" : "right" },
    } as AgChartOptions;
  }
  if (tur === "dagilim" || tur === "kabarcik") {
    const [x, y, z] = degerler;
    if (!x || !y) return null;
    return {
      ...temel,
      series: [{
        type: tur === "dagilim" ? "scatter" : "bubble", xKey: x.anahtar, yKey: y.anahtar, xName: x.ad, yName: y.ad,
        ...(tur === "kabarcik" ? { sizeKey: (z ?? y).anahtar, sizeName: (z ?? y).ad } : {}),
        labelKey: "_x", listeners: tikla,
        tooltip: { renderer: ({ datum }: { datum: Record<string, unknown> }) => ({
          heading: String(datum._x),
          content: [x, y, z].filter(Boolean).map((k) => `${k!.ad}: ${degerYaz(datum[k!.anahtar], k!.veriTuru)}`).join("<br>"),
        }) },
      }],
      axes: { x: { ...sayiEksen("bottom"), title: { text: x.ad } }, y: { ...sayiEksen("left"), title: { text: y.ad } } },
      legend: { enabled: false },
    } as AgChartOptions;
  }
  if (tur === "histogram") {
    const d = degerler[0]!;
    return {
      ...temel,
      series: [{ type: "histogram", xKey: d.anahtar, xName: d.ad, binCount: 10 }],
      axes: { x: { ...sayiEksen("bottom"), title: { text: d.ad } }, y: { type: "number", position: "left", title: { text: "Adet" } } },
      legend: { enabled: false },
    } as AgChartOptions;
  }
  if (tur === "birlesik") {
    const [ilk, ...diger] = degerler;
    return {
      ...temel,
      series: [
        { type: "bar", xKey: "_x", yKey: ilk!.anahtar, yName: ilk!.ad, listeners: tikla, tooltip: ipucu(ilk!), label: etiket(ilk!), cornerRadius: 2 },
        ...diger.map((d) => ({
          type: "line", xKey: "_x", yKey: d.anahtar, yName: d.ad, yKeyAxis: "y2", listeners: tikla, tooltip: ipucu(d),
          interpolation: { type: "smooth" }, marker: { enabled: false }, strokeWidth: 2,
        })),
      ],
      axes: { x: { type: "category", position: "bottom" }, y: sayiEksen("left"), ...(diger.length ? { y2: sayiEksen("right") } : {}) },
      legend: { enabled: !o.ayar.lejantYok, position: "bottom" },
    } as AgChartOptions;
  }
  const yatay = tur.startsWith("cubuk");
  const yigin = tur.endsWith("Yigin") || tur.endsWith("Yuzde");
  const yuzde = tur.endsWith("Yuzde");
  const seriTuru = tur.startsWith("cizgi") ? "line" : tur.startsWith("alan") ? "area" : "bar";
  return {
    ...temel,
    series: degerler.map((d) => ({
      type: seriTuru, xKey: "_x", yKey: d.anahtar, yName: d.ad, listeners: tikla, tooltip: ipucu(d),
      ...(seriTuru === "bar" ? { direction: yatay ? "horizontal" : "vertical", label: etiket(d), cornerRadius: 2 } : {}),
      ...(yigin ? { stacked: true } : {}),
      ...(yuzde ? { normalizedTo: 100 } : {}),
      ...(tur === "cizgiEgri" ? { interpolation: { type: "smooth" } } : {}),
      ...(seriTuru === "area" ? { fillOpacity: yigin ? 0.85 : 0.35, marker: { enabled: false } } : {}),
      ...(seriTuru === "line" ? { marker: { enabled: p.satirlar.length <= 24, size: 5 }, strokeWidth: 2 } : {}),
    })),
    axes: yatay
      ? { x: { type: "category", position: "left" }, y: sayiEksen("bottom", yuzde) }
      : { x: { type: "category", position: "bottom" }, y: sayiEksen("left", yuzde) },
  } as AgChartOptions;
}

// ---------- Kendi çizdiğimiz bileşenler ----------
const Bos = ({ metin }: { metin: string }) => <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">{metin}</div>;

function Kivilcim({ degerler, renk, yukseklik = 34 }: { degerler: number[]; renk: string; yukseklik?: number }) {
  if (degerler.length < 2) return null;
  const en = 200;
  const min = Math.min(...degerler);
  const max = Math.max(...degerler);
  const ol = max - min || 1;
  const nokta = degerler.map((v, i) => `${(i / (degerler.length - 1)) * en},${yukseklik - 2 - ((v - min) / ol) * (yukseklik - 4)}`);
  return (
    <svg viewBox={`0 0 ${en} ${yukseklik}`} preserveAspectRatio="none" className="w-full" style={{ height: yukseklik }} aria-hidden>
      <polyline points={`0,${yukseklik} ${nokta.join(" ")} ${en},${yukseklik}`} fill={renk} fillOpacity={0.14} stroke="none" />
      <polyline points={nokta.join(" ")} fill="none" stroke={renk} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function hedefBul(deger: number, hedef?: number): number {
  if (hedef && hedef > 0) return hedef;
  const ust = Math.abs(deger) * 1.25 || 1;
  const kuvvet = 10 ** Math.floor(Math.log10(ust));
  return Math.ceil(ust / kuvvet) * kuvvet;
}

function Gosterge({ deger, hedef, d, renk, kisa }: { deger: number; hedef: number; d: SonucKolonu; renk: string; kisa: boolean }) {
  const oran = Math.max(0, Math.min(1, deger / hedef));
  const r = 80;
  const nokta = (o: number) => {
    const a = Math.PI * (1 - o);
    return `${100 + r * Math.cos(a)} ${100 - r * Math.sin(a)}`;
  };
  return (
    <div className="flex h-full flex-col items-center justify-center px-3 pb-2">
      <svg viewBox="0 0 200 114" className="h-full max-h-56 w-full">
        <path d={`M ${nokta(0)} A ${r} ${r} 0 0 1 ${nokta(1)}`} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={16} strokeLinecap="round" />
        {oran > 0.001 && <path d={`M ${nokta(0)} A ${r} ${r} 0 0 1 ${nokta(oran)}`} fill="none" stroke={renk} strokeWidth={16} strokeLinecap="round" />}
        <text x={100} y={90} textAnchor="middle" fill="currentColor" fontSize={20} fontWeight={600}>{degerYaz(deger, d.veriTuru, kisa)}</text>
        <text x={100} y={108} textAnchor="middle" fill="currentColor" fillOpacity={0.6} fontSize={9}>
          %{Math.round(oran * 100)} · hedef {degerYaz(hedef, d.veriTuru, true)}
        </text>
      </svg>
      <div className="truncate text-xs text-muted-foreground">{d.ad}</div>
    </div>
  );
}

function CizgiselGosterge({ deger, hedef, d, renk, kisa }: { deger: number; hedef: number; d: SonucKolonu; renk: string; kisa: boolean }) {
  const oran = Math.max(0, Math.min(1, deger / hedef));
  return (
    <div className="flex h-full flex-col justify-center gap-2 px-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-2xl font-semibold tabular-nums">{degerYaz(deger, d.veriTuru, kisa)}</span>
        <span className="text-xs text-muted-foreground">%{Math.round(oran * 100)}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full transition-all" style={{ width: `${oran * 100}%`, background: renk }} />
      </div>
      <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">{d.ad}</span><span className="shrink-0">hedef {degerYaz(hedef, d.veriTuru, true)}</span>
      </div>
    </div>
  );
}

function IsiTablosu({ p, renk, kisa, detay, detayDegerleri }: {
  p: PivotSonucu; renk: string; kisa: boolean; detay?: Detay; detayDegerleri: (r: Record<string, unknown>) => DetayDegeri[];
}) {
  const boyutlar = p.kolonlar.filter((k) => k.tur === "boyut");
  const degerler = p.kolonlar.filter((k) => k.tur !== "boyut");
  const sayilar = p.satirlar.flatMap((r) => degerler.map((d) => Number(r[d.anahtar])).filter((v) => Number.isFinite(v)));
  const min = Math.min(...sayilar);
  const max = Math.max(...sayilar);
  const ton = (v: unknown) => {
    const n = Number(v);
    if (v === null || v === undefined || !Number.isFinite(n) || max === min) return undefined;
    return `color-mix(in srgb, ${renk} ${Math.round(8 + ((n - min) / (max - min)) * 80)}%, transparent)`;
  };
  return (
    <div className="h-full overflow-auto">
      <table className="w-full border-separate border-spacing-0.5 text-[11px]">
        <thead className="sticky top-0 bg-card">
          <tr>
            {p.kolonlar.map((k) => (
              <th key={k.anahtar} className={cn("whitespace-nowrap px-1.5 py-1 font-medium text-muted-foreground", k.tur === "boyut" ? "text-left" : "text-right")}>{k.ad}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {p.satirlar.map((r, i) => (
            <tr key={i} className={cn(detay && "cursor-pointer hover:opacity-80")} onClick={detay ? () => detay(detayDegerleri(r)) : undefined}>
              {boyutlar.map((b) => <td key={b.anahtar} className="max-w-40 truncate px-1.5 py-1">{degerYaz(r[b.anahtar], b.veriTuru)}</td>)}
              {degerler.map((d) => (
                <td key={d.anahtar} className="whitespace-nowrap rounded px-1.5 py-1 text-right tabular-nums" style={{ background: ton(r[d.anahtar]) }}>
                  {degerYaz(r[d.anahtar], d.veriTuru, kisa)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SiralamaListesi({ p, renkler, kisa, detay, detayDegerleri }: {
  p: PivotSonucu; renkler: string[]; kisa: boolean; detay?: Detay; detayDegerleri: (r: Record<string, unknown>) => DetayDegeri[];
}) {
  const boyutlar = p.kolonlar.filter((k) => k.tur === "boyut");
  const d = p.kolonlar.find((k) => k.tur !== "boyut");
  if (!d) return <Bos metin="Sıralama için bir ölçü seçin." />;
  const satirlar = [...p.satirlar].sort((a, b) => (Number(b[d.anahtar]) || 0) - (Number(a[d.anahtar]) || 0));
  const max = Math.max(...satirlar.map((r) => Math.abs(Number(r[d.anahtar]) || 0)), 1);
  return (
    <div className="h-full space-y-1.5 overflow-y-auto px-3 py-2">
      {satirlar.map((r, i) => (
        <button key={i} type="button" disabled={!detay} onClick={detay ? () => detay(detayDegerleri(r)) : undefined}
          className="block w-full text-left text-xs enabled:hover:opacity-80">
          <div className="flex items-baseline gap-2">
            <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">{i + 1}.</span>
            <span className="min-w-0 flex-1 truncate">{boyutlar.map((b) => r[b.anahtar] ?? "—").join(" · ") || "Tümü"}</span>
            <span className="tabular-nums">{degerYaz(r[d.anahtar], d.veriTuru, kisa)}</span>
          </div>
          <div className="ml-8 mt-0.5 h-1.5 rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(Math.abs(Number(r[d.anahtar]) || 0) / max) * 100}%`, background: renkler[i < 3 ? 0 : 1] }} />
          </div>
        </button>
      ))}
    </div>
  );
}

/** Metin kartı: satır başında "# " başlık, "- " madde; **kalın**. */
export function MetinKarti({ metin }: { metin?: string }) {
  if (!metin?.trim()) return <Bos metin="Metin kartı boş. Kart ayarlarından yazın." />;
  const kalin = (s: string) => s.split(/(\*\*[^*]+\*\*)/).map((x, i) => (x.startsWith("**") && x.endsWith("**") && x.length > 4 ? <strong key={i}>{x.slice(2, -2)}</strong> : x));
  return (
    <div className="h-full space-y-1 overflow-y-auto px-4 py-3 text-sm">
      {metin.split("\n").map((s, i) => (s.startsWith("# ")
        ? <div key={i} className="text-base font-semibold">{kalin(s.slice(2))}</div>
        : s.startsWith("- ") ? <div key={i} className="flex gap-1.5"><span className="text-muted-foreground">•</span><span>{kalin(s.slice(2))}</span></div>
        : <div key={i} className={cn(!s.trim() && "h-2")}>{kalin(s)}</div>))}
    </div>
  );
}

export function SonucGorunumu({ sonuc, sorgu, gorunum, koyu, detay, yukseklik = 340, kucuk = false, ayar = {}, renkler = GRAFIK_RENKLERI, zemin }: {
  sonuc: ModelSonucu;
  sorgu: ModelSorgusu;
  gorunum: BilesenTuru | SorguGorunumu;
  koyu: boolean;
  /** Detaya inme: tıklanan satırın boyut değerleri (alan id → değer). */
  detay?: Detay;
  yukseklik?: number;
  kucuk?: boolean;
  ayar?: KartAyari;
  renkler?: string[];
  zemin?: "tema" | "lacivert";
}) {
  const tur = bilesenTuru(gorunum);
  const p = useMemo(() => pivotla(sonuc), [sonuc]);
  const boyutlar = p.kolonlar.filter((k) => k.tur === "boyut");
  const degerler = p.kolonlar.filter((k) => k.tur !== "boyut");
  const kisa = kisaMi(tur, ayar);
  const detayDegerleri = (r: Record<string, unknown>): DetayDegeri[] =>
    boyutlar.filter((b) => b.alan).map((b) => ({ alan: b.alan!, deger: (r[b.anahtar] ?? null) as string | number | null }));

  const kolonlar = useMemo<ColDef[]>(() => p.kolonlar.map((k) => ({
    field: k.anahtar, headerName: k.ad, flex: 1, minWidth: kucuk ? 90 : 120, sortable: true,
    type: k.tur === "boyut" ? undefined : "rightAligned",
    valueFormatter: (x) => degerYaz(x.value, k.veriTuru, kisa),
    cellClass: k.tur === "hesap" ? "text-violet-600 dark:text-violet-400" : undefined,
  })), [p, kucuk, kisa]);
  const toplam = useMemo(() => { const t = toplamSatiri(p, sorgu); return t ? [t] : []; }, [p, sorgu]);

  const grafik = useMemo<AgChartOptions | null>(
    () => (GRAFIK_TURLERI.has(tur) ? grafikSecenekleri(tur, p, { koyu, renkler, zemin, yukseklik, kucuk, ayar, detay, detayDegerleri }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p, tur, koyu, renkler, zemin, yukseklik, kucuk, ayar, detay],
  );

  if (tur === "metin") return <MetinKarti metin={ayar.metin} />;
  if (!p.satirlar.length) return <Bos metin="Sonuç yok (süzgeçleri kontrol edin)." />;

  if (tur === "kpi" || tur === "kpiTrend") {
    const d = degerler[0];
    if (!d) return <Bos metin="KPI için bir ölçü seçin." />;
    const deger = ozetDeger(p, d, sorgu);
    const seri = tur === "kpiTrend" && boyutlar.length ? p.satirlar.map((r) => Number(r[d.anahtar]) || 0) : [];
    const son = seri.at(-1);
    const onceki = seri.at(-2);
    const degisim = son !== undefined && onceki ? ((son - onceki) / Math.abs(onceki)) * 100 : null;
    return (
      <div className="flex h-full flex-col justify-between gap-1 px-4 pb-2 pt-3">
        <div>
          <div className={cn("truncate font-semibold tabular-nums tracking-tight", kucuk ? "text-[26px] leading-8" : "text-4xl")}>
            {deger === null ? "—" : degerYaz(deger, d.veriTuru, kisa)}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="truncate">{d.ad}</span>
            {degisim !== null && Number.isFinite(degisim) && (
              <span className={cn("shrink-0 tabular-nums", degisim >= 0 ? "text-emerald-500" : "text-rose-500")} title="Son dönemin bir öncekine göre değişimi">
                {degisim >= 0 ? "▲" : "▼"} %{Math.abs(degisim).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
              </span>
            )}
          </div>
        </div>
        {tur === "kpiTrend" && (seri.length > 1
          ? <Kivilcim degerler={seri} renk={renkler[0]!} yukseklik={Math.max(28, Math.min(80, yukseklik - 90))} />
          : !boyutlar.length && <div className="text-[10px] text-muted-foreground">Trend için Satırlar'a dönem / ay ekleyin.</div>)}
      </div>
    );
  }
  if (tur === "cokluKpi") {
    if (!degerler.length) return <Bos metin="En az bir ölçü seçin." />;
    return (
      <div className={cn("grid h-full content-center gap-x-4 gap-y-2 px-4 py-2", degerler.length > 2 ? "grid-cols-3" : "grid-cols-2")}>
        {degerler.slice(0, 9).map((d, i) => {
          const v = ozetDeger(p, d, sorgu);
          return (
            <div key={d.anahtar} className="min-w-0 border-l-2 pl-2" style={{ borderColor: renkler[i % renkler.length] }}>
              <div className="truncate text-lg font-semibold tabular-nums">{v === null ? "—" : degerYaz(v, d.veriTuru, kisa)}</div>
              <div className="truncate text-[11px] text-muted-foreground">{d.ad}</div>
            </div>
          );
        })}
      </div>
    );
  }
  if (tur === "gosterge" || tur === "cizgiselGosterge") {
    const d = degerler[0];
    if (!d) return <Bos metin="Gösterge için bir ölçü seçin." />;
    const deger = ozetDeger(p, d, sorgu) ?? 0;
    const hedef = hedefBul(deger, ayar.hedef);
    return tur === "gosterge"
      ? <Gosterge deger={deger} hedef={hedef} d={d} renk={renkler[0]!} kisa={kisa} />
      : <CizgiselGosterge deger={deger} hedef={hedef} d={d} renk={renkler[0]!} kisa={kisa} />;
  }
  if (tur === "isi") return <IsiTablosu p={p} renk={renkler[0]!} kisa={kisa} detay={detay} detayDegerleri={detayDegerleri} />;
  if (tur === "siralama") return <SiralamaListesi p={p} renkler={renkler} kisa={kisa} detay={detay} detayDegerleri={detayDegerleri} />;
  if (tur === "tablo") {
    return (
      <AgGridReact theme={gridTema} localeText={gridYerel} rowData={p.satirlar} columnDefs={kolonlar}
        pinnedBottomRowData={toplam} getRowStyle={(x) => (x.node.rowPinned ? { fontWeight: 600 } : undefined)}
        onRowDoubleClicked={detay ? (e) => { if (!e.node.rowPinned && e.data) detay(detayDegerleri(e.data)); } : undefined}
        tooltipShowDelay={500} />
    );
  }
  const enAz = EN_AZ_OLCU[tur] ?? 1;
  if (degerler.length < enAz) return <Bos metin={`Bu grafik için en az ${enAz} ölçü gerekir.`} />;
  return grafik
    ? <div className="px-1 pt-1"><AgCharts options={grafik} /></div>
    : <Bos metin="Grafik için en az bir ölçü seçin." />;
}
