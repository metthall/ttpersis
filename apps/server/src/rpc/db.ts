/**
 * Database ekranı (`db:sema`, `db:sorgu`) ve kayıtlı sorgu şablonları (`kayit:*` "sorgu_sablonu").
 * Güvenlik katmanları (hepsi birlikte; biri eksikse ekran kapalıdır):
 *  1) izin `sql.calistir` (varsayılan yalnız Yönetici) + TÜM firmalara yetki + TÜM `alan.*` izinleri (ekran firma/alan maskesi uygulayamaz)
 *  2) ayrı SALT OKUNUR PostgreSQL rolü (TT_DB_READONLY_USER/PASSWORD; uygulama rolünden farklı): yalnız SELECT, korunan tablolara yetki YOK
 *  3) uygulamada: tek ifade, yalnız SELECT/WITH/VALUES/TABLE, tehlikeli işlev engeli, BEGIN READ ONLY, zaman aşımı, en çok 5.000 satır
 *  4) her sorgu (reddedilenler dahil) denetim izine yazılır
 * Rol kurulu değilse (ya da uygulama rolüyle aynıysa) ekran 503 "db-kapali" verir.
 */
import { havuzOlustur, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";

const ALAN_IZINLERI = ["alan.ucret", "alan.iban", "alan.tc", "alan.saglik", "alan.iletisim", "alan.notlar", "alan.dogum", "alan.aile", "alan.bes", "alan.icra"];
const ENCOK_SATIR = 5000;
const ENCOK_SQL = 20_000;
const HUCRE_SINIRI = 10_000;
const TOPLAM_BAYT = 8_000_000;
const ZAMAN_ASIMI_MS = (): number => Math.min(Math.max(Number(process.env.TT_DB_SORGU_ZAMAN_ASIMI_MS) || 15_000, 200), 20_000);

const okumaHavuzlari = new WeakMap<Havuz, Havuz>();
/** Okuma havuzu (tembel). Rol ayarlı değilse ya da uygulama rolüyle aynıysa null. */
export function okumaHavuzu(db: Havuz): Havuz | null {
  const var_ = okumaHavuzlari.get(db);
  if (var_) return var_;
  const user = process.env.TT_DB_READONLY_USER?.trim(), password = process.env.TT_DB_READONLY_PASSWORD ?? "";
  let h: Havuz | null = null;
  if (user && password) {
    const cfg = pgYapilandirmasi();
    if (user !== cfg.user && user.toLowerCase() !== "postgres") {
      const sema = /search_path=([A-Za-z0-9_]+)/.exec((db as unknown as { options?: { options?: string } }).options?.options ?? "")?.[1]; // yalnız testler: şema
      h = havuzOlustur({ ...cfg, user, password, max: 3 }, sema ? { sema } : {});
    }
  }
  if (h) okumaHavuzlari.set(db, h);
  return h;
}
export async function dbOkumaHavuzunuKapat(db: Havuz): Promise<void> { const h = okumaHavuzlari.get(db); okumaHavuzlari.delete(db); await h?.end(); }

/** Şablon yönetimi dahil ekranın ortak kapısı. */
function kapi(k: Kimlik): void {
  if (!izinVar(k, "sql.calistir")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (sql.calistir)");
  if (!k.tumFirmalar) throw new HttpHatasi(403, "db-firma-kapsami", "Database ekranı yalnız TÜM firmalara yetkili kullanıcıya açıktır (firma kısıtı uygulanamaz).");
  const eksik = ALAN_IZINLERI.filter((i) => !izinVar(k, i));
  if (eksik.length) throw new HttpHatasi(403, "db-alan-izni", `Database ekranı için tüm hassas alan izinleri gerekir; eksik: ${eksik.join(", ")}`);
}
function okuma(db: Havuz, k: Kimlik): Havuz {
  kapi(k);
  const h = okumaHavuzu(db);
  if (!h) throw new HttpHatasi(503, "db-kapali", "Database ekranı kapalı: salt okunur veritabanı rolü kurulmamış. Yönetici kılavuzundaki 'Database ekranı' adımını (npm run db-rol-kur) uygulayın.");
  return h;
}

// ── SQL tarayıcı (PostgreSQL sözdizimi: '..' E'..' ".." $tag$..$tag$ -- /* */ ve :parametre) ───────────────────────
const YASAK_KELIME = new Set([
  "pg_read_file", "pg_read_binary_file", "pg_ls_dir", "pg_ls_logdir", "pg_ls_waldir", "pg_stat_file", "pg_sleep", "pg_sleep_for", "pg_sleep_until",
  "set_config", "pg_terminate_backend", "pg_cancel_backend", "pg_reload_conf", "pg_rotate_logfile", "pg_switch_wal", "pg_notify", "dblink", "dblink_exec",
  "dblink_connect", "copy", "nextval", "setval", "currval", "lastval", "pg_file_write", "pg_read_server_files", "query_to_xml", "table_to_xml", "xpath",
]);
const YASAK_ONEK = ["lo_", "pg_advisory", "pg_logical", "pg_replication", "pg_create_", "pg_drop_", "pg_import_", "pg_export_", "pg_backup", "pg_start_", "pg_stop_"];
export interface TaranmisSql { metin: string; parametreler: string[]; ifadeSayisi: number; yasak: string | null; ilkKelime: string }

export function sqlTara(girdi: string): TaranmisSql {
  const s = girdi;
  const parametreler: string[] = [];
  let out = "", ifade = 0, icerik = false, yasak: string | null = null, ilk = "";
  const kelime = (w: string): void => {
    const l = w.toLowerCase();
    if (!ilk) ilk = l;
    if (!yasak && (YASAK_KELIME.has(l) || YASAK_ONEK.some((o) => l.startsWith(o)))) yasak = l;
  };
  for (let i = 0; i < s.length;) {
    const c = s[i]!, n = s[i + 1];
    if (c === "-" && n === "-") { const j = s.indexOf("\n", i); i = j < 0 ? s.length : j; out += " "; continue; }
    if (c === "/" && n === "*") {
      let d = 1, j = i + 2;
      while (j < s.length && d > 0) { if (s[j] === "/" && s[j + 1] === "*") { d++; j += 2; } else if (s[j] === "*" && s[j + 1] === "/") { d--; j += 2; } else j++; }
      i = j; out += " "; continue;
    }
    if (c === "'" || (c === '"')) {
      const kacis = c === "'" && i > 0 && /[eE]/.test(s[i - 1]!) && !/[A-Za-z0-9_]/.test(s[i - 2] ?? " ");
      let j = i + 1;
      for (; j < s.length; j++) {
        if (kacis && s[j] === "\\") { j++; continue; }
        if (s[j] === c) { if (s[j + 1] === c) { j++; continue; } break; }
      }
      const parca = s.slice(i, j + 1);
      if (c === '"') kelime(parca.slice(1, -1));
      out += parca; i = j + 1; icerik = true; continue;
    }
    if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(s.slice(i));
      if (m) {
        const son = s.indexOf(m[0], i + m[0].length);
        const j = son < 0 ? s.length : son + m[0].length;
        out += s.slice(i, j); i = j; icerik = true; continue;
      }
      if (/\d/.test(n ?? "")) { yasak ??= "$n"; }
    }
    if (c === ";") { if (icerik) ifade++; icerik = false; if (ifade === 1) { out += ";"; } i++; continue; }
    if (c === ":" && n === ":") { out += "::"; i += 2; continue; }
    if (c === ":" && /[A-Za-z_]/.test(n ?? "") && !/[A-Za-z0-9_)\]"']/.test(s[i - 1] ?? " ")) {
      const m = /^[A-Za-z0-9_]+/.exec(s.slice(i + 1))![0];
      let ix = parametreler.indexOf(m);
      if (ix < 0) { parametreler.push(m); ix = parametreler.length - 1; }
      out += `$${ix + 1}`; i += 1 + m.length; icerik = true; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))![0];
      kelime(m); out += m; i += m.length; icerik = true; continue;
    }
    if (!/\s/.test(c)) icerik = true;
    out += c; i++;
  }
  if (icerik) ifade++;
  // Tek ifade ise sondaki ';' atılır (sarmalayıcı için).
  const metin = out.trim().replace(/;+\s*$/, "").trim();
  return { metin, parametreler, ifadeSayisi: ifade, yasak, ilkKelime: ilk };
}

