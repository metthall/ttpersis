/**
 * Veritabanı izleme (yönetim sayfası > Veritabanı): yavaş sorgular, günlük tablo boyutları ve gece çalışan veri bütünlüğü denetimi.
 * Sunucu açıkken dakikada bir uyanır; ağır iş yapmaz (boyut günde bir, bütünlük gece). Sorgu parametresi, sonuç ve hata metni hiçbir yere yazılmaz.
 */
import { createHash } from "node:crypto";
import type { Havuz, Sorgulayici } from "@bordro/db-pg";
import type { Log } from "./log.js";
import { veriKontrolu, type KontrolSonucu } from "./rpc/sistem.js";

export const YAVAS_MS = 500;
const SORGU_SAKLA_GUN = 30, BOYUT_SAKLA_GUN = 400, DENETIM_SAKLA_GUN = 90;
const BUGUN = "(now() AT TIME ZONE 'Europe/Istanbul')::date";

// ── Yavaş sorgular ──
interface Yavas { sorgu: string; adet: number; toplamMs: number; enUzunMs: number }
const birikim = new Map<string, Yavas>();
const EN_COK_SORGU = 200;

const KENDI = "/* izleme */ ";
/** İzlemenin kendi sorguları için: işaretli sorgu yavaş sorgu sayılmaz, yoksa gece denetimi kendini uyarı yapar. */
export const izlemeSorgusu = (db: Sorgulayici): Sorgulayici => ({ query: (metin: string, degerler?: unknown[]) => db.query(KENDI + metin, degerler) }) as Sorgulayici;

/** Sorgu metninden değer olabilecek her şeyi siler: yorumlar, metin sabitleri ('..', E'..', $$..$$), tırnaklı adlar ve sayılar. $1 gibi yer tutucular kalır. */
export function sorguTemizle(metin: string): string {
  return metin.slice(0, 20_000)
    .replace(/\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\1\$|$)|(?<!\w)[eE]'[^'\\]*(?:(?:\\[\s\S]|'')[^'\\]*)*(?:'|$)|'[^']*(?:''[^']*)*(?:'|$)|"[^"]*(?:""[^"]*)*(?:"|$)|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (p) => (p.startsWith("--") || p.startsWith("/*") ? " " : p.startsWith("\"") ? "…" : "?"))
    .replace(/(?<![\w$.])\d[\d_]*(?:\.\d+)?/g, "?")
    .replace(/\s+/g, " ").trim().slice(0, 600);
}

export function sorguSay(metin: string, ms: number): void {
  if (ms < YAVAS_MS || metin.startsWith(KENDI) || /^\s*(VACUUM|COMMIT|BEGIN|ROLLBACK)\b/i.test(metin)) return;
  const sorgu = sorguTemizle(metin), ozet = createHash("sha256").update(sorgu).digest("hex").slice(0, 16);
  const v = birikim.get(ozet);
  if (v) { v.adet++; v.toplamMs += ms; v.enUzunMs = Math.max(v.enUzunMs, ms); }
  else if (birikim.size < EN_COK_SORGU) birikim.set(ozet, { sorgu, adet: 1, toplamMs: ms, enUzunMs: ms });
}

const izlenen = new WeakSet<object>();
type SorguIslevi = (...a: unknown[]) => unknown;
/** Havuzun bağlantılarındaki sorguların süresini ölçer. pg'nin üç çağrı biçimi de (geri çağırma, söz, hazır Query nesnesi) olduğu gibi çalışır. */
export function sorguIzle(havuz: Havuz): void {
  if (izlenen.has(havuz)) return;
  izlenen.add(havuz);
  havuz.on("connect", (istemci) => {
    const hedef = istemci as unknown as { query: SorguIslevi }, asil = hedef.query.bind(istemci) as SorguIslevi;
    hedef.query = (...a: unknown[]) => {
      const ilk = a[0] as { text?: unknown; submit?: unknown } | string | undefined;
      const metin = typeof ilk === "string" ? ilk : typeof ilk?.text === "string" ? ilk.text : null;
      if (metin === null || (typeof ilk === "object" && typeof ilk.submit === "function")) return asil(...a);
      const t0 = performance.now(), bitti = (): void => { try { sorguSay(metin, performance.now() - t0); } catch { /* ölçüm sorguyu asla bozmaz */ } };
      const son = a.at(-1);
      if (typeof son === "function") return asil(...a.slice(0, -1), (...s: unknown[]) => { bitti(); (son as SorguIslevi)(...s); });
      const r = asil(...a) as Promise<unknown> | undefined;
      if (r && typeof r.then === "function") r.then(bitti, bitti);
      return r;
    };
  });
}

