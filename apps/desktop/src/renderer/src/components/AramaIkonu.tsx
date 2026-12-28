/** Modül içi arama: araç çubuğunda yalnız ikon; tıklayınca Spotlight tarzı arama kutusu açılır. Metin varken ikon vurgulanır (süzgeç etkin). */
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function AramaIkonu({ deger, degisti, yerTutucu = "Ara…", className }: { deger: string; degisti: (v: string) => void; yerTutucu?: string; className?: string }) {
  const [acik, setAcik] = useState(false);
  const [konum, setKonum] = useState({ x: 0, y: 0 });
  const dugme = useRef<HTMLButtonElement>(null);
  const kutu = useRef<HTMLDivElement>(null);
  const dolu = deger.trim() !== "";

  const ac = () => {
    const r = dugme.current?.getBoundingClientRect();
    if (r) setKonum({ x: Math.max(8, Math.min(r.left, window.innerWidth - 340)), y: r.bottom + 6 });
    setAcik(true);
  };
  useEffect(() => {
    if (!acik) return;
    const disTik = (e: MouseEvent) => { if (!kutu.current?.contains(e.target as Node) && !dugme.current?.contains(e.target as Node)) setAcik(false); };
    window.addEventListener("mousedown", disTik);
    return () => window.removeEventListener("mousedown", disTik);
  }, [acik]);

  return (
    <>
      <button
        ref={dugme}
        type="button"
        title={dolu ? `Arama: “${deger}” (değiştirmek için tıkla)` : yerTutucu}
        aria-label="Ara"
        onClick={() => (acik ? setAcik(false) : ac())}
        className={cn("relative flex size-8 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", dolu && "border-primary bg-primary/10 text-primary", className)}
      >
        <Search className="size-3.5" />
        {dolu && <span className="absolute -top-1 -right-1 size-2 rounded-full bg-primary" />}
      </button>
      {acik && (
        <div ref={kutu} className="fixed z-[70] flex w-80 items-center gap-2 rounded-xl border bg-popover px-3 shadow-2xl" style={{ left: konum.x, top: konum.y }}>
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={deger}
            onChange={(e) => degisti(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); setAcik(false); } }}
            placeholder={yerTutucu}
            className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {dolu && <button type="button" onClick={() => degisti("")} aria-label="Temizle" className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
        </div>
      )}
    </>
  );
}
