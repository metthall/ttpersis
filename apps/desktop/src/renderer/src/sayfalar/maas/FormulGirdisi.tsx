/**
 * Formül girdisi (hücre içi ve formül çubuğu): işlev / ad / sayfa otomatik tamamlama, parametre ipucu (etkin bağımsız değişken
 * vurgulu), açıklama + örnek ve canlı sonuç önizlemesi. Metin "=" ile başlıyorsa devreye girer.
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ChangeEvent } from "react";
import { cn } from "@/lib/utils";
import { ISLEVLER, imzaKonumu, islevBul, normAd, type Islev } from "./yardim";

export interface FormulBaglami {
  adlar: Array<{ ad: string; basvuru: string }>;
  sayfalar: Array<{ ad: string; etiket: string }>;
}

interface Oneri { etiket: string; tur: "işlev" | "ad" | "sayfa"; ayrinti: string; ekle: string; islev?: Islev }

export interface FormulGirdisiTutamac { odakla: () => void; el: () => HTMLInputElement | null }

interface Props {
  deger: string;
  onChange: (v: string) => void;
  baglam: FormulBaglami;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  className?: string;
  placeholder?: string;
  /** Formül ise canlı sonuç ya da hata metni (üst bileşen hesaplar). */
  onizleme?: string | null;
  /** İpucu panelini girdinin altı yerine üstünde aç (hücre içi düzenleme için varsayılan üst). */
  ipucuYonu?: "ust" | "alt";
  "aria-label"?: string;
}

const KELIME = /([A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]*)$/;

