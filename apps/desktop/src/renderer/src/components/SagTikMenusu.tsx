/**
 * Uygulama geneli tema-uyumlu sağ tık menüsü (Katman A: metin/input/seçili metin + ortak portal menü).
 * Alt bileşenler (ör. VeriTablosu) kendi menüsünü açarken `sagTikIslendi(nativeEvent)` çağırır.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Scissors,
  TextSelect,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type SagTikOgesi =
  | { tur: "ayrac" }
  | {
      tur?: "eylem";
      etiket: string;
      ikon?: LucideIcon;
      kisayol?: string;
      devreDisi?: boolean;
      tehlikeli?: boolean;
      secili?: boolean;
      altOgeler?: SagTikOgesi[];
      onClick?: () => void | Promise<void>;
    };

export interface SagTikAcIstegi {
  x: number;
  y: number;
  baslik?: string;
  ogeler: SagTikOgesi[];
}

interface SagTikBaglamTipi {
  ac: (istek: SagTikAcIstegi) => void;
  kapat: () => void;
}

const SagTikBaglami = createContext<SagTikBaglamTipi | null>(null);
const islenenOlaylar = new WeakSet<Event>();

export function sagTikIslendi(e: Event | null | undefined): void {
  if (e) islenenOlaylar.add(e);
}

export function useSagTik(): SagTikBaglamTipi {
  const c = useContext(SagTikBaglami);
  if (!c) {
    return {
      ac: () => undefined,
      kapat: () => undefined,
    };
  }
  return c;
}

/** Ardışık, baştaki ve sondaki gereksiz ayraçları temizler. */
function ogeleriTemizle(ogeler: SagTikOgesi[]): SagTikOgesi[] {
  const sonuc: SagTikOgesi[] = [];
  for (const o of ogeler) {
    if (o.tur === "ayrac") {
      if (sonuc.length > 0 && sonuc[sonuc.length - 1]!.tur !== "ayrac") {
        sonuc.push(o);
      }
      continue;
    }
    if (o.altOgeler) {
      const temizAlt = ogeleriTemizle(o.altOgeler);
      if (temizAlt.length === 0) continue;
      sonuc.push({ ...o, altOgeler: temizAlt });
      continue;
    }
    sonuc.push(o);
  }
  while (sonuc.length > 0 && sonuc[sonuc.length - 1]!.tur === "ayrac") {
    sonuc.pop();
  }
  return sonuc;
}

const METIN_INPUT_TURLERI = new Set(["", "text", "search", "email", "url", "tel", "password", "number"]);

function duzenlenebilirHedefBul(target: EventTarget | null): HTMLInputElement | HTMLTextAreaElement | HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target instanceof HTMLTextAreaElement) return target;
  if (target instanceof HTMLInputElement && METIN_INPUT_TURLERI.has(target.type.toLowerCase())) return target;
  const ce = target.closest('[contenteditable="true"]');
  if (ce instanceof HTMLElement) return ce;
  return null;
}

function metinYaz(el: HTMLInputElement | HTMLTextAreaElement, metin: string): void {
  el.focus();
  if (document.execCommand("insertText", false, metin)) return;
  try {
    const bas = el.selectionStart ?? el.value.length;
    const son = el.selectionEnd ?? el.value.length;
    const yeni = el.value.slice(0, bas) + metin + el.value.slice(son);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, yeni);
    el.setSelectionRange(bas + metin.length, bas + metin.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } catch {
    // number input gibi selectionStart desteklemeyen alanlar
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, metin);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function secimiSil(el: HTMLInputElement | HTMLTextAreaElement): void {
  el.focus();
  if (document.execCommand("delete")) return;
  try {
    const bas = el.selectionStart;
    const son = el.selectionEnd;
    if (bas == null || son == null || bas === son) return;
    const yeni = el.value.slice(0, bas) + el.value.slice(son);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, yeni);
    el.setSelectionRange(bas, bas);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } catch { /* sessiz */ }
}

