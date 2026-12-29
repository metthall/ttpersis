// Evde ⇄ şirkette veritabanı taşıma: "gonder" (evde, veritabanını Google Drive klasörüne tek dosya olarak yazar; varsa üzerine yazar)
// ve "al" (şirkette, o dosyayı mevcut veritabanının yerine koyar). "geri": son "al"dan önceki veritabanını yerine koyar (menü 9 > 13 ve 14).
// Kullanım: node scripts/db-tasi.mjs gonder|al|geri [--evet] [--sunucu-yok] [--klasor=<yol>] [--db=<ad>]
// Klasör ve veritabanı adı ilk çalışmada sorulur, depo kökündeki .db-tasi.json dosyasına yazılır (git'e girmez; parola içermez).
// "al": dosya GEÇİCİ veritabanına yüklenip doğrulanır, sunucu durur, mevcut veritabanı "<ad>_eski_<tarih>" adıyla SAKLANIR (silinmez), geçici olan yerine konur, sunucu başlar.
// "al" yerine koymadan önce eksik göçleri geçici veritabanında uygular. --yalniz-admin (menü 9 > 13 verir): dosyadaki hesaplar alınmaz, yalnız bu sunucudaki admin kalır.
// Ortam: TT_DB_* (config/server.env), TT_PG_BIN, TT_DB_ADMIN_USER/PASSWORD (yalnız "al").
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  KOK, Hata, adGecerli, adim, bayrakAl, damga, dbAdiDegistir, dbListele, dbOlustur, dbSil, dbVarMi, evetMi, girdiKapat, kimlikOlustur, ortamAl, pgUyumunuDenetle,
  programMigrasyonNo, saglikBekle, sayilarFarki, sonHata, sor, sorgu, sunucuBaslat, sunucuDurdur, tabloSayilari, uygulamaCfg, veriDegisikligi, yaz, yoneticiCfg,
} from "./eve-ortak.mjs";
import pg from "pg";
import { pgBin, pgOrtami } from "./yedek-ortak.mjs";

const b = bayrakAl(process.argv.slice(2));
const env = ortamAl();
const YALNIZ_ADMIN = process.argv.includes("--yalniz-admin");
const AYAR = process.env.TT_DB_TASI_AYAR || join(KOK, ".db-tasi.json");   // ortam değişkeni yalnız testler içindir
const DOSYA = "ttpersis_dump_org.dump";
const KUNYE = "ttpersis_dump_org.kunye.json";
const ESKI_DOSYA = "hrstudio-db.dump";   // ilk sürümdeki ad: ARTIK ALINMAZ, silinmez (Drive'da kalırsa kullanıcı siler)

/** --yalniz-admin: gelen verinin değil bu sunucunun ayarı geçerli kalır (yedek saati, cihaz onayı, dış API). Burada yoksa gelen de silinir. */
const BURADA_KALAN_AYARLAR = ["backup.%", "access.%", "api.%"];
/** --yalniz-admin: yalnız hesaba/oturuma ait satırlar; eski hesaplarla birlikte gelmez. Üyelikler admin'de toplanır. */
const HESAP_TABLOLARI = ["kullanici", "oturum", "kullanici_firma", "kullanici_grup", "donem_kilidi", "google_oauth_durum", "calisma_kanal_okuma", "calisma_alani_uye", "calisma_kanal_uye"];

/** Eksik göçleri verilen veritabanına uygular (uygulama rolüyle). Hata olursa çağıran geçici veritabanını siler. */
function gocUygula(db) {
  const ek = Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith("TT_") && v !== undefined));
  try {
    execFileSync(process.execPath, [join(KOK, "node_modules", "tsx", "dist", "cli.mjs"), join(KOK, "packages", "db-pg", "src", "cli.ts"), "migrate"],
      { env: { ...process.env, ...ek, TT_DB_NAME: db }, stdio: ["ignore", "ignore", "inherit"] });
  } catch { throw new Hata("Gelen verinin tabloları bu programın sürümüne getirilemedi. Mevcut veriye dokunulmadı.", 2); }
}

/**
 * --yalniz-admin: gelen verideki bütün kullanıcı hesapları çıkarılır, yalnız BU sunucudaki "admin" hesabı (parolasıyla) kalır.
 * Eski hesaplara bağlı iş kayıtları silinmez, admin'e bağlanır; denetim izindeki ve kayıtlardaki kullanıcı ADLARI metindir, olduğu gibi kalır.
 * Tek işlemde yapılır: bağlanamayan bir kayıt çıkarsa hiçbiri yapılmaz ve aktarım durur.
 */
