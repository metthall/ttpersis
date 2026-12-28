/** Görev panosu: görevlerin durum sütunları. Kart sürüklenerek ya da seçimle başka sütuna alınır; yeni tablo yok (calisma_gorev.durum). */
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaGorevDurumu } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const SUTUNLAR: Array<[CalismaGorevDurumu, string]> = [["YAPILACAK", "Yapılacak"], ["SURUYOR", "Sürüyor"], ["BEKLIYOR", "Bekliyor"], ["BITTI", "Bitti"]];
const hata = (e: unknown) => toast.error(hataMesaji(e));
const bugun = () => new Date().toISOString().slice(0, 10);

export default function Pano({ ic, yenile }: { ic: CalismaAlaniIci; yenile: () => void }) {
  const [surukle, setSurukle] = useState<number | null>(null);
  const [uzerinde, setUzerinde] = useState<CalismaGorevDurumu | null>(null);
  const [yeni, setYeni] = useState<{ durum: CalismaGorevDurumu; baslik: string } | null>(null);

  const tasi = (id: number, durum: CalismaGorevDurumu) => {
    const g = ic.gorevler.find((x) => x.id === id);
    if (!g || g.durum === durum || !ic.duzenle) return;
    window.api["alan:gorevKaydet"]({ id: g.id, alanId: ic.alan.id, baslik: g.baslik, aciklama: g.aciklama, sonTarih: g.sonTarih, atananId: g.atananId, durum }).then(yenile, hata);
  };
  const ekle = () => {
    if (!yeni || !yeni.baslik.trim()) return;
    window.api["alan:gorevKaydet"]({ alanId: ic.alan.id, baslik: yeni.baslik.trim(), durum: yeni.durum }).then(() => { setYeni(null); yenile(); }, hata);
  };

  return (
    <div className="grid grid-cols-4 gap-3 text-sm">
      {SUTUNLAR.map(([durum, ad]) => {
        const kartlar = ic.gorevler.filter((g) => g.durum === durum);
        return (
          <div key={durum} data-sutun={durum}
            onDragOver={(e) => { if (ic.duzenle) { e.preventDefault(); setUzerinde(durum); } }}
            onDragLeave={() => setUzerinde(null)}
            onDrop={(e) => { e.preventDefault(); setUzerinde(null); if (surukle !== null) tasi(surukle, durum); setSurukle(null); }}
            className={cn("min-h-40 rounded border bg-accent/20 p-2", uzerinde === durum && "bg-accent/60")}>
            <div className="mb-2 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <span>{ad} · {kartlar.length}</span>
              {ic.duzenle && <button aria-label={`${ad} sütununa görev ekle`} onClick={() => setYeni({ durum, baslik: "" })}><Plus className="size-3" /></button>}
            </div>
            <div className="space-y-2">
              {yeni?.durum === durum && (
                <div className="flex gap-1">
                  <Input autoFocus value={yeni.baslik} onChange={(e) => setYeni({ ...yeni, baslik: e.target.value })} placeholder="Görev"
                    onKeyDown={(e) => { if (e.key === "Enter") ekle(); if (e.key === "Escape") setYeni(null); }} />
                  <Button size="sm" onClick={ekle}>Ekle</Button>
                </div>
              )}
              {kartlar.map((g) => (
                <div key={g.id} draggable={ic.duzenle} onDragStart={() => setSurukle(g.id)} onDragEnd={() => { setSurukle(null); setUzerinde(null); }}
                  className={cn("rounded border bg-background p-2", ic.duzenle && "cursor-grab", g.sonTarih && g.durum !== "BITTI" && g.sonTarih < bugun() && "border-destructive")}>
                  <div className={cn(g.durum === "BITTI" && "text-muted-foreground line-through")}>{g.baslik}</div>
                  <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{g.sonTarih ?? ""}{g.atanan ? ` · ${g.atanan}` : ""}</span>
                    {ic.duzenle && (
                      <select aria-label="Sütun" className="rounded border bg-background px-1" value={g.durum} onChange={(e) => tasi(g.id, e.target.value as CalismaGorevDurumu)}>
                        {SUTUNLAR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