function seciliMetniAl(el: HTMLInputElement | HTMLTextAreaElement | HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    try {
      const bas = el.selectionStart;
      const son = el.selectionEnd;
      if (bas != null && son != null && son > bas) {
        return el.value.slice(bas, son);
      }
    } catch {
      return window.getSelection()?.toString() ?? "";
    }
    return "";
  }
  return window.getSelection()?.toString() ?? "";
}

export function SagTikSaglayici({ children }: { children: ReactNode }) {
  const [aktif, setAktif] = useState<SagTikAcIstegi | null>(null);

  const kapat = useCallback(() => setAktif(null), []);
  const ac = useCallback((istek: SagTikAcIstegi) => {
    const ogeler = ogeleriTemizle(istek.ogeler);
    if (!ogeler.length) {
      setAktif(null);
      return;
    }
    setAktif({ ...istek, ogeler });
  }, []);

  // Katman A: Metin kutuları, hücre içi editörler ve seçili metinler için global sağ tık
  useEffect(() => {
    const dinle = (e: MouseEvent) => {
      if (islenenOlaylar.has(e)) return;
      const hedef = duzenlenebilirHedefBul(e.target);
      if (hedef) {
        e.preventDefault();
        const saltOkunur =
          (hedef instanceof HTMLInputElement || hedef instanceof HTMLTextAreaElement)
            ? hedef.readOnly || hedef.disabled
            : false;
        const secili = seciliMetniAl(hedef);
        const aralik = hedef instanceof HTMLInputElement || hedef instanceof HTMLTextAreaElement
          ? { bas: hedef.selectionStart, son: hedef.selectionEnd }
          : null;

        ac({
          x: e.clientX,
          y: e.clientY,
          ogeler: [
            {
              etiket: "Kes",
              ikon: Scissors,
              kisayol: "Ctrl+X",
              devreDisi: saltOkunur || !secili,
              onClick: async () => {
                if (!secili) return;
                await navigator.clipboard.writeText(secili).catch(() => undefined);
                if (hedef instanceof HTMLInputElement || hedef instanceof HTMLTextAreaElement) {
                  hedef.focus();
                  if (aralik?.bas != null && aralik?.son != null) {
                    try { hedef.setSelectionRange(aralik.bas, aralik.son); } catch { /* sessiz */ }
                  }
                  secimiSil(hedef);
                } else {
                  hedef.focus();
                  document.execCommand("delete");
                }
              },
            },
            {
              etiket: "Kopyala",
              ikon: Copy,
              kisayol: "Ctrl+C",
              devreDisi: !secili,
              onClick: async () => {
                if (secili) await navigator.clipboard.writeText(secili).catch(() => undefined);
              },
            },
            {
              etiket: "Yapıştır",
              ikon: ClipboardPaste,
              kisayol: "Ctrl+V",
              devreDisi: saltOkunur,
              onClick: async () => {
                const metin = await navigator.clipboard.readText().catch(() => "");
                if (!metin) return;
                if (hedef instanceof HTMLInputElement || hedef instanceof HTMLTextAreaElement) {
                  hedef.focus();
                  if (aralik?.bas != null && aralik?.son != null) {
                    try { hedef.setSelectionRange(aralik.bas, aralik.son); } catch { /* sessiz */ }
                  }
                  metinYaz(hedef, metin);
                } else {
                  hedef.focus();
                  document.execCommand("insertText", false, metin);
                }
              },
            },
            { tur: "ayrac" },
            {
              etiket: "Tümünü Seç",
              ikon: TextSelect,
              kisayol: "Ctrl+A",
              onClick: () => {
                hedef.focus();
                if (hedef instanceof HTMLInputElement || hedef instanceof HTMLTextAreaElement) {
                  try { hedef.select(); } catch { /* sessiz */ }
                } else {
                  const sel = window.getSelection();
                  const range = document.createRange();
                  range.selectNodeContents(hedef);
                  sel?.removeAllRanges();
                  sel?.addRange(range);
                }
              },
            },
          ],
        });
        return;
      }

      const seciliMetin = window.getSelection()?.toString().trim() ?? "";
      if (seciliMetin) {
        e.preventDefault();
        ac({
          x: e.clientX,
          y: e.clientY,
          ogeler: [
            {
              etiket: "Kopyala",
              ikon: Copy,
              kisayol: "Ctrl+C",
              onClick: async () => {
                await navigator.clipboard.writeText(seciliMetin).catch(() => undefined);
              },
            },
          ],
        });
        return;
      }

      e.preventDefault();
      setAktif(null);
    };

    window.addEventListener("contextmenu", dinle);
    return () => window.removeEventListener("contextmenu", dinle);
  }, [ac]);

  const deger = useMemo(() => ({ ac, kapat }), [ac, kapat]);

  return (
    <SagTikBaglami.Provider value={deger}>
      {children}
      {aktif && <SagTikPortal istek={aktif} kapat={kapat} />}
    </SagTikBaglami.Provider>
  );
}

