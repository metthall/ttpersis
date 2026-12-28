import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrasyonDosyalari, migrasyonUygula, uygulananlar, islem, pgDurumu, type Havuz } from "../src/index.js";
import { izoleSema, pgVarMi } from "./yardimci.js";

const var_ = pgVarMi();
describe.skipIf(!var_)("PostgreSQL çekirdek şema", () => {
  let havuz: Havuz;
  let temizle: () => Promise<void>;
  let firma: number, sube: number, sube2: number;

  beforeAll(async () => {
    ({ havuz, temizle } = await izoleSema());
    await migrasyonUygula(havuz);
    firma = (await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('OF-A', 'Örnek Firma A.Ş.') RETURNING id")).rows[0].id;
    sube = (await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez') RETURNING id", [firma])).rows[0].id;
    sube2 = (await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'2','Şube 2') RETURNING id", [firma])).rows[0].id;
  });
  afterAll(async () => { await temizle?.(); });

  it("migration ikinci kez çalışınca değişiklik yapmaz; sağlama kaydı tutulur", async () => {
    expect(await migrasyonUygula(havuz)).toEqual([]);
    const u = await uygulananlar(havuz);
    expect(u.map((x) => x.surum)).toEqual(migrasyonDosyalari().map((_, i) => i + 1));
    expect(u[0]!.saglama).toMatch(/^[0-9a-f]{64}$/);
  });

  it("tür eşlemesi: BIGINT → number, DATE → metin, NUMERIC → number", async () => {
    const r = await havuz.query(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, yillik_izin_devir_gun)
       VALUES ($1,$2,'Personel','A','2026-03-01', 3303000, 1.5) RETURNING id, ise_giris, ucret_kurus, yillik_izin_devir_gun, olusturma`,
      [firma, sube]);
    const p = r.rows[0];
    expect(p.ise_giris).toBe("2026-03-01");
    expect(p.ucret_kurus).toBe(3303000);
    expect(p.yillik_izin_devir_gun).toBe(1.5);
    expect(p.olusturma).toBeInstanceOf(Date);
  });

  it("CHECK kısıtları: geçersiz dönem ve ay reddedilir", async () => {
    await expect(havuz.query("INSERT INTO odeme_tanimi (baslangic, ad) VALUES ('2026-13','X')")).rejects.toThrow();
    await expect(havuz.query("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1, 2026, 13)", [sube])).rejects.toThrow();
  });

  it("aktif personel tekilliği: aynı işyerinde aynı TC iki aktif olamaz; çıkış verilmişse veya başka işyerinde olabilir", async () => {
    const ekle = (s: number, cikis: string | null) => havuz.query(
      "INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, isten_cikis) VALUES ($1,$2,'K','B','10000000146','2026-01-01',$3)",
      [firma, s, cikis]);
    await ekle(sube, null);
    await expect(ekle(sube, null)).rejects.toThrow(/ux_personel_aktif_tc/);
    await ekle(sube, "2026-02-01"); // pasif kayıt serbest
    await ekle(sube2, null); // eşzamanlı farklı SGK işyeri serbest
  });

  it("NULLS NOT DISTINCT: genel (firma_id NULL) tanım adı tekil", async () => {
    await havuz.query("INSERT INTO odeme_tanimi (firma_id, baslangic, ad) VALUES (NULL,'2026-01','PRİM')");
    await expect(havuz.query("INSERT INTO odeme_tanimi (firma_id, baslangic, ad) VALUES (NULL,'2026-01','PRİM')")).rejects.toThrow();
    await havuz.query("INSERT INTO odeme_tanimi (firma_id, baslangic, ad) VALUES ($1,'2026-01','PRİM')", [firma]);
  });

  it("sicil no kişi ↔ personel yayılımı (tetikleyiciler)", async () => {
    const kisi = (await havuz.query("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('20000000046','Kişi','C') RETURNING id")).rows[0].id;
    const ekle = async () => (await havuz.query(
      "INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, isten_cikis) VALUES ($1,$2,$3,'Kişi','C','2026-01-01','2026-01-31') RETURNING id",
      [firma, sube, kisi])).rows[0].id;
    const p1 = await ekle();
    await havuz.query("UPDATE kisi SET sicil_no = 'S-100' WHERE id = $1", [kisi]);
    expect((await havuz.query("SELECT sicil_no FROM personel WHERE id=$1", [p1])).rows[0].sicil_no).toBe("S-100");
    const p2 = await ekle(); // yeni kayıt sicili kişiden alır
    expect((await havuz.query("SELECT sicil_no FROM personel WHERE id=$1", [p2])).rows[0].sicil_no).toBe("S-100");
    // personelden kişiye: boş sicil dolar
    const kisi2 = (await havuz.query("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('30000000046','Kişi','D') RETURNING id")).rows[0].id;
    await havuz.query("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, isten_cikis, sicil_no) VALUES ($1,$2,$3,'Kişi','D','2026-01-01','2026-01-31',' S-200 ')", [firma, sube, kisi2]);
    expect((await havuz.query("SELECT sicil_no FROM kisi WHERE id=$1", [kisi2])).rows[0].sicil_no).toBe("S-200");
  });

  it("denetim izi yalnız eklemeye açık", async () => {
    const r = await havuz.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, yeni) VALUES ('t','firma',1,'EKLE','{\"a\":1}') RETURNING id, yeni");
    expect(r.rows[0].yeni).toEqual({ a: 1 });
    await expect(havuz.query("UPDATE denetim_izi SET kullanici='x'")).rejects.toThrow(/yalnız eklemeye/);
    await expect(havuz.query("DELETE FROM denetim_izi")).rejects.toThrow(/yalnız eklemeye/);
    await expect(havuz.query("TRUNCATE denetim_izi")).rejects.toThrow(/yalnız eklemeye/);
  });

  it("bordro satırı: JSONB ve (dönem, personel, istihdam) tekilliği; görünüm çalışır", async () => {
    const per = (await havuz.query("SELECT id FROM personel WHERE ad='Personel' LIMIT 1")).rows[0].id;
    const d = (await havuz.query("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1,2026,1) RETURNING id", [sube])).rows[0].id;
    const ekle = () => havuz.query(
      `INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus)
       VALUES ($1,$2,'{}','{"net":"28075.50"}',3303000,2807550,0,0,0)`, [d, per]);
    await ekle();
    await expect(ekle()).rejects.toThrow(/bordro_satiri/);
    const v = await havuz.query("SELECT brut_toplam_tl, sonuc FROM v_bordro WHERE personel_id=$1", [per]);
    expect(Number(v.rows[0].brut_toplam_tl)).toBe(33030);
    expect(v.rows[0].sonuc.net).toBe("28075.50");
  });

  it("islem(): hata olursa tümü geri alınır", async () => {
    await expect(islem(havuz, async (c) => {
      await c.query("INSERT INTO ayar VALUES ('k','v')");
      throw new Error("iptal");
    })).rejects.toThrow("iptal");
    expect((await havuz.query("SELECT count(*)::int AS n FROM ayar")).rows[0].n).toBe(0);
  });

  it("pgDurumu ve ICU tr-TR sıralaması (veritabanı yerel ayarından bağımsız)", async () => {
    expect((await pgDurumu(havuz)).surum).toMatch(/^\d+/);
    const r = await havuz.query("SELECT array_agg(x ORDER BY x COLLATE \"tr-TR-x-icu\") AS s FROM (VALUES ('ı'),('i'),('çay'),('cam'),('zeki')) t(x)");
    expect(r.rows[0].s).toEqual(["cam", "çay", "ı", "i", "zeki"]);
  });
});
