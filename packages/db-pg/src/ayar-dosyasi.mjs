// Sunucu ayarlarının TEK okuyucusu: hem TypeScript (envYukle) hem apps/server/scripts/*.mjs bunu kullanır. Değerleri YAZDIRMAZ.
//   <kök>/config/server.env      ortam ayarları (KEY=değer). Parola YAZILMAZ.
//   <kök>/config/secrets/<ad>    her parola kendi dosyasında (GIZLI_DOSYALAR).
//   <depo>/.env.local            yalnız server.env yoksa okunur (geliştirici kısayolu).
// Öncelik: işletim sistemi ortam değişkeni > gizli dosya > ayar dosyası. Tasarım: docs/sunucu/config.md
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

/** Kullanıcının düzelteceği ayar hatası: yığın izi yerine yalnız ileti görünür. */
export class AyarHatasi extends Error {
  constructor(ileti) { super(ileti); this.name = "AyarHatasi"; this.stack = `AYAR HATASI: ${ileti}`; }
}

/** config/secrets altındaki dosya → ayar adı. */
export const GIZLI_DOSYALAR = {
  "db-password": "TT_DB_PASSWORD",
  "db-readonly-password": "TT_DB_READONLY_PASSWORD",
  "backup-password": "TT_BACKUP_PASSWORD",
  "integrations/google-client-secret": "TT_GOOGLE_CLIENT_SECRET",
  "integrations/anthropic-api-key": "TT_ANTHROPIC_API_KEY",
  "integrations/claude-oauth-token": "TT_CLAUDE_OAUTH_TOKEN",
};

/** Ayar dosyasında göreli yazılabilen yollar; sunucu köküne göre çözülür. */
const YOL_AYARLARI = ["TT_TLS_CERT", "TT_TLS_KEY", "TT_BACKUP_DIR", "TT_LOG_DIR"];

/** Eski ad → yeni ad. Eski ad sessizce yok sayılmasın diye dosyada görülürse durulur. */
const ESKI_ADLAR = {
  TT_PG_HOST: "TT_DB_HOST", TT_PG_PORT: "TT_DB_PORT", TT_PG_DATABASE: "TT_DB_NAME", TT_PG_USER: "TT_DB_USER", TT_PG_PASSWORD: "TT_DB_PASSWORD",
  TT_PG_OKUMA_USER: "TT_DB_READONLY_USER", TT_PG_OKUMA_PASSWORD: "TT_DB_READONLY_PASSWORD", TT_SERVER_HOST: "TT_HOST", TT_SERVER_PORT: "TT_PORT",
  TT_YEDEK_KLASOR: "TT_BACKUP_DIR", TT_YEDEK_PAROLA: "TT_BACKUP_PASSWORD", TT_MIN_ISTEMCI: "TT_MIN_CLIENT", TT_OTO_MIGRASYON: "TT_AUTO_MIGRATE",
};

const metinOku = (yol) => {
  try { return readFileSync(yol, "utf8").replace(/^\uFEFF/, ""); }
  catch (e) { throw new AyarHatasi(`${yol} okunamadı (${e.code ?? e.message}). Dosya izinlerini denetleyin.`); }
};

/** Sunucu kökü: TT_ROOT; yoksa depo "app" klasöründeyse bir üstü; yoksa deponun kendisi. */
export function sunucuKok(depo, ortam = process.env) {
  if (ortam.TT_ROOT?.trim()) return resolve(ortam.TT_ROOT.trim());
  const d = resolve(depo);
  return basename(d).toLowerCase() === "app" ? dirname(d) : d;
}

/** Kullanılan ayar dosyası; yoksa null. `yeni`: config/server.env düzeni mi. */
export function ayarDosyasi(depo, ortam = process.env) {
  const yeni = join(sunucuKok(depo, ortam), "config", "server.env");
  if (existsSync(yeni)) return { yol: yeni, yeni: true };
  const yerel = join(resolve(depo), ".env.local");
  return existsSync(yerel) ? { yol: yerel, yeni: false } : null;
}

