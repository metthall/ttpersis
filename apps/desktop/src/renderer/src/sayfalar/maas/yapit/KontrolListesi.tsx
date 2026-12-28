/** Yapıt: Kontrol listesi. Ay kapanışı gibi adım adım işler; sorumlu, vade ve durum; ilerleme çubuğu; kaynak olarak açılır. */
import { useKalici } from "../kalici";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sel } from "./ortak";
import { LISTE_ILK, MADDE_DURUMU, listeKaynagi, type Madde, type MaddeDurumu } from "./hesap";
import { yeniId, type Kaynak } from "./tipler";


export function KontrolListesi({ yapitAd, onKaynak, aktif }: { yapitAd: string; onKaynak: (k: Kaynak[]) => void; aktif: boolean }) {
  const [liste, setListe] = useKalici<Madde[]>("liste", LISTE_ILK);
  const [yeni, setYeni] = useState("");
  const tamam = liste.filter((m) => m.durum === "tamam").length;
  useEffect(() => {
    onKaynak([listeKaynagi(yapitAd, liste)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liste, yapitAd]);
  const g = (id: string, p: Partial<Madde>) => setListe((l) => l.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const ekle = () => { if (yeni.trim()) { setListe((l) => [...l, { id: yeniId(), metin: yeni.trim(), sorumlu: "", vade: "", durum: "bekliyor" }]); setYeni(""); } };
  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-3 overflow-auto" : "hidden"}>
      <div className="rounded-md border bg-card p-3">
        <div className="mb-1 flex justify-between text-xs"><b>İlerleme</b><span>{tamam}/{liste.length}</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-success transition-all" style={{ width: `${liste.length ? (tamam / liste.length) * 100 : 0}%` }} /></div>
      </div>
      <div className="overflow-hidden rounded-md border bg-card">
        {liste.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-2 border-b border-dotted px-3 py-2 last:border-b-0">
            <input type="checkbox" checked={m.durum === "tamam"} onChange={(e) => g(m.id, { durum: e.target.checked ? "tamam" : "bekliyor" })} aria-label="Tamamlandı" />
            <input value={m.metin} onChange={(e) => g(m.id, { metin: e.target.value })} className={`min-w-64 flex-1 bg-transparent text-sm outline-none ${m.durum === "tamam" ? "text-muted-foreground line-through" : ""}`} />
            <input value={m.sorumlu} onChange={(e) => g(m.id, { sorumlu: e.target.value })} placeholder="Sorumlu" className="h-8 w-32 rounded-md border bg-transparent px-2 text-xs" />
            <input type="date" value={m.vade} onChange={(e) => g(m.id, { vade: e.target.value })} className="h-8 rounded-md border bg-transparent px-2 text-xs" />
            <select className={sel} value={m.durum} onChange={(e) => g(m.id, { durum: e.target.value as MaddeDurumu })}>{Object.entries(MADDE_DURUMU).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
            <button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setListe((l) => l.filter((x) => x.id !== m.id))} aria-label="Maddeyi sil"><Trash2 className="size-3.5" /></button>
          </div>
        ))}
      </div>
      <div className="flex gap-2"><input value={yeni} onChange={(e) => setYeni(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ekle()} placeholder="Yeni madde…" className="h-9 flex-1 rounded-md border bg-card px-3 text-sm" /><Button onClick={ekle}><Plus className="size-4" /> Ekle</Button></div>
    </div>
  );
}
