// "Geri koy": evde değişen veritabanını şirketteki sunucuya GÜVENLİ biçimde geri yükler.
// Kullanım: node scripts/geri-koy.mjs <paket klasörü> [--evet] [--sunucu-yok]      |   node scripts/geri-koy.mjs --kurtar
// Sıra: paket+sürüm denetimi → şirkette veri değişmiş mi → paket GEÇİCİ veritabanına yüklenip doğrulanır → onay → sunucu durur →
//       değişiklik son kez denetlenir → şirket verisinin TAM yedeği → adlar değişir (eski veritabanı SAKLANIR) → sunucu başlar → sağlık denetimi (başarısızsa eski geri gelir).
// Şirket verisi bu betikle ASLA silinmez: eski veritabanı "<ad>_eski_<tarih>" adıyla kalır.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  Hata, KOK, adim, bayrakAl, damga, dbAdiDegistir, dbListele, dbOlustur, dbSil, dbVarMi, denetimParmakIzi, evetMi, girdiKapat, kesmeNoktasi, ortamAl, paketOku, paketParolasi, paketTabani,
  paketYaz, paketiYukle, pgUyumunuDenetle, programMigrasyonNo, saglikBekle, sonHata, sor, sorgu, sunucuBaslat, sunucuDurdur, uygulamaCfg, veriDegisikligi, yaz, yoneticiCfg, yuklemeyiDogrula,
} from "./eve-ortak.mjs";

const b = bayrakAl(process.argv.slice(2));
const env = ortamAl();
const TOPLAM = 9;

async function degisiklikDenetle(cfg, k0) {
  const k = paketTabani(k0);
  const sonId = Number((await sorgu(cfg, "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi"))[0].n);
  if (sonId < k.denetimSonId) throw new Hata(`Şirket veritabanının denetim izi pakettekinden KISA (${sonId} < ${k.denetimSonId}); bu paket bu veritabanından alınmamış. Geri koyma yapılmadı.`, 3);
  const iz = await denetimParmakIzi(cfg, k.denetimSonId);
  if (iz !== k.denetimParmakIzi) throw new Hata("Paket bu şirket veritabanından alınmış görünmüyor (denetim izi parmak izi uyuşmuyor). Geri koyma yapılmadı.", 3);
  const d = await veriDegisikligi(cfg, k.denetimSonId);
  if (d.toplam > 0) {
    yaz(`\nŞİRKETTE VERİ DEĞİŞMİŞ: paket alındıktan sonra ${d.toplam} değişiklik kaydı var. Geri koyma DURDURULDU, hiçbir şey değiştirilmedi.`);
    for (const t of d.tablolar) yaz(`    ${t.tablo}: ${t.adet} değişiklik (son: ${new Date(t.son).toLocaleString("tr-TR")})`);
    yaz("  Ne yapmalı: şirketteki değişiklikleri not edin; evdeki veriyle birleştirmek için yeni bir paket alıp işleri evde/şirkette elle düzeltin.");
    throw new Hata("Şirkette veri değişmiş olduğu için işlem durduruldu.", 3);
  }
}

async function kurtar() {
  const canli = env.TT_PG_DATABASE;
  if (!canli) throw new Hata("TT_PG_DATABASE tanımlı değil.", 2);
  const admin = await yoneticiCfg(env);
  const eskiler = (await dbListele(admin, `${canli}\\_eski\\_%`)).sort();
  const geciciler = await dbListele(admin, `${canli}\\_gecici\\_%`);
  const basarisiz = await dbListele(admin, `${canli}\\_basarisiz\\_%`);
  yaz(`Canlı veritabanı (${canli}): ${(await dbVarMi(admin, canli)) ? "VAR" : "YOK"}`);
  yaz(`Eski veritabanları: ${eskiler.join(", ") || "-"}`);
  yaz(`Yarım kalmış geçici veritabanları: ${geciciler.join(", ") || "-"}`);
  if (!(await dbVarMi(admin, canli))) {
    const son = eskiler.at(-1);
    if (!son) throw new Hata("Canlı veritabanı yok ve geri alınacak eski veritabanı da bulunamadı. Şirket yedeklerinden geri yüklemeniz gerekir.", 4);
    yaz(`  Canlı veritabanı eksik; en yeni eski veritabanı (${son}) geri adlandırılıyor.`);
    await dbAdiDegistir(admin, son, canli);
    await sunucuBaslat(env, b);
    yaz("  Eski veri yerine kondu; sunucu başlatıldı.");
  } else {
    yaz("  Canlı veritabanı yerinde; kurtarma gerekmiyor.");
    if (geciciler.length) yaz("  (Geçici veritabanları güvenle silinebilir; paketten yeniden yüklenir.)");
    if (basarisiz.length) yaz(`  (Başarısız denemeden kalanlar: ${basarisiz.join(", ")})`);
  }
}

