/** Sunum: slayt listesi, başlık + madde metni, canlı 16:9 önizleme ve tam ekran sunum modu (ok tuşları, Esc). */
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Play, Plus, Trash2, X } from "lucide-react";
import type { CalismaAlaniIci, CalismaOge } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useOgeler } from "./ortak";

interface Slayt { baslik: string; icerik: string }
interface Deste { id?: number; surum?: number; baslik: string; slaytlar: Slayt[] }

function Gorunum({ s, buyuk }: { s: Slayt; buyuk?: boolean }) {
  const satirlar = s.icerik.split("\n").filter((x) => x.trim());
  return (
    <div className={cn("flex aspect-video w-full flex-col justify-center gap-3 rounded-md border bg-card p-8 shadow-sm", buyuk && "h-full max-h-full w-auto border-0 bg-background p-16 shadow-none")}>
      <h2 className={cn("font-semibold", buyuk ? "text-5xl" : "text-xl")}>{s.baslik || "Başlıksız slayt"}</h2>
      <ul className={cn("list-disc space-y-1 pl-6 text-muted-foreground", buyuk ? "text-2xl" : "text-sm")}>{satirlar.map((x, i) => <li key={i}>{x.replace(/^[-•*]\s*/, "")}</li>)}</ul>
    </div>
  );
}

export default function Sunum({ ic }: { ic: CalismaAlaniIci }) {
  const { liste, kaydet, sil } = useOgeler(ic, "SUNUM");
  const [d, setD] = useState<Deste | null>(null);
  const [i, setI] = useState(0);
  const [sunum, setSunum] = useState(false);
  const [kirli, setKirli] = useState(false);
  const [ad, setAd] = useState("");
  const ac = (o: CalismaOge) => { setD({ id: o.id, surum: o.surum, baslik: o.baslik, slaytlar: o.veri?.slaytlar ?? [] }); setI(0); setKirli(false); };
  useEffect(() => {
    if (!sunum || !d) return;
    const t = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSunum(false);
      else if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") setI((x) => Math.min(d.slaytlar.length - 1, x + 1));
      else if (e.key === "ArrowLeft" || e.key === "PageUp") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t);
  }, [sunum, d]);
  const guncelle = (p: Partial<Deste>) => { if (d) { setD({ ...d, ...p }); setKirli(true); } };
  const slayt: Slayt | undefined = d?.slaytlar[i];
  const slaytDegis = (p: Partial<Slayt>) => d && guncelle({ slaytlar: d.slaytlar.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const tasi = (y: number) => { if (!d) return; const a = [...d.slaytlar]; const [x] = a.splice(i, 1); a.splice(i + y, 0, x!); guncelle({ slaytlar: a }); setI(i + y); };

  if (!d) {
    return (
      <div className="max-w-3xl space-y-2 text-sm">
        {ic.duzenle && <div className="flex gap-2"><Input className="w-72" placeholder="Sunum adı" value={ad} onChange={(e) => setAd(e.target.value)} /><Button size="sm" disabled={!ad.trim()} onClick={() => { setD({ baslik: ad.trim(), slaytlar: [{ baslik: ad.trim(), icerik: "" }] }); setAd(""); setI(0); setKirli(true); }}><Plus className="size-3.5" /> Yeni sunum</Button></div>}
        {liste?.map((o) => (
          <div key={o.id} className="flex items-center gap-2 rounded border bg-card px-3 py-2">
            <button className="flex-1 text-left hover:text-primary" onClick={() => ac(o)}><b>{o.baslik}</b> <span className="text-xs text-muted-foreground">· {o.veri?.slaytlar?.length ?? 0} slayt · {o.yazan ?? ""}</span></button>
            {ic.duzenle && <button aria-label="Sil" className="text-muted-foreground hover:text-destructive" onClick={() => void sil(o.id)}><Trash2 className="size-3.5" /></button>}
          </div>
        ))}
        {liste?.length === 0 && <p className="text-muted-foreground">Henüz sunum yok.</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setD(null)}>← Sunumlar</Button>
        <Input className="w-64" value={d.baslik} disabled={!ic.duzenle} onChange={(e) => guncelle({ baslik: e.target.value })} aria-label="Sunum adı" />
        <Button size="sm" variant="outline" onClick={() => setSunum(true)} disabled={!d.slaytlar.length}><Play className="size-3" /> Sun</Button>
        <span className="flex-1" />
        {ic.duzenle && <Button size="sm" disabled={!kirli || !d.baslik.trim()} onClick={() => void kaydet({ id: d.id, surum: d.surum, baslik: d.baslik.trim(), veri: { slaytlar: d.slaytlar } }).then((r) => { if (r) { setD({ ...d, id: r.id, surum: r.surum }); setKirli(false); } })}>{kirli ? "Kaydet" : "Kaydedildi"}</Button>}
      </div>
      <div className="flex gap-4">
        <div className="w-56 shrink-0 space-y-1">
          {d.slaytlar.map((s, j) => <button key={j} onClick={() => setI(j)} className={cn("w-full rounded border px-2 py-1.5 text-left text-xs hover:bg-accent", j === i && "border-primary bg-primary/5")}><span className="text-muted-foreground">{j + 1}.</span> {s.baslik || "Başlıksız"}</button>)}
          {ic.duzenle && <Button size="xs" variant="outline" onClick={() => { guncelle({ slaytlar: [...d.slaytlar, { baslik: "", icerik: "" }] }); setI(d.slaytlar.length); }}><Plus className="size-3" /> Slayt</Button>}
        </div>
        {slayt && (
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-4">
            <fieldset disabled={!ic.duzenle} className="space-y-2">
              <Input value={slayt.baslik} onChange={(e) => slaytDegis({ baslik: e.target.value })} placeholder="Slayt başlığı" />
              <Textarea rows={10} value={slayt.icerik} onChange={(e) => slaytDegis({ icerik: e.target.value })} placeholder="Her satır bir madde" />
              {ic.duzenle && <div className="flex gap-1.5">
                <Button size="xs" variant="outline" type="button" disabled={i === 0} onClick={() => tasi(-1)}><ChevronUp className="size-3" /> Yukarı</Button>
                <Button size="xs" variant="outline" type="button" disabled={i === d.slaytlar.length - 1} onClick={() => tasi(1)}><ChevronDown className="size-3" /> Aşağı</Button>
                <Button size="xs" variant="outline" type="button" className="text-destructive" disabled={d.slaytlar.length < 2} onClick={() => { guncelle({ slaytlar: d.slaytlar.filter((_, j) => j !== i) }); setI(Math.max(0, i - 1)); }}><Trash2 className="size-3" /> Sil</Button>
              </div>}
            </fieldset>
            <Gorunum s={slayt} />
          </div>
        )}
      </div>
      {sunum && slayt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background">
          <button aria-label="Kapat" className="absolute right-4 top-4 text-muted-foreground" onClick={() => setSunum(false)}><X className="size-5" /></button>
          <Gorunum s={slayt} buyuk />
          <div className="absolute bottom-4 text-xs text-muted-foreground">{i + 1} / {d.slaytlar.length} · ← → ile geçin · Esc çıkış</div>
        </div>
      )}
    </div>
  );
}
