// "Eve al": şirketteki veritabanından şifreli tam paket hazırlar (paket) ya da paketi EVDE ayrı bir veritabanına açar (ac).
// Kullanım:  node scripts/eve-al.mjs paket [--klasor=<hedef>]      (şirkette)
//            node scripts/eve-al.mjs paket-ev [--klasor=<hedef>]   (evde, ev kopyasından)
//            node scripts/eve-al.mjs ac <paket klasörü> [--db=<ev veritabanı>]   (evde)
// Ev tarafı yalnız "ttpersishdb" ya da adı "_ev" ile biten veritabanına yazar (eve-ortak.mjs evDbMi); "hrstudio_dev" ve canlı veritabanına ASLA dokunmaz.
// Ortam: TT_DB_* (uygulama rolü), TT_PG_BIN, TT_BACKUP_PASSWORD (≥16; yoksa sorulur), TT_DB_ADMIN_USER/PASSWORD (yalnız "ac": veritabanı oluşturma).
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  KOK, Hata, adGecerli, adim, bayrakAl, dbAdiDegistir, dbOlustur, dbSil, dbVarMi, damga, evDbAdi, evDbMi, evetMi, girdiKapat, kimlikOlustur, ortamAl, paketOku, paketParolasi, paketTabani, evTabaniYaz,
  paketYaz, paketiYukle, pgUyumunuDenetle, programMigrasyonNo, sonHata, sor, sorgu, tabloSayilari, uygulamaCfg, yaz, yoneticiCfg, yuklemeyiDogrula, kesmeNoktasi,
} from "./eve-ortak.mjs";

const b = bayrakAl(process.argv.slice(2));
const env = ortamAl();

async function paketHazirla(evden) {
  const T = 3;
  adim(1, T + 1, "Hangi veritabanı paketlenecek?");
  // Evde: yalnız ev kopyası (evDbMi); şirkette: ayar dosyasındaki canlı veritabanı. Yanlış yönde paketlemeyi engeller; ayar dosyasına dokunulmaz.
  const db = evden ? evDbAdi(env) : env.TT_DB_NAME;
  if (!db) throw new Hata("TT_DB_NAME tanımlı değil (config/server.env).", 2);
  if (evden && !evDbMi(db)) throw new Hata(`Evde yalnız "ttpersishdb" ya da adı "_ev" ile biten kopya paketlenir (verilen: ${db}).`, 2);
  if (!evden && evDbMi(db)) throw new Hata(`Bu seçenek ŞİRKETTE kullanılır, ama veritabanı "${db}" bir ev kopyası görünüyor. Evdeyseniz ttpersis menüsünde 6 > 5'i seçin.`, 2);
  if (!evden && /_dev$/.test(db)) throw new Hata(`"${db}" bir geliştirme veritabanı görünüyor; şirket verisi paketlenmez. Şirketteki sunucu bilgisayarında çalıştırın.`, 2);
  await sorgu(uygulamaCfg(env, db), "SELECT 1").catch((e) => {
    if (e.code === "3D000") throw new Hata(`${db} adlı veritabanı bu bilgisayarda yok${evden ? " (önce ttpersis menüsü 6 > 2 ile paketi açın)" : ""}.`, 2);
    throw e;
  });
  yaz(`  PAKETLENECEK VERİTABANI: ${db}  (${evden ? "EV KOPYASI" : "ŞİRKET VERİSİ"})`);
  if (!(await evetMi(b, "  Doğru mu? Devam edeyim mi?"))) throw new Hata("Vazgeçildi; hiçbir şey yapılmadı.", 5);
  adim(2, T + 1, "Paket parolası");
  const parola = await paketParolasi(env);
  if (!parola || parola.length < 16) throw new Hata("Paket parolası en az 16 karakter olmalı. Bu parolayı karşı tarafta da gireceksiniz; bir yere not edin (pakete YAZILMAZ).", 2);

  adim(3, T + 1, "Paket klasörü");
  const taban = resolve(b.ayar.klasor || (await sor(`Paket nereye yazılsın? (ör. USB belleğin klasörü) [Enter = ${join(KOK, "eve-paketleri")}]: `)) || join(KOK, "eve-paketleri"));
  const hedef = join(taban, `eve-${damga()}`);
  if (existsSync(hedef)) throw new Hata(`Klasör zaten var: ${hedef}`, 2);
  mkdirSync(hedef, { recursive: true });
  yaz(`  Paket klasörü: ${hedef}`);

  adim(4, T + 1, "Şifreli yedek + kimlik dosyası hazırlanıyor (birkaç dakika sürebilir)");
  let kimlik;
  try { kimlik = await paketYaz(env, { db, klasor: hedef, parola }); }
  catch (e) { throw e; }
  yaz("\nPAKET HAZIR.");
  yaz(`  Klasör     : ${hedef}`);
  yaz(`  Paket no   : ${kimlik.paketKimligi}`);
  yaz(`  Şema no    : ${kimlik.migrasyonNo}   Denetim izi son kayıt: ${kimlik.denetimSonId}`);
  yaz("\nÖNEMLİ:");
  yaz("  1) Paket alındıktan sonra ŞİRKETTE veri girişi yapılmamalı (geri koyarken şirkette değişiklik görülürse işlem DURUR).");
  yaz("  2) Paket parolasını evde gireceksiniz; paketin içinde yoktur.");
  yaz("  3) Paket gerçek veri içerir: USB belleği yanınızdan ayırmayın, işiniz bitince silin.");
  return hedef;
}

