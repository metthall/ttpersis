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

/** Toplu kapsam işlemlerinde her kaydın izini tek SQL çağrısıyla, aynı arındırmayla yazar. */
export async function denetimYazCoklu(q: Sorgulayici, kayitlar: readonly DenetimKaydi[]): Promise<void> {
  if (!kayitlar.length) return;
  const veriler = kayitlar.map((d) => ({ kullanici: d.kullanici, tablo: d.tablo, kayit_id: d.kayitId ?? 0,
    islem: d.islem ?? "EKLE", olay: d.olay ?? null, eski: d.eski === undefined ? null : arindir(d.eski),
    yeni: d.yeni === undefined ? null : arindir(d.yeni), ip: d.ip ?? null }));
  await q.query(`INSERT INTO denetim_izi(kullanici,tablo,kayit_id,islem,olay,eski,yeni,ip)
    SELECT kullanici,tablo,kayit_id,islem,olay,eski,yeni,ip FROM jsonb_to_recordset($1::jsonb)
    AS x(kullanici text,tablo text,kayit_id bigint,islem text,olay text,eski jsonb,yeni jsonb,ip text)`, [JSON.stringify(veriler)]);
}
