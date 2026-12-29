/**
 * `npm run ilk-yonetici -w @bordro/server` — yalnız kullanıcı tablosu BOŞSA ilk yöneticiyi (`admin`) üretir; parola konsola BİR KEZ yazılır.
 * Tabloda yalnız eski sürümün açtığı `yonetici` varsa adını `admin` yapar; parolası değişmez.
 */
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { ilkYoneticiAdiniDuzelt, ilkYoneticiOlustur } from "./kimlik-servisi.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const havuz = havuzOlustur(pgYapilandirmasi());
try {
  const s = await ilkYoneticiOlustur(havuz);
  if (!s && (await ilkYoneticiAdiniDuzelt(havuz))) {
    console.log("'yonetici' hesabının adı 'admin' oldu. Parolası değişmedi: elinizdeki parolayla 'admin' olarak girin.");
  } else if (!s) {
    console.log("Kullanıcı tablosu boş değil; ilk yönetici üretilmedi.");
  } else {
    console.log("İlk yönetici oluşturuldu. BU PAROLA BİR KEZ GÖSTERİLİR; kaydedin ve ilk girişte değiştirin.");
    console.log(`  kullanıcı adı: ${s.kullaniciAdi}`);
    console.log(`  geçici parola: ${s.parola}`);
  }
} finally {
  await havuz.end();
}
