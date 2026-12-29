/**
 * `npm run parola-sifirla -w @bordro/server -- <kullanici_adi>` (varsayılan: yonetici)
 * YALNIZ sunucu bilgisayarında, ayar dosyasındaki veritabanı bağlantısıyla çalışır; ağdan çağrılabilen bir uç YOKTUR.
 * Geçici parola ekrana BİR KEZ yazılır; dosyaya/günlüğe yazılmaz. İlk girişte değiştirme zorunlu olur.
 * Seçenek: --evet (soru sormadan), parola sorusu yoktur.
 */
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { HttpHatasi } from "./kimlik.js";
import { kullaniciBul, parolaSifirlaKonsol, VARSAYILAN_AYAR } from "./kimlik-servisi.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const args = process.argv.slice(2);
const evet = args.includes("--evet");
const ad = (args.find((a) => !a.startsWith("--")) ?? "yonetici").trim();
let cikis = 0;
const havuz = havuzOlustur(pgYapilandirmasi());
try {
  const k = await kullaniciBul(havuz, ad);
  if (!k) {
    console.error(`\nHATA: "${ad}" adında kullanıcı yok. Hiçbir şey değiştirilmedi.`);
    cikis = 1;
  } else {
    console.log(`\nParolası sıfırlanacak kullanıcı: ${k.kullaniciAdi} (${k.adSoyad})${k.aktif ? "" : "  [HESAP KAPALI: parola sıfırlanır ama hesap açılmaz]"}`);
    console.log("Bu kullanıcının açık oturumları kapatılır, kilidi kalkar, ilk girişte yeni parola belirlemesi istenir.");
    let onay = evet;
    if (!onay) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      onay = /^(e|evet|y|yes)$/i.test((await rl.question("Devam edilsin mi? (E/H): ")).trim());
      rl.close();
    }
    if (!onay) {
      console.log("Vazgeçildi. Hiçbir şey değiştirilmedi.");
    } else {
      const s = await parolaSifirlaKonsol(havuz, VARSAYILAN_AYAR, ad);
      console.log("\nParola sıfırlandı. BU PAROLA BİR KEZ GÖSTERİLİR; kaydedin, ilk girişte değiştirilecek.");
      console.log(`  kullanıcı adı: ${s.kullaniciAdi}`);
      console.log(`  geçici parola: ${s.parola}`);
    }
  }
} catch (e) {
  console.error(`\nHATA: ${e instanceof HttpHatasi ? e.message : "Sıfırlama yapılamadı (veritabanına bağlanılamadı olabilir). Ayar dosyasını (config/server.env) ve PostgreSQL'in çalıştığını kontrol edin."}`);
  cikis = 1;
} finally {
  await havuz.end();
}
process.exit(cikis);
