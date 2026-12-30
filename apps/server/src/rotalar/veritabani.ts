/**
 * Yönetim sayfası > Veritabanı: performans, kapasite, bakım, yedek, veri bütünlüğü, güvenlik ve yapı değişiklikleri.
 * Amaç sorunu büyümeden göstermek: her satır bir denetimdir; "dikkat" ve "kotu" olanlar sayfanın üstünde ve sol menüde sayılır.
 * Eylemler: bir tabloya bakım (VACUUM ANALYZE; veri değiştirmez, okuma ve yazmayı durdurmaz) ve bütünlük denetimini hemen çalıştırma. İkisi de denetim izine yazılır.
 * Uygulama rolü süper kullanıcı değildir: PostgreSQL'in göstermediği değer "bilinmiyor" yazılır, iyi sayılmaz.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrasyonDosyalari, uygulananlar, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { jsonYanit } from "../http.js";
import { diskDurumu } from "../izleme.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import type { KontrolSonucu } from "../rpc/sistem.js";
import type { Rota } from "../sunucu.js";
import { butunlukDenetle, denetimSuruyor, izlemeSorgusu } from "../vt-izleme.js";
import { yedekAcikMi, zamanliIsler, type IsDurumu } from "./isler.js";
import { DISK_UYARI_MB } from "./sunucu-durum.js";

export type Alan = "performans" | "kapasite" | "bakim" | "yedek" | "butunluk" | "guvenlik" | "yapi";
export type Durum = "iyi" | "dikkat" | "kotu" | "bilgi" | "bilinmiyor";
export interface Denetim { alan: Alan; kod: string; ad: string; durum: Durum; deger: string; not: string | null }

const MB = 1024 * 1024;
const tr = (n: number, ondalik = 0): string => n.toLocaleString("tr-TR", { maximumFractionDigits: ondalik });
export const boyutYazisi = (b: number): string => (b >= 1024 * MB ? `${tr(b / 1024 / MB, 1)} GB` : b >= MB ? `${tr(b / MB, 1)} MB` : `${tr(Math.ceil(b / 1024))} KB`);
const seviye = (n: number, dikkat: number, kotu: number): Durum => (n >= kotu ? "kotu" : n >= dikkat ? "dikkat" : "iyi");

// ── Eşikler (gerekçeleri docs/sunucu/mimari.md) ──
const YAVAS_ORT_MS = 1000, YAVAS_ADET = 5;
const TARAMA_SATIR = 100_000, TARAMA_GUNLUK = 50;
const XID_DIKKAT = 500e6, XID_KOTU = 1e9;
const PROVA_GUN = 35;
const DISK_KOTU_MB = 5 * 1024;

export interface DiskTahmini { gun: number | null; olcumGunu: number }
/** Günlük en düşük boş alanın eğiliminden diskin kaç günde dolacağı. En az 14 gün ölçüm ve düzenli bir azalma yoksa tahmin verilmez. */
export async function diskTahmini(q: Sorgulayici): Promise<DiskTahmini> {
  const r = (await q.query<{ gunler: number; egim: number | null; r2: number | null; son: number | null }>(
    `WITH g AS (SELECT (zaman AT TIME ZONE 'Europe/Istanbul')::date AS gun, min(bos_disk_mb) AS bos FROM metrics WHERE bos_disk_mb IS NOT NULL GROUP BY 1)
     SELECT count(*)::int AS gunler, regr_slope(bos, gun - DATE '2026-01-01') AS egim, regr_r2(bos, gun - DATE '2026-01-01') AS r2, (array_agg(bos ORDER BY gun DESC))[1] AS son FROM g`)).rows[0]!;
  const yeterli = r.gunler >= 14 && r.egim !== null && r.egim < 0 && (r.r2 ?? 0) > 0.7 && r.son !== null;
  return { gun: yeterli ? Math.floor(r.son! / -r.egim!) : null, olcumGunu: r.gunler };
}

