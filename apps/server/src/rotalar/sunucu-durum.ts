/**
 * Yönetim sayfası > Sunucu: hizmet, veritabanı, yedek, Google Drive kopyası, disk, sertifika ve izleme geçmişi. YALNIZ OKUR.
 * Güncelleme, geri yükleme ve yeniden başlatma buradan yapılmaz (menü: ttpersis.cmd). Parola, anahtar ve klasör yolu dönmez.
 */
import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { totalmem } from "node:os";
import { join } from "node:path";
import { migrasyonDosyalari, uygulananlar } from "@bordro/db-pg";
import { jsonYanit } from "../http.js";
import { ARALIKLAR, diskDurumu, olcumGecmisi, SUREC_ACILIS } from "../izleme.js";
import { HttpHatasi } from "../kimlik.js";
import { yedekListesi } from "../rpc/sistem.js";
import type { Rota } from "../sunucu.js";
import { saatleriCoz, yedekUyarilari } from "../yedek-plan.js";
import { driveDurumuOku, yedekDurumuOku } from "../yedek-zamanlayici.js";
import { SURUM } from "./saglik.js";

/** Menü 1 (Durum) ile aynı eşik. */
const DISK_UYARI_MB = 20 * 1024;
const SERTIFIKA_UYARI_GUN = 30;

const yolsuz = (m: unknown): string | null => (typeof m === "string" && m ? m.replace(/(?:[A-Za-z]:\\|\\\\)[^\r\n"]*/g, "…") : null);

function sertifikaBitis(): Date | null {
  const yol = process.env.TT_TLS_CERT?.trim();
  if (!yol) return null;
  try { return new Date(new X509Certificate(readFileSync(yol)).validTo); } catch { return null; }
}

export interface UyariGirdisi { yedekAcik: boolean; yedekUyarilari: string[]; driveAcik: boolean; bosDiskMb: number | null; sertifikaBitis: Date | null; simdi: Date }
/** Sayfanın üstündeki "dikkat" listesi; boşsa her şey yolundadır. */
export function durumUyarilari(g: UyariGirdisi): string[] {
  const u: string[] = [];
  if (!g.yedekAcik) u.push("Otomatik yedek kapalı. Açmak için sunucuda ttpersis menüsü, 9 > 10.");
  else {
    u.push(...g.yedekUyarilari);
    if (!g.driveAcik) u.push("Google Drive kopyası kapalı; yedekler yalnız sunucu bilgisayarında. Açmak için sunucuda ttpersis menüsü, 9 > 11.");
  }
  if (g.bosDiskMb !== null && g.bosDiskMb < DISK_UYARI_MB) u.push(`Diskte yer azalıyor: ${Math.floor(g.bosDiskMb / 1024)} GB boş.`);
  if (g.sertifikaBitis) {
    const gun = Math.floor((g.sertifikaBitis.getTime() - g.simdi.getTime()) / 86_400_000);
    if (gun < 0) u.push("HTTPS sertifikasının süresi doldu. Yenilemek için sunucuda ttpersis menüsü, 9 > 3.");
    else if (gun < SERTIFIKA_UYARI_GUN) u.push(`HTTPS sertifikası ${gun} gün sonra bitiyor. Yenilemek için sunucuda ttpersis menüsü, 9 > 3.`);
  }
  return u;
}

export const sunucuDurumRotasi: Rota = {
  yontem: "GET", desen: "/api/sunucu-durum", izin: "kullanici.yonet",
  async yurut(c) {
    const gun = Number(c.sorgu.get("gun") ?? 1);
    if (!Object.hasOwn(ARALIKLAR, gun)) throw new HttpHatasi(422, "gecersiz-girdi", "gun 1, 7 ya da 30 olmalı");
    const t0 = performance.now();
    await c.db.query("SELECT 1");
    const dbMs = Math.round(performance.now() - t0);
    const vt = (await c.db.query<{ boyut: number; surum: string }>("SELECT pg_database_size(current_database()) AS boyut, current_setting('server_version') AS surum")).rows[0]!;
    const simdi = new Date();
    const klasor = process.env.TT_BACKUP_DIR?.trim() || null;
    const yedekAcik = Boolean(klasor && process.env.TT_BACKUP_PASSWORD && process.env.TT_YEDEK_ZAMANLAYICI !== "0");
    const saatler = saatleriCoz(process.env.TT_YEDEK_SAATLER);
    const y = klasor ? yedekDurumuOku(klasor) : null, d = klasor ? driveDurumuOku(klasor) : null;
    const [disk, sema, gecmis, dosyalar] = await Promise.all([diskDurumu(), uygulananlar(c.db), olcumGecmisi(c.db, gun), yedekListesi()]);
    const bitis = sertifikaBitis();
    const uyarilar = durumUyarilari({
      yedekAcik, driveAcik: d !== null, bosDiskMb: disk?.bosMb ?? null, sertifikaBitis: bitis, simdi,
      yedekUyarilari: yedekUyarilari(y && { ...y, hata: yolsuz(y.hata) }, simdi, SUREC_ACILIS, { graceDk: Number(process.env.TT_YEDEK_UYARI_BEKLEME_DK ?? 20), saatler, drive: d }).filter((m) => !m.startsWith("İkinci kopya")),
    });
    jsonYanit(c.yanit, 200, {
      uyarilar,
      sunucu: { hizmet: process.env.TT_BEKCI === "1", acilis: SUREC_ACILIS, surum: SURUM, node: process.version, bellekMb: Math.round(process.memoryUsage().rss / 1048576), toplamBellekMb: Math.round(totalmem() / 1048576) },
      veritabani: { ms: dbMs, boyut: vt.boyut, surum: vt.surum, sema: sema.length, beklenen: migrasyonDosyalari().length },
      yedek: {
        acik: yedekAcik, suruyor: klasor ? kilitVar(klasor) : false, saatler: saatler.map((s) => `${String(s.saat).padStart(2, "0")}:${String(s.dk).padStart(2, "0")}`),
        sonBasari: y?.sonBasari ?? (y?.tamam ? y.zaman : null) ?? null, sonDeneme: y?.zaman ?? null, tamam: y?.tamam ?? null, hata: yolsuz(y?.hata), dosyalar,
      },
      drive: { acik: d !== null, sonBasari: d?.sonBasari ?? null, sonDeneme: d?.zaman || null, tamam: d?.tamam ?? null, sonYedek: d?.sonYedek ?? null, adet: d?.adet ?? null, hata: yolsuz(d?.hata) },
      disk, sertifikaBitis: bitis, gecmis: { gun, ...gecmis },
    });
  },
};

/** yedek.mjs çalışırken durur; 3 saatten eski kilit (kapanan bilgisayar) yok sayılır, betikteki kuralla aynı. */
function kilitVar(klasor: string): boolean {
  const k = join(klasor, "yedek.kilit");
  try { return existsSync(k) && Date.now() - statSync(k).mtimeMs < 3 * 3_600_000; } catch { return false; }
}
