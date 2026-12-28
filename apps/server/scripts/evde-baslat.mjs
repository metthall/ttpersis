// Evde çalışma kopyasını başlatır: programı YALNIZ adı "_ev" ile biten veritabanıyla (varsayılan hrstudio_ev) açar.
// .env.local DEĞİŞTİRİLMEZ: veritabanı/TLS/sunucu ayarları yalnız bu sürecin ortam değişkenleriyle verilir (ortam, .env.local'dan üstündür).
// Sunucu yalnız bu bilgisayardan (127.0.0.1) erişilir; HTTPS (evde üretilen yerel sertifika) kullanılır. Tarayıcı ilk açılışta sertifika uyarısı gösterir.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KOK, Hata, adGecerli, aracSurumu, girdiKapat, ortamAl, sonHata, sorgu, uygulamaCfg, yaz } from "./eve-ortak.mjs";
import { opensslBul } from "./openssl-bul.mjs";

const env = ortamAl();
const db = (env.TT_EV_DB || "hrstudio_ev").trim();
const port = env.TT_EV_PORT || "8443";

async function calistir() {
  if (!adGecerli(db) || !/_ev$/.test(db)) throw new Hata(`Güvenlik: ev veritabanının adı "_ev" ile bitmeli (şu an: ${db}).`, 2);
  yaz("EV KOPYASI başlatılıyor");
  yaz(`  Veritabanı: ${db}   (şirket ve geliştirme veritabanlarına dokunulmaz, .env.local değişmez)`);
  try { yaz(`  Bu bilgisayardaki PostgreSQL araçları: ${aracSurumu(env, "psql")} sürümü`); } catch { /* bilgi amaçlı */ }

  // 1) veritabanı var mı?
  try {
    await sorgu(uygulamaCfg(env, db), "SELECT 1 FROM sema_surumu LIMIT 1");
  } catch (e) {
    if (e instanceof Hata) throw e;
    if (e.code === "3D000" || e.code === "42P01") {
      throw new Hata(`Evde kullanılacak veritabanı (${db}) henüz hazır değil.\n  Önce eve-al.cmd'yi çalıştırıp [2] "Evde: hazırlanmış paketi aç" seçeneğiyle şirketten getirdiğiniz paketi açın.`, 2);
    }
    throw new Hata(`PostgreSQL'e bağlanılamadı (${e.code || e.message}). PostgreSQL hizmetinin çalıştığından ve .env.local'daki TT_PG_USER / TT_PG_PASSWORD bilgilerinin doğru olduğundan emin olun.`, 2);
  }

  // 2) web arayüzü derlenmiş mi?
  const arayuz = join(KOK, "apps", "server", "public-app", "web.html");
  if (!existsSync(arayuz)) {
    yaz("  Tarayıcı arayüzü derleniyor (ilk açılışta birkaç dakika sürebilir)...");
    execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "web:build"], { cwd: KOK, stdio: "inherit", shell: process.platform === "win32" });
  }

  // 3) yerel (yalnız bu bilgisayar için) HTTPS sertifikası
  const sertKlasor = join(KOK, ".sertifika");
  const cert = join(sertKlasor, "ev-localhost.pem"), key = join(sertKlasor, "ev-localhost.key");
  if (!existsSync(cert) || !existsSync(key)) {
    mkdirSync(sertKlasor, { recursive: true });
    const openssl = opensslBul();
    if (!openssl) throw new Hata("Yerel sertifika üretilemedi (openssl bulunamadı). Git for Windows kurulu olmalı.", 2);
    const cnf = join(sertKlasor, "ev-openssl.cnf");   // Git'in kendi ayar dosyası bulunamasa da çalışsın
    writeFileSync(cnf, "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = localhost\n");
    try {
      execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365", "-keyout", key, "-out", cert, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, OPENSSL_CONF: cnf } });
    } catch (e) { throw new Hata(`Yerel sertifika üretilemedi: ${String(e.stderr ?? e.message).trim().split("\n").at(-1)}`, 2); }
    finally { rmSync(cnf, { force: true }); }
  }

  // 4) sunucuyu yalnız ev veritabanıyla başlat
  const url = `https://localhost:${port}/uygulama/`;
  yaz(`\n  Adres: ${url}`);
  yaz("  Tarayıcı ilk açılışta \"Bağlantınız gizli değil\" uyarısı gösterirse: Gelişmiş → localhost'a ilerle deyin (yalnız bu bilgisayarda, evdeki kopya için).");
  yaz("  Giriş bilgileri şirketteki ile aynıdır.");
  yaz("  Kapatmak için bu pencerede Ctrl+C'ye basın ya da pencereyi kapatın.\n");
  const alt = spawn(process.execPath, ["--import", "tsx", join(KOK, "apps", "server", "src", "index.ts")], {
    cwd: KOK, stdio: "inherit",
    env: {
      ...process.env, TT_PG_DATABASE: db, TT_SERVER_HOST: "127.0.0.1", TT_SERVER_PORT: port, TT_TLS_CERT: cert, TT_TLS_KEY: key,
      TT_OTO_MIGRASYON: "1", TT_EV_KOPYASI: "1", TT_DEV_HTTP: "", TT_YEDEK_KOPYA_KLASOR: "",
    },
  });
  setTimeout(() => {
    if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  }, 6000);
  await new Promise((ok) => alt.on("exit", ok));
}

try { await calistir(); } catch (e) { process.exitCode = sonHata(e); } finally { girdiKapat(); }
