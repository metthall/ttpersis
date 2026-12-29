/**
 * Sunucu içi yedek zamanlayıcı: sunucu AÇIKKEN her dakika kontrol eder; yedek saati (her gün 20:00) geldiyse ya da kaçtıysa yedek betiğini (scripts/yedek.mjs) ayrı süreçte çalıştırır. Sunucu kapalıysa bir şey çalışmaz;
 * açıldığında telafi eder (yedekKarari). Betik kendi kilidiyle eşzamanlı çalışmayı engeller.
 * TT_YEDEK_ZAMANLAYICI=0 ile kapatılır (dış zamanlayıcı kullanılıyorsa).
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Log as LogFn } from "./log.js";
import { saatleriCoz, yedekKarari, type DriveDurum, type YedekDurum } from "./yedek-plan.js";

export function yedekDurumuOku(klasor: string): YedekDurum | null {
  try { return JSON.parse(readFileSync(join(klasor, "yedek-durum.json"), "utf8")) as YedekDurum; } catch { return null; }
}

/** Google Drive kopyasının durumu; kopya açılmadıysa null. */
export function driveDurumuOku(klasor: string): DriveDurum | null {
  try { return JSON.parse(readFileSync(join(klasor, "drive-durum.json"), "utf8")) as DriveDurum; } catch { return null; }
}

export interface Zamanlayici { durdur(): void; simdiKontrolEt(): void }

export function yedekZamanlayiciBaslat(log: LogFn, env: NodeJS.ProcessEnv = process.env, calistir = betigiCalistir): Zamanlayici | null {
  const klasor = env.TT_BACKUP_DIR?.trim();
  if (env.TT_YEDEK_ZAMANLAYICI === "0" || !klasor || !env.TT_BACKUP_PASSWORD) {
    log("bilgi", "yedek zamanlayıcı kapalı", { neden: env.TT_YEDEK_ZAMANLAYICI === "0" ? "TT_YEDEK_ZAMANLAYICI=0" : "TT_BACKUP_DIR / TT_BACKUP_PASSWORD tanımlı değil" });
    return null;
  }
  const saatler = saatleriCoz(env.TT_YEDEK_SAATLER);
  const eskiSaat = Number(env.TT_YEDEK_ESKI_SAAT || 12);
  let calisiyor = false;
  let acilis = true; // "son yedek eski" kuralı yalnız açılışta, gerekiyorsa yedek başarılana dek
  let sonDeneme = 0;
  const kontrol = (): void => {
    if (calisiyor) return;
    const d = yedekDurumuOku(klasor);
    const sonBasari = d?.sonBasari ? new Date(d.sonBasari) : d?.tamam && d.zaman ? new Date(d.zaman) : null;
    const k = yedekKarari(new Date(), sonBasari, saatler, acilis ? eskiSaat : undefined);
    if (!k.al) acilis = false;
    // Başarısız yedeği saniyede bir denemeyiz: en az 15 dakika ara.
    if (!k.al || Date.now() - sonDeneme < 15 * 60_000) return;
    calisiyor = true; sonDeneme = Date.now();
    log("bilgi", "yedek başlatıldı", { neden: k.neden });
    void calistir().then((kod) => sonucYaz(log, "yedek", kod)).catch(() => log("hata", "yedek başlatılamadı")).finally(() => { calisiyor = false; });
  };
  const t = setInterval(kontrol, 60_000); t.unref();
  setTimeout(kontrol, 5_000).unref(); // açılışta telafi
  log("bilgi", "yedek zamanlayıcı açık", { saatler: saatler.map((s) => `${String(s.saat).padStart(2, "0")}:${String(s.dk).padStart(2, "0")}`), eskiSaat });
  return { durdur: () => clearInterval(t), simdiKontrolEt: kontrol };
}

/** Yedek betiğini çalıştıran işlev; testlerde değiştirilebilir. */
export const yedekIsleyici = { calistir: betigiCalistir as () => Promise<number> };

export type OnayOncesiYedek = { durum: "alindi" } | { durum: "kapali"; neden: string };

/**
 * Geri dönüşü zor toplu işlemden (örn. mesaiyi bordroya onaylama) ÖNCE şifreli yedek alır ve bitmesini bekler (masaüstündeki "önce yedek" güvencesi).
 * Yedek ayarlanmamışsa (TT_BACKUP_DIR / TT_BACKUP_PASSWORD yok) işlem engellenmez, `kapali` döner ve çağıran uyarı verir.
 * Yedek AYARLI ama alınamazsa hata fırlatır: işlem yapılmaz (503); başka bir yedek sürüyorsa (kod 4) 409.
 */
export async function onayOncesiYedekAl(log: LogFn, env: NodeJS.ProcessEnv = process.env): Promise<OnayOncesiYedek> {
  if (!env.TT_BACKUP_DIR?.trim() || !env.TT_BACKUP_PASSWORD) return { durum: "kapali", neden: "Yedek ayarlı değil (TT_BACKUP_DIR / TT_BACKUP_PASSWORD)" };
  log("bilgi", "işlem öncesi yedek başlatıldı");
  const kod = await yedekIsleyici.calistir().catch(() => 1);
  sonucYaz(log, "işlem öncesi yedek", kod);
  if (kod === 0) return { durum: "alindi" };
  throw Object.assign(new Error(kod === 4 ? "Başka bir yedek sürüyor; bitince tekrar deneyin" : "İşlem öncesi yedek alınamadı; işlem yapılmadı"), { yedekKodu: kod });
}

/** Betiğin son çalışmadaki hata iletisi; başarısızlığın nedeni günlükte sonuç kaydıyla aynı satırda dursun. */
let betikHatasi = "";
function sonucYaz(log: LogFn, ad: string, kod: number): void {
  const [seviye, sonuc] = kod === 0 ? ["bilgi", "bitti"] as const : kod === 3 ? ["uyari", "alındı ama ikinci kopya yazılamadı"] as const : kod === 4 ? ["uyari", "atlandı; başka bir yedek sürüyor"] as const : ["hata", "alınamadı"] as const;
  log(seviye, `${ad} ${sonuc}`, { cikisKodu: kod, ...(kod !== 0 && betikHatasi ? { hata: betikHatasi } : {}) });
}

function betigiCalistir(): Promise<number> {
  const betik = fileURLToPath(new URL("../scripts/yedek.mjs", import.meta.url));
  return new Promise((coz) => {
    // Betik parola yazmaz.
    betikHatasi = "";
    const p = spawn(process.execPath, [betik], { stdio: ["ignore", "inherit", "pipe"] });
    p.stderr.setEncoding("utf8").on("data", (m: string) => { betikHatasi = (betikHatasi + m).trim().slice(0, 1000); });
    p.on("close", (kod) => coz(kod ?? 1)); p.on("error", () => coz(1));
  });
}
