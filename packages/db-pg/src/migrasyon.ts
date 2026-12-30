/**
 * Şema yalnız migration betikleriyle kurulur: `packages/db-pg/migrations/NNNN_ad.sql`.
 * Kurallar: yayınlanmış migration DEĞİŞTİRİLMEZ (sağlama toplamı denetlenir), yenisi eklenir;
 * her dosya tek işlemde uygulanır; aynı anda iki süreç migration çalıştıramaz (advisory lock).
 * NOT: SQLite tarafındaki 1–44 numaralı migration'lar bu serideki 0001+ dosyalarla BİREBİR numaralanmaz;
 * eşleme `migrations/ESLEME.md` içinde tutulur.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Havuz, Sorgulayici } from "./havuz.js";

export interface MigrasyonDosyasi {
  surum: number;
  ad: string;
  sql: string;
  saglama: string;
}

export const MIGRASYON_KLASORU = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const KILIT_ANAHTARI = 7_265_001; // keyfi, uygulamaya özgü

export function migrasyonDosyalari(klasor: string = MIGRASYON_KLASORU): MigrasyonDosyasi[] {
  const liste = readdirSync(klasor)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .map((f) => {
      // CRLF/LF farkı (Windows autocrlf) sağlama toplamını bozmasın
      const sql = readFileSync(join(klasor, f), "utf8").replace(/\r\n/g, "\n");
      return {
        surum: Number(f.slice(0, 4)),
        ad: f.slice(5, -4),
        sql,
        saglama: createHash("sha256").update(sql).digest("hex"),
      };
    });
  const gorulen = new Set<number>();
  for (const m of liste) {
    if (gorulen.has(m.surum)) throw new Error(`Yinelenen migration numarası: ${m.surum}`);
    gorulen.add(m.surum);
  }
  return liste;
}

export interface UygulananMigrasyon {
  surum: number;
  ad: string;
  saglama: string;
}

export async function uygulananlar(havuz: Sorgulayici): Promise<UygulananMigrasyon[]> {
  const var_ = await havuz.query("SELECT to_regclass('sema_surumu') IS NOT NULL AS var");
  if (!var_.rows[0].var) return [];
  const r = await havuz.query<UygulananMigrasyon>("SELECT surum, ad, saglama FROM sema_surumu ORDER BY surum");
  return r.rows;
}

/** Bekleyen migration'ları sırayla uygular; uygulananların numaralarını döndürür. */
export async function migrasyonUygula(havuz: Havuz, klasor: string = MIGRASYON_KLASORU): Promise<number[]> {
  const dosyalar = migrasyonDosyalari(klasor);
  const c = await havuz.connect();
  const yeni: number[] = [];
  try {
    await c.query("SELECT pg_advisory_lock($1)", [KILIT_ANAHTARI]);
    await c.query(`CREATE TABLE IF NOT EXISTS sema_surumu (
      surum INTEGER PRIMARY KEY, ad TEXT NOT NULL, saglama TEXT NOT NULL,
      uygulama TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const mevcut = new Map(
      (await c.query<UygulananMigrasyon>("SELECT surum, ad, saglama FROM sema_surumu")).rows.map((x) => [x.surum, x]),
    );
    for (const m of dosyalar) {
      const kayit = mevcut.get(m.surum);
      if (kayit) {
        if (kayit.saglama !== m.saglama) {
          throw new Error(`Migration ${m.surum} (${m.ad}) uygulandıktan sonra değiştirilmiş; yeni bir migration ekleyin`);
        }
        continue;
      }
      try {
        await c.query("BEGIN");
        await c.query(m.sql);
        await c.query("INSERT INTO sema_surumu (surum, ad, saglama) VALUES ($1, $2, $3)", [m.surum, m.ad, m.saglama]);
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw new Error(`Migration ${m.surum} (${m.ad}) başarısız: ${(e as Error).message}`);
      }
      yeni.push(m.surum);
    }
    return yeni;
  } finally {
    await c.query("SELECT pg_advisory_unlock($1)", [KILIT_ANAHTARI]).catch(() => {});
    c.release();
  }
}
