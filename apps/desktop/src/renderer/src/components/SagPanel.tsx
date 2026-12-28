/**
 * Ortak sağ panel çerçevesi (tüm modüller). Çerçeve: sağda sürüklenerek ayarlanabilir genişlik, aç/kapa (Ctrl+J), üstte ikonlu sekmeler,
 * isteğe bağlı bağlam başlığı (seçili satır/kişi), altta sabit işlem düğmeleri. Modül yalnız `sekmeler` içeriğini verir.
 * Durum (açık/kapalı, seçili sekme, genişlik) `anahtar` başına tarayıcıda saklanır.
 *
 * Katman kipi (`useSagPanel(anahtar, sekme, false, true)`): kişi/satır ayrıntısı panelleri içindir. Panel tablonun üstünde ayrı bir
 * katmanda açılır (tablo daralmaz, arkada kullanılabilir kalır). Satıra basınca `panel.satirdan()` açar; panelin açık/kapalı tercihi
 * TÜM katmanlı ekranlarda ortaktır ve saklanır: kapatılınca (X, Ctrl+J ya da düğme) satıra basmak açmaz, yeniden açılınca otomatiğe döner.
 *
 * Kullanım:
 *   const panel = useSagPanel("prim", "ozet");
 *   <PanelKabuk panel={panel} sekmeler={[{ id: "ozet", ikon: Info, ad: "Özet", icerik: <.../> }]} baglam={<b>Personel A</b>}
 *     eylemler={[{ ad: "Uygula", birincil: true, onClick }]}>
 *     ...ana içerik...
 *   </PanelKabuk>
 *   Şerit/başlıkta: <PanelDugmesi panel={panel} />
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Maximize2, Minimize2, PanelRight, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PanelSekme { id: string; ikon: LucideIcon; ad: string; icerik: ReactNode; rozet?: string | number }
export interface PanelEylem { ad: string; onClick: () => void; birincil?: boolean; devreDisi?: boolean }
export interface SagPanelDurum {
  anahtar: string;
  acik: boolean; sekme: string; ac: (sekme?: string) => void; kapat: () => void; degistir: () => void; sekmeSec: (id: string) => void;
  /** Katman kipi (tablonun üstünde açılır) */
  katman: boolean;
  /** Katman kipinde ortak tercih: satıra basınca panel kendiliğinden açılsın mı */
  otomatik: boolean;
  /** Satıra/hücreye basıldığında çağrılır: katman kipinde yalnız `otomatik` iken açar; diğer kipte `ac` gibi davranır */
  satirdan: (sekme?: string) => void;
}

const ANAHTAR = (a: string) => `sagpanel:${a}`;
const GENISLIK_ANAHTARI = (a: string) => `sagpanel:genislik:${a}`;
const genislikOku = (a: string, varsayilan: number): number => {
  try {
    const n = Number(localStorage.getItem(GENISLIK_ANAHTARI(a)));
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  } catch { /* yok say */ }
  return varsayilan;
};
const genislikYaz = (a: string, w: number | null) => {
  try {
    if (w === null) localStorage.removeItem(GENISLIK_ANAHTARI(a));
    else localStorage.setItem(GENISLIK_ANAHTARI(a), String(Math.round(w)));
  } catch { /* yok say */ }
};

// Katmanlı panellerin ortak "otomatik aç" tercihi (bütün ekranlar aynı değeri okur; sekmeler arası da eşitlenir)
const TERCIH = "sagpanel:otomatik";
const dinleyiciler = new Set<() => void>();
const otomatikOku = (): boolean => { try { return localStorage.getItem(TERCIH) !== "0"; } catch { return true; } };
function otomatikYaz(v: boolean) {
  try { localStorage.setItem(TERCIH, v ? "1" : "0"); } catch { /* yok say */ }
  dinleyiciler.forEach((f) => f());
}
function otomatikAbone(f: () => void) {
  dinleyiciler.add(f);
  const k = (e: StorageEvent) => { if (e.key === TERCIH) f(); };
  window.addEventListener("storage", k);
  return () => { dinleyiciler.delete(f); window.removeEventListener("storage", k); };
}

function oku(a: string, varsayilanSekme: string, darKapali: boolean, katman: boolean): { acik: boolean; sekme: string } {
  try {
    const v = JSON.parse(localStorage.getItem(ANAHTAR(a)) ?? "null");
    if (v && typeof v.sekme === "string") return { acik: katman ? false : v.acik !== false, sekme: v.sekme };
  } catch { /* yok say */ }
  if (katman) return { acik: false, sekme: varsayilanSekme };
  // `darKapali` (yalnız isteyen modül): kayıtlı tercih yoksa dar ekranda kapalı başlar. Varsayılan davranış değişmez (açık).
  return { acik: !darKapali || typeof window === "undefined" || window.innerWidth >= 1500, sekme: varsayilanSekme };
}

