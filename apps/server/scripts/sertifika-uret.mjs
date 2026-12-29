// Şirket içi HTTPS sertifikası: yerel kök sertifika + bu sunucu için sunucu sertifikası üretir (dış program gerekmez; Git ile gelen openssl bulunur).
// Çalıştırma: ttpersis.cmd > 9 > 3 (server PC'de; TT_PORT değerini --port olarak verir). Seçenekler (isteğe bağlı, cmd'ye yazılır):
//   --ad sunucum.sirket.local   ek DNS adı (birden çok kez verilebilir)      --ip 192.168.1.50   ek IP adresi
//   --port 8443                 sunucu portu                                  --evet              soru sormadan ayar dosyasını güncelle
//   --cikti <klasör>            çıktı klasörü (varsayılan: <depo>\.sertifika)   --env <dosya>       güncellenecek ayar dosyası (varsayılan: kullanılan ayar dosyası, yoksa <kök>\config\server.env)
// Üretilenler (<çıktı>): sunucu.crt / sunucu-zincir.crt / sunucu.key (sunucu), ekip-kurulum\ (ekibe verilecek klasör: YALNIZ kök .crt, anahtar yok).
// Kök sertifikanın ÖZEL ANAHTARI imzadan hemen sonra SİLİNİR (saklanmaz). Yenilemek için bu betik yeniden çalıştırılır; yeni kök üretilir ve
// ekip bilgisayarlarında ekip-kurulum\kok-sertifikayi-yukle.cmd yeniden çalıştırılır. Sunucu anahtarı yalnız Yöneticiler + SYSTEM + bu kullanıcı okur.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname, networkInterfaces, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { ayarDosyasi, sunucuKok } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";
import { opensslBul } from "./openssl-bul.mjs";

const depo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const arg = (ad, coklu = false) => {
  const d = []; const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) if (a[i] === `--${ad}` && a[i + 1] !== undefined && !a[i + 1].startsWith("--")) d.push(a[++i]);
  return coklu ? d : d[0];
};
const bayrak = (ad) => process.argv.includes(`--${ad}`);
const cikti = resolve(arg("cikti") ?? join(depo, ".sertifika"));
const envDosya = resolve(arg("env") ?? ayarDosyasi(depo)?.yol ?? join(sunucuKok(depo), "config", "server.env"));
const port = Number(arg("port") ?? 8443);
const dur = (m) => { console.error(`\nDURDU: ${m}`); process.exit(1); };
if (!Number.isInteger(port) || port < 1 || port > 65535) dur("Port geçersiz.");

// ── openssl'i bul ──────────────────────────────────────────────────────────────
const openssl = opensslBul() ?? dur("openssl bulunamadı. Git for Windows kurulu olmalı (içinde openssl gelir). Git'i kurup bu dosyayı yeniden çalıştırın.");

// ── adlar ───────────────────────────────────────────────────────────────────────
const pcAdi = hostname().toLowerCase();
const dnsler = [...new Set([pcAdi, "localhost", ...arg("ad", true).map((x) => x.toLowerCase())])];
const ipler = new Set(["127.0.0.1", ...arg("ip", true)]);
for (const l of Object.values(networkInterfaces())) for (const a of l ?? []) if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) ipler.add(a.address);
for (const d of dnsler) if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(d)) dur(`Geçersiz DNS adı: ${d}`);
for (const i of ipler) if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(i)) dur(`Geçersiz IP adresi: ${i}`);
const san = [...dnsler.map((d) => `DNS:${d}`), ...[...ipler].map((i) => `IP:${i}`)].join(",");

mkdirSync(cikti, { recursive: true });
const gecici = join(tmpdir(), `hrstudio-ssl-${process.pid}-${Date.now()}`);
mkdirSync(gecici, { recursive: true });
const dosya = (a) => join(gecici, a);
const yapilandirma = dosya("openssl.cnf");
writeFileSync(yapilandirma, "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = x\n");
const ssl = (a) => execFileSync(openssl, a, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, OPENSSL_CONF: yapilandirma } }).toString();
const yaz = (yol, ic) => writeFileSync(yol, ic.replace(/\r?\n/g, "\r\n"), "utf8");

