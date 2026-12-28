/** Veri Modeli ortak parçaları (Keşfet ve pano düzenleyici): alan satırı, bırakma alanı, çip, süzgeç penceresi. */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { GripVertical, Sigma, Tag, X } from "lucide-react";
import { FILTRE_ADLARI, modelAlani, type FiltreOp, type ModelAlani, type SorguFiltresi } from "@bordro/db/veri-modeli";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const ALAN_IKONU = { boyut: Tag, olcu: Sigma } as const;

/** Sürüklenebilir alan satırı (sol liste). */
export function AlanSatiri({ alan, ekle }: { alan: ModelAlani; ekle: () => void }) {
  const Ikon = ALAN_IKONU[alan.tur];
  return (
    <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/alan", alan.id)} onClick={ekle}
      title={alan.aciklama ?? `${alan.ad} — tıklayın ya da sürükleyin`}
      className="group flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-accent">
      <Ikon className={cn("size-3.5 shrink-0", alan.tur === "olcu" ? "text-emerald-600" : "text-sky-600")} />
      <span className="truncate">{alan.ad}</span>
      <GripVertical className="ml-auto size-3 shrink-0 opacity-0 group-hover:opacity-40" />
    </button>
  );
}

/** Bırakma alanı (Satırlar / Değerler / Süzgeçler). */
export function Birakma({ baslik, ikon: Ikon, ipucu, bos, kabul, birak, birakOlcu, children }: {
  baslik: string; ikon: typeof Tag; ipucu: string; bos: boolean; kabul: (a: ModelAlani) => boolean; birak: (id: string) => void;
  birakOlcu?: (ad: string) => void; children: React.ReactNode;
}) {
  const [ustunde, setUstunde] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setUstunde(true); }}
      onDragLeave={() => setUstunde(false)}
      onDrop={(e) => {
        e.preventDefault(); setUstunde(false);
        const olcu = e.dataTransfer.getData("text/olcu");
        if (olcu) { if (birakOlcu) birakOlcu(olcu); else toast.error("Kayıtlı ölçüyü Değerler'e bırakın."); return; }
        const id = e.dataTransfer.getData("text/alan");
        const a = modelAlani(id);
        if (!a) return;
        if (!kabul(a)) { toast.error(`${a.ad} buraya bırakılamaz.`); return; }
        birak(id);
      }}
      className={cn("flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border border-dashed p-1.5 transition-colors", ustunde && "border-primary bg-primary/5")}>
      <span className="flex w-24 shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground"><Ikon className="size-3.5" />{baslik}</span>
      {children}
      {bos && <span className="text-xs text-muted-foreground/70">{ipucu}</span>}
    </div>
  );
}

export function Cip({ renk, children, sil, tikla }: { renk: string; children: React.ReactNode; sil: () => void; tikla?: () => void }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs", renk)}>
      <button type="button" className={cn(tikla && "hover:underline")} onClick={tikla} disabled={!tikla}>{children}</button>
      <button type="button" aria-label="Kaldır" onClick={sil} className="opacity-60 hover:opacity-100"><X className="size-3" /></button>
    </span>
  );
}

export function SuzgecDialog({ kaynak, firmaId, baslangic, kapat, kaydet }: {
  kaynak: string; firmaId: number | null; baslangic: SorguFiltresi; kapat: () => void; kaydet: (f: SorguFiltresi) => void;
}) {
  const [f, setF] = useState(baslangic);
  const [degerler, setDegerler] = useState<Array<string | number>>([]);
  const alan = modelAlani(f.alan);
  useEffect(() => {
    void window.api["model:degerler"](firmaId, kaynak, f.alan).then(setDegerler, () => setDegerler([]));
  }, [firmaId, kaynak, f.alan]);
  const liste = Array.isArray(f.deger) ? f.deger.map(String) : [];
  const tek = Array.isArray(f.deger) ? "" : String(f.deger ?? "");
  const opDegis = (op: FiltreOp) => setF({ ...f, op, deger: op === "icinde" ? [] : op === "arasinda" ? ["", ""] : "" });
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader><DialogTitle>Süzgeç: {alan?.ad}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <Secim deger={f.op} degisti={(v) => v && opDegis(v as FiltreOp)}
            secenekler={(Object.keys(FILTRE_ADLARI) as FiltreOp[]).map((o) => ({ deger: o, etiket: FILTRE_ADLARI[o] }))} />
          {f.op === "icinde" ? (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded border p-2">
              {degerler.map((d) => (
                <label key={String(d)} className="flex items-center gap-2 text-xs">
                  <Checkbox checked={liste.includes(String(d))}
                    onCheckedChange={(v) => setF({ ...f, deger: v === true ? [...liste, String(d)] : liste.filter((x) => x !== String(d)) })} />
                  {String(d)}
                </label>
              ))}
              {!degerler.length && <div className="text-xs text-muted-foreground">Değer yok.</div>}
            </div>
          ) : f.op === "arasinda" ? (
            <div className="grid grid-cols-2 gap-2">
              {[0, 1].map((i) => (
                <Input key={i} value={liste[i] ?? ""} placeholder={i ? "bitiş" : "başlangıç"}
                  onChange={(e) => { const l = [liste[0] ?? "", liste[1] ?? ""]; l[i] = e.target.value; setF({ ...f, deger: l }); }} />
              ))}
            </div>
          ) : f.op !== "bos" && f.op !== "dolu" ? (
            <>
              <Input value={tek} onChange={(e) => setF({ ...f, deger: e.target.value })} list="suzgec-degerleri" placeholder="Değer" />
              <datalist id="suzgec-degerleri">{degerler.map((d) => <option key={String(d)} value={String(d)} />)}</datalist>
            </>
          ) : null}
          {alan?.veriTuru === "sayi" && <p className="text-xs text-muted-foreground">Sayısal alan: değeri rakamla yazın (ör. 2026).</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => {
            const sayisal = alan?.veriTuru === "sayi";
            const cevir = (v: string | number) => (sayisal && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v);
            kaydet({ ...f, deger: Array.isArray(f.deger) ? f.deger.map(cevir) : f.deger === undefined ? undefined : cevir(f.deger) });
          }}>Uygula</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}



/** Kayıt konumu: kişisel (yalnız ben) ya da üyesi olunan bir çalışma alanı (alanın "Görünümler" sekmesinde de görünür). */
export function KonumSecimi({ deger, degisti, kilitli }: { deger: number | null; degisti: (v: number | null) => void; kilitli?: boolean }) {
  const [alanlar, setAlanlar] = useState<Array<{ id: number; ad: string; tur: string; uye: boolean }>>([]);
  useEffect(() => { void window.api["alan:liste"]().then((l) => setAlanlar(l as never), () => setAlanlar([])); }, []);
  return (
    <div className="space-y-1">
      <div className="text-sm font-medium leading-none">Nereye kaydedilsin</div>
      <select className="h-8 w-full rounded border bg-background px-2 text-sm" value={deger ?? ""} disabled={kilitli}
        onChange={(e) => degisti(e.target.value ? Number(e.target.value) : null)} aria-label="Nereye kaydedilsin">
        <option value="">Kişisel (yalnız ben)</option>
        {alanlar.filter((a) => a.uye).map((a) => <option key={a.id} value={a.id}>{a.tur === "EKIP" ? "Ekip" : "Alan"}: {a.ad}</option>)}
      </select>
      {deger !== null && <p className="text-xs text-muted-foreground">Alan üyeleri bunu kendi yetkileriyle görür; alana üye olmak bordro verisi görme yetkisi vermez.</p>}
    </div>
  );
}
