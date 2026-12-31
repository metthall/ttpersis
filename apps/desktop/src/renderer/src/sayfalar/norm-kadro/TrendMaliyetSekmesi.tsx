/** Trend ve Maliyet sekmesi: 6/12 aylık norm vs fiili / FM grafikleri ve bölge/birim/firma/konsept kırılımı. */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Info } from "lucide-react";
import { bolgeBirimKirilimHesapla } from "@bordro/db/norm-kadro-saf";
import type { NormKadroOzeti, NormTrendNoktasi } from "@bordro/db/tipler";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { fmtFte, fmtKurus, fmtSayi, fmtYuzde } from "./ortak";
import { useMemo } from "react";

type KirilimBoyut = "bolge" | "birim" | "firmaKod" | "konsept";

const AX_TICK = { fontSize: 11, fill: "var(--muted-foreground)" };
const TOOLTIP_STYLE = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 12 } };

export function TrendMaliyetSekmesi({ veri }: { veri: NormKadroOzeti }) {
  const [aySayisi, setAySayisi] = useState<6 | 12>(12);
  const [bolge, setBolge] = useState<string | null>(null);
  const [birim, setBirim] = useState<string | null>(null);
  const [lokId, setLokId] = useState<string | null>(null);
  const [boyut, setBoyut] = useState<KirilimBoyut>("bolge");
  const [noktalar, setNoktalar] = useState<NormTrendNoktasi[]>([]);
  const [ucretGorunur, setUcretGorunur] = useState(veri.ucretGorunur === true);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const istekRef = useRef(0);

  const bolgeler = useMemo(() => [...new Set(veri.lokasyonlar.map((l) => l.bolge).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "tr")), [veri]);
  const birimler = useMemo(() => [...new Set(veri.lokasyonlar.map((l) => l.birim).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "tr")), [veri]);

  const yukle = useCallback(async () => {
    const no = ++istekRef.current;
    setYukleniyor(true);
    setHata(null);
    try {
      const r = await window.api["norm:trend"]({
        bitisYil: veri.yil,
        bitisAy: veri.ay,
        aySayisi,
        bolge,
        birim,
        lokasyonId: lokId ? Number(lokId) : null,
      });
      if (no === istekRef.current) {
        setNoktalar(r.noktalar);
        setUcretGorunur(r.ucretGorunur);
      }
    } catch (e) {
      if (no === istekRef.current) {
        const msg = hataMesaji(e);
        setHata(msg);
        toast.error(msg);
      }
    } finally {
      if (no === istekRef.current) setYukleniyor(false);
    }
  }, [veri.yil, veri.ay, aySayisi, bolge, birim, lokId]);

  useEffect(() => { void yukle(); }, [yukle]);

  const kirilim = useMemo(() => bolgeBirimKirilimHesapla(veri.lokasyonlar, boyut), [veri.lokasyonlar, boyut]);
  const korelasyonVeri = useMemo(
    () => noktalar.map((n) => ({ ...n, acikKisi: Math.max(0, n.toplamNorm - n.toplamFiili) })),
    [noktalar],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border p-0.5">
          <Button size="sm" variant={aySayisi === 6 ? "secondary" : "ghost"} className="h-7 text-xs" onClick={() => setAySayisi(6)}>Son 6 ay</Button>
          <Button size="sm" variant={aySayisi === 12 ? "secondary" : "ghost"} className="h-7 text-xs" onClick={() => setAySayisi(12)}>Son 12 ay</Button>
        </div>
        <div className="w-40"><Secim deger={bolge} degisti={setBolge} bos="Tüm bölgeler" secenekler={bolgeler} etiket="Bölge" /></div>
        <div className="w-36"><Secim deger={birim} degisti={setBirim} bos="Tüm birimler" secenekler={birimler} etiket="Birim" /></div>
        <div className="w-56">
          <Secim
            deger={lokId}
            degisti={setLokId}
            bos="Tüm lokasyonlar"
            secenekler={veri.lokasyonlar.map((l) => ({ deger: String(l.id), etiket: `${l.kod} — ${l.ad}` }))}
            etiket="Lokasyon"
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">Norm vs Kayıtlı Fiili vs Etkin FTE</h3>
          {yukleniyor ? (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">Yükleniyor…</div>
          ) : hata ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-xs text-destructive">
              <span>{hata}</span>
              <Button size="sm" variant="outline" onClick={() => void yukle()}>Yeniden dene</Button>
            </div>
          ) : !noktalar.length ? (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">Bu dönem aralığında veri yok.</div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={noktalar} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="donem" tick={AX_TICK} />
                  <YAxis tick={AX_TICK} />
                  <Tooltip {...TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="toplamNorm" name="Norm" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  <Line type="monotone" dataKey="toplamFiili" name="Kayıtlı Fiili" stroke="var(--info, #0284c7)" strokeWidth={2} />
                  <Line type="monotone" dataKey="toplamEtkinFiili" name="Etkin FTE" stroke="var(--success, #059669)" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-lg border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">Norm Açığı vs Fazla Mesai Saati</h3>
          {yukleniyor ? (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">Yükleniyor…</div>
          ) : hata ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-xs text-destructive">
              <span>{hata}</span>
              <Button size="sm" variant="outline" onClick={() => void yukle()}>Yeniden dene</Button>
            </div>
          ) : !korelasyonVeri.length ? (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">Bu dönem aralığında veri yok.</div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={korelasyonVeri} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="donem" tick={AX_TICK} />
                  <YAxis yAxisId="sol" tick={AX_TICK} />
                  <YAxis yAxisId="sag" orientation="right" tick={AX_TICK} />
                  <Tooltip {...TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="sol" dataKey="acikKisi" name="Eksik Kişi" fill="var(--warning, #d97706)" radius={[3, 3, 0, 0]} />
                  <Bar yAxisId="sag" dataKey="fmSaat" name="FM Saat" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Kırılım Tablosu */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Kırılım Özeti ({veri.ay}/{veri.yil})</h3>
          <div className="flex flex-wrap gap-1">
            {([
              ["bolge", "Bölge"],
              ["birim", "Birim"],
              ["firmaKod", "Firma"],
              ["konsept", "Konsept"],
            ] as Array<[KirilimBoyut, string]>).map(([k, ad]) => (
              <button
                key={k}
                type="button"
                aria-pressed={boyut === k}
                onClick={() => setBoyut(k)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  boyut === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {ad}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Grup</th>
                <th className="px-3 py-2 text-right font-medium">Lokasyon</th>
                <th className="px-3 py-2 text-right font-medium">Norm</th>
                <th className="px-3 py-2 text-right font-medium">Fiili</th>
                <th className="px-3 py-2 text-right font-medium">Etkin FTE</th>
                <th className="px-3 py-2 text-right font-medium">Fark</th>
                <th className="px-3 py-2 text-right font-medium">Doluluk</th>
                <th className="px-3 py-2 text-right font-medium">m²</th>
                <th className="px-3 py-2 text-right font-medium">m² / Kişi</th>
                <th className="px-3 py-2 text-right font-medium">FM Saat</th>
                {ucretGorunur && (
                  <>
                    <th className="px-3 py-2 text-right font-medium">Maliyet</th>
                    <th className="px-3 py-2 text-right font-medium">Tahmini Fark Maliyeti</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {kirilim.map((k) => (
                <tr key={k.etiket} className="border-t">
                  <td className="px-3 py-1.5 font-medium">{k.etiket}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{k.lokasyonSayisi}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{k.norm}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{k.fiili}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtFte(k.etkinFiili)}</td>
                  <td className={cn("px-3 py-1.5 text-right tabular-nums font-medium", k.fark < 0 && "text-amber-700 dark:text-amber-400", k.fark > 0 && "text-rose-700 dark:text-rose-400")}>
                    {k.fark > 0 ? `+${k.fark}` : k.fark}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtYuzde(k.dolulukOrani)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{k.m2 ? fmtSayi(k.m2, 0) : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{k.m2 && k.fiili ? fmtSayi(Math.round(k.m2 / k.fiili), 0) : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtSayi(k.fmSaat)}</td>
                  {ucretGorunur && (
                    <>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtKurus(k.maliyetKurus)}</td>
                      <td className={cn("px-3 py-1.5 text-right tabular-nums font-medium", (k.farkMaliyetiKurus ?? 0) < 0 && "text-amber-700 dark:text-amber-400")}>
                        {fmtKurus(k.farkMaliyetiKurus)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex gap-2 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          Kısmi süreli personel <b>0,5 FTE</b> sayılır. Ay içinde <b>15 gün ve üzeri</b> rapor, ücretsiz izin veya devamsızlığı olan personelin etkin FTE değeri <b>0</b> kabul edilir.
          {ucretGorunur
            ? " Tahmini fark maliyeti, lokasyonun (yoksa genel) kişi başı ortalama aylık işveren maliyeti × fark üzerinden yaklaşık hesaplanır."
            : " Maliyet sütunlarını görmek için bordro ve ücret görüntüleme yetkisi gerekir."}
        </span>
      </div>
    </div>
  );
}
