/**
 * Sol menü: koyu/açık temaya uyan düz sütun. Ekranlar gruplar hâlinde; aynı anda tek grup açıktır, açılan sayfanın grubu kendiliğinden açılır.
 * Üstteki "Ekran ara" bütün gruplarda arar (Enter ilk sonucu açar). Daraltılınca yalnız grup ikonları kalır, ekranları yanda açılır.
 */
import { Logo } from "@/components/Logo";
import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Popover } from "radix-ui";
import { Eye, Minus, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { DB, gorunenMenu, modulBilgisi, type MenuGrubu } from "./moduller";
import { useUygulama } from "./uygulama";
import { DbAgaci } from "./veritabani/DbAgaci";
import { useMenuRozetleri } from "@/lib/menuRozetleri";

/** Uyarı balonu (sayılı, amber): menü maddesinde bekleyen iş sayısı. */
function Balon({ adet, ipucu, className }: { adet: number; ipucu: string; className?: string }) {
  return <span title={ipucu} aria-label={ipucu} className={cn("shrink-0 rounded-full bg-amber-500/20 px-1.5 text-[11px] leading-5 font-semibold text-amber-700 tabular-nums dark:text-amber-300", className)}>{adet > 99 ? "99+" : adet}</span>;
}

const DAR_ANAHTARI = "bordro.menu.dar";
const ODAK = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Menünün dar/geniş tercihi (bu bilgisayara özel). Ctrl B ile de değişir. */
function useDarMenu() {
  const [dar, setDar] = useState(() => localStorage.getItem(DAR_ANAHTARI) === "1");
  useEffect(() => localStorage.setItem(DAR_ANAHTARI, dar ? "1" : "0"), [dar]);
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setDar((d) => !d);
      }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, []);
  return [dar, () => setDar((d) => !d)] as const;
}

