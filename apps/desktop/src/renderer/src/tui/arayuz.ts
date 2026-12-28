/** Arayüz seçimi: klasik (menü + üst çubuk) ya da terminal (metin ekranı). Bu bilgisayara özel, varsayılan klasik. */
import { useSyncExternalStore } from "react";
import { temaDegistir } from "@/lib/tema";

export type Arayuz = "klasik" | "terminal";
const ANAHTAR = "bordro.arayuz";
const TEMA_ANAHTAR = "bordro.arayuz.temaSecildi";
const VIM_ANAHTAR = "bordro.terminal.vim";

const oku = (a: string): string | null => { try { return localStorage.getItem(a); } catch { return null; } };
const yaz = (a: string, d: string): void => { try { localStorage.setItem(a, d); } catch { /* yalnız bu oturumda geçerli */ } };

const dinleyiciler = new Set<() => void>();
const dinle = (d: () => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };
const duyur = () => dinleyiciler.forEach((d) => d());

// "vim": ilk sürümde bu arayüzün kayıtlı adıydı
let arayuz: Arayuz = ["terminal", "vim"].includes(oku(ANAHTAR) ?? "") ? "terminal" : "klasik";
let vim = oku(VIM_ANAHTAR) === "1";

export function arayuzDegistir(a: Arayuz): void {
  // İlk geçişte koyu Tokyo Night teması seçilir; sonra kullanıcının temasına dokunulmaz
  if (a === "terminal" && !oku(TEMA_ANAHTAR)) { yaz(TEMA_ANAHTAR, "1"); temaDegistir({ paket: "tokyo" }); }
  arayuz = a;
  yaz(ANAHTAR, a);
  duyur();
}
export const useArayuz = (): Arayuz => useSyncExternalStore(dinle, () => arayuz);

/** Vim tuşları (hjkl, g/Space + harf, :) isteğe bağlıdır; varsayılan kapalı. */
export function vimDegistir(acik: boolean): void { vim = acik; yaz(VIM_ANAHTAR, acik ? "1" : "0"); duyur(); }
export const useVim = (): boolean => useSyncExternalStore(dinle, () => vim);