try {
  // kök (10 yıl; özel anahtarı imzadan sonra silinir)
  const kokAd = `TT Persis Yerel Kok (${pcAdi}) ${new Date().toISOString().slice(0, 10)}`;
  ssl(["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-keyout", dosya("kok.key"), "-out", dosya("kok.crt"), "-days", "3650", "-sha256",
    "-subj", `/O=TT Persis/CN=${kokAd}`, "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
  // sunucu (825 gün: tarayıcı sınırı)
  ssl(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", dosya("sunucu.key"), "-out", dosya("sunucu.csr"), "-subj", `/O=TT Persis/CN=${pcAdi}`]);
  writeFileSync(dosya("uzanti.cnf"), `subjectAltName=${san}\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`);
  const seri = `0x1${[...Array(15)].map(() => Math.floor(Math.random() * 16).toString(16)).join("")}`;
  ssl(["x509", "-req", "-in", dosya("sunucu.csr"), "-CA", dosya("kok.crt"), "-CAkey", dosya("kok.key"), "-set_serial", seri,
    "-out", dosya("sunucu.crt"), "-days", "825", "-sha256", "-extfile", dosya("uzanti.cnf")]);
  rmSync(dosya("kok.key"), { force: true }); // kök özel anahtarı SAKLANMAZ
  const sunucuPem = readFileSync(dosya("sunucu.crt"), "utf8"), kokPem = readFileSync(dosya("kok.crt"), "utf8");
  const parmak = ssl(["x509", "-noout", "-fingerprint", "-sha256", "-in", dosya("kok.crt")]).trim().replace(/^.*=/, "");
  // Windows'un onay penceresi SHA-1 parmak izini gösterir; kaldırma komutu da onu ister.
  const parmak1 = ssl(["x509", "-noout", "-fingerprint", "-sha1", "-in", dosya("kok.crt")]).trim().replace(/^.*=/, "").replaceAll(":", "");
  const bitis = ssl(["x509", "-noout", "-enddate", "-in", dosya("sunucu.crt")]).trim().replace(/^notAfter=/, "");

  // çıktı klasörü: önceki dosyalarımızı temizle, yenilerini yaz
  for (const f of ["sunucu.crt", "sunucu-zincir.crt", "sunucu.key"]) rmSync(join(cikti, f), { force: true });
  writeFileSync(join(cikti, "sunucu.crt"), sunucuPem);
  writeFileSync(join(cikti, "sunucu-zincir.crt"), `${sunucuPem.trimEnd()}\n${kokPem}`);
  copyFileSync(dosya("sunucu.key"), join(cikti, "sunucu.key"));
  const ekip = join(cikti, "ekip-kurulum");
  mkdirSync(ekip, { recursive: true });
  for (const f of readdirSync(ekip)) rmSync(join(ekip, f), { force: true });
  writeFileSync(join(ekip, "HRStudio-Kok.crt"), kokPem);
  const adres = `https://${pcAdi}${port === 443 ? "" : `:${port}`}/`;
  yaz(join(ekip, "kok-sertifikayi-yukle.cmd"), `@echo off
chcp 65001 >nul
setlocal
echo.
echo TT Persis: sirket ici guvenli baglanti (HTTPS) kurulumu
echo ------------------------------------------------------
echo Bu islem YALNIZ bu Windows kullanicisi icin sirketin TT Persis kok sertifikasini guvenilir olarak ekler.
echo Windows bir guvenlik penceresi gosterecek; asagidaki PARMAK IZI yoneticinin verdigiyle AYNIYSA "Evet" deyin.
echo.
echo Parmak izi (sha1): ${parmak1}
echo.
pause
certutil -user -addstore Root "%~dp0HRStudio-Kok.crt"
if errorlevel 1 ( echo. & echo Eklenemedi. Pencerede Hayir dediyseniz tekrar deneyin. & pause & exit /b 1 )
echo.
echo Tamam. Tarayicinizi kapatip yeniden acin ve su adrese girin:
echo   ${adres}
echo Geri almak icin: kok-sertifikayi-kaldir.cmd
pause
`);
  yaz(join(ekip, "kok-sertifikayi-kaldir.cmd"), `@echo off
chcp 65001 >nul
setlocal
echo TT Persis kok sertifikasi bu kullanicidan kaldiriliyor...
certutil -user -delstore Root ${parmak1}
if errorlevel 1 ( echo. & echo Kaldirilamadi. & pause & exit /b 1 )
echo.
echo Bitti.
pause
`);
  yaz(join(ekip, "OKU-BENI.txt"), `TT Persis - sirket ici guvenli baglanti kurulumu

1) "kok-sertifikayi-yukle.cmd" dosyasina cift tiklayin.
2) Ekrandaki parmak izi, yoneticinin verdigi parmak izi ile ayniysa devam edin ve Windows'un sordugu soruya "Evet" deyin.
3) Tarayicinizi kapatip yeniden acin ve ${adres} adresine girin.

Kok sertifika parmak izi (sha1, Windows'un gosterdigi): ${parmak1}
Kok sertifika parmak izi (SHA-256): ${parmak}
Sunucu sertifikasi bitis: ${bitis}
Geri almak icin: "kok-sertifikayi-kaldir.cmd".
Bu klasorde ozel anahtar YOKTUR; yalniz herkese acik kok sertifika bulunur.
`);

  // anahtar dosyasına erişim: yalnız Yöneticiler + SYSTEM + bu kullanıcı (okuma). Başarısız olursa devam edilmez.
  const kullanici = `${process.env.USERDOMAIN ?? ""}\\${process.env.USERNAME ?? ""}`;
  try {
    execFileSync("icacls", [join(cikti, "sunucu.key"), "/inheritance:r", "/grant:r", "*S-1-5-32-544:(F)", "*S-1-5-18:(R)", `${kullanici}:(R)`], { stdio: "ignore" });
  } catch { dur("Anahtar dosyasının erişim izinleri ayarlanamadı (icacls). Anahtar güvenli bırakılamadığından işlem durduruldu."); }

  // Sunucu Windows hizmeti kuruluysa anahtarı o hesap da okumalı (kurulu değilse hesap yoktur; izni hizmet kurulumu verir).
  try { execFileSync("icacls", [join(cikti, "sunucu.key"), "/grant", "NT SERVICE\\TTPersis:(R)"], { stdio: "ignore" }); } catch { /* hizmet kurulu değil */ }

  // ── ayar dosyası ───────────────────────────────────────────────────────────
  const degerler = { TT_TLS_CERT: join(cikti, "sunucu-zincir.crt"), TT_TLS_KEY: join(cikti, "sunucu.key"), TT_HOST: "0.0.0.0", TT_PORT: String(port) };
  console.log(`\nSertifika hazır.\n  Adlar : ${san}\n  Adres : ${adres}\n  Kök parmak izi (sha1, Windows'un gösterdiği): ${parmak1}\n  Kök parmak izi (SHA-256): ${parmak}\n  Sunucu sertifikası bitişi: ${bitis}`);
  console.log(`  Ekibe verilecek klasör: ${ekip}`);
  let onay = bayrak("evet");
  if (!onay) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    onay = /^(e|evet|y|yes)$/i.test((await rl.question(`\n${envDosya} dosyasında TT_TLS_CERT, TT_TLS_KEY, TT_HOST, TT_PORT ayarlanıp TT_DEV_HTTP satırı kaldırılsın mı? Önce yedeği alınır. (E/H): `)).trim());
    rl.close();
  }
  if (!onay) {
    console.log("Ayar dosyası DEĞİŞTİRİLMEDİ. Elle yazılacak satırlar:");
    for (const [k, v] of Object.entries(degerler)) console.log(`${k}=${v}`);
  } else {
    const eski = existsSync(envDosya) ? readFileSync(envDosya, "utf8") : "";
    if (existsSync(envDosya)) {
      const y = `${envDosya}.yedek-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      copyFileSync(envDosya, y);
      console.log(`  Ayar dosyası yedeği: ${y}`);
    }
    const satirlar = eski.split(/\r?\n/).filter((s) => !/^\s*TT_DEV_HTTP\s*=/.test(s));
    while (satirlar.length && satirlar[satirlar.length - 1] === "") satirlar.pop();
    for (const [k, v] of Object.entries(degerler)) {
      const ix = satirlar.findIndex((s) => new RegExp(`^\\s*${k}\\s*=`).test(s));
      if (ix >= 0) satirlar[ix] = `${k}=${v}`; else satirlar.push(`${k}=${v}`);
    }
    mkdirSync(dirname(envDosya), { recursive: true });
    writeFileSync(envDosya, `${satirlar.join("\r\n")}\r\n`, "utf8");
    console.log(`  ${envDosya} güncellendi (TT_DEV_HTTP kaldırıldı; parola satırlarına dokunulmadı).`);
  }
  console.log(`
Sırada:
 1) Sunucu hizmeti kuruluysa yeniden başlatın (ttpersis.cmd > 2 > 3); kurulu değilse kurun (ttpersis.cmd > 9 > 1, sonra 2).
    Pencerede "set TT_DEV_HTTP=1" yazdıysanız o pencereyi kapatıp YENİ pencere açın.
 2) Başka bilgisayarlar bağlanacaksa: ttpersis.cmd > 9 > 4 (açıkça onay ister; yalnız yerel ağ).
 3) Ekip bilgisayarlarına ekip-kurulum klasörünü verin; her bilgisayarda kok-sertifikayi-yukle.cmd çalıştırılır.
 4) Server PC'ye sabit IP verin: IP değişirse sertifika adreslerle uyuşmaz (bu dosyayı yeniden çalıştırmak gerekir).`);
} finally {
  rmSync(gecici, { recursive: true, force: true });
}
