/** Tuş yığını: klavye olayını en üstteki pencere ya da ekran alır. Kabuk (TuiKabuk.tsx) tek dinleyicidir. */
import { useEffect, useRef } from "react";

export interface Tus { key: string; ctrl: boolean; shift: boolean }
/** Tuş kullanıldıysa true (tarayıcının kendi davranışı engellenir). */
export type TusIsleyici = (t: Tus) => boolean;
interface Kayit { isle: { current: TusIsleyici }; pencere: boolean }

const yigin: Kayit[] = [];
export const enUst = (): Kayit | undefined => yigin[yigin.length - 1];
export const pencereVar = (): boolean => yigin.some((k) => k.pencere);

export function useTus(isle: TusIsleyici, pencere = false): void {
  const ref = useRef(isle);
  useEffect(() => { ref.current = isle; });
  useEffect(() => {
    const k: Kayit = { isle: ref, pencere };
    yigin.push(k);
    return () => { yigin.splice(yigin.indexOf(k), 1); };
  }, [pencere]);
}

/** Tek karakterlik yazı tuşu mu (Ctrl'siz; AltGr harfleri dahil). */
export const yaziTusu = (t: Tus): boolean => t.key.length === 1 && !t.ctrl;

/** Liste imleci: ok, sayfa, baş/son. Hareket tuşu değilse null. */
export function imlecTusu(t: Tus, imlec: number, adet: number, sayfa: number): number | null {
  const son = Math.max(0, adet - 1);
  switch (t.key) {
    case "ArrowUp": return Math.max(0, imlec - 1);
    case "ArrowDown": return Math.min(son, imlec + 1);
    case "PageUp": return Math.max(0, imlec - sayfa);
    case "PageDown": return Math.min(son, imlec + sayfa);
    case "Home": return 0;
    case "End": return son;
    default: return null;
  }
}
/** İmleç görünür kalacak biçimde ilk satır. */
export const kaydir = (ilk: number, imlec: number, sayfa: number, adet: number): number =>
  Math.max(0, Math.min(Math.max(0, adet - sayfa), imlec < ilk ? imlec : imlec >= ilk + sayfa ? imlec - sayfa + 1 : ilk));
