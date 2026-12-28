/** Komut satırı: `npm run migrate -w @bordro/db-pg` · `npm run durum -w @bordro/db-pg` */
import { fileURLToPath } from "node:url";
import { envYukle, pgOzet, pgYapilandirmasi } from "./yapilandirma.js";
import { havuzOlustur, pgDurumu } from "./havuz.js";
import { migrasyonDosyalari, migrasyonUygula, uygulananlar } from "./migrasyon.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const komut = process.argv[2];
const cfg = pgYapilandirmasi();
const havuz = havuzOlustur(cfg);
try {
  console.log(`Bağlantı: ${pgOzet(cfg)}`);
  if (komut === "migrate") {
    const yeni = await migrasyonUygula(havuz);
    console.log(yeni.length ? `Uygulandı: ${yeni.join(", ")}` : "Şema güncel.");
  } else if (komut === "durum") {
    const d = await pgDurumu(havuz);
    const uyg = await uygulananlar(havuz);
    const bekleyen = migrasyonDosyalari().filter((m) => !uyg.some((u) => u.surum === m.surum));
    console.log(`PostgreSQL ${d.surum}, veritabanı ${d.veritabani}`);
    console.log(`Uygulanan: ${uyg.map((u) => u.surum).join(", ") || "-"}; bekleyen: ${bekleyen.map((m) => m.surum).join(", ") || "-"}`);
  } else {
    console.error("Kullanım: migrate | durum");
    process.exitCode = 2;
  }
} finally {
  await havuz.end();
}