function oneriler(metin: string, imlec: number, b: FormulBaglami): { liste: Oneri[]; bas: number; son: number } {
  if (!metin.startsWith("=")) return { liste: [], bas: 0, son: 0 };
  const onceki = metin.slice(0, imlec);
  if ((onceki.match(/"/g) ?? []).length % 2 === 1) return { liste: [], bas: 0, son: 0 };
  const m = KELIME.exec(onceki);
  if (!m) return { liste: [], bas: 0, son: 0 };
  const kelime = m[1]!;
  // "A1", "E2" gibi hücre adresleri öneri açmasın
  if (/^[A-Za-z]{1,3}\d+$/.test(kelime)) return { liste: [], bas: 0, son: 0 };
  const bas = imlec - kelime.length;
  const k = normAd(kelime);
  const liste: Oneri[] = [];
  for (const f of ISLEVLER) {
    const t = normAd(f.tr), e = normAd(f.en);
    if (t.startsWith(k) || e.startsWith(k)) liste.push({ etiket: f.tr, tur: "işlev", ayrinti: `${f.grup}${t.startsWith(k) ? "" : ` · ${f.en}`}`, ekle: `${f.tr}(`, islev: f });
  }
  for (const a of b.adlar) if (normAd(a.ad).startsWith(k)) liste.push({ etiket: a.ad, tur: "ad", ayrinti: a.basvuru, ekle: a.ad });
  for (const s of b.sayfalar) if (normAd(s.ad).startsWith(k) || normAd(s.etiket).startsWith(k)) liste.push({ etiket: `${s.ad}!`, tur: "sayfa", ayrinti: `sayfa · ${s.etiket}`, ekle: `${s.ad}!` });
  const tam = liste.findIndex((o) => normAd(o.etiket) === k);
  if (tam === 0 && liste.length === 1 && liste[0]!.tur !== "işlev") return { liste: [], bas, son: imlec };
  return { liste: liste.slice(0, 12), bas, son: imlec };
}

export const FormulGirdisi = forwardRef<FormulGirdisiTutamac, Props>(function FormulGirdisi(p, ref) {
  const el = useRef<HTMLInputElement>(null);
  const [imlec, setImlec] = useState(0);
  const [secili, setSecili] = useState(-1);
  const [kapali, setKapali] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  useImperativeHandle(ref, () => ({ odakla: () => el.current?.focus(), el: () => el.current }));

  const { liste, bas, son } = useMemo(() => oneriler(p.deger, imlec, p.baglam), [p.deger, imlec, p.baglam]);
  const acik = liste.length > 0 && !kapali;
  const imza = useMemo(() => {
    if (!p.deger.startsWith("=")) return null;
    const k = imzaKonumu(p.deger, imlec);
    const f = k ? islevBul(k.ad) : undefined;
    return k && f ? { f, indeks: k.indeks } : null;
  }, [p.deger, imlec]);
  const ipucu = imza ?? (acik && liste[Math.max(0, secili)]?.islev ? { f: liste[Math.max(0, secili)]!.islev!, indeks: -1 } : null);
  const gosterPanel = !!ipucu || (!!p.onizleme && p.deger.startsWith("="));

  useLayoutEffect(() => {
    const r = el.current?.getBoundingClientRect() ?? null;
    if (r && (!rect || r.left !== rect.left || r.top !== rect.top || r.width !== rect.width || r.height !== rect.height)) setRect(r);
  });

  const konumla = () => setImlec(el.current?.selectionStart ?? 0);
  const kabulEt = (o: Oneri) => {
    const yeni = p.deger.slice(0, bas) + o.ekle + p.deger.slice(son);
    p.onChange(yeni);
    setSecili(-1);
    const yeniImlec = bas + o.ekle.length;
    requestAnimationFrame(() => { el.current?.focus(); el.current?.setSelectionRange(yeniImlec, yeniImlec); setImlec(yeniImlec); });
  };

  const tus = (e: KeyboardEvent<HTMLInputElement>) => {
    if (acik) {
      if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); setSecili((s) => (s + 1) % liste.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setSecili((s) => (s <= 0 ? liste.length - 1 : s - 1)); return; }
      if (e.key === "Tab" || (e.key === "Enter" && secili >= 0)) { e.preventDefault(); e.stopPropagation(); kabulEt(liste[Math.max(0, secili)]!); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setKapali(true); return; }
    }
    p.onKeyDown?.(e);
  };

  const yukari = p.ipucuYonu === "alt" ? false : (rect?.top ?? 0) > 150;
  return (
    <>
      <input
        ref={el}
        autoFocus={p.autoFocus}
        value={p.deger}
        spellCheck={false}
        aria-label={p["aria-label"]}
        placeholder={p.placeholder}
        onChange={(e: ChangeEvent<HTMLInputElement>) => { p.onChange(e.target.value); setKapali(false); setSecili(-1); setImlec(e.target.selectionStart ?? e.target.value.length); }}
        onKeyDown={tus}
        onKeyUp={konumla}
        onClick={konumla}
        onSelect={konumla}
        onBlur={p.onBlur}
        className={p.className}
      />
      {rect && (acik || gosterPanel) && (
        <div
          className="pointer-events-none fixed z-[60] flex w-[26rem] max-w-[90vw] flex-col gap-1"
          style={{ left: Math.min(rect.left, window.innerWidth - 420), ...(yukari ? { bottom: window.innerHeight - rect.top + 4, flexDirection: "column-reverse" } : { top: rect.bottom + 4 }) }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {acik && (
            <ul className="pointer-events-auto max-h-60 overflow-auto rounded-md border bg-popover py-1 text-xs shadow-lg" role="listbox">
              {liste.map((o, i) => (
                <li
                  key={`${o.tur}:${o.etiket}`}
                  role="option"
                  aria-selected={i === secili}
                  onMouseDown={(e) => { e.preventDefault(); kabulEt(o); }}
                  onMouseEnter={() => setSecili(i)}
                  className={cn("flex cursor-pointer items-center gap-2 px-2.5 py-1", i === secili ? "bg-accent text-accent-foreground" : "hover:bg-accent/60")}
                >
                  <span className={cn("w-9 shrink-0 rounded-sm px-1 text-center text-[10px] leading-4", o.tur === "işlev" ? "bg-[var(--ed-accent-subtle)] text-primary" : o.tur === "ad" ? "bg-info/15 text-info" : "bg-secondary text-muted-foreground")}>{o.tur === "işlev" ? "fx" : o.tur === "ad" ? "ad" : "sf"}</span>
                  <span className="font-medium">{o.etiket}</span>
                  <span className="ml-auto truncate text-[11px] text-muted-foreground">{o.ayrinti}</span>
                </li>
              ))}
            </ul>
          )}
          {gosterPanel && (
            <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-lg">
              {ipucu && (
                <div>
                  <div className="font-mono">
                    {ipucu.f.tr}(
                    {ipucu.f.parametreler.map((q, i) => {
                      const tekrar = ipucu.f.parametreler.indexOf("...");
                      const aktif = ipucu.indeks === i || (tekrar > 0 && ipucu.indeks >= tekrar && i === tekrar - 1) || (q === "..." && tekrar > 0 && ipucu.indeks >= tekrar);
                      return <span key={i}>{i > 0 && "; "}<span className={cn(aktif && "rounded-sm bg-[var(--ed-accent-subtle)] px-0.5 font-semibold text-primary")}>{q}</span></span>;
                    })}
                    )
                  </div>
                  <div className="mt-0.5 text-muted-foreground">{ipucu.f.aciklama}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">Örnek: {ipucu.f.ornek}</div>
                </div>
              )}
              {p.onizleme && p.deger.startsWith("=") && (
                <div className={cn("font-mono", ipucu && "mt-1 border-t border-dotted pt-1", p.onizleme.startsWith("#") && "text-destructive")}>
                  {p.onizleme.startsWith("#") ? p.onizleme : `= ${p.onizleme}`}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
});
