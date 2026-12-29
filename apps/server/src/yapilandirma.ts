/**
 * Sunucu ayarları (koda sabit adres/parola yok). Kaynak: config/server.env + config/secrets/ (docs/sunucu/config.md).
 *   TT_ENV   production | development | test (boş olabilir); production'da TT_DEV_HTTP reddedilir
 *   TT_HOST   dinlenecek adres (varsayılan 127.0.0.1)
 *   TT_PORT   varsayılan 8443
 *   TT_TLS_CERT / TT_TLS_KEY   PEM dosya yolları → HTTPS
 *   TT_DEV_HTTP=1    YALNIZ geliştirme: TLS'siz HTTP; yalnız loopback adresinde (127.0.0.1, ::1, localhost) kabul edilir
 *   TT_AUTO_MIGRATE=1   başlangıçta bekleyen migration'ları uygula (aksi halde şema geride ise sunucu başlamaz)
 * Gerçek veriyle düz HTTP asla: loopback dışına HTTP açmak mümkün değildir.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { pgYapilandirmasi, type PgYapilandirmasi } from "@bordro/db-pg";
import { saatleriCoz } from "./yedek-plan.js";

export class SunucuYapilandirmaHatasi extends Error {}

export interface SunucuYapilandirmasi {
  host: string;
  port: number;
  tls: { cert: Buffer; key: Buffer } | null;
  otoMigrasyon: boolean;
  /** İstemcinin en düşük kabul edilen sürümü (TT_MIN_CLIENT, ör. 0.1.0); boşsa denetlenmez. */
  minIstemci: string | null;
}

const ORTAMLAR = ["production", "development", "test"];
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function sunucuYapilandirmasi(env: NodeJS.ProcessEnv = process.env): SunucuYapilandirmasi {
  const host = env.TT_HOST?.trim() || "127.0.0.1";
  const port = Number(env.TT_PORT?.trim() || "8443");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SunucuYapilandirmaHatasi("TT_PORT geçersiz");

  const ortamAdi = env.TT_ENV?.trim();
  if (ortamAdi && !ORTAMLAR.includes(ortamAdi)) throw new SunucuYapilandirmaHatasi(`TT_ENV geçersiz: ${ortamAdi} (${ORTAMLAR.join(" / ")})`);
  if (ortamAdi === "production" && env.TT_DEV_HTTP === "1") throw new SunucuYapilandirmaHatasi("TT_ENV=production iken TT_DEV_HTTP=1 kullanılamaz; HTTPS sertifikası verin");

  const certYol = env.TT_TLS_CERT?.trim();
  const keyYol = env.TT_TLS_KEY?.trim();
  if (Boolean(certYol) !== Boolean(keyYol)) throw new SunucuYapilandirmaHatasi("TT_TLS_CERT ve TT_TLS_KEY birlikte verilmeli");

  let tls: SunucuYapilandirmasi["tls"] = null;
  if (certYol && keyYol) {
    try {
      tls = { cert: readFileSync(certYol), key: readFileSync(keyYol) };
    } catch (e) {
      throw new SunucuYapilandirmaHatasi(`TLS dosyaları okunamadı: ${(e as Error).message}`);
    }
  } else if (env.TT_DEV_HTTP === "1") {
    if (!LOOPBACK.has(host.toLowerCase())) {
      throw new SunucuYapilandirmaHatasi("TT_DEV_HTTP=1 yalnız loopback adresinde (127.0.0.1/::1/localhost) geçerlidir");
    }
  } else {
    throw new SunucuYapilandirmaHatasi(
      "TLS gerekli: TT_TLS_CERT/TT_TLS_KEY verin (geliştirmede localhost için TT_DEV_HTTP=1 kullanılabilir)",
    );
  }
  const minIstemci = env.TT_MIN_CLIENT?.trim() || null;
  if (minIstemci && !/^\d+\.\d+\.\d+$/.test(minIstemci)) throw new SunucuYapilandirmaHatasi("TT_MIN_CLIENT geçersiz (örnek: 0.1.0)");
  return { host, port, tls, otoMigrasyon: /^(1|true)$/i.test(env.TT_AUTO_MIGRATE?.trim() ?? ""), minIstemci };
}

/** Yedek ayarı ya tam ya hiç: yarım ayar yedeğin sessizce hiç alınmaması demektir. */
function yedekAyariDenetle(env: NodeJS.ProcessEnv): void {
  const klasor = env.TT_BACKUP_DIR?.trim(), parola = env.TT_BACKUP_PASSWORD ?? "";
  if (!klasor && !parola) return;
  saatleriCoz(env.TT_YEDEK_SAATLER);
  if (!klasor) throw new SunucuYapilandirmaHatasi("Yedek parolası var ama TT_BACKUP_DIR (yedek klasörü) yazılmamış");
  if (parola.length < 16) throw new SunucuYapilandirmaHatasi("TT_BACKUP_DIR yazılı ama yedek parolası yok ya da 16 karakterden kısa (config/secrets/backup-password)");
  try { mkdirSync(klasor, { recursive: true }); } catch (e) {
    throw new SunucuYapilandirmaHatasi(`Yedek klasörü açılamadı: ${klasor} (${(e as NodeJS.ErrnoException).code ?? "hata"})`);
  }
}

/** Açılışta bütün ayarları denetler; sorunların HEPSİNİ tek seferde bildirir. */
export function acilisAyarlari(env: NodeJS.ProcessEnv = process.env): { pg: PgYapilandirmasi; sunucu: SunucuYapilandirmasi } {
  const sorunlar: string[] = [];
  const dene = <T>(is: () => T): T | undefined => {
    try { return is(); } catch (e) { sorunlar.push((e as Error).message); return undefined; }
  };
  const pg = dene(() => pgYapilandirmasi(env));
  const sunucu = dene(() => sunucuYapilandirmasi(env));
  dene(() => yedekAyariDenetle(env));
  if (!pg || !sunucu || sorunlar.length) throw new SunucuYapilandirmaHatasi(sorunlar.join(" | "));
  return { pg, sunucu };
}
