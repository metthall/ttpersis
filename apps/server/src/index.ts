/** Sunucu girişi: `npm run dev -w @bordro/server` */
import { writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, migrasyonDosyalari, migrasyonUygula, pgOzet, uygulananlar } from "@bordro/db-pg";
import { bekciBaslat } from "./bekci.mjs";
import { hesapIsitmaBaslat } from "./bordro/isitma.js";
import { yedekAyari } from "./calisma-ayari.js";
import { COKME_ILETISI } from "./gunluk.js";
import { izlemeBaslat } from "./izleme.js";
import { kaynakZamanlayiciBaslat } from "./kaynak/motor.js";
import { konsolLog as log, logSatiri } from "./log.js";
import { sunucuOlustur } from "./sunucu.js";
import { bakimiDurdur } from "./rotalar/veritabani.js";
import { sorguIzle, vtIzlemeBaslat } from "./vt-izleme.js";
import { yedekZamanlayiciBaslat } from "./yedek-zamanlayici.js";
import { acilisAyarlari } from "./yapilandirma.js";

// Çökmeyi zamanıyla yazar; davranışı değiştirmez (süreç yine kapanır, hizmet yeniden başlatır). Kapanmadan yetişsin diye eşzamanlı yazılır.
process.on("uncaughtExceptionMonitor", (e) => { try { writeSync(2, `${logSatiri("hata", COKME_ILETISI, { hata: e instanceof Error ? e.message : String(e) })}\n`); } catch { /* günlük yazılamıyor */ } });

function ayarlariOku(): ReturnType<typeof acilisAyarlari> {
  try {
    const yuklenen = envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
    if (yuklenen.length) log("bilgi", "ayar dosyaları okundu", { dosyalar: yuklenen.join(", ") });
    return acilisAyarlari();
  } catch (e) {
    log("hata", "sunucu açılmadı: ayarlar hatalı", { sorun: (e as Error).message });
    process.exit(1);
  }
}
const { pg: pgCfg, sunucu: cfg } = ayarlariOku();
const havuz = havuzOlustur(pgCfg);
sorguIzle(havuz); // ilk bağlantıdan önce: yalnız sonradan açılan bağlantılar ölçülür

try {
  await havuz.query("SELECT 1");
} catch (e) {
  log("hata", "PostgreSQL'e bağlanılamadı", { hedef: pgOzet(pgCfg), hata: (e as Error).message });
  process.exit(1);
}

if (cfg.otoMigrasyon) {
  const yeni = await migrasyonUygula(havuz);
  if (yeni.length) log("bilgi", "migration uygulandı", { surumler: yeni });
} else {
  const beklenen = migrasyonDosyalari().length;
  const mevcut = (await uygulananlar(havuz)).length;
  if (mevcut < beklenen) {
    log("hata", "şema geride; önce `npm run migrate -w @bordro/db-pg` çalıştırın (ya da TT_AUTO_MIGRATE=1)", { mevcut, beklenen });
    process.exit(1);
  }
}

const sunucu = sunucuOlustur({ cfg, havuz, log });
const adres = await sunucu.baslat();
log("bilgi", "sunucu dinliyor", { adres: `${cfg.tls ? "https" : "http"}://${adres.address}:${adres.port}`, veritabani: pgOzet(pgCfg) });

if (process.env.TT_BEKCI === "1") bekciBaslat({ https: cfg.tls !== null, host: cfg.host, port: adres.port }); // yalnız TTPersis hizmetinde

const yedekZ = yedekZamanlayiciBaslat(log, process.env, undefined, async () => { const a = await yedekAyari(havuz); return { saatler: a.saatler, eskiSaat: a.telafiSaat.deger }; });
const kaynakZ = kaynakZamanlayiciBaslat(havuz, log);
const izleme = izlemeBaslat(havuz, log);
const vtIzleme = vtIzlemeBaslat(havuz, log);
const isitma = hesapIsitmaBaslat(havuz, log);
let kapaniyor = false;
async function kapat(sinyal: string): Promise<void> {
  if (kapaniyor) return;
  kapaniyor = true;
  log("bilgi", "kapanıyor", { sinyal });
  yedekZ?.durdur();
  kaynakZ?.durdur();
  izleme.durdur();
  vtIzleme.durdur();
  isitma.durdur();
  await sunucu.durdur();
  await bakimiDurdur(havuz); // yoksa havuz bakımın bitmesini bekler
  await Promise.race([havuz.end(), new Promise((r) => setTimeout(r, 10_000))]); // süren bütünlük denetimi kapanışı bekletmesin (yalnız okur)
  process.exit(0);
}
process.on("SIGINT", () => void kapat("SIGINT"));
process.on("SIGTERM", () => void kapat("SIGTERM"));