export function ayarCoz(metin) {
  const d = {};
  for (const s of metin.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(s);   // "#" ile başlayan satır eşleşmez
    if (m) d[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return d;
}

/** Dosyadaki ayarlar (ortam değişkenleri KATILMADAN). Yalıtılmış denemede hiçbir dosya okunmaz. */
export function ayarOku(depo, ortam = process.env) {
  if (ortam.TT_IZOLE_DENEME === "1") return { degerler: {}, dosyalar: [] };
  const kok = sunucuKok(depo, ortam);
  const degerler = {}, dosyalar = [];
  const dosya = ayarDosyasi(depo, ortam);
  if (dosya) {
    Object.assign(degerler, ayarCoz(metinOku(dosya.yol)));
    dosyalar.push(dosya.yeni ? "config/server.env" : ".env.local");
    const eski = Object.keys(degerler).filter((k) => ESKI_ADLAR[k]);
    if (eski.length) throw new AyarHatasi(`${dosya.yol} içinde eski ayar adları var. Şöyle değiştirin: ${eski.map((k) => `${k} → ${ESKI_ADLAR[k]}`).join(", ")}.`);
    if (dosya.yeni) {
      const parola = Object.keys(degerler).filter((k) => /_(PASSWORD|SECRET|API_KEY)$/.test(k) && degerler[k]);
      if (parola.length) {
        const yer = (k) => Object.entries(GIZLI_DOSYALAR).find(([, ad]) => ad === k)?.[0];
        throw new AyarHatasi(`server.env dosyasına parola yazılmaz. ${parola.map((k) => (yer(k) ? `${k} satırını silin, değeri config/secrets/${yer(k)} dosyasına yazın` : `${k} satırını silin`)).join("; ")}.`);
      }
    }
  }
  for (const [ad, anahtar] of Object.entries(GIZLI_DOSYALAR)) {
    const yol = join(kok, "config", "secrets", ...ad.split("/"));
    if (!existsSync(yol)) continue;
    const deger = metinOku(yol).replace(/[\r\n]+$/, "");
    if (!deger) throw new AyarHatasi(`config/secrets/${ad} dosyası boş. Parolayı dosyaya yazın ya da dosyayı silin.`);
    degerler[anahtar] = deger;
    dosyalar.push(`config/secrets/${ad}`);
  }
  for (const k of YOL_AYARLARI) if (degerler[k] && !isAbsolute(degerler[k])) degerler[k] = join(kok, degerler[k]);
  return { degerler, dosyalar };
}

/** Ayarlar + ortam değişkenleri. Tanımlı ortam değişkeni (boş metin dahil) dosyadan üstündür. */
export function ayarliOrtam(depo, ortam = process.env) {
  const env = { ...ayarOku(depo, ortam).degerler };
  for (const [k, v] of Object.entries(ortam)) if (v !== undefined) env[k] = v;
  return env;
}

/** `KEY=değer` satırını değiştirir, yoksa sona ekler; diğer satırlara dokunmaz. */
export function satirYaz(metin, degerler) {
  const nl = metin.includes("\r\n") ? "\r\n" : "\n";
  const satirlar = metin.split(/\r?\n/);
  while (satirlar.length && satirlar.at(-1) === "") satirlar.pop();
  for (const [k, v] of Object.entries(degerler)) {
    const ix = satirlar.findIndex((s) => new RegExp(`^\\s*${k}\\s*=`).test(s));
    if (ix >= 0) satirlar[ix] = `${k}=${v}`; else satirlar.push(`${k}=${v}`);
  }
  return `${satirlar.join(nl)}${nl}`;
}

/** Araçların ürettiği ayarları kullanılan düzene yazar: server.env düzeninde parolalar config/secrets'a gider. Yazılan dosyaları döndürür. */
export function ayarYaz(depo, degerler, ortam = process.env) {
  const kok = sunucuKok(depo, ortam);
  const dosya = ayarDosyasi(depo, ortam) ?? { yol: join(kok, "config", "server.env"), yeni: true };
  const duz = {}, yazilan = [];
  for (const [k, v] of Object.entries(degerler)) {
    const gizli = dosya.yeni ? Object.entries(GIZLI_DOSYALAR).find(([, ad]) => ad === k)?.[0] : undefined;
    if (!gizli) { duz[k] = v; continue; }
    const yol = join(kok, "config", "secrets", ...gizli.split("/"));
    mkdirSync(dirname(yol), { recursive: true });
    writeFileSync(yol, `${v}\n`, { mode: 0o600 });
    yazilan.push(yol);
  }
  if (Object.keys(duz).length) {
    mkdirSync(dirname(dosya.yol), { recursive: true });
    writeFileSync(dosya.yol, satirYaz(existsSync(dosya.yol) ? metinOku(dosya.yol) : "", duz));
    yazilan.push(dosya.yol);
  }
  return yazilan.map((y) => relative(kok, y).replaceAll("\\", "/"));
}
