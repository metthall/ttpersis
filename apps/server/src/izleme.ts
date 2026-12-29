/**
 * Sunucu izleme: sunucu açıkken dakikada bir ölçüm yazar (`metrics`, 30 gün saklanır); kesintiler eksik ölçümlerden ve değişen `acilis` değerinden bulunur.
 * Yönetim sayfası > Sunucu gösterir (rotalar/sunucu-durum.ts). Kişisel veri, istek yolu ve kullanıcı adı ölçülmez.
 */
import { statfs } from "node:fs/promises";
import { cpus, freemem } from "node:os";
import { fileURLToPath } from "node:url";
import type { Sorgulayici } from "@bordro/db-pg";
import type { Log } from "./log.js";

export const OLCUM_ARA_MS = 60_000;
export const SAKLAMA_GUN = 30;
/** Ölçümler arasındaki bundan uzun boşluk kesinti sayılır (ağır bir hesap tek ölçümü geciktirebilir). */
const KESINTI_DK = 3;
const MB = 1024 * 1024;

/** Bu sunucu sürecinin başlama anı. */
export const SUREC_ACILIS = new Date(Math.round(Date.now() - process.uptime() * 1000));

const sayac = { istek: 0, hata: 0, ms: 0 };
/** Her biten istek için sunucu.ts çağırır; toplamlar bir sonraki ölçüme yazılır. */
export function istekSay(durum: number, ms: number): void {
  sayac.istek++; sayac.ms += ms;
  if (durum >= 500) sayac.hata++;
}

const DEPO = fileURLToPath(new URL("../../..", import.meta.url));
/** Sunucu klasörünün bulunduğu sürücü (veritabanı ve yedekler de oradadır). */
export async function diskDurumu(): Promise<{ bosMb: number; toplamMb: number } | null> {
  try { const d = await statfs(process.env.TT_ROOT?.trim() || DEPO); return { bosMb: Math.floor((d.bavail * d.bsize) / MB), toplamMb: Math.floor((d.blocks * d.bsize) / MB) }; } catch { return null; }
}

const islemciAni = (): { bos: number; toplam: number } => {
  let bos = 0, toplam = 0;
  for (const { times: t } of cpus()) { bos += t.idle; toplam += t.idle + t.user + t.nice + t.sys + t.irq; }
  return { bos, toplam };
};
let oncekiIslemci = islemciAni();

export async function olcumYaz(db: Sorgulayici, acilis: Date = SUREC_ACILIS): Promise<void> {
  const disk = await diskDurumu();
  const t0 = performance.now();
  await db.query("SELECT 1");
  const dbMs = performance.now() - t0;
  const simdi = islemciAni(), fark = simdi.toplam - oncekiIslemci.toplam;
  const islemci = fark > 0 ? Math.min(100, Math.max(0, 100 * (1 - (simdi.bos - oncekiIslemci.bos) / fark))) : null;
  oncekiIslemci = simdi;
  const s = { ...sayac };
  await db.query(
    `INSERT INTO metrics (acilis, db_ms, islemci_yuzde, bellek_mb, bos_bellek_mb, bos_disk_mb, istek, hata, yanit_ms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [acilis, dbMs, islemci, Math.round(process.memoryUsage().rss / MB), Math.round(freemem() / MB), disk?.bosMb ?? null, s.istek, s.hata, s.istek ? s.ms / s.istek : null]);
  sayac.istek -= s.istek; sayac.hata -= s.hata; sayac.ms -= s.ms; // yazılamayan sayılar sonraki ölçüme kalır
}

export function izlemeBaslat(db: Sorgulayici, log: Log): { durdur(): void } {
  let calisiyor = false, bozuk = false, sonTemizlik = 0;
  const olc = async (): Promise<void> => {
    if (calisiyor) return;
    calisiyor = true;
    try {
      await olcumYaz(db);
      if (Date.now() - sonTemizlik > 86_400_000) { await db.query("DELETE FROM metrics WHERE zaman < now() - make_interval(days => $1)", [SAKLAMA_GUN]); sonTemizlik = Date.now(); }
      if (bozuk) log("bilgi", "izleme ölçümü yeniden yazılıyor");
      bozuk = false;
    } catch (e) {
      if (!bozuk) log("uyari", "izleme ölçümü yazılamadı", { hata: (e as Error).message }); // düzelene dek bir kez
      bozuk = true;
    } finally { calisiyor = false; }
  };
  const t = setInterval(() => void olc(), OLCUM_ARA_MS); t.unref();
  void olc();
  return { durdur: () => clearInterval(t) };
}

/** Grafik aralığı (gün) → nokta aralığı (dakika). */
export const ARALIKLAR: Readonly<Record<number, number>> = { 1: 10, 7: 60, 30: 240 };

export interface OlcumNoktasi { zaman: Date; dbMs: number; islemci: number | null; bosBellekMb: number; istek: number; hata: number; yanitMs: number | null }
export interface Kesinti { baslangic: Date; bitis: Date; yenidenBasladi: boolean }

export async function olcumGecmisi(db: Sorgulayici, gun: number): Promise<{ aralikDk: number; ilk: Date | null; noktalar: OlcumNoktasi[]; kesintiler: Kesinti[] }> {
  const aralikDk = ARALIKLAR[gun]!;
  const noktalar = (await db.query<OlcumNoktasi>(
    `SELECT date_bin(make_interval(mins => $2), zaman, TIMESTAMPTZ '2026-01-01 00:00+03') AS zaman,
            avg(db_ms)::float8 AS "dbMs", avg(islemci_yuzde)::float8 AS islemci, min(bos_bellek_mb) AS "bosBellekMb",
            sum(istek)::int AS istek, sum(hata)::int AS hata, (sum(yanit_ms * istek) / nullif(sum(istek), 0))::float8 AS "yanitMs"
       FROM metrics WHERE zaman > now() - make_interval(days => $1) GROUP BY 1 ORDER BY 1`, [gun, aralikDk])).rows;
  const kesintiler = (await db.query<Kesinti>(
    `WITH s AS (SELECT zaman, acilis, lag(zaman) OVER w AS onceki, lag(acilis) OVER w AS onceki_acilis FROM metrics WINDOW w AS (ORDER BY zaman))
     SELECT onceki AS baslangic, CASE WHEN acilis > onceki THEN acilis ELSE zaman END AS bitis, acilis <> onceki_acilis AS "yenidenBasladi"
       FROM s WHERE zaman > now() - make_interval(days => $1) AND onceki IS NOT NULL
        AND (acilis <> onceki_acilis OR zaman - onceki > make_interval(mins => $2))
      ORDER BY zaman DESC LIMIT 50`, [gun, KESINTI_DK])).rows;
  const ilk = (await db.query<{ ilk: Date | null }>("SELECT min(zaman) AS ilk FROM metrics")).rows[0]!.ilk;
  return { aralikDk, ilk, noktalar, kesintiler };
}
