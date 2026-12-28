/**
 * Sunucu ayarları — yalnız ortam değişkenlerinden (koda sabit adres/parola yok).
 *   TT_SERVER_HOST   dinlenecek adres (varsayılan 127.0.0.1)
 *   TT_SERVER_PORT   varsayılan 8443
 *   TT_TLS_CERT / TT_TLS_KEY   PEM dosya yolları → HTTPS
 *   TT_DEV_HTTP=1    YALNIZ geliştirme: TLS'siz HTTP; yalnız loopback adresinde (127.0.0.1, ::1, localhost) kabul edilir
 *   TT_OTO_MIGRASYON=1   başlangıçta bekleyen migration'ları uygula (aksi halde şema geride ise sunucu başlamaz)
 * Gerçek veriyle düz HTTP asla: loopback dışına HTTP açmak mümkün değildir.
 */
import { readFileSync } from "node:fs";

export class SunucuYapilandirmaHatasi extends Error {}

export interface SunucuYapilandirmasi {
  host: string;
  port: number;
  tls: { cert: Buffer; key: Buffer } | null;
  otoMigrasyon: boolean;
  /** İstemcinin en düşük kabul edilen sürümü (TT_MIN_ISTEMCI, ör. 0.1.0); boşsa denetlenmez. */
  minIstemci: string | null;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function sunucuYapilandirmasi(env: NodeJS.ProcessEnv = process.env): SunucuYapilandirmasi {
  const host = env.TT_SERVER_HOST?.trim() || "127.0.0.1";
  const port = Number(env.TT_SERVER_PORT?.trim() || "8443");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SunucuYapilandirmaHatasi("TT_SERVER_PORT geçersiz");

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
  const minIstemci = env.TT_MIN_ISTEMCI?.trim() || null;
  if (minIstemci && !/^\d+\.\d+\.\d+$/.test(minIstemci)) throw new SunucuYapilandirmaHatasi("TT_MIN_ISTEMCI geçersiz (örnek: 0.1.0)");
  return { host, port, tls, otoMigrasyon: env.TT_OTO_MIGRASYON === "1", minIstemci };
}
