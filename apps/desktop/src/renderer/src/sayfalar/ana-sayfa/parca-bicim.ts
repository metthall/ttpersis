import { PARA_ALANLARI, type WidgetParcasi } from "../../../../shared/widget-tasarim";
import { tl } from "../../lib/bicim";

const sayi = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
export function parcaMetni(p: WidgetParcasi, deger: number | null, payda: number | null): string {
  const bicim = (n: number | null, m: string) => n === null || !Number.isFinite(n) ? "—" : PARA_ALANLARI.includes(m) ? `${tl(n / 100)} ₺` : `${sayi.format(n)}${m.endsWith("Yuzde") ? " %" : ""}`;
  const pay = `${p.isaret && deger !== null && deger >= 0 ? "+" : ""}${bicim(deger, p.metrik)}`;
  return `${p.onEk}${pay}${p.tur === "oran" ? ` / ${bicim(payda, p.payda || p.metrik)}` : ""}${p.sonEk}`;
}