async function evdeAc() {
  const T = 6;
  adim(1, T, "Paket okunuyor ve doğrulanıyor");
  const klasor = b.konumsal[1] || (await sor("Paket klasörü (içinde kimlik.json olan): "));
  const paket = paketOku(klasor);
  const k = paket.kimlik;
  yaz(`  Paket no: ${k.paketKimligi}  (alındığı tarih: ${k.tarih}, bilgisayar: ${k.bilgisayar})`);
  yaz(`  Şema no : ${k.migrasyonNo}, denetim izi son kayıt: ${k.denetimSonId}`);

  const hedef = (b.ayar.db || evDbAdi(env)).trim();
  if (!adGecerli(hedef)) throw new Hata(`Geçersiz veritabanı adı: ${hedef}`, 2);
  if (!evDbMi(hedef)) throw new Hata(`Güvenlik: ev veritabanının adı "ttpersishdb" olmalı ya da "_ev" ile bitmeli (verilen: ${hedef}). Şirketteki/geliştirme veritabanlarına dokunulmaz.`, 2);
  yaz(`  Hedef (ev) veritabanı: ${hedef}`);

  adim(2, T, "Program ve PostgreSQL uyumu");
  const programMig = await programMigrasyonNo();
  if (k.migrasyonNo > programMig) throw new Hata(`Paketin şema no'su (${k.migrasyonNo}) bu bilgisayardaki programdan (${programMig}) YENİ. Önce evdeki programı güncelleyin (git pull + npm install).`, 2);
  const admin = await yoneticiCfg(env);
  await sorgu(admin, "SELECT 1");
  const u = await pgUyumunuDenetle(env, k, admin);
  yaz(`  Şema uyumlu (paket ${k.migrasyonNo} ≤ program ${programMig}); pg_restore ${u.restoreSurum}, sunucu ${u.hedefMajor}`);
  const parola = await paketParolasi(env);

  adim(3, T, "Hedef veritabanı");
  const uyg = env.TT_DB_USER;
  if (!uyg) throw new Hata("TT_DB_USER tanımlı değil (config/server.env).", 2);
  const geciciAd = `${hedef}_gecici`;
  if (!evDbMi(hedef) || geciciAd.length > 62) throw new Hata("Veritabanı adı çok uzun.", 2);
  if (await dbVarMi(admin, hedef)) {
    const say = await tabloSayilari(uygulamaCfg(env, hedef)).catch(() => null);
    const dolu = say && Object.entries(say).some(([t, n]) => t !== "sema_surumu" && n > 0);
    if (dolu) {
      yaz(`  UYARI: ${hedef} içinde veri var; üstüne yazılırsa mevcut ev verisi silinir.`);
      if (!(await evetMi(b, "  Önce yedeğini alıp üzerine yazayım mı?"))) throw new Hata("Vazgeçildi; hiçbir şey değiştirilmedi.", 5);
      const yedekKlasor = join(resolve(paket.klasor, ".."), `ev-eski-${damga()}`);
      mkdirSync(yedekKlasor, { recursive: true });
      await paketYaz(env, { db: hedef, klasor: yedekKlasor, parola });
      yaz(`  Eski ev verisi yedeklendi: ${yedekKlasor}`);
    }
  }
  if (await dbVarMi(admin, geciciAd)) await dbSil(admin, geciciAd);

  adim(4, T, "Paket geçici veritabanına yükleniyor ve doğrulanıyor");
  await dbOlustur(admin, geciciAd, uyg);
  try {
    await paketiYukle(env, paket, parola, geciciAd);
    await yuklemeyiDogrula(env, geciciAd, k);
    yaz("  Doğrulama tamam (şema, denetim izi, tüm tablo satır sayıları paketle aynı).");
    kesmeNoktasi("ev-yuklendi");
  } catch (e) { await dbSil(admin, geciciAd).catch(() => undefined); throw e; }

  adim(5, T, `${hedef} yerine konuyor`);
  try {
    if (await dbVarMi(admin, hedef)) await dbSil(admin, hedef);
    await dbAdiDegistir(admin, geciciAd, hedef);
  } catch (e) { await dbSil(admin, geciciAd).catch(() => undefined); throw e; }

  adim(6, T, "Son kontrol");
  await yuklemeyiDogrula(env, hedef, k);
  await evTabaniYaz(env, hedef, paketTabani(k));
  const yeni = await kimlikOlustur(env, hedef);
  yaz("\nEVDE AÇILDI.");
  yaz(`  Veritabanı: ${hedef}  (şema ${yeni.migrasyonNo}, denetim izi son kayıt ${yeni.denetimSonId})`);
  yaz("\nSıradaki adımlar (evdeki bilgisayarda):");
  yaz("  1) Program klasöründe 'npm run ev' çalıştırın (ayar dosyasına dokunmanız gerekmez).");
  yaz("  2) Çalışmanız bitince ttpersis menüsü 6 > 5 ile paket hazırlayıp şirkette 6 > 3 ile geri koyun.");
  return hedef;
}

try {
  let mod = b.konumsal[0];
  if (!mod) {
    yaz("Ne yapmak istiyorsunuz?\n  [1] ŞİRKETTE: evde çalışmak için paket hazırla\n  [2] EVDE: şirketten getirdiğim paketi aç\n  [3] EVDE: yaptığım değişiklikleri şirkete götürmek için paket hazırla");
    const c = await sor("Seçiminiz (1/2/3): ");
    mod = c === "1" ? "paket" : c === "2" ? "ac" : c === "3" ? "paket-ev" : "";
    b.konumsal[0] = mod;
  }
  if (mod === "paket") await paketHazirla(false);
  else if (mod === "paket-ev") await paketHazirla(true);
  else if (mod === "ac") await evdeAc();
  else throw new Hata("Bilinmeyen seçenek (paket | paket-ev | ac).", 2);
} catch (e) { process.exitCode = sonHata(e); }
finally { girdiKapat(); }
