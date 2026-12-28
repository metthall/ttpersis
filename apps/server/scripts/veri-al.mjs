// Gerçek veriyi (masaüstü sürümünün bordro.db dosyası) YENİ, boş bir PostgreSQL veritabanına taşır. SUNUCU bilgisayarında çalıştırılır (hizmet\veri-al.cmd).
// Güvenlik ilkeleri:
//  • Kaynak dosyaya DOKUNULMAZ: geçici bir kopyadan salt okunur açılır (WAL dahil); asıl dosya, çalışan masaüstü uygulaması ve mevcut veritabanları (hrstudio_dev vb.) değişmez.
//  • Hedef YENİ bir veritabanıdır (ad zaten varsa durur, üzerine yazmaz). Her şey tek işlemdedir: önce DENEME (hiçbir şey yazılmaz) + rapor, sonra E/H.
//  • Yöneticinin (postgres) parolası yalnız sorulur, ekrana/günlüğe/dosyaya yazılmaz. Raporda yalnız tablo adı ve sayılar vardır (ad, TC, IBAN, tutar yok).
//  • Programı yeni veritabanına bağlamak AYRI bir adımdır ve yalnız şifreli yedek + geri yükleme provası başarılıysa önerilir; .env.local'in kopyası saklanır, `geri-al` ile eski haline döner.
// Kullanım: node scripts/veri-al.mjs [bordro.db] [--db=ad] [--anonim] [--evet]      (taşıma)
//           node scripts/veri-al.mjs gecis --db=ad [--evet]                         (programı o veritabanına bağlama; yedek + prova ister)
//           node scripts/veri-al.mjs geri-al                                       (.env.local'i bağlamadan önceki haline döndürür)
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import {
  Hata, KOK, adim, adGecerli, bayrakAl, damga, dbListele, dbOlustur, dbSil, dbVarMi, evetMi, girdiKapat, ortamAl, saglikBekle, sonHata, sor, sorgu, sunucuBaslat, sunucuDurdur, uygulamaCfg, yaz, yoneticiCfg,
} from "./eve-ortak.mjs";
import { kaynakKullaniciSayisi, yetkiTasi } from "./yetki-tasi.mjs";

const SUNUCU = join(KOK, "apps", "server");
const ENV_YOL = process.env.TT_ENV_YOLU || join(KOK, ".env.local");   // TT_ENV_YOLU yalnız deneme içindir
const cmdTirnak = (a) => (process.platform === "win32" && /[\s&()^%!]/.test(a) ? `"${a}"` : a);   // npm.cmd kabuk üzerinden çalışır: boşluklu yollar tırnaklanmalı
const npmCalistir = (args, env, girdi) => spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", args.map(cmdTirnak), { cwd: KOK, env: { ...process.env, ...env }, encoding: "utf8", shell: process.platform === "win32", input: girdi, maxBuffer: 64 * 1024 * 1024 });
const betik = (ad, env) => spawnSync(process.execPath, [join(SUNUCU, "scripts", ad)], { cwd: KOK, env: { ...process.env, ...env }, encoding: "utf8" });

/** Windows'ta yönetici miyiz? (Sunucu görevi SYSTEM/yönetici hesabıyla çalışıyorsa durdurmak için gerekir.) */
const yoneticiMi = () => process.platform !== "win32" || spawnSync("net", ["session"], { stdio: "ignore" }).status === 0;
/** Yönetici değilsek: UAC kutusuyla kendini yönetici olarak yeniden açar; yeni pencere iş bitince "bir tuşa basın" diyerek AÇIK kalır. Bu süreç onu bekler ve sonucu iletir. */
async function yuksel() {
  if (process.env.TT_YUKSELTME_YOK === "1" || yoneticiMi()) return false;
  if (process.argv.includes("--yukseltilmis")) throw new Hata("Yönetici olarak açıldı ama yönetici izni alınamadı. Dosyaya sağ tıklayıp 'Yönetici olarak çalıştır' deyin. Hiçbir şey değişmedi.", 2);
  yaz("Sunucuyu durdurup başlatmak için yönetici izni gerekiyor. Açılan kutuda EVET deyin; işlem yeni açılan pencerede sürecek.");
  const args = [join(SUNUCU, "scripts", "veri-al.mjs"), ...process.argv.slice(2), "--yukseltilmis"].map((a) => `\"${a}\"`).join(" ");
  const komut = `Start-Process -FilePath cmd.exe -Verb RunAs -Wait -ArgumentList '/c chcp 65001 >nul & cd /d "${KOK}" & "${process.execPath}" ${args.replace(/\\"/g, '"')} & echo. & pause'`;
  const r = spawnSync("powershell", ["-NoProfile", "-Command", komut], { stdio: "inherit" });
  if (r.status !== 0) throw new Hata("Yönetici izni verilmedi (kutuda Hayır dendi ya da bu hesap yönetici değil). Hiçbir şey değişmedi. Dosyaya sağ tıklayıp 'Yönetici olarak çalıştır' deneyin.", 2);
  return true;   // iş yükseltilmiş pencerede yapıldı
}

