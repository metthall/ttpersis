/**
 * Esnek çoklu maaş ödeme listesi, Ödeme Kodları, FNS işlem kodu, bloke devri, banka şube/hesap ve Finans tek kalem entegrasyonu testleri.
 * Tüm veriler tamamen uydurmadır (gerçek kişisel veri yoktur).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-MaasOdeme-9214";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Esnek Maaş Ödeme Listesi — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_mo_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, sA1 = 0, sA2 = 0, sB = 0;
  let pAktif = 0, pCikisNormal = 0, pCikisNakil = 0, pIbanli = 0;
  type Y = { durum: number; json: any };

  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const kilitAl = (b: string, f: number, yil: number, ay: number) => http("POST", "/api/kilit", b, { firmaId: f, yil, ay });

  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;

    fA = Number((await sql("INSERT INTO firma (kod, unvan, kisa_kod) VALUES ('MOA','Örnek Firma A A.Ş.','MOA') RETURNING id"))[0].id);
    fB = Number((await sql("INSERT INTO firma (kod, unvan, kisa_kod) VALUES ('MOB','Örnek Firma B A.Ş.','MOB') RETURNING id"))[0].id);
    sA1 = Number((await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Şube') RETURNING id", [fA]))[0].id);
    sA2 = Number((await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'02','Ankara Şube') RETURNING id", [fA]))[0].id);
    sB = Number((await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Firma B Şube') RETURNING id", [fB]))[0].id);

    await sql("INSERT INTO odeme_tanimi (firma_id, baslangic, ad) VALUES (NULL,'2026-01','EK PRİM')");

    pAktif = Number((await sql(
      `INSERT INTO personel (firma_id, sube_id, sicil_no, ad, soyad, ise_giris, ucret_kurus, banka_adi, banka_sube_kodu, banka_hesap_no)
       VALUES ($1,$2,'1001','Personel','Bir','2026-01-01',3500000,'Akbank','123','45678') RETURNING id`,
      [fA, sA1],
    ))[0].id);

    pCikisNormal = Number((await sql(
      `INSERT INTO personel (firma_id, sube_id, sicil_no, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, ucret_kurus)
       VALUES ($1,$2,'1002','Personel','Cikis','2026-01-01','2026-12-20','03',3000000) RETURNING id`,
      [fA, sA1],
    ))[0].id);

    pCikisNakil = Number((await sql(
      `INSERT INTO personel (firma_id, sube_id, sicil_no, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, ucret_kurus, banka_adi, banka_sube_kodu, banka_hesap_no)
       VALUES ($1,$2,'1003','Personel','Nakil','2026-01-01','2026-12-15','16',3000000,'Akbank','200','99887') RETURNING id`,
      [fA, sA2],
    ))[0].id);

    pIbanli = Number((await sql(
      `INSERT INTO personel (firma_id, sube_id, sicil_no, ad, soyad, ise_giris, ucret_kurus, banka_adi, iban)
       VALUES ($1,$2,'1004','Personel','Ibanli','2026-01-01',4000000,'Örnek Banka','TR330006100519786457841326') RETURNING id`,
      [fA, sA2],
    ))[0].id);

    await sql(
      `INSERT INTO personel (firma_id, sube_id, sicil_no, ad, soyad, ise_giris, ucret_kurus)
       VALUES ($1,$2,'2001','Personel','Diger','2026-01-01',3000000)`,
      [fB, sB],
    );

    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;

    // pAktif için ek ödeme gir (kök maaş vs bordro net farkı oluşsun)
    await kilitAl(admin, fA, 2026, 12);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 12, [
      { personelId: pAktif, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: { "EK PRİM": 500000 }, kesintiler: {} } },
    ])).durum).toBe(200);
  });

  afterAll(async () => {
    await durdur?.();
    await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`);
    await yonetim?.end();
  });

  it("Ödeme Kodları parametresi: varsayılan kodlar gelir, alfanümerik kod eklenir ve güncellenir", async () => {
    const liste0 = (await rpc(admin, "odemeKodu:liste")).json.sonuc;
    expect(liste0.some((k: any) => k.kod === "335" && k.varsayilan === true)).toBe(true);
    expect(liste0.some((k: any) => k.kod === "HUZ")).toBe(true);

    const ekle = await rpc(admin, "odemeKodu:kaydet", { kod: "tst", ad: "Test Ödeme", bankaIslemTipi: "99", sira: 80 });
    expect(ekle.durum).toBe(200);
    const id = ekle.json.sonuc;
    const liste1 = (await rpc(admin, "odemeKodu:liste")).json.sonuc;
    expect(liste1.find((k: any) => k.id === id)).toMatchObject({ kod: "TST", ad: "Test Ödeme", bankaIslemTipi: "99" });

    // Güncelleme ve aynı kodla çakışma (409)
    expect((await rpc(admin, "odemeKodu:kaydet", { id, kod: "TST", ad: "Test Güncel", bankaIslemTipi: "98", sira: 81 })).durum).toBe(200);
    expect((await rpc(admin, "odemeKodu:liste")).json.sonuc.find((k: any) => k.id === id)).toMatchObject({ ad: "Test Güncel", bankaIslemTipi: "98" });
    expect((await rpc(admin, "odemeKodu:kaydet", { kod: "TST", ad: "Çakışan" })).durum).toBe(409);

    expect((await rpc(admin, "odemeKodu:sil", id)).durum).toBe(200);

    // Tek firmaya kısıtlı kullanıcı global ödeme kodunu değiştiremez
    const sinirli = await kullanici("mo.sinirli", "HAZIR_MUDUR", [fA]);
    expect((await rpc(sinirli, "odemeKodu:kaydet", { kod: "YAS", ad: "Yetkisiz" })).durum).toBe(403);
  });

  it("Başlangıçta sütun yok; SGK şubesi sıralı ve banka hesap kontrolü şube+hesap öncelikli çalışır", async () => {
    const v = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    expect(v.sutunlar).toHaveLength(0);
    expect(v.satirlar).toHaveLength(4);
    expect(v.satirlar.map((s: any) => s.subeKodu)).toEqual(["01", "01", "02", "02"]);

    const aktif = v.satirlar.find((s: any) => s.personelId === pAktif);
    expect(aktif.bankaDurum).toBe("HAZIR");
    expect(aktif.ibanUretildi).toBe(true);
    expect(aktif.etkinIban).toMatch(/^TR\d{2}00046/);
    expect(aktif.ekOdemeNetKurus).toBe(500000);
    expect(aktif.bordroNetKurus - aktif.kokMaasNetKurus).toBe(500000);

    const cikis = v.satirlar.find((s: any) => s.personelId === pCikisNormal);
    expect(cikis.bankaDurum).toBe("EKSIK");
    expect(cikis.bankaNotu).toBe("Banka hesap bilgileri eksik");

    const ibanli = v.satirlar.find((s: any) => s.personelId === pIbanli);
    expect(ibanli.bankaDurum).toBe("HAZIR_IBAN");
  });

  it("1. sütun (Kök Maaş): FNS kodları benzersiz, normal çıkışlı otomatik Kısmi Bloke, nakil bloke almaz", async () => {
    const e1 = await rpc(admin, "maasOdeme:sutunEkle", {
      firmaId: fA, yil: 2026, ay: 12, odemeTarihi: "2026-12-31", odemeKodu: "335", kaynak: "KOK_MAAS",
    });
    expect(e1.durum).toBe(200);
    expect(e1.json.sonuc.otomatikBlokeKisi).toBe(1);
    const sutun1Id = e1.json.sonuc.sutunId;

    const v = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    expect(v.sutunlar[0].baslik).toBe("31.12.26 ödemesi");
    const kodlar = v.satirlar.map((s: any) => s.hucreler[sutun1Id].islemKodu);
    expect(new Set(kodlar).size).toBe(4);
    for (const kd of kodlar) expect(kd).toMatch(/^FNS-335-[A-Z0-9]+-\d{4}$/);

    const cikis = v.satirlar.find((s: any) => s.personelId === pCikisNormal);
    expect(cikis.donemBlokesi).toBe(true);
    expect(cikis.hucreler[sutun1Id]).toMatchObject({ bloke: "KISMI", etkinBloke: "TAM", otomatikBloke: true, tutarKurus: 0 });

    const nakil = v.satirlar.find((s: any) => s.personelId === pCikisNakil);
    expect(nakil.nakilMi).toBe(true);
    expect(nakil.hucreler[sutun1Id].bloke).toBe("YOK");
    expect(nakil.hucreler[sutun1Id].tutarKurus).toBeGreaterThan(0);

    // Kullanılan ödeme kodu silinemez
    const kod335 = (await rpc(admin, "odemeKodu:liste")).json.sonuc.find((x: any) => x.kod === "335");
    expect((await rpc(admin, "odemeKodu:sil", kod335.id)).durum).toBe(409);
  });

  it("2. sütun (Bordro Net): kısmi bloke devreder, Tam Bloke sonraki sütunları sıfırlar", async () => {
    // Yeni dönem blokesi kaldırılınca eski sütun bazlı kısmi bloke/devretme akışı sürer.
    expect((await rpc(admin,'maasOdeme:donemBloke',fA,2026,12,pCikisNormal,false)).durum).toBe(200);
    const v1 = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    const s1Id = v1.sutunlar[0].id;

    // pIbanli için 1. sütunda TAM BLOKE
    expect((await rpc(admin, "maasOdeme:bloke", { sutunId: s1Id, personelIdler: [pIbanli], bloke: "TAM" })).durum).toBe(200);

    const e2 = await rpc(admin, "maasOdeme:sutunEkle", {
      firmaId: fA, yil: 2026, ay: 12, odemeTarihi: "2027-01-05", odemeKodu: "335", kaynak: "BORDRO_NET",
    });
    expect(e2.durum).toBe(200);
    const s2Id = e2.json.sonuc.sutunId;

    const v2 = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    expect(v2.sutunlar[1].baslik).toBe("05.01.27 ödemesi");

    const aktif = v2.satirlar.find((s: any) => s.personelId === pAktif);
    expect(aktif.hucreler[s2Id].tutarKurus).toBe(500000);
    expect(aktif.kalanNetKurus).toBe(0);

    const cikis = v2.satirlar.find((s: any) => s.personelId === pCikisNormal);
    expect(cikis.hucreler[s1Id].tutarKurus).toBe(0);
    expect(cikis.hucreler[s2Id].tutarKurus).toBe(cikis.bordroNetKurus);

    const ibanli = v2.satirlar.find((s: any) => s.personelId === pIbanli);
    expect(ibanli.hucreler[s1Id].etkinBloke).toBe("TAM");
    expect(ibanli.hucreler[s2Id].etkinBloke).toBe("TAM_DEVAM");
    expect(ibanli.hucreler[s2Id].tutarKurus).toBe(0);
  });

  it("Kilitleme ve Finans tek kalem gönderimi: kilitsiz gönderim/kilitli düzenleme reddedilir, çift sayım olmaz", async () => {
    const v = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    const s1Id = v.sutunlar[0].id;
    const s1Toplam = v.sutunlar[0].toplamKurus;

    // Kilitsiz gönderilemez
    const red = await rpc(admin, "maasOdeme:finansaGonder", s1Id);
    expect(red.durum).toBe(409);
    expect(red.json.hata).toBe("sutun-kilitli-degil");

    // Kilitle
    const k = await rpc(admin, "maasOdeme:kilitle", s1Id);
    expect(k.durum).toBe(200);
    expect(k.json.sonuc.toplamKurus).toBe(s1Toplam);

    // Kilitli sütunda bloke veya silme reddedilir
    expect((await rpc(admin, "maasOdeme:bloke", { sutunId: s1Id, personelIdler: [pAktif], bloke: "KISMI" })).durum).toBe(409);
    expect((await rpc(admin, "maasOdeme:sutunSil", s1Id)).durum).toBe(409);

    // Finans'a tek kalem gönder
    const g = await rpc(admin, "maasOdeme:finansaGonder", s1Id);
    expect(g.durum).toBe(200);
    const foId = g.json.sonuc.finansOdemeId;

    const oz = (await rpc(admin, "finans:ozet", { firmaId: fA, donem: "2026-12" })).json.sonuc;
    const satir = oz.satirlar.find((x: any) => x.id === foId);
    expect(satir).toMatchObject({ tutarKurus: s1Toplam, odemeKodu: "335", kaynakAnahtar: `MAAS_SUTUN:${s1Id}` });

    // finans:senkronize çalıştırılınca eski MAAS_1/MAAS_2 çift kaydı oluşmamalı
    await rpc(admin, "finans:senkronize", fA, 2026, 12);
    const oz2 = (await rpc(admin, "finans:ozet", { firmaId: fA, donem: "2026-12" })).json.sonuc;
    expect(oz2.satirlar.some((x: any) => x.kaynakAnahtar === "MAAS_1:2026-12")).toBe(false);
    expect(oz2.satirlar.some((x: any) => x.kaynakAnahtar === "MAAS_2:2026-12")).toBe(false);

    // Finans'ta ödendikten sonra kilit açılamaz
    await rpc(admin, "finans:topluOde", [foId], { tarih: "2026-12-31" });
    expect((await rpc(admin, "maasOdeme:kilidiAc", s1Id)).durum).toBe(409);

    // 2. sütun (ödenmemiş): kilitle -> Finans'a gönder -> kilidi aç (IPTAL) -> tekrar kilitle + gönder (PLANLANDI güncelle)
    const s2Id = v.sutunlar[1].id;
    expect((await rpc(admin, "maasOdeme:kilitle", s2Id)).durum).toBe(200);
    const g2 = await rpc(admin, "maasOdeme:finansaGonder", s2Id);
    expect(g2.durum).toBe(200);
    const fo2Id = g2.json.sonuc.finansOdemeId;
    expect((await rpc(admin, "maasOdeme:kilidiAc", s2Id)).durum).toBe(200);
    const ozIptal = (await rpc(admin, "finans:ozet", { firmaId: fA, donem: "2026-12" })).json.sonuc;
    expect(ozIptal.satirlar.find((x: any) => x.id === fo2Id).durum).toBe("IPTAL");

    // 2. sütun kilitsizken silinebilir veya bloke değiştirilebilir; HUZ koduyla yeni sütun FNS-HUZ ve DIGER üretir
    expect((await rpc(admin, "maasOdeme:bloke", { sutunId: s2Id, personelIdler: [pAktif], bloke: "KISMI" })).durum).toBe(200);
    expect((await rpc(admin, "maasOdeme:bloke", { sutunId: s2Id, personelIdler: [pAktif], bloke: "YOK" })).durum).toBe(200);
    expect((await rpc(admin, "maasOdeme:kilitle", s2Id)).durum).toBe(200);
    expect((await rpc(admin, "maasOdeme:finansaGonder", s2Id)).durum).toBe(200);
    const ozYeniden = (await rpc(admin, "finans:ozet", { firmaId: fA, donem: "2026-12" })).json.sonuc;
    expect(ozYeniden.satirlar.find((x: any) => x.id === fo2Id).durum).toBe("PLANLANDI");

    // Farklı ödeme kodu (HUZ): ayrı sayaç ve Finans tur='DIGER'
    const e3 = await rpc(admin, "maasOdeme:sutunEkle", {
      firmaId: fA, yil: 2026, ay: 12, odemeTarihi: "2027-01-10", odemeKodu: "HUZ", kaynak: "BORDRO_NET",
    });
    expect(e3.durum).toBe(200);
    const s3Id = e3.json.sonuc.sutunId;
    const v3 = (await rpc(admin, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    expect(v3.satirlar[0].hucreler[s3Id].islemKodu).toMatch(/^FNS-HUZ-[A-Z0-9]+-0001$/);
    expect((await rpc(admin, "maasOdeme:sutunSil", s3Id)).durum).toBe(200);
  });

  it("Yetki ve KVKK: alan.iban maskeleme ve firma sınırı zorlanır", async () => {
    const muhB = await kullanici("mo.muhb", "MUHASEBE", [fB]);
    expect((await rpc(muhB, "maasOdeme:donem", fA, 2026, 12)).json.hata).toBe("firma-izni-yok");

    const gor = await kullanici("mo.gizli", "HAZIR_YALNIZ_GORUNTULE", [fA]);
    expect((await rpc(gor, "maasOdeme:sutunEkle", {
      firmaId: fA, yil: 2026, ay: 12, odemeTarihi: "2026-12-31", odemeKodu: "335", kaynak: "KOK_MAAS",
    })).durum).toBe(403);

    // Özel rol: finans.oku + bordro.oku + alan.ucret ama alan.iban yok
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('TEST_IBANSIZ','Test IBANsız',FALSE)");
    const gId = Number((await sql("INSERT INTO izin_grubu (kod, ad) VALUES ('G_IBANSIZ','Grup IBANsız') RETURNING id"))[0].id);
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'firma.oku','ver'),($1,'finans.oku','ver'),($1,'bordro.oku','ver'),($1,'alan.ucret','ver')", [gId]);
    await sql("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('TEST_IBANSIZ',$1)", [gId]);
    const ibansiz = await kullanici("mo.ibansiz", "TEST_IBANSIZ", [fA]);

    const res = (await rpc(ibansiz, "maasOdeme:donem", fA, 2026, 12)).json.sonuc;
    expect(res.bankaOzeti).toEqual([]);
    for (const s of res.satirlar) {
      expect(s.bankaSubeKodu).toBeNull();
      expect(s.bankaHesapNo).toBeNull();
      expect(s.iban).toBeNull();
      expect(s.etkinIban).toBeNull();
      expect(s.tcKimlikNo).toBeNull();
    }
  });
});