export interface Prova { tamam: boolean; zaman: string; sonBasari: string | null; sureSn: number | null }
/** Geri yükleme denemesinin sonucu (scripts/geri-yukleme-denemesi.mjs yazar). */
export function provaOku(klasor: string | undefined): Prova | null {
  if (!klasor?.trim()) return null;
  try { return JSON.parse(readFileSync(join(klasor.trim(), "prova-durum.json"), "utf8")) as Prova; } catch { return null; }
}
export function provaDenetimi(p: Prova | null, yedekAcik: boolean, simdi: Date): Denetim {
  const t = { alan: "yedek" as const, kod: "prova", ad: "Geri yükleme denemesi" }, nasil = "Sunucuda ttpersis menüsü, 5. Yedeği ayrı bir deneme veritabanına açar, gerçek veriye dokunmaz.";
  if (!p || Number.isNaN(Date.parse(p.zaman))) return { ...t, durum: yedekAcik ? "dikkat" : "bilgi", deger: "Kayıt yok", not: `Denenmemiş yedeğe güvenilmez; ayda bir denenir. ${nasil}` };
  if (!p.tamam) return { ...t, durum: "kotu", deger: "Son deneme başarısız", not: nasil };
  const gun = Math.floor((simdi.getTime() - new Date(p.zaman).getTime()) / 86_400_000);
  return { ...t, durum: gun > PROVA_GUN ? "dikkat" : "iyi", deger: gun < 1 ? "Bugün başarılı" : `${gun} gün önce başarılı`, not: gun > PROVA_GUN ? `Ayda bir denenir. ${nasil}` : p.sureSn ? `Geri yükleme ${tr(p.sureSn)} sn sürdü.` : null };
}

interface Sayilar {
  baglanti: number; enCok: number; bekleyen: number; uzun: number; gizli: number; kilitlenme: number; onbellek: number | null; saglamaHatasi: number | null; saglama: string;
  xid: number; mxid: number; boyut: number; autovacuum: string; bellek: string; superMi: boolean; superSayisi: number; dinlenen: string; tetik: number; gecersiz: string[];
}

interface Silme { gun: string; kullanici: string; tablo: string; adet: number }
/** Toplu silmeler saatte bir okunur: denetim izi büyüktür, dakikalık okuma kendi başına yük (ve "indeks adayı" uyarısı) olur. */
const silmeBellegi = new WeakMap<Havuz, { zaman: number; liste: Silme[] }>();
async function toplaSilmeler(db: Havuz, q: Sorgulayici): Promise<Silme[]> {
  const b = silmeBellegi.get(db);
  if (b && Date.now() - b.zaman < 3_600_000) return b.liste;
  const liste = (await q.query<Silme>(
    `SELECT (zaman AT TIME ZONE 'Europe/Istanbul')::date AS gun, kullanici, tablo, count(*)::int AS adet FROM denetim_izi
      WHERE zaman > now() - interval '7 days' AND islem = 'SİL' GROUP BY 1, 2, 3 HAVING count(*) >= 50 ORDER BY 1 DESC, 4 DESC LIMIT 10`)).rows;
  silmeBellegi.set(db, { zaman: Date.now(), liste });
  return liste;
}
const kuyruk = new WeakMap<Havuz, boolean>();

