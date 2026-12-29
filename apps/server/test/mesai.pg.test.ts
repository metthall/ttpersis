import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Mesai Hesabı kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_msi_${Date.now().toString(36)}`;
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
    const ekle = async (ad: string, bicim: string) => (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, mesai_bicimi) VALUES ($1,$2,$3,'X','2025-01-05',3303000,$4,$5) RETURNING id`, [fA, sube, ad, ad === "Personel A" ? "10000000146" : "10000000278", bicim]))[0].id;
    pA = await ekle("Personel A", "ÜCRET"); pB = await ekle("Personel B", "İZİN");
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

  const satir = async (yetkili: string, p: number) => (await rpc(yetkili, "mesai:ay", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === p);

  it("mesai:ay: biten ay hesaplanır (artı/eksi saat, depo bakiyesi); tutar formülü", async () => {
    const r = await rpc(admin, "mesai:ay", fA, 2026, 10);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const a = await satir(admin, pA), b = await satir(admin, pB);
    expect(a.bicim).toBe("ÜCRET"); expect(a.mesaiDk).toBeGreaterThan(150); expect(a.bakiyeDk).toBe(60);
    expect(b.bicim).toBe("İZİN"); expect(b.mesaiDk).toBeLessThan(-200); expect(b.eksiDk).toBe(-b.mesaiDk);
    // tutar = net aylık / 225 × saat × 1,5 (yarım kuruş yukarı), yalnız ÜCRET biçimli kişide
    expect(a.netAylikKurus).toBe(3303000);
    expect(a.tutarKurus).toBe(Math.floor((3303000 * a.odenecekDk * 150 * 2 + 225 * 60 * 100) / (225 * 60 * 100 * 2)));
    expect(b.tutarKurus).toBe(0);
  });
  it("ay bitmeden hesap yok; olmayan ay boş döner", async () => {
    const r = (await rpc(admin, "mesai:ay", fA, 2099, 12)).json.sonuc;
    expect(r.bitti).toBe(false); expect(r.satirlar).toEqual([]);
  });
  it("YETKİ: mesai görme yetkisi olan ama ücreti göremeyen / firması olmayan kullanıcı reddedilir", async () => {
    const bs = await kullanici("msi.baska", "GORUNTULEYICI", [fB]);
    expect((await rpc(bs, "mesai:ay", fA, 2026, 10)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(goruntuleyici, "mesai:depoyaYaz", fA, 2026, 10)).durum).toBe(403);
    expect((await rpc(goruntuleyici, "mesai:mahsup", fA, pA, 2026, 10, 30)).durum).toBe(403);
  });
  it("DEPO: eksi saat depoya yazılır (yeniden çalıştırınca değişmez); mahsup sınırları; denetim", async () => {
    const d1 = (await rpc(admin, "mesai:depoyaYaz", fA, 2026, 10)).json.sonuc;
    expect(d1.yazilan).toBe(1);
    const b = await satir(admin, pB);
    expect(b.depoEksiDk).toBe(b.eksiDk); expect(b.bakiyeDk).toBe(b.eksiDk);
    expect((await rpc(admin, "mesai:depoyaYaz", fA, 2026, 10)).json.sonuc.yazilan).toBe(0);
    // mahsup: yalnız ÜCRET biçimli, bakiye ve artı saat içinde
    expect((await rpc(admin, "mesai:mahsup", fA, pB, 2026, 10, 30)).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "mesai:mahsup", fA, pA, 2026, 10, 100)).json.hata).toBe("gecersiz-girdi"); // depodaki 60 dk'dan büyük
    expect((await rpc(admin, "mesai:mahsup", fA, pA, 2026, 10, 30)).durum).toBe(200);
    expect((await satir(admin, pA)).mahsupDk).toBe(30);
    expect((await rpc(admin, "mesai:mahsup", fA, pA, 2026, 10, 0)).durum).toBe(200);
    expect((await satir(admin, pA)).mahsupDk).toBe(0);
    const d = (await sql("SELECT islem FROM denetim_izi WHERE tablo='mesai_depo' ORDER BY id")).map((x) => x.islem);
    expect(d).toEqual(["EKLE", "EKLE", "SİL"]);
  });
  it("KURALLAR: çarpanlar sınırlarla kaydedilir", async () => {
    expect((await rpc(admin, "mesai:kurallarKaydet", { fazlaSaatYuzde: 200, resmiTatilYuzde: 100 })).durum).toBe(200);
    expect((await rpc(admin, "mesai:ay", fA, 2026, 10)).json.sonuc.kurallar.fazlaSaatYuzde).toBe(200);
    expect((await rpc(admin, "mesai:kurallarKaydet", { fazlaSaatYuzde: 0, resmiTatilYuzde: 100 })).json.hata).toBe("gecersiz-girdi");
  });
});
