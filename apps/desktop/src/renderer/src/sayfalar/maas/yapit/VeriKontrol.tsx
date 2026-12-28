/** Yapıt: Veri kontrolü. Kaynak tablolara kural uygular (boş, aşağı/yukarı sınır, tekrar, eşitlik) ve ihlalleri listeler. */
import { useKalici } from "../kalici";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alan, KaynakYok, sel, varsayilanKaynak } from "./ortak";
import { KURAL_TURLERI, hazirKurallar, ihlalKaynagi, kuralSonuclari, type Kural, type KuralTuru } from "./hesap";
import { yeniId, type Baglam, type Kaynak } from "./tipler";


export function VeriKontrol({ yapitAd, baglam, onKaynak, aktif }: { yapitAd: string; baglam: Baglam; onKaynak: (k: Kaynak[]) => void; aktif: boolean }) {
  const [kurallar, setKurallar] = useKalici<Kural[]>("kurallar", []);
  const [acik, setAcik] = useState<string | null>(null);
  const oneri = () => {
    const ad = varsayilanKaynak(baglam); const k = baglam.kaynaklar.find((x) => x.ad === ad);
    if (!k) return;
    setKurallar((l) => [...l, ...hazirKurallar(k)]);
  };

  const sonuc = useMemo(() => kuralSonuclari(kurallar, baglam.kaynaklar), [kurallar, baglam.kaynaklar]);

  useEffect(() => {
    onKaynak(kurallar.length ? [ihlalKaynagi(yapitAd, sonuc)] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sonuc, yapitAd]);

  const toplam = sonuc.reduce((a, s) => a + s.ihlaller.length, 0);
  const guncelle = (id: string, p: Partial<Kural>) => setKurallar((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  if (!baglam.kaynaklar.length) return <div className={aktif ? "flex min-h-0 flex-1 flex-col" : "hidden"}><KaynakYok /></div>;
  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-3 overflow-auto" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" onClick={() => { const ad = varsayilanKaynak(baglam); setKurallar((l) => [...l, { id: yeniId(), ad: `Kural ${l.length + 1}`, kaynak: ad, sutun: 0, tur: "bos", deger: "" }]); }}><Plus className="size-3.5" /> Kural ekle</Button>
        <Button size="sm" variant="outline" onClick={oneri}>Hazır maaş kuralları</Button>
        {kurallar.length > 0 && <span className={toplam ? "text-destructive" : "text-success"}>{toplam ? `${toplam} ihlal` : "Tüm kurallar geçti"}</span>}
        <span className="ml-auto text-muted-foreground">İhlal tablosu başka yapıtlara kaynak olur.</span>
      </div>
      {kurallar.length === 0 && <div className="flex flex-1 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">Kural yok. Maaş verisini kontrol etmek için kural ekleyin.</div>}
      {sonuc.map(({ r, k, ihlaller }) => (
        <div key={r.id} className="rounded-md border bg-card p-3">
          <div className="flex flex-wrap items-end gap-3">
            {ihlaller.length ? <TriangleAlert className="mb-1.5 size-4 text-destructive" /> : <CheckCircle2 className="mb-1.5 size-4 text-success" />}
            <Alan ad="Ad"><Input className="h-8 w-56 text-xs" value={r.ad} onChange={(e) => guncelle(r.id, { ad: e.target.value })} /></Alan>
            <Alan ad="Kaynak"><select className={sel} value={r.kaynak} onChange={(e) => guncelle(r.id, { kaynak: e.target.value, sutun: 0 })}>{baglam.kaynaklar.map((x) => <option key={x.id} value={x.ad}>{x.ad}</option>)}</select></Alan>
            <Alan ad="Sütun"><select className={sel} value={r.sutun} onChange={(e) => guncelle(r.id, { sutun: Number(e.target.value) })}>{(k?.basliklar ?? []).map((b, i) => <option key={i} value={i}>{b}</option>)}</select></Alan>
            <Alan ad="Kural"><select className={sel} value={r.tur} onChange={(e) => guncelle(r.id, { tur: e.target.value as KuralTuru })}>{Object.entries(KURAL_TURLERI).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Alan>
            {(r.tur === "kucuk" || r.tur === "buyuk" || r.tur === "esit") && <Alan ad="Değer"><Input className="h-8 w-28 text-xs" value={r.deger} onChange={(e) => guncelle(r.id, { deger: e.target.value })} /></Alan>}
            <button type="button" onClick={() => setAcik(acik === r.id ? null : r.id)} className="mb-1.5 text-xs underline-offset-2 hover:underline">{ihlaller.length} ihlal {ihlaller.length ? (acik === r.id ? "▲" : "▼") : ""}</button>
            <button type="button" className="mb-1.5 ml-auto text-muted-foreground hover:text-destructive" onClick={() => setKurallar((l) => l.filter((x) => x.id !== r.id))} aria-label="Kuralı sil"><Trash2 className="size-3.5" /></button>
          </div>
          {acik === r.id && k && ihlaller.length > 0 && (
            <div className="mt-2 max-h-48 overflow-auto"><table className="tablo"><thead><tr><th>Satır</th>{k.basliklar.slice(0, 5).map((b) => <th key={b}>{b}</th>)}</tr></thead>
              <tbody>{ihlaller.slice(0, 100).map((i) => <tr key={i}><td>{i + 1}</td>{k.satirlar[i]!.slice(0, 5).map((v, j) => <td key={j}>{typeof v === "number" ? v.toLocaleString("tr-TR") : v}</td>)}</tr>)}</tbody></table></div>
          )}
        </div>
      ))}
    </div>
  );
}
