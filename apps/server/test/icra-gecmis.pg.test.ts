import { rolIzinleri } from "./yetki-yardimci.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("İcra kesinti geçmişi, kapama yazısı, haciz Excel aktarımı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  let sayfalar: Record<string, { basliklar: unknown[]; satirlar: Array<{ no: number; h: unknown[] }> }> = {};
  const isci = { durdur: () => undefined, cagir: async (_y: string, p: { sayfa: string | null }) => { const ad = p.sayfa ?? Object.keys(sayfalar)[0]!; return { dosya: "dosya.xls", sayfalar: Object.keys(sayfalar), sayfa: ad, baslikSatiri: 1, ...sayfalar[ad]! }; } } as never;
  const sema = `t_icg_${Date.now().toString(36)}`;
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
    pA = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2025-01-05',3303000,'10000000146') RETURNING id", [fA, sube]))[0].id;
    pB = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sicil_no) VALUES ($1,$2,'Personel','B','2025-01-05',3303000,'10000000247','202') RETURNING id", [fA, sube]))[0].id;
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

  const B = ["Sıra No:", "ALINMA TARİHİ", "LOKASYON", "AD SOYADI", "İCRA  BİLGİLERİ", "", "Sicil No", "BORÇ MİKTARI", "2022 ARALIK", "2026 EYLÜL", "2026 EKİM", "2026 KASIM", "KALAN BORÇ"];
  //            sıra  alınma  lok  ad                 icra                                   alacaklı         sicil   borç      2022/12  eylül   ekim    kasım  kalan
  const satir = (no: number, ad: string, icra: string, alacakli: string, sicil: unknown, borc: number | null, ay22: number | null, e: number | null, ek: number | null, ka: number | null) =>
    ({ no, h: [null, 46290, "MERKEZ", ad, icra, alacakli, sicil, borc, ay22, e, ek, ka, null] });
  const kur = () => {
    sayfalar = {
      "HACİZ ANA LİSTE": { basliklar: B, satirlar: [
        satir(2, "Personel A", "Örnek 15. İcra Müdürlüğü 2026/100 E.", "ALACAKLI X", null, 5_000_000 / 100, null, 10000, 11000, 9000),   // mevcut dosya
        satir(3, "Personel A", "Örnek 3. İcra Müdürlüğü 2026/200 E.", "ALACAKLI Y", null, 800, null, null, null, null),               // yeni açık
        satir(4, "Personel B", "Örnek 7. İcra Müdürlüğü 2025/50 E.", "ALACAKLI Z", 202, 1200, null, 100, null, null),               // sicil ile eşleşir
        satir(5, "Kayıtsız Kişi", "Örnek 1. İcra Müdürlüğü 2026/9 E.", "ALACAKLI W", null, 100, null, null, null, null),            // personel yok
      ] },
      "06062023 BİTEN": { basliklar: B, satirlar: [
        satir(2, "Personel A", "Örnek 9. İcra Müdürlüğü 2022/77 E.", "ALACAKLI K", null, 500, 500, null, null, null),               // yeni kapalı
        satir(3, "Personel A", "Örnek 3. İcra Müdürlüğü 2026/200 E.", "ALACAKLI Y", null, 800, null, null, null, null),            // Ana'daki dosyanın aynısı: kapalı olarak birleşir
      ] },
      "BİTEN HACİZ 2 (eski)": { basliklar: B, satirlar: [] },
    };
  };
  async function yukleXls(amac = "icraGecmis", ad = "haciz.xls", icerik = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from("uydurma")])): Promise<string> {
    const r = await fetch(`${taban}/api/yukle?amac=${amac}&ad=${ad}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    expect(r.status, await r.clone().text()).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  const dosyaSayisi = async () => Number((await sql("SELECT count(*) AS n FROM icra_dosyasi"))[0].n);
  let mevcutId = 0;

  it("ÖNİZLEME: dosya ve kesinti yazmaz; eşleşme, birleştirme ve hata satırları gelir", async () => {
    const e = await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pA, tur: "HACİZ", sira: 1, icra_dairesi: "Örnek 15. İcra Müdürlüğü", dosya_no: "2026/100 E.", toplam_borc_kurus: 5_000_000, baslangic: "2026-09" });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    mevcutId = Number((await sql("SELECT id FROM icra_dosyasi WHERE dosya_no = '2026/100 E.'"))[0].id);
    kur();
    const yol = await yukleXls();
    const o = await rpc(admin, "icra:gecmisExcelOnizle", yol);
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const s = o.json.sonuc;
    expect(s.uygulandi).toBe(false);
    expect(s.genel).toEqual(expect.arrayContaining([expect.stringContaining("BİTEN HACİZ 2 (eski)")]));   // okunmayan sayfa belirtilir
    const by = (no: number, sayfa: string) => s.satirlar.find((x: any) => x.satir === no && x.sayfa === sayfa);
    expect(by(2, "HACİZ ANA LİSTE")).toMatchObject({ durum: "GUNCELLE", eslesme: "AD", kesintiAdet: 3, kesintiToplamKurus: 3_000_000, kapali: false });
    expect(by(3, "HACİZ ANA LİSTE")).toMatchObject({ durum: "YENI", kapali: true, toplamBorcKurus: 80_000 });   // iki sayfada: kapalı olarak tek kayıt
    expect(s.satirlar.filter((x: any) => x.dosyaNo === "2026/200 E.")).toHaveLength(1);
    expect(by(4, "HACİZ ANA LİSTE")).toMatchObject({ durum: "YENI", eslesme: "SICIL", kesintiAdet: 1 });
    expect(by(5, "HACİZ ANA LİSTE")).toMatchObject({ durum: "HATA", mesaj: "Personel programda bulunamadı" });
    expect(by(2, "06062023 BİTEN")).toMatchObject({ durum: "YENI", kapali: true, kesintiAdet: 1, ilkDonem: "2022-12" });
    expect(await dosyaSayisi()).toBe(1);
    expect(Number((await sql("SELECT count(*) AS n FROM icra_kesinti"))[0].n)).toBe(0);
  });

  it("UYGULAMA: kapalılar önce sıralanır, açık dosya bordroda pasif gelir, kalan borç ay ay kesintiden düşer; ikinci uygulama çoğaltmaz", async () => {
    kur();
    const yol = await yukleXls();
    const u = await rpc(admin, "icra:gecmisExcelUygula", yol);
    expect(u.durum, JSON.stringify(u.json)).toBe(200);
    expect(u.json.sonuc.ozet).toMatchObject({ yeni: 3, guncellenen: 1, hata: 1, kesinti: 5 });
    const d = await sql("SELECT sira, dosya_no, durum, aktif, baslangic, bitis, toplam_borc_kurus FROM icra_dosyasi WHERE personel_id = $1 ORDER BY id", [pA]);
    expect(d.map((x: any) => [x.dosya_no, x.durum, x.aktif, x.sira])).toEqual([
      ["2026/100 E.", "AÇIK", true, 1],          // mevcut dosyaya dokunulmaz
      ["2026/200 E.", "KAPANDI", false, 2],      // iki sayfada kapalı birleşti
      ["2022/77 E.", "KAPANDI", false, 1],
    ]);
    expect(d[2]).toMatchObject({ baslangic: "2022-12", bitis: "2022-12" });
    const yeniAcik = (await sql("SELECT aktif, durum, sira FROM icra_dosyasi WHERE personel_id = $1", [pB]))[0];
    expect(yeniAcik).toMatchObject({ aktif: false, durum: "AÇIK" });   // aktifYap verilmedi: bordroya otomatik kesinti eklenmez
    const o = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.icralar.find((i: any) => i.dosyaNo === "2026/100 E.");
    expect(o).toMatchObject({ toplamBorcKurus: 5_000_000, kesilenKurus: 3_000_000, kalanKurus: 2_000_000 });
    const t = await rpc(admin, "icra:gecmisExcelUygula", yol);
    expect(t.json.sonuc.ozet).toMatchObject({ kesinti: 0 });
    expect(await dosyaSayisi()).toBe(4);   // ikinci uygulamada dosya çoğalmadı
    expect(Number((await sql("SELECT count(*) AS n FROM icra_kesinti"))[0].n)).toBe(5);
  });

  it("GEÇMİŞ: kişinin dosyaları sırayla, ay ay kesintiler ve kalan borçla gelir", async () => {
    const g = (await rpc(admin, "icra:gecmis", pA)).json.sonuc;
    expect(g.map((x: any) => x.dosyaNo)).toEqual(["2026/100 E.", "2022/77 E.", "2026/200 E."]);
    expect(g[0].kesintiler.map((x: any) => [x.donem, x.tutarKurus, x.kaynak])).toEqual([["2026-09", 1_000_000, "EXCEL"], ["2026-10", 1_100_000, "EXCEL"], ["2026-11", 900_000, "EXCEL"]]);
    expect(g[0]).toMatchObject({ kesilenKurus: 3_000_000, kalanKurus: 2_000_000 });
    expect(g[1]).toMatchObject({ durum: "KAPANDI", kesilenKurus: 50_000, kalanKurus: 0 });
  });

  it("ELLE KESİNTİ: girilir, güncellenir, silinir; bordroda kesinti olan aya girilemez; aynı ayda bordro + elle çift sayılmaz", async () => {
    const k1 = await rpc(admin, "icra:kesintiKaydet", mevcutId, "2026-08", 50_000, "ilk taksit");
    expect(k1.durum, JSON.stringify(k1.json)).toBe(200);
    expect((await rpc(admin, "icra:kesintiKaydet", mevcutId, "2026-08", 60_000)).durum).toBe(200);   // aynı ay: günceller
    let g = (await rpc(admin, "icra:gecmis", pA)).json.sonuc[0];
    expect(g.kesintiler.find((x: any) => x.donem === "2026-08")).toMatchObject({ tutarKurus: 60_000, kaynak: "ELLE" });
    expect(g.kalanKurus).toBe(1_940_000);
    expect((await rpc(admin, "icra:kesintiKaydet", mevcutId, "2099-01", 1)).json.hata).toBe("gecersiz-girdi");   // gelecek ay
    // bordro satırı: 2026-10'da bordrodan 700 TL kesilmiş (aynı ayda Excel'den 1.100 TL de var → bordro sayılmaz, Excel geçerli)
    const sube = (await sql("SELECT id FROM sube LIMIT 1"))[0].id;
    for (const [ay, tutar] of [[7, 70_000], [10, 70_000]] as const) {
      const d = (await sql("INSERT INTO bordro_donemi (sube_id, yil, ay) VALUES ($1, 2026, $2) RETURNING id", [sube, ay]))[0].id;
      await sql("INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus) VALUES ($1,$2,$3,'{}',0,0,0,0,0)",
        [d, pA, JSON.stringify({ icra: { [String(mevcutId)]: tutar } })]);
    }
    g = (await rpc(admin, "icra:gecmis", pA)).json.sonuc[0];
    expect(g.kesintiler.find((x: any) => x.donem === "2026-07")).toMatchObject({ tutarKurus: 70_000, kaynak: "BORDRO", id: null });
    expect(g.kesintiler.filter((x: any) => x.donem === "2026-10")).toEqual([expect.objectContaining({ tutarKurus: 1_100_000, kaynak: "EXCEL" })]);
    expect(g.kesilenKurus).toBe(3_000_000 + 60_000 + 70_000);
    const cakisma = await rpc(admin, "icra:kesintiKaydet", mevcutId, "2026-07", 1000);
    expect(cakisma.durum).toBe(409);
    expect(cakisma.json.hata).toBe("bordroda-var");
    const id = g.kesintiler.find((x: any) => x.donem === "2026-08").id;
    expect((await rpc(admin, "icra:kesintiSil", id)).durum).toBe(200);
    expect(((await rpc(admin, "icra:gecmis", pA)).json.sonuc[0].kesintiler as any[]).some((x) => x.donem === "2026-08")).toBe(false);
    // bordro kalan borcu: Aralık hesabında 1. dosyanın kalanı = toplam − (Eylül–Kasım Excel + Temmuz bordro)
    const kalan = (await rpc(admin, "hukuk:ozet", fA)).json.sonuc.icralar.find((i: any) => i.id === mevcutId);
    expect(kalan.kalanKurus).toBe(5_000_000 - 3_070_000);
    expect((await sql("SELECT action FROM (SELECT islem AS action FROM denetim_izi WHERE tablo = 'icra_kesinti' ORDER BY id) x")).map((r: any) => r.action)).toEqual(expect.arrayContaining(["EKLE", "GÜNCELLE", "SİL"]));
  });

  it("KAPAMA YAZISI: yüklenir, listelenir, indirilir, silinir; yanlış tür ve imza reddedilir", async () => {
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("uydurma kapama yazisi")]);
    const yol = await yukleXls("icraKapama", "kapama.pdf", pdf);
    const y = await rpc(admin, "icra:kapamaYukle", mevcutId, yol, "2026-12-01", "Kapama yazısı geldi");
    expect(y.durum, JSON.stringify(y.json)).toBe(200);
    const yid = y.json.sonuc;
    const g = (await rpc(admin, "icra:gecmis", pA)).json.sonuc[0];
    expect(g.yazilar).toEqual([expect.objectContaining({ id: yid, dosyaAdi: "kapama.pdf", boyut: pdf.length, yaziTarihi: "2026-12-01" })]);
    const ind = await fetch(`${taban}/api/icra/kapama/${yid}`, { headers: { authorization: `Bearer ${admin}` } });
    expect(ind.status).toBe(200);
    expect(Buffer.from(await ind.arrayBuffer()).equals(pdf)).toBe(true);
    expect(ind.headers.get("content-disposition")).toContain("kapama.pdf");
    const kotu = await fetch(`${taban}/api/yukle?amac=icraKapama&ad=x.exe`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": "4" }, body: Buffer.from("MZ12") });
    expect(kotu.status).toBeGreaterThanOrEqual(400);
    expect((await rpc(admin, "icra:kapamaSil", yid)).durum).toBe(200);
    expect(((await rpc(admin, "icra:gecmis", pA)).json.sonuc[0].yazilar as unknown[]).length).toBe(0);
    expect((await fetch(`${taban}/api/icra/kapama/${yid}`, { headers: { authorization: `Bearer ${admin}` } })).status).toBe(404);
  });

  it("YETKİ ve FİRMA: görüntüleyici yazamaz; başka firma kullanıcısı göremez, aktarımda kendi firması dışı eşleşmez", async () => {
    expect((await rpc(goruntuleyici, "icra:kesintiKaydet", mevcutId, "2026-06", 100)).durum).toBe(403);
    expect((await rpc(goruntuleyici, "icra:gecmisExcelUygula", "yukleme:1")).durum).toBe(403);
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('HUKUK_B','Hukuk B',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "HUKUK_B", ["firma.oku", "personel.oku", "hukuk.oku", "hukuk.yaz", "alan.ucret", "alan.icra"]);
    const b = await kullanici("icg.b", "HUKUK_B", [fB]);
    expect((await rpc(b, "icra:gecmis", pA)).json.hata).toMatch(/firma-izni-yok|izin-yok/);
    expect((await rpc(b, "icra:kesintiKaydet", mevcutId, "2026-06", 100)).json.hata).toMatch(/firma-izni-yok|izin-yok/);
    const yol = await (async () => { const icerik = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from("x")]); const r = await fetch(`${taban}/api/yukle?amac=icraGecmis&ad=h.xls`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-length": String(icerik.length) }, body: icerik }); return `yukleme:${(await r.json()).id}`; })();
    kur();
    const o = await rpc(b, "icra:gecmisExcelOnizle", yol);
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    expect(o.json.sonuc.satirlar.every((x: any) => x.durum === "HATA")).toBe(true);   // B kullanıcısı yalnız kendi firmasının personelini görür
    const sayi = await dosyaSayisi();
    await rpc(b, "icra:gecmisExcelUygula", yol);
    expect(await dosyaSayisi()).toBe(sayi);
  });
});
