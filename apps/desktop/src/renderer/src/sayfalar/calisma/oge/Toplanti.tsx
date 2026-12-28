/** Toplantı notu: tarih, katılımcı, gündem, notlar ve eylemler; eylem tek tıkla alanın görev panosuna görev olarak geçer. */
import { useState } from "react";
import { ListTodo, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaOge } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { bugun, useOgeler } from "./ortak";

interface Eylem { metin: string; sorumlu: string; tarih: string | null; gorevId: number | null }
interface Form { id?: number; surum?: number; baslik: string; tarih: string; katilimcilar: string; gundem: string; notlar: string; eylemler: Eylem[] }
const BOS = (): Form => ({ baslik: "", tarih: bugun(), katilimcilar: "", gundem: "", notlar: "", eylemler: [] });
const forma = (o: CalismaOge): Form => ({ id: o.id, surum: o.surum, baslik: o.baslik, tarih: o.tarih ?? bugun(), katilimcilar: o.veri?.katilimcilar ?? "", gundem: o.veri?.gundem ?? "", notlar: o.veri?.notlar ?? "", eylemler: o.veri?.eylemler ?? [] });

export default function Toplanti({ ic, yenileGorevler }: { ic: CalismaAlaniIci; yenileGorevler?: () => void }) {
  const { liste, kaydet, sil } = useOgeler(ic, "TOPLANTI");
  const [f, setF] = useState<Form | null>(null);
  const kaydetForm = async (x: Form) => {
    const r = await kaydet({ id: x.id, surum: x.surum, baslik: x.baslik.trim(), tarih: x.tarih || null, veri: { katilimcilar: x.katilimcilar, gundem: x.gundem, notlar: x.notlar, eylemler: x.eylemler } });
    if (r) setF({ ...x, id: r.id, surum: r.surum });
    return r;
  };
  const goreveCevir = async (i: number) => {
    if (!f || !f.baslik.trim()) { toast.warning("Önce toplantıya bir başlık verin."); return; }
    const e = f.eylemler[i]!;
    try {
      const g = await window.api["alan:gorevKaydet"]({ alanId: ic.alan.id, baslik: e.metin.slice(0, 200), aciklama: `Toplantı: ${f.baslik}${e.sorumlu ? ` · Sorumlu: ${e.sorumlu}` : ""}`, sonTarih: e.tarih });
      const yeni = { ...f, eylemler: f.eylemler.map((x, j) => (j === i ? { ...x, gorevId: g.id } : x)) };
      await kaydetForm(yeni); yenileGorevler?.();
      toast.success("Görev panosuna eklendi.");
    } catch (er) { toast.error(hataMesaji(er)); }
  };
  const eylem = (i: number, p: Partial<Eylem>) => f && setF({ ...f, eylemler: f.eylemler.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <div className="flex max-w-6xl gap-4 text-sm">
      <div className="w-64 shrink-0 space-y-1">
        {ic.duzenle && <Button size="sm" variant="outline" onClick={() => setF(BOS())}><Plus className="size-3" /> Yeni toplantı</Button>}
        {(liste ?? []).map((o) => (
          <button key={o.id} onClick={() => setF(forma(o))} className={cn("w-full rounded border px-2 py-1.5 text-left hover:bg-accent", f?.id === o.id && "border-primary")}>
            <div>{o.baslik}</div><div className="text-xs text-muted-foreground">{o.tarih} · {o.yazan ?? ""}</div>
          </button>
        ))}
        {liste?.length === 0 && <p className="text-muted-foreground">Henüz toplantı notu yok.</p>}
      </div>
      {f && (
        <fieldset disabled={!ic.duzenle} className="min-w-0 flex-1 space-y-2">
          <div className="flex gap-2">
            <Input value={f.baslik} onChange={(e) => setF({ ...f, baslik: e.target.value })} placeholder="Toplantı başlığı" />
            <Input type="date" className="w-40" aria-label="Tarih" value={f.tarih} onChange={(e) => setF({ ...f, tarih: e.target.value })} />
          </div>
          <Input value={f.katilimcilar} onChange={(e) => setF({ ...f, katilimcilar: e.target.value })} placeholder="Katılımcılar" />
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Gündem</span><Textarea rows={3} value={f.gundem} onChange={(e) => setF({ ...f, gundem: e.target.value })} /></label>
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Notlar</span><Textarea rows={6} value={f.notlar} onChange={(e) => setF({ ...f, notlar: e.target.value })} /></label>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">Eylemler</span>
              {ic.duzenle && <Button size="xs" variant="outline" type="button" onClick={() => setF({ ...f, eylemler: [...f.eylemler, { metin: "", sorumlu: "", tarih: null, gorevId: null }] })}><Plus className="size-3" /> Eylem</Button>}</div>
            {f.eylemler.map((e, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input className="flex-1" value={e.metin} onChange={(x) => eylem(i, { metin: x.target.value })} placeholder="Yapılacak iş" />
                <Input className="w-36" value={e.sorumlu} onChange={(x) => eylem(i, { sorumlu: x.target.value })} placeholder="Sorumlu" />
                <Input type="date" className="w-40" value={e.tarih ?? ""} onChange={(x) => eylem(i, { tarih: x.target.value || null })} />
                {e.gorevId ? <span className="w-28 text-xs text-muted-foreground">Görevde #{e.gorevId}</span>
                  : <Button size="xs" variant="outline" type="button" disabled={!e.metin.trim() || !ic.duzenle} onClick={() => void goreveCevir(i)}><ListTodo className="size-3" /> Göreve çevir</Button>}
                {ic.duzenle && <button type="button" aria-label="Eylemi sil" onClick={() => setF({ ...f, eylemler: f.eylemler.filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-destructive"><Trash2 className="size-3.5" /></button>}
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            {ic.duzenle && <Button size="sm" type="button" disabled={!f.baslik.trim()} onClick={() => void kaydetForm(f).then((r) => r && toast.success("Kaydedildi."))}>Kaydet</Button>}
            {ic.duzenle && f.id && <Button size="sm" variant="outline" type="button" className="text-destructive" onClick={() => { void sil(f.id!); setF(null); }}><Trash2 className="size-3.5" /> Sil</Button>}
          </div>
        </fieldset>
      )}
    </div>
  );
}
