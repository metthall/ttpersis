/**
 * Persis AI ayrı penceresi ile ana TT Persis penceresi arasındaki köprü.
 * Aynı origin üzerinde BroadcastChannel kullanır; açılan pencere referansını tutarak ikinci tıkta öne getirir.
 */
import { toast } from "sonner";
import type { HazirSorgu } from "../calisma";

export const PERSIS_AI_YOLU = "/persis-ai";
export const PERSIS_AI_PENCERE = "ttpersis-ai";
export const KOPRU_KANALI = "ttpersis-ai-kopru";

export interface AnaDurum {
  firmaId: number | null;
  aktif: string;
  ekran: object | null;
}

export type PersisAiMesaj =
  | { tur: "ana:git"; modulId: string }
  | { tur: "ana:veriModeliAc"; sorgu: HazirSorgu }
  | { tur: "ana:durumIstek" }
  | ({ tur: "ana:durum" } & AnaDurum)
  | { tur: "ai:ekran"; ekran: string };

export const persisAiPenceresiMi = (): boolean =>
  typeof window !== "undefined" && (window.location.pathname === PERSIS_AI_YOLU || window.location.pathname === `${PERSIS_AI_YOLU}/`);

let pencere: Window | null = null;

function kanalAc(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(KOPRU_KANALI);
  } catch {
    return null;
  }
}

function gecerliMesaj(v: unknown): PersisAiMesaj | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  switch (o.tur) {
    case "ana:git":
      return typeof o.modulId === "string" && o.modulId.length > 0 && o.modulId.length <= 60 ? { tur: "ana:git", modulId: o.modulId } : null;
    case "ana:veriModeliAc": {
      const s = o.sorgu;
      if (!s || typeof s !== "object") return null;
      const so = s as Record<string, unknown>;
      if (typeof so.baslik !== "string") return null;
      if (so.firmaId !== null && (typeof so.firmaId !== "number" || !Number.isFinite(so.firmaId))) return null;
      if (!so.sorgu || typeof so.sorgu !== "object") return null;
      if (typeof so.gorunum !== "string") return null;
      return { tur: "ana:veriModeliAc", sorgu: s as HazirSorgu };
    }
    case "ana:durumIstek":
      return { tur: "ana:durumIstek" };
    case "ana:durum": {
      if (typeof o.aktif !== "string" || o.aktif.length > 60) return null;
      if (o.firmaId !== null && (typeof o.firmaId !== "number" || !Number.isFinite(o.firmaId))) return null;
      if (o.ekran !== null && typeof o.ekran !== "object") return null;
      return { tur: "ana:durum", aktif: o.aktif, firmaId: o.firmaId as number | null, ekran: o.ekran as object | null };
    }
    case "ai:ekran":
      return typeof o.ekran === "string" && o.ekran.length > 0 && o.ekran.length <= 60 ? { tur: "ai:ekran", ekran: o.ekran } : null;
    default:
      return null;
  }
}

export function kopruGonder(mesaj: PersisAiMesaj): void {
  const k = kanalAc();
  if (!k) return;
  try {
    k.postMessage(mesaj);
  } finally {
    k.close();
  }
}

export function kopruDinle(fn: (m: PersisAiMesaj) => void): () => void {
  const k = kanalAc();
  if (!k) return () => undefined;
  const al = (e: MessageEvent) => {
    const m = gecerliMesaj(e.data);
    if (m) fn(m);
  };
  k.addEventListener("message", al);
  return () => {
    k.removeEventListener("message", al);
    k.close();
  };
}

/** Açık ana TT Persis penceresinden taze ekran/firma durumu ister (kısa zaman aşımıyla). Yeniden açılan sekmede de çalışır. */
export function anaDurumTazele(zamanAsimiMs = 180): Promise<AnaDurum | null> {
  return new Promise((coz) => {
    let bitti = false;
    const temizle = kopruDinle((m) => {
      if (m.tur !== "ana:durum" || bitti) return;
      bitti = true;
      clearTimeout(sayac);
      temizle();
      coz({ firmaId: m.firmaId, aktif: m.aktif, ekran: m.ekran });
    });
    const sayac = setTimeout(() => {
      if (bitti) return;
      bitti = true;
      temizle();
      coz(null);
    }, zamanAsimiMs);
    kopruGonder({ tur: "ana:durumIstek" });
  });
}

export function persisAiAc(secenek?: { ekran?: string }): boolean {
  try {
    if (pencere && !pencere.closed) {
      pencere.focus();
      if (secenek?.ekran) kopruGonder({ tur: "ai:ekran", ekran: secenek.ekran });
      return true;
    }
  } catch {
    pencere = null;
  }
  const url = secenek?.ekran ? `${PERSIS_AI_YOLU}?ekran=${encodeURIComponent(secenek.ekran)}` : PERSIS_AI_YOLU;
  const w = window.open(url, PERSIS_AI_PENCERE, "popup=yes,width=1320,height=860,resizable=yes,scrollbars=yes");
  if (!w) {
    toast.warning("Tarayıcı açılır pencereyi engelledi. Adres çubuğundan izin verip tekrar deneyin.");
    return false;
  }
  pencere = w;
  try {
    w.focus();
  } catch {
    /* bazı tarayıcılarda odak engellenebilir */
  }
  return true;
}

export function anaPencereAcikMi(): boolean {
  try {
    return Boolean(window.opener && !window.opener.closed);
  } catch {
    return false;
  }
}

export function anaPencereyiOneGetir(): boolean {
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.focus();
      return true;
    }
  } catch {
    /* erişim yoksa sessiz geç */
  }
  return false;
}
