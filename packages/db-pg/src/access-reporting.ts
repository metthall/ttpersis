/** Access hesapları uygulama/Database ekranı rollerinden bağımsızdır. */
import type { Havuz, Istemci } from "./havuz.js";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

export const ACCESS_VIEWS = ["v_access_personel", "v_access_bordro_satirlari", "v_access_bordro_aylik"] as const;
export class AccessRaporlamaHatasi extends Error {}
const ident = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string): string => `'${s.replace(/'/g, "''")}'`;
/** PostgreSQL SCRAM biçimi, yalnız Node'un yerleşik kripto işlemleriyle.
 * Yazdırılabilir ASCII parolalar SASLprep altında değişmez; istemciler arası normalizasyon farkı yoktur.
 * SQL'e açık parola gönderilmez; DDL günlüğüne yalnız doğrulayıcı düşebilir (o da sırdır).
 */
function scramVerifier(parola: string): string {
  const salt = randomBytes(16);
  const iterasyon = 16384;
  const salted = pbkdf2Sync(parola, salt, iterasyon, 32, "sha256");
  try {
    const clientKey = createHmac("sha256", salted).update("Client Key").digest();
    const storedKey = createHash("sha256").update(clientKey).digest("base64");
    clientKey.fill(0);
    const serverKey = createHmac("sha256", salted).update("Server Key").digest("base64");
    return `SCRAM-SHA-256$${iterasyon}:${salt.toString("base64")}$${storedKey}:${serverKey}`;
  } finally { salted.fill(0); }
}
function rolDogrula(rol: string): void {
  if (!/^tt_access_[a-z0-9_]{1,30}$/.test(rol)) throw new AccessRaporlamaHatasi("Hesap adı tt_access_ ile başlamalı; ardından 1–30 küçük harf, rakam veya alt çizgi gelmeli.");
}

/** PUBLIC üzerinden miras alınan geniş yetki varsa diğer kullanıcıları değiştirmeden durur. */
async function yalitimiDogrula(c: Istemci, rol: string, sema: string): Promise<void> {
  const izinli = ACCESS_VIEWS.map((v) => `${sema}.${v}`);
  const risk = await c.query(`
    SELECT 1 FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE left(n.nspname,3) <> 'pg_' AND n.nspname <> 'information_schema'
      AND NOT (n.nspname || '.' || t.relname = ANY($2::text[]))
      AND ((t.relkind IN ('r','v','m','p','f') AND (
        has_table_privilege($1,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege($1,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
        OR (t.relkind='S' AND has_sequence_privilege($1,t.oid,'USAGE,SELECT,UPDATE')))
    UNION ALL
    SELECT 1 FROM pg_namespace n WHERE left(n.nspname,3) <> 'pg_'
      AND n.nspname <> 'information_schema' AND has_schema_privilege($1,n.oid,'CREATE')
    UNION ALL
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE left(n.nspname,3) <> 'pg_' AND n.nspname <> 'information_schema'
        AND p.prosecdef AND has_function_privilege($1,p.oid,'EXECUTE')
    UNION ALL
    SELECT 1 WHERE has_database_privilege($1,current_database(),'CREATE')
    LIMIT 1`, [rol, izinli]);
  if (risk.rowCount) throw new AccessRaporlamaHatasi("PUBLIC üzerinden geniş veri/oluşturma/işlev yetkisi var. Access hesabı açılmadı; veritabanı yöneticisi yetkileri incelemeli.");
}

