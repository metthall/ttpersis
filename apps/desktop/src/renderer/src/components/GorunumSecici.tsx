/** Üst çubuk: tek ikon. Menü: "Görünümü kaydet" (bütün modüllerin o anki durumu, bir kerelik) ve kayıtlı görünümler. */
import { useEffect, useRef, useState } from "react";
import { Bookmark, Check, RotateCcw, Save, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { gorunumKaydet, gorunumUygula, gorunumuGuncelle, useGorunum } from "@/lib/gorunum";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";

export function GorunumSecici() {
  const { aktif, gorunumler } = useGorunum();
  const { firma, gosterim, git } = useCalisma();
  const [acik, setAcik] = useState(false);
  const [ad, setAd] = useState("");
  const [yazilacak, setYazilacak] = useState<string | null>(null);
  const kap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!acik) return;
    const dinle = (e: MouseEvent) => { if (kap.current && !kap.current.contains(e.target as Node)) { setAcik(false); setYazilacak(null); } };
    const tus = (e: KeyboardEvent) => { if (e.key === "Escape") setAcik(false); };
    window.addEventListener("mousedown", dinle);
    window.addEventListener("keydown", tus);
    return () => { window.removeEventListener("mousedown", dinle); window.removeEventListener("keydown", tus); };
  }, [acik]);

  const kaydet = () => {
    const yeni = gorunumKaydet(ad || "Görünümüm", { firmaId: firma?.id ?? null, gosterim });
    setAd("");
    toast.success(`"${yeni}" kaydedildi: bütün modüllerin o anki durumu alındı`);
  };

  return (
    <div ref={kap} className="relative">
      <Button size="icon-sm" variant="ghost" className={cn(aktif ? "text-primary" : "text-muted-foreground")} data-gorunum-ac
        title={aktif ? `Görünüm: ${aktif}` : "Görünümler"} onClick={() => setAcik((v) => !v)}>
        <Bookmark className={cn(aktif && "fill-current")} />
      </Button>
      {acik && (
        <div className="absolute top-full right-0 z-50 mt-1 flex w-72 flex-col gap-2 rounded-lg border bg-popover p-2 text-xs text-popover-foreground shadow-lg">
          <div className="flex items-center gap-1">
            <input value={ad} onChange={(e) => setAd(e.target.value)} placeholder="Görünüm adı" onKeyDown={(e) => { if (e.key === "Enter") kaydet(); }}
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-ring" />
            <Button size="sm" className="h-7 px-2" onClick={kaydet} title="Bütün modüllerin o anki durumunu bir kez kaydeder">Görünümü kaydet</Button>
          </div>
          <div className="border-t pt-1.5 text-[11px] font-medium text-muted-foreground">Kayıtlı görünümler</div>
          <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
            <button type="button" onClick={() => { gorunumUygula(null); setAcik(false); }}
              className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-accent/70">
              <span className="flex size-3.5 items-center justify-center">{aktif === null && <Check className="size-3.5 text-primary" />}</span>
              <RotateCcw className="size-3 text-muted-foreground" /><span className="flex-1">Program varsayılanı</span>
            </button>
            {gorunumler.map((g) => (
              <div key={g.ad} className="group flex items-center gap-1 rounded-md hover:bg-accent/70">
                <button type="button" onClick={() => { gorunumUygula(g.ad); setAcik(false); }}
                  className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1.5 text-left" title={g.aciklama || undefined}>
                  <span className="flex size-3.5 shrink-0 items-center justify-center">{aktif === g.ad && <Check className="size-3.5 text-primary" />}</span>
                  <span className="min-w-0 flex-1 truncate">{g.ad}</span>
                  {g.acilista && <span className="shrink-0 text-[10px] text-muted-foreground">açılışta</span>}
                </button>
                {yazilacak === g.ad ? (
                  <button type="button" className="mr-1 shrink-0 rounded bg-destructive px-1.5 py-0.5 text-[11px] font-medium text-white"
                    onClick={() => { gorunumuGuncelle(g.ad, { firmaId: firma?.id ?? null, gosterim }); setYazilacak(null); toast.success(`"${g.ad}" şu anki durumla güncellendi`); }}>
                    Üzerine yaz?
                  </button>
                ) : (
                  <button type="button" title="Şu anki durumla üzerine yaz" className="mr-1 shrink-0 p-1 text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100 focus:opacity-100"
                    onClick={() => setYazilacak(g.ad)}><Save className="size-3.5" /></button>
                )}
              </div>
            ))}
            {gorunumler.length === 0 && <p className="px-1.5 py-1 text-muted-foreground">Kayıtlı görünüm yok.</p>}
          </div>
          <button type="button" onClick={() => { git("ayarlar"); setAcik(false); }}
            className="inline-flex items-center gap-1 self-start border-t pt-1.5 text-[11px] text-muted-foreground hover:text-foreground">
            <Settings2 className="size-3" /> Görünümleri yönet (Ayarlar)
          </button>
        </div>
      )}
    </div>
  );
}
