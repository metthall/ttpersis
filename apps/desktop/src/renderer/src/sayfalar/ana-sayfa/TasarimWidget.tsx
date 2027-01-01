import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AnaWidgetOgesi } from "../../../../shared/api";
import { KAYNAKLAR, KAYNAK_SINIRLARI, PARA_ALANLARI, tasarimSema, type WidgetSekmesi } from "../../../../shared/widget-tasarim";
import { islemIzni } from "../../lib/alan-izin";
import { tl } from "../../lib/bicim";
import { cn } from "../../lib/utils";
import type { WidgetBaglami } from "./tipler";
import { ParcaTuvali } from "./ParcaTuvali";
import { gostergeDegeri, kaynakIzinli, kaynakSatirlari, metrikIzinli, satirlariSuz, type TasarimSatiri } from "./tasarim-veri";

const sayi = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
export function degerBicim(v: unknown, m: string): string {
  if (v === null || v === undefined || typeof v !== "number" || !Number.isFinite(v)) return "—";
  return PARA_ALANLARI.includes(m) ? `${tl(v / 100)} ₺` : `${sayi.format(v)}${m.endsWith("Yuzde") ? " %" : ""}`;
}
const alanAdi = (s: WidgetSekmesi, m: string) => (KAYNAKLAR[s.kaynak].alanlar as Record<string, string>)[m] ?? m;
const renkler = ["var(--primary)", "var(--info)", "var(--success)", "var(--warning)", "var(--destructive)"];