/** Sürükle-bırak ya da yapıştırılan yolun tırnaklarını ve boşluklarını temizler. */
const yolTemizle = (s) => s.trim().replace(/^["']|["']$/g, "");

async function kaynakSec(b) {
  let yol = b.konumsal[0] ? yolTemizle(b.konumsal[0]) : "";
  if (!yol) yol = yolTemizle(await sor("Taşınacak bordro.db dosyasını buraya sürükleyip Enter'a basın (ya da yolunu yazın): "));
  if (!yol || !existsSync(yol) || !statSync(yol).isFile()) throw new Hata("Dosya bulunamadı. Hiçbir şey değişmedi.", 2);
  const ilk = readFileSync(yol).subarray(0, 16).toString("latin1");
  if (!ilk.startsWith("SQLite format 3")) throw new Hata("Bu dosya bir bordro veritabanı (SQLite) değil. Hiçbir şey değişmedi.", 2);
  yaz(`  Dosya: ${statSync(yol).size.toLocaleString("tr-TR")} bayt, son değişiklik ${statSync(yol).mtime.toLocaleString("tr-TR")} (dosyanın kendisi yalnız okunur, kopyadan çalışılır)`);
  return yol;
}

async function tasi(b) {
  const env = ortamAl();
  const TOPLAM = 6;
  adim(1, TOPLAM, "Kaynak dosya");
  const yol = await kaynakSec(b);

  adim(2, TOPLAM, "Yeni veritabanı");
  const canli = env.TT_PG_DATABASE;
  const admin0 = await yoneticiCfg(env);
  let oneri = "hrstudio";
  for (let i = 2; await dbVarMi(admin0, oneri) && i < 50; i++) oneri = `hrstudio_${i}`;   // ilk taşıma varsa ikincisi için sıradaki boş ad
  if (oneri !== "hrstudio") yaz(`  "hrstudio" zaten var; ikinci/son taşıma için "${oneri}" önerilir.`);
  const ad = (b.ayar.db ?? ((await sor(`Yeni veritabanının adı (Enter = ${oneri}): `)) || oneri)).trim();
  if (!adGecerli(ad)) throw new Hata("Ad yalnız küçük harf, rakam ve alt çizgi içerebilir (ör. hrstudio).", 2);
  if (ad === canli) throw new Hata(`"${ad}" şu an programın kullandığı veritabanı; taşıma YENİ bir ada yapılır. Hiçbir şey değişmedi.`, 2);
  if (/(^|_)(dev|ev)$/.test(ad)) throw new Hata(`"${ad}" adı deneme/ev veritabanlarına benziyor; farklı bir ad seçin. Hiçbir şey değişmedi.`, 2);
  const admin = await yoneticiCfg(env);
  if (await dbVarMi(admin, ad)) throw new Hata(`"${ad}" veritabanı zaten var; üzerine yazılmaz. Başka bir ad verin ya da eskisini kendiniz kaldırın. Hiçbir şey değişmedi.`, 3);
  if (!(await evetMi(b, `"${ad}" adlı YENİ boş veritabanı oluşturulacak (mevcut veritabanlarına dokunulmaz). Devam?`))) throw new Hata("Vazgeçildi. Hiçbir şey değişmedi.", 0);
  const uyg = uygulamaCfg(env, ad);
  await dbOlustur(admin, ad, uyg.user);
  yaz(`  "${ad}" oluşturuldu.`);

  const hedefEnv = { TT_PG_DATABASE: ad };
  const temizle = async (neden) => { try { await dbSil(admin, ad); yaz(`  ${neden} "${ad}" kaldırıldı; hiçbir veri kalmadı.`); } catch (e) { yaz(`  UYARI: "${ad}" kaldırılamadı (${e.message}); elle silin.`); } };
  try {
    adim(3, TOPLAM, "Şema kuruluyor");
    const m = npmCalistir(["run", "migrate", "-w", "@bordro/db-pg"], hedefEnv);
    if (m.status !== 0) throw new Hata(`Şema kurulamadı:\n${(m.stdout + m.stderr).slice(-1500)}`);

    adim(4, TOPLAM, "DENEME (hiçbir şey yazılmaz) — tablo sayıları, kuruş toplamları ve bordro karşılaştırması");
    const rapor = join(KOK, "kayit", `veri-al-${damga()}.json`);
    const bayr = b.ayar.anonim !== undefined || b.anonim ? ["--anonim"] : [];
    const d = npmCalistir(["run", "veri-tasi", "-w", "@bordro/server", "--", yol, ...bayr, "--rapor", rapor], hedefEnv);
    process.stdout.write(d.stdout ?? "");
    if (d.status !== 0) { process.stdout.write(d.stderr ?? ""); throw new Hata("DENEME başarısız (yukarıdaki rapora bakın). Hiçbir veri yazılmadı."); }
    yaz(`  Rapor (yalnız sayılar): ${rapor}`);
    yaz("  UYARI satırları varsa okuyun: 'sonuç farkı' = masaüstündeki kayıtlı bordro ile sunucu hesabı arasında kuruş farkı demektir.");

    adim(5, TOPLAM, "Gerçek taşıma");
    if (!(await evetMi(b, "Deneme temiz. Veriler şimdi taşınsın mı? (tek işlem; hata olursa hiçbir şey yazılmaz)"))) throw new Hata("Taşıma yapılmadı.", 0);
    const u = npmCalistir(["run", "veri-tasi", "-w", "@bordro/server", "--", yol, ...bayr, "--uygula", "--rapor", join(KOK, "kayit", `veri-al-uygula-${damga()}.json`)], hedefEnv);
    process.stdout.write(u.stdout ?? "");
    if (u.status !== 0) { process.stdout.write(u.stderr ?? ""); throw new Hata("Taşıma başarısız; işlem geri alındı (veritabanı boş)."); }

    adim(6, TOPLAM, "Kullanıcılar ve yetkiler");
    let yetkiTasindi = false;
    const kaynakDb = b.ayar["yetki-kaynak"] ?? canli;
    if (b.ayar.yetki !== "hayir" && kaynakDb && kaynakDb !== ad && (await dbVarMi(admin, kaynakDb)) && (await kaynakKullaniciSayisi(uygulamaCfg(env, kaynakDb))) > 0) {
      if (await evetMi(b, `Mevcut sunucu veritabanındaki ("${kaynakDb}") kullanıcılar, roller ve firma yetkileri bu veritabanına taşınsın mı? (parolalar aynen kalır, kimsenin hesabı yeniden açılmaz; firmalar VKN/koduyla eşleşir)`)) {
        const o = await yetkiTasi(uygulamaCfg(env, kaynakDb), uygulamaCfg(env, ad));
        yaz(`  Taşındı: ${o.kullanici} kullanıcı, ${o.rol} özel rol, ${o.grup} özel yetki grubu, ${o.kullaniciFirmaYetkisi} firma yetkisi (${o.firmaEslesen} firma eşleşti).`);
        if (o.firmaEslesmeyen.length) {
          // Firma adları yalnız ekrana yazılır; günlüğe/rapora girmez.
          yaz(`  UYARI: ${o.firmaEslesmeyen.length} firma yeni veritabanında eşleşmedi; bu firmalar için HİÇBİR yetki verilmedi (${o.kullaniciFirmaAtlanan} yetki atlandı):`);
          for (const f of o.firmaEslesmeyen) console.log(`    - ${f.kod} ${f.unvan}: ${f.kullanici} kullanıcıda atlandı`);
        }
        if (o.yetkisizKalanKullanici) yaz(`  UYARI: ${o.yetkisizKalanKullanici} kullanıcı hiçbir firmaya yetkisiz kaldı (Kullanıcılar ekranından firma verin).`);
        yetkiTasindi = o.kullanici > 0;
      }
    }
    if (!yetkiTasindi) {
      yaz("  İlk yönetici oluşturuluyor. Geçici parola YALNIZ aşağıda, bir kez görünür; yazıp saklayın (günlüğe ve rapora yazılmaz).");
      // stdio doğrudan ekrana bağlıdır: parola bu programın belleğinden/günlüğünden geçmez.
      const y = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "ilk-yonetici", "-w", "@bordro/server"], { cwd: KOK, env: { ...process.env, ...hedefEnv }, stdio: "inherit", shell: process.platform === "win32" });
      if (y.status !== 0) yaz("  UYARI: ilk yönetici oluşturulamadı; hizmet\\parola-sifirla.cmd ya da 'npm run ilk-yonetici' ile deneyin.");
    }
    yaz("");
    yaz(`TAŞIMA TAMAM: "${ad}" hazır. Program hâlâ ESKİ veritabanına bağlı; hiçbir şey değişmedi.`);
    yaz(`Şimdi programı bu veritabanına bağlamak için hizmet klasöründeki  veri-gecis.cmd  dosyasına çift tıklayın (veritabanı adı olarak "${ad}" yazın).`);
    yaz("Eski haline dönmek istenirse  veri-geri-al.cmd  dosyasına çift tıklayın.");
  } catch (e) {
    if (await dbVarMi(admin, ad)) await temizle("Hata/vazgeçme nedeniyle");
    throw e;
  }
}