/** Bir bölüm okunamazsa (kilitli tablo, süre sınırı) yalnız o satırlar "bilinmiyor" olur; sayfanın geri kalanı görünür. */
const dene = <T>(f: () => Promise<T>): Promise<T | null> => f().catch(() => null);
async function topla(db: Havuz, q: Sorgulayici) {
  const s = (await q.query<Sayilar>(
    `SELECT (SELECT sum(numbackends)::int FROM pg_stat_database) AS baglanti, current_setting('max_connections')::int AS "enCok",
       (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query_start < now() - interval '10 seconds') AS bekleyen,
       (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '5 minutes' AND backend_type = 'client backend' AND application_name <> 'pg_dump' AND query NOT ILIKE 'VACUUM%') AS uzun,
       (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND usename <> current_user AND NOT pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') AND backend_type IS NULL) AS gizli,
       d.deadlocks::int AS kilitlenme, CASE WHEN d.blks_hit + d.blks_read > 100000 THEN d.blks_hit::float8 / (d.blks_hit + d.blks_read) END AS onbellek,
       d.checksum_failures::int AS "saglamaHatasi", current_setting('data_checksums') AS saglama,
       age(b.datfrozenxid)::float8 AS xid, mxid_age(b.datminmxid)::float8 AS mxid, pg_database_size(b.oid)::float8 AS boyut,
       current_setting('autovacuum') AS autovacuum, current_setting('shared_buffers') AS bellek,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS "superMi", (SELECT count(*)::int FROM pg_roles WHERE rolsuper AND rolcanlogin) AS "superSayisi",
       current_setting('listen_addresses') AS dinlenen,
       (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'denetim_izi'::regclass AND tgname IN ('tr_denetim_degismez', 'tr_denetim_truncate') AND tgenabled IN ('O', 'A')) AS tetik,
       ARRAY(SELECT c.relname::text FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE NOT i.indisvalid AND c.relnamespace = current_schema()::regnamespace
             UNION ALL SELECT conname::text FROM pg_constraint WHERE NOT convalidated AND contype IN ('f', 'c') AND connamespace = current_schema()::regnamespace) AS gecersiz
     FROM pg_stat_database d JOIN pg_database b ON b.oid = d.datid WHERE d.datname = current_database()`)).rows[0]!;
  const yavas = await dene(async () => (await q.query<{ sorgu: string; adet: number; ortMs: number; enUzunMs: number; sonGun: string }>(
    `SELECT max(sorgu) AS sorgu, sum(adet)::int AS adet, sum(toplam_ms) / sum(adet) AS "ortMs", max(en_uzun_ms) AS "enUzunMs", max(gun) AS "sonGun"
       FROM vt_yavas_sorgu WHERE gun > current_date - 7 GROUP BY ozet ORDER BY sum(toplam_ms) DESC LIMIT 15`)).rows);
  const tablolar = await dene(async () => (await q.query<{ tablo: string; satir: number; boyut: number; olu: number; bakimGerek: boolean; sonBakim: Date | null; buyume: number | null; buyumeGun: number | null }>(
    `SELECT c.relname AS tablo, GREATEST(c.reltuples, 0)::float8 AS satir, pg_total_relation_size(c.oid)::float8 AS boyut, COALESCE(s.n_dead_tup, 0)::float8 AS olu,
            COALESCE(s.n_dead_tup, 0) > GREATEST(10000, 2 * (current_setting('autovacuum_vacuum_threshold')::int + current_setting('autovacuum_vacuum_scale_factor')::float8 * GREATEST(c.reltuples, 0))) AS "bakimGerek",
            GREATEST(s.last_vacuum, s.last_autovacuum, s.last_analyze, s.last_autoanalyze) AS "sonBakim",
            (pg_total_relation_size(c.oid) - e.boyut)::float8 AS buyume, (current_date - e.gun)::int AS "buyumeGun"
       FROM pg_class c LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
       LEFT JOIN LATERAL (SELECT boyut, gun FROM vt_boyut v WHERE v.tablo = c.relname AND v.gun BETWEEN current_date - 30 AND current_date - 1 ORDER BY v.gun LIMIT 1) e ON TRUE
      WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace ORDER BY pg_total_relation_size(c.oid) DESC`)).rows);
  // Sayaç yedekte de artar; sıfırlanmışsa (fark eksi) o gün atlanır.
  const taranan = await dene(async () => (await q.query<{ tablo: string; gunluk: number }>(
    `SELECT tablo, max(fark / satir)::int AS gunluk FROM (SELECT tablo, gun, satir, tarama - lag(tarama) OVER w AS fark, gun - lag(gun) OVER w AS ara FROM vt_boyut WHERE gun > current_date - 8 WINDOW w AS (PARTITION BY tablo ORDER BY gun)) x
      WHERE ara = 1 AND satir >= $1 AND fark > satir * $2 GROUP BY tablo ORDER BY 2 DESC LIMIT 5`, [TARAMA_SATIR, TARAMA_GUNLUK])).rows);
  const gocler = (await q.query<{ surum: number; ad: string; saglama: string; uygulama: Date }>("SELECT surum, ad, saglama, uygulama FROM sema_surumu ORDER BY surum DESC")).rows;
  const silmeler = await dene(() => toplaSilmeler(db, q));
  const butunluk = await dene(async () => (await q.query<{ zaman: Date; baslatan: string; sonuc: KontrolSonucu[] }>("SELECT zaman, baslatan, sonuc FROM vt_denetim ORDER BY zaman DESC LIMIT 1")).rows[0] ?? undefined);
  // Anlık yığılma uyarı değildir: art arda iki ölçümde görülmeli.
  const kuyrukVar = db.waitingCount > 0, surekli = kuyrukVar && kuyruk.get(db) === true;
  kuyruk.set(db, kuyrukVar);
  return { s, yavas, tablolar, taranan, gocler, silmeler, butunluk, tahmin: await dene(() => diskTahmini(q)), isler: await dene(() => zamanliIsler(q, new Date())), havuzBekleyen: surekli ? db.waitingCount : 0 };
}
type Toplanan = Awaited<ReturnType<typeof topla>>;

