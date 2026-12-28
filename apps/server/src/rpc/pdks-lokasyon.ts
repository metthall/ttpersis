/**
 * PDKS içe aktarmada lokasyon çözümleme (saf işlevler) — packages/db/src/puantaj.ts ile AYNI kurallar:
 * ortak katalog (firmalar arası, ilk kayıt kazanır) → kod; "Lokasyon İsmiyle Eşleştirerek Al" açıksa harici ad → ortak lokasyon.
 * Sunucuya yalnız kullanıcının erişebildiği firmaların lokasyonları verilir. Fark çıkarsa esitlik testi (pdks-esitlik.pg.test.ts) kırılır.
 */
import { sade } from "@bordro/db/ice-alanlar";
import type { PdksEslesmeyenLokasyon, PdksKayit } from "@bordro/db/tipler";

export interface LokTemel { id: number; firma_id: number; kod: string; ad: string }
export interface CozulmusLokasyon {
  lokasyonId: number | null; lokasyonKod: string | null; lokasyonAd: string | null; eslesmeyenKod: string | null; eslesmeyenKaynak?: "KOD" | "AD";
}
export const kodAnahtari = (s: string): string => s.trim().toLocaleUpperCase("tr-TR");

/** Bir lokasyonun harici adları: aynı yere birden çok yazılış ";" ile ayrılır ("GAZİANTEP; PİYASA"). */
export const hariciAdlar = (metin: string): string[] => metin.split(";").map((x) => x.trim()).filter(Boolean);

/** `kodAnahtari(kod)` → lokasyon; aynı kodun ilk (en küçük id) kaydı kazanır. */
export function kodHaritasi(liste: LokTemel[]): Map<string, LokTemel> {
  const h = new Map<string, LokTemel>();
  for (const l of liste) { const k = kodAnahtari(l.kod); if (k && !h.has(k)) h.set(k, l); }
  return h;
}

/** Benzersiz ortak lokasyon adı → lokasyon (aynı ad iki farklı lokasyonda varsa null = belirsiz). */
export function adHaritasi(harita: Map<string, LokTemel>): Map<string, LokTemel | null> {
  const h = new Map<string, LokTemel | null>();
  for (const l of harita.values()) {
    const a = sade(l.ad);
    if (!a) continue;
    const m = h.get(a);
    if (m === undefined) h.set(a, l);
    else if (m !== null && m.id !== l.id) h.set(a, null);
  }
  return h;
}

export function lokasyonCoz(harita: Map<string, LokTemel>, k: PdksKayit, harici: Map<string, LokTemel> | null = null, adH: Map<string, LokTemel | null> | null = null): CozulmusLokasyon {
  const hamKod = k.lokasyonKod?.trim() || null;
  const hamAd = k.lokasyon?.trim() || null;
  const bul = (l: LokTemel): CozulmusLokasyon => ({ lokasyonId: l.id, lokasyonKod: l.kod, lokasyonAd: l.ad, eslesmeyenKod: null });
  if (harici) {
    if (hamAd) { const es = harici.get(sade(hamAd)); if (es) return bul(es); }
    if (hamKod) { const es = harita.get(kodAnahtari(hamKod)); if (es) return bul(es); }
    if (hamAd) {
      const tam = harita.get(kodAnahtari(hamAd));
      if (tam) return bul(tam);
      if (adH) { const adEs = adH.get(sade(hamAd)); if (adEs) return bul(adEs); }
      return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: hamAd, eslesmeyenKod: hamAd, eslesmeyenKaynak: "AD" };
    }
    if (hamKod) return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: null, eslesmeyenKod: hamKod, eslesmeyenKaynak: "KOD" };
    return { lokasyonId: null, lokasyonKod: null, lokasyonAd: null, eslesmeyenKod: null };
  }
  if (hamKod) {
    const b = harita.get(kodAnahtari(hamKod));
    if (b) return bul(b);
    return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: hamAd, eslesmeyenKod: hamKod, eslesmeyenKaynak: "KOD" };
  }
  if (hamAd) {
    const tam = harita.get(kodAnahtari(hamAd));
    if (tam) return bul(tam);
    const ilk = hamAd.split(/\s+/)[0] ?? "";
    if (ilk && ilk !== hamAd) { const onek = harita.get(kodAnahtari(ilk)); if (onek) return bul(onek); }
  }
  return { lokasyonId: null, lokasyonKod: null, lokasyonAd: hamAd, eslesmeyenKod: null };
}

export function eslesmeyenTopla(kayitlar: PdksKayit[], harita: Map<string, LokTemel>, harici: Map<string, LokTemel> | null, adH: Map<string, LokTemel | null> | null): PdksEslesmeyenLokasyon[] {
  const map = new Map<string, { kod: string; ad: string | null; gun: number; kisiler: Set<string>; kaynak: "KOD" | "AD" }>();
  for (const k of kayitlar) {
    const c = lokasyonCoz(harita, k, harici, adH);
    if (!c.eslesmeyenKod) continue;
    const kaynak = c.eslesmeyenKaynak ?? "KOD";
    const key = `${kaynak}|${kaynak === "AD" ? sade(c.eslesmeyenKod) : kodAnahtari(c.eslesmeyenKod)}`;
    const e = map.get(key) ?? { kod: c.eslesmeyenKod, ad: c.lokasyonAd, gun: 0, kisiler: new Set<string>(), kaynak };
    e.gun++;
    if (!e.ad && c.lokasyonAd) e.ad = c.lokasyonAd;
    e.kisiler.add(k.sicil);
    map.set(key, e);
  }
  return [...map.values()].map((e) => ({ kod: e.kod, ad: e.ad, gun: e.gun, kisi: e.kisiler.size, kaynak: e.kaynak }))
    .sort((a, b) => b.gun - a.gun || a.kod.localeCompare(b.kod, "tr"));
}
