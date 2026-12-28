/** Yapıt: Sayfa (Pages). Yazı belgesi; kaynak tablolardan canlı rakam alır: {{Kaynak :: Sütun :: toplam}}. */
import { useKalici } from "../kalici";
import { Fragment, useMemo, useState } from "react";
import { Eye, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SAYFA_ILK, sayfaCoz } from "./hesap";
import { ISLEMLER, type Baglam, type Islem } from "./tipler";


export function SayfaYapiti({ baglam, aktif }: { baglam: Baglam; aktif: boolean }) {
  const [metin, setMetin] = useKalici("metin", SAYFA_ILK);
  const [duzen, setDuzen] = useState(true);
  const [kaynak, setKaynak] = useState("");
  const [sutun, setSutun] = useState(0);
  const [islem, setIslem] = useState<Islem>("toplam");
  const k = baglam.kaynaklar.find((x) => x.ad === kaynak) ?? baglam.kaynaklar[0];

  const cozulmus = useMemo(() => sayfaCoz(metin, baglam.kaynaklar), [metin, baglam.kaynaklar]);

  const ekle = () => { if (k) setMetin((m) => `${m}${m.endsWith("\n") ? "" : "\n"}{{${k.ad} :: ${k.basliklar[sutun] ?? k.basliklar[0]} :: ${islem}}}\n`); };

  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-2" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" variant={duzen ? "default" : "outline"} onClick={() => setDuzen(true)}><Pencil className="size-3.5" /> Düzenle</Button>
        <Button size="sm" variant={!duzen ? "default" : "outline"} onClick={() => setDuzen(false)}><Eye className="size-3.5" /> Önizle</Button>
        {duzen && (
          <>
            <span className="mx-1 h-5 w-px bg-border" />
            <span className="text-muted-foreground">Canlı rakam ekle:</span>
            <select value={k?.ad ?? ""} onChange={(e) => { setKaynak(e.target.value); setSutun(0); }} className="h-8 rounded-md border bg-card px-1.5">{baglam.kaynaklar.map((x) => <option key={x.id} value={x.ad}>{x.ad}</option>)}</select>
            <select value={sutun} onChange={(e) => setSutun(Number(e.target.value))} className="h-8 rounded-md border bg-card px-1.5">{(k?.basliklar ?? []).map((b, i) => <option key={i} value={i}>{b}</option>)}</select>
            <select value={islem} onChange={(e) => setIslem(e.target.value as Islem)} className="h-8 rounded-md border bg-card px-1.5">{Object.entries(ISLEMLER).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
            <Button size="sm" variant="outline" onClick={ekle} disabled={!k}>Ekle</Button>
          </>
        )}
      </div>
      {duzen
        ? <textarea value={metin} onChange={(e) => setMetin(e.target.value)} spellCheck={false} className="min-h-0 flex-1 resize-none rounded-md border bg-card p-4 font-mono text-sm leading-6 outline-none focus:ring-2 focus:ring-primary/40" />
        : (
          <article className="min-h-0 flex-1 overflow-auto rounded-md border bg-card px-8 py-6">
            <div className="mx-auto max-w-3xl space-y-2 text-sm leading-6">
              {cozulmus.split("\n").map((l, i) => (
                <Fragment key={i}>
                  {l.startsWith("## ") ? <h2 className="pt-3 text-lg font-semibold">{l.slice(3)}</h2>
                    : l.startsWith("# ") ? <h1 className="text-2xl font-semibold">{l.slice(2)}</h1>
                    : l.startsWith("- ") ? <div className="flex gap-2 pl-2"><span>•</span><span>{l.slice(2)}</span></div>
                    : l.trim() ? <p>{l}</p> : null}
                </Fragment>
              ))}
            </div>
          </article>
        )}
    </div>
  );
}
