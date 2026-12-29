import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Rapor kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_rap_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, pA = 0, pB = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146','S-A') RETURNING id", [fA, sube]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const getir = async (b: string, firmaId: number | null, istek: object) => rpc(b, "rapor:getir", firmaId, istek);

  it("MALİYET: kayıtlı aylardan; ay/şube/personel gruplaması aynı toplamı verir; kayıtsız aralık uyarı verir", async () => {
    expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, [{ personelId: pA, puantaj: b.puantaj }])).durum).toBe(200);
    const ay = await getir(admin, fA, { tur: "maliyet", bas: "2026-10", son: "2026-10", grup: "AY" });
    expect(ay.durum, JSON.stringify(ay.json)).toBe(200);
    const t = ay.json.sonuc;
    expect(t.satirlar).toHaveLength(1);
    expect(t.satirlar[0]).toMatchObject({ grup: "2026-10", kisi: 1 });
    expect(Number(t.toplam.maliyet)).toBeGreaterThan(Number(t.toplam.net));
    expect(t.kpiler[0].etiket).toBe("Toplam Maliyet");
    for (const grup of ["SUBE", "LOKASYON", "PERSONEL"]) {
      const g = (await getir(admin, fA, { tur: "maliyet", bas: "2026-10", son: "2026-10", grup })).json.sonuc;
      expect(g.toplam.maliyet, grup).toBe(t.toplam.maliyet);
    }
    const bos = (await getir(admin, fA, { tur: "maliyet", bas: "2026-01", son: "2026-02", grup: "AY" })).json.sonuc;
    expect(bos.satirlar).toEqual([]);
    expect(bos.uyarilar.join(" ")).toContain("kayıtlı bordro yok");
    expect((await getir(admin, fA, { tur: "maliyet", bas: "2026-05", son: "2026-02", grup: "AY" })).json.hata).toBe("gecersiz-girdi");
    expect((await getir(admin, fA, { tur: "maliyet", bas: "2020-01", son: "2026-02", grup: "AY" })).json.hata).toBe("gecersiz-girdi");
  });

  it("PERSONEL LİSTESİ ve ÜCRET GEÇMİŞİ: tarih süzgeci; ücret değişikliği denetim izinden gelir", async () => {
    const l = (await getir(admin, fA, { tur: "personel", tarih: null })).json.sonuc;
    expect(l.satirlar.length).toBe(1);
    expect(l.satirlar.find((s: any) => s.sicil === 'S-A')).toMatchObject({ ucret: "33030.00", sicil: 'S-A' });
    expect((await getir(admin, fA, { tur: "personel", tarih: "2024-01-01" })).json.sonuc.satirlar).toEqual([]);
    expect((await getir(admin, fA, { tur: "personel", tarih: "2026-10-15" })).json.sonuc.satirlar.length).toBe(1);
    const g = await rpc(admin, "kayit:guncelle", "personel", pA, { surum: 1, ucret_kurus: 3600000 });
    expect(g.durum, JSON.stringify(g.json)).toBe(200);
    const u = (await getir(admin, fA, { tur: "ucret", bas: null, son: null })).json.sonuc;
    const satir = u.satirlar.find((s: any) => s.sicil === 'S-A');
    expect(satir).toMatchObject({ islem: "Değişiklik", eski: "33030.00", yeni: "36000.00" });
    expect(Number(satir.oran)).toBeCloseTo(8.99, 1);
  });

  it("İZİN ve AVANS dökümü: dönemle kesişen kayıtlar", async () => {
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'YILLIK','2026-10-05','2026-10-09',5)", [pA]);
    await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi) VALUES ($1,'2026-10-12',250000,'2026-11')", [pA]);
    const i = (await getir(admin, fA, { tur: "izin", bas: "2026-10-01", son: "2026-10-31" })).json.sonuc;
    expect(i.satirlar).toHaveLength(1);
    expect(i.toplam.gun).toBe(5);
    expect((await getir(admin, fA, { tur: "izin", bas: "2026-11-01", son: "2026-11-30" })).json.sonuc.satirlar).toEqual([]);
    const a = (await getir(admin, fA, { tur: "avans", bas: "2026-10-01", son: "2026-10-31" })).json.sonuc;
    expect(a.satirlar).toHaveLength(1);
    expect(a.toplam.tutar).toBe("2500.00");
  });

  it("BANKA ve FİŞ: IBAN kontrolü, fiş dengede;  yetki ve firma", async () => {
    const b0 = (await getir(admin, fA, { tur: "banka", yil: 2026, ay: 10 })).json.sonuc;
    expect(b0.satirlar.length).toBeGreaterThanOrEqual(1);
    expect(b0.satirlar[0].durum).toBe("IBAN yok");
    await sql("UPDATE personel SET iban = 'TR330006100519786457841326', banka_adi = 'Örnek Banka' WHERE id = $1", [pA]);
    const b1 = (await getir(admin, fA, { tur: "banka", yil: 2026, ay: 10, odeme: "BIRINCI" })).json.sonuc;
    expect(b1.satirlar.find((s: any) => s.sicil === 'S-A')).toMatchObject({ durum: "", banka: "Örnek Banka" });
    const fis = (await getir(admin, fA, { tur: "fis", yil: 2026, ay: 10 })).json.sonuc;
    expect(fis.toplam.borc).toBe(fis.toplam.alacak);
    expect(fis.kpiler[2].deger).toBe("Dengede");
    expect((await getir(admin, fA, { tur: "bilinmeyen" })).json.hata).toBe("gecersiz-girdi");
    const muh = await kullanici("rap.baska", "MUHASEBE", [fB]);
    expect((await getir(muh, fA, { tur: "personel", tarih: null })).json.hata).toBe("firma-izni-yok");
    expect((await getir(muh, null, { tur: "personel", tarih: null })).json.sonuc.satirlar).toEqual([]);
    const yok = await kullanici("rap.bos", "HUKUK", [fA]);
    expect((await getir(yok, fA, { tur: "personel", tarih: null })).durum).toBe(403); // alan.ucret yok
    expect((await getir(goruntuleyici, fA, { tur: "banka", yil: 2026, ay: 10 })).json.hata).toBe("izin-yok"); // alan.iban yok
  });

  it("RAPOR MERKEZİ: karşılaştırma, turnover, karşılık, demografi, teşvik, kalem, mesai, karne — tutarlılık ve yetki", async () => {
    const ay = (await getir(admin, fA, { tur: "maliyet", bas: "2026-10", son: "2026-10", grup: "AY" })).json.sonuc;
    // teşvik: aynı aydaki maliyet raporunun SGK teşvik toplamıyla aynı
    const t = (await getir(admin, fA, { tur: "tesvik", bas: "2026-10", son: "2026-10", grup: "KANUN" })).json.sonuc;
    expect(t.toplam.istisna).toBe(ay.toplam.istisna);
    expect(t.toplam.kisiAy).toBe(1);
    expect((await getir(admin, fA, { tur: "tesvik", bas: "2026-10", son: "2026-10", grup: "AY" })).json.sonuc.satirlar).toHaveLength(1);
    // kalem analizi: serbest kesinti girilir, kesinti analizinde görünür; ödeme analizi çalışır
    const bs = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    const w2 = (await rpc(admin, "bordro:puantajKaydet", fA, 2026, 10, [{ personelId: pA, surum: bs.kayitSurum, puantaj: { ...bs.puantaj, kesintiler: { ...bs.puantaj.kesintiler, "SERBEST KESİNTİ": 12345 } } }])); expect(w2.durum, JSON.stringify(w2.json)).toBe(200);
    const kl = (await getir(admin, fA, { tur: "kalem", bas: "2026-10", son: "2026-10", altTur: "KESINTI" })).json.sonuc;
    expect(kl.satirlar.find((x: any) => x.kalem === "SERBEST KESİNTİ")).toMatchObject({ kisi: 1, kisiAy: 1, net: "123.45" });
    expect((await getir(admin, fA, { tur: "kalem", bas: "2026-10", son: "2026-10", altTur: "ODEME" })).durum).toBe(200);
    // karşılaştırma: eylül (taslak) → ekim
    const kr = await getir(admin, fA, { tur: "karsilastirma", yil1: 2026, ay1: 9, yil2: 2026, ay2: 10 });
    expect(kr.durum, JSON.stringify(kr.json)).toBe(200);
    expect(kr.json.sonuc.satirlar.length).toBeGreaterThanOrEqual(1);
    expect(kr.json.sonuc.kpiler).toHaveLength(4);
    // turnover: ekim ayında giriş yok, aralıkta 1 aktif; ay/şube/neden/detay
    const to = (await getir(admin, fA, { tur: "turnover", bas: "2026-09", son: "2026-10", grup: "AY" })).json.sonuc;
    expect(to.satirlar).toHaveLength(2);
    expect(to.satirlar[1]).toMatchObject({ ay: "2026-10", giren: 0, cikan: 0, son: 1 });
    for (const grup of ["SUBE", "NEDEN", "DETAY"]) expect((await getir(admin, fA, { tur: "turnover", bas: "2026-09", son: "2026-10", grup })).durum, grup).toBe(200);
    // kıdem + izin karşılığı: 1 yıldan uzun kıdemli kişi için kıdem karşılığı > 0
    const kq = (await getir(admin, fA, { tur: "karsilik", tarih: "2026-10-31" })).json.sonuc;
    expect(kq.satirlar).toHaveLength(1);
    expect(Number(kq.satirlar[0].kidemBrut)).toBeGreaterThan(0);
    expect(Number(kq.toplam.toplam)).toBe(Number(kq.satirlar[0].toplam));
    // demografi
    const dm = (await getir(admin, fA, { tur: "demografi", tarih: "2026-10-31" })).json.sonuc;
    expect(dm.toplam.kisi).toBe(1);
    expect(dm.satirlar.some((x: any) => x.kategori === "Cinsiyet")).toBe(true);
    // mesai/devamsızlık: izin kaydı (önceki testte eklenen 5 gün yıllık izin)
    const ms = (await getir(admin, fA, { tur: "mesaiDevamsizlik", yil: 2026, basAy: 1, sonAy: 12 })).json.sonuc;
    expect(ms.satirlar.find((x: any) => x.sicil === 'S-A')).toMatchObject({ yillik: 5 });
    // karne
    const kn = (await getir(admin, fA, { tur: "karne", personelId: pA, yil: 2026 })).json.sonuc;
    expect(kn.satirlar).toHaveLength(1);
    expect(kn.toplam.net).toBe((await getir(admin, fA, { tur: "maliyet", bas: "2026-10", son: "2026-10", grup: "AY" })).json.sonuc.toplam.net);
    expect((await getir(admin, fA, { tur: "karne", personelId: 999999, yil: 2026 })).json.hata).toBe("bulunamadi");
    // yetki: başka firmanın kullanıcısı bu firmanın karnesini göremez
    const muh = await kullanici("rap.merkez", "MUHASEBE", [fB]);
    expect((await getir(muh, null, { tur: "karne", personelId: pA, yil: 2026 })).json.hata).toBe("firma-izni-yok");
    expect((await getir(muh, fA, { tur: "tesvik", bas: "2026-10", son: "2026-10", grup: "KANUN" })).json.hata).toBe("firma-izni-yok");
    expect((await getir(muh, null, { tur: "demografi", tarih: "2026-10-31" })).json.sonuc.toplam.kisi).toBe(0);
    expect((await getir(admin, fA, { tur: "turnover", bas: "2026-12", son: "2026-10", grup: "AY" })).json.hata).toBe("gecersiz-girdi");
  });

  it("ŞABLON: kaydet, güncelle (aynı id), sil; boş ad/sütun reddedilir", async () => {
    const e = await rpc(admin, "rapor:sablonKaydet", { ad: "Özet", tur: "maliyet", kolonlar: ["grup", "net", "net"] });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    expect(e.json.sonuc).toHaveLength(1);
    expect(e.json.sonuc[0].kolonlar).toEqual(["grup", "net"]);
    const id = e.json.sonuc[0].id;
    expect((await rpc(admin, "rapor:sablonKaydet", { id, ad: "Özet 2", tur: "maliyet", kolonlar: ["grup"] })).json.sonuc).toHaveLength(1);
    expect((await rpc(admin, "rapor:sablonlar")).json.sonuc[0].ad).toBe("Özet 2");
    expect((await rpc(admin, "rapor:sablonKaydet", { ad: " ", tur: "maliyet", kolonlar: ["grup"] })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "rapor:sablonKaydet", { ad: "x", tur: "maliyet", kolonlar: [] })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "rapor:sablonSil", id)).json.sonuc).toEqual([]);
  });

  it("MALİYET: firmalar arası ortak lokasyon adı (taslak ve kilitli), lokasyon grubu kırılımı ve alt grup süzgeci", async () => {
    const subeB = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez B','2') RETURNING id", [fB]))[0].id;
    const lokA = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'ORT1','Ortak Mağaza') RETURNING id", [fA]))[0].id;
    const lokB = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'ALT1','Alt Mağaza') RETURNING id", [fB]))[0].id;
    const pB1 = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,$3,'Personel','B1','2025-01-05',3303000,'20000000147','S-B1') RETURNING id", [fB, subeB, lokA]))[0].id;
    const pB2 = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,$3,'Personel','B2','2025-01-05',3303000,'20000000148','S-B2') RETURNING id", [fB, subeB, lokB]))[0].id;

    expect((await http("POST", "/api/kilit", admin, { firmaId: fB, yil: 2026, ay: 11 })).durum).toBeLessThan(300);
    const bList = (await rpc(admin, "bordro:getir", fB, 2026, 11)).json.sonuc.satirlar;
    expect((await rpc(admin, "bordro:puantajKaydet", fB, 2026, 11, [
      { personelId: pB1, puantaj: bList.find((x: any) => x.personelId === pB1).puantaj },
      { personelId: pB2, puantaj: bList.find((x: any) => x.personelId === pB2).puantaj },
    ])).durum).toBe(200);

    // Taslak ay: fB personeli fA'daki lokasyon kod/adını görür
    const taslak = (await getir(admin, fB, { tur: "maliyet", bas: "2026-11", son: "2026-11", grup: "LOKASYON" })).json.sonuc;
    expect(taslak.satirlar.map((s: any) => s.grup)).toEqual(["Alt Mağaza", "Ortak Mağaza"]);

    // Kilitli ay: kilitliMaliyetSatirlari da aynı ortak lokasyon adını döndürür
    expect((await rpc(admin, "bordro:kilitle", fB, 2026, 11)).durum).toBe(200);
    const kilitli = (await getir(admin, fB, { tur: "maliyet", bas: "2026-11", son: "2026-11", grup: "LOKASYON" })).json.sonuc;
    expect(kilitli.satirlar.map((s: any) => s.grup)).toEqual(["Alt Mağaza", "Ortak Mağaza"]);

    // Gruplamalı lokasyon tipi kırılımı ve üst-alt grup süzgeci
    const bolTip = Number((await sql("SELECT id FROM lokasyon_tipi WHERE kod = 'BOLGESEL'"))[0].id);
    const ustG = Number((await sql("INSERT INTO lokasyon_grup (tip_id, kod, ad) VALUES ($1,'ISTAV','İstanbul Avrupa') RETURNING id", [bolTip]))[0].id);
    const altG = Number((await sql("INSERT INTO lokasyon_grup (tip_id, ust_id, kod, ad) VALUES ($1,$2,'ALT','Alt Bölge') RETURNING id", [bolTip, ustG]))[0].id);
    await sql("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES ($1,$2)", [ustG, lokA]);
    await sql("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES ($1,$2)", [altG, lokB]);

    const grupRapor = (await getir(admin, null, { tur: "maliyet", bas: "2026-10", son: "2026-11", grup: "LOKASYON_GRUP", lokasyonTipId: bolTip })).json.sonuc;
    const ayRapor = (await getir(admin, null, { tur: "maliyet", bas: "2026-10", son: "2026-11", grup: "AY" })).json.sonuc;
    expect(grupRapor.satirlar.map((s: any) => s.grup)).toEqual(["ALT Alt Bölge", "ISTAV İstanbul Avrupa", "(Gruba atanmamış)"]);
    expect(grupRapor.toplam.maliyet).toBe(ayRapor.toplam.maliyet);

    const filtreli = (await getir(admin, null, { tur: "maliyet", bas: "2026-10", son: "2026-11", grup: "LOKASYON", lokasyonGrupId: ustG })).json.sonuc;
    expect(filtreli.toplam.kisi).toBe(2); // pB1 + pB2 (alt grup dahil); lokasyonsuz pA hariç
    expect(filtreli.baslik).toContain("ISTAV İstanbul Avrupa");

    // Rapor Merkezi: personel, turnover, teşvik, demografi lokasyon grubu desteği
    const pers = (await getir(admin, null, { tur: "personel", tarih: null, lokasyonGrupId: ustG })).json.sonuc;
    expect(pers.satirlar).toHaveLength(2);
    expect(pers.kolonlar.some((c: any) => c.alan === "lokasyon_grubu")).toBe(true);
    expect(pers.satirlar.find((s: any) => s.sicil === "S-B1").lokasyon_grubu).toContain("ISTAV İstanbul Avrupa");

    const trn = (await getir(admin, null, { tur: "turnover", bas: "2026-10", son: "2026-11", grup: "LOKASYON_GRUP", lokasyonTipId: bolTip })).json.sonuc;
    expect(trn.satirlar.map((s: any) => s.sube)).toEqual(["ALT Alt Bölge", "ISTAV İstanbul Avrupa", "(Gruba atanmamış)"]);
    const trnF = (await getir(admin, null, { tur: "turnover", bas: "2026-10", son: "2026-11", grup: "AY", lokasyonGrupId: altG })).json.sonuc;
    expect(trnF.toplam.son).toBe(1);

    const tsv = (await getir(admin, null, { tur: "tesvik", bas: "2026-10", son: "2026-11", grup: "LOKASYON_GRUP", lokasyonTipId: bolTip })).json.sonuc;
    expect(tsv.satirlar.map((s: any) => s.grup)).toEqual(expect.arrayContaining(["ALT Alt Bölge", "ISTAV İstanbul Avrupa", "(Gruba atanmamış)"]));
    const tsvF = (await getir(admin, null, { tur: "tesvik", bas: "2026-10", son: "2026-11", grup: "KANUN", lokasyonGrupId: ustG })).json.sonuc;
    expect(tsvF.toplam.kisiAy).toBe(2);

    const dmF = (await getir(admin, null, { tur: "demografi", tarih: "2026-11-15", lokasyonGrupId: altG })).json.sonuc;
    expect(dmF.toplam.kisi).toBe(1);
    expect(dmF.baslik).toContain("ALT Alt Bölge");

    expect((await getir(admin, fB, { tur: "maliyet", bas: "2026-11", son: "2026-11", grup: "LOKASYON_GRUP" })).json.hata).toBe("gecersiz-girdi");
    expect((await getir(admin, fB, { tur: "maliyet", bas: "2026-11", son: "2026-11", grup: "LOKASYON", lokasyonGrupId: 999999 })).json.hata).toBe("bulunamadi");
  });
});