export async function yavasSorguYaz(db: Sorgulayici): Promise<void> {
  if (!birikim.size) return;
  const l = [...birikim];
  birikim.clear();
  try {
    await db.query(
      `INSERT INTO vt_yavas_sorgu (gun, ozet, sorgu, adet, toplam_ms, en_uzun_ms)
       SELECT ${BUGUN}, * FROM unnest($1::text[], $2::text[], $3::int[], $4::float8[], $5::float8[])
       ON CONFLICT (gun, ozet) DO UPDATE SET adet = vt_yavas_sorgu.adet + EXCLUDED.adet, toplam_ms = vt_yavas_sorgu.toplam_ms + EXCLUDED.toplam_ms,
         en_uzun_ms = GREATEST(vt_yavas_sorgu.en_uzun_ms, EXCLUDED.en_uzun_ms)`,
      [l.map(([o]) => o), l.map(([, v]) => v.sorgu), l.map(([, v]) => v.adet), l.map(([, v]) => v.toplamMs), l.map(([, v]) => v.enUzunMs)]);
  } catch (e) {
    for (const [o, v] of l) { // yazılamayan sayılar sonraki dakikaya kalır
      const y = birikim.get(o);
      if (y) { y.adet += v.adet; y.toplamMs += v.toplamMs; y.enUzunMs = Math.max(y.enUzunMs, v.enUzunMs); } else birikim.set(o, v);
    }
    throw e;
  }
}

// ── Günlük tablo boyutu ──
/** Bugünün satırları yoksa yazar; yazdıysa true. */
export async function boyutYaz(db: Sorgulayici): Promise<boolean> {
  if ((await db.query(`SELECT 1 FROM vt_boyut WHERE gun = ${BUGUN} LIMIT 1`)).rowCount) return false;
  await db.query(
    `INSERT INTO vt_boyut (gun, tablo, satir, boyut, tarama)
     SELECT ${BUGUN}, c.relname, GREATEST(c.reltuples, 0)::bigint, pg_total_relation_size(c.oid), COALESCE(s.seq_tup_read, 0)
       FROM pg_class c LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
      WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace
     ON CONFLICT DO NOTHING`);
  await db.query(`DELETE FROM vt_boyut WHERE gun < ${BUGUN} - $1::int`, [BOYUT_SAKLA_GUN]);
  await db.query(`DELETE FROM vt_yavas_sorgu WHERE gun < ${BUGUN} - $1::int`, [SORGU_SAKLA_GUN]);
  return true;
}

// ── Veri bütünlüğü ──
/** Aylık satış özeti (satis_ay_kisi, satis_ay_urun_grubu) ayrıntıyla aynı toplamı vermeli: raporlar özetten okur. */
const SATIS_OZETI = `
  SELECT 'satis_dosya #' || d.id AS ornek FROM satis_dosya d
    LEFT JOIN (SELECT dosya_id, sum(net_kurus) AS t FROM satis_gunluk GROUP BY 1) g ON g.dosya_id = d.id
    LEFT JOIN (SELECT dosya_id, sum(net_kurus) AS t FROM satis_ay_kisi GROUP BY 1) k ON k.dosya_id = d.id
    LEFT JOIN (SELECT dosya_id, sum(net_kurus) AS t FROM satis_gunluk_urun GROUP BY 1) u ON u.dosya_id = d.id
    LEFT JOIN (SELECT dosya_id, sum(net_kurus) AS t FROM satis_ay_urun_grubu GROUP BY 1) r ON r.dosya_id = d.id
   WHERE COALESCE(g.t, 0) <> COALESCE(k.t, 0) OR COALESCE(u.t, 0) <> COALESCE(r.t, 0) ORDER BY d.id LIMIT 5000`;

