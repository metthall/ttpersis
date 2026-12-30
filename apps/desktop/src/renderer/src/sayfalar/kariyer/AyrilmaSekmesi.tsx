/** İşten ayrılma oranı: seçilen ayla biten 12 ay; toplam, ay ay, firma, lokasyon ve görev kırılımı. Sayımı sunucu yapar. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ayrilmaOrani, type AyrilmaSatiri } from "@bordro/db/kariyer";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { BilgiSeridi, FiltreCubugu, KpiKart, OrnekTablo } from "../yanhaklar/YanHaklarOrtak";

const buAy = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
const yuzde = (n: number | null): string => (n === null ? "—" : `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`);
const ayAdi = (a: string): string => `${a.slice(5)}.${a.slice(0, 4)}`;
const KIRILIM = { FIRMA: "Firma", LOKASYON: "Lokasyon", GOREV: "Görev" } as const;

export function AyrilmaSekmesi() {
  const { firma } = useCalisma();
  const [ay, setAy] = useState(buAy());
  const [tur, setTur] = useState<keyof typeof KIRILIM>("LOKASYON");
  const [liste, setListe] = useState<AyrilmaSatiri[] | null>(null);
  const firmaId = firma?.id ?? null;
  const yukle = useCallback(async () => { if (/^20\d{2}-\d{2}$/.test(ay)) setListe(await window.api["kariyer:ayrilma"](ay, firmaId)); }, [ay, firmaId]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  if (!liste) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const t = liste.find((x) => x.tur === "TOPLAM"), aylar = liste.filter((x) => x.tur === "AY"), satirlar = liste.filter((x) => x.tur === tur);
  const enCok = Math.max(1, ...aylar.map((x) => x.ayrilan));
  return (
    <>
      <FiltreCubugu>
        <label className="flex items-center gap-1">Son ay <Input type="month" className="h-7 w-40 text-xs" max={buAy()} value={ay} onChange={(e) => { if (e.target.value) setAy(e.target.value); }} /></label>
        <span className="text-muted-foreground">Bu ayla biten 12 ay, {firma ? firma.kod : "Tüm firmalar"}</span>
      </FiltreCubugu>
      {!t ? <div className="rounded-lg border bg-card px-3 py-8 text-center text-sm text-muted-foreground">Bu dönemde çalışan yok.</div> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiKart etiket="Yıllık ayrılma oranı" deger={yuzde(ayrilmaOrani(t, t.ayrilan))} alt={`${t.ayrilan} ayrılan, ortalama ${((t.bas + t.son) / 2).toLocaleString("tr-TR")} çalışan`} />
          <KpiKart etiket="Kendi isteğiyle ayrılan" deger={yuzde(ayrilmaOrani(t, t.kendi))} alt={`${t.kendi} kişi; işverence ${t.isveren}, diğer ${t.diger}`} />
          <KpiKart etiket="İlk 90 günde ayrılan" deger={String(t.ilk90)} ton={t.ilk90 ? "uyari" : "normal"} alt={t.ayrilan ? `Ayrılanlar içinde payı ${yuzde(Math.round((t.ilk90 / t.ayrilan) * 1000) / 10)}` : ""} />
          <KpiKart etiket="İlk yılında ayrılan" deger={String(t.ilkYil)} alt={`${t.nakil} nakil ve devir sayılmadı`} />
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="mb-2 text-xs font-semibold">Aylara göre ayrılan kişi</div>
          <div className="flex h-32 items-end gap-2" role="img" aria-label={aylar.map((x) => `${ayAdi(x.ad)}: ${x.ayrilan}`).join(", ")}>
            {aylar.map((x) => (
              <div key={x.ad} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 text-[11px]" title={`${ayAdi(x.ad)}: ${x.ayrilan} ayrılan, ay oranı ${yuzde(ayrilmaOrani(x, x.ayrilan))}`}>
                <span className="tabular">{x.ayrilan || ""}</span><div className="w-full max-w-10 rounded-t bg-primary" style={{ height: `${(x.ayrilan / enCok) * 70}%` }} /><span className="tabular text-muted-foreground">{ayAdi(x.ad)}</span>
              </div>
            ))}
          </div>
        </div>
        <OrnekTablo baslik={`${KIRILIM[tur]} kırılımı`} basliklar={[{ ad: KIRILIM[tur] }, ...(tur === "LOKASYON" ? [{ ad: "Firma" }] : []), { ad: "Dönem başı", sag: true }, { ad: "Dönem sonu", sag: true }, { ad: "Ayrılan", sag: true }, { ad: "Oran", sag: true }, { ad: "Kendi isteği", sag: true }, { ad: "İşveren", sag: true }, { ad: "Diğer", sag: true }, { ad: "İlk 90 gün", sag: true }, { ad: "Nakil", sag: true }]}
          altBilgi={<select aria-label="Kırılım" className="h-7 rounded-md border bg-background px-2 text-xs" value={tur} onChange={(e) => setTur(e.target.value as typeof tur)}>{Object.entries(KIRILIM).map(([k, v]) => <option key={k} value={k}>{v} kırılımı</option>)}</select>}>
          {satirlar.map((x, i) => (
            <tr key={`${x.firmaKod}-${x.ad}-${i}`} className="hover:bg-accent/40"><td className="px-3 py-1.5 font-medium">{x.ad}</td>{tur === "LOKASYON" && <td className="px-3 py-1.5 text-muted-foreground">{x.firmaKod}</td>}
              {[x.bas, x.son, x.ayrilan, yuzde(ayrilmaOrani(x, x.ayrilan)), x.kendi, x.isveren, x.diger, x.ilk90, x.nakil].map((v, j) => <td key={j} className="px-3 py-1.5 text-right tabular">{v}</td>)}</tr>
          ))}
        </OrnekTablo>
      </>}
      <BilgiSeridi>Oran = ayrılan / dönem başı ve sonu çalışan ortalaması. Grup içi nakil, statü değişikliği ve işyeri devri (16, 21, 34) ayrılma sayılmaz; Rapor Merkezi'ndeki devir raporu bunları da çıkış saydığı için oradaki oran daha yüksek olabilir. Kişi, bugünkü lokasyonunda ve görevinde sayılır. "Diğer": emeklilik, askerlik, ölüm, süre bitimi ve nedeni yazılmamış çıkışlar.</BilgiSeridi>
    </>
  );
}
