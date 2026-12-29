// Sunucu bilgisayarında Excel/PDF/PDKS için Python yardımcı programını kurar (hizmet\python-kur.cmd çağırır). Bir kez, internet gerekir.
//   node python-kur.mjs            → uv yoksa kurar (depo\.araclar içine), python klasöründe "uv sync --frozen", işçiyi küçük bir Excel dosyasıyla dener.
//   node python-kur.mjs --kontrol  → hiçbir şey kurmaz/çalıştırmaz; {"ok":true|false,"neden":"..."} yazar (güncelleme ve sağlık denetimi için).
// Tarama/indirme yalnızca resmi uv kurucusundan (astral.sh) ve uv'nin kendi Python indirmesinden yapılır. Parola/anahtar ile ilgisi yoktur.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KOK = fileURLToPath(new URL("../../..", import.meta.url));
const PY = join(KOK, "python");
const ARAC = join(KOK, ".araclar");
const win = process.platform === "win32";
const exe = win ? "uv.exe" : "uv";
const venvPy = win ? join(PY, ".venv", "Scripts", "python.exe") : join(PY, ".venv", "bin", "python");
const uvAdaylari = () => [join(ARAC, "uv", exe), join(process.env.USERPROFILE ?? process.env.HOME ?? "", ".local", "bin", exe)];
const uvBul = () => {
  const r = spawnSync(win ? "where" : "which", ["uv"], { encoding: "utf8" });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];   // PATH'te
  return uvAdaylari().find((p) => existsSync(p)) ?? null;
};
const yaz = (m = "") => console.log(m);
// only-managed: bilgisayarda kurulu Python (çoğu zaman bir kullanıcının klasöründe) seçilmez, depo içine indirilir; hizmet hesabı başka kullanıcının klasörünü okuyamaz.
// copy: dosyalar kullanıcının uv önbelleğine bağlanmaz, kopyalanır; klasörün kendi izinlerini alır.
const env = () => ({ ...process.env, UV_PYTHON_INSTALL_DIR: join(ARAC, "python"), UV_PYTHON_PREFERENCE: "only-managed", UV_LINK_MODE: "copy", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" });

if (process.argv.includes("--kontrol")) {
  const ok = existsSync(venvPy) || uvBul() !== null;
  console.log(JSON.stringify({ ok, neden: ok ? "" : "Python yardımcı programı (uv / sanal ortam) bulunamadı" }));
  process.exit(0);
}

async function isciDene() {
  const gecici = mkdtempSync(join(tmpdir(), "hr-python-"));
  try {
    const xlsx = join(gecici, "deneme.xlsx");
    const yap = spawnSync(venvPy, ["-c", "import sys,openpyxl;wb=openpyxl.Workbook();ws=wb.active;ws.append(['Sicil No','Ad Soyad','Tarih','Giriş','Çıkış']);ws.append(['1','Deneme Personel','2026-01-05','09:00','18:00']);wb.save(sys.argv[1])", xlsx], { env: env(), encoding: "utf8" });
    if (yap.status !== 0) return `Excel kütüphanesi (openpyxl) çalışmadı: ${(yap.stderr || "").trim().split("\n").pop()}`;
    return await new Promise((coz) => {
      const p = spawn(venvPy, ["-m", "isci"], { cwd: PY, env: env(), windowsHide: true });
      let tampon = "", bitti = false;
      const son = (m) => { if (bitti) return; bitti = true; clearTimeout(z); try { p.kill(); } catch { /* kapalı */ } coz(m); };
      const z = setTimeout(() => son("Yardımcı program 60 saniyede yanıt vermedi"), 60_000);
      p.on("error", (e) => son(`Başlatılamadı: ${e.message}`));
      p.on("exit", () => son("Yardımcı program beklenmedik biçimde kapandı"));
      p.stderr.resume();
      p.stdout.on("data", (d) => {
        tampon += d;
        for (const satir of tampon.split("\n")) {
          try { const y = JSON.parse(satir); if (y.id === 1) return son(y.hata ? `İşçi hata verdi: ${y.hata.mesaj}` : null); } catch { /* yarım satır */ }
        }
      });
      p.stdin.write(JSON.stringify({ id: 1, yontem: "pdks.dosyaOku", parametre: { yol: xlsx } }) + "\n");
    });
  } finally { try { rmSync(gecici, { recursive: true, force: true }); } catch { /* Windows kilidi */ } }
}

async function calis() {
  yaz("TT Persis: Python yardımcı programı (Excel / PDF / PDKS için) kuruluyor");
  mkdirSync(ARAC, { recursive: true });
  let uv = uvBul();
  if (!uv) {
    if (!win) throw new Error("uv kurulu değil. https://docs.astral.sh/uv/getting-started/installation/ adresindeki komutla kurup bu betiği tekrar çalıştırın.");
    yaz("\n[1/3] uv (Python paket aracı) indiriliyor ve depo içine (.araclar) kuruluyor. İnternet gerekir, bir dakika sürebilir...");
    const k = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://astral.sh/uv/install.ps1 | iex"],
      { stdio: "inherit", env: { ...process.env, UV_INSTALL_DIR: join(ARAC, "uv"), UV_NO_MODIFY_PATH: "1" } });
    uv = uvBul();
    if (k.status !== 0 || !uv) throw new Error("uv indirilemedi/kurulamadı. İnternet bağlantısını ve güvenlik duvarını (astral.sh) kontrol edip tekrar deneyin.");
  } else yaz("\n[1/3] uv zaten kurulu.");
  yaz("\n[2/3] Python ve kütüphaneler kuruluyor (python klasöründe 'uv sync'; ilk seferde birkaç dakika, internet gerekir)...");
  const cfg = join(PY, ".venv", "pyvenv.cfg");
  const ev = existsSync(cfg) ? /^home\s*=\s*(.+)$/m.exec(readFileSync(cfg, "utf8"))?.[1].trim() : null;
  if (ev && !resolve(ev).toLowerCase().startsWith(resolve(ARAC).toLowerCase())) {
    yaz(`Eski sanal ortam depo dışındaki bir Python'u kullanıyor (${ev}); silinip yeniden kuruluyor.`);
    rmSync(join(PY, ".venv"), { recursive: true, force: true });
  }
  const s = spawnSync(uv, ["sync", "--frozen"], { cwd: PY, stdio: "inherit", env: env() });
  if (s.status !== 0 || !existsSync(venvPy)) throw new Error("Kütüphaneler kurulamadı (yukarıdaki iletiye bakın). İnternet bağlantısını kontrol edip tekrar deneyin.");
  yaz("\n[3/3] Yardımcı program deneniyor (küçük bir Excel dosyası okutuluyor)...");
  const hata = await isciDene();
  if (hata) throw new Error(hata);
}

try {
  await calis();
  yaz("\nTAMAM: Excel / PDF / PDKS yardımcı programı çalışıyor.");
  yaz("Sıradaki adım: sunucunun bunu görmesi için guncelle.cmd dosyasına çift tıklayın (ya da sunucuyu yeniden başlatın).");
} catch (e) {
  console.log(`\nDURDU: ${e.message}`);
  process.exitCode = 1;
}
