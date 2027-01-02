/**
 * Database ekranının ayrı SALT OKUNUR PostgreSQL rolü.
 * Uygulamanın kendi rolüne dokunmaz; yönetici (CREATEROLE yetkili) bağlantısıyla bir kez kurulur:
 *   - NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS, bağlantı sınırı 5
 *   - varsayılan işlem salt okunur + zaman aşımları (rol düzeyinde; uygulama ayrıca BEGIN READ ONLY kullanır)
 *   - yalnız şemadaki tablolar/görünümler üzerinde SELECT; DIŞLANAN tablolara (parola özetleri, oturumlar, yetki/sır, belge içerikleri) HİÇBİR yetki yok
 * Yeni göç tablo eklerse betik yeniden çalıştırılır (yeni tablo varsayılan olarak yetkisizdir).
 */
import type { Havuz } from "@bordro/db-pg";

/** Bu tablolar okuma rolüne hiç verilmez (parola/oturum/yetki/sır, kullanıcıya özel veya ikili içerik). */
export const DB_DISLANAN: readonly string[] = [
  "access_rapor_yetki", // Access firma/ücret kapsamını yalnız veritabanı yöneticisi yönetir.
  "tazminat_bordrosu",
  "prim_ay_yalitim", // Aylık kopyadaki kişi ve kaynak bilgileri yalnız prim kanallarından okunur.
  "kullanici", "oturum", "cihaz", "giris_denemesi", "ayar", "rol", "rol_izin", "rol_grup", "izin_grubu", "izin_grubu_izin",
  "kullanici_grup", "kullanici_firma", "yukleme", "cikti_isi", "belge_sablonu", "personel_belgesi", "dokuman_surum", "firma_marka", "maas_calisma", "api_anahtar", "api_gunluk",
  "veri_kaynagi_baglanti", "veri_kaynagi_veri", "belge_gelen",
  "google_baglanti", "google_oauth_durum", "google_takvim_eslesme", "google_islem_gunlugu",
  "baglanti", "baglanti_gunlugu", "baglanti_olayi",
  "ai_sohbet", "ai_mesaj", "ai_baglanti", "ai_agent", "ai_calisma", "ai_surum", "ai_gorsel_rapor", "ai_cikti", "ai_sablon",
  "otomasyon_calismasi", "otomasyon_adimi",
  "performans_notu", "halef_adayi",   // kariyer.oku izni ister, Database ekranı o izni aramaz
  "kullanici_ana_duzen", "kullanici_ana_tuval", "kullanici_widget_tasarimi", // kişisel ana ekranlar, widget tasarımları ve notlar
];
const AD = /^[a-z_][a-z0-9_]{2,40}$/;
const ident = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string): string => `'${s.replace(/'/g, "''")}'`;

export interface RolKurSonuc { rol: string; verilen: string[]; dislanan: string[] }

/** `yonetici`: CREATEROLE yetkili havuz (tek bağlantıda çalışır). `sema`: verilmezse havuzun geçerli şeması. */
export async function okumaRoluKur(yonetici: Havuz, rol: string, parola: string, sema?: string): Promise<RolKurSonuc> {
  if (!AD.test(rol)) throw new Error("Rol adı geçersiz (küçük harf, rakam, alt çizgi; 3–41 karakter)");
  if (rol === "postgres") throw new Error("postgres adı kullanılamaz");
  if (parola.length < 20) throw new Error("Parola en az 20 karakter olmalı");
  const c = await yonetici.connect();
  try {
    const s = sema ?? (await c.query<{ s: string }>("SELECT current_schema() AS s")).rows[0]!.s;
    const db = (await c.query<{ d: string }>("SELECT current_database() AS d")).rows[0]!.d;
    const var_ = (await c.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [rol])).rowCount! > 0;
    const secenek = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD ${literal(parola)}`;
    await c.query(var_ ? `ALTER ROLE ${ident(rol)} ${secenek}` : `CREATE ROLE ${ident(rol)} ${secenek}`);
    await c.query(`ALTER ROLE ${ident(rol)} SET default_transaction_read_only = on`);
    await c.query(`ALTER ROLE ${ident(rol)} SET statement_timeout = '20s'`);
    await c.query(`ALTER ROLE ${ident(rol)} SET idle_in_transaction_session_timeout = '30s'`);
    await c.query(`ALTER ROLE ${ident(rol)} SET lock_timeout = '2s'`);
    await c.query(`GRANT CONNECT ON DATABASE ${ident(db)} TO ${ident(rol)}`);
    await c.query(`GRANT USAGE ON SCHEMA ${ident(s)} TO ${ident(rol)}`);
    await c.query(`REVOKE CREATE ON SCHEMA ${ident(s)} FROM ${ident(rol)}`);
    await c.query(`REVOKE ALL ON ALL TABLES IN SCHEMA ${ident(s)} FROM ${ident(rol)}`);
    await c.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${ident(s)} FROM ${ident(rol)}`);
    const t = await c.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relkind IN ('r','v','p') ORDER BY c.relname`, [s]);
    const verilen: string[] = [], dislanan: string[] = [];
    for (const { relname } of t.rows) {
      if (DB_DISLANAN.includes(relname)) { dislanan.push(relname); continue; }
      await c.query(`GRANT SELECT ON ${ident(s)}.${ident(relname)} TO ${ident(rol)}`);
      verilen.push(relname);
    }
    return { rol, verilen, dislanan };
  } finally {
    c.release();
  }
}

/** Test/bakım: rolü ve yetkilerini kaldırır. */
export async function okumaRoluKaldir(yonetici: Havuz, rol: string): Promise<void> {
  if (!AD.test(rol)) throw new Error("Rol adı geçersiz");
  await yonetici.query(`DROP OWNED BY ${ident(rol)}`);
  await yonetici.query(`DROP ROLE IF EXISTS ${ident(rol)}`);
}