const IS_DURUM: Record<IsDurumu, Durum> = { iyi: "iyi", dikkat: "dikkat", kotu: "kotu", suruyor: "iyi", bekliyor: "bilgi", kapali: "dikkat" };

export function denetimler(v: Toplanan, disk: { bosMb: number } | null, prova: Prova | null, yedekAcik: boolean, simdi: Date): Denetim[] {
  const { s } = v, d: Denetim[] = [];
  const ekle = (alan: Alan, kod: string, ad: string, durum: Durum, deger: string, not: string | null = null): void => { d.push({ alan, kod, ad, durum, deger, not }); };

  const okunamadi = (alan: Alan, kod: string, ad: string): void => ekle(alan, kod, ad, "bilinmiyor", "Okunamadı", "Tablo o an kilitli ya da sunucu yoğun olabilir; birazdan yenileyin.");

  const agir = (v.yavas ?? []).filter((y) => y.adet >= YAVAS_ADET && y.ortMs >= YAVAS_ORT_MS).length;
  if (!v.yavas) okunamadi("performans", "yavas", "Yavaş sorgular (7 gün)");
  else ekle("performans", "yavas", "Yavaş sorgular (7 gün)", agir ? "dikkat" : "iyi", v.yavas.length ? `${v.yavas.length} farklı sorgu` : "Yok", agir ? `${agir} sorgu sık çalışıyor ve ortalama 1 saniyeyi aşıyor; aşağıdaki listeyi Claude'a gönderin.` : "Yarım saniyeyi aşan sorgular sayılır.");
  if (!v.taranan) okunamadi("performans", "tarama", "İndeks adayı tablolar");
  else ekle("performans", "tarama", "İndeks adayı tablolar", v.taranan.length ? "dikkat" : "iyi", v.taranan.length ? v.taranan.map((t) => t.tablo).join(", ") : "Yok", v.taranan.length ? `Bu büyük tablolar günde ${TARAMA_GUNLUK} kezden çok baştan sona okunuyor; indeks gerekebilir.` : "Büyük tabloların baştan sona okunma sayısı günlük izlenir.");
  // Başka veritabanı kullanıcısının oturumunu uygulama rolü göremez: "yok" denemez.
  const temiz: Durum = s.gizli ? "bilinmiyor" : "iyi", yok = s.gizli ? "Tam görülemiyor" : "Yok", gizliNot = s.gizli ? `Başka bir programdan açılmış ${tr(s.gizli)} veritabanı bağlantısı var; ayrıntısı görülemiyor.` : null;
  ekle("performans", "kilit", "Kilit bekleyen işlem", s.bekleyen ? "dikkat" : temiz, s.bekleyen ? `${s.bekleyen} işlem bekliyor` : yok, s.bekleyen ? "10 saniyeden uzun süredir başka bir işlemi bekliyor. Sürerse sunucu hizmetini yeniden başlatın." : gizliNot);
  ekle("performans", "uzun", "5 dakikadan uzun açık işlem", s.uzun ? "dikkat" : temiz, s.uzun ? tr(s.uzun) : yok, s.uzun ? "Büyük bir yükleme ya da rapor olabilir. Bir saatten uzun sürerse sunucu hizmetini yeniden başlatın." : gizliNot);
  const oran = s.baglanti / s.enCok;
  ekle("performans", "baglanti", "Bağlantılar", v.havuzBekleyen > 0 && oran < 0.7 ? "dikkat" : seviye(oran, 0.7, 0.9), `${s.baglanti} / ${s.enCok}`, v.havuzBekleyen > 0 ? `${v.havuzBekleyen} istek boş bağlantı bekliyor.` : null);
  ekle("performans", "onbellek", "Bellekten okuma oranı", "bilgi", s.onbellek === null ? "Henüz yeterli ölçüm yok" : `%${tr(s.onbellek * 100, 1)}`, `Veritabanına ayrılan bellek (shared_buffers): ${s.bellek}.`);
  ekle("performans", "kilitlenme", "Karşılıklı kilitlenme", "bilgi", tr(s.kilitlenme), "İstatistikler başladığından beri. Artıyorsa Claude'a bildirin.");

  const tablolar = v.tablolar ?? [];
  const g = tablolar.filter((t) => t.buyume !== null), gunSayisi = Math.max(0, ...g.map((t) => t.buyumeGun ?? 0)), buyume = g.reduce((a, t) => a + t.buyume!, 0);
  ekle("kapasite", "boyut", "Veritabanı boyutu", "bilgi", boyutYazisi(s.boyut), v.tablolar ? `${tablolar.length} tablo. Tablo sayısı tek başına yavaşlatmaz.` : null);
  if (!v.tablolar) okunamadi("kapasite", "buyume", "Büyüme");
  else ekle("kapasite", "buyume", "Büyüme", "bilgi", gunSayisi ? `${gunSayisi} günde ${buyume < 0 ? "-" : "+"}${boyutYazisi(Math.abs(buyume))}` : "İlk ölçüm bekleniyor", gunSayisi ? null : "Günde bir ölçülür; büyüme ikinci günden sonra görünür.");
  const gun = v.tahmin?.gun ?? null;
  const diskDurum: Durum = !disk ? "bilinmiyor" : disk.bosMb < DISK_KOTU_MB ? "kotu" : gun !== null ? (gun < 30 ? "kotu" : gun < 90 || disk.bosMb < DISK_UYARI_MB ? "dikkat" : "iyi") : disk.bosMb < DISK_UYARI_MB ? "dikkat" : "iyi";
  const yer = diskDurum === "dikkat" || diskDurum === "kotu" ? " Sunucuda gereksiz dosyaları silerek yer açın." : "";
  const tahminNotu = gun !== null ? `Bu hızla yaklaşık ${tr(gun)} günde dolar.` : !v.tahmin ? null : v.tahmin.olcumGunu < 14 ? `Dolma tahmini 14 günlük ölçümden sonra başlar (şu an ${v.tahmin.olcumGunu}).` : "Düzenli bir azalma yok.";
  ekle("kapasite", "disk", "Disk", diskDurum, disk ? `${tr(disk.bosMb / 1024)} GB boş` : "Okunamadı", `${tahminNotu ?? ""}${yer}`.trim() || null);

  const olu = tablolar.filter((t) => t.bakimGerek);
  if (!v.tablolar) okunamadi("bakim", "olu", "Temizlik bekleyen tablolar");
  else ekle("bakim", "olu", "Temizlik bekleyen tablolar", olu.length ? "dikkat" : "iyi", olu.length ? olu.map((t) => t.tablo).slice(0, 5).join(", ") : "Yok", olu.length ? "Aşağıdaki listeden bu tablolara Bakım yapın." : null);
  ekle("bakim", "autovacuum", "Kendiliğinden bakım (autovacuum)", s.autovacuum === "on" ? "iyi" : "kotu", s.autovacuum === "on" ? "Açık" : "Kapalı", s.autovacuum === "on" ? null : "Kapalıyken tablolar şişer ve sorgular yavaşlar.");
  ekle("bakim", "xid", "İşlem numarası yaşı", seviye(Math.max(s.xid, s.mxid), XID_DIKKAT, XID_KOTU), `${tr(Math.max(s.xid, s.mxid) / 1e6, 1)} milyon`, "Kendiliğinden bakım 200 milyonda devreye girer; 2 milyarda veritabanı yazmayı durdurur.");
  ekle("bakim", "gecersiz", "Bozuk indeks ya da yarım kural", s.gecersiz.length ? "kotu" : "iyi", s.gecersiz.length ? s.gecersiz.slice(0, 5).join(", ") : "Yok", s.gecersiz.length ? "Yarıda kalmış bir yapı değişikliğinin izi; Claude'a bildirin." : null);
  ekle("bakim", "saglama", "Disk hatası denetimi", s.saglamaHatasi ? "kotu" : s.saglama === "on" ? "iyi" : "bilgi", s.saglamaHatasi ? `${s.saglamaHatasi} hata` : s.saglama === "on" ? "Hata yok" : "Kapalı", s.saglamaHatasi ? "Diskte bozulma var. Hemen yedek alın ve Claude'a bildirin." : null);

  if (!v.isler) okunamadi("yedek", "yedek", "Yedek alma");
  for (const i of (v.isler ?? []).filter((x) => x.kod === "yedek" || x.kod === "drive"))
    ekle("yedek", i.kod, i.ad, i.kod === "yedek" && i.durum === "bekliyor" ? "dikkat" : IS_DURUM[i.durum], i.durum === "kapali" ? "Kapalı" : i.durum === "suruyor" ? "Alınıyor" : i.son ? new Date(i.son).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "Henüz yok", i.not ?? (i.kod === "yedek" ? "İki yedek arasında girilenler, veritabanı bozulursa kaybolur." : null));
  d.push(provaDenetimi(prova, yedekAcik, simdi));

  const b = v.butunluk;
  if (b === null) okunamadi("butunluk", "denetim", "Son denetim");
  else if (!b) ekle("butunluk", "denetim", "Son denetim", "bilgi", "Henüz çalışmadı", "Her gece kendiliğinden çalışır.");
  else {
    const hata = b.sonuc.filter((x) => x.adet > 0 && x.seviye === "HATA").length, uyari = b.sonuc.filter((x) => x.adet > 0 && x.seviye === "UYARI").length;
    ekle("butunluk", "denetim", "Son denetim", hata ? "kotu" : uyari ? "dikkat" : "iyi", hata + uyari ? `${hata + uyari} kuralda sorun var` : `${b.sonuc.length} kural temiz`, new Date(b.zaman).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }));
  }

  ekle("guvenlik", "rol", "Programın veritabanı kullanıcısı", s.superMi ? "kotu" : "iyi", s.superMi ? "Süper kullanıcı" : "Sınırlı yetkili", s.superMi ? "Program süper kullanıcıyla bağlanmamalı." : null);
  ekle("guvenlik", "super", "Süper kullanıcı sayısı", s.superSayisi > 1 ? "dikkat" : "iyi", tr(s.superSayisi), s.superSayisi > 1 ? "Kurulum yalnız bir tane açar; fazlası denetlenmeli." : null);
  const yerel = s.dinlenen.split(",").every((x) => ["localhost", "127.0.0.1", "::1", ""].includes(x.trim()));
  ekle("guvenlik", "ag", "Ağdan erişim", yerel ? "iyi" : "dikkat", yerel ? "Kapalı, yalnız bu bilgisayar" : "Açık", yerel ? null : "Veritabanı başka bilgisayarlardan bağlantı kabul ediyor.");
  ekle("guvenlik", "denetim-izi", "Denetim izi koruması", s.tetik === 2 ? "iyi" : "kotu", s.tetik === 2 ? "Açık" : "Kapalı", s.tetik === 2 ? "Kayıtlar değiştirilemez ve silinemez." : "Denetim izi kayıtları değiştirilebilir durumda.");
  if (!v.silmeler) okunamadi("guvenlik", "silme", "Toplu silmeler (7 gün)");
  else ekle("guvenlik", "silme", "Toplu silmeler (7 gün)", "bilgi", v.silmeler.length ? `${v.silmeler.length} kez` : "Yok", v.silmeler.length ? v.silmeler.slice(0, 3).map((x) => `${x.gun.split("-").reverse().join(".")} ${x.kullanici}: ${x.tablo}, ${tr(x.adet)} kayıt`).join(" · ") : "Bir kişi bir günde aynı tablodan 50 ve üzeri kaydı tek tek silerse burada görünür. Satış dosyası gibi tek işlemde silinenler Denetim izinde tek satırdır.");

  const dosya = new Map(migrasyonDosyalari().map((m) => [m.surum, m.saglama]));
  const uygulanan = new Set(v.gocler.map((x) => x.surum)), bekleyen = [...dosya.keys()].filter((x) => !uygulanan.has(x)).length;
  const farkli = v.gocler.filter((x) => dosya.has(x.surum) && dosya.get(x.surum) !== x.saglama).length, fazla = v.gocler.filter((x) => !dosya.has(x.surum)).length;
  ekle("yapi", "surum", "Veritabanı ile program uyumu", bekleyen || farkli ? "kotu" : fazla ? "dikkat" : "iyi", bekleyen ? `${bekleyen} değişiklik bekliyor` : farkli ? `${farkli} değişiklik farklı` : fazla ? "Veritabanı programdan yeni" : "Uyumlu", bekleyen ? "Sunucuda ttpersis menüsü, 4 (Güncelle)." : farkli ? "Uygulanmış bir değişiklik sonradan farklılaşmış; Claude'a bildirin." : fazla ? "Program eski sürüme dönmüş; sunucuda ttpersis menüsü, 4 (Güncelle)." : "Güncelleme her zaman önce yedek alır; geri dönüş bu yedektendir.");
  return d;
}