const BOSLUK = 8;

function SagTikPortal({ istek, kapat }: { istek: SagTikAcIstegi; kapat: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const altMenuRef = useRef<HTMLDivElement>(null);
  const [konum, setKonum] = useState({ left: istek.x, top: istek.y });
  const [odakIdx, setOdakIdx] = useState<number>(-1);
  const [acikAltIdx, setAcikAltIdx] = useState<number | null>(null);
  const [altKonum, setAltKonum] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [altOdakIdx, setAltOdakIdx] = useState<number>(-1);
  const ogeRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setOdakIdx(-1);
    setAcikAltIdx(null);
    setAltOdakIdx(-1);
  }, [istek]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let left = istek.x;
    let top = istek.y;
    if (left + rect.width + BOSLUK > window.innerWidth) {
      left = Math.max(BOSLUK, window.innerWidth - rect.width - BOSLUK);
    }
    if (top + rect.height + BOSLUK > window.innerHeight) {
      top = Math.max(BOSLUK, window.innerHeight - rect.height - BOSLUK);
    }
    setKonum({ left, top });
  }, [istek]);

  const altKonumHesapla = useCallback((idx: number) => {
    const tetik = ogeRefs.current[idx];
    const ana = menuRef.current;
    if (!tetik || !ana) return;
    const r = tetik.getBoundingClientRect();
    const tahminGenislik = 210;
    const tahminYukseklik = 200;
    let left = r.right + 2;
    if (left + tahminGenislik + BOSLUK > window.innerWidth) {
      left = Math.max(BOSLUK, r.left - tahminGenislik - 2);
    }
    let top = r.top - 4;
    if (top + tahminYukseklik + BOSLUK > window.innerHeight) {
      top = Math.max(BOSLUK, window.innerHeight - tahminYukseklik - BOSLUK);
    }
    setAltKonum({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (acikAltIdx === null) return;
    const el = altMenuRef.current;
    const tetik = ogeRefs.current[acikAltIdx];
    if (!el || !tetik) return;
    const r = tetik.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    let left = r.right + 2;
    if (left + rect.width + BOSLUK > window.innerWidth) {
      left = Math.max(BOSLUK, r.left - rect.width - 2);
    }
    let top = r.top - 4;
    if (top + rect.height + BOSLUK > window.innerHeight) {
      top = Math.max(BOSLUK, window.innerHeight - rect.height - BOSLUK);
    }
    setAltKonum({ left, top });
  }, [acikAltIdx]);

  const etkinIndeksler = useCallback((ogeler: SagTikOgesi[]) => {
    const l: number[] = [];
    ogeler.forEach((o, i) => {
      if (o.tur !== "ayrac" && !o.devreDisi) l.push(i);
    });
    return l;
  }, []);

  const calistir = useCallback((o: Exclude<SagTikOgesi, { tur: "ayrac" }>) => {
    if (o.devreDisi) return;
    kapat();
    void o.onClick?.();
  }, [kapat]);

  useEffect(() => {
    const disTik = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || altMenuRef.current?.contains(t)) return;
      kapat();
    };
    const pencereKapat = () => kapat();
    const klavye = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (acikAltIdx !== null) {
          setAcikAltIdx(null);
          setAltOdakIdx(-1);
        } else {
          kapat();
        }
        return;
      }

      if (acikAltIdx !== null) {
        const ust = istek.ogeler[acikAltIdx];
        const altlar = ust && ust.tur !== "ayrac" ? (ust.altOgeler ?? []) : [];
        const list = etkinIndeksler(altlar);
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setAcikAltIdx(null);
          setAltOdakIdx(-1);
          return;
        }
        if (e.key === "ArrowDown" && list.length) {
          e.preventDefault();
          const cur = list.indexOf(altOdakIdx);
          setAltOdakIdx(list[(cur + 1) % list.length]!);
          return;
        }
        if (e.key === "ArrowUp" && list.length) {
          e.preventDefault();
          const cur = list.indexOf(altOdakIdx);
          setAltOdakIdx(list[(cur - 1 + list.length) % list.length]!);
          return;
        }
        if (e.key === "Enter" && altOdakIdx >= 0) {
          const sec = altlar[altOdakIdx];
          if (sec && sec.tur !== "ayrac") {
            e.preventDefault();
            calistir(sec);
          }
          return;
        }
        return;
      }

      const list = etkinIndeksler(istek.ogeler);
      if (!list.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const cur = list.indexOf(odakIdx);
        setOdakIdx(list[(cur + 1) % list.length]!);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const cur = list.indexOf(odakIdx);
        setOdakIdx(list[(cur - 1 + list.length) % list.length]!);
      } else if (e.key === "ArrowRight" && odakIdx >= 0) {
        const sec = istek.ogeler[odakIdx];
        if (sec && sec.tur !== "ayrac" && sec.altOgeler?.length) {
          e.preventDefault();
          altKonumHesapla(odakIdx);
          setAcikAltIdx(odakIdx);
          const altList = etkinIndeksler(sec.altOgeler);
          setAltOdakIdx(altList[0] ?? -1);
        }
      } else if (e.key === "Enter" && odakIdx >= 0) {
        const sec = istek.ogeler[odakIdx];
        if (sec && sec.tur !== "ayrac") {
          e.preventDefault();
          if (sec.altOgeler?.length) {
            altKonumHesapla(odakIdx);
            setAcikAltIdx(odakIdx);
            const altList = etkinIndeksler(sec.altOgeler);
            setAltOdakIdx(altList[0] ?? -1);
          } else {
            calistir(sec);
          }
        }
      }
    };

    window.addEventListener("mousedown", disTik, true);
    window.addEventListener("blur", pencereKapat);
    window.addEventListener("resize", pencereKapat);
    window.addEventListener("keydown", klavye, true);
    return () => {
      window.removeEventListener("mousedown", disTik, true);
      window.removeEventListener("blur", pencereKapat);
      window.removeEventListener("resize", pencereKapat);
      window.removeEventListener("keydown", klavye, true);
    };
  }, [kapat, istek.ogeler, odakIdx, acikAltIdx, altOdakIdx, etkinIndeksler, altKonumHesapla, calistir]);

  const ustOge = acikAltIdx !== null ? istek.ogeler[acikAltIdx] : null;
  const altOgeler = ustOge && ustOge.tur !== "ayrac" ? ustOge.altOgeler : undefined;

  return createPortal(
    <>
      <div
        ref={menuRef}
        role="menu"
        data-sag-tik-menu
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
        style={{ left: konum.left, top: konum.top }}
        className="fixed z-[60] max-w-72 min-w-48 rounded-xl border border-border bg-popover p-1 text-xs text-popover-foreground shadow-xl select-none"
      >
        {istek.baslik && (
          <div className="truncate border-b px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            {istek.baslik}
          </div>
        )}
        {istek.ogeler.map((o, idx) => {
          if (o.tur === "ayrac") {
            return <div key={`sep-${idx}`} role="separator" className="my-1 h-px bg-border" />;
          }
          const Ikon = o.ikon;
          const altVar = Boolean(o.altOgeler?.length);
          const vurgulu = odakIdx === idx || acikAltIdx === idx;
          return (
            <button
              key={`${o.etiket}-${idx}`}
              ref={(el) => { ogeRefs.current[idx] = el; }}
              type="button"
              role="menuitem"
              disabled={o.devreDisi}
              aria-haspopup={altVar ? "menu" : undefined}
              aria-expanded={altVar ? acikAltIdx === idx : undefined}
              onMouseEnter={() => {
                if (o.devreDisi) return;
                setOdakIdx(idx);
                if (altVar) {
                  altKonumHesapla(idx);
                  setAcikAltIdx(idx);
                  setAltOdakIdx(-1);
                } else {
                  setAcikAltIdx(null);
                  setAltOdakIdx(-1);
                }
              }}
              onClick={() => {
                if (altVar) {
                  altKonumHesapla(idx);
                  setAcikAltIdx(idx);
                  return;
                }
                calistir(o);
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors outline-none",
                o.devreDisi
                  ? "cursor-not-allowed opacity-45"
                  : o.tehlikeli
                    ? cn("text-destructive", vurgulu ? "bg-destructive/12" : "hover:bg-destructive/12")
                    : cn(vurgulu ? "bg-accent text-accent-foreground" : "hover:bg-accent hover:text-accent-foreground"),
              )}
            >
              <span className="flex size-4 shrink-0 items-center justify-center">
                {o.secili ? (
                  <Check className="size-3.5 text-primary" />
                ) : Ikon ? (
                  <Ikon className={cn("size-3.5", !o.tehlikeli && "text-muted-foreground")} />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 truncate">{o.etiket}</span>
              {o.kisayol && <span className="shrink-0 pl-3 text-[10px] text-muted-foreground">{o.kisayol}</span>}
              {altVar && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
            </button>
          );
        })}
      </div>

      {altOgeler && altOgeler.length > 0 && (
        <div
          ref={altMenuRef}
          role="menu"
          data-sag-tik-alt-menu
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
          style={{ left: altKonum.left, top: altKonum.top }}
          className="fixed z-[60] max-w-64 min-w-44 rounded-xl border border-border bg-popover p-1 text-xs text-popover-foreground shadow-xl select-none"
        >
          {altOgeler.map((o, idx) => {
            if (o.tur === "ayrac") {
              return <div key={`subsep-${idx}`} role="separator" className="my-1 h-px bg-border" />;
            }
            const Ikon = o.ikon;
            const vurgulu = altOdakIdx === idx;
            return (
              <button
                key={`${o.etiket}-${idx}`}
                type="button"
                role="menuitem"
                disabled={o.devreDisi}
                onMouseEnter={() => { if (!o.devreDisi) setAltOdakIdx(idx); }}
                onClick={() => calistir(o)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors outline-none",
                  o.devreDisi
                    ? "cursor-not-allowed opacity-45"
                    : o.tehlikeli
                      ? cn("text-destructive", vurgulu ? "bg-destructive/12" : "hover:bg-destructive/12")
                      : cn(vurgulu ? "bg-accent text-accent-foreground" : "hover:bg-accent hover:text-accent-foreground"),
                )}
              >
                <span className="flex size-4 shrink-0 items-center justify-center">
                  {o.secili ? (
                    <Check className="size-3.5 text-primary" />
                  ) : Ikon ? (
                    <Ikon className={cn("size-3.5", !o.tehlikeli && "text-muted-foreground")} />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate">{o.etiket}</span>
                {o.kisayol && <span className="shrink-0 pl-3 text-[10px] text-muted-foreground">{o.kisayol}</span>}
              </button>
            );
          })}
        </div>
      )}
    </>,
    document.body,
  );
}