/** Yeni hesap açar; mevcut bir rolü asla devralmaz veya değiştirmez. Tümü tek işlemde. */
export async function accessHesabiKur(db: Havuz, rol: string, parola: string, firmalar: number[], ucret = false): Promise<void> {
  rolDogrula(rol);
  if (!/^[\x20-\x7e]{20,128}$/.test(parola)) throw new AccessRaporlamaHatasi("Access parolası 20–128 yazdırılabilir ASCII karakteri olmalı (Türkçe harf kullanmayın).");
  if (!firmalar.length || firmalar.some((f) => !Number.isSafeInteger(f) || f < 1)) throw new AccessRaporlamaHatasi("En az bir geçerli firma kimliği gerekli.");
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL standard_conforming_strings = on");
    await c.query("SET LOCAL password_encryption = 'scram-sha-256'");
    const { s, d } = (await c.query<{ s: string; d: string }>("SELECT current_schema() AS s, current_database() AS d")).rows[0]!;
    const kapsam = [...new Set(firmalar)];
    const bulunan = await c.query(`SELECT id FROM ${ident(s)}.firma WHERE id = ANY($1::bigint[])`, [kapsam]);
    if (bulunan.rowCount !== kapsam.length) throw new AccessRaporlamaHatasi("Seçilen firmalardan biri bulunamadı; hesap açılmadı.");
    if ((await c.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [rol])).rowCount) throw new AccessRaporlamaHatasi("Bu hesap adı zaten var. Var olan roller değiştirilmez; yeni bir ad seçin.");
    await c.query(`CREATE ROLE ${ident(rol)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD ${literal(scramVerifier(parola))}`);
    await c.query(`ALTER ROLE ${ident(rol)} SET default_transaction_read_only = on`);
    await c.query(`ALTER ROLE ${ident(rol)} SET statement_timeout = '30s'`);
    await c.query(`ALTER ROLE ${ident(rol)} SET lock_timeout = '2s'`);
    await c.query(`ALTER ROLE ${ident(rol)} SET idle_in_transaction_session_timeout = '30s'`);
    await c.query(`ALTER ROLE ${ident(rol)} SET search_path = ${ident(s)}, pg_catalog`);
    await c.query(`ALTER ROLE ${ident(rol)} SET timezone = 'Europe/Istanbul'`);
    await c.query(`GRANT CONNECT ON DATABASE ${ident(d)} TO ${ident(rol)}`);
    await c.query(`GRANT USAGE ON SCHEMA ${ident(s)} TO ${ident(rol)}`);
    const views = ucret ? ACCESS_VIEWS : ACCESS_VIEWS.slice(0, 1);
    await c.query(`GRANT SELECT ON ${views.map((v) => `${ident(s)}.${ident(v)}`).join(", ")} TO ${ident(rol)}`);
    await yalitimiDogrula(c, rol, s);
    await c.query(`INSERT INTO ${ident(s)}.access_rapor_yetki (rol,firma_id,ucret) SELECT $1,unnest($2::bigint[]),$3`, [rol, kapsam, ucret]);
    await c.query(`INSERT INTO ${ident(s)}.denetim_izi(kullanici,tablo,kayit_id,islem,olay,yeni)
      SELECT session_user::text,'access_rapor_yetki',firma_id,'EKLE','ACCESS_RAPOR_ACILDI',to_jsonb(y)
      FROM ${ident(s)}.access_rapor_yetki y WHERE rol=$1`, [rol]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { c.release(); }
}

/** Yalnız bu veritabanında tanımlı Access hesabını kapatır; açık bağlantıları da keser. */
export async function accessHesabiKapat(db: Havuz, rol: string): Promise<void> {
  rolDogrula(rol);
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    if (!(await c.query("SELECT 1 FROM access_rapor_yetki WHERE rol=$1 FOR UPDATE", [rol])).rowCount) throw new AccessRaporlamaHatasi("Bu veritabanında yönetilen Access hesabı bulunamadı.");
    await c.query(`ALTER ROLE ${ident(rol)} NOLOGIN`);
    await c.query(`INSERT INTO denetim_izi(kullanici,tablo,kayit_id,islem,olay,eski)
      SELECT session_user::text,'access_rapor_yetki',firma_id,'SİL','ACCESS_RAPOR_KAPATILDI',to_jsonb(y)
      FROM access_rapor_yetki y WHERE rol=$1`, [rol]);
    await c.query("DELETE FROM access_rapor_yetki WHERE rol=$1", [rol]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { c.release(); }
  // Kapsam önce kaldırılır; bağlantı kesme başarısız olsa bile yeni sorgular boş döner.
  const kesilen = await db.query<{ kesildi: boolean }>("SELECT pg_terminate_backend(pid,5000) AS kesildi FROM pg_stat_activity WHERE usename=$1 AND pid<>pg_backend_pid()", [rol]);
  if (kesilen.rows.some((r) => !r.kesildi)) throw new AccessRaporlamaHatasi("Access girişi ve kapsamı kapatıldı; bazı açık bağlantılar kesilemedi. PostgreSQL yöneticisi oturumları kontrol etmeli.");
}
