/**
 * Multinet kart numarası + yükleme Excel'i (yalnız sunucu): metin saklama (baştaki 0), tekil aktif numara, geçmiş, maskeleme (izinsiz tam numarayı görmez),
 * denetim izinde tam numara YOK, firma kapsamı, Excel'den alma (önizleme/yazma/çoğaltmama), yükleme Excel'i (şablon birebir, 0/eksi yazılmaz,
 * kart eksik/yinelenen → dosya yok, dosya toplamı ekrandaki toplamla kuruşu kuruşuna eşit). Kart numaraları UYDURMADIR.
 */
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { IceKaynak } from "@bordro/db/tipler";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { kartNoTemizle } from "../src/rpc/multinet-kart.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const K1 = "0099000000000001", K2 = "0099000000000002", K3 = "0099000000000003", K4 = "0099000000000004";

describe("kartNoTemizle", () => {
  it("rakam dışını ve kısa/uzun numarayı reddeder, boşluk/tireyi temizler, baştaki 0'ı korur", () => {
    expect(kartNoTemizle("0099 0000-0000 0001")).toBe(K1);
    expect(kartNoTemizle("12345")).toBeNull();
    expect(kartNoTemizle("ABCD1234567890")).toBeNull();
    expect(kartNoTemizle(null)).toBeNull();
    expect(kartNoTemizle(9007199254740993)).toBeNull();      // güvenli tamsayı dışı (Excel'in sayıya çevirdiği uzun numara) → reddedilir
  });
});

