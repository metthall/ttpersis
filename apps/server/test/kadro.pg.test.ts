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
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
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
    expect((await rpc(admin, "eksikGun:ay", fA, 2026, 11)).json.sonuc.satirlar.find((x: any) => x.personelId === pA)).toMatchObject({ durum: "ONAYLI", belgeIslendi: true, onay: { kullanici: "admin", not: "belge işlendi" } });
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

  it("GELİŞMİŞ NORM KADRO: dönem/kalıcı hedef, görev açığı, FTE/uzun izin, destek matrisi, dengeleme, trend, yetki, talep, Excel ve rapor", async () => {
    const lM1 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M01'"))[0].id;
    const lM2 = (await sql("SELECT id FROM lokasyon WHERE kod = 'M02'"))[0].id;
    await sql("UPDATE lokasyon SET bolge = 'Marmara', il = 'İstanbul', m2 = 200 WHERE id IN ($1,$2)", [lM1, lM2]);
    const subeA = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [fA]))[0].id;
    const lB1 = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, norm_kadro) VALUES ($1,'MB1','Gizli B1',1) RETURNING id", [fB]))[0].id;

    // Görevler ve kısmi süreli / uzun izinli personel
    await sql("UPDATE personel SET gorev = 'Satış Danışmanı', sozlesme_turu = 'KISMİ SÜRELİ' WHERE id = $1", [pB]);
    const pC = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus, gorev, sozlesme_turu) VALUES ($1,$2,$3,'Uzun','İzinli','2025-01-05',3303000,'Satış Danışmanı','BELİRSİZ') RETURNING id", [fA, subeA, lM1]))[0].id;
    // Çakışan 2 rapor: 2026-10-01..2026-10-12 ve 2026-10-10..2026-10-20 → tekil 20 gün (>=15 => etkin FTE 0)
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'RAPOR','2026-10-01','2026-10-12',12)", [pC]);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'RAPOR','2026-10-10','2026-10-20',11)", [pC]);
    await sql("UPDATE personel SET gorev = 'Satış Danışmanı' WHERE id = $1", [pA]);

    // pA'ya M02'de 4 gün geçici destek basımı ekle
    const ak = await aktarim(), k1 = await kisiId("S1");
    for (const gun of ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29"]) {
      await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, lokasyon_id, aktarim_id) VALUES ($1,$2,'09:00','18:00',$3,$4)", [k1, gun, lM2, ak]);
    }

    // Bordro satırı (eski kilitli ay uyumu: isverenIssizlik ve isverenIstisna dahil toplanır -> 40000+6000+800-2000 = 44800)
    const bd = (await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, puantaj_no, durum) VALUES ($1,2026,10,1,'KİLİTLİ') RETURNING id", [subeA]))[0].id;
    await sql("INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus) VALUES ($1,$2,$3,$4,4000000,3300000,3000000,0,0)", [
      bd, pA, JSON.stringify({ puantaj: { fm1Saat: "6.5", fm2Saat: "1.5" } }),
      JSON.stringify({ brutToplam: "40000.00", isverenSgk: "6000.00", isverenIssizlik: "800.00", isverenIstisna: "2000.00", toplamMaliyet: "50000.00" }),
    ]);

    // Dönemlik hedef (M01 = 2) + Görev hedefleri (M01: 1 Mağaza Müdürü, 1 Satış Danışmanı → fiili=2 ama müdür=0 => gizli açık)
    expect((await rpc(admin, "norm:hedefKaydet", { lokasyonId: lM1, yil: 2026, ay: 10, norm: 2, kalici: false, notMetni: "Sonbahar" })).durum).toBe(200);
    expect((await rpc(admin, "norm:gorevKaydet", { lokasyonId: lM1, yil: 2026, ay: 10, kalici: true, gorevAd: "Mağaza Müdürü", norm: 1 })).durum).toBe(200);
    expect((await rpc(admin, "norm:gorevKaydet", { lokasyonId: lM1, yil: 2026, ay: 10, kalici: true, gorevAd: "Satış Danışmanı", norm: 1 })).durum).toBe(200);

    // lokasyon.yaz olmadan kalıcı norm & kalıcı görev güncellemesi reddedilir (puantaj.yaz + lokasyon.oku sahibi kullanıcıyla!)
    const kYaz = await kullanici("pnt.normyaz", "HAZIR_BORDRO_GIRISI", [fA]);
    const kaliciRed = await rpc(kYaz, "norm:hedefKaydet", { lokasyonId: lM1, yil: 2026, ay: 10, norm: 5, kalici: true });
    expect(kaliciRed.durum).toBe(403);
    expect(kaliciRed.json.hata).toBe("izin-yok");
    const kaliciGorevRed = await rpc(kYaz, "norm:gorevKaydet", { lokasyonId: lM1, yil: 2026, ay: 10, kalici: true, gorevAd: "Kasiyer", norm: 1 });
    expect(kaliciGorevRed.durum).toBe(403);
    expect(kaliciGorevRed.json.hata).toBe("izin-yok");
    // Ayrıca firma B lokasyonuna admin dışı kullanıcı erişemez
    expect((await rpc(kYaz, "norm:hedefKaydet", { lokasyonId: lB1, yil: 2026, ay: 10, norm: 3, kalici: false })).durum).toBe(403);

    // Detay sorgu kontrolleri (admin)
    const d = (await rpc(admin, "puantaj:normKadro", 2026, 10)).json.sonuc;
    const m1 = d.lokasyonlar.find((x: any) => x.kod === "M01");
    expect(m1).toMatchObject({ norm: 2, hedefKaynak: "DONEM", hedefNot: "Sonbahar", fiili: 2, fark: 0, gizliAcik: true, uzunIzinliSayisi: 1, fmSaat: 8 });
    expect(m1.etkinFiili).toBe(1); // pA = 1, pC uzun izinli = 0
    expect(m1.kisiler.find((x: any) => x.personelId === pC).izinGun).toBe(20);
    expect(m1.maliyetKurus).toBe(4480000);
    expect(d.destekHareketleri.some((h: any) => h.kaynakKod === "M01" && h.hedefKod === "M02" && h.toplamGun === 4)).toBe(true);
    const m2 = d.lokasyonlar.find((x: any) => x.kod === "M02");
    expect(m2.toplamFte).toBe(0.5); // pB kısmi süreli

    // Ücret/bordro izni olmayan kullanıcıda maliyet alanları null döner (KVKK)
    const sadeTok = await kullanici("sade.norm", "HAZIR_YALNIZ_GORUNTULE_GIZLI", [fA]);
    const sd = (await rpc(sadeTok, "puantaj:normKadro", 2026, 10)).json.sonuc;
    expect(sd.ucretGorunur).toBe(false);
    expect(sd.toplamMaliyetKurus).toBeNull();
    expect(sd.lokasyonlar.find((x: any) => x.kod === "M01").maliyetKurus).toBeNull();

    // Dönem kopyalama (aynı dönem 422; 2026-10 -> 2026-11)
    expect((await rpc(admin, "norm:donemKopyala", { kaynakYil: 2026, kaynakAy: 10, hedefYil: 2026, hedefAy: 10 })).durum).toBe(422);
    const kp = (await rpc(admin, "norm:donemKopyala", { kaynakYil: 2026, kaynakAy: 10, hedefYil: 2026, hedefAy: 11, uzerineYaz: true, gorevleriKopyala: true })).json.sonuc;
    expect(kp.kopyalananLokasyon).toBeGreaterThanOrEqual(2);
    expect(kp.kopyalananGorev).toBeGreaterThanOrEqual(2);
    expect((await sql("SELECT norm FROM norm_kadro_hedef WHERE lokasyon_id = $1 AND yil = 2026 AND ay = 11", [lM1]))[0].norm).toBe(2);

    // Trend (6 ay + yıl geçişi + geçersiz sınır) — sade kullanıcıda maliyet null
    expect((await rpc(admin, "norm:trend", { bitisYil: 2026, bitisAy: 10, aySayisi: 2 })).durum).toBe(422);
    const trAdmin = (await rpc(admin, "norm:trend", { bitisYil: 2026, bitisAy: 10, aySayisi: 6 })).json.sonuc;
    expect(trAdmin.noktalar).toHaveLength(6);
    expect(trAdmin.noktalar[5]).toMatchObject({ donem: "2026-10", fmSaat: 8, maliyetKurus: 4480000 });
    const trSade = (await rpc(sadeTok, "norm:trend", { bitisYil: 2026, bitisAy: 10, aySayisi: 6 })).json.sonuc;
    expect(trSade.ucretGorunur).toBe(false);
    expect(trSade.noktalar.every((x: any) => x.maliyetKurus === null)).toBe(true);

    // Talep CRUD + firma izolasyonu
    const tId = (await rpc(admin, "norm:talepKaydet", { lokasyonId: lM1, gorevAd: "Mağaza Müdürü", adet: 1, oncelik: "ACİL", durum: "TALEP", aciklama: "Gizli açık" })).json.sonuc.id;
    expect(tId).toBeGreaterThan(0);
    expect((await rpc(admin, "norm:talepListe")).json.sonuc.some((x: any) => x.id === tId)).toBe(true);
    const tB = (await rpc(admin, "norm:talepKaydet", { lokasyonId: lB1, gorevAd: "Satış Danışmanı", adet: 2, oncelik: "NORMAL", durum: "İLANDA" })).json.sonuc.id;
    expect((await rpc(sadeTok, "norm:talepListe")).json.sonuc.some((x: any) => x.id === tB)).toBe(false);
    expect((await rpc(admin, "norm:talepKaydet", { id: tId, lokasyonId: lM1, gorevAd: "Mağaza Müdürü", adet: 1, oncelik: "ACİL", durum: "İLANDA" })).durum).toBe(200);
    expect((await rpc(admin, "norm:talepSil", tId)).durum).toBe(200);
    expect((await rpc(admin, "norm:talepSil", tB)).durum).toBe(200);

    // Karar geçmişi
    const kg = (await rpc(admin, "norm:kararGecmisi", 50)).json.sonuc;
    expect(kg.some((x: any) => x.personelId === pA && x.tur === "ROTASYON")).toBe(true);

    // Excel şablon + yükle + önizle + uygula (kYaz ile: MB1 adı sızmaz, çift satır 21000 vermez, idempotent)
    const sablon = (await rpc(admin, "norm:excelSablon", 2026, 10)).json.sonuc;
    expect(sablon.dosyaAdi).toContain(".xlsx");
    expect(sablon.veri.length).toBeGreaterThan(100);

    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Lokasyon Norm");
    ws.addRow(["Lokasyon Kodu", "Yeni Norm", "Not"]);
    ws.addRow(["M01", 5, "Excel testi"]);
    ws.addRow(["M01", 9, "Yinelenen satır"]);
    ws.addRow(["MB1", 9, "Yetkisiz olmalı"]);
    const wsG = wb.addWorksheet("Görev Norm");
    wsG.addRow(["Lokasyon Kodu", "Görev Adı", "Yeni Norm"]);
    wsG.addRow(["M01", "Kasiyer", 2]);
    wsG.addRow(["M01", "KASİYER", 4]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const yuk = await fetch(`${taban}/api/yukle?amac=norm-kadro&ad=norm.xlsx`, {
      method: "POST",
      headers: { authorization: `Bearer ${kYaz}`, "content-type": "application/octet-stream", "content-length": String(buf.length) },
      body: buf,
    });
    expect(yuk.status).toBe(201);
    const yJson = await yuk.json();
    const oniz = (await rpc(kYaz, "norm:excelOnizle", `yukleme:${yJson.id}`, 2026, 10, false)).json.sonuc;
    expect(JSON.stringify(oniz)).not.toContain("Gizli B1");
    expect(oniz.ozet).toMatchObject({ yeni: 1, guncellenecek: 1, hatali: 3 });
    const uyg = (await rpc(kYaz, "norm:excelUygula", `yukleme:${yJson.id}`, 2026, 10, false)).json.sonuc;
    expect(uyg).toMatchObject({ uygulananLokasyon: 1, uygulananGorev: 1, hatali: 3 });
    expect((await sql("SELECT norm FROM norm_kadro_hedef WHERE lokasyon_id = $1 AND yil = 2026 AND ay = 10", [lM1]))[0].norm).toBe(5);
    expect((await sql("SELECT norm_kadro FROM lokasyon WHERE id = $1", [lB1]))[0].norm_kadro).toBe(1);
    const onizTekrar = (await rpc(kYaz, "norm:excelOnizle", `yukleme:${yJson.id}`, 2026, 10, false)).json.sonuc;
    expect(onizTekrar.ozet).toMatchObject({ yeni: 0, guncellenecek: 0, ayni: 2, hatali: 3 });

    // Rapor çıktı (xlsx + pdf) — sade kullanıcıda maliyet sütunu yok; sahte isci çağrısı doğrulanır
    const rx = (await rpc(admin, "norm:raporCikti", { yil: 2026, ay: 10, bicim: "xlsx" })).json.sonuc;
    expect(rx.dosyaAdi).toBe("norm-kadro-2026-10.xlsx");
    const rp = (await rpc(sadeTok, "norm:raporCikti", { yil: 2026, ay: 10, bicim: "pdf", bolge: "Marmara" })).json.sonuc;
    expect(rp.dosyaAdi).toBe("norm-kadro-2026-10.pdf");
    const sonCagri = cagrilar[cagrilar.length - 1]!;
    expect(sonCagri.yontem).toBe("cikti.pdf");
    expect(JSON.stringify(sonCagri.arg.belge)).not.toContain("Maliyet (TL)");

    // Görev silme
    const ghId = (await sql("SELECT id FROM norm_kadro_gorev_hedef WHERE lokasyon_id = $1 LIMIT 1", [lM1]))[0].id;
    expect((await rpc(admin, "norm:gorevSil", ghId)).durum).toBe(200);
  });
});