/** .env.local içinde TT_PG_DATABASE satırını değiştirir (yoksa ekler); başka hiçbir satıra dokunmaz. */
function envDegistir(yeni) {
  const metin = readFileSync(ENV_YOL, "utf8");
  const satirlar = metin.split(/\r?\n/);
  let bulundu = false;
  const cikis = satirlar.map((s) => { if (/^\s*TT_PG_DATABASE\s*=/.test(s)) { bulundu = true; return `TT_PG_DATABASE=${yeni}`; } return s; });
  if (!bulundu) cikis.push(`TT_PG_DATABASE=${yeni}`);
  writeFileSync(ENV_YOL, cikis.join("\n"), "utf8");
}

async function gecis(b) {
  if (await yuksel()) return;
  const env = ortamAl();
  let ad = b.ayar.db;
  if (!ad) {
    const adaylar = (await dbListele(await yoneticiCfg(env), "hrstudio%")).filter((x) => x !== env.TT_PG_DATABASE && !/(_dev|_ev|_prova)$/.test(x));
    if (adaylar.length) yaz(`  Bağlanabilecek taşınmış veritabanları: ${adaylar.join(", ")}`);
    ad = (await sor(`Programın bağlanacağı veritabanının adı (Enter = ${adaylar.at(-1) ?? "hrstudio"}): `)) || adaylar.at(-1) || "hrstudio";
  }
  if (!adGecerli(ad)) throw new Hata("Veritabanı adı geçersiz (yalnız küçük harf, rakam, alt çizgi).", 2);
  if (ad === env.TT_PG_DATABASE) throw new Hata(`Program zaten "${ad}" veritabanını kullanıyor.`, 0);
  if (!existsSync(ENV_YOL)) throw new Hata(".env.local bulunamadı; bu araç yalnız sunucu bilgisayarında çalışır.", 2);
  if (!env.TT_YEDEK_KLASOR || !env.TT_YEDEK_PAROLA) throw new Hata("TT_YEDEK_KLASOR / TT_YEDEK_PAROLA tanımlı değil: şifreli yedek alınamadan programı yeni veritabanına bağlamam. Hiçbir şey değişmedi.", 2);
  const admin = await yoneticiCfg(env);
  if (!(await dbVarMi(admin, ad))) throw new Hata(`"${ad}" veritabanı yok. Önce taşıma yapın.`, 2);
  const TOPLAM = 5;

  adim(1, TOPLAM, `Şifreli yedek ("${ad}")`);
  const y = betik("yedek.mjs", { TT_PG_DATABASE: ad, TT_YEDEK_KOPYA_KLASOR: "" });
  yaz((y.stdout ?? "").trim());
  if (y.status !== 0) throw new Hata(`Yedek alınamadı; bağlama yapılmadı.\n${(y.stderr ?? "").slice(-800)}`);

  adim(2, TOPLAM, "Geri yükleme provası (boş geçici veritabanına)");
  const deneme = `${ad}_prova`;
  if (await dbVarMi(admin, deneme)) await dbSil(admin, deneme);
  await dbOlustur(admin, deneme, uygulamaCfg(env, ad).user);
  let prova;
  try { prova = betik("geri-yukleme-denemesi.mjs", { TT_PG_DATABASE: ad, TT_PG_DENEME_DB: deneme }); }
  finally { await dbSil(admin, deneme).catch(() => undefined); }
  yaz((prova.stdout ?? "").trim());
  if (prova.status !== 0) throw new Hata(`Geri yükleme provası başarısız; bağlama yapılmadı.\n${(prova.stderr ?? "").slice(-800)}`);

  adim(3, TOPLAM, "Onay");
  if (!(await evetMi(b, `Yedek ve prova başarılı. Program "${ad}" veritabanına BAĞLANSIN mı? (.env.local'in kopyası saklanır; "geri-al" ile eski haline dönülür; eski veritabanı silinmez)`))) throw new Hata("Bağlama yapılmadı.", 0);

  adim(4, TOPLAM, "Sunucu durdurulup bağlanıyor");
  const yedekEnv = `${ENV_YOL}.veri-al-${damga()}`;
  copyFileSync(ENV_YOL, yedekEnv);
  yaz(`  .env.local kopyası: ${yedekEnv}`);
  const durduruldu = await sunucuDurdur(env, b);
  envDegistir(ad);

  adim(5, TOPLAM, "Sunucu başlatılıp sağlık denetimi");
  if (durduruldu) await sunucuBaslat(env, b);
  const s = await saglikBekle(ortamAl(), b, ad);
  if (!s.ok) {
    yaz(`  SAĞLIK DENETİMİ BAŞARISIZ: ${s.mesaj}`);
    yaz("  Eski ayara dönülüyor...");
    copyFileSync(yedekEnv, ENV_YOL);
    if (durduruldu) { await sunucuDurdur(env, b); await sunucuBaslat(env, b); }
    throw new Hata("Bağlama geri alındı (program eski veritabanında). Ayrıntı için sunucu günlüğüne bakın.");
  }
  yaz(`  ${s.mesaj}`);
  yaz(`TAMAM: program artık "${ad}" veritabanını kullanıyor. Geri dönmek için hizmet klasöründeki veri-geri-al.cmd dosyasına çift tıklayın.`);
}

async function geriAl(b) {
  if (await yuksel()) return;
  const env = ortamAl();
  const kopyalar = readdirSync(dirname(ENV_YOL)).filter((f) => f.startsWith(`${basename(ENV_YOL)}.veri-al-`)).sort();
  if (!kopyalar.length) throw new Hata("Geri alınacak .env.local kopyası bulunamadı.", 2);
  const son = join(dirname(ENV_YOL), kopyalar.at(-1));
  if (!(await evetMi(b, `Program önceki ayara (${kopyalar.at(-1)}) döndürülsün mü? (veritabanları silinmez)`))) throw new Hata("Vazgeçildi.", 0);
  const durduruldu = await sunucuDurdur(env, b);
  copyFileSync(son, ENV_YOL);
  if (durduruldu) await sunucuBaslat(env, b);
  yaz("TAMAM: .env.local önceki haline döndü.");
}

const b = bayrakAl(process.argv.slice(2));
b.anonim = process.argv.includes("--anonim");
try {
  const komut = b.konumsal[0];
  if (komut === "gecis") await gecis(b);
  else if (komut === "geri-al") await geriAl(b);
  else await tasi(b);
} catch (e) {
  process.exitCode = sonHata(e);
} finally {
  girdiKapat();
}
