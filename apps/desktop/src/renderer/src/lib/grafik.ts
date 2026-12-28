/** Grafik ortakları: AG Charts Community (MIT) modül kaydı, uygulama temasına uyan grafik teması, kısa TL biçimi. */
import { AllCommunityModule, ModuleRegistry, type AgChartTheme } from "ag-charts-community";

ModuleRegistry.registerModules([AllCommunityModule]);

export const GRAFIK_RENKLERI = ["#0ea5e9", "#6366f1", "#f59e0b", "#94a3b8", "#16a34a", "#db2777", "#0d9488", "#a16207", "#9333ea", "#dc2626"];

/** Pano renk paletleri (sıralı kategorik renkler). "okyanus": lacivert zeminde mavi / camgöbeği / turuncu / kırmızı. */
export const PALETLER: Record<string, { ad: string; renkler: string[] }> = {
  varsayilan: { ad: "Gök", renkler: GRAFIK_RENKLERI },
  okyanus: { ad: "Okyanus", renkler: ["#3b82f6", "#22c3d6", "#fb923c", "#f43f5e", "#a78bfa", "#34d399", "#facc15", "#64748b", "#ec4899", "#2dd4bf"] },
  gunbatimi: { ad: "Gün batımı", renkler: ["#f97316", "#ef4444", "#ec4899", "#a855f7", "#6366f1", "#f59e0b", "#fb7185", "#c084fc", "#facc15", "#14b8a6"] },
  orman: { ad: "Orman", renkler: ["#15803d", "#65a30d", "#0d9488", "#ca8a04", "#78716c", "#4d7c0f", "#0891b2", "#a16207", "#22c55e", "#84cc16"] },
  pastel: { ad: "Pastel", renkler: ["#93c5fd", "#99f6e4", "#fdba74", "#fca5a5", "#c4b5fd", "#86efac", "#fde68a", "#cbd5e1", "#f9a8d4", "#a5f3fc"] },
  mavi: { ad: "Tek ton mavi", renkler: ["#1d4ed8", "#3b82f6", "#60a5fa", "#93c5fd", "#1e3a8a", "#2563eb", "#bfdbfe", "#172554"] },
  kurumsal: { ad: "Kurumsal", renkler: ["#1e293b", "#2563eb", "#94a3b8", "#0ea5e9", "#475569", "#38bdf8", "#cbd5e1", "#1e40af"] },
  canli: { ad: "Canlı", renkler: ["#e11d48", "#2563eb", "#16a34a", "#f59e0b", "#7c3aed", "#0891b2", "#db2777", "#65a30d"] },
};
export const paletRenkleri = (ad?: string) => (PALETLER[ad ?? ""] ?? PALETLER.varsayilan!).renkler;

/** Lacivert "yönetici" zemini: pano kapsayıcısına CSS değişkeni olarak verilir (kartlar, ızgara ve grafik yazıları uyar). */
export const LACIVERT_ZEMIN: Record<string, string> = {
  "--background": "#0b1a36", "--card": "#10224a", "--card-foreground": "#e6edf7", "--foreground": "#e6edf7",
  "--muted": "#152a54", "--muted-foreground": "#93a4c3", "--border": "#1f3a68", "--accent": "#1a3363",
  "--accent-foreground": "#e6edf7", "--input": "#1f3a68", "--popover": "#10224a", "--popover-foreground": "#e6edf7",
};

/** Kuruş → kısa TL metni (eksen ve kartlar için): 1.234.567,00 → "12,3 Bin" / "1,2 Mn". */
export function kisaTl(kurus: number): string {
  const tlDeger = kurus / 100;
  const m = Math.abs(tlDeger);
  const b = (v: number, ek: string) => `${v.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} ${ek}`;
  if (m >= 1e9) return b(tlDeger / 1e9, "Mr");
  if (m >= 1e6) return b(tlDeger / 1e6, "Mn");
  if (m >= 1e3) return b(tlDeger / 1e3, "Bin");
  return tlDeger.toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

let tuval: CanvasRenderingContext2D | null = null;
/**
 * Herhangi bir CSS rengini (oklch, calc() içeren tema değerleri, var() …) tarayıcıya çözdürüp "rgb(r, g, b)" / "rgba(…)" verir.
 * AG Charts calc()'lı oklch değerini okuyamıyor ("Malformed oklch color string"); çözülemezse yedek döner.
 */
export function cssRengi(deger: string, yedek: string): string {
  if (!deger) return yedek;
  try {
    tuval ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!tuval) return yedek;
    const el = document.createElement("span");
    el.style.color = deger;
    if (!el.style.color) return yedek; // geçersiz CSS rengi
    el.style.display = "none";
    document.body.appendChild(el);
    const hesaplanan = getComputedStyle(el).color; // calc()/var() burada çözülür
    el.remove();
    tuval.clearRect(0, 0, 1, 1);
    tuval.fillStyle = "#000";
    tuval.fillStyle = hesaplanan || deger;
    tuval.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = tuval.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a! / 255).toFixed(3)})`;
  } catch {
    return yedek;
  }
}

/** Uygulama temasının renklerini AG Charts temasına taşır (tuval CSS değişkeni okuyamaz, çözülmüş değer verilir). */
export function grafikTemasi(koyu: boolean, secenek: { renkler?: string[]; zemin?: "tema" | "lacivert" } = {}): AgChartTheme {
  const s = getComputedStyle(document.documentElement);
  const v = (ad: string, yedek: string) => cssRengi(s.getPropertyValue(ad).trim(), yedek);
  const lacivert = secenek.zemin === "lacivert";
  const renkler = secenek.renkler ?? GRAFIK_RENKLERI;
  return {
    baseTheme: koyu || lacivert ? "ag-default-dark" : "ag-default",
    palette: { fills: renkler, strokes: renkler },
    params: {
      fontFamily: getComputedStyle(document.body).fontFamily,
      backgroundColor: "transparent",
      foregroundColor: lacivert ? LACIVERT_ZEMIN["--foreground"] : v("--foreground", koyu ? "#e5e7eb" : "#111827"),
      borderColor: lacivert ? LACIVERT_ZEMIN["--border"] : v("--border", koyu ? "#374151" : "#e5e7eb"),
    },
  };
}