/** okunamayan: "bilinmiyor" sayısı. yavas, tablolar null ise o liste okunamadı. */
interface Yanit { zaman: Date; sorun: number; kotu: number; okunamayan: number; denetimler: Denetim[]; yavas: Toplanan["yavas"]; tablolar: Toplanan["tablolar"]; gocler: Array<{ surum: number; ad: string; uygulama: Date }>; butunluk: NonNullable<Toplanan["butunluk"]> | null }
const bellek = new WeakMap<Havuz, { zaman: number; soz: Promise<Yanit> }>();
/** Sayfa ve menü rozeti aynı sonucu okur: ölçüm dakikada en çok bir kez yapılır ve 5 saniyede kesilir. */
export function vtDurumu(db: Havuz, taze = false): Promise<Yanit> {
  const b = bellek.get(db);
  if (b && !taze && Date.now() - b.zaman < 60_000) return b.soz;
  const soz = (async (): Promise<Yanit> => {
    const [disk, uyg] = await Promise.all([diskDurumu(), uygulananlar(db)]);
    if (!uyg.some((x) => x.surum === 83)) throw new HttpHatasi(503, "sema-geride", "Veritabanı güncellenmemiş; önce programı güncelleyin");
    const q = await db.connect();
    let v: Toplanan;
    try {
      await q.query("SET statement_timeout = '5s'; SET lock_timeout = '1s'; SET timezone = 'Europe/Istanbul'");
      v = await topla(db, izlemeSorgusu(q));
    } finally {
      await q.query("RESET statement_timeout; RESET lock_timeout; RESET timezone").then(() => q.release(), (e: Error) => q.release(e));
    }
    const simdi = new Date(), d = denetimler(v, disk, provaOku(process.env.TT_BACKUP_DIR), yedekAcikMi(), simdi);
    return {
      zaman: simdi, sorun: d.filter((x) => x.durum === "dikkat" || x.durum === "kotu").length, kotu: d.filter((x) => x.durum === "kotu").length, okunamayan: d.filter((x) => x.durum === "bilinmiyor").length, denetimler: d, yavas: v.yavas,
      tablolar: v.tablolar && v.tablolar.filter((t, i) => i < 15 || t.bakimGerek), gocler: v.gocler.slice(0, 15).map(({ surum, ad, uygulama }) => ({ surum, ad, uygulama })), butunluk: v.butunluk ?? null,
    };
  })();
  bellek.set(db, { zaman: Date.now(), soz });
  soz.catch(() => bellek.delete(db));
  return soz;
}

