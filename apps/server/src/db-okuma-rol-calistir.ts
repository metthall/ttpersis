/** scripts/db-rol-kur.mjs tarafından çalıştırılır: yönetici bağlantısıyla salt okunur rolü kurar. Parola ekrana yazılmaz. */
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { okumaRoluKur } from "./db-okuma-rol.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url))); // boşluklu/Türkçe klasör adında da çalışır
const cfg = pgYapilandirmasi();
const havuz = havuzOlustur({ ...cfg, user: process.env.TT_PG_YONETICI_USER ?? "", password: process.env.TT_PG_YONETICI_PASSWORD ?? "", max: 1 });
try {
  const s = await okumaRoluKur(havuz, process.env.TT_OKUMA_ROL ?? "", process.env.TT_OKUMA_PAROLA ?? "");
  console.log(`Rol ${s.rol}: ${s.verilen.length} tablo/görünüm okunabilir, ${s.dislanan.length} korunan tabloya yetki YOK (${s.dislanan.join(", ")}).`);
} catch (e) {
  console.error(`Hata: ${(e as Error).message.split("\n")[0]}`);
  process.exitCode = 1;
} finally {
  await havuz.end();
}
