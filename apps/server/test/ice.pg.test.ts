import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { yedekIsleyici } from "../src/yedek-zamanlayici.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Excel içe aktarma (ice:*) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  let kaynak: any = null;
  const isci = { cagir: async () => kaynak, durdur: () => undefined } as never;
  const sema = `t_ice_${Date.now().toString(36)}`;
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
    const r = await fetch(`${taban}/api/yukle?amac=excel&ad=ice.xlsx&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  const oku = async (b: string, k: unknown) => { kaynak = k; return (await rpc(b, "ice:oku", await yukle())).json.sonuc; };
  async function yukleFirmasiz(bearer: string) {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    return fetch(`${taban}/api/yukle?amac=excel&ad=ice.xlsx`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: icerik });
  }
  const kilitAl = async (b: string, ay: number) => expect((await http("POST", "/api/kilit", b, { firmaId: fA, yil: 2026, ay })).durum).toBeLessThan(300);
  const k = (basliklar: string[], satirlar: unknown[][]) => ({ dosya: "uydurma.xlsx", sayfalar: ["S"], sayfa: "S", baslikSatiri: 1, basliklar, satirlar: satirlar.map((h, i) => ({ no: i + 2, h })) });

  it("İZİN: denetle yazmaz; uygula kilitsiz 423; kilitle → yazılır, denetim izi; ikinci uygulama AYNI (çoğaltmaz); çakışan satır HATA; olmayan TC HATA", async () => {
    const o = await oku(admin, k(["TC", "Tür", "Başlangıç", "Bitiş"], [
      ["10000000146", "YILLIK", "2026-10-05", "2026-10-07"],
      ["10000000146", "YILLIK", "2026-10-06", "2026-10-08"],
      ["99999999999", "YILLIK", "2026-10-05", "2026-10-07"],
    ]));
    const secim = { tur: "izin", guncelle: false, eslesme: { tc: { sutun: 0 }, tur: { sutun: 1 }, baslangic: { sutun: 2 }, bitis: { sutun: 3 } } };
    const d = (await rpc(admin, "ice:denetle", fA, o.anahtar, secim)).json.sonuc;
    expect(d.satirlar.map((x: any) => x.durum)).toEqual(["YENİ", "HATA", "HATA"]);
    expect((await sql("SELECT count(*)::int n FROM personel_izni"))[0].n).toBe(0);
    expect((await rpc(admin, "ice:uygula", fA, o.anahtar, secim, [2])).json.hata).toBe("donem-kilidi-yok");
    await kilitAl(admin, 10);
    const u = await rpc(admin, "ice:uygula", fA, o.anahtar, secim, [2, 3, 4]);
    expect(u.durum, JSON.stringify(u.json)).toBe(200);
    expect(u.json.sonuc).toMatchObject({ eklenen: 1, atlanan: 2 });
    expect((await sql("SELECT count(*)::int n FROM personel_izni WHERE personel_id=$1", [pA]))[0].n).toBe(1);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo IN ('personel_izni','firma') AND yeni::text LIKE '%izin%' ORDER BY id")).length).toBeGreaterThanOrEqual(1);
    const d2 = (await rpc(admin, "ice:denetle", fA, o.anahtar, secim)).json.sonuc;
    expect(d2.satirlar[0].durum).toBe("AYNI");
  });

  it("İZİN kullanım tipi ÖDEME: tarih istemez, kilitli aya ve kilide takılmaz, bakiyeden düşer; işbaşı yazılır ya da önerilir; tekrar aktarım çoğaltmaz", async () => {
    const basliklar = ["TC", "İzin türü", "İzin Kullanım Tipi", "Ödeme ayı", "Başlangıç tarihi", "Bitiş tarihi", "İşbaşı tarihi", "Gün sayısı"];
    const o = await oku(admin, k(basliklar, [
      ["10000000146", "Yıllık izin", "Ödeme", "09.2026", null, null, null, 4],
      ["10000000146", "Yıllık izin", "Ödeme", null, null, null, null, 4],
      ["10000000146", "Yıllık izin", "Ödeme", "08.2026", null, null, null, null],
      ["10000000146", "Rapor", "Ödeme", "08.2026", null, null, null, 2],
      ["10000000146", "Yıllık izin", "İzin", null, "2026-10-19", "2026-10-21", "2026-10-23", 3],
      ["10000000146", "Mazeret izni", null, null, "2026-10-24", "2026-10-24", null, 1],
      ["10000000146", "Yıllık izin", null, null, null, null, null, 3],
    ]));
    const { otomatikEslestir } = await import("@bordro/db/ice-alanlar");
    const eslesme = otomatikEslestir("izin", basliklar);
    expect(Object.keys(eslesme).sort()).toEqual(["baslangic", "bitis", "gun", "isbasi", "kullanim", "odeme_donemi", "tc", "tur"]);
    const secim = { tur: "izin", guncelle: false, eslesme };
    const d = (await rpc(admin, "ice:denetle", fA, o.anahtar, secim)).json.sonuc;
    expect(d.satirlar.map((x: any) => x.durum), JSON.stringify(d.satirlar)).toEqual(["YENİ", "HATA", "HATA", "HATA", "YENİ", "YENİ", "HATA"]);
    const bakiye = async () => (await rpc(admin, "izin:yillik", fA, "2026-12-31", pA)).json.sonuc[0];
    const once = await bakiye();
    await sql("DELETE FROM donem_kilidi");
    const u1 = await rpc(admin, "ice:uygula", fA, o.anahtar, secim, [2]);   // ödeme bordro ayına dokunmaz: kilit gerekmez
    expect(u1.json.sonuc, JSON.stringify(u1.json)).toMatchObject({ eklenen: 1 });
    const sonra = await bakiye();
    expect([sonra.kalan - once.kalan, sonra.odenen]).toEqual([-4, 4]);
    await kilitAl(admin, 10);
    expect((await rpc(admin, "ice:uygula", fA, o.anahtar, secim, [6, 7])).json.sonuc).toMatchObject({ eklenen: 2 });
    expect(await sql("SELECT kullanim, odeme_donemi, to_char(baslangic,'YYYY-MM-DD') b, to_char(isbasi,'YYYY-MM-DD') i FROM personel_izni WHERE personel_id=$1 AND (kullanim='ÖDEME' OR baslangic >= '2026-10-19') ORDER BY id", [pA]))
      .toEqual([{ kullanim: "ÖDEME", odeme_donemi: "2026-09", b: null, i: null }, { kullanim: "İZİN", odeme_donemi: null, b: "2026-10-19", i: "2026-10-23" }, { kullanim: "İZİN", odeme_donemi: null, b: "2026-10-24", i: "2026-10-26" }]);
    expect((await rpc(admin, "ice:denetle", fA, o.anahtar, secim)).json.sonuc.satirlar[0].durum).toBe("AYNI");
    await sql("DELETE FROM personel_izni WHERE personel_id=$1 AND (kullanim='ÖDEME' OR baslangic >= '2026-10-19')", [pA]);
  });

  it("AVANS + PUANTAJ: yazılır, bordroda görünür; aynı dosya ikinci kez çoğaltmaz; yetkisiz rol/firma reddedilir; boş eşleştirme genel hata", async () => {
    const oa = await oku(admin, k(["TC", "Tarih", "Tutar"], [["10000000146", "2026-10-10", "1.000,00"]]));
    const sa = { tur: "avans", guncelle: false, eslesme: { tc: { sutun: 0 }, tarih: { sutun: 1 }, tutar: { sutun: 2 } } };
    const r = await rpc(admin, "ice:uygula", fA, oa.anahtar, sa, [2]);
    expect(r.json.sonuc, JSON.stringify(r.json)).toMatchObject({ eklenen: 1 });
    expect((await sql("SELECT tutar_kurus::int t, kesinti_donemi FROM avans WHERE personel_id=$1", [pA]))[0]).toEqual({ t: 100000, kesinti_donemi: "2026-10" });
    expect((await rpc(admin, "ice:uygula", fA, oa.anahtar, sa, [2])).json.sonuc).toMatchObject({ eklenen: 0, atlanan: 1 });
    const op = await oku(admin, k(["TC", "Ay", "Gün"], [["10000000146", "10.2026", 25]]));
    const sp = { tur: "puantaj", guncelle: false, eslesme: { tc: { sutun: 0 }, donem: { sutun: 1 }, prim_gunu: { sutun: 2 } } };
    const d = (await rpc(admin, "ice:denetle", fA, op.anahtar, sp)).json.sonuc;
    expect(d.satirlar[0], JSON.stringify(d)).toMatchObject({ durum: "GÜNCELLE" });
    const up = await rpc(admin, "ice:uygula", fA, op.anahtar, sp, [2]);
    expect(up.json.sonuc, JSON.stringify(up.json)).toMatchObject({ guncellenen: 1 });
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 10)).json.sonuc.satirlar.find((x: any) => x.personelId === pA);
    expect(b.puantaj.primGunu).toBe(25); expect(b.puantaj.primGunuElle).toBe(true);
    expect((await rpc(admin, "ice:denetle", fA, op.anahtar, sp)).json.sonuc.satirlar[0].durum).toBe("AYNI");
    // yetki: görüntüleyici yazamaz; firma dışı; desteklenmeyen tür
    expect((await rpc(goruntuleyici, "ice:uygula", fA, oa.anahtar, sa, [2])).durum).toBe(403);
    expect((await rpc(goruntuleyici, "ice:denetle", fB, oa.anahtar, sa)).json.hata).toBe("firma-izni-yok");
    const bos = { tur: "personel", guncelle: false, eslesme: {} };   // eşleştirme yok → önizleme genel hata verir (yazmaz)
    const bd = await rpc(admin, "ice:denetle", fA, oa.anahtar, bos);
    expect(bd.durum).toBe(200);
    expect(bd.json.sonuc.genelHatalar.length).toBeGreaterThan(0);
    expect((await rpc(admin, "ice:denetle", fA, "yok|x|1", sa)).json.hata).toBe("dosya-yeniden-okunmali");
  });

  it("TÜM FİRMALAR: firma seçili değilken Excel yüklenir; yükleme izni gerekir, firma erişimi ice kanallarında denetlenir", async () => {
    const r = await yukleFirmasiz(admin);
    expect(r.status).toBe(201);
    expect((await yukleFirmasiz("gecersiz-belirtec")).status).toBe(401);
    const gk = await yukleFirmasiz(goruntuleyici);   // görüntüleyicinin personel.yaz izni yok
    expect(gk.status).toBe(403);
  });

  it("TÜM FİRMALAR: satırın firması TC/şube/Firma sütunundan çözülür; belirsiz satır elle seçilince yazılır; erişimsiz firma aday olmaz", async () => {
    const subeB = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','B Merkez') RETURNING id", [fB]))[0].id;
    const pBF = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel C','X','2025-01-05',3303000,'10000000214') RETURNING id", [fB, subeB]))[0].id;
    const o = await oku(admin, k(["TC", "Tarih", "Tutar"], [["10000000146", "2026-10-12", "500"], ["10000000214", "2026-10-12", "700"], ["99999999999", "2026-10-12", "100"]]));
    const sa = { tur: "avans", guncelle: false, eslesme: { tc: { sutun: 0 }, tarih: { sutun: 1 }, tutar: { sutun: 2 } } };
    const d = (await rpc(admin, "ice:denetle", null, o.anahtar, sa)).json.sonuc;
    expect(d.satirlar.map((x: any) => [x.durum, x.firma]), JSON.stringify(d)).toEqual([["YENİ", "PA"], ["YENİ", "PB"], ["HATA", undefined]]);
    expect(d.satirlar[2].firmaAdaylari.map((f: any) => f.kod)).toEqual(["PA", "PB"]);
    await sql("DELETE FROM donem_kilidi");
    const kilitsiz = (await rpc(admin, "ice:uygula", null, o.anahtar, sa, [2, 3])).json;
    expect(kilitsiz.hata).toBe("donem-kilidi-yok");
    expect(kilitsiz.kilitler).toEqual([fA, fB].sort((x, y) => x - y).map((f) => ({ firmaId: f, yil: 2026, ay: 10 })));
    for (const f of [fA, fB]) expect((await http("POST", "/api/kilit", admin, { firmaId: f, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
    const u = await rpc(admin, "ice:uygula", null, o.anahtar, sa, [2, 3]);
    expect(u.json.sonuc, JSON.stringify(u.json)).toMatchObject({ eklenen: 2 });
    expect((await sql("SELECT tutar_kurus::int t FROM avans WHERE personel_id=$1 AND tarih='2026-10-12'", [pBF]))[0].t).toBe(70000);
    // kısıtlı kullanıcı yalnız kendi firmasını görür: PB personeli ona "firma belirsiz" olur
    const dk = (await rpc(goruntuleyici, "ice:denetle", null, o.anahtar, sa)).json;
    expect(dk.sonuc?.satirlar?.[1]?.durum ?? dk.hata).not.toBe("YENİ");
    await sql("DELETE FROM avans WHERE personel_id = ANY($1)", [[pA, pBF]]);
  });

  it("İCRA + ŞUBE + LOKASYON: yazılır, denetim izi; ikinci uygulama çoğaltmaz; güncelle seçeneği; yetkisiz rol reddedilir", async () => {
    // SGK işyeri (şube)
    const os = await oku(admin, k(["Kod", "Ad", "Oran"], [["02", "Depo Şubesi", "%5"], ["01", "Merkez Yeni Ad", "%2"]]));
    const ss = { tur: "sube", guncelle: false, eslesme: { kod: { sutun: 0 }, ad: { sutun: 1 }, isveren_istisna_orani: { sutun: 2 } } };
    const ds = (await rpc(admin, "ice:denetle", fA, os.anahtar, ss)).json.sonuc;
    expect(ds.satirlar.map((x: any) => x.durum), JSON.stringify(ds)).toEqual(["YENİ", "AYNI"]);
    expect((await rpc(goruntuleyici, "ice:uygula", fA, os.anahtar, ss, [2])).durum).toBe(403);
    const us = await rpc(admin, "ice:uygula", fA, os.anahtar, ss, [2, 3]);
    expect(us.json.sonuc, JSON.stringify(us.json)).toMatchObject({ eklenen: 1 });
    expect((await sql("SELECT ad, isveren_istisna_orani o FROM sube WHERE firma_id=$1 AND kod='02'", [fA]))[0]).toEqual({ ad: "Depo Şubesi", o: "0.05" });
    expect((await sql("SELECT ad FROM sube WHERE firma_id=$1 AND kod='01'", [fA]))[0].ad).toBe("Merkez");
    const ssg = { ...ss, guncelle: true };
    const ug = await rpc(admin, "ice:uygula", fA, os.anahtar, ssg, [2, 3]);
    expect(ug.json.sonuc, JSON.stringify(ug.json)).toMatchObject({ eklenen: 0, guncellenen: 1 });
    expect((await sql("SELECT ad FROM sube WHERE firma_id=$1 AND kod='01'", [fA]))[0].ad).toBe("Merkez Yeni Ad");
    expect((await rpc(admin, "ice:denetle", fA, os.anahtar, ss)).json.sonuc.satirlar.map((x: any) => x.durum)).toEqual(["AYNI", "AYNI"]);
    // Çalışma lokasyonu
    const ol = await oku(admin, k(["Kod", "Ad", "Birim"], [["PL1", "Örnek Mağaza 1", "MAĞAZA"]]));
    const sl = { tur: "lokasyon", guncelle: false, eslesme: { kod: { sutun: 0 }, ad: { sutun: 1 }, birim: { sutun: 2 } } };
    expect((await rpc(admin, "ice:uygula", fA, ol.anahtar, sl, [2])).json.sonuc).toMatchObject({ eklenen: 1 });
    expect((await sql("SELECT ad, birim, firma_id::int f FROM lokasyon WHERE kod='PL1'"))[0]).toEqual({ ad: "Örnek Mağaza 1", birim: "MAĞAZA", f: fA });
    expect((await rpc(admin, "ice:denetle", fA, ol.anahtar, sl)).json.sonuc.satirlar[0].durum).toBe("AYNI");
    // İcra / nafaka
    const oi = await oku(admin, k(["TC", "Tür", "Başlangıç", "Borç", "Dosya", "Aylık"], [
      ["10000000146", "HACİZ", "10.2026", "50.000,00", "2026/1", ""],
      ["10000000278", "NAFAKA", "10.2026", "", "2026/2", ""],
    ]));
    const si = { tur: "icra", guncelle: false, eslesme: { tc: { sutun: 0 }, tur: { sutun: 1 }, baslangic: { sutun: 2 }, toplam_borc: { sutun: 3 }, dosya_no: { sutun: 4 }, aylik_tutar: { sutun: 5 } } };
    const di = (await rpc(admin, "ice:denetle", fA, oi.anahtar, si)).json.sonuc;
    expect(di.satirlar.map((x: any) => x.durum), JSON.stringify(di)).toEqual(["YENİ", "HATA"]);   // nafakada aylık tutar şart
    const ui = await rpc(admin, "ice:uygula", fA, oi.anahtar, si, [2, 3]);
    expect(ui.json.sonuc, JSON.stringify(ui.json)).toMatchObject({ eklenen: 1, atlanan: 1 });
    expect((await sql("SELECT tur, toplam_borc_kurus::int b, oran, baslangic FROM icra_dosyasi WHERE personel_id=$1", [pA]))[0]).toEqual({ tur: "HACİZ", b: 5000000, oran: "0.25", baslangic: "2026-10" });
    expect((await rpc(admin, "ice:uygula", fA, oi.anahtar, si, [2, 3])).json.sonuc).toMatchObject({ eklenen: 0, atlanan: 2 });
    expect((await sql("SELECT count(*)::int n FROM icra_dosyasi"))[0].n).toBe(1);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='icra_dosyasi'")).length).toBe(1);
  });

  it("KİŞİ KARTI: yeni kart açılır, var olan yalnız 'güncelle' ile değişir, ikinci uygulama çoğaltmaz, yetkisiz rol reddedilir, denetim izi", async () => {
    await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000382','Personel V','Örnek')");
    const var1 = { ad: "Personel V", soyad: "Örnek" };
    const o = await oku(admin, k(["TC", "Ad", "Soyad", "Telefon", "Doğum yeri"], [["10000000214", "Personel K", "Örnek", "0500 000 00 01", "Örnek Şehir"], ["10000000382", var1.ad, var1.soyad, "", "Değişen Yer"]]));
    const sc = { tur: "kisi", guncelle: false, eslesme: { tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 }, telefon: { sutun: 3 }, dogum_yeri: { sutun: 4 } } };
    const d = (await rpc(admin, "ice:denetle", fA, o.anahtar, sc)).json.sonuc;
    expect(d.satirlar.map((x: any) => x.durum), JSON.stringify(d)).toEqual(["YENİ", "AYNI"]);   // var olan kart güncelle kapalıyken AYNI (değişmez)
    expect((await rpc(goruntuleyici, "ice:uygula", fA, o.anahtar, sc, [2])).durum).toBe(403);
    const u = await rpc(admin, "ice:uygula", fA, o.anahtar, sc, [2, 3]);
    expect(u.json.sonuc, JSON.stringify(u.json)).toMatchObject({ eklenen: 1 });
    expect((await sql("SELECT ad, soyad, telefon, dogum_yeri FROM kisi WHERE tc_kimlik_no='10000000214'"))[0]).toEqual({ ad: "Personel K", soyad: "Örnek", telefon: "0500 000 00 01", dogum_yeri: "Örnek Şehir" });
    expect((await sql("SELECT dogum_yeri FROM kisi WHERE tc_kimlik_no='10000000382'"))[0].dogum_yeri).not.toBe("Değişen Yer");
    // ikinci uygulama çoğaltmaz
    expect((await rpc(admin, "ice:uygula", fA, o.anahtar, sc, [2, 3])).json.sonuc).toMatchObject({ eklenen: 0 });
    expect((await sql("SELECT count(*)::int n FROM kisi WHERE tc_kimlik_no='10000000214'"))[0].n).toBe(1);
    // güncelle seçeneği: var olan kart değişir
    const ug = await rpc(admin, "ice:uygula", fA, o.anahtar, { ...sc, guncelle: true }, [3]);
    expect(ug.json.sonuc, JSON.stringify(ug.json)).toMatchObject({ guncellenen: 1 });
    expect((await sql("SELECT dogum_yeri FROM kisi WHERE tc_kimlik_no='10000000382'"))[0].dogum_yeri).toBe("Değişen Yer");
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo='kisi'"))[0].n).toBeGreaterThanOrEqual(2);
    // geçersiz TC / eksik zorunlu alan HATA
    const o2 = await oku(admin, k(["TC", "Ad", "Soyad"], [["123", "X", "Y"], ["10000000214", "Z", ""]]));
    const d2 = (await rpc(admin, "ice:denetle", fA, o2.anahtar, { ...sc, eslesme: { tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 } } })).json.sonuc;
    expect(d2.satirlar[0].durum).toBe("HATA");
  });

  it("EŞLEŞTİRME şablonu kaydedilir/silinir; ice:oku yol doğrulaması", async () => {
    const s = { ad: "Benim izin dosyam", tur: "izin", baslikSatiri: 1, eslesme: { tc: { baslik: "TC" }, tur: { sabit: "YILLIK" } } };
    expect((await rpc(admin, "ice:eslesmeKaydet", s)).durum).toBe(200);
    expect((await rpc(admin, "ice:eslesmeler")).json.sonuc).toEqual([s]);
    await rpc(admin, "ice:eslesmeSil", "izin", "Benim izin dosyam");
    expect((await rpc(admin, "ice:eslesmeler")).json.sonuc).toEqual([]);
    expect((await rpc(admin, "ice:oku", "C:\\x.xlsx")).json.hata).toBe("gecersiz-girdi");
  });
});
