import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("PDKS içe aktarma — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const kayit = (sicil: string, ad: string, tarih: string, giris: string | null, cikis: string | null, lokKod = "KT10") => ({ sicil, ad, gorev: null, lokasyon: null, lokasyonKod: lokKod, tarih, giris, cikis, kod: null });
  let veri: unknown = { dosya: "dosya.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE" }], sayfa: "Ekim", bicim: "LISTE", uyarilar: [], kayitlar: [] };
  const isci = { cagir: async (y: string) => { cagrilar.push(y); return y === "pdks.oku" ? veri : { dosya: "dosya.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE", baslikSatiri: 1 }], sayfa: "Ekim" }; }, durdur: () => undefined } as never;
  const sema = `t_pdk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, personelA = 0, yuklenenId = 0;
  const cagrilar: string[] = [];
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'KT10','Mağaza 10')", [fA]);
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    personelA = (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,'Personel','A','2026-01-05',3303000,'10000000146','S1') RETURNING id`, [fA, sube]))[0].id;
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

  async function yukle(bearer: string, firmaId: number): Promise<number> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma icerik")]);
    const r = await fetch(`${taban}/api/yukle?amac=pdks&ad=uydurma.xlsx&firmaId=${firmaId}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status).toBe(201);
    return (await r.json()).id;
  }
  const yol = () => `yukleme:${yuklenenId}`;

  it("YÜKLEME ZORUNLU: dosya yolu 'yukleme:<kimlik>' değilse reddedilir", async () => {
    expect((await rpc(admin, "pdks:dosyaOku", "C:\\gizli\\x.xlsx")).json.hata).toBe("gecersiz-girdi");
    yuklenenId = await yukle(admin, fA);
  });

  it("OKU + ÖNİZLE + UYGULA: kişiler sicil/ad ile eşleşir, lokasyon koduyla çözülür; yeniden aktarımda yalnız değişen gün yazılır", async () => {
    const dk = (await rpc(admin, "pdks:dosyaOku", yol())).json.sonuc;
    expect(dk.sayfa).toBe("Ekim");
    expect(dk.dosya).toBe("uydurma.xlsx"); // işçinin gördüğü geçici ad ("dosya.xlsx") değil, kullanıcının seçtiği gerçek ad
    veri = { dosya: "dosya.xlsx", sayfalar: [{ ad: "Ekim", bicim: "LISTE" }], sayfa: "Ekim", bicim: "LISTE", uyarilar: [], kayitlar: [
      kayit("S1", "Personel A", "2026-10-01", "09:00", "18:00"), kayit("S1", "Personel A", "2026-10-02", "09:00", "18:30"),
      kayit("S7", "Personel Q", "2026-10-01", "08:00", "17:00", "YOK99"),
    ] };
    const o = (await rpc(admin, "pdks:oku", yol(), "Ekim", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} })).json.sonuc;
    expect(o.gunSayisi).toBe(3);
    expect(o.dosya).toBe("uydurma.xlsx");
    const on = (await rpc(admin, "pdks:onizle", fA, o.anahtar)).json.sonuc;
    expect(on).toMatchObject({ yeni: 3, degisen: 0, ayni: 0, ilkTarih: "2026-10-01", sonTarih: "2026-10-02" });
    expect(on.kisiler.find((x: any) => x.sicil === "S1")).toMatchObject({ personelId: personelA, kaynak: "SİCİL", gun: 2 });
    expect(on.kisiler.find((x: any) => x.sicil === "S7").personelId).toBeNull();
    expect(on.eslesmeyenLokasyonlar.map((x: any) => x.kod)).toEqual(["YOK99"]);
    const u = await rpc(admin, "pdks:uygula", fA, o.anahtar, { S1: personelA });
    expect(u.durum, JSON.stringify(u.json)).toBe(200);
    expect(u.json.sonuc).toMatchObject({ yeni: 3, kisi: 2, eslesen: 1 });
    expect(Number((await sql("SELECT count(*)::int AS n FROM pdks_basim"))[0].n)).toBe(3);
    expect((await sql("SELECT b.lokasyon_id FROM pdks_basim b JOIN pdks_kisi k ON k.id=b.kisi_id WHERE k.sicil='S1' LIMIT 1"))[0].lokasyon_id).not.toBeNull();
    const ay = (await rpc(admin, "puantaj:ay", fA, 2026, 10)).json.sonuc;
    expect(ay.kisiler.find((x: any) => x.sicil === "S1").personelAd).toBe("Personel A");
    // aynı dosya ikinci kez: hepsi "aynı"; bir günü değiştirince yalnız o gün yeni satır
    expect((await rpc(admin, "pdks:onizle", fA, o.anahtar)).json.sonuc).toMatchObject({ yeni: 0, degisen: 0, ayni: 3 });
    (veri as any).kayitlar[1].cikis = "19:00";
    const o2 = (await rpc(admin, "pdks:oku", yol(), "Ekim", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} })).json.sonuc;
    expect((await rpc(admin, "pdks:uygula", fA, o2.anahtar, {})).json.sonuc).toMatchObject({ yeni: 0, degisen: 1, ayni: 2 });
    expect(Number((await sql("SELECT count(*)::int AS n FROM pdks_basim"))[0].n)).toBe(4);
    const g = (await rpc(admin, "puantaj:ay", fA, 2026, 10)).json.sonuc.kisiler.find((x: any) => x.sicil === "S1").gunler[1];
    expect(g.cikis).toBe("19:00");
  });

  it("GERİ AL: aktarım silinince ham basımlar gider, eşleşmemiş boş kişi de silinir; denetim yazılır", async () => {
    const l = (await rpc(admin, "pdks:aktarimlar", fA)).json.sonuc;
    expect(l).toHaveLength(2);
    for (const x of l) expect((await rpc(admin, "pdks:aktarimSil", x.id)).durum).toBe(200);
    expect(Number((await sql("SELECT count(*)::int AS n FROM pdks_basim"))[0].n)).toBe(0);
    expect((await sql("SELECT sicil FROM pdks_kisi")).map((x) => x.sicil)).toEqual(["S1"]); // eşleşmiş kişi kalır
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='pdks_aktarim' ORDER BY id")).map((x) => x.islem)).toEqual(["EKLE", "EKLE", "SİL", "SİL"]);
  });

  it("YETKİ ve FİRMA: görüntüleyici içe aktaramaz; başka firmaya uygulanamaz; süresi dolmuş okuma yenilenmeli", async () => {
    const gor = await kullanici("pdk.gor", "GORUNTULEYICI", [fA]);
    expect((await rpc(gor, "pdks:dosyaOku", yol())).durum).toBe(403);
    expect((await rpc(admin, "pdks:uygula", fA, "yok|anahtar", {})).json.hata).toBe("dosya-yeniden-okunmali");
    const o = (await rpc(admin, "pdks:oku", yol(), "Ekim", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} })).json.sonuc;
    const dar = await kullanici("pdk.dar", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(dar, "pdks:uygula", fA, o.anahtar, {})).durum).toBe(403);
  });

  describe("TÜM FİRMALAR: tek dosya, herkes kendi firmasına", () => {
    let anahtar = "", dar = "";
    const kart: Record<string, number> = {};
    const kisi = async (ad: string, firma: number, sicil: string | null, giris: string, cikis: string | null = null, tc: string | null = null) => {
      const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,$2,'Merkez',$2) RETURNING id", [firma, `S-${ad}-${firma}`]))[0].id;
      return Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,'Personel',$3,$4,$5,3303000,$6,$7) RETURNING id", [firma, sube, ad, giris, cikis, tc, sicil]))[0].id);
    };
    const satir = (o: any, sicil: string, firmaId: number | null) => o.kisiler.find((x: any) => x.sicil === sicil && x.firmaId === firmaId);
    beforeAll(async () => {
      fA = Number(fA); fB = Number(fB);
      kart.B = await kisi("B", fB, "T2", "2026-01-05");
      kart.C = await kisi("C", fB, null, "2026-01-05");                                  // yalnız adıyla bulunur
      kart.G1 = await kisi("G", fA, "T4", "2026-01-05", "2026-11-10", "10000000214");       // ay ortasında A'dan B'ye geçti
      kart.G2 = await kisi("G", fB, "T4", "2026-11-11", null, "10000000214");
      kart.H1 = await kisi("H", fA, "T5", "2026-01-05"); kart.H2 = await kisi("İ", fB, "T5", "2026-01-05"); // aynı sicil iki ayrı kişi
      kart.J1 = await kisi("J", fA, null, "2026-01-05"); kart.J2 = await kisi("J", fB, null, "2026-01-05"); // aynı ad iki ayrı kişi
      dar = await kullanici("pdk.tumdar", "BORDRO_SORUMLUSU", [fB]);
      veri = { dosya: "dosya.xlsx", sayfalar: [{ ad: "Kasım", bicim: "LISTE" }], sayfa: "Kasım", bicim: "LISTE", uyarilar: [], kayitlar: [
        kayit("S1", "Personel A", "2026-11-02", "09:00", "18:00"), kayit("T2", "Personel B", "2026-11-02", "09:00", "18:00"), kayit("X3", "Personel C", "2026-11-02", "09:00", "18:00"),
        kayit("T4", "Personel G", "2026-11-09", "09:00", "18:00"), kayit("T4", "Personel G", "2026-11-10", "09:00", "18:00"), kayit("T4", "Personel G", "2026-11-11", "09:00", "18:00"),
        kayit("T5", "Personel İ", "2026-11-02", "09:00", "18:00"), kayit("X6", "Personel J", "2026-11-02", "09:00", "18:00"), kayit("X7", "Personel Z", "2026-11-02", "09:00", "18:00", "YOK77"),
      ] };
    });
    const oku = async (b: string) => {
      const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma icerik")]);
      const r = await fetch(`${taban}/api/yukle?amac=pdks&ad=hepsi.xlsx`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-length": String(icerik.length) }, body: icerik });
      expect(r.status).toBe(201); // firma seçmeden yüklenir
      return (await rpc(b, "pdks:oku", `yukleme:${(await r.json()).id}`, "Kasım", { bicim: "LISTE", baslikSatiri: 1, eslesme: {} })).json.sonuc.anahtar as string;
    };

    it("önizleme: sicil, ad ve çalışma tarihine göre dağıtır; belirsizi tahmin etmez", async () => {
      anahtar = await oku(admin);
      const r = await rpc(admin, "pdks:onizle", null, anahtar);
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      const o = r.json.sonuc;
      expect(satir(o, "S1", fA)).toMatchObject({ personelId: Number(personelA), firmaKod: "PA" });
      expect(satir(o, "T2", fB)).toMatchObject({ personelId: kart.B, kaynak: "SİCİL" });
      expect(satir(o, "X3", fB)).toMatchObject({ personelId: kart.C, kaynak: "AD" });
      expect(satir(o, "T4", fA)).toMatchObject({ personelId: kart.G1, gun: 2 });
      expect(satir(o, "T4", fB)).toMatchObject({ personelId: kart.G2, gun: 1 });
      expect(satir(o, "T5", fB)).toMatchObject({ personelId: kart.H2 });
      expect(satir(o, "X6", null)).toMatchObject({ personelId: null, neden: "BELİRSİZ" });
      expect(satir(o, "X7", null)).toMatchObject({ personelId: null, neden: "YOK" });
      expect(o).toMatchObject({ yeni: 7, degisen: 0, ilkTarih: "2026-11-02", sonTarih: "2026-11-11" });
      expect(o.firmalar.map((f: any) => [f.kod, f.kisi, f.gun])).toEqual([["PA", 2, 3], ["PB", 4, 4]]);
    });

    it("uygula: her firma kendi günlerini alır, elle seçilen kişi kartının firmasına gider, firması belli olmayan yazılmaz; tekrar yükleme çoğaltmaz", async () => {
      const o = (await rpc(admin, "pdks:onizle", null, anahtar)).json.sonuc;
      const es = Object.fromEntries(o.kisiler.map((x: any) => [x.anahtar, x.sicil === "X6" ? kart.J2 : x.personelId]));
      const u = await rpc(admin, "pdks:uygula", null, anahtar, es);
      expect(u.durum, JSON.stringify(u.json)).toBe(200);
      expect(u.json.sonuc).toMatchObject({ yeni: 8, firmaSayisi: 2, yazilmayanKisi: 1 });
      const g = await sql("SELECT k.firma_id::int AS f, k.sicil, k.personel_id::int AS p, count(*)::int AS n FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id WHERE b.tarih >= '2026-11-01' GROUP BY 1,2,3 ORDER BY 1,2");
      expect(g).toEqual([
        { f: fA, sicil: "S1", p: Number(personelA), n: 1 }, { f: fA, sicil: "T4", p: kart.G1, n: 2 },
        { f: fB, sicil: "T2", p: kart.B, n: 1 }, { f: fB, sicil: "T4", p: kart.G2, n: 1 }, { f: fB, sicil: "T5", p: kart.H2, n: 1 }, { f: fB, sicil: "X3", p: kart.C, n: 1 }, { f: fB, sicil: "X6", p: kart.J2, n: 1 },
      ]);
      const o2 = (await rpc(admin, "pdks:onizle", null, anahtar)).json.sonuc;
      expect(o2).toMatchObject({ yeni: 0, degisen: 0, ayni: 8 });
      expect(satir(o2, "X6", fB)).toMatchObject({ personelId: kart.J2, kaynak: "KAYITLI" });
      const l = (await rpc(admin, "pdks:aktarimlar", null)).json.sonuc;
      expect(l.map((x: any) => Number(x.firma_id)).sort()).toEqual([fA, fB].sort());
      expect(new Set(l.map((x: any) => x.zaman)).size).toBe(1); // ekranda tek satırda toplanır
    });

    it("AYLIK: kadro yeri başka firmaya kayıtlı ortak lokasyonsa da aktarılır (tek firma ve tüm firmalar)", async () => {
      const eskiVeri = veri;
      const lokB = Number((await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'KT20','Mağaza 20') RETURNING id", [fB]))[0].id);
      const lokA = Number((await sql("SELECT id FROM lokasyon WHERE kod = 'KT10'"))[0].id);
      const ay = (tarih: string, kod: string) => ({ dosya: "dosya.xlsx", sayfalar: [{ ad: "Aralık", bicim: "AYLIK" }], sayfa: "Aralık", bicim: "AYLIK", uyarilar: [], kayitlar: [
        { ...kayit("S1", "Personel A", tarih, "09:00", "18:00"), kadroLokasyon: null, kadroLokasyonKod: kod }] });
      veri = ay("2026-12-01", "KT20");
      const u = await rpc(admin, "pdks:uygula", fA, await oku(admin), {});
      expect(u.durum, JSON.stringify(u.json)).toBe(200);
      expect(Number((await sql("SELECT lokasyon_id FROM personel WHERE id = $1", [personelA]))[0].lokasyon_id)).toBe(lokB);
      veri = ay("2026-12-02", "KT10");
      expect((await rpc(admin, "pdks:uygula", null, await oku(admin), {})).json.sonuc).toMatchObject({ yeni: 1, lokasyonDegisen: 1 });
      expect(Number((await sql("SELECT lokasyon_id FROM personel WHERE id = $1", [personelA]))[0].lokasyon_id)).toBe(lokA);
      for (const x of (await rpc(admin, "pdks:aktarimlar", fA)).json.sonuc.slice(0, 2)) expect((await rpc(admin, "pdks:aktarimSil", x.id)).durum).toBe(200);
      veri = eskiVeri;
    });

    it("EŞLEŞTİR: birden çok ad aynı lokasyona bağlanır, öncekiler silinmez", async () => {
      const eskiVeri = veri;
      const lok = Number((await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'DGR','Diğer') RETURNING id", [fA]))[0].id);
      const kaynak = Number((await sql("INSERT INTO lokasyon_kaynak (ad) VALUES ('Deneme Kaynak') RETURNING id"))[0].id);
      for (const ad of ["PİYASA", "ÇAĞRI MERKEZİ", "PİYASA"]) expect((await rpc(admin, "lokasyon:eslesmeHucreKaydet", kaynak, lok, ad, true)).durum).toBe(200);
      expect((await sql("SELECT harici_ad FROM lokasyon_eslesme WHERE kaynak_id = $1", [kaynak]))).toEqual([{ harici_ad: "PİYASA; ÇAĞRI MERKEZİ" }]);
      const gun = (t: string, ad: string) => ({ ...kayit("S1", "Personel A", t, "09:00", "18:00"), lokasyon: ad, lokasyonKod: null });
      veri = { dosya: "dosya.xlsx", sayfalar: [{ ad: "Kasım", bicim: "LISTE" }], sayfa: "Kasım", bicim: "LISTE", uyarilar: [], kayitlar: [gun("2026-12-01", "Piyasa"), gun("2026-12-02", "çağrı merkezi"), gun("2026-12-03", "BİLİNMEYEN")] };
      const y = (await oku(admin)).split("|")[0]!;
      const o = (await rpc(admin, "pdks:oku", y, "Kasım", { bicim: "LISTE", baslikSatiri: 1, eslesme: {}, lokasyonKaynakId: kaynak })).json.sonuc;
      expect((await rpc(admin, "pdks:onizle", null, o.anahtar)).json.sonuc.eslesmeyenLokasyonlar.map((x: any) => x.kod)).toEqual(["BİLİNMEYEN"]);
      veri = eskiVeri;
    });

    it("TEMİZLİK: dosya önce yanlışlıkla iki firmaya da tümüyle yazıldıysa, hepsi geri alınıp bir kez dağıtılınca herkes tek firmada kalır; elle düzeltme korunur", async () => {
      const eskiVeri = veri;
      const kayitlar = [["S1", "Personel A"], ["T2", "Personel B"], ["X7", "Personel Z"]].flatMap(([s, a]) => [1, 2].map((g) => kayit(s!, a!, `2026-08-0${g}`, "09:00", "18:00")));
      veri = { dosya: "dosya.xlsx", sayfalar: [{ ad: "Ağustos", bicim: "LISTE" }], sayfa: "Ağustos", bicim: "LISTE", uyarilar: [], kayitlar };
      const once = new Set((await sql("SELECT id FROM pdks_aktarim")).map((x) => Number(x.id)));
      const yaz = async (f: number | null) => {
        const a = await oku(admin), o = (await rpc(admin, "pdks:onizle", f, a)).json.sonuc;
        const u = await rpc(admin, "pdks:uygula", f, a, Object.fromEntries(o.kisiler.map((x: any) => [x.anahtar ?? x.sicil, x.personelId])));
        expect(u.durum, JSON.stringify(u.json)).toBe(200);
      };
      const durum = async () => (await sql("SELECT k.firma_id::int AS f, k.sicil, count(DISTINCT b.tarih)::int AS n FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id WHERE b.tarih BETWEEN '2026-08-01' AND '2026-08-31' GROUP BY 1,2 ORDER BY 1,2")).map((x) => `${x.f === fA ? "A" : "B"}:${x.sicil}:${x.n}`);
      await yaz(fB); await yaz(fA);
      expect(await durum()).toHaveLength(6); // herkes iki firmada
      const kisiA = Number((await sql("SELECT id FROM pdks_kisi WHERE firma_id = $1 AND sicil = 'S1'", [fA]))[0].id);
      expect((await rpc(admin, "puantaj:duzelt", fA, { kisiId: kisiA, tarih: "2026-08-02", giris: "10:00", cikis: "18:00", kod: null, kaynak: "TELEFON", bildiren: null, aciklama: "Deneme" })).json.hata ?? null).toBeNull();
      await yaz(null);
      expect(await durum()).toHaveLength(6); // yalnız dağıtmak eski yanlış kayıtları silmez
      for (const x of (await rpc(admin, "pdks:aktarimlar", null)).json.sonuc.filter((x: any) => !once.has(Number(x.id)))) expect((await rpc(admin, "pdks:aktarimSil", x.id)).durum).toBe(200);
      expect(await durum()).toEqual([]);
      await yaz(null);
      expect(await durum()).toEqual(["A:S1:2", "B:T2:2"]); // kartı olmayan yazılmaz
      const g = (await rpc(admin, "puantaj:ay", fA, 2026, 8)).json.sonuc.kisiler.find((x: any) => x.sicil === "S1").gunler[1];
      expect(g.giris).toBe("10:00");
      for (const x of (await rpc(admin, "pdks:aktarimlar", null)).json.sonuc.filter((x: any) => !once.has(Number(x.id)))) await rpc(admin, "pdks:aktarimSil", x.id);
      veri = eskiVeri;
    });

    it("yetki: yalnız erişilen firmaların kişileri bulunur, başka firmanın kartı seçilemez, geçmişi görünmez", async () => {
      const a = await oku(dar);
      const o = (await rpc(dar, "pdks:onizle", null, a)).json.sonuc;
      expect(new Set(o.kisiler.map((x: any) => x.firmaId))).toEqual(new Set([null, fB]));
      expect(o.kisiler.find((x: any) => x.sicil === "S1")).toMatchObject({ firmaId: null, personelId: null, neden: "YOK" });
      expect((await rpc(dar, "pdks:uygula", null, a, { "0|S1": Number(personelA) })).durum).toBe(422);
      expect((await rpc(dar, "pdks:aktarimlar", null)).json.sonuc.map((x: any) => Number(x.firma_id))).toEqual([fB]);
    });
  });
});
