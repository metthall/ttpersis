/** Tek satır JSON log. Parola/belirteç alanları basılmaz. */
const GIZLI = /parola|password|sifre|token|belirtec|secret|authorization|cookie/i;

export type Log = (seviye: "bilgi" | "uyari" | "hata", ileti: string, alanlar?: Record<string, unknown>) => void;

function temizle(v: unknown, derinlik = 0): unknown {
  if (derinlik > 3 || v === null || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, GIZLI.test(k) ? "***" : temizle(x, derinlik + 1)]));
}

export const konsolLog: Log = (seviye, ileti, alanlar = {}) => {
  const satir = JSON.stringify({ zaman: new Date().toISOString(), seviye, ileti, ...(temizle(alanlar) as object) });
  (seviye === "hata" ? console.error : console.log)(satir);
};

export const sessizLog: Log = () => {};
