/** Metin ızgarası ölçüsü: bir öğeye kaç karakter ve kaç satır sığar. */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useGorunum } from "./gorunum";

export const SATIR = 20;
export function useOlcu(): [RefObject<HTMLDivElement | null>, { en: number; boy: number }] {
  const { yazi } = useGorunum();
  const ref = useRef<HTMLDivElement>(null);
  const [o, setO] = useState({ en: 80, boy: 20 });
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e) return;
    const olc = () => {
      const p = document.createElement("span");
      p.textContent = "0".repeat(100);
      p.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
      e.appendChild(p);
      const h = p.getBoundingClientRect().width / 100 || 8;
      p.remove();
      setO({ en: Math.floor(e.clientWidth / h), boy: Math.max(1, Math.floor(e.clientHeight / SATIR)) });
    };
    olc();
    const g = new ResizeObserver(olc);
    g.observe(e);
    // Yazı tipi seçilince dosyası sonradan iner; karakter genişliği o zaman yeniden ölçülür
    const sonra = () => void document.fonts.ready.then(olc);
    sonra();
    document.fonts.addEventListener("loadingdone", olc);
    return () => { g.disconnect(); document.fonts.removeEventListener("loadingdone", olc); };
  }, [yazi]);
  return [ref, o];
}
