import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { yedekIsleyici } from "../src/yedek-zamanlayici.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Eksik gün, Norm Kadro, kadro önerileri — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const cagrilar: Array<{ yontem: string; arg: any }> = [];
  const isci = { cagir: async (yontem: string, arg: any) => { cagrilar.push({ yontem, arg }); if (arg?.yol) await (await import("node:fs/promises")).writeFile(arg.yol, "x"); return { yol: arg?.yol }; }, durdur: () => undefined } as never;
  const sema = `t_kdr_${Date.now().toString(36)}`;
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

  const kisiId = async (sicil: string) => (await sql("SELECT id FROM pdks_kisi WHERE sicil = $1", [sicil]))[0].id;
  const aktarim = async () => (await sql("SELECT id FROM pdks_aktarim LIMIT 1"))[0].id;

  it("EKSİK GÜN: puantaj R = izin RAPOR → ESİT; onayla; izin eklenince ONAY_BAYAT; fark varken onay reddedilir; geri al; yetki/firma", async () => {
    const ak = await aktarim(), k1 = await kisiId("S1"), k2 = await kisiId("S2");
    await sql("INSERT INTO pdks_basim (kisi_id, tarih, kod, aktarim_id) VALUES ($1,'2026-11-02','R',$2)", [k1, ak]);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'RAPOR','2026-11-02','2026-11-02',1)", [pA]);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'ÜCRETSİZ','2026-11-09','2026-11-10',2)", [pB]);
    await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id) VALUES ($1,'2026-11-03','09:00','15:00',$2)", [k2, ak]);
    const o = (await rpc(admin, "eksikGun:ay", fA, 2026, 11)).json.sonuc;
    const a = o.satirlar.find((x: any) => x.personelId === pA), b = o.satirlar.find((x: any) => x.personelId === pB);
    expect(a).toMatchObject({ durum: "ESIT", puantaj: { RAPOR: 1 }, izin: { RAPOR: 1 } });
    expect(b).toMatchObject({ durum: "YALNIZ_IZIN", izin: { "ÜCRETSİZ": 2 }, fark: { "ÜCRETSİZ": 2 } });
    expect(o.puantajYok).toBe(false);
    expect((await rpc(admin, "eksikGun:onayla", fA, pB, 2026, 11, true, null)).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "eksikGun:onayla", fA, pA, 2026, 11, true, "belge işlendi")).durum).toBe(200);
    expect((await rpc(admin, "eksikGun:ay", fA, 2026, 11)).json.sonuc.satirlar.find((x: any) => x.personelId === pA)).toMatchObject({ durum: "ONAYLI", belgeIslendi: true, onay: { kullanici: "yonetici", not: "belge işlendi" } });
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'RAPOR','2026-11-20','2026-11-20',1)", [pA]);
    expect((await rpc(admin, "eksikGun:ay", fA, 2026, 11)).json.sonuc.satirlar.find((x: any) => x.personelId === pA).durum).toBe("ONAY_BAYAT");
    expect((await rpc(admin, "eksikGun:geriAl", pA, 2026, 11)).durum).toBe(200);
    expect((await sql("SELECT count(*)::int n FROM eksik_gun_onay"))[0].n).toBe(0);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='eksik_gun_onay' ORDER BY id")).map((r: any) => r.islem)).toEqual(["EKLE", "SİL"]);
    expect((await rpc(goruntuleyici, "eksikGun:onayla", fA, pA, 2026, 11, false, null)).durum).toBe(403);
    expect((await rpc(goruntuleyici, "eksikGun:ay", fB, 2026, 11)).json.hata).toBe("firma-izni-yok");
  });

  it("NORM KADRO: puantajdan yer; kart; elle atama + geri alma; kapsam dışı firma görünmez; kadro önerisi ONAY/RET", async () => {
    const l1 = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, norm_kadro) VALUES ($1,'M01','Mağaza Bir',2) RETURNING id", [fA]))[0].id;
    const l2 = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, norm_kadro) VALUES ($1,'M02','Mağaza İki',1) RETURNING id", [fA]))[0].id;
    const ak = await aktarim(), k1 = await kisiId("S1");
    for (const g of ["2026-10-01", "2026-10-02", "2026-10-03"]) await sql("UPDATE pdks_basim SET lokasyon_id = $1 WHERE kisi_id = $2 AND tarih = $3", [l1, k1, g]);
    await sql("UPDATE personel SET lokasyon_id = $1 WHERE id = $2", [l2, pA]);
    await sql("UPDATE personel SET lokasyon_id = $1 WHERE id = $2", [l2, pB]);
    const n = (await rpc(admin, "puantaj:normKadro", 2026, 10)).json.sonuc;
    const satir = (kod: string) => n.lokasyonlar.find((x: any) => x.kod === kod);
    expect(satir("M01").kisiler.map((x: any) => [x.personelId, x.kaynak])).toEqual([[pA, "PUANTAJ"]]);
    expect(satir("M02").kisiler.map((x: any) => [x.personelId, x.kaynak])).toEqual([[pB, "KART"]]);
    expect(n.toplamNorm).toBe(3); expect(n.toplamFiili).toBe(2);
    expect(satir("M01").kisiler[0].dagilim).toBe("M01 3 gün");
    // elle atama
    expect((await rpc(admin, "puantaj:normKadroAta", 2026, 10, [pB], l1)).json.sonuc).toBe(1);
    const n2 = (await rpc(admin, "puantaj:normKadro", 2026, 10)).json.sonuc;
    expect(n2.lokasyonlar.find((x: any) => x.kod === "M01").kisiler.map((x: any) => x.kaynak).sort()).toEqual(["ELLE", "PUANTAJ"]);
    expect((await rpc(admin, "puantaj:normKadroAta", 2026, 10, [pB], null)).json.sonuc).toBe(1);
    expect((await sql("SELECT count(*)::int n FROM norm_kadro_donem"))[0].n).toBe(0);
    // kapsam: firma B'nin personeli/lokasyonu A kullanıcısına görünmez, değiştirilemez
    const sb = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez B','2') RETURNING id", [fB]))[0].id;
    const pBF = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel C','X','2025-01-05',3303000) RETURNING id", [fB, sb]))[0].id;
    const gn = (await rpc(goruntuleyici, "puantaj:normKadro", 2026, 10)).json.sonuc;
    expect(JSON.stringify(gn)).not.toContain("Personel C");
    expect((await rpc(admin, "puantaj:normKadro", 2026, 10)).json.sonuc.kadrosuz.map((x: any) => x.personelId)).toContain(pBF);
    expect((await rpc(goruntuleyici, "puantaj:normKadroAta", 2026, 10, [pBF], null)).durum).toBe(403);   // yazma izni yok
    await sql("DELETE FROM pdks_basim WHERE tarih >= '2026-11-01'");   // öneri "puantajı içe aktarılmış SON ay" için bakar
    // KADRO ÖNERİSİ: pA 22 gün M01'de çalıştı, kartı M02
    for (let g = 4; g <= 25; g++) await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, lokasyon_id, aktarim_id) VALUES ($1,$2,'09:00','18:00',$3,$4)", [k1, `2026-10-${String(g).padStart(2, "0")}`, l1, ak]);
    const o = (await rpc(admin, "puantaj:kadroOnerileri")).json.sonuc;
    const kendi = o.find((x: any) => x.personelId === pA);
    expect(kendi).toMatchObject({ donem: "2026-10", mevcutLokasyonId: l2, onerilenLokasyonId: l1, calisilanGun: 25 });
    expect((await rpc(goruntuleyici, "puantaj:kadroKarar", [{ personelId: pA, donem: "2026-10", karar: "ONAY" }])).durum).toBe(403);
    const r = (await rpc(admin, "puantaj:kadroKarar", [{ personelId: pA, donem: "2026-10", karar: "ONAY" }])).json.sonuc;
    expect(r).toEqual({ onaylanan: 1, reddedilen: 0 });
    expect((await sql("SELECT lokasyon_id FROM personel WHERE id = $1", [pA]))[0].lokasyon_id).toBe(l1);
    expect((await sql("SELECT tur, kaynak FROM personel_gecmis WHERE personel_id = $1 AND tur='LOKASYON'", [pA]))).toEqual([{ tur: "LOKASYON", kaynak: "PUANTAJ" }]);
    expect((await rpc(admin, "puantaj:kadroOnerileri")).json.sonuc.find((x: any) => x.personelId === pA)).toBeUndefined();   // artık aynı yerde
    expect((await rpc(admin, "puantaj:kadroKarar", [{ personelId: pA, donem: "2026-10", karar: "RET" }])).json.sonuc).toEqual({ onaylanan: 0, reddedilen: 0 });   // bekleyen yok → yok sayılır
  });
});
