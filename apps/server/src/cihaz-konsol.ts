/**
 * `ttpersis cihaz` (listeler), `ttpersis cihaz onayla KOD`, `ttpersis cihaz kapat` (herkese açar; onaylı cihazlar silinmez).
 * YALNIZ sunucu bilgisayarında, ayar dosyasındaki veritabanı bağlantısıyla çalışır: yönetim sayfasına girilemiyorsa kurtarma yoludur.
 * Çalışan sunucu değişikliği 30 saniye içinde uygular.
 */
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { cihazListesi, cihazOnayla, sinirAcikMi, sinirAyarla } from "./cihaz.js";
import { KONSOL_YAPAN } from "./kimlik-servisi.js";

const [komut = "", kod = ""] = process.argv.slice(2);
if (!["", "kapat", "onayla"].includes(komut) || (komut === "onayla" && !kod)) { console.error("  Kullanım: ttpersis cihaz [onayla KOD | kapat]"); process.exit(1); }
let cikis = 0;
try {
  envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
  const havuz = havuzOlustur(pgYapilandirmasi());
  try {
    if (komut === "kapat") {
      await sinirAyarla(havuz, false, KONSOL_YAPAN, null);
      console.log("  Cihaz onayı kapalı: en geç 30 saniye içinde ağdaki her bilgisayar giriş sayfasını açabilir. Onaylı cihazlar silinmedi.");
    } else if (komut === "onayla") {
      const c = await cihazOnayla(havuz, { kod: kod.trim().toUpperCase() }, KONSOL_YAPAN, null);
      console.log(`  Onaylandı: ${c.ad}`);
    } else {
      const zaman = (d: Date | null): string => (d ? d.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : "-");
      console.log(await sinirAcikMi(havuz) ? "  Cihaz onayı AÇIK: yalnız bu bilgisayar ve onaylı cihazlar girebilir." : "  Cihaz onayı KAPALI: ağdaki her bilgisayar giriş sayfasını açabilir.");
      const l = await cihazListesi(havuz), bekleyen = l.filter((x) => x.durum === "BEKLIYOR"), onayli = l.filter((x) => x.durum === "ONAYLI");
      console.log(`\n  Onay bekleyen: ${bekleyen.length}`);
      for (const x of bekleyen) console.log(`    ${x.kod}  ${x.ad}  (${x.ip ?? "-"}, ${zaman(x.istek)})`);
      console.log(`\n  Onaylı: ${onayli.length}`);
      for (const x of onayli) console.log(`    ${x.ad}  (son görülme: ${zaman(x.sonGorulme)})`);
    }
  } finally { await havuz.end(); }
} catch (e) {
  console.error(`  Yapılamadı: ${(e as Error).message}`);
  cikis = 1;
}
process.exit(cikis);
