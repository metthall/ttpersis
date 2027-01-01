import { Line, LineChart, ResponsiveContainer } from "recharts";
import { KAYNAK_SINIRLARI, type WidgetParcasi } from "../../../../shared/widget-tasarim";
import { parcaYuzdesi } from "../../../../shared/widget-parcalar";
import { islemIzni } from "../../lib/alan-izin";
import { parcaMetni } from "./parca-bicim";
import { gostergeDegeri, kaynakIzinli, kaynakSatirlari, metrikIzinli } from "./tasarim-veri";
import type { WidgetBaglami } from "./tipler";

const sayi = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
function Parca({ p, b }: { p: WidgetParcasi; b: WidgetBaglami }) {
  if (p.tur === "metin") return <span className="whitespace-pre-wrap">{p.metin}</span>;
  if (!kaynakIzinli(p.kaynak, islemIzni) || ![p.metrik, p.payda].filter(Boolean).every((m) => metrikIzinli(m, islemIzni))) return <span className="text-xs">Yetki yok</span>;
  const rows = kaynakSatirlari(p.kaynak, b);
  if (rows === null) return <span className="text-xs">Veri bekleniyor…</span>;
  const v = gostergeDegeri(rows, p.metrik, p.kaynak);
  const payda = p.payda ? gostergeDegeri(rows, p.payda, p.kaynak) : p.hedef;
  const oran = parcaYuzdesi(v, payda), yuzde = oran === null ? null : Math.max(0, Math.min(100, oran));
  const yazi = parcaMetni(p, v, payda);
  const renk = `var(--${p.renk})`;
  const icerik = p.tur === "halka" ? <svg viewBox="0 0 48 48" className="max-h-full max-w-full" style={{ width: "100%", height: "100%" }} role="img" aria-label={oran === null ? "Oran hesaplanamadı" : `%${sayi.format(oran)}`}><circle cx="24" cy="24" r="19" fill="none" stroke="var(--muted)" strokeWidth="5" /><circle cx="24" cy="24" r="19" fill="none" stroke={renk} strokeWidth="5" strokeDasharray="119.38" strokeDashoffset={119.38 * (1 - (yuzde ?? 0) / 100)} transform="rotate(-90 24 24)" strokeLinecap="round" /><text x="24" y="28" textAnchor="middle" fill={renk} fontSize={Math.min(16, p.boyut)}>{oran === null ? "—" : `%${sayi.format(oran)}`}</text></svg>
    : p.tur === "cubuk" ? <div className="w-full"><div className="text-xs">{oran === null ? "—" : `%${sayi.format(oran)}`}</div><div className="h-2 overflow-hidden rounded bg-muted" role="progressbar" aria-label={p.metin || p.metrik} aria-valuemin={0} aria-valuemax={100} aria-valuenow={yuzde ?? undefined}><div className="h-full" style={{ width: `${yuzde ?? 0}%`, background: renk }} /></div></div>
    : p.tur === "grafik" ? <div className="h-full w-full" role="img" aria-label={`${p.metin || p.metrik} mini grafiği`}><ResponsiveContainer width="100%" height="100%" minHeight={16}><LineChart data={rows.slice(0, 100)}><Line dataKey={p.metrik} stroke={renk} dot={false} strokeWidth={2} connectNulls={false} /></LineChart></ResponsiveContainer></div>
    : <span className={p.tur === "rozet" ? "rounded-full px-2 py-0.5" : ""} style={p.tur === "rozet" ? { background: `color-mix(in srgb, ${renk} 15%, transparent)` } : undefined}>{yazi}</span>;
  return <div className="flex h-full w-full min-w-0 flex-col justify-center">{icerik}{KAYNAK_SINIRLARI[p.kaynak] && <span className="text-[10px] leading-tight text-muted-foreground">İlk {KAYNAK_SINIRLARI[p.kaynak]} kayıt; genel toplam değildir.</span>}</div>;
}

export function ParcaTuvali({ parcalar, b }: { parcalar: WidgetParcasi[]; b: WidgetBaglami }) {
  return <div className="grid h-full min-h-0 w-full" style={{ gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gridTemplateRows: "repeat(12, minmax(0, 1fr))" }}>{parcalar.map((p) => <div key={p.id} className="flex min-h-0 min-w-0 items-center overflow-auto tabular-nums" style={{ gridColumn: `${p.x + 1} / span ${p.w}`, gridRow: `${p.y + 1} / span ${p.h}`, fontSize: p.boyut, color: `var(--${p.renk})`, textAlign: p.hizalama === "orta" ? "center" : p.hizalama === "sag" ? "right" : "left", justifyContent: p.hizalama === "orta" ? "center" : p.hizalama === "sag" ? "flex-end" : "flex-start" }}><Parca p={p} b={b} /></div>)}</div>;
}