async function yalnizAdmin(kaynakDb, hedefDb) {
  const kaynak = uygulamaCfg(env, kaynakDb);
  const a = (await sorgu(kaynak, "SELECT ad_soyad, parola_ozeti, parola_degistirmeli FROM kullanici WHERE kullanici_adi = 'admin' AND aktif AND rol_kod = 'YONETICI'"))[0];
  if (!a) throw new Hata("Bu sunucuda açık bir 'admin' hesabı yok; aktarımdan sonra kimse giremezdi. Hiçbir şey değiştirilmedi.", 2);
  const ayarlar = await sorgu(kaynak, "SELECT anahtar, deger FROM ayar WHERE anahtar LIKE ANY($1)", [BURADA_KALAN_AYARLAR]);
  const cihazVar = (await sorgu(kaynak, "SELECT to_regclass('public.cihaz') IS NOT NULL AS v"))[0].v;
  const cihazlar = cihazVar ? (await sorgu(kaynak, "SELECT coalesce(json_agg(c), '[]')::text AS j FROM cihaz c"))[0].j : null;
  const c = new pg.Client({ ...uygulamaCfg(env, hedefDb), connectionTimeoutMillis: 10_000 });
  await c.connect();
  try {
    await c.query("BEGIN");
    const eski = (await c.query("SELECT id FROM kullanici")).rows.map((r) => r.id);
    await c.query("UPDATE kullanici SET kullanici_adi = 'eski-' || id WHERE kullanici_adi = 'admin'");
    const id = (await c.query("INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, parola_degistirmeli, rol_kod, tum_firmalar) VALUES ('admin', $1, $2, $3, 'YONETICI', TRUE) RETURNING id", [a.ad_soyad, a.parola_ozeti, a.parola_degistirmeli])).rows[0].id;
    await c.query("INSERT INTO calisma_alani_uye (alan_id, kullanici_id, yetki) SELECT alan_id, $1, CASE WHEN bool_or(yetki = 'DUZENLE') THEN 'DUZENLE' ELSE 'GORUNTULE' END FROM calisma_alani_uye GROUP BY alan_id", [id]);
    await c.query("INSERT INTO calisma_kanal_uye (kanal_id, kullanici_id) SELECT DISTINCT kanal_id, $1::bigint FROM calisma_kanal_uye", [id]);
    // Kullanıcı başına tek belge: en yenisinin üstüne ötekilerin çalışma alanları eklenir
    const belgeler = (await c.query("SELECT icerik FROM maas_calisma ORDER BY guncelleme DESC, kullanici_id")).rows.map((r) => JSON.parse(r.icerik));
    if (belgeler.some((b) => !Array.isArray(b?.alanlar))) throw new Hata("Maaş çalışmalarından birinin biçimi tanınmadı.", 2);
    if (belgeler.length) {
      const icerik = JSON.stringify({ ...belgeler[0], alanlar: belgeler.flatMap((b) => b.alanlar) });
      await c.query("INSERT INTO maas_calisma (kullanici_id, icerik, boyut) VALUES ($1, $2, $3)", [id, icerik, Buffer.byteLength(icerik, "utf8")]);
      await c.query("DELETE FROM maas_calisma WHERE kullanici_id = ANY($1)", [eski]);
    }
    const baglar = (await c.query(`SELECT k.conrelid::regclass::text AS tablo, quote_ident(s.attname) AS sutun FROM pg_constraint k JOIN pg_attribute s ON s.attrelid = k.conrelid AND s.attnum = k.conkey[1]
      WHERE k.contype = 'f' AND k.confrelid = 'kullanici'::regclass`)).rows;
    for (const b of baglar) {
      if (HESAP_TABLOLARI.includes(b.tablo)) await c.query(`DELETE FROM ${b.tablo} WHERE ${b.sutun} = ANY($1)`, [eski]);
      else await c.query(`UPDATE ${b.tablo} SET ${b.sutun} = $1 WHERE ${b.sutun} = ANY($2)`, [id, eski]);
    }
    await c.query("DELETE FROM kullanici WHERE id = ANY($1)", [eski]);
    await c.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, olay, yeni) VALUES ('db-tasi', 'kullanici', $1, 'EKLE', 'YALNIZ_ADMIN_AKTARIMI', jsonb_build_object('kullanici_adi', 'admin', 'gelmeyen_hesap', $2::int))", [id, eski.length]);

    await c.query("DELETE FROM ayar WHERE anahtar LIKE ANY($1)", [BURADA_KALAN_AYARLAR]);
    for (const r of ayarlar) await c.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2)", [r.anahtar, r.deger]);
    if (cihazlar) {   // onaylı bilgisayarlar da burada kalır, yoksa aktarımdan sonra hepsi yeniden onay beklerdi
      await c.query("DELETE FROM cihaz");
      await c.query("INSERT INTO cihaz SELECT * FROM json_populate_recordset(NULL::cihaz, $1::json)", [cihazlar]);
      await c.query("SELECT setval(pg_get_serial_sequence('cihaz', 'id'), (SELECT coalesce(max(id), 0) + 1 FROM cihaz), false)");
    }
    await c.query("COMMIT");
    yaz(`  Hesaplar: dosyadaki ${eski.length} hesap alınmadı; yalnız bu sunucudaki 'admin' kaldı, parolası aynı. Onlara bağlı iş kayıtları admin'e geçti.`);
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e instanceof Hata ? e : new Hata(`Eski hesaplar çıkarılamadı (${e.table ?? e.code ?? "beklenmeyen hata"}). Mevcut veriye dokunulmadı.`, 2);
  } finally { await c.end().catch(() => undefined); }
}