function SekmeIcerik({ s, b, renk }: { s: WidgetSekmesi; b: WidgetBaglami; renk: string }) {
  if (s.sablon === "serbest") return <ParcaTuvali parcalar={s.parcalar ?? []} b={b} />;
  if (s.sablon === "not") return <div className="h-full overflow-auto whitespace-pre-wrap text-sm">{s.not || "Not eklenmedi."}</div>;
  if (!kaynakIzinli(s.kaynak, islemIzni) || s.metrikler.some((m) => !metrikIzinli(m, islemIzni))) return <p className="text-xs text-muted-foreground">Bu veriyi görüntüleme yetkiniz yok.</p>;
  const palet = [renk, ...renkler.filter((r) => r !== renk)];
  const ham = kaynakSatirlari(s.kaynak, b);
  if (ham === null) return <p role="status" className="text-xs text-muted-foreground">Veri henüz yüklenmedi veya bu kaynak kullanılamıyor.</p>;
  const tum = satirlariSuz(ham, s);
  if (!tum.length) return <p className="text-xs text-muted-foreground">Seçili dönem ve filtrede kayıt yok.</p>;
  const rows = tum.slice(0, s.limit);
  const m = s.metrikler[0]!;
  const etiket = KAYNAKLAR[s.kaynak].etiket;
  const toplam = gostergeDegeri(tum, m, s.kaynak);
  const grafikRows = rows.map((r) => ({ ...r, [etiket]: String(r[etiket] ?? ""), ...Object.fromEntries(s.metrikler.map((a) => [a, typeof r[a] === "number" ? (PARA_ALANLARI.includes(a) ? Number(r[a]) / 100 : r[a]) : null])) }));
  const grafikEtiket = (v: unknown, ad: unknown) => {
    const alan = s.metrikler.find((a) => alanAdi(s, a) === ad) ?? m;
    return [degerBicim(typeof v === "number" && PARA_ALANLARI.includes(alan) ? Math.round(v * 100) : v, alan), String(ad)];
  };
  const kpi = (alan: string) => <div key={alan} className="min-w-0"><div className="truncate text-[11px] text-muted-foreground">{alanAdi(s, alan)}</div><div className="truncate text-2xl font-semibold tabular-nums" style={{ color: renk }} title={degerBicim(gostergeDegeri(tum, alan, s.kaynak), alan)}>{degerBicim(gostergeDegeri(tum, alan, s.kaynak), alan)}</div>{(s.kaynak === "trend" || alan.endsWith("Yuzde")) && <div className="truncate text-[10px] text-muted-foreground">{s.kaynak === "trend" ? "En son dönem" : `Son kayıt: ${String(tum.at(-1)?.[etiket] ?? "")}`}</div>}</div>;
  if (s.sablon === "kpi") return <div className="flex h-full flex-col justify-center gap-1">{kpi(m)}{s.gorunum !== "sade" && <div className="h-10 min-h-6"><ResponsiveContainer width="100%" height="100%"><LineChart data={grafikRows}><Line dataKey={m} stroke={renk} dot={false} strokeWidth={2} /></LineChart></ResponsiveContainer></div>}</div>;
  if (s.sablon === "ozet") return <div className="grid h-full content-start gap-4 overflow-auto" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>{s.metrikler.map(kpi)}</div>;
  if (s.sablon === "hedef") {
    const oran = toplam === null ? null : Math.max(0, Math.min(100, toplam / s.hedef * 100));
    return <div className="flex h-full flex-col justify-center gap-3">{kpi(m)}<div className="text-xs text-muted-foreground">Hedef: {degerBicim(s.hedef, m)} · {oran === null ? "Veri yok" : `%${sayi.format(toplam! / s.hedef * 100)}`}</div><div role="progressbar" aria-label={alanAdi(s, m)} aria-valuenow={oran ?? undefined} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${oran ?? 0}%`, background: renk }} /></div></div>;
  }
  if (["tablo", "takvim"].includes(s.sablon)) return <div className="h-full overflow-auto"><table className="w-full text-xs"><thead className="sticky top-0 bg-card" style={{ color: renk }}><tr><th className="p-2 text-left">{s.sablon === "takvim" ? "Tarih / Başlık" : "Başlık"}</th>{s.metrikler.map((a) => <th key={a} className="p-2 text-right">{alanAdi(s, a)}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-t"><td className="p-2">{s.sablon === "takvim" && <span className="mr-2 text-muted-foreground">{String(r.gun ?? r.vadeTarihi ?? "")}</span>}{String(r[etiket] ?? "")}</td>{s.metrikler.map((a) => <td key={a} className="p-2 text-right tabular-nums">{degerBicim(r[a], a)}</td>)}</tr>)}</tbody></table>{tum.length > rows.length && <p className="p-2 text-xs text-muted-foreground">{tum.length} kaydın ilk {rows.length} tanesi gösteriliyor.</p>}</div>;
  if (s.sablon === "isi") {
    const max = Math.max(1, ...rows.flatMap((r) => s.metrikler.map((a) => Math.abs(Number(r[a]) || 0))));
    return <div className="h-full space-y-2 overflow-auto"><div className="text-[10px] text-muted-foreground">Renk yoğunluğu mutlak değere göredir; eksik veri “—” ile gösterilir.</div>{rows.map((r, i) => <div key={i} className="flex items-center gap-2"><span className="w-24 shrink-0 truncate text-xs" title={String(r[etiket])}>{String(r[etiket])}</span><div className="flex flex-1 gap-1">{s.metrikler.map((a) => <div key={a} title={`${alanAdi(s, a)}: ${degerBicim(r[a], a)}`} className="min-w-0 flex-1 rounded border p-2 text-center text-[11px]" style={{ background: r[a] === null ? undefined : `color-mix(in srgb, ${renk} ${10 + Math.abs(Number(r[a]) || 0) / max * 40}%, var(--card))` }}><div className="truncate text-[10px]">{alanAdi(s, a)}</div>{degerBicim(r[a], a)}</div>)}</div></div>)}</div>;
  }
  if (s.sablon === "matris" || s.sablon === "surec") return <div className="grid h-full content-start gap-2 overflow-auto" style={{ gridTemplateColumns: s.sablon === "surec" ? "1fr" : "repeat(auto-fit, minmax(120px, 1fr))" }}>{rows.map((r: TasarimSatiri, i) => <div key={i} className="rounded-lg border p-3"><div className="truncate text-xs font-medium" style={{ color: renk }} title={String(r[etiket])}>{s.sablon === "surec" ? `${i + 1}. ` : ""}{String(r[etiket])}</div>{r.durum && <div className="mt-1 text-xs" style={{ color: renk }}>{r.durum}</div>}{s.metrikler.map((a) => <div key={a} className="mt-1 text-xs text-muted-foreground">{alanAdi(s, a)}: {degerBicim(r[a], a)}</div>)}</div>)}</div>;
  // Karşılaştırılabilir birimler aynı eksende gösterilir; editör karma birimleri reddeder.
  const ortak = <><Tooltip formatter={grafikEtiket} contentStyle={{ background: "var(--card)", color: "var(--foreground)", borderColor: "var(--border)" }} /><Legend /></>;
  if (s.sablon === "dagilim") {
    if (rows.some((r) => typeof r[m] === "number" && Number(r[m]) < 0)) return <p className="text-xs text-muted-foreground">Negatif değerler için karşılaştırma grafiğini seçin.</p>;
    return <ResponsiveContainer width="100%" height="100%" minHeight={80}><PieChart><Pie data={grafikRows} dataKey={m} nameKey={etiket} innerRadius={s.gorunum === "halka" ? "45%" : 0} outerRadius="75%">{rows.map((_, i) => <Cell key={i} fill={palet[i % palet.length]} />)}</Pie><Tooltip formatter={(v) => degerBicim(PARA_ALANLARI.includes(m) ? Math.round(Number(v) * 100) : v, m)} /><Legend /></PieChart></ResponsiveContainer>;
  }
  const eksenler = <><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" /><XAxis dataKey={s.sablon === "cubuk" && s.gorunum === "yatay" ? undefined : etiket} type={s.sablon === "cubuk" && s.gorunum === "yatay" ? "number" : "category"} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} /><YAxis dataKey={s.sablon === "cubuk" && s.gorunum === "yatay" ? etiket : undefined} type={s.sablon === "cubuk" && s.gorunum === "yatay" ? "category" : "number"} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={65} /></>;
  return <ResponsiveContainer width="100%" height="100%" minHeight={80}>{s.sablon === "cubuk" ? <BarChart data={grafikRows} layout={s.gorunum === "yatay" ? "vertical" : "horizontal"}>{eksenler}{ortak}{s.metrikler.map((a, i) => <Bar key={a} dataKey={a} name={alanAdi(s, a)} fill={i ? palet[i % palet.length] : renk} />)}</BarChart> : s.gorunum === "alan" ? <AreaChart data={grafikRows}>{eksenler}{ortak}{s.metrikler.map((a, i) => <Area key={a} dataKey={a} name={alanAdi(s, a)} stroke={i ? palet[i % palet.length] : renk} fill={i ? palet[i % palet.length] : renk} fillOpacity={0.15} />)}</AreaChart> : <LineChart data={grafikRows}>{eksenler}{ortak}{s.metrikler.map((a, i) => <Line key={a} dataKey={a} name={alanAdi(s, a)} stroke={i ? palet[i % palet.length] : renk} dot={false} strokeWidth={2} />)}</LineChart>}</ResponsiveContainer>;
}

export function TasarimWidget({ oge, b, aktifSekmeId, sekmeSec }: { oge: AnaWidgetOgesi; b: WidgetBaglami; aktifSekmeId?: string; sekmeSec?: (id: string) => void }) {
  const [aktif, setAktif] = useState("");
  const p = tasarimSema.safeParse(oge.ayar.tasarim);
  if (!p.success) return <p className="text-xs text-destructive">Widget tasarımı geçersiz. Editörde yeniden düzenleyin.</p>;
  const t = p.data;
  const s = t.sekmeler.find((x) => x.id === (aktifSekmeId ?? aktif)) ?? t.sekmeler[0]!;
  return <div className="flex h-full min-h-0 flex-col gap-2">{t.aciklama && <p className="text-xs text-muted-foreground">{t.aciklama}</p>}{t.sekmeler.length > 1 && <div className="flex shrink-0 gap-1 overflow-x-auto" aria-label="Widget sekmeleri">{t.sekmeler.map((x) => <button key={x.id} type="button" aria-pressed={x.id === s.id} onClick={() => { setAktif(x.id); sekmeSec?.(x.id); }} className={cn("shrink-0 rounded px-2 py-1 text-xs", x.id === s.id ? "font-semibold" : "text-muted-foreground hover:bg-accent")} style={x.id === s.id ? { color: `var(--${t.renk})`, background: `color-mix(in srgb, var(--${t.renk}) 10%, transparent)` } : undefined}>{x.ad}</button>)}</div>}{s.sablon !== "not" && KAYNAK_SINIRLARI[s.kaynak] && <p className="text-[10px] text-muted-foreground">Kaynak en fazla {KAYNAK_SINIRLARI[s.kaynak]} kayıt içerir. Gösterge ve paylar bu kayıtlarla sınırlıdır; genel toplam değildir.</p>}<div className="min-h-0 flex-1 overflow-auto"><SekmeIcerik s={s} b={b} renk={`var(--${t.renk})`} /></div></div>;
}