let denetimSozu: Promise<KontrolSonucu[]> | null = null;
export const denetimSuruyor = (): boolean => denetimSozu !== null;
/** Kuralları çalıştırır ve sonucu saklar. Aynı anda tek denetim: ikinci isteyen süren denetimin sonucunu alır. */
export function butunlukDenetle(db: Havuz, baslatan: string): Promise<KontrolSonucu[]> {
  return (denetimSozu ??= (async () => {
    const q = izlemeSorgusu(db), sonuc = await veriKontrolu(q);
    const satis = { kod: "satis-ozet", baslik: "Aylık satış özeti ayrıntıyla uyuşmuyor", seviye: "HATA" as const };
    try {
      const r = (await q.query<{ ornek: string }>(SATIS_OZETI)).rows;
      sonuc.push({ ...satis, adet: r.length, ornekler: r.slice(0, 20).map((x) => x.ornek) });
    } catch { sonuc.push({ ...satis, seviye: "UYARI", adet: 1, ornekler: ["Bu kural çalıştırılamadı"] }); }
    await db.query("INSERT INTO vt_denetim (zaman, baslatan, sonuc) VALUES (clock_timestamp(), $1, $2)", [baslatan, JSON.stringify(sonuc)]);
    await db.query("DELETE FROM vt_denetim WHERE zaman < now() - make_interval(days => $1)", [DENETIM_SAKLA_GUN]);
    return sonuc;
  })().finally(() => { denetimSozu = null; }));
}

/** Gece 02–06 arasında, son denetim 20 saatten eskiyse. Sunucu geceleri kapalıysa 36 saat sonra gündüz de çalışır; ilk kez açılan sunucuda beklemez. */
export function denetimZamani(simdi: Date, son: Date | null): boolean {
  if (!son) return true;
  const saat = (simdi.getTime() - son.getTime()) / 3_600_000;
  const yerel = Number(simdi.toLocaleString("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hour12: false }));
  return saat > 36 || (saat > 20 && yerel >= 2 && yerel < 6);
}

export function vtIzlemeBaslat(db: Havuz, log: Log): { durdur(): void } {
  let calisiyor = false, bozuk = false, sonDeneme = 0;
  const tur = async (): Promise<void> => {
    if (calisiyor) return;
    calisiyor = true;
    try {
      await yavasSorguYaz(db);
      await boyutYaz(db);
      const son = (await db.query<{ son: Date | null }>("SELECT max(zaman) AS son FROM vt_denetim WHERE baslatan = 'zaman'")).rows[0]!.son;
      if (denetimZamani(new Date(), son) && Date.now() - sonDeneme > 3_600_000) { // sonuç yazılamazsa ağır denetim her dakika yinelenmesin
        sonDeneme = Date.now();
        const sorun = (await butunlukDenetle(db, "zaman")).filter((x) => x.adet > 0).length;
        log(sorun ? "uyari" : "bilgi", "veri bütünlüğü denetlendi", { sorunluKural: sorun });
      }
      bozuk = false;
    } catch (e) {
      if (!bozuk) log("uyari", "veritabanı izlemesi yazılamadı", { kod: (e as { code?: string }).code ?? null }); // düzelene dek bir kez
      bozuk = true;
    } finally { calisiyor = false; }
  };
  const t = setInterval(() => void tur(), 60_000); t.unref();
  return { durdur: () => clearInterval(t) };
}
