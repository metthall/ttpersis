// Sunucu güncelleme aracının (hizmet/guncelle.ps1) yardımcısı: veritabanından YALNIZ okur, hiçbir şey yazmaz.
//   node scripts/guncelle-yardimci.mjs baglanti  → {"durum":"ok","aktif":N,"kullanicilar":[...]}  (son 15 dakikada etkinliği olan açık oturumlar)
//   node scripts/guncelle-yardimci.mjs sema      → {"durum":"ok","surum":N}                       (uygulanmış son PG göç numarası; tablo yoksa 0)
// Bağlantı ayarları .env.local / ortam değişkenlerinden (TT_PG_*); parola hiçbir yere yazılmaz.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { ortam } from "./yedek-ortak.mjs";

const kok = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ortam(kok);
const komut = process.argv[2];
const cikti = (o) => { console.log(JSON.stringify(o)); };
if (!["baglanti", "sema"].includes(komut ?? "")) { cikti({ durum: "hata", mesaj: "Bilinmeyen komut" }); process.exit(2); }
if (!env.TT_PG_USER || !env.TT_PG_PASSWORD) { cikti({ durum: "hata", mesaj: "TT_PG_USER / TT_PG_PASSWORD tanımlı değil" }); process.exit(2); }

const istemci = new pg.Client({
  host: env.TT_PG_HOST || "127.0.0.1", port: Number(env.TT_PG_PORT || 5432), database: env.TT_PG_DATABASE,
  user: env.TT_PG_USER, password: env.TT_PG_PASSWORD, connectionTimeoutMillis: 8000,
  ssl: env.TT_PG_SSL === "iste" ? { rejectUnauthorized: true } : false, application_name: "hrstudio-guncelle",
});
try {
  await istemci.connect();
  await istemci.query("SET default_transaction_read_only = on");
  if (komut === "baglanti") {
    const r = await istemci.query(
      `SELECT DISTINCT k.kullanici_adi FROM oturum o JOIN kullanici k ON k.id = o.kullanici_id
        WHERE o.sonlandirma IS NULL AND o.bitis > now() AND o.son_etkinlik > now() - interval '15 minutes' ORDER BY 1`);
    cikti({ durum: "ok", aktif: r.rows.length, kullanicilar: r.rows.map((x) => x.kullanici_adi) });
  } else {
    const v = (await istemci.query("SELECT to_regclass('sema_surumu') IS NOT NULL AS var")).rows[0].var;
    const s = v ? Number((await istemci.query("SELECT COALESCE(max(surum), 0) AS s FROM sema_surumu")).rows[0].s) : 0;
    cikti({ durum: "ok", surum: s });
  }
} catch (e) {
  cikti({ durum: "hata", mesaj: String(e.message ?? e).split("\n")[0].slice(0, 200) });
  process.exitCode = 1;
} finally {
  await istemci.end().catch(() => undefined);
}