/** Süren ya da son bakım (sunucu süreci boyunca). Aynı anda tek bakım. */
let bakimPid: number | null = null;
let bakim: { tablo: string; baslangic: Date; bitis: Date | null; tamam: boolean | null } | null = null;
async function bakimYap(db: Havuz, tablo: string): Promise<boolean> {
  const q = await db.connect();
  // Yetkisiz VACUUM hata değil uyarı döndürür ve tabloyu atlar: başarı sayılmamalı.
  let atlandi = false;
  const uyari = (n: { severity?: string }): void => { if (n.severity === "WARNING") atlandi = true; };
  q.on("notice", uyari);
  bakimPid = (q as unknown as { processID: number | null }).processID;
  try { await q.query(`VACUUM (ANALYZE) "${tablo.replace(/"/g, '""')}"`); return !atlandi; } finally { bakimPid = null; q.off("notice", uyari); q.release(); }
}

/** Sunucu kapanırken süren bakımı keser. Yarıda kesilen VACUUM veriye zarar vermez. */
export async function bakimiDurdur(db: Sorgulayici): Promise<void> {
  if (bakimPid !== null) await db.query("SELECT pg_cancel_backend($1)", [bakimPid]).catch(() => undefined);
}

export const veritabaniRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/veritabani", izin: "kullanici.yonet",
    async yurut(c) {
      const kontrol = izinVar(c.kimlik!, "sistem.kontrol"), d = await vtDurumu(c.db, c.sorgu.get("taze") === "1");
      jsonYanit(c.yanit, 200, {
        ...d,
        // Kimin ne sildiği denetim izinden gelir: o izni olmayan yalnız sayıyı görür.
        denetimler: izinVar(c.kimlik!, "denetim.oku") ? d.denetimler : d.denetimler.map((x) => (x.kod === "silme" ? { ...x, not: "Ayrıntı için denetim izi yetkisi gerekir." } : x)),
        butunluk: d.butunluk && kontrol ? { ...d.butunluk, sonuc: d.butunluk.sonuc.filter((x) => x.adet > 0).map((x) => ({ ...x, ornekler: x.ornekler.slice(0, 5) })) } : null,
        denetimSuruyor: denetimSuruyor(), denetleyebilir: kontrol, bakimYapabilir: izinVar(c.kimlik!, "yedek.yonet"), bakim,
      });
    },
  },
  {
    // Rozet: panel açılınca sorulur.
    yontem: "GET", desen: "/api/veritabani/ozet", izin: "kullanici.yonet",
    async yurut(c) { const d = await vtDurumu(c.db); jsonYanit(c.yanit, 200, { sorun: d.sorun, kotu: d.kotu, okunamayan: d.okunamayan }); },
  },
  {
    yontem: "POST", desen: "/api/veritabani/denetim", izin: "kullanici.yonet",
    async yurut(c) {
      if (!izinVar(c.kimlik!, "sistem.kontrol")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (sistem.kontrol)");
      const r = await butunlukDenetle(c.db, c.kimlik!.kullaniciAdi), hatali = r.filter((x) => x.adet > 0).length;
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: "VERI_KONTROLU", yeni: { hatali }, ip: c.ip });
      bellek.delete(c.db);
      jsonYanit(c.yanit, 200, { kural: r.length, hatali });
    },
  },
  {
    yontem: "POST", desen: "/api/veritabani/bakim", izin: "kullanici.yonet",
    async yurut(c) {
      if (!izinVar(c.kimlik!, "yedek.yonet")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (yedek.yonet)");
      const g = z.object({ tablo: z.string().max(63) }).strict().safeParse(await c.govde());
      if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", "Tablo adı geçersiz");
      const { tablo } = g.data;
      if (!(await c.db.query("SELECT 1 FROM pg_class WHERE relkind = 'r' AND relnamespace = current_schema()::regnamespace AND relname = $1", [tablo])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Tablo bulunamadı");
      if (bakim && !bakim.bitis) throw new HttpHatasi(409, "bakim-suruyor", `Şu an ${bakim.tablo} tablosuna bakım yapılıyor; bitince tekrar deneyin`);
      const b = (bakim = { tablo, baslangic: new Date(), bitis: null as Date | null, tamam: null as boolean | null });
      const db = c.db;
      const bitir = (t: boolean): void => { b.tamam = t; b.bitis = new Date(); bellek.delete(db); };
      try { await denetimYaz(db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: "VERITABANI_BAKIMI", yeni: { tablo }, ip: c.ip }); } catch (e) { bitir(false); throw e; } // iz yazılamadıysa bakım yapılmaz
      void bakimYap(db, tablo).then(bitir, () => bitir(false));
      jsonYanit(c.yanit, 202, { tablo });
    },
  },
];
