import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { yedekIsleyici } from "../src/yedek-zamanlayici.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Mesai Excel + bordroya onay — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const kaynak = { dosya: "uydurma.xlsx", sayfalar: ["Sayfa1"], sayfa: "Sayfa1", baslikSatiri: 1, basliklar: ["Sicil No", "Fazla Mesai Saati", "Resmi Tatil"],
    satirlar: [{ no: 2, h: ["S1", 10, 2] }, { no: 3, h: ["YOK", 1, 0] }] };
  const isci = { cagir: async () => kaynak, durdur: () => undefined } as never;
  const sema = `t_mxl_${Date.now().toString(36)}`;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    const ekle = async (ad: string, bicim: string) => (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, mesai_bicimi) VALUES ($1,$2,$3,'X','2025-01-05',3303000,$4,$5) RETURNING id`, [fA, sube, ad, ad === "Personel A" ? "10000000146" : "10000000278", bicim]))[0].id;
    pA = await ekle("Personel A", "ÜCRET"); pB = await ekle("Personel B", "İZİN");
    await sql("UPDATE personel SET sicil_no = 'S1' WHERE id = $1", [pA]);
    const ak = (await sql("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'uydurma.xlsx','Ekim','AYLIK','t','2026-10-01','2026-10-31',2,0,0) RETURNING id", [fA]))[0].id;
    for (const [sicil, p, gunler] of [["S1", pA, [["2026-10-01", "09:00", "19:00"], ["2026-10-02", "09:00", "19:00"], ["2026-10-03", "09:00", "19:00"]]], ["S2", pB, [["2026-10-01", "09:00", "15:00"], ["2026-10-02", "09:00", "15:00"]]]] as const) {
      const kid = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES ($1,$2,$2,$3) RETURNING id", [fA, sicil, p]))[0].id;
      for (const [t, g, c] of gunler) await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id) VALUES ($1,$2,$3,$4,$5)", [kid, t, g, c, ak]);
    }
    await sql("INSERT INTO mesai_depo (personel_id, yil, ay, tur, dk, kullanici) VALUES ($1,2026,9,'EKSİ',60,'t')", [pA]);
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

  async function yukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=excel&ad=mesai.xlsx&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  const kilitAl = async (b: string) => expect((await http("POST", "/api/kilit", b, { firmaId: fA, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
  const satir = async (p: number) => (await rpc(admin, "mesai:ay", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === p);

  it("EXCEL: oku → öneri eşleşmesi → önizle (kart eşleşmeyen satır HATA) → kaydet; mesai:ay kaynak EXCEL olur; silinince PDKS'e döner", async () => {
    expect((await rpc(admin, "mesai:excelOku", "C:\\x.xlsx")).json.hata).toBe("gecersiz-girdi");
    const yol = await yukle();
    const o = (await rpc(admin, "mesai:excelOku", yol)).json.sonuc;
    expect(o.oneri).toEqual({ sicil: 0, fazlaSaat: 1, tatilSaat: 2 });
    const on = (await rpc(admin, "mesai:excelOnizle", fA, 2026, 10, o.anahtar, o.oneri)).json.sonuc;
    expect(on).toMatchObject({ gecerli: 1, hatali: 1 });
    const g = on.satirlar.find((x: any) => x.durum !== "HATA");
    expect(g).toMatchObject({ personelId: pA, fazlaDk: 600, tatilDk: 120, durum: "YENİ" });
    const net = 3303000, tut = (dk: number, y: number) => Math.floor((net * dk * y * 2 + 225 * 60 * 100) / (225 * 60 * 100 * 2));
    expect(g.hesapTutarKurus).toBe(tut(600, 150) + tut(120, 100));
    expect((await rpc(admin, "mesai:excelKaydet", fA, 2026, 10, o.anahtar, o.oneri)).json.sonuc).toEqual({ yazilan: 1, atlanan: 1 });
    const a = await satir(pA);
    expect(a.kaynak).toBe("EXCEL"); expect(a.odenecekDk).toBe(600); expect(a.tatilDk).toBe(120); expect(a.tutarKurus).toBe(g.hesapTutarKurus);
    expect((await rpc(admin, "mesai:excelKaydet", fA, 2026, 10, o.anahtar, o.oneri)).json.sonuc.yazilan).toBe(1); // tekrar: güncelle
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='mesai_excel' ORDER BY id")).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    expect((await rpc(admin, "mesai:excelSil", fA, 2026, 10)).json.sonuc).toBe(1);
    expect((await satir(pA)).kaynak).toBe("PDKS");
    expect((await rpc(admin, "mesai:excelKaydet", fA, 2026, 10, "yok|x|1", o.oneri)).json.hata).toBe("dosya-yeniden-okunmali");
    expect((await rpc(admin, "mesai:excelKaydet", fA, 2099, 12, o.anahtar, o.oneri)).json.hata).toBe("ay-bitmedi");
  });

  it("ONAYLA: kilit şart; bordroya FAZLA MESAİ yazılır, onay kaydı + denetim; geri alınca kalem kalkar", async () => {
    const yol = await yukle();
    const o = (await rpc(admin, "mesai:excelOku", yol)).json.sonuc;
    await rpc(admin, "mesai:excelKaydet", fA, 2026, 10, o.anahtar, o.oneri);
    const a = await satir(pA);
    expect((await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA])).json.hata).toBe("donem-kilidi-yok");
    await kilitAl(admin);
    const r = await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA]);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc).toMatchObject({ onaylanan: 1, toplamKurus: a.tutarKurus });
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    expect(b.puantaj.odemeler["FAZLA MESAİ"]).toBe(a.tutarKurus);
    const s = await satir(pA);
    expect(s.bordroTutarKurus).toBe(a.tutarKurus); expect(s.onay).toMatchObject({ tutarKurus: a.tutarKurus, kaynak: "EXCEL", degisti: false });
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='mesai_onay' ORDER BY id")).map((x: any) => x.islem)).toEqual(["EKLE"]);
    // geri al
    expect((await rpc(admin, "mesai:onayGeriAl", fA, 2026, 10, [pA])).json.sonuc).toEqual({ geriAlinan: 1 });
    const b2 = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    expect(b2.puantaj.odemeler["FAZLA MESAİ"]).toBeUndefined();
    expect((await satir(pA)).onay).toBeNull();
  });

  it("ONAYLA öncesi YEDEK: ayarlıysa işlemden önce alınır; alınamazsa işlem yapılmaz (503), başka yedek sürüyorsa 409; ayarlı değilse uyarıyla devam", async () => {
    const eskiK = process.env.TT_BACKUP_DIR, eskiP = process.env.TT_BACKUP_PASSWORD, eskiC = yedekIsleyici.calistir;
    let cagri = 0; let kod = 0;
    yedekIsleyici.calistir = async () => { cagri++; return kod; };
    const onayliMi = async () => Number((await sql("SELECT count(*)::int n FROM mesai_onay"))[0].n);
    try {
      expect((await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA])).json.sonuc.yedek).toMatch(/ayarlı olmadığı/);   // ayarsız: devam, uyarı
      await rpc(admin, "mesai:onayGeriAl", fA, 2026, 10, [pA]);
      expect(cagri).toBe(0);
      process.env.TT_BACKUP_DIR = "C:/sahte-yedek"; process.env.TT_BACKUP_PASSWORD = "sadece-test-parolasi-123";
      kod = 1;
      const r1 = await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA]);
      expect(r1.durum).toBe(503); expect(r1.json.hata).toBe("yedek-alinamadi");
      expect(await onayliMi()).toBe(0);                                                      // yedek yoksa bordro/onay yazılmadı
      kod = 4;
      const r2 = await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA]);
      expect(r2.durum).toBe(409); expect(r2.json.hata).toBe("yedek-suruyor");
      expect(await onayliMi()).toBe(0);
      kod = 0; const once = cagri;
      const r3 = await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA]);
      expect(r3.durum, JSON.stringify(r3.json)).toBe(200);
      expect(r3.json.sonuc.yedek).toBe("İşlem öncesi yedek alındı"); expect(cagri).toBe(once + 1);
      expect(await onayliMi()).toBe(1);
      await rpc(admin, "mesai:onayGeriAl", fA, 2026, 10, [pA]);
    } finally {
      yedekIsleyici.calistir = eskiC;
      if (eskiK === undefined) delete process.env.TT_BACKUP_DIR; else process.env.TT_BACKUP_DIR = eskiK;
      if (eskiP === undefined) delete process.env.TT_BACKUP_PASSWORD; else process.env.TT_BACKUP_PASSWORD = eskiP;
    }
  });

  it("YETKİ ve KİLİTLİ AY: görüntüleyici işleyemez/onaylayamaz; başka firma reddedilir; kilitli bordroda onay reddedilir", async () => {
    expect((await rpc(goruntuleyici, "mesai:excelOku", "yukleme:1")).durum).toBe(403);
    expect((await rpc(goruntuleyici, "mesai:onayla", fA, 2026, 10, [pA])).durum).toBe(403);
    const bs = await kullanici("mxl.baska", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(bs, "mesai:onayla", fA, 2026, 10, [pA])).json.hata).toBe("firma-izni-yok");
    expect((await rpc(bs, "mesai:excelSil", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(admin, "bordro:kilitle", fA, 2026, 10)).durum).toBe(200);
    expect((await rpc(admin, "mesai:onayla", fA, 2026, 10, [pA])).json.hata).toBe("ay-kilitli");
    expect((await rpc(admin, "mesai:excelSil", fA, 2026, 10)).json.hata).toBe("ay-kilitli");
  });
});
