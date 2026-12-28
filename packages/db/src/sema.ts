/**
 * Database bölümü: şema okuma (tablolar, görünümler, kolonlar, ilişkiler, indeksler) ve salt okunur SQL sorgusu.
 *
 * Sorgular ana bağlantıda değil, ayrı bir salt okunur bağlantıda çalışır; ek olarak SQLite yetkilendiricisi
 * yalnız okuma (SELECT, okuma PRAGMA'ları, fonksiyonlar) izni verir. Böylece SQL ekranından veri değişemez.
 */
import { constants, DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SemaBilgisi, SemaNesnesi, SorguSonucu } from "./tipler.js";
import { sqlCozumle } from "./sql.js";
import type { Veritabani } from "./veritabani.js";

const ic = (ad: string) => `"${ad.replace(/"/g, '""')}"`;

export function semaBilgisi(vt: Veritabani): SemaBilgisi {
  const nesneler = vt.tum<{ type: "table" | "view"; name: string; sql: string | null }>(
    "SELECT type, name, sql FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
  );
  const tablolar: SemaNesnesi[] = nesneler.map((n) => {
    const kolonlar = vt.tum<{ name: string; type: string; notnull: number; dflt_value: string | null; pk: number }>(
      `SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(${lit(n.name)})`,
    );
    const iliskiler = n.type === "table"
      ? vt.tum<{ from: string; table: string; to: string | null; on_delete: string }>(
        `SELECT "from", "table", "to", on_delete FROM pragma_foreign_key_list(${lit(n.name)})`,
      )
      : [];
    const indeksler = n.type === "table"
      ? vt.tum<{ name: string; unique: number; origin: string }>(`SELECT name, "unique", origin FROM pragma_index_list(${lit(n.name)})`)
        .map((i) => ({
          ad: i.name, tekil: i.unique === 1, kaynak: i.origin,
          kolonlar: vt.tum<{ name: string | null }>(`SELECT name FROM pragma_index_info(${lit(i.name)})`).map((k) => k.name ?? "(ifade)"),
          sql: vt.tek<{ sql: string | null }>("SELECT sql FROM sqlite_schema WHERE type = 'index' AND name = :a", { a: i.name })?.sql ?? null,
        }))
      : [];
    const satirSayisi = n.type === "table" ? vt.tek<{ n: number }>(`SELECT COUNT(*) AS n FROM ${ic(n.name)}`)!.n : null;
    return {
      ad: n.name, tur: n.type === "table" ? "TABLO" : "GÖRÜNÜM", sql: n.sql ?? "", satirSayisi,
      kolonlar: kolonlar.map((k) => ({ ad: k.name, tip: k.type, bosOlamaz: k.notnull === 1, varsayilan: k.dflt_value, birincilAnahtar: k.pk > 0 })),
      iliskiler: iliskiler.map((r) => ({ kolon: r.from, hedefTablo: r.table, hedefKolon: r.to ?? "id", silinince: r.on_delete })),
      indeksler,
    };
  });
  return { surum: vt.surum, tablolar };
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

const IZINLI = new Set<number>(
  ["SQLITE_SELECT", "SQLITE_READ", "SQLITE_FUNCTION", "SQLITE_RECURSIVE", "SQLITE_PRAGMA"]
    .map((k) => (constants as Record<string, number>)[k]).filter((v): v is number => typeof v === "number"),
);

function okuyucuAc(yol: string): DatabaseSync {
  const db = new DatabaseSync(yol, { readOnly: true });
  db.exec("PRAGMA query_only = 1; PRAGMA busy_timeout = 5000;");
  const yetki = (db as unknown as { setAuthorizer?: (fn: (eylem: number, a1: string | null, a2: string | null) => number) => void }).setAuthorizer;
  if (yetki) {
    yetki.call(db, (eylem, _a1, a2) => {
      if (!IZINLI.has(eylem)) return constants.SQLITE_DENY;
      // PRAGMA x = deger yazmadır; yalnız okuma biçimine izin
      if (eylem === (constants as Record<string, number>).SQLITE_PRAGMA && a2 !== null) return constants.SQLITE_DENY;
      return constants.SQLITE_OK;
    });
  }
  return db;
}

function hucre(v: unknown): unknown {
  if (v instanceof Uint8Array) return `<blob ${v.byteLength} bayt>`;
  if (typeof v === "bigint") return v.toString();
  return v;
}

const YAZMA_MESAJI = "SQL ekranında yalnız okuma yapılabilir (SELECT / WITH / okuma PRAGMA'ları).";

/**
 * Yetkilendirici (setAuthorizer) her Node sürümünde yok (ör. Node 22'de eksik olabilir); bu yüzden ifadenin ilk sözcüğü de
 * metinden denetlenir ve her sürümde aynı ileti verilir. Asıl koruma yine salt okunur bağlantı + query_only (+ varsa yetkilendirici).
 */
function ilkAnahtarKontrol(metin: string): void {
  const temiz = metin.replace(/^(\s+|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, "");
  const ilk = /^[A-Za-z]+/.exec(temiz)?.[0]?.toUpperCase() ?? "";
  if (!["SELECT", "WITH", "VALUES", "EXPLAIN", "PRAGMA"].includes(ilk)) throw new Error(YAZMA_MESAJI);
  if (ilk === "PRAGMA" && temiz.includes("=")) throw new Error(YAZMA_MESAJI);
}

/**
 * Tek bir okuma ifadesini salt okunur bağlantıda çalıştırır; en fazla `sinir` satır döner.
 * Parametre değerleri metin gelir: sayıya benzeyenler sayıya çevrilir.
 */
export function sorguCalistir(yol: string, sql: string, parametreler: Record<string, string> = {}, sinir = 5000): SorguSonucu {
  const metin = sql.trim();
  if (!metin) throw new Error("Sorgu boş");
  const c = sqlCozumle(metin);
  if (c.ifadeSayisi > 1) throw new Error("Tek seferde tek ifade çalıştırılabilir (birden fazla ';' ile ayrılmış ifade var).");
  const eksik = c.parametreler.filter((p) => parametreler[p] === undefined || parametreler[p] === "");
  if (eksik.length) throw new Error(`Parametre değeri eksik: ${eksik.map((p) => ":" + p).join(", ")}`);
  const deger: Record<string, SQLInputValue> = {};
  for (const p of c.parametreler) {
    const v = parametreler[p]!.trim();
    deger[p] = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  }
  ilkAnahtarKontrol(metin);
  const db = okuyucuAc(yol);
  const bas = performance.now();
  try {
    let stmt;
    try {
      stmt = db.prepare(metin);
    } catch (e) {
      const m = String((e as Error).message);
      if (/not authorized|readonly database/i.test(m)) throw new Error(YAZMA_MESAJI);
      throw e;
    }
    const kolonlar = stmt.columns().map((k) => k.name);
    stmt.setReturnArrays(true);
    const satirlar: unknown[][] = [];
    let kesildi = false;
    for (const r of stmt.iterate(deger) as Iterable<unknown[]>) {
      if (satirlar.length >= sinir) { kesildi = true; break; }
      satirlar.push(r.map(hucre));
    }
    return { kolonlar, satirlar, kesildi, sinir, sureMs: Math.round(performance.now() - bas) };
  } finally {
    db.close();
  }
}
