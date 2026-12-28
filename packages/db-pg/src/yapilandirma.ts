/**
 * PostgreSQL bağlantı ayarları — yalnız ortam değişkenlerinden (koda sabit adres/parola yok).
 * TT_PG_HOST, TT_PG_PORT, TT_PG_DATABASE, TT_PG_USER, TT_PG_PASSWORD (+ isteğe bağlı TT_PG_POOL_MAX, TT_PG_SSL).
 * Yerel geliştirmede değerler git'e girmeyen `.env.local` dosyasından okunur (envYukle).
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";

export interface PgYapilandirmasi {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  /** Havuzdaki en çok bağlantı. */
  max: number;
  /** "kapali" (yerel), "iste" (TLS, sertifika doğrulamalı) */
  ssl: "kapali" | "iste";
}

export class YapilandirmaHatasi extends Error {}

/** Süper kullanıcı hesabıyla uygulamanın çalışmasını engeller. */
const YASAK_KULLANICI = new Set(["postgres"]);

export function pgYapilandirmasi(env: NodeJS.ProcessEnv = process.env): PgYapilandirmasi {
  const eksik: string[] = [];
  const al = (ad: string, varsayilan?: string): string => {
    const d = env[ad]?.trim();
    if (d) return d;
    if (varsayilan !== undefined) return varsayilan;
    eksik.push(ad);
    return "";
  };
  const host = al("TT_PG_HOST", "127.0.0.1");
  const portMetni = al("TT_PG_PORT", "5432");
  const database = al("TT_PG_DATABASE");
  const user = al("TT_PG_USER");
  const password = env.TT_PG_PASSWORD ?? "";
  if (!password) eksik.push("TT_PG_PASSWORD");
  if (eksik.length) throw new YapilandirmaHatasi(`Eksik ortam değişkeni: ${eksik.join(", ")}`);
  const port = Number(portMetni);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new YapilandirmaHatasi("TT_PG_PORT geçersiz");
  if (YASAK_KULLANICI.has(user.toLowerCase())) {
    throw new YapilandirmaHatasi("Uygulama süper kullanıcı (postgres) ile çalışmaz; ayrı uygulama rolü kullanın");
  }
  const max = Number(env.TT_PG_POOL_MAX ?? "10");
  if (!Number.isInteger(max) || max < 1 || max > 200) throw new YapilandirmaHatasi("TT_PG_POOL_MAX geçersiz");
  return { host, port, database, user, password, max, ssl: env.TT_PG_SSL === "1" ? "iste" : "kapali" };
}

/** Parola hiçbir zaman loga girmesin diye güvenli özet. */
export function pgOzet(c: PgYapilandirmasi): string {
  return `${c.user}@${c.host}:${c.port}/${c.database}`;
}

/** Kök klasördeki `.env.local` / `.env` dosyasını (varsa) okur; zaten tanımlı ortam değişkenlerini ezmez. */
export function envYukle(klasor: string = process.cwd()): string[] {
  if (process.env.TT_IZOLE_DENEME === "1") return [];
  let kok = klasor;
  if (!existsSync(kok) && /%[0-9A-Fa-f]{2}/.test(kok)) {
    try {
      const cozulen = decodeURIComponent(kok);
      if (existsSync(cozulen)) kok = cozulen;
    } catch { /* geçersiz yüzde kodlaması */ }
  }
  const yuklenen: string[] = [];
  for (const ad of [".env.local", ".env"]) {
    const yol = resolve(kok, ad);
    if (existsSync(yol)) {
      process.loadEnvFile(yol);
      yuklenen.push(ad);
    }
  }
  return yuklenen;
}