type Hucre = string | number | boolean | null;
function hucre(v: unknown): Hucre {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") return v.length > HUCRE_SINIRI ? `${v.slice(0, HUCRE_SINIRI)}… (kısaltıldı)` : v;
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return `(ikili veri ${v.length} bayt)`;
  const j = JSON.stringify(v);
  return j.length > HUCRE_SINIRI ? `${j.slice(0, HUCRE_SINIRI)}… (kısaltıldı)` : j;
}

interface SorguSonucu { kolonlar: string[]; satirlar: Hucre[][]; kesildi: boolean; sinir: number; sureMs: number }
const kisa = (m: string): string => m.split("\n")[0]!.slice(0, 400);

async function denetle(db: Havuz, k: Kimlik, ip: string | null, olay: string, ayrinti: Record<string, unknown>): Promise<void> {
  try { await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "db_sorgu", islem: "EKLE", olay, yeni: ayrinti, ip }); } catch { /* denetim yazılamazsa sorgu sonucu yine de verilmez: aşağıda çağıran bekler */ throw new HttpHatasi(500, "denetim-yazilamadi", "Denetim izi yazılamadı; sorgu iptal edildi"); }
}

export const dbKanallari = {
  async sema(db: Havuz, k: Kimlik): Promise<unknown> {
    const h = okuma(db, k);
    const [tablolar, kolonlar, iliskiler, indeksler, surum, say, gorunum] = await Promise.all([
      h.query<{ ad: string; tur: string }>(
        `SELECT c.relname AS ad, CASE c.relkind WHEN 'v' THEN 'GÖRÜNÜM' ELSE 'TABLO' END AS tur
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relkind IN ('r','v','p') AND has_table_privilege(c.oid, 'SELECT') ORDER BY c.relname`),
      h.query<{ t: string; ad: string; tip: string; bos: boolean; v: string | null }>(
        `SELECT table_name AS t, column_name AS ad, data_type AS tip, (is_nullable = 'NO') AS bos, column_default AS v
           FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY table_name, ordinal_position`),
      h.query<{ t: string; kolon: string; hedef: string; hedef_kolon: string; sil: string }>(
        `SELECT cl.relname AS t, a.attname AS kolon, fcl.relname AS hedef, fa.attname AS hedef_kolon,
                CASE co.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'r' THEN 'RESTRICT' WHEN 'd' THEN 'SET DEFAULT' ELSE 'NO ACTION' END AS sil
           FROM pg_constraint co
           JOIN pg_class cl ON cl.oid = co.conrelid JOIN pg_namespace n ON n.oid = cl.relnamespace
           JOIN pg_class fcl ON fcl.oid = co.confrelid
           CROSS JOIN LATERAL unnest(co.conkey, co.confkey) AS u(k1, k2)
           JOIN pg_attribute a ON a.attrelid = co.conrelid AND a.attnum = u.k1
           JOIN pg_attribute fa ON fa.attrelid = co.confrelid AND fa.attnum = u.k2
          WHERE co.contype = 'f' AND n.nspname = current_schema() AND has_table_privilege(cl.oid, 'SELECT') AND has_table_privilege(fcl.oid, 'SELECT')`),
      h.query<{ t: string; ad: string; tekil: boolean; pk: boolean; kolonlar: string[]; sql: string }>(
        `SELECT t.relname AS t, ic.relname AS ad, i.indisunique AS tekil, i.indisprimary AS pk,
                ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY AS u(k, o) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = u.k ORDER BY u.o) AS kolonlar,
                pg_get_indexdef(i.indexrelid) AS sql
           FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = current_schema() AND has_table_privilege(t.oid, 'SELECT') ORDER BY t.relname, ic.relname`),
      h.query<{ s: number }>("SELECT COALESCE(max(surum), 0)::int AS s FROM sema_surumu").catch(() => ({ rows: [{ s: 0 }] })),
      h.query<{ t: string; n: number }>("SELECT relname AS t, n_live_tup::bigint AS n FROM pg_stat_user_tables WHERE schemaname = current_schema()"),
      h.query<{ ad: string; tanim: string }>(
        `SELECT c.relname AS ad, pg_get_viewdef(c.oid, true) AS tanim FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relkind = 'v' AND has_table_privilege(c.oid, 'SELECT')`),
    ]);
    const sayim = new Map(say.rows.map((r) => [r.t, Number(r.n)]));
    const gtanim = new Map(gorunum.rows.map((r) => [r.ad, r.tanim]));
    const sorgula = (ad: string) => (r: { t: string }) => r.t === ad;
    return {
      surum: surum.rows[0]!.s,
      tablolar: tablolar.rows.map((t) => {
        const kol = kolonlar.rows.filter(sorgula(t.ad));
        const pkKolonlar = new Set(indeksler.rows.filter((i) => i.t === t.ad && i.pk).flatMap((i) => i.kolonlar));
        return {
          ad: t.ad, tur: t.tur,
          sql: t.tur === "GÖRÜNÜM" ? `CREATE VIEW ${t.ad} AS\n${gtanim.get(t.ad) ?? ""}` :
            `CREATE TABLE ${t.ad} (\n${kol.map((c) => `  ${c.ad} ${c.tip}${c.bos ? " NOT NULL" : ""}${c.v ? ` DEFAULT ${c.v}` : ""}`).join(",\n")}\n)`,
          satirSayisi: t.tur === "GÖRÜNÜM" ? null : (sayim.get(t.ad) ?? null),
          kolonlar: kol.map((c) => ({ ad: c.ad, tip: c.tip, bosOlamaz: c.bos, varsayilan: c.v, birincilAnahtar: pkKolonlar.has(c.ad) })),
          iliskiler: iliskiler.rows.filter(sorgula(t.ad)).map((r) => ({ kolon: r.kolon, hedefTablo: r.hedef, hedefKolon: r.hedef_kolon, silinince: r.sil })),
          indeksler: indeksler.rows.filter(sorgula(t.ad)).map((i) => ({ ad: i.ad, tekil: i.tekil, kaynak: i.pk ? "pk" : i.tekil ? "u" : "c", kolonlar: i.kolonlar, sql: i.sql })),
        };
      }),
    };
  },

  async sorgu(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<SorguSonucu> {
    const [sqlGirdi, param, sinirGirdi] = a;
    if (typeof sqlGirdi !== "string" || !sqlGirdi.trim()) throw new HttpHatasi(422, "gecersiz-girdi", "Sorgu boş");
    if (sqlGirdi.length > ENCOK_SQL) throw new HttpHatasi(422, "gecersiz-girdi", `Sorgu en çok ${ENCOK_SQL} karakter olabilir`);
    const deger: Record<string, string> = {};
    if (param !== undefined && param !== null) {
      if (typeof param !== "object" || Array.isArray(param)) throw new HttpHatasi(422, "gecersiz-girdi", "Parametreler nesne olmalı");
      const girdiler = Object.entries(param as Record<string, unknown>);
      if (girdiler.length > 30) throw new HttpHatasi(422, "gecersiz-girdi", "En çok 30 parametre");
      for (const [ad, v] of girdiler) { if (typeof v !== "string" && typeof v !== "number") throw new HttpHatasi(422, "gecersiz-girdi", `Parametre ${ad} metin ya da sayı olmalı`); deger[ad] = String(v).slice(0, 1000); }
    }
    const sinir = Math.min(Math.max(Math.trunc(Number(sinirGirdi) || ENCOK_SATIR), 1), ENCOK_SATIR);
    let h: Havuz;
    try { h = okuma(db, k); } catch (e) { await denetle(db, k, ip, "SQL_REDDEDILDI", { neden: (e as HttpHatasi).kod }).catch(() => undefined); throw e; }
    const t = sqlTara(sqlGirdi);
    const ret = async (kod: string, mesaj: string): Promise<never> => {
      await denetle(db, k, ip, "SQL_REDDEDILDI", { neden: kod, sql: sqlGirdi.slice(0, 2000) });
      throw new HttpHatasi(400, kod, mesaj);
    };
    if (!t.metin) return ret("sorgu-bos", "Sorgu boş");
    if (t.ifadeSayisi > 1) return ret("sorgu-tek-ifade", "Tek seferde tek ifade çalıştırılabilir (birden fazla ';' ile ayrılmış ifade var).");
    if (!["select", "with", "values", "table"].includes(t.ilkKelime)) return ret("sorgu-salt-okunur", "Yalnız okuma sorguları (SELECT, WITH, VALUES, TABLE) çalıştırılabilir.");
    if (t.yasak) return ret("sorgu-yasak-islev", `Bu ekranda kullanılamayan işlev/ifade: ${t.yasak}`);
    const eksik = t.parametreler.filter((p) => deger[p] === undefined || deger[p] === "");
    if (eksik.length) return ret("parametre-eksik", `Parametre değeri eksik: ${eksik.map((p) => ":" + p).join(", ")}`);

    const bas = Date.now();
    const c = await h.connect();
    let sonuc: SorguSonucu | null = null, hata: HttpHatasi | null = null;
    try {
      await c.query("BEGIN READ ONLY");
      await c.query(`SET LOCAL statement_timeout = ${ZAMAN_ASIMI_MS()}`);
      const r = await c.query({ text: `SELECT * FROM (${t.metin}\n) AS _sorgu LIMIT ${sinir + 1}`, values: t.parametreler.map((p) => deger[p]!), rowMode: "array" });
      const kesildi = r.rows.length > sinir;
      const satirlar: Hucre[][] = [];
      let bayt = 0, boyutKesildi = false;
      for (const row of r.rows.slice(0, sinir) as unknown[][]) {
        const sat = row.map(hucre);
        bayt += sat.reduce<number>((n, x) => n + (typeof x === "string" ? x.length : 8), 0);
        if (bayt > TOPLAM_BAYT) { boyutKesildi = true; break; }
        satirlar.push(sat);
      }
      sonuc = { kolonlar: r.fields.map((f) => f.name), satirlar, kesildi: kesildi || boyutKesildi, sinir: boyutKesildi ? satirlar.length : sinir, sureMs: Date.now() - bas };
    } catch (e) {
      const pe = e as { code?: string; message?: string };
      if (pe.code === "57014") hata = new HttpHatasi(408, "sorgu-zaman-asimi", `Sorgu ${Math.round(ZAMAN_ASIMI_MS() / 1000)} saniyede bitmedi ve iptal edildi; süzgeç/LIMIT ekleyin.`);
      else if (pe.code === "42501") hata = new HttpHatasi(403, "sorgu-erisim-yok", "Bu tabloya/işleve erişim yok (korunan tablo: kullanıcılar, oturumlar, yetki ve sır tabloları).");
      else if (pe.code && /^(25|0A)/.test(pe.code)) hata = new HttpHatasi(400, "sorgu-salt-okunur", "Yalnız okuma sorguları çalıştırılabilir.");
      else hata = new HttpHatasi(400, "sorgu-hatasi", kisa(pe.message ?? "Sorgu hatası"));
    } finally {
      try { await c.query("ROLLBACK"); } catch { /* bağlantı kopmuş olabilir */ }
      c.release();
    }
    await denetle(db, k, ip, hata ? "SQL_HATA" : "SQL_SORGU", {
      sql: sqlGirdi.slice(0, 4000), parametreAdlari: t.parametreler, ...(sonuc ? { satir: sonuc.satirlar.length, kesildi: sonuc.kesildi, sureMs: sonuc.sureMs } : { hata: hata!.kod }),
    });
    if (hata) throw hata;
    return sonuc!;
  },
};

// ── Kayıtlı sorgu şablonları (kayit:* "sorgu_sablonu" kanalları buraya yönlenir) ──────────────────────────
interface Sablon { id: number; klasor: string; ad: string; aciklama: string | null; sql: string; olusturma: string }
const SABLON_KOLON = "id, klasor, ad, aciklama, sql, to_char(olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS') AS olusturma";
const metin = (v: unknown, ad: string, enCok: number, bos = false): string => {
  if (typeof v !== "string" || (!bos && !v.trim()) || v.length > enCok) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} geçersiz`);
  return v.trim();
};
function cakisma(e: unknown): never {
  if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "sablon-var", "Bu klasörde aynı adlı bir şablon var");
  throw e;
}
export const sablonKanallari = {
  async liste(db: Havuz, k: Kimlik): Promise<Sablon[]> {
    kapi(k);
    return (await db.query<Sablon>(`SELECT ${SABLON_KOLON} FROM sorgu_sablonu ORDER BY klasor, ad`)).rows;
  },
  async ekle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    kapi(k);
    const o = (a[1] ?? {}) as Record<string, unknown>;
    const klasor = metin(o.klasor ?? "Genel", "Klasör", 100), ad = metin(o.ad, "Ad", 200), sql = metin(o.sql, "SQL", ENCOK_SQL);
    const aciklama = o.aciklama == null || o.aciklama === "" ? null : metin(o.aciklama, "Açıklama", 1000);
    try {
      const r = await db.query<{ id: number }>("INSERT INTO sorgu_sablonu (klasor, ad, aciklama, sql) VALUES ($1,$2,$3,$4) RETURNING id", [klasor, ad, aciklama, sql]);
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "sorgu_sablonu", kayitId: r.rows[0]!.id, islem: "EKLE", yeni: { klasor, ad }, ip });
      return r.rows[0]!.id;
    } catch (e) { return cakisma(e); }
  },
  async guncelle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ surum: number }> {
    kapi(k);
    const id = Number(a[1]);
    if (!Number.isInteger(id) || id <= 0) throw new HttpHatasi(422, "gecersiz-girdi", "Kayıt kimliği geçersiz");
    const o = (a[2] ?? {}) as Record<string, unknown>;
    const alanlar: [string, unknown][] = [];
    if ("klasor" in o) alanlar.push(["klasor", metin(o.klasor, "Klasör", 100)]);
    if ("ad" in o) alanlar.push(["ad", metin(o.ad, "Ad", 200)]);
    if ("sql" in o) alanlar.push(["sql", metin(o.sql, "SQL", ENCOK_SQL)]);
    if ("aciklama" in o) alanlar.push(["aciklama", o.aciklama == null || o.aciklama === "" ? null : metin(o.aciklama, "Açıklama", 1000)]);
    if (!alanlar.length) throw new HttpHatasi(422, "gecersiz-girdi", "Değişecek alan yok");
    try {
      const r = await db.query(`UPDATE sorgu_sablonu SET ${alanlar.map(([ad], i) => `${ad} = $${i + 1}`).join(", ")}, guncelleme = now() WHERE id = $${alanlar.length + 1} RETURNING id`, [...alanlar.map(([, v]) => v), id]);
      if (!r.rowCount) throw new HttpHatasi(404, "yok", "Şablon bulunamadı");
      await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "sorgu_sablonu", kayitId: id, islem: "GÜNCELLE", yeni: { alanlar: alanlar.map(([ad]) => ad) }, ip });
      return { surum: 1 };
    } catch (e) { return e instanceof HttpHatasi ? Promise.reject(e) : cakisma(e); }
  },
  async sil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    kapi(k);
    const id = Number(a[1]);
    if (!Number.isInteger(id) || id <= 0) throw new HttpHatasi(422, "gecersiz-girdi", "Kayıt kimliği geçersiz");
    const r = await db.query<{ klasor: string; ad: string }>("DELETE FROM sorgu_sablonu WHERE id = $1 RETURNING klasor, ad", [id]);
    if (!r.rowCount) throw new HttpHatasi(404, "yok", "Şablon bulunamadı");
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "sorgu_sablonu", kayitId: id, islem: "SİL", eski: r.rows[0], ip });
    return null;
  },
};
