/**
 * Multinet Ayrılış Uzlaştırma (yalnız sunucu): hak edilmeyen = kalan takvim günü / ayın takvim günü × aylık tutar (kuruş yuvarlama),
 * geri çekim = min(hak edilmeyen, kartta kalan), fazlası çıkış ayı bordrosuna "MULTİNET KESİNTİSİ" (netten, matrahı azaltmaz), net yetmezse "Açık / 196",
 * onay geri alma, elle girilmiş kesintiyi ezmeme, kilitli ay, çıkış tarihi değişince uyarı, yetki. Tüm kişi/tutarlar UYDURMADIR.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { hakEdilmeyenHesapla, uzlastir } from "../src/rpc/multinet-ayrilis.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const AD = "MULTİNET KESİNTİSİ";

describe("hakEdilmeyenHesapla / uzlastir (saf)", () => {
  it("kalan takvim günü / ay günü × tutar; çıkış günü çalışılmış sayılır; yarım kuruş yukarı", () => {
    expect(hakEdilmeyenHesapla(1_000_000, 30, 14)).toEqual({ kalanGun: 16, kurus: 533_333 });     // 16/30 × 10.000,00
    expect(hakEdilmeyenHesapla(1_000_000, 31, 14)).toEqual({ kalanGun: 17, kurus: 548_387 });
    expect(hakEdilmeyenHesapla(1_000_000, 31, 31)).toEqual({ kalanGun: 0, kurus: 0 });
    expect(hakEdilmeyenHesapla(1_000_000, 28, 1)).toEqual({ kalanGun: 27, kurus: 964_286 });
    expect(hakEdilmeyenHesapla(3, 2, 1).kurus).toBe(2);                                           // 1,5 → 2 (ROUND_HALF_UP)
  });
  it("geri çekim = min(hak, kart); fazla maaştan; net yetmezse açık", () => {
    expect(uzlastir(500_000, 800_000, 900_000)).toEqual({ geriCekim: 500_000, fazla: 0, kesinti: 0, acik: 0 });
    expect(uzlastir(500_000, 200_000, 900_000)).toEqual({ geriCekim: 200_000, fazla: 300_000, kesinti: 300_000, acik: 0 });
    expect(uzlastir(500_000, 0, 120_000)).toEqual({ geriCekim: 0, fazla: 500_000, kesinti: 120_000, acik: 380_000 });
    expect(uzlastir(500_000, 0, -5)).toEqual({ geriCekim: 0, fazla: 500_000, kesinti: 0, acik: 500_000 });
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("Multinet ayrılış uzlaştırma (uçtan uca)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntule = "";
  const sema = `t_mna_${Date.now().toString(36)}`;
  let fA = 0;
  const p = { PA: 0, PD: 0, PM: 0 };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, pr: unknown[] = []) => (await havuz.query(q, pr)).rows;
  const kilitAl = async () => expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
  const kurusa = (v: unknown) => Math.round(Number(v) * 100);
  const bordroSatiri = async (pid: number) => (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pid);
  const ayrilis = async (pid: number) => (await rpc(admin, "yemek:ayrilis", fA, 2026, 10)).json.sonuc.find((x: any) => x.personelId === pid);

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci: { cagir: async () => ({}), durdur: () => undefined } as never });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    for (let i = 0; i < 100; i++) {
      if ((await sql("SELECT 1 FROM izin_grubu_izin WHERE grup_id = (SELECT id FROM izin_grubu WHERE kod = 'G_HAZIR_MUHASEBE') AND izin_kod = 'multinet.yukle'")).length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    fA = (await sql("INSERT INTO firma (kod, unvan, kisa_kod) VALUES ('KA','Örnek Firma A A.Ş.','TT') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    const depo = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'DP','Örnek Depo','DEPO') RETURNING id", [fA]))[0].id;
    const magaza = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'MG','Örnek Mağaza','MAĞAZA') RETURNING id", [fA]))[0].id;
    // PA: 14 Ekim çıkış (kalan 17/31), PD: 1 Ekim çıkış (net çok az), PM: mağaza (kapsam dışı)
    const ekle = async (ad: string, sicil: string, tc: string, lok: number, cikis: string) => {
      const id = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no, tc_kimlik_no) VALUES ($1,$2,$3,$4,'Örnek','2025-01-05',$5,3303000,$6,$7) RETURNING id", [fA, sube, lok, ad, cikis, sicil, tc]))[0].id;
      await sql("INSERT INTO cikis_kaydi (personel_id, cikis_tarihi, cikis_kodu, kidem_baslangic, giydirilmis_brut_kurus) VALUES ($1,$2,'03','2025-01-05',3303000)", [id, cikis]);
      return id;
    };
    p.PA = await ekle("PA", "2001", "10000000146", depo, "2026-10-14");
    p.PD = await ekle("PD", "2004", "10000000278", depo, "2026-10-01");
    p.PM = await ekle("PM", "2005", "10000000380", magaza, "2026-10-10");
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "mna.goruntule", adSoyad: "mna.goruntule", rol: "HAZIR_YALNIZ_GORUNTULE", firmalar: [fA], tumFirmalar: false });
    const g2 = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "mna.goruntule", parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g2.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    goruntule = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "mna.goruntule", parola: PAROLA })).json.belirtec;
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("liste: yalnız Merkez/Depo çıkışları; hak edilmeyen kuruşu kuruşuna; kartta kalan girilmeden onay yok", async () => {
    const r = (await rpc(admin, "yemek:ayrilis", fA, 2026, 10)).json.sonuc;
    expect(r.map((x: any) => x.personelId).sort()).toEqual([p.PA, p.PD].sort());                 // mağaza kişisi yok
    const a = r.find((x: any) => x.personelId === p.PA);
    expect(a).toMatchObject({ cikisTarihi: "2026-10-14", ayGunu: 31, kalanGun: 17, aylikKurus: 1_000_000, hakEdilmeyenKurus: 548_387, kartKalanKurus: null, durum: "ONERI" });
    expect(a.uyarilar.join("|")).toContain("Kartta kalan tutar girilmedi");
    await kilitAl();
    expect((await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA)).json.hata).toBe("kart-kalan-yok");
    expect((await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PM)).json.hata).toBe("bulunamadi");
  });

  it("yetki: görüntüleyici kartta kalan giremez/onaylayamaz", async () => {
    expect((await rpc(goruntule, "yemek:ayrilis", fA, 2026, 10)).durum).toBe(200);
    expect((await rpc(goruntule, "yemek:ayrilisKaydet", fA, 2026, 10, p.PA, 100)).durum).toBe(403);
    expect((await rpc(goruntule, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA)).durum).toBe(403);
  });

  it("ONAY: geri çekim bakiye defterine, fazlası bordroya MULTİNET KESİNTİSİ; netten düşer, matrah değişmez; denetim izi", async () => {
    expect((await rpc(admin, "yemek:ayrilisKaydet", fA, 2026, 10, p.PA, 200_000)).durum).toBe(200);
    const once = await bordroSatiri(p.PA);
    const netOnce = kurusa(once.sonuc.netOdenecek);
    const on = await ayrilis(p.PA);
    expect(on).toMatchObject({ geriCekimKurus: 200_000, fazlaKurus: 348_387, kesintiKurus: 348_387, acikKurus: 0, durum: "ONERI" });
    const o = await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA);
    expect(o.json.sonuc).toEqual({ geriCekimKurus: 200_000, kesintiKurus: 348_387, acikKurus: 0 });
    const sonra = await bordroSatiri(p.PA);
    expect(sonra.puantaj.kesintiler[AD]).toBe(348_387);
    expect(kurusa(sonra.sonuc.netOdenecek)).toBe(netOnce - 348_387);
    expect(sonra.sonuc.sgkMatrahi).toBe(once.sonuc.sgkMatrahi); expect(sonra.sonuc.gvMatrahi).toBe(once.sonuc.gvMatrahi);   // matrahı azaltmaz
    expect((await sql("SELECT geri_cekim_kurus FROM yemek_bakiye_hareketi WHERE personel_id=$1 AND kaynak='AYRILIS'", [p.PA]))[0].geri_cekim_kurus).toBe(200_000);
    expect((await sql("SELECT sgk_matrahindan, gv_matrahindan, damga_matrahindan FROM kesinti_tanimi WHERE ad=$1", [AD]))[0]).toEqual({ sgk_matrahindan: false, gv_matrahindan: false, damga_matrahindan: false });
    const d = await ayrilis(p.PA);
    expect(d).toMatchObject({ durum: "ONAYLI", hakEdilmeyenKurus: 548_387, kesintiKurus: 348_387 });
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='yemek_ayrilis' ORDER BY id")).length).toBeGreaterThanOrEqual(2);
    expect((await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA)).json.hata).toBe("onayli");
    expect((await rpc(admin, "yemek:ayrilisKaydet", fA, 2026, 10, p.PA, 1)).json.hata).toBe("onayli");
  });

  it("GERİ AL: kesinti ve bakiye hareketi kalkar; net eski değerine döner; çıkış tarihi sonradan değişirse uyarı", async () => {
    const netAyrilisli = kurusa((await bordroSatiri(p.PA)).sonuc.netOdenecek);
    // onaylıyken çıkış tarihi değişti → uyarı
    await sql("UPDATE cikis_kaydi SET cikis_tarihi = '2026-10-20' WHERE personel_id = $1", [p.PA]);
    expect((await ayrilis(p.PA)).uyarilar.join("|")).toContain("Çıkış tarihi onaydan sonra değişti");
    await sql("UPDATE cikis_kaydi SET cikis_tarihi = '2026-10-14' WHERE personel_id = $1", [p.PA]);
    const g = await rpc(admin, "yemek:ayrilisGeriAl", fA, 2026, 10, p.PA);
    expect(g.json.sonuc).toEqual({ uyari: null });
    expect((await bordroSatiri(p.PA)).puantaj.kesintiler[AD]).toBeUndefined();
    expect(kurusa((await bordroSatiri(p.PA)).sonuc.netOdenecek)).toBe(netAyrilisli + 348_387);
    expect((await sql("SELECT 1 FROM yemek_bakiye_hareketi WHERE personel_id=$1 AND kaynak='AYRILIS'", [p.PA])).length).toBe(0);
    expect(await ayrilis(p.PA)).toMatchObject({ durum: "ONERI", kartKalanKurus: 200_000 });
  });

  it("ELLE girilmiş aynı adlı kesintiyi ezmez", async () => {
    const sat = await bordroSatiri(p.PA);
    const yaz = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, [{ personelId: p.PA, surum: sat.kayitSurum, puantaj: { ...sat.puantaj, kesintiler: { ...sat.puantaj.kesintiler, [AD]: 1234 } } }]);
    expect(yaz.durum, JSON.stringify(yaz.json)).toBe(200);
    expect((await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA)).json.hata).toBe("elle-kesinti");
    expect((await bordroSatiri(p.PA)).puantaj.kesintiler[AD]).toBe(1234);
    const s2 = await bordroSatiri(p.PA); const kes = { ...s2.puantaj.kesintiler }; delete kes[AD];
    await rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, [{ personelId: p.PA, surum: s2.kayitSurum, puantaj: { ...s2.puantaj, kesintiler: kes } }]);
  });

  it("NET YETMEZSE: kesilebilen kadarı kesilir, kalanı Açık / 196; açık kapatılıp yeniden açılır", async () => {
    await rpc(admin, "yemek:ayrilisKaydet", fA, 2026, 10, p.PD, 0);
    const netOnce = kurusa((await bordroSatiri(p.PD)).sonuc.netOdenecek);
    expect(netOnce).toBeGreaterThan(0); expect(netOnce).toBeLessThan(967_742);
    const o = (await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PD)).json.sonuc;
    expect(o).toEqual({ geriCekimKurus: 0, kesintiKurus: netOnce, acikKurus: 967_742 - netOnce });
    expect(kurusa((await bordroSatiri(p.PD)).sonuc.netOdenecek)).toBe(0);                          // net eksiye düşmez
    expect(await ayrilis(p.PD)).toMatchObject({ durum: "ONAYLI", acikKurus: 967_742 - netOnce, acikKapali: false });
    expect((await rpc(admin, "yemek:ayrilisAcikKapat", fA, 2026, 10, p.PD, true, "ödendi")).durum).toBe(200);
    expect(await ayrilis(p.PD)).toMatchObject({ acikKapali: true, acikKapanisNotu: "ödendi" });
    expect((await rpc(admin, "yemek:ayrilisAcikKapat", fA, 2026, 10, p.PD, false)).durum).toBe(200);
    expect((await ayrilis(p.PD)).acikKapali).toBe(false);
    expect((await rpc(admin, "yemek:ayrilisAcikKapat", fA, 2026, 10, p.PA, true, "x")).json.hata).toBe("bulunamadi");     // onaylı değil
  });

  it("KİLİTLİ AY: onay da geri alma da reddedilir; kilit açılınca geri alınabilir", async () => {
    expect((await rpc(admin, "bordro:kilitle", fA, 2026, 10)).durum).toBe(200);
    expect((await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PA)).json.hata).toBe("ay-kilitli");
    expect((await rpc(admin, "yemek:ayrilisGeriAl", fA, 2026, 10, p.PD)).json.hata).toBe("ay-kilitli");
    expect((await rpc(admin, "bordro:kilidiAc", fA, 2026, 10)).durum).toBe(200);
    await kilitAl();
    expect((await rpc(admin, "yemek:ayrilisGeriAl", fA, 2026, 10, p.PD)).durum).toBe(200);
    expect((await bordroSatiri(p.PD)).puantaj.kesintiler[AD]).toBeUndefined();
  });

  it("DÖNEM KİLİDİ yoksa yazmaz (423)", async () => {
    await http("DELETE", `/api/kilit?firmaId=${fA}&yil=2026&ay=10`, admin);
    const r = await rpc(admin, "yemek:ayrilisOnayla", fA, 2026, 10, p.PD);
    expect([423, 409]).toContain(r.durum);
  });
});