const ozet = (yol) => new Promise((ok, hata) => { const h = createHash("sha256"); createReadStream(yol).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", hata); });
const ayarOku = () => { try { return JSON.parse(readFileSync(AYAR, "utf8")); } catch { return {}; } };

async function ayarlariAl() {
  const kayit = ayarOku();
  let klasor = b.ayar.klasor || kayit.klasor;
  if (!klasor) {
    yaz("Google Drive'daki taşıma klasörünün tam yolu gerekiyor (ör. G:\\Drive'ım\\HRStudio-tasima). Bir kez sorulur, sonra hatırlanır.");
    klasor = await sor("Klasör yolu: ");
  }
  klasor = resolve(klasor.replace(/^"|"$/g, ""));
  if (/\.lnk$/i.test(klasor) && existsSync(klasor)) {   // paylaşılan klasör kısayol dosyası olarak verildiyse gerçek klasöre çöz
    try {
      klasor = execFileSync("powershell", ["-NoProfile", "-Command", "(New-Object -ComObject WScript.Shell).CreateShortcut($args[0]).TargetPath", klasor], { encoding: "utf8" }).trim() || klasor;
      yaz(`  Kısayol gerçek klasöre çözüldü: ${klasor}`);
    } catch { throw new Hata("Kısayol (.lnk) çözülemedi; klasörün gerçek yolunu (ör. G:\\.shortcut-targets-by-id\\...) ya da Drive'ım altındaki kısayol klasörünü yazın.", 2); }
  }
  if (!existsSync(klasor)) throw new Hata(`Klasör bulunamadı: ${klasor}\n  Google Drive uygulamasının açık ve klasörün bu bilgisayarda göründüğünden emin olun (ya da .db-tasi.json dosyasını silip yolu yeniden girin).`, 2);
  let db = (b.ayar.db || kayit.db || env.TT_DB_NAME || "").trim();
  if (!db) db = (await sor("Veritabanı adı [ttpersis_main]: ")) || "ttpersis_main";
  if (!adGecerli(db)) throw new Hata(`Geçersiz veritabanı adı: ${db}`, 2);
  writeFileSync(AYAR, JSON.stringify({ ...kayit, klasor, db }, null, 2));
  return { klasor, db };
}

async function gonder() {
  const T = 3;
  adim(1, T, "Ayarlar");
  const { klasor, db } = await ayarlariAl();
  yaz(`  Veritabanı: ${db}\n  Hedef klasör: ${klasor}`);
  await sorgu(uygulamaCfg(env, db), "SELECT 1").catch((e) => {
    if (e.code === "3D000") throw new Hata(`${db} adlı veritabanı bu bilgisayarda yok.`, 2);
    throw e;
  });

  const hedef = join(klasor, DOSYA);
  // Drive'da bu bilgisayarın bilmediği (ne gönderdiği ne aldığı) bir dosya varsa, üzerine yazmak başka bilgisayardaki yeni işi ezebilir.
  if (existsSync(join(klasor, KUNYE))) {
    let eskiK = null;
    try { eskiK = JSON.parse(readFileSync(join(klasor, KUNYE), "utf8")); } catch { /* bozuk künye: aşağıda uyarılır */ }
    const bilinen = ayarOku().son?.paketKimligi;
    if (!eskiK || eskiK.paketKimligi !== bilinen) {
      yaz(`\n  UYARI: Drive'daki mevcut dosya bu bilgisayarın göndermediği/almadığı bir dosya: ${eskiK ? `${eskiK.bilgisayar} bilgisayarından, ${new Date(eskiK.tarih).toLocaleString("tr-TR")}` : "künyesi okunamıyor"}.`);
      yaz("  Üzerine yazarsanız o dosyadaki veri Drive'dan silinir (diğer bilgisayarda henüz alınmadıysa kaybolur).");
      if (!(await evetMi(b, "  Yine de üzerine yazayım mı?"))) throw new Hata("Vazgeçildi; Drive'daki dosya değişmedi. Önce diğer bilgisayarda db-al.cmd ile o dosyayı alın.", 5);
    }
  }
  adim(2, T, "Veritabanı dosyaya yazılıyor (birkaç dakika sürebilir)");
  // Drive'a yazma: yerel geçici dosyaya dök, sonra VAR OLAN dosyanın üzerine kopyala (aynı dosya, yeni sürüm). Sil-yeniden adlandır yapılmaz:
  // klasör başka hesapla paylaşılıp dosyanın sahibi öbür hesapsa silme yetkisi olmayabilir, yeniden adlandırma aynı adlı ikinci dosya doğurabilir.
  // Kopya sürerken künye (SHA-256 + boyut) henüz ESKİ dosyayı anlattığı için alan taraf yarım dosyayı reddeder; künye en son yazılır.
  const yerel = join(tmpdir(), `ttpersis_dump_org-${damga()}.dump`);
  const kimlik = { ...(await kimlikOlustur(env, db)), paketKimligi: `${damga()}-${randomBytes(4).toString("hex")}` };
  try {
    execFileSync(pgBin(env, "pg_dump"), ["--format=custom", "--no-owner", "--no-privileges", "--file", yerel], { env: pgOrtami(env, db), stdio: ["ignore", "ignore", "inherit"] });
    execFileSync(pgBin(env, "pg_restore"), ["--list", yerel], { stdio: ["ignore", "ignore", "inherit"] });   // okunabiliyor mu
    const sonra = await kimlikOlustur(env, db);
    if (sonra.denetimSonId !== kimlik.denetimSonId) throw new Hata("Dosya yazılırken veritabanında değişiklik oldu. Programı kapatıp yeniden deneyin.", 3);
    const boyut = statSync(yerel).size, o = await ozet(yerel);
    try { copyFileSync(yerel, hedef); }
    catch (e) { throw new Hata(`Drive klasörüne yazılamadı (${e.code || e.message}). Klasörde düzenleme yetkiniz olmalı; Drive uygulaması açık mı, dosya başka yerde kilitli mi kontrol edin.`, 2); }
    if ((await ozet(hedef)) !== o) throw new Hata("Drive'a yazılan dosya yerel dosyayla aynı çıkmadı; yeniden deneyin.", 2);
    writeFileSync(join(klasor, KUNYE), JSON.stringify({ ...kimlik, dosya: DOSYA, boyut, ozet: o }, null, 2));
  } finally { rmSync(yerel, { force: true }); }

  writeFileSync(AYAR, JSON.stringify({ ...ayarOku(), son: { paketKimligi: kimlik.paketKimligi, tarih: kimlik.tarih, denetimSonId: kimlik.denetimSonId } }, null, 2));   // bundan sonraki değişiklikler "yeni iş" sayılır
  adim(3, T, "Bitti");
  yaz(`\nGÖNDERİLDİ: ${hedef}  (${(statSync(hedef).size / 1048576).toFixed(1)} MB)`);
  yaz(`  Şema no ${kimlik.migrasyonNo}, denetim izi son kayıt ${kimlik.denetimSonId}.`);
  yaz("  ÖNEMLİ: Evden çıkmadan Google Drive'ın dosyayı yüklemesini bekleyin (Drive simgesinde \"güncel\" yazmalı).");
}

async function al() {
  const T = 8;
  adim(1, T, "Ayarlar ve dosya");
  const { klasor, db } = await ayarlariAl();
  const dosya = join(klasor, DOSYA);
  if (!existsSync(dosya) && existsSync(join(klasor, ESKI_DOSYA))) {
    throw new Hata(`Klasörde yalnız eski adlı dosya var (${ESKI_DOSYA}); güvenlik için alınmaz. Evde db-gonder.cmd'yi çalıştırın (${DOSYA} adıyla yazar). Eski dosyayı siz silebilirsiniz.`, 2);
  }
  if (!existsSync(dosya)) throw new Hata(`Dosya bulunamadı: ${dosya}\n  Evde db-gonder.cmd çalıştırıldı mı? Drive'ın dosyayı bu bilgisayara indirdiğinden (eşitlendiğinden) emin olun.`, 2);
  let k;
  try { k = JSON.parse(readFileSync(join(klasor, KUNYE), "utf8")); } catch (e) {
    throw new Hata(`${e.code === "ENOENT" ? "Künye dosyası bulunamadı" : "Künye dosyası okunamıyor"} (${KUNYE}). Drive eşitlemesinin bitmesini bekleyip yeniden deneyin; sorun sürerse evde db-gonder.cmd'yi yeniden çalıştırın.`, 2);
  }
  if (!k || typeof k !== "object" || !k.paketKimligi || !k.tarih || !Number.isFinite(k.boyut) || !Number.isFinite(k.migrasyonNo)) throw new Hata(`Künye dosyası eksik ya da bozuk (${KUNYE}). Evde db-gonder.cmd'yi yeniden çalıştırın.`, 2);
  if (statSync(dosya).size !== k.boyut) throw new Hata(`Dosya boyutu künyedekiyle uyuşmuyor (${statSync(dosya).size} ≠ ${k.boyut}); Drive eşitlemesi bitmemiş olabilir. Biraz bekleyip yeniden deneyin.`, 2);
  if (k.ozet && (await ozet(dosya)) !== k.ozet) throw new Hata("Dosya künyeyle uyuşmuyor (bozuk, yarım inmiş ya da künyeden farklı sürüm). Drive eşitlemesinin bitmesini bekleyip yeniden deneyin.", 2);
  const son = ayarOku().son;
  if (son && (son.paketKimligi === k.paketKimligi || new Date(k.tarih) <= new Date(son.tarih))) {
    throw new Hata(`Drive'daki dosya zaten alınmış ya da daha eski (${new Date(k.tarih).toLocaleString("tr-TR")}; en son alınan: ${new Date(son.tarih).toLocaleString("tr-TR")}). Evde db-gonder.cmd çalıştırılmamış ya da Drive henüz yeni dosyayı indirmemiş.`, 2);
  }
  yaz(`  Dosya: ${dosya}\n  DOSYA: ${k.bilgisayar} bilgisayarından, ${new Date(k.tarih).toLocaleString("tr-TR")} tarihinde gönderilmiş (kaynak veritabanı: ${k.kaynakVeritabani}).`);
  yaz(`  Şema no ${k.migrasyonNo}, denetim izi son kayıt ${k.denetimSonId}`);
  yaz(`  Üzerine yazılacak şirket veritabanı: ${db}`);

  adim(2, T, "Sürüm uyumu");
  const programMig = await programMigrasyonNo();
  if (k.migrasyonNo > programMig) throw new Hata(`Dosyanın şema no'su (${k.migrasyonNo}) bu bilgisayardaki programdan (${programMig}) YENİ. Önce guncelle.cmd ile programı güncelleyin.`, 2);
  const admin = await yoneticiCfg(env);
  await sorgu(admin, "SELECT 1");
  const u = await pgUyumunuDenetle(env, k, admin);
  yaz(`  Şema uyumlu (dosya ${k.migrasyonNo} ≤ program ${programMig}); pg_restore ${u.restoreSurum}, sunucu ${u.hedefMajor}`);
  if (k.migrasyonNo < programMig) yaz("  Not: dosya program şemasından eski; tablolar yerine koymadan önce güncellenecek.");

  adim(3, T, "Onay");
  let varMi = await dbVarMi(admin, db);
  if (YALNIZ_ADMIN && !varMi) throw new Hata(`"${db}" veritabanı yok; korunacak 'admin' hesabı bulunamadı. Hiçbir şey değiştirilmedi.`, 2);
  if (varMi) {
    const cfg = uygulamaCfg(env, db);
    const sonId = await sorgu(cfg, "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi").then((r) => Number(r[0].n), (e) => { if (e.code === "42P01") return null; throw e; });
    if (sonId === null) {
      yaz(`  "${db}" veritabanı var ama içinde program tabloları yok (boş); yedeklenecek veri yok, üzerine yüklenecek.`);
      await dbSil(admin, db);
      varMi = false;
    }
  }
  if (varMi) {
    const cfg = uygulamaCfg(env, db);
    const sonId = Number((await sorgu(cfg, "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi"))[0].n);
    yaz(`  Şirketteki mevcut veri: denetim izi son kayıt ${sonId} (evden gelen: ${k.denetimSonId}).`);
    if (son) {
      // Son taşımadan beri şirkette veri girildi mi? Girildiyse üzerine yazmak o işleri kaybettirir: dur.
      const d = await veriDegisikligi(cfg, son.denetimSonId);
      if (d.toplam > 0) {
        yaz(`\nŞİRKETTE VERİ DEĞİŞMİŞ: son taşımadan beri ${d.toplam} değişiklik kaydı var. İŞLEM DURDURULDU, hiçbir şey değiştirilmedi.`);
        for (const t of d.tablolar) yaz(`    ${t.tablo}: ${t.adet} değişiklik (son: ${new Date(t.son).toLocaleString("tr-TR")})`);
        throw new Hata("Şirkette veri değişmiş olduğu için işlem durduruldu. Değişiklikleri not edin; evdeki veriyi yeniden hazırlamadan üzerine yazmayın.", 3);
      }
      yaz("  Şirkette son taşımadan beri veri değişikliği yok.");
    } else {
      yaz("  UYARI: Bu bilgisayarda daha önce taşıma yapılmamış; şirketteki verinin evdekinden yeni olup olmadığı denetlenemiyor.");
      yaz("  Şirketteki veri \"_eski_\" adıyla saklanır, ama şirkette girilmiş ve evde olmayan iş varsa programda görünmez olur.");
      if (!(await evetMi(b, "  Şirkette evde olmayan yeni veri YOK, devam edeyim mi?"))) throw new Hata("Vazgeçildi; hiçbir şey değiştirilmedi.", 5);
    }
  }
  yaz(`  Mevcut "${db}" yerine evden gelen veri konacak. Mevcut veri silinmez: "${db}_eski_<tarih>" adıyla saklanır.`);
  yaz("  Bu sırada sunucu birkaç dakika kapanır: herkesin programdan çıktığından emin olun.");
  if (!(await evetMi(b, "  Devam edeyim mi?"))) throw new Hata("Vazgeçildi; hiçbir şey değiştirilmedi.", 5);

  if (varMi) {
    const yk = join(env.TT_BACKUP_DIR?.trim() || join(KOK, "kayit"), "db-tasi-oncesi");
    mkdirSync(yk, { recursive: true });
    const yedek = join(yk, `${db}-${damga()}.dump`);
    execFileSync(pgBin(env, "pg_dump"), ["--format=custom", "--no-owner", "--no-privileges", "--file", yedek], { env: pgOrtami(env, db), stdio: ["ignore", "ignore", "inherit"] });
    execFileSync(pgBin(env, "pg_restore"), ["--list", yedek], { stdio: ["ignore", "ignore", "inherit"] });   // okunabiliyor mu
    if (statSync(yedek).size < 1024) throw new Hata("Şirket verisinin yedeği boş görünüyor; işlem durduruldu.", 4);
    yaz(`  Şirket verisinin yedeği alındı ve doğrulandı: ${yedek}`);
  }
  adim(4, T, "Dosya GEÇİCİ veritabanına yükleniyor ve doğrulanıyor (mevcut veriye dokunulmaz)");
  const t = damga(), gecici = `${db}_gecici_${t}`, eski = `${db}_eski_${t}`;
  if (gecici.length > 62) throw new Hata("Veritabanı adı çok uzun.", 2);
  await dbOlustur(admin, gecici, env.TT_DB_USER);
  try {
    try {
      execFileSync(pgBin(env, "pg_restore"), ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--exit-on-error", "--dbname", gecici, dosya], { env: pgOrtami(env, gecici), stdio: ["ignore", "ignore", "inherit"] });
    } catch { throw new Hata("Drive'daki dosya veritabanına yüklenemedi (bozuk ya da yarım olabilir). Şirket verisine dokunulmadı. Drive eşitlemesini bekleyip yeniden deneyin; sürerse evde db-gonder.cmd'yi yeniden çalıştırın.", 2); }
    const cfg = uygulamaCfg(env, gecici);
    const fark = sayilarFarki(k.sayilar, await tabloSayilari(cfg));
    if (fark.length) throw new Hata(`Yüklenen veri künyeyle uyuşmuyor: ${fark.slice(0, 5).join("; ")}`);
    yaz(`  Doğrulama tamam: ${Object.keys(k.sayilar).length} tablonun satır sayıları dosyayı gönderen bilgisayardakiyle aynı.`);
    if (k.migrasyonNo < programMig) { gocUygula(gecici); yaz(`  Tablolar güncellendi: şema ${k.migrasyonNo} -> ${programMig}.`); }
    if (YALNIZ_ADMIN) await yalnizAdmin(db, gecici);
    // Göç yalnız ekler, hesap adımı yalnız hesap satırlarını çıkarır: başka hiçbir tablo kaybolmamalı, hiçbir satır eksilmemeli (maaş çalışmaları tek belgede birleşir)
    const haric = new Set(["oturum", "donem_kilidi", ...(YALNIZ_ADMIN ? [...HESAP_TABLOLARI, "maas_calisma", "ayar"] : [])]);
    const sonra = await tabloSayilari(cfg);
    const eksilen = Object.entries(k.sayilar).filter(([ad, n]) => !haric.has(ad) && !((sonra[ad] ?? -1) >= n)).map(([ad]) => ad);
    if (eksilen.length) throw new Hata(`Hazırlık sırasında satır eksildi: ${eksilen.slice(0, 5).join(", ")}. Mevcut veriye dokunulmadı.`);
    yaz("  Son denetim tamam: hiçbir iş tablosunda satır eksilmedi.");
    for (const [ad, baslik] of [["firma", "firma"], ["personel", "personel"], ["bordro_donemi", "bordro dönemi"], ["bordro_satiri", "bordro satırı"]]) {
      yaz(`    ${baslik}: ${Number((await sorgu(cfg, `SELECT count(*) AS n FROM ${ad}`))[0].n).toLocaleString("tr-TR")}`);
    }
  } catch (e) { await dbSil(admin, gecici).catch(() => undefined); throw e; }

  const eskiAyar = ayarOku();   // başarısız denemede "son" eski değerine döner (yoksa aynı dosya bir daha alınamazdı)
  const sonuGeriAl = () => { try { writeFileSync(AYAR, JSON.stringify(eskiAyar, null, 2)); } catch { /* ayar yazılamazsa taşıma sonucunu etkilemez */ } };
  adim(5, T, "Sunucu durduruluyor");
  let durduruldu = false, degisti = false;
  try {
    durduruldu = await sunucuDurdur(env, b);
    adim(6, T, "Veritabanları değiştiriliyor");
    if (varMi) { await dbAdiDegistir(admin, db, eski); degisti = true; }
    await dbAdiDegistir(admin, gecici, db);
    writeFileSync(AYAR, JSON.stringify({ ...ayarOku(), son: { paketKimligi: k.paketKimligi, tarih: k.tarih, denetimSonId: Number((await sorgu(uygulamaCfg(env, db), "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi"))[0].n) } }, null, 2));   // sunucu açılmadan önceki nokta
    await sorgu(uygulamaCfg(env, db), "UPDATE oturum SET sonlandirma = now(), sonlandiran = 'db-tasi' WHERE sonlandirma IS NULL").catch(() => undefined);
  } catch (e) {
    try {
      if (degisti) {
        if (await dbVarMi(admin, db)) await dbAdiDegistir(admin, db, `${db}_basarisiz_${t}`);
        await dbAdiDegistir(admin, eski, db);
        yaz("  Eski veritabanı geri yerine kondu.");
      }
      sonuGeriAl();
      await dbSil(admin, gecici).catch(() => undefined);
      if (durduruldu) await sunucuBaslat(env, b);
    } catch (e2) { yaz(`  Geri alma sırasında hata: ${e2.message}`); }
    throw e;
  }

  adim(7, T, "Sunucu başlatılıyor ve sağlık denetimi yapılıyor");
  await sunucuBaslat(env, b);
  const s = await saglikBekle(env, b, db);
  if (!s.ok) {
    yaz(`  SAĞLIK DENETİMİ BAŞARISIZ: ${s.mesaj}\n  Eski şirket verisine dönülüyor...`);
    await sunucuDurdur(env, b).catch(() => undefined);
    await dbAdiDegistir(admin, db, `${db}_basarisiz_${t}`);
    if (varMi) await dbAdiDegistir(admin, eski, db);
    sonuGeriAl();
    await sunucuBaslat(env, b);
    throw new Hata(`Evden gelen veriyle sunucu sağlıklı açılmadı: ${s.mesaj}. ${varMi ? "Eski veri geri geldi." : ""}`, 6);
  }
  adim(8, T, "Bitti");
  yaz(`\nAKTARILDI. Sunucu çalışıyor. Canlı veritabanı: ${db}`);
  if (varMi) yaz(`  Önceki şirket verisi saklandı: ${eski}  (sorun yoksa birkaç gün sonra silebilirsiniz)`);
  yaz("  Herkes programa yeniden giriş yapmalı.");
  if (env.TT_DB_READONLY_USER) yaz("  Database ekranı kullanılıyorsa salt okunur rolü bir kez yeniden kurun (npm run db-rol-kur -w @bordro/server).");
  yaz("  Bir sorun görürseniz: menü 9 > 14 önceki veriyi geri koyar.");
}

/** Son "al"dan önceki veritabanını yerine koyar. Hiçbir veritabanı silinmez: gelen veri "<ad>_basarisiz_<tarih>" adıyla kalır. */
async function geri() {
  const db = (b.ayar.db || env.TT_DB_NAME || "").trim();
  if (!adGecerli(db)) throw new Hata("TT_DB_NAME tanımlı değil (config/server.env).", 2);
  const admin = await yoneticiCfg(env);
  const eski = (await dbListele(admin, `${db}\\_eski\\_%`)).at(-1);
  if (!eski) throw new Hata(`Geri konacak önceki veritabanı yok ("${db}_eski_..." bulunamadı). Hiçbir şey değiştirilmedi.`, 2);
  yaz(`  Şimdiki "${db}" kenara alınacak (silinmez) ve önceki veri (${eski}) yerine konacak. Aktarımdan sonra girilen işler programda görünmez olur.`);
  if (!(await evetMi(b, "  Devam edeyim mi?"))) throw new Hata("Vazgeçildi; hiçbir şey değiştirilmedi.", 5);
  await sunucuDurdur(env, b);
  const kenar = `${db}_basarisiz_${damga()}`;
  const varMi = await dbVarMi(admin, db);
  try {
    if (varMi) await dbAdiDegistir(admin, db, kenar);
    try { await dbAdiDegistir(admin, eski, db); }
    catch (e) { if (varMi) await dbAdiDegistir(admin, kenar, db); throw e; }
    const { son: _son, ...kalan } = ayarOku();   // aynı dosya yeniden alınabilsin
    writeFileSync(AYAR, JSON.stringify(kalan, null, 2));
  } finally { await sunucuBaslat(env, b); }
  const s = await saglikBekle(env, b, db);
  yaz(s.ok ? "\nÖNCEKİ VERİ GERİ KONDU. Sunucu çalışıyor." : `\nÖnceki veri geri kondu ama sunucu henüz sağlıklı görünmüyor: ${s.mesaj}`);
  if (varMi) yaz(`  Kenara alınan veri: ${kenar}`);
  if (!s.ok) throw new Hata("Sunucunun durumuna menü 1 ile bakın.", 6);
}

try {
  const mod = b.konumsal[0];
  if (mod === "gonder") await gonder();
  else if (mod === "al") await al();
  else if (mod === "geri") await geri();
  else throw new Hata("Kullanım: node scripts/db-tasi.mjs gonder|al|geri", 2);
} catch (e) { process.exitCode = sonHata(e); }
finally { girdiKapat(); }