async function geriKoy() {
  const canli = env.TT_PG_DATABASE;
  if (!canli) throw new Hata("TT_PG_DATABASE tanımlı değil (.env.local).", 2);
  if (/_ev$/.test(canli)) throw new Hata(`Bu araç şirkette çalıştırılır; TT_PG_DATABASE=${canli} bir ev veritabanı görünüyor. Durduruldu.`, 2);
  if (canli.length > 40) throw new Hata("Veritabanı adı çok uzun.", 2);
  const T = TOPLAM;

  adim(1, T, "Paket okunuyor ve doğrulanıyor");
  const paket = paketOku(b.konumsal[0] || (await sor("Paket klasörü (içinde kimlik.json olan): ")));
  const k = paket.kimlik;
  yaz(`  Paket no: ${k.paketKimligi}  (alındığı tarih: ${k.tarih})`);
  yaz(`  Evde bu paket dışında yapılan işi bu araç bilmez; paketin içindeki veri geri konur.`);

  adim(2, T, "Sürüm uyumu");
  const cfg = uygulamaCfg(env);
  const sirketMig = Number((await sorgu(cfg, "SELECT coalesce(max(surum),0)::int AS n FROM sema_surumu"))[0].n);
  const programMig = await programMigrasyonNo();
  if (k.migrasyonNo > programMig) throw new Hata(`Paketin şema no'su (${k.migrasyonNo}) şirketteki programdan (${programMig}) YENİ. Önce şirketteki programı güncelleyin (guncelle.cmd).`, 2);
  if (k.migrasyonNo < sirketMig) throw new Hata(`Şirket veritabanının şema no'su (${sirketMig}) paketinkinden (${k.migrasyonNo}) YENİ: program arada güncellenmiş. Eski şemalı paket geri konmaz; yeni bir paket alıp tekrar deneyin.`, 2);
  const admin = await yoneticiCfg(env);
  const u = await pgUyumunuDenetle(env, k, admin);
  yaz(`  Şema: paket ${k.migrasyonNo}, şirket ${sirketMig}, program ${programMig}. pg_restore ${u.restoreSurum}, sunucu ${u.hedefMajor}.`);
  if (k.migrasyonNo < programMig) yaz("  Not: paket program şemasından eski; sunucu açılırken şema otomatik güncellenir.");

  adim(3, T, "Şirkette veri değişmiş mi? (denetim izi)");
  await degisiklikDenetle(cfg, k);
  yaz("  Değişiklik yok: paket alındığından beri şirket verisi aynı.");

  adim(4, T, "Paket GEÇİCİ veritabanına yükleniyor ve doğrulanıyor (şirket verisine dokunulmaz)");
  const parola = await paketParolasi(env);
  const t = damga();
  const gecici = `${canli}_gecici_${t}`;
  const eski = `${canli}_eski_${t}`;
  await dbOlustur(admin, gecici, env.TT_PG_USER);
  try {
    await paketiYukle(env, paket, parola, gecici);
    await yuklemeyiDogrula(env, gecici, k);
    yaz("  Doğrulama tamam: şema, denetim izi ve tüm tablo satır sayıları paketle aynı.");
    kesmeNoktasi("gecici-yuklendi");
  } catch (e) { await dbSil(admin, gecici).catch(() => undefined); throw e; }

  adim(5, T, "Onay");
  yaz(`  Şirket verisi (${canli}) tam yedeklenecek ve "${eski}" adıyla SAKLANACAK; evdeki veri canlı olacak.`);
  yaz("  Bu sırada sunucu birkaç dakika kapanır: herkesin programdan çıktığından emin olun.");
  if (!(await evetMi(b, "  Devam edeyim mi?"))) { await dbSil(admin, gecici).catch(() => undefined); throw new Hata("Vazgeçildi; hiçbir şey değiştirilmedi.", 5); }

  adim(6, T, "Sunucu durduruluyor ve değişiklik son kez denetleniyor");
  let durduruldu = false, degisti = false;
  try {
    durduruldu = await sunucuDurdur(env, b);
    await degisiklikDenetle(cfg, k);
    kesmeNoktasi("sunucu-durdu");

    adim(7, T, "Şirket verisinin TAM yedeği alınıyor");
    const yk = env.TT_YEDEK_KLASOR?.trim() || resolve(paket.klasor, "..");
    const yedekKlasor = join(yk, `geri-koy-oncesi-${t}`);
    mkdirSync(yedekKlasor, { recursive: true });
    await paketYaz(env, { db: canli, klasor: yedekKlasor, parola });
    yaz(`  Yedek: ${yedekKlasor}`);
    kesmeNoktasi("yedek-alindi");

    adim(8, T, "Veritabanları değiştiriliyor");
    await dbAdiDegistir(admin, canli, eski);
    degisti = true;
    kesmeNoktasi("eski-adlandi");
    await dbAdiDegistir(admin, gecici, canli);
    await sorgu(uygulamaCfg(env, canli), "UPDATE oturum SET sonlandirma = now(), sonlandiran = 'geri-koy' WHERE sonlandirma IS NULL");
    await sorgu(uygulamaCfg(env, canli), "DELETE FROM ayar WHERE anahtar = 'eve_taban'");
    kesmeNoktasi("degisti");
  } catch (e) {
    // Hata: adlar değiştiyse geri al; sunucuyu eski haliyle aç.
    try {
      if (degisti) {
        if (await dbVarMi(admin, canli)) await dbAdiDegistir(admin, canli, `${canli}_basarisiz_${t}`);
        await dbAdiDegistir(admin, eski, canli);
        yaz("  Eski veritabanı geri yerine kondu.");
      }
      await dbSil(admin, gecici).catch(() => undefined);
      if (durduruldu) await sunucuBaslat(env, b);
    } catch (e2) { yaz(`  Geri alma sırasında hata: ${e2.message}. "--kurtar" ile durumu denetleyin.`); }
    throw e;
  }

  adim(9, T, "Sunucu başlatılıyor ve sağlık denetimi yapılıyor");
  await sunucuBaslat(env, b);
  const s = await saglikBekle(env, b, canli);
  if (!s.ok) {
    yaz(`  SAĞLIK DENETİMİ BAŞARISIZ: ${s.mesaj}`);
    yaz("  Eski şirket verisine dönülüyor...");
    await sunucuDurdur(env, b).catch(() => undefined);
    await dbAdiDegistir(admin, canli, `${canli}_basarisiz_${t}`);
    await dbAdiDegistir(admin, eski, canli);
    await sunucuBaslat(env, b);
    const s2 = await saglikBekle(env, b, canli);
    yaz(s2.ok ? "  ESKİ VERİ GERİ GELDİ; sunucu çalışıyor. Evdeki veri yüklenemedi." : `  Eski veriye dönüldü ama sunucu henüz sağlıklı görünmüyor (${s2.mesaj}); Görev Zamanlayıcı/kayit\\sunucu.log'a bakın.`);
    throw new Hata(`Yeni veriyle sunucu sağlıklı açılmadı: ${s.mesaj}`, 6);
  }
  yaz("\nGERİ KONDU. Sunucu çalışıyor.");
  yaz(`  Canlı veritabanı: ${canli}`);
  yaz(`  Eski şirket verisi saklandı: ${eski}  (sorun yoksa birkaç gün sonra silebilirsiniz)`);
  yaz("  Herkes programa yeniden giriş yapmalı. Database ekranı kullanılıyorsa salt okunur rolü bir kez yeniden kurun (npm run db-rol-kur -w @bordro/server).");
}

try {
  if (b.kurtar) await kurtar(); else await geriKoy();
} catch (e) { process.exitCode = sonHata(e); }
finally { girdiKapat(); }