/** Aramada büyük/küçük harf ve Türkçe harf farkı gözetilmez ("odeme" → "Ödeme"). */
const sade = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function Menu({ aktif, git }: { aktif: string; git: (modulId: string) => void }) {
  const bilgi = useUygulama();
  const rozetler = useMenuRozetleri();
  const menu = gorunenMenu();
  const gruplar = menu.filter((g) => !g.tek);
  const aktifGrup = gruplar.find((g) => g.moduller.includes(aktif))?.baslik;
  const [acik, setAcik] = useState<string | null>(aktifGrup ?? gruplar[0]?.baslik ?? null);
  const [ara, setAra] = useState("");
  const [yan, setYan] = useState<string | null>(null);
  const [dar, darDegistir] = useDarMenu();
  const darDugmeAdi = `${dar ? "Menüyü genişlet" : "Menüyü daralt"} (Ctrl B)`;

  // Sayfa başka yerden (Ctrl K, ekran içi bağlantı) açılsa da grubu görünür olsun
  useEffect(() => { if (aktifGrup) setAcik(aktifGrup); }, [aktif, aktifGrup]);

  const aranan = dar ? "" : sade(ara.trim());
  const gorunen = !aranan ? menu : menu.flatMap((g) => {
    if (!g.tek && sade(g.baslik).includes(aranan)) return [g];
    const moduller = g.moduller.filter((id) => sade(modulBilgisi(id).baslik).includes(aranan));
    return moduller.length ? [{ ...g, moduller }] : [];
  });

  const sec = (id: string) => { setAra(""); setYan(null); git(id); };
  const araTus = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") setAra("");
    const ilk = gorunen[0]?.moduller[0];
    if (e.key === "Enter" && aranan && ilk) sec(ilk);
  };

  const ekran = (id: string, girintili = true) => {
    const { baslik, ikon: Ikon } = modulBilgisi(id);
    const secili = id === aktif;
    return (
      <button
        key={id}
        onClick={() => sec(id)}
        aria-current={secili ? "page" : undefined}
        className={cn(
          "flex min-h-10 w-full shrink-0 items-center gap-2.5 rounded-md pr-3 text-left font-sans text-sm transition-colors", ODAK,
          girintili ? "pl-6" : "pl-3",
          secili ? "bg-muted font-semibold" : "hover:bg-accent",
        )}
      >
        <Ikon strokeWidth={1.5} className={cn("size-5 shrink-0", secili ? "text-primary" : "text-muted-foreground")} />
        <span className="min-w-0 flex-1 truncate">{baslik}</span>
        {rozetler[id] && <Balon {...rozetler[id]} />}
      </button>
    );
  };

  const grup = (g: MenuGrubu, sira: number) => {
    const acikMi = !!aranan || g.baslik === acik;
    const Isaret = acikMi ? Minus : Plus;
    return (
      <div key={g.baslik} className="shrink-0 border-t border-dotted py-0.5">
        <button
          onClick={() => setAcik(acikMi ? null : g.baslik)}
          disabled={!!aranan}
          aria-expanded={acikMi}
          aria-controls={`menu-grup-${sira}`}
          className={cn(
            "flex min-h-10 w-full items-center gap-2.5 rounded-md px-3 text-left font-mono text-sm font-medium tracking-wide transition-colors enabled:hover:bg-accent", ODAK,
            acikMi ? "text-primary" : "text-muted-foreground",
          )}
        >
          <g.ikon strokeWidth={1.5} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{g.baslik}</span>
          {!acikMi && g.moduller.some((id) => rozetler[id]) && <Balon adet={g.moduller.reduce((t, id) => t + (rozetler[id]?.adet ?? 0), 0)} ipucu="Bu grupta bekleyen uyarılar var" />}
          {!acikMi && g.baslik === aktifGrup && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="Açık olan ekran bu grupta" />}
          {!aranan && <Isaret className="size-3.5 shrink-0" />}
        </button>
        <div id={`menu-grup-${sira}`} hidden={!acikMi}>{g.moduller.map((id) => ekran(id))}</div>
      </div>
    );
  };

  /** Dar menü: yalnız ikon; grubun ekranları ikonun yanında açılır. */
  const darOge = (g: MenuGrubu) => {
    const secili = g.moduller.includes(aktif);
    const dugme = (
      <button
        key={g.baslik}
        onClick={g.tek ? () => sec(g.moduller[0]!) : undefined}
        title={g.baslik}
        aria-label={g.baslik}
        aria-current={secili ? "page" : undefined}
        className={cn("relative flex size-10 shrink-0 items-center justify-center self-center rounded-md transition-colors", ODAK,
          secili ? "bg-muted text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}
      >
        <g.ikon strokeWidth={1.5} className="size-5" />
        {g.moduller.some((id) => rozetler[id]) && <span className="absolute top-1 right-1 size-2 rounded-full bg-amber-500" aria-hidden="true" />}
      </button>
    );
    if (g.tek) return dugme;
    return (
      <Popover.Root key={g.baslik} open={yan === g.baslik} onOpenChange={(a) => setYan(a ? g.baslik : null)}>
        <Popover.Trigger asChild>{dugme}</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="right" align="start" sideOffset={10} collisionPadding={8} aria-label={g.baslik}
            className="z-50 w-60 rounded-md border bg-sidebar p-2 text-foreground shadow-lg outline-none">
            <div className="px-3 pt-1 pb-2 font-mono text-sm font-medium tracking-wide text-primary">{g.baslik}</div>
            {g.moduller.map((id) => ekran(id, false))}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  };

  return (
    <>
      <aside
        data-menu={dar ? "dar" : "genis"}
        className={cn("flex shrink-0 flex-col overflow-hidden border-r bg-sidebar py-3 transition-[width] duration-200 motion-reduce:transition-none", dar ? "w-16" : "w-64 px-3")}
      >
        <div className={cn("mb-3 flex items-center gap-2.5", dar ? "flex-col" : "pl-1")}>
          <Logo className="h-7 w-7 shrink-0" />
          {!dar && (
            <div className="min-w-0 flex-1 truncate text-base font-semibold" title={`sürüm ${bilgi.surum}`}>TT Persis</div>
          )}
          <button
            data-menu-daralt
            onClick={darDegistir}
            title={darDugmeAdi}
            aria-label={darDugmeAdi}
            className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground", ODAK)}
          >
            {dar ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
        {!dar && (
          <label className="mb-2 flex min-h-10 shrink-0 items-center gap-2.5 rounded-lg border border-input px-3 text-muted-foreground focus-within:border-ring">
            <Search strokeWidth={1.5} className="size-5 shrink-0" />
            <input type="search" data-menu-ara value={ara} onChange={(e) => setAra(e.target.value)} onKeyDown={araTus} placeholder="Ekran ara" aria-label="Ekran ara"
              className="w-full min-w-0 bg-transparent font-sans text-sm text-foreground outline-none placeholder:text-muted-foreground" />
          </label>
        )}
        <nav aria-label="Ana menü" className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
          {dar ? menu.map(darOge) : gorunen.map((g, i) => (g.tek ? ekran(g.moduller[0]!, false) : grup(g, i)))}
          {!dar && aranan && !gorunen.length && <div className="px-3 py-4 text-sm text-muted-foreground">Bu adda ekran yok</div>}
        </nav>
        {bilgi.mod === "goruntule" && (
          <Badge variant="secondary" className="mt-2 w-full justify-center gap-1.5 py-1" title="Görüntüleme modu">
            <Eye className="size-3.5" /> {!dar && "Görüntüleme modu"}
          </Badge>
        )}
      </aside>

      {aktif === DB && (
        <aside className="w-60 shrink-0 overflow-y-auto border-r pt-4 pl-2.5">
          <DbAgaci aktif />
        </aside>
      )}
    </>
  );
}
