import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Finans kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_fin_${Date.now().toString(36)}`;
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
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146') RETURNING id", [fA, sube]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const gunEkle = (n: number) => { const d = new Date(`${bugun}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ozet = async (f: object = {}) => { const r = await rpc(admin, "finans:ozet", { firmaId: fA, ...f }); if (!r.json.sonuc) throw new Error(JSON.stringify(r.json)); return r.json.sonuc; };

  it("SENKRON: bordrodan 1. maaş, SGK, muhtasar planlanır; ikinci çalıştırma çift kayıt açmaz", async () => {
    const s1 = await rpc(admin, "finans:senkronize", fA, 2026, 10);
    expect(s1.durum, JSON.stringify(s1.json)).toBe(200);
    expect(s1.json.sonuc.eklenen).toBeGreaterThanOrEqual(3);
    const o = await ozet();
    const turler = o.satirlar.map((s: any) => s.tur);
    expect(turler).toEqual(expect.arrayContaining(["MAAS_1", "SGK", "MUHTASAR"]));
    const maas = o.satirlar.find((s: any) => s.tur === "MAAS_1");
    expect(maas.tutarKurus).toBeGreaterThan(0);
    expect(maas.vadeTarihi).toBe("2026-10-31");
    expect(maas.kaynakAnahtar).toBe("MAAS_1:2026-10");
    const s2 = await rpc(admin, "finans:senkronize", fA, 2026, 10);
    expect(s2.json.sonuc.eklenen).toBe(0);
    expect(s2.json.sonuc.atlanan).toBeGreaterThanOrEqual(3);
    expect((await ozet()).satirlar).toHaveLength(o.satirlar.length);
    expect((await rpc(admin, "finans:senkronize", fA, 2026, 13)).json.hata).toBe("gecersiz-girdi");
  });

  it("ÖDEME: kısmi ödeme KISMI yapar, kalan toplu ödenir, hareket silinince geri döner; denetim yazılır", async () => {
    const maas = (await ozet()).satirlar.find((s: any) => s.tur === "MAAS_1");
    const yarim = Math.floor(maas.tutarKurus / 2);
    const h = await rpc(admin, "finans:hareketEkle", maas.id, { tarih: gunEkle(-1), tutarKurus: yarim, banka: "Örnek Banka", dekontNo: "D1",maasDagilimi:[{personelId:pA,tutarKurus:yarim}] });
    expect(h.durum, JSON.stringify(h.json)).toBe(200);
    let m = (await ozet()).satirlar.find((s: any) => s.id === maas.id);
    expect(m).toMatchObject({ durum: "KISMI", odenenKurus: yarim, kalanKurus: maas.tutarKurus - yarim, hareketSayisi: 1, banka: "Örnek Banka" });
    expect((await rpc(admin, "finans:topluOde", [maas.id], { tarih: bugun })).json.sonuc).toBe(1);
    m = (await ozet()).satirlar.find((s: any) => s.id === maas.id);
    expect(m).toMatchObject({ durum: "ODENDI", odenenKurus: maas.tutarKurus, kalanKurus: 0, odemeTarihi: bugun });
    // ödenmişe tekrar toplu ödeme yeni hareket açmaz
    expect((await rpc(admin, "finans:topluOde", [maas.id], { tarih: bugun })).json.sonuc).toBe(0);
    const hareketler = (await ozet()).hareketler.filter((x: any) => x.odemeId === maas.id);
    expect(hareketler).toHaveLength(2);
    expect(typeof hareketler[0].zaman).toBe("string");
    const son = hareketler[0];
    expect((await rpc(admin, "finans:hareketSil", son.id)).durum).toBe(200);
    m = (await ozet()).satirlar.find((s: any) => s.id === maas.id);
    expect(m.durum).toBe("KISMI");
    expect((await rpc(admin, "finans:hareketEkle", maas.id, { tarih: "2026-13-01", tutarKurus: 100 })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "finans:hareketEkle", maas.id, { tarih: bugun, tutarKurus: 0 })).json.hata).toBe("gecersiz-girdi");
    const izler = (await sql("SELECT tablo, islem FROM denetim_izi WHERE tablo LIKE 'finans_%' ORDER BY id")).map((r: any) => `${r.tablo}:${r.islem}`);
    expect(izler).toEqual(expect.arrayContaining(["finans_odeme:EKLE", "finans_hareket:EKLE", "finans_hareket:SİL"]));
  });

  it("ELLE KAYIT: ekle, güncelle, onayla, iptal, sil; geçersiz girdi reddedilir; kaynak değişince fark uyarısı", async () => {
    const g = { firmaId: fA, tur: "DIGER", baslik: "Örnek serbest ödeme", vadeTarihi: gunEkle(3), tutarKurus: 150000, aliciIban: " tr00 0000 " };
    const e = await rpc(admin, "finans:kaydet", g);
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const id = e.json.sonuc;
    let r = (await ozet()).satirlar.find((s: any) => s.id === id);
    expect(r).toMatchObject({ durum: "PLANLANDI", kaynakTuru: "ELLE", aliciIban: "TR000000", kalanGun: 3 });
    expect((await rpc(admin, "finans:kaydet", { ...g, id, tutarKurus: 175000 })).json.sonuc).toBe(id);
    expect((await rpc(admin, "finans:durum", [id], "ONAYLANDI")).json.sonuc).toBe(1);
    r = (await ozet()).satirlar.find((s: any) => s.id === id);
    expect(r).toMatchObject({ durum: "ONAYLANDI", tutarKurus: 175000 });
    expect((await ozet({ durum: "ONAYLANDI" })).satirlar.map((s: any) => s.id)).toEqual([id]);
    expect((await rpc(admin, "finans:durum", [id], "IPTAL")).json.sonuc).toBe(1);
    expect((await ozet()).toplamPlanlananKurus).toBeGreaterThan(0);
    expect((await rpc(admin, "finans:hareketEkle", id, { tarih: bugun, tutarKurus: 100 })).json.hata).toBe("iptal");
    expect((await rpc(admin, "finans:kaydet", { ...g, vadeTarihi: "2026-02-30" })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "finans:kaydet", { ...g, baslik: "  " })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "finans:kaydet", { ...g, tutarKurus: -1 })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "finans:sil", id)).durum).toBe(200);
    expect((await ozet()).satirlar.find((s: any) => s.id === id)).toBeUndefined();
    expect((await rpc(admin, "finans:sil", id)).json.hata).toBe("bulunamadi");
    // ödenmiş maaş kaynağı değişirse sessizce ezilmez: hareketi silip tamamla, sonra bordro farkı için uyarı
    const maas = (await ozet()).satirlar.find((s: any) => s.tur === "MAAS_1");
    await rpc(admin, "finans:topluOde", [maas.id], { tarih: bugun });
    await sql("UPDATE finans_odeme SET tutar_kurus = tutar_kurus - 100, odenen_kurus = odenen_kurus - 100 WHERE id = $1", [maas.id]);
    const s3 = await rpc(admin, "finans:senkronize", fA, 2026, 10);
    expect(s3.json.sonuc.farkUyarilari.length).toBe(1);
    expect(s3.json.sonuc.farkUyarilari[0]).toContain("kaynak tutarı değişti");
  });

  it("ARABULUCULUK BAĞI: vade planlanır; vade ödenince hukuk kaydı vadeyi işaretler ve kapanır; maaş listesinden düşer", async () => {
    // Hakediş artık elle arabulucuya eklenmez; önce bağımsız tazminat bordrosu kesinleşir.
    const girdi={personelId:pA,cikis:{cikisTarihi:'2026-10-31',cikisKodu:'04',kidemHak:true,ihbarHak:false},aylikBrutKurus:4000000,yemekKurus:0,hesapAyiDahil:false};
    const taslak=await rpc(admin,'tazminat:kaydet',girdi,null,null);expect(taslak.durum,JSON.stringify(taslak.json)).toBe(200);
    const kesin=await rpc(admin,'tazminat:durum',taslak.json.sonuc.id,taslak.json.sonuc.surum,'KESINLESEN');expect(kesin.durum,JSON.stringify(kesin.json)).toBe(200);
    const oner=(await rpc(admin,'hukuk:arabuluculukOner',fA,pA,'2026-10')).json.sonuc;
    const toplam=oner.kalemler.reduce((t:number,x:any)=>t+(x.yon==='HAKEDİŞ'?x.tutarKurus:-x.tutarKurus),0),ilk=Math.floor(toplam/2);
    const k = await rpc(admin, "hukuk:arabuluculukKaydet", fA, {
      personelId: pA, basvurucu: null, basvuruTarihi: gunEkle(-20), arabulucu: "Örnek Arabulucu", buroDosyaNo: "AB-9", toplantiTarihi: null, durum: "ANLAŞMA", anlasmaTarihi: gunEkle(-5),
      anlasmaTutarKurus: null, odemeVadesi: null, odemeTarihi: null, bordroDonemi: "2026-10", arabulucuUcretPayi: "ORTAK", arabulucuUcretKurus: 100000, aciklama: null,
      kalemler: oner.kalemler, vadeler: [{ vadeTarihi: gunEkle(5), tutarKurus: ilk }, { vadeTarihi: gunEkle(35), tutarKurus: toplam-ilk }],
    });
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    expect((await rpc(admin, "finans:senkronize", fA, 2026, 10)).json.sonuc.eklenen).toBe(3); // 2 vade + arabulucu ücreti (1/2)
    const o = await ozet();
    const v = o.satirlar.filter((s: any) => s.tur === "ARABULUCULUK").sort((a: any, b: any) => a.vadeTarihi.localeCompare(b.vadeTarihi));
    expect(v).toHaveLength(2);
    expect(o.satirlar.find((s: any) => s.tur === "ARABULUCU_UCRET").tutarKurus).toBe(50000);
    await rpc(admin, "finans:topluOde", [v[0].id], { tarih: bugun });
    let a = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.arabuluculuklar[0];
    expect(a.vadeler.filter((x: any) => x.odemeTarihi)).toHaveLength(1);
    expect(a.durum).toBe("ANLAŞMA");
    await rpc(admin, "finans:topluOde", [v[1].id], { tarih: bugun });
    a = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.arabuluculuklar[0];
    expect(a).toMatchObject({ durum: "KAPANDI", odemeTarihi: bugun });
    // geri: son hareketi sil → tekrar ANLAŞMA
    const hs = (await ozet()).hareketler.find((x: any) => x.odemeId === v[1].id);
    await rpc(admin, "finans:hareketSil", hs.id);
    expect((await rpc(admin, "hukuk:ozet", fA)).json.sonuc.arabuluculuklar[0].durum).toBe("ANLAŞMA");
    // maaş listesi: arabuluculuğa dahil kişi ödemeye çıkmaz
    const ml = (await rpc(admin, "finans:maasListesi", fA, 2026, 10, "BIRINCI")).json.sonuc;
    const kisi = ml.satirlar.find((x: any) => x.personelId === pA);
    expect(kisi.durum).toBe("ARABULUCULUK");
    expect(ml.arabuluculukHaricKisi).toBe(1);
    expect(ml.odenecekKisi).toBe(0);
  });

  it("MAAŞ LİSTESİ: IBAN yoksa IBAN_EKSIK, geçerli IBAN ile HAZIR; finans bağı ve uyarılar", async () => {
    await sql("DELETE FROM arabuluculuk");
    const ml0 = (await rpc(admin, "finans:maasListesi", fA, 2026, 10, "BIRINCI")).json.sonuc;
    const k0 = ml0.satirlar.find((x: any) => x.personelId === pA);
    expect(k0).toMatchObject({ durum: "IBAN_EKSIK", ibanDurumu: "YOK" });
    expect(k0.odenecekKurus).toBeGreaterThan(0);
    expect(ml0.finansBag).toMatchObject({ tur: "MAAS_1" });
    await sql("UPDATE personel SET iban = 'TR330006100519786457841326', banka_adi = 'Örnek Banka' WHERE id = $1", [pA]);
    const ml1 = (await rpc(admin, "finans:maasListesi", fA, 2026, 10, "BIRINCI")).json.sonuc;
    expect(ml1.satirlar.find((x: any) => x.personelId === pA)).toMatchObject({ durum: "HAZIR", ibanDurumu: "GECERLI", bankaAdi: "Örnek Banka" });
    expect(ml1.hazirKisi).toBe(1);
    expect(ml1.bankaOzeti[0].ad).toBe("Örnek Banka");
    expect(ml1.uyarilar.some((u: string) => u.includes("taslak"))).toBe(true);
  });

  it("YETKİ ve FİRMA: görüntüleyici yazamaz; başka firmanın kullanıcısı bu firmanın ödemesine dokunamaz; firmasız özet yalnız izinli firmaları gösterir", async () => {
    expect((await rpc(goruntuleyici, "finans:kaydet", { firmaId: fA, tur: "DIGER", baslik: "x", vadeTarihi: gunEkle(1), tutarKurus: 1 })).durum).toBe(403);
    const muh = await kullanici("fin.muhasebe", "MUHASEBE", [fB]);
    expect((await rpc(muh, "finans:ozet", { firmaId: fA })).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "finans:senkronize", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
    const maas = (await ozet()).satirlar.find((s: any) => s.tur === "MAAS_1");
    expect((await rpc(muh, "finans:hareketEkle", maas.id, { tarih: bugun, tutarKurus: 100 })).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "finans:sil", maas.id)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(muh, "finans:durum", [maas.id], "IPTAL")).json.sonuc).toBe(0);
    const hepsi = (await rpc(muh, "finans:ozet", { firmaId: null })).json.sonuc;
    expect(hepsi.satirlar).toEqual([]);
    expect((await rpc(muh, "finans:maasListesi", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
  });
});
