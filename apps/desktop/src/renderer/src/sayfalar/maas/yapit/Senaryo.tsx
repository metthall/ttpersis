/** Yapıt: Senaryo. Maaş tablosuna "ya şu olursa" (zam, sabit artış, koşullu zam) uygular; fark ve toplamları karşılaştırır. Öneridir, hesabı motor yapar. */
import { useKalici } from "../kalici";
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alan, KaynakYok, sayisalSutun, sel, varsayilanKaynak } from "./ortak";
import { SENARYO_ILK, senaryoHesap, senaryoKaynagi, type Sn } from "./hesap";
import { biçim, yeniId, type Baglam, type Kaynak } from "./tipler";


export function Senaryo({ yapitAd, baglam, onKaynak, aktif }: { yapitAd: string; baglam: Baglam; onKaynak: (k: Kaynak[]) => void; aktif: boolean }) {
  const [kaynakAd, setKaynakAd] = useState("");
  const [deger, setDeger] = useState<number | null>(null);
  const [senaryolar, setSenaryolar] = useKalici<Sn[]>("senaryolar", SENARYO_ILK);
  const [sec, setSec] = useState(0);
  const k = baglam.kaynaklar.find((x) => x.ad === (kaynakAd || varsayilanKaynak(baglam)));
  const vi = deger ?? sayisalSutun(k);

  const sonuc = useMemo(() => (k ? senaryoHesap(k, vi, senaryolar, sec) : null), [k, vi, senaryolar, sec]);

  useEffect(() => {
    if (!k || !sonuc) { onKaynak([]); return; }
    onKaynak([senaryoKaynagi(yapitAd, sonuc)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sonuc, yapitAd]);

  if (!k) return <div className={aktif ? "flex min-h-0 flex-1 flex-col" : "hidden"}><KaynakYok /></div>;
  const guncelle = (id: string, p: Partial<Sn>) => setSenaryolar((l) => l.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-3 overflow-auto" : "hidden"}>
      <div className="flex flex-wrap items-end gap-3 rounded-md border bg-card p-3">
        <Alan ad="Kaynak tablo"><select className={sel} value={k.ad} onChange={(e) => { setKaynakAd(e.target.value); setDeger(null); }}>{baglam.kaynaklar.map((x) => <option key={x.id} value={x.ad}>{x.ad}</option>)}</select></Alan>
        <Alan ad="Tutar sütunu"><select className={sel} value={vi} onChange={(e) => setDeger(Number(e.target.value))}>{k.basliklar.map((b, i) => <option key={i} value={i}>{b}</option>)}</select></Alan>
        <Button size="sm" variant="outline" onClick={() => setSenaryolar((l) => [...l, { id: yeniId(), ad: `Senaryo ${l.length + 1}`, tur: "yuzde", deger: 5, kosulSutun: -1, kosulDeger: "" }])}><Plus className="size-3.5" /> Senaryo ekle</Button>
        <span className="text-xs text-muted-foreground">Net tutar üzerinde oransal tahmin; brüt ve maliyet etkisini Aylık Bordro motoru hesaplar (öneri).</span>
      </div>
      <div className="grid gap-2">
        {senaryolar.map((s, i) => (
          <div key={s.id} className={`flex flex-wrap items-end gap-3 rounded-md border bg-card p-3 ${i === sec ? "border-primary" : ""}`} onClick={() => setSec(i)}>
            <Alan ad="Ad"><Input className="h-8 w-44 text-xs" value={s.ad} onChange={(e) => guncelle(s.id, { ad: e.target.value })} /></Alan>
            <Alan ad="Tür"><select className={sel} value={s.tur} onChange={(e) => guncelle(s.id, { tur: e.target.value as Sn["tur"] })}><option value="yuzde">Yüzde zam</option><option value="tutar">Sabit tutar ekle</option></select></Alan>
            <Alan ad={s.tur === "yuzde" ? "Oran %" : "Tutar ₺"}><Input type="number" className="h-8 w-28 text-xs" value={s.deger} onChange={(e) => guncelle(s.id, { deger: Number(e.target.value) })} /></Alan>
            <Alan ad="Yalnız şu sütun"><select className={sel} value={s.kosulSutun} onChange={(e) => guncelle(s.id, { kosulSutun: Number(e.target.value) })}><option value={-1}>(herkese)</option>{k.basliklar.map((b, j) => <option key={j} value={j}>{b}</option>)}</select></Alan>
            {s.kosulSutun >= 0 && <Alan ad="değeri"><Input className="h-8 w-36 text-xs" value={s.kosulDeger} onChange={(e) => guncelle(s.id, { kosulDeger: e.target.value })} placeholder="Örn. Depo" /></Alan>}
            <button type="button" className="ml-auto pb-1 text-muted-foreground hover:text-destructive" onClick={(e) => { e.stopPropagation(); setSenaryolar((l) => l.filter((x) => x.id !== s.id)); setSec(0); }} aria-label="Senaryoyu sil"><Trash2 className="size-3.5" /></button>
          </div>
        ))}
      </div>
      {sonuc && (
        <div className="overflow-auto rounded-md border bg-card">
          <table className="tablo"><thead><tr><th>Senaryo</th><th className="sag">Mevcut toplam</th><th className="sag">Senaryo toplamı</th><th className="sag">Fark</th><th className="sag">Fark %</th><th className="sag">Etkilenen</th></tr></thead>
            <tbody>{sonuc.ozet.map((o) => <tr key={o.s.id}><td>{o.s.ad}</td><td className="sag">{biçim(sonuc.mt, true)}</td><td className="sag">{biçim(o.t, true)}</td><td className="sag font-semibold">{biçim(o.fark, true)}</td><td className="sag">%{o.oran.toFixed(2)}</td><td className="sag">{o.etkilenen}</td></tr>)}</tbody></table>
        </div>
      )}
      {sonuc && senaryolar[sec] && (
        <div className="max-h-72 overflow-auto rounded-md border bg-card">
          <div className="border-b px-3 py-2 text-xs font-semibold">Kişi bazlı: {senaryolar[sec]!.ad}</div>
          <table className="tablo"><thead><tr><th>{k.basliklar[0]}</th><th>{k.basliklar[1] ?? ""}</th><th className="sag">Mevcut</th><th className="sag">Senaryo</th><th className="sag">Fark</th></tr></thead>
            <tbody>{k.satirlar.map((r, i) => <tr key={i}><td>{String(r[0] ?? "")}</td><td>{String(r[1] ?? "")}</td><td className="sag">{biçim(sonuc.mevcut[i]!)}</td><td className="sag">{biçim(sonuc.kisi[i]!)}</td><td className="sag">{biçim(sonuc.kisi[i]! - sonuc.mevcut[i]!)}</td></tr>)}</tbody></table>
        </div>
      )}
    </div>
  );
}