export function useSagPanel(anahtar: string, varsayilanSekme: string, darKapali = false, katman = false): SagPanelDurum {
  const [d, setD] = useState(() => oku(anahtar, varsayilanSekme, darKapali, katman));
  const otomatik = useSyncExternalStore(otomatikAbone, otomatikOku, () => true);
  useEffect(() => { try { localStorage.setItem(ANAHTAR(anahtar), JSON.stringify(d)); } catch { /* yok say */ } }, [anahtar, d]);
  const ac = useCallback((sekme?: string) => {
    if (katman) otomatikYaz(true);
    setD((x) => ({ acik: true, sekme: sekme ?? x.sekme }));
  }, [katman]);
  const kapat = useCallback(() => {
    if (katman) otomatikYaz(false);
    setD((x) => ({ ...x, acik: false }));
  }, [katman]);
  const degistir = useCallback(() => { if (d.acik) kapat(); else ac(); }, [d.acik, kapat, ac]);
  const satirdan = useCallback((sekme?: string) => {
    if (katman && !otomatikOku()) return;
    setD((x) => (x.acik && !sekme ? x : { acik: true, sekme: sekme ?? x.sekme }));
  }, [katman]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") { e.preventDefault(); degistir(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [degistir]);
  return { anahtar, acik: d.acik, sekme: d.sekme, degistir, ac, kapat, sekmeSec: (id) => setD({ acik: true, sekme: id }), katman, otomatik, satirdan };
}

export function PanelDugmesi({ panel, className }: { panel: SagPanelDurum; className?: string }) {
  return (
    <button type="button" onClick={panel.degistir} title="Sağ paneli aç / kapat (Ctrl+J)" aria-pressed={panel.acik}
      className={cn("flex h-6 min-w-6 items-center justify-center rounded border px-1 text-xs transition-colors hover:bg-accent", panel.acik ? "border-primary bg-primary/10 text-primary" : "border-transparent text-muted-foreground", className)}>
      <PanelRight className="size-3.5" />
    </button>
  );
}

export function PanelKabuk({ panel, sekmeler, baglam, eylemler, genislik = 280, children, className }: {
  panel: SagPanelDurum; sekmeler: PanelSekme[]; baglam?: ReactNode; eylemler?: PanelEylem[]; genislik?: number; children: ReactNode; className?: string;
}) {
  const kokRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(() => genislikOku(panel.anahtar, genislik));
  const [surukleniyor, setSurukleniyor] = useState(false);

  useEffect(() => {
    setW(genislikOku(panel.anahtar, genislik));
  }, [panel.anahtar, genislik]);

  const enAz = Math.min(240, genislik);
  const ustSinir = useCallback(() => {
    const taban = kokRef.current?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1200);
    return Math.max(genislik, Math.min(960, Math.floor(taban * 0.85)));
  }, [genislik]);
  const sinirla = useCallback((px: number) => Math.max(enAz, Math.min(ustSinir(), Math.round(px))), [enAz, ustSinir]);

  const varsayilanaDon = useCallback(() => {
    setW(genislik);
    genislikYaz(panel.anahtar, null);
  }, [genislik, panel.anahtar]);

  const genisEsik = Math.max(genislik + 120, 620);
  const genisMod = w >= genisEsik;
  const genislikDegistir = useCallback(() => {
    const yeni = genisMod ? genislik : sinirla(Math.min(720, ustSinir()));
    setW(yeni);
    genislikYaz(panel.anahtar, yeni === genislik ? null : yeni);
  }, [genisMod, genislik, panel.anahtar, sinirla, ustSinir]);

  const surukleBaslat = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const basX = e.clientX;
    const basW = w;
    let sonW = basW;
    const eskiSecim = document.body.style.userSelect;
    const eskiImlec = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    setSurukleniyor(true);

    const hareket = (ev: PointerEvent) => {
      sonW = sinirla(basW + (basX - ev.clientX));
      setW(sonW);
    };
    const bitir = () => {
      window.removeEventListener("pointermove", hareket);
      window.removeEventListener("pointerup", bitir);
      window.removeEventListener("pointercancel", bitir);
      document.body.style.userSelect = eskiSecim;
      document.body.style.cursor = eskiImlec;
      setSurukleniyor(false);
      genislikYaz(panel.anahtar, sonW);
    };
    window.addEventListener("pointermove", hareket);
    window.addEventListener("pointerup", bitir);
    window.addEventListener("pointercancel", bitir);
  }, [panel.anahtar, sinirla, w]);

  const klavyeAyarla = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      const yeni = sinirla(w + 24);
      setW(yeni);
      genislikYaz(panel.anahtar, yeni);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const yeni = sinirla(w - 24);
      setW(yeni);
      genislikYaz(panel.anahtar, yeni);
    } else if (e.key === "Home" || e.key === "0") {
      e.preventDefault();
      varsayilanaDon();
    }
  }, [panel.anahtar, sinirla, varsayilanaDon, w]);

  const aktif = sekmeler.find((s) => s.id === panel.sekme) ?? sekmeler[0];
  const katman = panel.katman;
  const aside = panel.acik && aktif && (
    <aside
      className={cn("@container flex min-h-0 flex-col bg-card text-xs", katman ? "absolute inset-y-0 right-0 z-30 border-l shadow-2xl" : "relative shrink-0 border-l")}
      style={{ width: w, maxWidth: katman ? "calc(100% - 1.5rem)" : "min(75vw, calc(100% - 10rem))" }} aria-label="Sağ panel">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Sağ panel genişliğini ayarla"
        tabIndex={0}
        title="Genişliği ayarlamak için sürükleyin · Varsayılana dönmek için çift tıklayın"
        onPointerDown={surukleBaslat}
        onDoubleClick={varsayilanaDon}
        onKeyDown={klavyeAyarla}
        className="group absolute inset-y-0 left-0 z-40 flex w-2 -translate-x-1/2 cursor-col-resize touch-none items-stretch justify-center select-none focus:outline-none">
        <span className={cn("h-full w-0.5 transition-colors", surukleniyor ? "bg-primary" : "bg-transparent group-hover:bg-primary/60 group-focus-visible:bg-primary")} />
      </div>
      {sekmeler.length > 1 && (
        <div role="tablist" className="flex shrink-0 overflow-x-auto border-b">
          {sekmeler.map((s) => (
            <button key={s.id} role="tab" aria-selected={s.id === aktif.id} type="button" title={s.ad} onClick={() => panel.sekmeSec(s.id)}
              className={cn("relative flex h-8 min-w-9 flex-1 shrink-0 items-center justify-center border-b-2 text-muted-foreground hover:bg-accent/50", s.id === aktif.id ? "border-primary text-primary" : "border-transparent")}>
              <s.ikon className="size-4" />
              {s.rozet !== undefined && <span className="absolute top-0.5 right-1 rounded-full bg-primary px-1 text-[9px] leading-3 text-primary-foreground">{s.rozet}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="flex shrink-0 items-center gap-1.5 border-b bg-muted/40 px-3 py-1.5">
        <div className="min-w-0 flex-1 truncate">{baglam ?? <span className="font-medium">{aktif.ad}</span>}</div>
        <button type="button" title={genisMod ? "Varsayılan genişliğe dön" : "Paneli genişlet"} aria-label={genisMod ? "Varsayılan genişliğe dön" : "Paneli genişlet"} onClick={genislikDegistir}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          {genisMod ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>
        <button type="button" title={katman ? "Paneli kapat; satıra basınca artık açılmaz (Ctrl+J)" : "Paneli kapat (Ctrl+J)"} aria-label="Paneli kapat" onClick={panel.kapat}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-3.5" /></button>
      </div>
      <div className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto p-3 break-words">
        <div className="font-mono text-[11px] tracking-wide text-muted-foreground uppercase">{aktif.ad}</div>
        {aktif.icerik}
      </div>
      {eylemler && eylemler.length > 0 && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t p-2">
          {eylemler.map((e) => (
            <button key={e.ad} type="button" disabled={e.devreDisi} onClick={e.onClick}
              className={cn("h-7 rounded-md border px-3 disabled:opacity-40", e.birincil ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>{e.ad}</button>
          ))}
        </div>
      )}
    </aside>
  );
  return (
    <div ref={kokRef} className={cn("relative flex min-h-0 min-w-0 flex-1", className)}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">{children}</div>
      {aside}
      {katman && !panel.acik && aktif && (
        <button type="button" onClick={() => panel.ac()} title={panel.otomatik ? "Paneli aç (Ctrl+J)" : "Paneli aç; satıra basınca yine kendiliğinden açılır (Ctrl+J)"} aria-label="Sağ paneli aç"
          className="absolute top-1/2 right-0 z-20 flex h-14 w-5 -translate-y-1/2 items-center justify-center rounded-l-md border border-r-0 bg-card/90 text-muted-foreground shadow-sm hover:bg-accent hover:text-foreground">
          <PanelRight className="size-3.5" />
        </button>
      )}
    </div>
  );
}
