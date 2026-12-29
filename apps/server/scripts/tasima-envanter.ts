/**
 * Taşıma envanteri: güncel SQLite şeması (tüm migrasyonlar) ile PostgreSQL şemasını (0001..son) karşılaştırır ve her SQLite tablosunu
 *   TAŞINIYOR / BİLEREK TAŞINMIYOR / KARŞILIĞI YOK olarak sınıflar; taşınan tablolarda PG'de sütunu olmayan kaynak sütunları listeler.
 * Gerçek veri KULLANMAZ (boş şema). Kullanım: npx tsx scripts/tasima-envanter.ts   (TT_DB_* ayarlı throwaway PostgreSQL gerekir)
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Veritabani } from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi } from "@bordro/db-pg";
import { BILEREK_ATLANAN, TASINAN_TABLOLAR } from "../src/tasima/tasima.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url))); // boşluklu/Türkçe klasör adında da çalışır
const klasor = mkdtempSync(join(tmpdir(), "bordro-env-"));
const vt = new Veritabani(join(klasor, "kaynak.db"), { kullanici: "envanter" });
vt.migrasyonUygula();
const sqliteTablolar = vt.tum<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => r.name);
const sqliteSutun = (t: string) => vt.tum<{ name: string }>(`PRAGMA table_info("${t}")`).map((c) => c.name);
const yonetim = havuzOlustur(pgYapilandirmasi());
const sema = `t_env_${Date.now().toString(36)}`;
await yonetim.query(`CREATE SCHEMA ${sema}`);
const h = havuzOlustur(pgYapilandirmasi(), { sema });
try {
  await migrasyonUygula(h);
  const pgSutun = async (t: string) => (await h.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1", [t])).rows.map((r) => r.column_name);
  const pgTablolar = (await h.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1")).rows.map((r) => r.table_name);
  const esle = new Map(TASINAN_TABLOLAR);
  const taşınan: string[] = [], bilerek: string[] = [], yok: string[] = [], dusen: string[] = [];
  for (const t of sqliteTablolar) {
    const hedef = esle.get(t);
    if (hedef) {
      taşınan.push(`${t} → ${hedef}`);
      const ps = new Set(await pgSutun(hedef));
      const d = sqliteSutun(t).filter((c) => !ps.has(c));
      if (d.length) dusen.push(`${t} → ${hedef}: PG'de olmayan sütunlar: ${d.join(", ")}`);
    } else if (t in BILEREK_ATLANAN) bilerek.push(`${t}: ${BILEREK_ATLANAN[t]}`);
    else yok.push(t + (pgTablolar.includes(t) ? "  (PG'de AYNI ADLI tablo VAR ama eşleşmede yok!)" : ""));
  }
  const sunucuyaOzgu = pgTablolar.filter((t) => !sqliteTablolar.includes(t) && ![...esle.values()].includes(t) && t !== "sema_surumu");
  console.log(`SQLite şema sürümü: ${vt.tum<{ user_version: number }>("PRAGMA user_version")[0]?.user_version}   SQLite tablo: ${sqliteTablolar.length}   PG tablo: ${pgTablolar.length}`);
  console.log(`\nTAŞINIYOR (${taşınan.length}):\n  ` + taşınan.join("\n  "));
  console.log(`\nBİLEREK TAŞINMIYOR (${bilerek.length}):\n  ` + bilerek.join("\n  "));
  console.log(`\nKARŞILIĞI YOK / EŞLEŞMEDE YOK (${yok.length}):\n  ` + yok.join("\n  "));
  console.log(`\nTAŞINAN TABLOLARDA PG'DE OLMAYAN SÜTUNLAR (${dusen.length}):\n  ` + dusen.join("\n  "));
  console.log(`\nYALNIZ SUNUCUDA (SQLite'ta yok) (${sunucuyaOzgu.length}):\n  ` + sunucuyaOzgu.join(", "));
} finally {
  await h.end();
  await yonetim.query(`DROP SCHEMA ${sema} CASCADE`);
  await yonetim.end();
  vt.kapat();
  try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
}
