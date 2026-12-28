/**
 * Kaydettikten sonra ekranların kendiliğinden yenilenmesi (ortak yol; ekranlar birbirini tanımaz).
 *  - Sunucuya giden her başarılı yazma tek yerden (`web/api-istemci.ts`) `veriDegisti(kanal)` ile duyurulur.
 *  - Veri okuyan ekran `useVeriTazele(yukle)` der: yazmadan sonra `yukle` sessizce yeniden çalışır (sayfa, seçim ve kaydırma yerinde kalır).
 *  - Aynı tarayıcıdaki öteki sekmeler (yönetim sayfası dahil) BroadcastChannel ile haber alır; pencereye 1 dakikadan uzun aradan sonra dönülünce de
 *    tazelenir (başka kullanıcının değişikliği). Kanala veri yazılmaz, yalnız "değişti" denir.
 * Yarım kalan iş korunur: açık pencere (dialog) ya da düzenlenen hücre varken yenileme bekler, kapanınca yapılır. Bu, form açıkken arka planda
 * kayıt sürümünün ilerleyip başkasının değişikliğinin ezilmesini de önler. Form dolduran yükleyicilere bu kanca BAĞLANMAZ.
 */
import { useEffect, useRef } from "react";

export interface VeriDegisikligi { yerel: ReadonlySet<string>; uzak: boolean }
type Dinleyici = (d: VeriDegisikligi) => void;

const TOPLAMA_MS = 250;            // art arda yazmalar tek yenileme olsun
const BEKLEME_MS = 300;            // pencere/hücre kapandı mı denetimi
const ARA_MS = 60_000;             // pencereden bu kadar uzak kalınınca dönüşte tazele
const dinleyiciler = new Set<Dinleyici>();
let yerel = new Set<string>();
let uzak = false;
let zaman: ReturnType<typeof setTimeout> | null = null;
let yayin: BroadcastChannel | null = null;

function planla(): void {
  if (zaman) clearTimeout(zaman);
  zaman = setTimeout(() => {
    const d: VeriDegisikligi = { yerel, uzak };
    yerel = new Set(); uzak = false; zaman = null;
    for (const f of [...dinleyiciler]) f(d);
  }, TOPLAMA_MS);
}
export function veriDegisti(kanal: string): void {
  yerel.add(kanal);
  try { yayin?.postMessage("degisti"); } catch { /* sekmeler arası haber yok */ }
  planla();
}
export function veriUzaktanDegisti(): void { uzak = true; planla(); }
export function veriDinle(f: Dinleyici): () => void { dinleyiciler.add(f); return () => { dinleyiciler.delete(f); }; }

/** Web girişinde bir kez çağrılır: öteki sekmeler + pencereye dönüş. */
export function tazelemeBaslat(): void {
  if (yayin || typeof window === "undefined") return;
  try { yayin = new BroadcastChannel("hrstudio-veri"); yayin.addEventListener("message", veriUzaktanDegisti); } catch { yayin = null; }
  let ayrilma: number | null = null;
  const ayrildi = () => { ayrilma ??= Date.now(); };
  const dondu = () => { if (ayrilma !== null && Date.now() - ayrilma > ARA_MS) veriUzaktanDegisti(); ayrilma = null; };
  window.addEventListener("blur", ayrildi);
  window.addEventListener("focus", dondu);
  document.addEventListener("visibilitychange", () => { if (document.hidden) ayrildi(); else dondu(); });
}

const hucreDuzenleniyor = (): boolean => {
  const e = document.activeElement;
  return !!e && e.matches("td input:not([type=checkbox]):not([type=radio]), td textarea, td select, .ag-cell-inline-editing, .ag-cell-inline-editing *, .ag-popup-editor *");
};
const pencereAcik = (): boolean => !!document.querySelector("[role=dialog], [role=alertdialog]");

export interface TazeleSecenek {
  /** Yalnız bunlar yazıldıysa yenilenmez (ekran sonucu zaten kendisi işliyor). */
  haric?: readonly string[];
  /** false: yalnız bu sekmedeki yazmadan sonra (kaydedilmemiş işaretleme tutan ekranlar). */
  uzak?: boolean;
  /** Pencere içindeki liste: pencere açıkken de yenilenir, ama yalnız bu sekmedeki yazmadan sonra. */
  pencerede?: boolean;
}
/** Bu değişiklik, bu seçeneklerle yenileme gerektirir mi? */
export function tazelenmeli(d: VeriDegisikligi, { haric, uzak: uzaktan = true, pencerede }: TazeleSecenek = {}): boolean {
  if (d.uzak && uzaktan && !pencerede) return true;
  return [...d.yerel].some((k) => !haric?.includes(k));
}

export function useVeriTazele(yukle: () => unknown, secenek: TazeleSecenek = {}): void {
  const son = useRef({ yukle, secenek });
  useEffect(() => { son.current = { yukle, secenek }; });
  useEffect(() => {
    let bekleyen: ReturnType<typeof setTimeout> | null = null;
    const dene = () => {
      bekleyen = null;
      if (hucreDuzenleniyor() || (!son.current.secenek.pencerede && pencereAcik())) { bekleyen = setTimeout(dene, BEKLEME_MS); return; }
      // Sessiz: yenilenemezse ekrandaki veri kalır (kullanıcının başlattığı bir iş değil)
      void (async () => { await son.current.yukle(); })().catch(() => undefined);
    };
    const birak = veriDinle((d) => { if (!bekleyen && tazelenmeli(d, son.current.secenek)) dene(); });
    return () => { birak(); if (bekleyen) clearTimeout(bekleyen); };
  }, []);
}
