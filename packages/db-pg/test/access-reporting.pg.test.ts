import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MIGRASYON_KLASORU, migrasyonDosyalari, migrasyonUygula, pgYapilandirmasi, type Havuz } from "../src/index.js";
import { ACCESS_VIEWS, accessHesabiKapat, accessHesabiKur } from "../src/access-reporting.js";
import { izoleSema } from "./yardimci.js";

// Bu dosya hiçbir koşulda ayar dosyasındaki gerçek kümeye bağlanmaz.
describe.skipIf(process.env.TT_IZOLE_DENEME !== "1")("Access raporlama — yalnız yeni geçici PostgreSQL kümesi", () => {
  let db: Havuz, sema: string, temizle: () => Promise<void>;
  let firmaA: number, firmaB: number, personelA: number, subeA: number;
  let once: unknown;
  let saglamalarOnce: unknown, uygulananGoc: number[];
  const roller: string[] = [];
  const havuzlar: pg.Pool[] = [];
  const parola = randomBytes(24).toString("hex");
  const klasor = mkdtempSync(join(tmpdir(), "access-migration-"));
  const yeniRol = (): string => { const r = `tt_access_${randomBytes(8).toString("hex")}`; roller.push(r); return r; };
  async function hesap(firmalar: number[], ucret = false): Promise<{ rol: string; oku: pg.Pool }> {
    const rol = yeniRol();
    await accessHesabiKur(db, rol, parola, firmalar, ucret);
    const cfg = pgYapilandirmasi();
    const oku = new pg.Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: rol, password: parola, max: 1 });
    havuzlar.push(oku);
    return { rol, oku };
  }
  beforeAll(async () => {
    ({ havuz: db, sema, temizle } = await izoleSema());
    for (const m of migrasyonDosyalari().filter((m) => m.surum < 108)) {
      const ad = `${String(m.surum).padStart(4, "0")}_${m.ad}.sql`;
      copyFileSync(join(MIGRASYON_KLASORU, ad), join(klasor, ad));
    }
    await migrasyonUygula(db, klasor);
    [firmaA, firmaB] = (await db.query("INSERT INTO firma(kod,unvan) VALUES ('ACCESS-A','Örnek Firma A'),('ACCESS-B','Örnek Firma B') RETURNING id")).rows.map((r) => r.id);
    for (const f of [firmaA, firmaB]) {
      const s = (await db.query("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'01','Örnek İşyeri') RETURNING id", [f])).rows[0].id;
      const p = (await db.query("INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris) VALUES ($1,$2,'Personel','Örnek','2026-01-01') RETURNING id", [f, s])).rows[0].id;
      const d = (await db.query("INSERT INTO bordro_donemi(sube_id,yil,ay,durum) VALUES ($1,2026,12,'KİLİTLİ') RETURNING id", [s])).rows[0].id;
      await db.query(`INSERT INTO bordro_satiri(donem_id,personel_id,girdi,sonuc,brut_toplam_kurus,net_odenecek_kurus,gv_matrahi_kurus,devir_sonra_kurus,au_devir_sonra_kurus)
        VALUES ($1,$2,'{}','{}',9007199254740001,1234567,7654321,0,0)`, [d, p]);
      if (f === firmaA) {
        subeA = s; personelA = p;
        const ist = (await db.query("INSERT INTO istihdam_gecmisi(personel_id,ise_giris,isten_cikis,sube_id) VALUES ($1,'2025-01-01','2025-12-31',$2) RETURNING id", [p,s])).rows[0].id;
        await db.query(`INSERT INTO bordro_satiri(donem_id,personel_id,istihdam_id,girdi,sonuc,brut_toplam_kurus,net_odenecek_kurus,gv_matrahi_kurus,devir_sonra_kurus,au_devir_sonra_kurus)
          VALUES ($1,$2,$3,'{}','{}',9007199254740001,-101,1,0,0)`, [d,p,ist]);
      }
    }
    once = (await db.query("SELECT id,brut_toplam_kurus,net_odenecek_kurus FROM bordro_satiri ORDER BY id")).rows;
    saglamalarOnce = (await db.query("SELECT surum,saglama FROM sema_surumu ORDER BY surum")).rows;
    copyFileSync(join(MIGRASYON_KLASORU, "0108_access_raporlama.sql"), join(klasor, "0108_access_raporlama.sql"));
    uygulananGoc = await migrasyonUygula(db,klasor);
  }, 60_000);
  afterAll(async () => {
    for (const h of havuzlar) await h.end();
    for (const rol of roller) {
      if ((await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [rol])).rowCount) {
        await db.query(`DROP OWNED BY "${rol}"; DROP ROLE "${rol}"`);
      }
    }
    await temizle?.();
    rmSync(klasor, { recursive: true, force: true });
  });

  it("dolu 107 üzerine yalnız 108 eklenir; eski kayıtlar/sağlamalar korunur ve tekrar değişmez", async () => {
    expect(uygulananGoc).toEqual([108]);
    expect((await db.query("SELECT id,brut_toplam_kurus,net_odenecek_kurus FROM bordro_satiri ORDER BY id")).rows).toEqual(once);
    expect((await db.query("SELECT surum,saglama FROM sema_surumu WHERE surum<108 ORDER BY surum")).rows).toEqual(saglamalarOnce);
    expect(await migrasyonUygula(db, klasor)).toEqual([]);
  });

  it("gerçek oturum açan hesap yalnız seçili firmayı ve açık kolonları okur", async () => {
    const { oku, rol } = await hesap([firmaA]);
    expect((await oku.query("SELECT session_user")).rows[0].session_user).toBe(rol);
    const r = await oku.query("SELECT * FROM v_access_personel");
    expect(r.rows.map((p) => p.firma_id)).toEqual([String(firmaA)]);
    expect(r.fields.map((f) => f.name)).not.toEqual(expect.arrayContaining(["tc_kimlik_no"]));
    for (const sutun of ["iban", "telefon", "eposta", "ucret_kurus", "notlar", "dogum_tarihi"]) expect(r.fields.map((f) => f.name)).not.toContain(sutun);
    for (const v of ACCESS_VIEWS.slice(1)) await expect(oku.query(`SELECT * FROM ${v}`)).rejects.toMatchObject({ code: "42501" });
    const iz = (await db.query("SELECT yeni,eski FROM denetim_izi WHERE olay='ACCESS_RAPOR_ACILDI' AND yeni->>'rol'=$1", [rol])).rows;
    expect(iz).toEqual([{ eski: null, yeni: { rol, firma_id: firmaA, ucret: false } }]);
    expect(JSON.stringify(iz)).not.toContain(parola);
  });

  it("ücret izni iki firmayı açar; toplamlar büyük/eksi kuruşta kayıpsız, kişi/satır ayrı", async () => {
    const { oku } = await hesap([firmaA, firmaB, firmaA], true);
    const satirlar = await oku.query("SELECT * FROM v_access_bordro_satirlari ORDER BY bordro_satiri_id");
    expect(satirlar.rowCount).toBe(3);
    for (const alan of ["girdi", "sonuc", "iban", "tc_kimlik_no"]) expect(satirlar.fields.map((f) => f.name)).not.toContain(alan);
    const a = (await oku.query("SELECT * FROM v_access_bordro_aylik WHERE firma_id=$1", [firmaA])).rows[0];
    expect(a).toMatchObject({ satir_sayisi: "2", personel_sayisi: "1", brut_toplam_kurus: "18014398509480002", net_odenecek_kurus: "1234466", donem_durumu: "KİLİTLİ" });
  });

  it("ücretli hesapta da firma sınırı tüm görünümlerde korunur; kapsamsız hesap boş görür", async () => {
    const { oku, rol } = await hesap([firmaA], true);
    for (const v of ACCESS_VIEWS) expect((await oku.query(`SELECT DISTINCT firma_id FROM ${v}`)).rows).toEqual([{ firma_id: String(firmaA) }]);
    await db.query("DELETE FROM access_rapor_yetki WHERE rol=$1", [rol]);
    for (const v of ACCESS_VIEWS) expect((await oku.query(`SELECT * FROM ${v}`)).rows).toEqual([]);
  });

  it("salt okunur varsayılan kapatılsa da tablolara/sekanslara/yetkilere ve yazmaya erişim yok", async () => {
    const { oku } = await hesap([firmaA], true);
    expect((await oku.query("SHOW default_transaction_read_only")).rows[0].default_transaction_read_only).toBe("on");
    await oku.query("SET default_transaction_read_only=off");
    for (const sql of [
      "SELECT * FROM personel", "SELECT * FROM v_personel", "SELECT * FROM v_bordro", "SELECT * FROM kullanici", "SELECT * FROM access_rapor_yetki",
      "UPDATE personel SET ad='Örnek'", "DELETE FROM personel", "TRUNCATE personel",
      "INSERT INTO firma(kod,unvan) VALUES ('YASAK','Örnek')", "SELECT nextval('personel_id_seq')",
      `CREATE TABLE "${sema}".yetkisiz(id int)`, "UPDATE v_access_personel SET ad='Örnek'", "DELETE FROM v_access_bordro_satirlari",
    ]) await expect(oku.query(sql)).rejects.toBeDefined();
    await expect(oku.query(`SET ROLE "${pgYapilandirmasi().user}"`)).rejects.toMatchObject({ code: "42501" });
  });

  it("mevcut rol devralınmaz, geçersiz firma/ad/parola hiçbir hesap veya kapsam bırakmaz", async () => {
    const { rol } = await hesap([firmaA]);
    await expect(accessHesabiKur(db, rol, parola, [firmaB], true)).rejects.toThrow(/zaten var/);
    expect((await db.query("SELECT firma_id,ucret FROM access_rapor_yetki WHERE rol=$1", [rol])).rows).toEqual([{ firma_id: firmaA, ucret: false }]);
    const r = yeniRol();
    await expect(accessHesabiKur(db, r, parola, [999999999])).rejects.toThrow(/bulunamadı/);
    await expect(accessHesabiKur(db, "postgres", parola, [firmaA])).rejects.toThrow(/Hesap adı/);
    await expect(accessHesabiKur(db, r, "kısa", [firmaA])).rejects.toThrow(/parolası/);
    await expect(accessHesabiKur(db, r, parola, [])).rejects.toThrow(/firma/);
    expect((await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [r])).rowCount).toBe(0);
  });

  it("PUBLIC veri yetkisinde yeni rolün tamamı geri alınır; başka hesapların yetkisi değiştirilmez", async () => {
    const r = yeniRol();
    await db.query("GRANT SELECT ON personel TO PUBLIC");
    try {
      await expect(accessHesabiKur(db, r, parola, [firmaA])).rejects.toThrow(/PUBLIC/);
      expect((await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [r])).rowCount).toBe(0);
      expect((await db.query("SELECT 1 FROM access_rapor_yetki WHERE rol=$1", [r])).rowCount).toBe(0);
    } finally { await db.query("REVOKE SELECT ON personel FROM PUBLIC"); }
  });

  it("pg ile başlayan kullanıcı şemasındaki PUBLIC tablo/işlev/CREATE yetkilerini atlamaz", async () => {
    const s = `pgaccess${randomBytes(6).toString("hex")}`;
    await db.query(`CREATE SCHEMA ${s}; GRANT USAGE ON SCHEMA ${s} TO PUBLIC; CREATE TABLE ${s}.ornek(id int); GRANT SELECT ON ${s}.ornek TO PUBLIC`);
    try {
      await expect(accessHesabiKur(db,yeniRol(),parola,[firmaA])).rejects.toThrow(/PUBLIC/);
      await db.query(`REVOKE SELECT ON ${s}.ornek FROM PUBLIC; CREATE FUNCTION ${s}.ornek_islev() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'`);
      await expect(accessHesabiKur(db,yeniRol(),parola,[firmaA])).rejects.toThrow(/PUBLIC/);
      await db.query(`DROP FUNCTION ${s}.ornek_islev(); GRANT CREATE ON SCHEMA ${s} TO PUBLIC`);
      await expect(accessHesabiKur(db,yeniRol(),parola,[firmaA])).rejects.toThrow(/PUBLIC/);
    } finally { await db.query(`DROP SCHEMA ${s} CASCADE`); }
  });

  it("DDL sorgusuna açık parola girmez; SCRAM doğrulayıcısıyla gerçek oturum açılır", async () => {
    // Ayrı havuz: DDL günlük ayarı yalnız bu kurulum bağlantısına uygulanır.
    const cfg = pgYapilandirmasi();
    const admin = new pg.Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: cfg.user, password: cfg.password,
      max: 1, options: `-c search_path=${sema} -c log_statement=ddl` });
    const r = yeniRol();
    const testParola = `Ozel'\\ASCII_${randomBytes(14).toString("hex")}`;
    const istemci = await admin.connect();
    const sorgular = vi.spyOn(istemci,"query");
    istemci.release();
    try {
      await accessHesabiKur(admin,r,testParola,[firmaA]);
      const sql = sorgular.mock.calls.map(([q]) => typeof q === "string" ? q : JSON.stringify(q)).join("\n");
      expect(sql).toContain("SCRAM-SHA-256$");
      expect(sql).not.toContain(testParola);
      expect(sql).not.toContain(testParola.replace(/'/g,"''"));
      const okuma = new pg.Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: r, password: testParola });
      try { expect((await okuma.query("SELECT count(*) FROM v_access_personel")).rows[0].count).toBe("1"); }
      finally { await okuma.end(); }
      const verifier = (await db.query("SELECT rolpassword FROM pg_authid WHERE rolname=$1",[r])).rows[0].rolpassword;
      expect(verifier).toMatch(/^SCRAM-SHA-256\$16384:/);
      // Test sürücüsü yolu verirse gerçek PostgreSQL DDL günlüğü de doğrulanır.
      if (process.env.TT_ACCESS_TEST_PG_LOG) {
        const log = readFileSync(process.env.TT_ACCESS_TEST_PG_LOG,"utf8");
        expect(log).toContain(`CREATE ROLE "${r}"`);
        expect(log).not.toContain(testParola);
        expect(log).not.toContain(testParola.replace(/'/g,"''"));
      }
    } finally { sorgular.mockRestore(); await admin.end(); }
  });

  it("tutarsız çapraz firma bordro satırı başka firmanın personel bilgisini açmaz", async () => {
    const personelB = (await db.query("SELECT id FROM personel WHERE firma_id=$1",[firmaB])).rows[0].id;
    const donemA = (await db.query("SELECT id FROM bordro_donemi WHERE sube_id=$1",[subeA])).rows[0].id;
    const bozuk = (await db.query(`INSERT INTO bordro_satiri(donem_id,personel_id,girdi,sonuc,brut_toplam_kurus,net_odenecek_kurus,gv_matrahi_kurus,devir_sonra_kurus,au_devir_sonra_kurus)
      VALUES ($1,$2,'{}','{}',123,123,123,0,0) RETURNING id`,[donemA,personelB])).rows[0].id;
    try {
      const { oku } = await hesap([firmaA],true);
      expect((await oku.query("SELECT * FROM v_access_bordro_satirlari WHERE bordro_satiri_id=$1",[bozuk])).rowCount).toBe(0);
      expect((await oku.query("SELECT satir_sayisi FROM v_access_bordro_aylik")).rows).toEqual([{satir_sayisi:"2"}]);
    } finally { await db.query("DELETE FROM bordro_satiri WHERE id=$1",[bozuk]); }
  });

  it("denetim izi yazılamazsa hesap ve yetki tek işlemde geri alınır", async () => {
    const r = yeniRol();
    await db.query("ALTER TABLE denetim_izi ADD CONSTRAINT access_test_iz CHECK(tablo<>'access_rapor_yetki') NOT VALID");
    try {
      await expect(accessHesabiKur(db,r,parola,[firmaA])).rejects.toMatchObject({ code: "23514" });
      expect((await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [r])).rowCount).toBe(0);
      expect((await db.query("SELECT 1 FROM access_rapor_yetki WHERE rol=$1", [r])).rowCount).toBe(0);
    } finally { await db.query("ALTER TABLE denetim_izi DROP CONSTRAINT access_test_iz"); }
  });

  it("dönem işyeri güncel personel kartından etkilenmez; yeni bordro sonuçları canlı görünür", async () => {
    const { oku } = await hesap([firmaA], true);
    const s2 = (await db.query("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'02','Yeni İşyeri') RETURNING id", [firmaA])).rows[0].id;
    await db.query("UPDATE personel SET sube_id=$1 WHERE id=$2", [s2, personelA]);
    expect((await oku.query("SELECT DISTINCT sube_id FROM v_access_bordro_satirlari")).rows).toEqual([{ sube_id: String(subeA) }]);
    await db.query("UPDATE bordro_satiri SET net_odenecek_kurus=100 WHERE personel_id=$1", [personelA]);
    expect((await oku.query("SELECT net_odenecek_kurus FROM v_access_bordro_aylik")).rows).toEqual([{ net_odenecek_kurus: "200" }]);
  });

  it("kapatma kapsamı kaldırır, açık oturumu keser ve yeni girişi reddeder", async () => {
    const { oku, rol } = await hesap([firmaA], true);
    oku.on("error", () => {});
    const pid = (await oku.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    await accessHesabiKapat(db, rol);
    expect((await db.query("SELECT rolcanlogin FROM pg_roles WHERE rolname=$1", [rol])).rows[0].rolcanlogin).toBe(false);
    expect((await db.query("SELECT 1 FROM access_rapor_yetki WHERE rol=$1", [rol])).rowCount).toBe(0);
    expect((await db.query("SELECT eski,yeni FROM denetim_izi WHERE olay='ACCESS_RAPOR_KAPATILDI' AND eski->>'rol'=$1", [rol])).rows).toEqual([
      { eski: { rol, firma_id: firmaA, ucret: true }, yeni: null },
    ]);
    expect((await db.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1", [pid])).rowCount).toBe(0);
    await expect(oku.query("SELECT 1")).rejects.toBeDefined();
  });

  it("kapatma denetim izi yazılamazsa NOLOGIN ve kapsam silme geri alınır", async () => {
    const { oku,rol } = await hesap([firmaA]);
    await db.query("ALTER TABLE denetim_izi ADD CONSTRAINT access_test_kapat CHECK(tablo<>'access_rapor_yetki') NOT VALID");
    try {
      await expect(accessHesabiKapat(db,rol)).rejects.toMatchObject({code:"23514"});
      expect((await db.query("SELECT rolcanlogin FROM pg_roles WHERE rolname=$1",[rol])).rows[0].rolcanlogin).toBe(true);
      expect((await oku.query("SELECT count(*) FROM v_access_personel")).rows[0].count).toBe("1");
    } finally { await db.query("ALTER TABLE denetim_izi DROP CONSTRAINT access_test_kapat"); }
  });

  it("COMMIT sonrası oturum kesme hatasında giriş ve kapsam kapalı kalır", async () => {
    const { oku,rol } = await hesap([firmaA]);
    expect((await oku.query("SELECT * FROM v_access_personel")).rowCount).toBe(1);
    const kesmeHatasi = { connect: db.connect.bind(db), query: async () => { throw new Error("Uydurma oturum kesme hatası"); } } as unknown as Havuz;
    await expect(accessHesabiKapat(kesmeHatasi,rol)).rejects.toThrow(/oturum kesme/);
    expect((await db.query("SELECT rolcanlogin FROM pg_roles WHERE rolname=$1",[rol])).rows[0].rolcanlogin).toBe(false);
    expect((await oku.query("SELECT * FROM v_access_personel")).rowCount).toBe(0);
  });
});
