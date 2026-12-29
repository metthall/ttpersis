/**
 * PostgreSQL bağlantı ayarları (koda sabit adres/parola yok).
 * TT_DB_HOST, TT_DB_PORT, TT_DB_NAME, TT_DB_USER, TT_DB_PASSWORD (+ isteğe bağlı TT_DB_POOL_MAX, TT_DB_SSL).
 * Değerler config/server.env ve config/secrets/ altından okunur (envYukle → ayar-dosyasi.mjs); tasarım: docs/sunucu/config.md.
 */
import { existsSync } from "node:fs";
import { ayarOku } from "./ayar-dosyasi.mjs";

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
  const host = al("TT_DB_HOST", "127.0.0.1");
  const portMetni = al("TT_DB_PORT", "5432");
  const database = al("TT_DB_NAME");
  const user = al("TT_DB_USER");
  const password = env.TT_DB_PASSWORD ?? "";
  if (!password) eksik.push("TT_DB_PASSWORD");
  if (eksik.length) throw new YapilandirmaHatasi(`Eksik ayar: ${eksik.join(", ")} (ayarlar config/server.env, parola config/secrets/db-password dosyasında)`);
  const port = Number(portMetni);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new YapilandirmaHatasi("TT_DB_PORT geçersiz");
  if (YASAK_KULLANICI.has(user.toLowerCase())) {
    throw new YapilandirmaHatasi("Uygulama süper kullanıcı (postgres) ile çalışmaz; ayrı uygulama rolü kullanın");
  }
  const max = Number(env.TT_DB_POOL_MAX ?? "10");
  if (!Number.isInteger(max) || max < 1 || max > 200) throw new YapilandirmaHatasi("TT_DB_POOL_MAX geçersiz");
  return { host, port, database, user, password, max, ssl: env.TT_DB_SSL === "1" ? "iste" : "kapali" };
}

/** Parola hiçbir zaman loga girmesin diye güvenli özet. */
export function pgOzet(c: PgYapilandirmasi): string {
  return `${c.user}@${c.host}:${c.port}/${c.database}`;
}

/** Ayar dosyalarını (config/server.env + config/secrets/, yoksa .env.local) ortama yükler; tanımlı ortam değişkenlerini ezmez. Okunan dosyaların adını döndürür. */
export function envYukle(klasor: string = process.cwd()): string[] {
  let kok = klasor;
  if (!existsSync(kok) && /%[0-9A-Fa-f]{2}/.test(kok)) {
    try {
      const cozulen = decodeURIComponent(kok);
      if (existsSync(cozulen)) kok = cozulen;
    } catch { /* geçersiz yüzde kodlaması */ }
  }
  const { degerler, dosyalar } = ayarOku(kok);
  for (const [ad, deger] of Object.entries(degerler)) process.env[ad] ??= deger;
  return dosyalar;
}