describe.skipIf(!process.env.TT_PG_PASSWORD)("Multinet kart numarası ve yükleme Excel'i", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", muhasebe = "", goruntule = "", baskaFirma = "";
  let kaynakExcel: IceKaynak = { dosya: "uydurma.xlsx", sayfalar: ["Sayfa1"], sayfa: "Sayfa1", baslikSatiri: 1, basliklar: [], satirlar: [] };
  const isci = { cagir: async () => kaynakExcel, durdur: () => undefined } as never;
  const sema = `t_mnk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  const p: Record<string, number> = {};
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
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  async function xlsxYukle(bearer: string, firma: number): Promise<string> {
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("S").addRow(["x"]);
    const bayt = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await fetch(`${taban}/api/yukle?amac=multinet&ad=kartlar.xlsx&firmaId=${firma}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(bayt.length) }, body: new Uint8Array(bayt) });
    expect(r.status, await r.clone().text()).toBe(201);
    return `yukleme:${(await r.json()).id}`;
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
    // Katalog izinleri ve hazır roller sunucu açılırken arka planda kurulur; hazır olana kadar bekle
    for (let i = 0; i < 100; i++) {
      if ((await sql("SELECT 1 FROM izin_grubu_izin WHERE grup_id = (SELECT id FROM izin_grubu WHERE kod = 'G_HAZIR_MUHASEBE') AND izin_kod = 'multinet.yukle'")).length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    fA = (await sql("INSERT INTO firma (kod, unvan, kisa_kod) VALUES ('KA','Örnek Firma A A.Ş.','TT') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [fA]))[0].id;
    const kisiler: Array<[string, string]> = [["PA", "1001"], ["PB", "1002"], ["PC", "1003"], ["PD", "1004"], ["PE", "1005"]];
    for (const [ad, sicil] of kisiler) {
      p[ad] = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, sicil_no, tc_kimlik_no) VALUES ($1,$2,$3,'Örnek','2025-01-05',3303000,$4,$5) RETURNING id", [fA, sube, ad, sicil, `1000000${sicil}`]))[0].id;
    }
    // Onaylı Kasım 2026 yüklemesi (uydurma tutarlar, kuruş): PA 1.000,50 (yemek 800,00 + yol 300,50, mahsup 100,00), PB 0 net, PC 500,00, PD 250,00, PE onaysız (öneri)
    const y = async (k: string, yemek: number, yol: number, mahsup: number, durum = "ONAYLI") => sql(
      `INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, yemek_kurus, yol_kurus, toplam_kurus, mahsup_kurus, yuklenecek_kurus, durum) VALUES ($1,$2,2026,11,'MAGAZA',$3,$4,$5,$6,$7,$8)`,
      [fA, p[k], yemek, yol, yemek + yol, mahsup, Math.max(yemek + yol - mahsup, 0), durum]);
    await y("PA", 80000, 30050, 10000); await y("PB", 5000, 0, 9000); await y("PC", 50000, 0, 0); await y("PD", 25000, 0, 0); await y("PE", 40000, 0, 0, "ONERI");
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    muhasebe = await kullanici("mnk.muhasebe", "HAZIR_MUHASEBE", [fA]);
    goruntule = await kullanici("mnk.goruntule", "HAZIR_YALNIZ_GORUNTULE", [fA]);
    baskaFirma = await kullanici("mnk.baska", "HAZIR_MUHASEBE", [fB]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const excelOku = async (b64: string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(b64, "base64") as never);
    return wb;
  };

  it("kart yazılır: metin (baştaki 0 korunur), geçersiz biçim reddedilir, tam numara izinsiz görülmez", async () => {
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PA, "123")).durum).toBe(422);
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PA, "ABCDEFGH12345")).durum).toBe(422);
    const r = await rpc(admin, "yemek:kartKaydet", fA, p.PA, K1);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc.sonuc).toBe("YENI");
    expect((await sql("SELECT kart_no FROM multinet_kart WHERE personel_id = $1", [p.PA]))[0].kart_no).toBe(K1);
    const tam = (await rpc(muhasebe, "yemek:kartlar", fA)).json.sonuc.find((x: any) => x.personelId === p.PA);
    expect(tam.kartNo).toBe(K1);
    const maskeli = (await rpc(goruntule, "yemek:kartlar", fA)).json.sonuc.find((x: any) => x.personelId === p.PA);
    expect(maskeli.kartNo).toBeNull();
    expect(maskeli.kartMaske).toBe("•••• 0001");
    expect(JSON.stringify((await rpc(goruntule, "yemek:kartlar", fA)).json)).not.toContain(K1);
  });

  it("izin kuralları: görüntüleyici yazamaz ve Excel indiremez; başka firmanın kullanıcısı 403", async () => {
    expect((await rpc(goruntule, "yemek:kartKaydet", fA, p.PB, K2)).durum).toBe(403);
    expect((await rpc(goruntule, "yemek:yuklemeExcel", fA, 2026, 11)).durum).toBe(403);
    expect((await rpc(baskaFirma, "yemek:kartlar", fA)).durum).toBe(403);
    expect((await rpc(baskaFirma, "yemek:yuklemeExcel", fA, 2026, 11)).durum).toBe(403);
    // başka firmanın personeline yazılamaz
    const yabanci = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) SELECT $1, id, 'PX', 'Örnek', '2025-01-05', 3303000 FROM sube LIMIT 1 RETURNING id", [fA]))[0].id;
    expect((await rpc(baskaFirma, "yemek:kartKaydet", fB, yabanci, K2)).durum).toBe(404);
  });

  it("aynı firmada aynı aktif numara başka kişiye yazılamaz; değişimde eski kart geçmişe kalır; denetim izinde tam numara yok", async () => {
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PB, K1)).durum).toBe(409);
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PA, K1)).json.sonuc.sonuc).toBe("AYNI");
    const d = await rpc(admin, "yemek:kartKaydet", fA, p.PA, K4, "kart kaybı");
    expect(d.json.sonuc.sonuc).toBe("DEGISTI");
    const g = (await rpc(admin, "yemek:kartGecmisi", fA, p.PA)).json.sonuc;
    expect(g).toHaveLength(2);
    expect(g[0].bitis).toBeNull(); expect(g[1].bitis).not.toBeNull();
    // K1 serbest kaldı → başka kişiye yazılabilir
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PB, K1)).durum).toBe(200);
    const iz = JSON.stringify(await sql("SELECT eski, yeni FROM denetim_izi WHERE tablo = 'multinet_kart'"));
    for (const k of [K1, K2, K3, K4]) expect(iz).not.toContain(k);
    expect(iz).toContain("0001");
    // PB'yi geri al: PA tekrar K1 isteyemeden önce PB kartını kaldır
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PB, null)).json.sonuc.sonuc).toBe("KALDIRILDI");
    expect((await rpc(admin, "yemek:kartKaydet", fA, p.PA, K1)).durum).toBe(200);
  });

  it("Excel'den alma: önizleme (yeni/değişir/hata), uygulama, ikinci kez çoğaltmaz", async () => {
    // Beklenen: PC yeni K2; PD yeni K3; PA K1 → aynı; 1005 firmada var ama K1 başka kişide → hata; bilinmeyen sicil → hata; bozuk numara → hata
    kaynakExcel = {
      dosya: "uydurma.xlsx", sayfalar: ["KartYukleme"], sayfa: "KartYukleme", baslikSatiri: 1,
      basliklar: ["Sicil", "Kart Numarası"],
      satirlar: [
        { no: 2, h: ["1003", K2] }, { no: 3, h: ["1004", K3] }, { no: 4, h: ["1001", K1] },
        { no: 5, h: ["1005", K1] }, { no: 6, h: ["9999", K4] }, { no: 7, h: ["1002", "12ab"] },
      ],
    };
    const yol = await xlsxYukle(admin, fA);
    const o = await rpc(admin, "yemek:kartExcelOnizle", fA, yol);
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const on = o.json.sonuc.onizleme;
    expect(on.yeni).toBe(2); expect(on.ayni).toBe(1); expect(on.hatali).toBe(3); expect(on.degisir).toBe(0);
    expect(JSON.stringify(o.json)).not.toContain(K2);        // önizleme maskeli
    const u = await rpc(admin, "yemek:kartExcelUygula", fA, o.json.sonuc.dosya.anahtar);
    expect(u.json.sonuc).toEqual({ yeni: 2, degisen: 0, atlanan: 4 });
    const u2 = await rpc(admin, "yemek:kartExcelUygula", fA, o.json.sonuc.dosya.anahtar);
    expect(u2.json.sonuc.yeni).toBe(0);
    expect((await sql("SELECT count(*)::int AS n FROM multinet_kart WHERE bitis IS NULL AND firma_id = $1", [fA]))[0].n).toBe(3);   // PA, PC, PD
    // başka firmanın kullanıcısı bu firmanın okuma anahtarını kullanamaz
    expect((await rpc(baskaFirma, "yemek:kartExcelUygula", fB, o.json.sonuc.dosya.anahtar)).durum).toBe(409);
  });

  it("yükleme Excel'i: kart eksik kişi varsa dosya üretilmez ve kişi listelenir", async () => {
    // PE onaysız (öneri) → dışarıda; PB tutarı 0 (mahsup > toplam) → yazılmaz; PA, PC, PD kartlı
    await rpc(admin, "yemek:kartKaydet", fA, p.PC, null);
    const k = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 11)).json.sonuc;
    expect(k.onayliSatir).toBe(4);
    expect(k.sifirAtlanan).toBe(1);
    expect(k.sorunlar.map((s: any) => s.personelId)).toEqual([p.PC]);
    expect(k.sorunlar[0].sorun).toBe("KART_YOK");
    const r = await rpc(admin, "yemek:yuklemeExcel", fA, 2026, 11);
    expect(r.durum).toBe(409);
    expect(r.json.hata ?? r.json.kod).toMatch(/kart-sorunu/);
    await rpc(admin, "yemek:kartKaydet", fA, p.PC, K2);
  });

  it("yükleme Excel'i: şablon birebir, onaylı + net tutar, 0/eksi yok, toplam ekrandakiyle kuruşu kuruşuna eşit, denetim izi (kart no yok)", async () => {
    const k = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 11)).json.sonuc;
    expect(k.sorunlar).toEqual([]);
    expect(k.kisi).toBe(3);
    expect(k.toplamKurus).toBe(80000 + 30050 - 10000 + 50000 + 25000);   // PA net 1.000,50 + PC 500,00 + PD 250,00
    const r = await rpc(admin, "yemek:yuklemeExcel", fA, 2026, 11);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const s = r.json.sonuc;
    expect(s.dosyaAdi).toBe("01.11.2026 Multinet TT.xlsx");
    expect(s.kisi).toBe(3); expect(s.toplamKurus).toBe(k.toplamKurus);
    const wb = await excelOku(s.veri);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["KartYukleme"]);
    const w = wb.getWorksheet("KartYukleme")!;
    expect(w.getCell("A1").value).toBe("Kart Numarası"); expect(w.getCell("B1").value).toBe("Tutar");
    expect(w.getCell("A1").font?.bold).toBe(true);
    expect(w.rowCount).toBe(4);
    expect(w.getColumn(1).width).toBeCloseTo(25, 0);
    const satirlar = [2, 3, 4].map((n) => [w.getCell(`A${n}`).value, w.getCell(`B${n}`).value, w.getCell(`A${n}`).numFmt, w.getCell(`B${n}`).numFmt] as const);
    for (const [kart, tutar, f1, f2] of satirlar) { expect(typeof kart).toBe("string"); expect(String(kart)).toMatch(/^0099/); expect(typeof tutar).toBe("number"); expect(f1).toBe("@"); expect(f2).toBe("0.00"); }
    const toplamKurus = satirlar.reduce((t, x) => t + Math.round(Number(x[1]) * 100), 0);
    expect(toplamKurus).toBe(k.toplamKurus);
    expect(satirlar.map((x) => x[0])).toEqual([K1, K2, K3]);          // ad sırası: PA, PC, PD (PA kartı K1'e geri alındı)
    const iz = JSON.stringify(await sql("SELECT yeni FROM denetim_izi WHERE olay = 'MULTINET_EXCEL_INDIR'"));
    expect(iz).toContain("toplamKurus"); for (const x of [K1, K2, K3, K4]) expect(iz).not.toContain(x);
  });

  it("ayrı yemek / yol dosyaları: toplamları tek dosya toplamına eşit (mahsup önce yemekten)", async () => {
    const t = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 11, "TOPLAM")).json.sonuc;
    const ye = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 11, "YEMEK")).json.sonuc;
    const yo = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 11, "YOL")).json.sonuc;
    expect(ye.toplamKurus + yo.toplamKurus).toBe(t.toplamKurus);
    const dosya = (await rpc(admin, "yemek:yuklemeExcel", fA, 2026, 11, "YOL")).json.sonuc;
    expect(dosya.dosyaAdi).toBe("01.11.2026 Multinet TT Yol.xlsx");
    expect(dosya.kisi).toBe(1);                                         // yalnız PA'nın 300,50 yolu
    expect(dosya.toplamKurus).toBe(30050);
  });


  it("kart kişiye bağlı: yeniden giriş/nakil yeni personel kaydı açsa da aynı kart; aynı ay çift istihdam tek satır; ayrılmışa kart girilebilir", async () => {
    const kisi = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000009901','PK','Örnek') RETURNING id"))[0].id;
    const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1 LIMIT 1", [fA]))[0].id;
    const sube2 = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'02','İkinci') RETURNING id", [fA]))[0].id;
    const eski = (await sql("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, sicil_no) VALUES ($1,$2,$3,'PK','Örnek','2025-01-05','2026-10-15',3303000,'2001') RETURNING id", [fA, sube, kisi]))[0].id;
    const yeni = (await sql("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, ucret_kurus, sicil_no) VALUES ($1,$2,$3,'PK','Örnek','2026-10-16',3303000,'2001') RETURNING id", [fA, sube2, kisi]))[0].id;
    for (const [pid, net] of [[eski, 20000], [yeni, 15000]] as const) {
      await sql("INSERT INTO yemek_yukleme (firma_id, personel_id, yil, ay, grup, yemek_kurus, yol_kurus, toplam_kurus, mahsup_kurus, yuklenecek_kurus, durum) VALUES ($1,$2,2026,10,'MAGAZA',$3,0,$3,0,$3,'ONAYLI')", [fA, pid, net]);
    }
    // Kart yok: aynı kişi için TEK sorun satırı
    const k0 = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 10)).json.sonuc;
    expect(k0.sorunlar).toHaveLength(1);
    // Ayrılmış kayıt ve aynı sicilli yeni kayıt Excel'de tek kişi: kart girilir (ayrılmış diye reddedilmez)
    kaynakExcel = { dosya: "dosya.xlsx", sayfalar: ["S"], sayfa: "S", baslikSatiri: 1, basliklar: ["Sicil", "Kart Numarası"], satirlar: [{ no: 2, h: ["2001", "0099000000000077"] }] };
    const o = await rpc(admin, "yemek:kartExcelOnizle", fA, await xlsxYukle(admin, fA));
    expect(o.json.sonuc.onizleme.yeni).toBe(1); expect(o.json.sonuc.onizleme.hatali).toBe(0);
    expect(o.json.sonuc.dosya.dosya).toBe("kartlar.xlsx");               // kullanıcının dosya adı ("dosya.xlsx" değil)
    expect((await rpc(admin, "yemek:kartExcelUygula", fA, o.json.sonuc.dosya.anahtar)).json.sonuc.yeni).toBe(1);
    // Kart kişide: iki istihdam kaydı aynı kartı kullanır; liste tek satır
    const liste = (await rpc(admin, "yemek:kartlar", fA)).json.sonuc.filter((x: any) => x.ad === "PK Örnek");
    expect(liste).toHaveLength(1); expect(liste[0].kartNo).toBe("0099000000000077"); expect(liste[0].ayrildi).toBe(false);
    const k1 = (await rpc(admin, "yemek:yuklemeKontrol", fA, 2026, 10)).json.sonuc;
    expect(k1.sorunlar).toEqual([]); expect(k1.kisi).toBe(1); expect(k1.toplamKurus).toBe(35000);    // iki istihdam, karta TEK satır, toplam tutar
    const x = await rpc(admin, "yemek:yuklemeExcel", fA, 2026, 10);
    const w = (await excelOku(x.json.sonuc.veri)).getWorksheet("KartYukleme")!;
    expect(w.rowCount).toBe(2); expect(w.getCell("A2").value).toBe("0099000000000077"); expect(w.getCell("B2").value).toBe(350);
    // Yeni kayıttan değiştirme eski kayda da yansır (aynı kişi kartı)
    expect((await rpc(admin, "yemek:kartKaydet", fA, yeni, "0099000000000078")).json.sonuc.sonuc).toBe("DEGISTI");
    expect((await sql("SELECT count(*)::int n FROM multinet_kart WHERE kisi_id = $1 AND bitis IS NULL", [kisi]))[0].n).toBe(1);
  });

  it("onaylı satır yoksa (başka ay) dosya üretilmez", async () => {
    const r = await rpc(admin, "yemek:yuklemeExcel", fA, 2026, 9);
    expect(r.durum).toBe(422);
  });
});
