/**
 * Bağlantı havuzu ve işlem yardımcıları.
 * Tür eşlemesi (istemci kodu SQLite'taki biçimle uyumlu kalsın diye):
 *  - BIGINT/INT8 → JS number (kuruş tutarları; 2^53'ü aşarsa hata verir, sessizce bozmaz)
 *  - DATE → "YYYY-MM-DD" metni (Date nesnesi/saat dilimi kayması yok)
 *  - NUMERIC → number (yalnız gün sayısı gibi küçük ondalıklar; PARA için NUMERIC kullanılmaz)
 *  - TIMESTAMPTZ → Date; JSONB → nesne
 */
import pg from "pg";
import type { PgYapilandirmasi } from "./yapilandirma.js";

export type Havuz = pg.Pool;
export type Istemci = pg.PoolClient;
export type Sorgulayici = Pick<pg.Pool, "query">;

const INT8 = 20;
const DATE = 1082;
const NUMERIC = 1700;

const tipler: pg.CustomTypesConfig = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === INT8) {
      return (v: string) => {
        const n = Number(v);
        if (!Number.isSafeInteger(n)) throw new RangeError(`BIGINT değeri JS tam sayı sınırını aşıyor: ${v}`);
        return n;
      };
    }
    if (oid === DATE) return (v: string) => v;
    if (oid === NUMERIC) return (v: string) => Number(v);
    return pg.types.getTypeParser(oid, format as "text");
  },
};

/** `sema`: yalnız testler için, her test dosyası kendi PostgreSQL şemasında çalışır. */
export function havuzOlustur(c: PgYapilandirmasi, secenek: { sema?: string } = {}): Havuz {
  const havuz = new pg.Pool({
    host: c.host,
    port: c.port,
    database: c.database,
    user: c.user,
    password: c.password,
    max: c.max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "hrstudio-sunucu",
    ssl: c.ssl === "iste" ? { rejectUnauthorized: true } : false,
    types: tipler,
    ...(secenek.sema ? { options: `-c search_path=${secenek.sema}` } : {}),
  });
  // Boştaki bağlantıdaki hata süreci düşürmesin; bir sonraki sorguda görünür.
  havuz.on("error", () => {});
  return havuz;
}

/** fn'i tek işlemde çalıştırır; hata olursa ROLLBACK. */
export async function islem<T>(havuz: Havuz, fn: (c: Istemci) => Promise<T>): Promise<T> {
  const c = await havuz.connect();
  try {
    await c.query("BEGIN");
    const sonuc = await fn(c);
    await c.query("COMMIT");
    return sonuc;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Sağlık ucu için: bağlantı + sürüm bilgisi. */
export async function pgDurumu(havuz: Havuz): Promise<{ surum: string; veritabani: string }> {
  const r = await havuz.query<{ surum: string; veritabani: string }>(
    "SELECT current_setting('server_version') AS surum, current_database() AS veritabani",
  );
  return r.rows[0]!;
}
