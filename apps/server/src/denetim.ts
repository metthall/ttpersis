/** Denetim izi (yalnız ekleme). Parola özeti ve belirteçler hiçbir zaman yazılmaz. */
import type { Sorgulayici } from "@bordro/db-pg";

const GIZLI = new Set(["parola_ozeti", "parola", "belirtec", "belirtec_ozeti", "csrf"]);

export function arindir<T>(v: T): T {
  if (v === null || typeof v !== "object" || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map(arindir) as T;
  return Object.fromEntries(Object.entries(v as object).filter(([k]) => !GIZLI.has(k)).map(([k, x]) => [k, arindir(x)])) as T;
}

export interface DenetimKaydi {
  kullanici: string;
  tablo: string;
  kayitId?: number;
  islem?: "EKLE" | "GÜNCELLE" | "SİL";
  olay?: string;
  eski?: unknown;
  yeni?: unknown;
  ip?: string | null;
}

export async function denetimYaz(q: Sorgulayici, d: DenetimKaydi): Promise<void> {
  await q.query(
    `INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, olay, eski, yeni, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [d.kullanici, d.tablo, d.kayitId ?? 0, d.islem ?? "EKLE", d.olay ?? null,
      d.eski === undefined ? null : JSON.stringify(arindir(d.eski)), d.yeni === undefined ? null : JSON.stringify(arindir(d.yeni)), d.ip ?? null],
  );
}
