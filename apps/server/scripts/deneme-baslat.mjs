// DENEME programı (geliştirme bilgisayarı): gerçek veri OLMADAN modül geliştirmek/denemek için.
//   deneme-baslat.cmd  → ayrı uydurma veritabanı (hrstudio_deneme) yoksa kurar + uydurma veriyle doldurur, arayüzü derler, yalnız bu bilgisayardan açılır.
//   deneme-sifirla.cmd → (onayla) bu deneme veritabanını silip baştan kurar.
// Güvenlik: yalnız adı "hrstudio_deneme[sayı]" biçimindeki veritabanı kullanılır; canlı/geliştirme/ev adları ve ayar dosyasındaki veritabanı REDDEDİLİR.
// Ayar dosyası DEĞİŞTİRİLMEZ; yedek zamanlayıcı kapalı başlar (deneme verisi gerçek yedek klasörüne yazılmaz).
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
  Hata, KOK, adGecerli, bayrakAl, dbOlustur, dbSil, dbVarMi, evetMi, girdiKapat, ortamAl, sonHata, sorgu, uygulamaCfg, yaz, yoneticiCfg,
} from "./eve-ortak.mjs";
import { ayarDosyasi } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";

const DENEME_PAROLASI = "Deneme-Parola-26";   // src/deneme-veri.ts ile aynı; yalnız bu yerel deneme veritabanı için
const sifirla = process.argv.includes("--sifirla");
const win = process.platform === "win32";
const npm = win ? "npm.cmd" : "npm";
const cmdTirnak = (a) => (win && /[\s&()^%!]/.test(a) ? `"${a}"` : a);
const calistir = (args, env, girdi = "inherit") => spawnSync(npm, args.map(cmdTirnak), { cwd: KOK, env: { ...process.env, ...env }, stdio: girdi, shell: win });
const cocuklar = [];
const kapat = () => { for (const c of cocuklar) { try { if (win) spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" }); else c.kill(); } catch { /* kapalı */ } } };
process.on("exit", kapat);
process.on("SIGINT", () => { kapat(); process.exit(130); });

function onKosullar() {
  const sorunlar = [];
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) sorunlar.push(`Node.js sürümü eski (${process.versions.node}); 22 ya da üstü gerekir. nodejs.org adresinden "LTS" sürümünü kurun.`);
  if (process.env.TT_IZOLE_DENEME !== "1" && !ayarDosyasi(KOK)) sorunlar.push("Ayar dosyası yok. config klasöründeki server.env.example dosyasını server.env adıyla kopyalayıp PostgreSQL bilgilerinizi yazın, parolayı config/secrets/db-password dosyasına koyun (docs/sunucu/config.md).");
  const git = spawnSync("git", ["--version"], { stdio: "ignore", shell: win });
  const uv = spawnSync(win ? "where" : "which", ["uv"], { stdio: "ignore" });
  if (uv.status !== 0 && !existsSync(join(KOK, "python", ".venv"))) yaz("  Uyarı: Python aracı (uv) kurulu görünmüyor. Deneme programı açılır ama Excel/PDF/PDKS aktarımı çalışmaz; gerekirse hizmet klasöründeki python-kur.cmd dosyasını çalıştırın.");
  if (git.status !== 0) yaz("  Bilgi: Git kurulu görünmüyor (git-scm.com). Deneme programı için şart değil, ama sunucudaki son sürümü almak için gerekir.");
  return sorunlar;
}

async function portBosMu(port) {
  return new Promise((ok) => { const s = createServer(); s.once("error", () => ok(false)); s.once("listening", () => s.close(() => ok(true))); s.listen(port, "127.0.0.1"); });
}
async function denemeSunucusuMu(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/saglik`, { signal: AbortSignal.timeout(1500) }); const j = await r.json(); return j?.deneme === true; } catch { return false; }
}
const tarayiciAc = (url) => { if (win) spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref(); };

async function calis() {
  const b = bayrakAl(process.argv.slice(2));
  yaz(sifirla ? "DENEME veritabanı SIFIRLANIYOR" : "DENEME programı başlatılıyor");
  const sorunlar = onKosullar();
  if (sorunlar.length) throw new Hata(`Önce şunlar düzeltilmeli:\n  - ${sorunlar.join("\n  - ")}`, 2);
  const env = ortamAl();
  const db = (env.TT_DENEME_DB || "hrstudio_deneme").trim();
  if (!adGecerli(db) || !/^hrstudio_deneme\d*$/.test(db) || db === env.TT_DB_NAME) {
    throw new Hata(`Güvenlik: deneme veritabanının adı "hrstudio_deneme" (ya da sonuna sayı eklenmiş hâli) olmalı; "${db}" kabul edilmez. Canlı, geliştirme ve ev veritabanlarına dokunulmaz.`, 2);
  }
  yaz(`  Veritabanı: ${db}   (başka hiçbir veritabanına ve ayar dosyasına dokunulmaz)`);

  if (!existsSync(join(KOK, "node_modules"))) {
    yaz("  Gerekli paketler yükleniyor (yalnız ilk seferde, birkaç dakika sürer; internet gerekir)...");
    if (calistir(["install"], {}).status !== 0) throw new Hata("Paketler yüklenemedi. İnternet bağlantısını kontrol edin ve tekrar deneyin.", 2);
  }

  // Zaten açık bir deneme sunucusu varsa yenisini açma
  const port0 = Number(env.TT_DENEME_PORT || 8444);
  if (!sifirla && await denemeSunucusuMu(port0)) { yaz(`\n  Deneme programı zaten açık: http://127.0.0.1:${port0}/ (tarayıcı açılıyor).`); tarayiciAc(`http://127.0.0.1:${port0}/`); return; }

  // 1) veritabanı
  let var_ = false, admin = null;
  try { await sorgu(uygulamaCfg(env, db), "SELECT 1"); var_ = true; }
  catch (e) {
    if (e.code !== "3D000") {
      throw new Hata(`PostgreSQL'e bağlanılamadı (${e.code || e.message}). PostgreSQL hizmetinin çalıştığından (Başlat → Hizmetler → postgresql) ve ayar dosyasındaki (config/server.env) TT_DB_HOST / TT_DB_PORT / TT_DB_USER / TT_DB_PASSWORD bilgilerinin doğru olduğundan emin olun. PostgreSQL kurulu değilse docs/sunucu/mimari.md dosyasındaki 2. adımı izleyin.`, 2);
    }
  }
  if (sifirla && var_) {
    if (!(await evetMi(b, `"${db}" deneme veritabanındaki TÜM uydurma veri silinip baştan kurulacak (başka veritabanları etkilenmez). Devam edilsin mi?`))) throw new Hata("Vazgeçildi.", 0);
    admin = await yoneticiCfg(env); await dbSil(admin, db); var_ = false; yaz("  Eski deneme veritabanı silindi.");
  }
  if (!var_) {
    yaz("  Deneme veritabanı kuruluyor (PostgreSQL yönetici bilgisi bir kez istenir)...");
    admin ??= await yoneticiCfg(env);
    if (await dbVarMi(admin, db)) { /* uygulama rolü bağlanamadı ama veritabanı var: göç/veri adımları yetkiyi sınar */ }
    else await dbOlustur(admin, db, uygulamaCfg(env, db).user);
  }
  const altEnv = { TT_DB_NAME: db };
  yaz("  Veritabanı şeması güncelleniyor...");
  if (calistir(["run", "migrate", "-w", "@bordro/db-pg"], altEnv, "pipe").status !== 0) throw new Hata("Veritabanı şeması kurulamadı. Veritabanı kullanıcısının (TT_DB_USER) bu veritabanında yetkisi olmalı.", 1);
  yaz("  Uydurma veri kontrol ediliyor...");
  const tohum = spawnSync(process.execPath, [join(KOK, "node_modules", "tsx", "dist", "cli.mjs"), join(KOK, "apps", "server", "src", "deneme-veri.ts")], { cwd: KOK, env: { ...process.env, ...altEnv }, stdio: "inherit" });
  if (tohum.status !== 0) throw new Hata("Uydurma veri yüklenemedi (yukarıdaki iletiye bakın). Sorun sürerse deneme-sifirla.cmd ile baştan kurun.", 1);
  if (process.env.TT_IZOLE_DENEME === "1") {
    const rol = spawnSync(process.execPath, [join(KOK, "node_modules", "tsx", "dist", "cli.mjs"), join(KOK, "apps", "server", "scripts", "yerel-deneme-rol.ts")], { cwd: KOK, env: { ...process.env, ...altEnv }, stdio: "inherit" });
    if (rol.status !== 0) throw new Hata("Deneme Database ekranının salt okunur rolü kurulamadı.", 1);
  }

  // 2) boş port
  let port = port0;
  for (let i = 0; i < 20 && !(await portBosMu(port)); i++) port = port0 + i + 1;
  if (!(await portBosMu(port))) throw new Hata(`${port0}–${port0 + 20} arası bütün portlar dolu; TT_DENEME_PORT ile başka bir port verin.`, 2);

  // 3) arayüz: değişiklikler kendiliğinden derlenir (sayfayı yenilemek yeter); sunucu kodu değişince kendiliğinden yeniden başlar
  yaz("  Arayüz derleniyor (kod değiştikçe kendiliğinden yenilenir)...");
  const arayuz = spawn(process.execPath, [join(KOK, "node_modules", "vite", "bin", "vite.js"), "build", "--config", "vite.web.config.ts", "--watch"], { cwd: join(KOK, "apps", "desktop"), env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  cocuklar.push(arayuz);
  await new Promise((ok, no) => {
    let ilk = false, zaman = setTimeout(() => no(new Hata("Arayüz derlenemedi (zaman aşımı).", 1)), 300_000);
    const oku = (d) => { const m = String(d); if (/error|hata/i.test(m) && !ilk) process.stdout.write(`    ${m}`); if (!ilk && /built in/.test(m)) { ilk = true; clearTimeout(zaman); ok(); } };
    arayuz.stdout.on("data", oku); arayuz.stderr.on("data", oku);
    arayuz.on("exit", (k) => { if (!ilk) { clearTimeout(zaman); no(new Hata(`Arayüz derlenemedi (çıkış ${k}).`, 1)); } });
  });
  arayuz.stdout.on("data", (d) => { if (/built in/.test(String(d))) yaz("  [arayüz yenilendi — tarayıcıda F5]"); });

  const url = `http://127.0.0.1:${port}/`;
  yaz(`\n  Adres: ${url}   (yalnız bu bilgisayardan erişilir)`);
  yaz("  Üstte KIRMIZI \"DENEME VERİTABANI\" şeridini görmelisiniz; buradaki her şey uydurmadır.");
  yaz(`  Giriş: kullanıcı adı  deneme.yonetici  (diğer roller: deneme.muhasebe, deneme.goruntuleyici, deneme.hukuk, deneme.bordro-sorumlusu, deneme.firma-goruntuleyici)`);
  yaz(`         parola         ${DENEME_PAROLASI}   (hepsinde aynı; yalnız bu deneme için)`);
  yaz("  Kapatmak için bu pencerede Ctrl+C'ye basın ya da pencereyi kapatın.\n");
  const sunucu = spawn(process.execPath, [join(KOK, "node_modules", "tsx", "dist", "cli.mjs"), "watch", "--clear-screen=false", join(KOK, "apps", "server", "src", "index.ts")], {
    cwd: KOK, stdio: "inherit",
    env: {
      ...process.env, TT_DB_NAME: db, TT_HOST: "127.0.0.1", TT_PORT: String(port), TT_DEV_HTTP: "1", TT_TLS_CERT: "", TT_TLS_KEY: "",
      TT_AUTO_MIGRATE: "1", TT_DENEME_VERITABANI: "1", TT_YEDEK_ZAMANLAYICI: "0", TT_BACKUP_DIR: "", TT_BACKUP_PASSWORD: "", TT_YEDEK_KOPYA_KLASOR: "", TT_EV_KOPYASI: "",
    },
  });
  cocuklar.push(sunucu);
  for (let i = 0; i < 60; i++) { if (await denemeSunucusuMu(port)) { tarayiciAc(url); break; } await new Promise((x) => setTimeout(x, 1000)); }
  await new Promise((ok) => sunucu.on("exit", ok));
}

try { await calis(); } catch (e) { process.exitCode = sonHata(e); } finally { girdiKapat(); kapat(); }
