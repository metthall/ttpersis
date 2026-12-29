import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { girisYap, ilkYoneticiAdiniDuzelt, ilkYoneticiOlustur, kullaniciOlustur, kullaniciBul, oturumDogrula, parolaDegistir, parolaSifirlaKonsol, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { HttpHatasi } from "../src/kimlik.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const ESKI = "Eski-Parola-Deneme-7731";

describe.skipIf(!process.env.TT_DB_PASSWORD)("parola sıfırlama (sunucu konsolu) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz;
  const sema = `t_psf_${Date.now().toString(36)}`;
  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
  });
  afterAll(async () => {
    await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("sıfırlama sonrası eski parola reddedilir, yenisiyle girilir ve değiştirme istenir; kilit ve oturumlar temizlenir; denetim izi yazılır", async () => {
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g0 = await girisYap(havuz, AYAR, "admin", ilk!.parola, "10.0.0.1", null);
    await parolaDegistir(havuz, AYAR, (await oturumDogrula(havuz, g0.belirtec, AYAR))!, ilk!.parola, ESKI, null);
    const acik = await girisYap(havuz, AYAR, "admin", ESKI, "10.0.0.1", null);
    expect(await oturumDogrula(havuz, acik.belirtec, AYAR)).not.toBeNull();

    // hesabı kilitle (5 yanlış deneme)
    for (let i = 0; i < AYAR.maxDeneme; i++) await expect(girisYap(havuz, AYAR, "admin", "yanlis-parola-xx", "10.0.0.2", null)).rejects.toBeInstanceOf(HttpHatasi);
    await expect(girisYap(havuz, AYAR, "admin", ESKI, "10.0.0.2", null)).rejects.toMatchObject({ durum: 401 }); // doğru parola bile kilitliyken girmez

    const s = await parolaSifirlaKonsol(havuz, AYAR, " Admin ");
    expect(s.kullaniciAdi).toBe("admin");
    expect(s.parola.length).toBeGreaterThanOrEqual(12);

    expect(await oturumDogrula(havuz, acik.belirtec, AYAR)).toBeNull(); // açık oturum kapandı
    await expect(girisYap(havuz, AYAR, "admin", ESKI, "10.0.0.3", null)).rejects.toMatchObject({ durum: 401 }); // eski parola reddedilir
    const yeni = await girisYap(havuz, AYAR, "admin", s.parola, "10.0.0.3", null); // kilit açık, yeni geçici parola girer
    expect(yeni.parolaDegistirmeli).toBe(true);
    const k = (await havuz.query("SELECT basarisiz_deneme, kilit_bitis FROM kullanici WHERE kullanici_adi='admin'")).rows[0];
    expect(Number(k.basarisiz_deneme)).toBe(0);
    expect(k.kilit_bitis).toBeNull();

    // yeni parolayı belirleyebilir
    await parolaDegistir(havuz, AYAR, (await oturumDogrula(havuz, yeni.belirtec, AYAR))!, s.parola, "Yeni-Parola-Deneme-5521", null);
    expect((await girisYap(havuz, AYAR, "admin", "Yeni-Parola-Deneme-5521", "10.0.0.3", null)).parolaDegistirmeli).toBe(false);

    const iz = (await havuz.query("SELECT kullanici, ip FROM denetim_izi WHERE olay='PAROLA_SIFIRLANDI'")).rows;
    expect(iz).toHaveLength(1);
    expect(iz[0].kullanici).toBe("sistem (sunucu konsolu)");
    // parola hiçbir denetim kaydında yok
    const sizinti = (await havuz.query("SELECT count(*)::int AS n FROM denetim_izi d WHERE row_to_json(d)::text LIKE '%' || $1 || '%'", [s.parola])).rows[0].n;
    expect(sizinti).toBe(0);
  });

  it("olmayan kullanıcıda anlaşılır Türkçe hata verir ve hiçbir şeyi değiştirmez", async () => {
    expect(await kullaniciBul(havuz, "yok-boyle-biri")).toBeNull();
    await expect(parolaSifirlaKonsol(havuz, AYAR, "yok-boyle-biri")).rejects.toMatchObject({ durum: 404, message: expect.stringContaining("adında kullanıcı yok") });
    expect((await havuz.query("SELECT count(*)::int n FROM denetim_izi WHERE olay='PAROLA_SIFIRLANDI'")).rows[0].n).toBe(1);
  });

  it("eski ad: tek kullanıcı ilk kurulumun açtığı 'yonetici' ise 'admin' olur, parolası kalır; başka kullanıcı varsa hiçbir şey değişmez", async () => {
    await havuz.query("DELETE FROM kullanici");
    expect(await ilkYoneticiAdiniDuzelt(havuz)).toBe(false); // boş tablo
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    expect(await ilkYoneticiAdiniDuzelt(havuz)).toBe(false); // zaten admin
    await havuz.query("UPDATE kullanici SET kullanici_adi='yonetici'");
    const k = await kullaniciOlustur(havuz, AYAR, { kullaniciAdi: "ikinci.kisi", adSoyad: "İkinci", rol: "GORUNTULEYICI", tumFirmalar: true, firmalar: [] }, "test", null);
    expect(await ilkYoneticiAdiniDuzelt(havuz)).toBe(false);
    expect(await kullaniciBul(havuz, "yonetici")).not.toBeNull();
    await havuz.query("DELETE FROM kullanici WHERE id=$1", [k.id]);
    const eski = await girisYap(havuz, AYAR, "yonetici", ilk!.parola, "10.0.0.4", null);
    expect(await ilkYoneticiAdiniDuzelt(havuz)).toBe(true);
    expect(await oturumDogrula(havuz, eski.belirtec, AYAR)).toBeNull();
    expect(await kullaniciBul(havuz, "yonetici")).toBeNull();
    expect((await girisYap(havuz, AYAR, "admin", ilk!.parola, "10.0.0.4", null)).parolaDegistirmeli).toBe(true);
  });
});
