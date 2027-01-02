/** Yalnız ops/ttpersis.ps1 tarafından çağrılan iç araç; sırlar argümana/günlüğe yazılmaz. */
import { fileURLToPath } from "node:url";
import { envYukle, pgYapilandirmasi } from "./yapilandirma.js";
import { havuzOlustur } from "./havuz.js";
import { AccessRaporlamaHatasi, accessHesabiKapat, accessHesabiKur } from "./access-reporting.js";

let db: ReturnType<typeof havuzOlustur> | undefined;
try {
  envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
  if (!process.env.TT_DB_ADMIN_USER || !process.env.TT_DB_ADMIN_PASSWORD) throw new AccessRaporlamaHatasi("PostgreSQL yönetici bilgileri gerekli.");
  const cfg = pgYapilandirmasi();
  db = havuzOlustur({ ...cfg, user: process.env.TT_DB_ADMIN_USER, password: process.env.TT_DB_ADMIN_PASSWORD });
  const rol = process.env.TT_ACCESS_ROLE ?? "";
  if (process.argv[2] === "kur") {
    const ids = (process.env.TT_ACCESS_COMPANIES ?? "").split(",");
    if (ids.some((id) => !/^[1-9][0-9]*$/.test(id.trim()))) throw new AccessRaporlamaHatasi("Firma kimliklerini virgülle ayrılmış pozitif tam sayılar olarak yazın.");
    await accessHesabiKur(db, rol, process.env.TT_ACCESS_PASSWORD ?? "", ids.map(Number), process.env.TT_ACCESS_SALARY === "1");
    console.log("Access hesabı açıldı. Yalnız seçilen firmaların izin verilen raporlarını okuyabilir.");
  } else if (process.argv[2] === "kapat") {
    await accessHesabiKapat(db, rol);
    console.log("Access hesabı kapatıldı ve açık bağlantıları kesildi.");
  } else throw new AccessRaporlamaHatasi("İşlem kur veya kapat olmalı.");
} catch (e) {
  // Sürücü hatası SQL/parola içerebilir. Yalnız kendi doğrulama mesajlarımız gösterilir.
  console.error(e instanceof AccessRaporlamaHatasi ? e.message : "Access işlemi tamamlanamadı. Ayarları, göçü, yönetici yetkisini ve bağlantıyı kontrol edin; kapatmada giriş/kapsam kapanmış olabilir.");
  process.exitCode = 1;
} finally { await db?.end(); }
