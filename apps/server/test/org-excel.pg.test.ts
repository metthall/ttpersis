import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { PythonIsci } from "../src/cikti/isci.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

type Sayfa = { ad: string; basliklar: string[]; satirlar: (string | number)[][] };
async function xlsx(sayfalar: Sayfa[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  for (const s of sayfalar) { const ws = wb.addWorksheet(s.ad); ws.addRow(s.basliklar); for (const r of s.satirlar) ws.addRow(r); }
  return new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer);
}

describe.skipIf(!process.env.TT_PG_PASSWORD)("Organizasyon / İş analizi Excel içe aktarma — gerçek PostgreSQL (uydurma veri)", () => {
  const isci = new PythonIsci();
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_orgx_${Date.now().toString(36)}`;
  let fX = 0, fY = 0;
  type Y = { durum: number; json: any };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const tamam = async (kim: string, kanal: string, ...a: unknown[]) => { const r = await rpc(kim, kanal, ...a); expect(r.durum, `${kanal} ${JSON.stringify(r.json)}`).toBe(200); return r.json.sonuc; };
  async function yukle(bearer: string, amac: "org" | "isa", icerik: Uint8Array, firma: number | null = fX): Promise<string> {
    const q = firma === null ? `amac=${amac}&ad=aktarim.xlsx` : `amac=${amac}&ad=aktarim.xlsx&firmaId=${firma}`;
    const r = await fetch(`${taban}/api/yukle?${q}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: icerik as unknown as BodyInit });
    const j: any = await r.json();
    expect(r.status, JSON.stringify(j)).toBe(201);
    return `yukleme:${j.id}`;
  }
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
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
    durdur = async () => { isci.durdur(); await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('OY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("orgx.goruntule", "GORUNTULEYICI", [fX]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const BIRIM_B = ["Kısaltma *", "Üst Departman", "Ad *", "Maliyet Merkezi Kodu", "Açıklama", "Not"];
  const GOREV_B = ["Birim Kodu *", "Kısaltma *", "Görev Adı *", "Bağlı Olduğu Görev Kodu", "Görev Ailesi", "Seviye", "SGK Meslek Kodu", "SGK Kodu Yeterli mi (E/H)", "SGK Notu"];
  const TANIM_B = ["Görev Kodu *", "Amaç", "Nitelikler", "Çalışma Koşulları", "Hazırlayan", "Madde Türü *", "Madde Metni *"];
  const orgDosya = (birimler: (string | number)[][], gorevler: (string | number)[][], tanim: (string | number)[][]) => xlsx([
    { ad: "Birimler", basliklar: BIRIM_B, satirlar: birimler }, { ad: "Görevler", basliklar: GOREV_B, satirlar: gorevler }, { ad: "Görev Tanımı", basliklar: TANIM_B, satirlar: tanim },
  ]);
  const gecerliOrg = () => orgDosya(
    [["LD", "", "Lojistik ve Depo", "MM-1", "", ""], ["TT", "LD", "Transfer ve Tasnif", "", "", ""], ["IK", "", "İnsan Kaynakları", "", "", ""], ["XX", "", "Örnek satır", "", "", "ÖRNEK"]],
    [["D-LD", "MUD", "Depo Müdürü", "", "Yönetim", "YONETIM", "", "H", ""], ["TT", "OPR", "Tasnif Operatörü", "LD-MUD", "Operasyon", "OPERASYON", 9333.01, "E", ""]],
    [["LD-OPR", "Tasnifi sağlamak", "", "", "Hazırlayan A", "GOREV", "Gelen kolileri tasnif eder."], ["LD-OPR", "", "", "", "", "SORUMLULUK", "Tasnif hatalarından sorumludur."]],
  );

  it("şablon indirilir; olduğu gibi yüklenirse örnek satırlar atlanır", async () => {
    const s = await tamam(admin, "org:sablon");
    expect(s.dosyaAdi).toMatch(/\.xlsx$/);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(s.veri, "base64") as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Birimler", "Görevler", "Görev Tanımı", "Açıklama"]);
    expect(wb.getWorksheet("Birimler")!.rowCount).toBeGreaterThan(2);       // başlık + örnek satırlar
    const o = await tamam(admin, "org:excelOnizle", await yukle(admin, "org", Buffer.from(s.veri, "base64")), fX);
    expect(o.satirlar).toEqual([]); expect(o.ozet).toEqual({ yeni: 0, guncellenen: 0, ayni: 0, hata: 0 });
    const t = await tamam(admin, "isa:sablon");
    const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(Buffer.from(t.veri, "base64") as unknown as ArrayBuffer);
    expect(wb2.worksheets.map((w) => w.name)).toEqual(["Süreçler", "Threadler", "Pipeline", "Açıklama"]);
  });

  it("önizleme hiçbir şey yazmaz; hata varsa uygulama da yazmaz (hep ya da hiç)", async () => {
    const hatali = await orgDosya(
      [["LD", "", "Lojistik ve Depo", "", "", ""], ["TT", "YOK", "Üst departmanı olmayan", "", "", ""]], [], []);
    const id = await yukle(admin, "org", hatali);
    const o = await tamam(admin, "org:excelOnizle", id, fX);
    expect(o.ozet).toMatchObject({ yeni: 1, hata: 1 });
    expect(o.satirlar.find((x: any) => x.durum === "HATA").mesaj).toMatch(/Departman bulunamadı/);
    expect((await sql("SELECT count(*)::int AS n FROM org_birim"))[0].n).toBe(0);
    const u = await tamam(admin, "org:excelUygula", id, fX);
    expect(u.uygulandi).toBe(false);
    expect((await sql("SELECT count(*)::int AS n FROM org_birim"))[0].n).toBe(0);
    expect((await sql("SELECT count(*)::int AS n FROM org_kod_sayac"))[0].n).toBe(0);
  });

  it("geçerli dosya: önizleme → uygula; kodlar kısaltmadan üretilir, görev tanımı TASLAK gelir", async () => {
    const id = await yukle(admin, "org", await gecerliOrg());
    const o = await tamam(admin, "org:excelOnizle", id, fX);
    expect(o.satirlar.filter((x: any) => x.durum === "HATA"), JSON.stringify(o.satirlar)).toEqual([]);
    expect(o.ozet).toEqual({ yeni: 6, guncellenen: 0, ayni: 0, hata: 0 });   // 3 birim + 2 görev + 1 görev tanımı; ÖRNEK satırı yok sayıldı
    expect((await sql("SELECT count(*)::int AS n FROM org_birim"))[0].n).toBe(0);
    const u = await tamam(admin, "org:excelUygula", id, fX);
    expect(u.uygulandi).toBe(true);
    expect((await sql("SELECT kod, tip FROM org_birim ORDER BY kod")).map((r: any) => `${r.kod}:${r.tip}`)).toEqual(["D-IK:DEPARTMAN", "D-LD:DEPARTMAN", "D-LD-TT:BIRIM"]);
    expect((await sql("SELECT kod, sgk_meslek_kodu, sgk_yeterli FROM org_gorev ORDER BY kod")).map((r: any) => [r.kod, r.sgk_meslek_kodu, r.sgk_yeterli]))
      .toEqual([["LD-MUD", null, 0], ["LD-OPR", "9333.01", 1]]);
    expect((await sql("SELECT g.kod AS bagli FROM org_gorev o JOIN org_gorev g ON g.id = o.bagli_gorev_id WHERE o.kod = 'LD-OPR'"))[0].bagli).toBe("LD-MUD");
    const t = await sql("SELECT surum, durum, hazirlayan FROM org_gorev_tanimi");
    expect(t).toEqual([{ surum: 1, durum: "TASLAK", hazirlayan: "Hazırlayan A" }]);
    expect((await sql("SELECT kod FROM org_gorev_madde ORDER BY sira")).map((r: any) => r.kod)).toEqual(["G-LD-OPR-01", "G-LD-OPR-02"]);
    expect((await sql("SELECT count(*)::int AS n FROM denetim_izi WHERE olay = 'ORG_EXCEL_UYGULA'"))[0].n).toBe(1);
  });

  it("aynı dosya ikinci kez: hepsi AYNI (çoğaltmaz); değişen ad GÜNCELLE; boş hücre mevcut değeri korur", async () => {
    const o = await tamam(admin, "org:excelUygula", await yukle(admin, "org", await gecerliOrg()), fX);
    expect(o.uygulandi).toBe(false);   // değişiklik yok → yazılacak bir şey yok
    expect(o.ozet).toEqual({ yeni: 0, guncellenen: 0, ayni: 6, hata: 0 });
    expect((await sql("SELECT count(*)::int AS n FROM org_birim"))[0].n).toBe(3);
    const d = await orgDosya(
      [["LD", "", "Lojistik, Depo ve Dağıtım", "", "", ""]],      // maliyet merkezi boş → MM-1 korunmalı
      [["TT", "OPR", "Tasnif Uzmanı", "", "", "", "", "", ""]],     // seviye/SGK/bağlı görev boş → korunmalı
      []);
    const u = await tamam(admin, "org:excelUygula", await yukle(admin, "org", d), fX);
    expect(u.uygulandi).toBe(true); expect(u.ozet).toMatchObject({ yeni: 0, guncellenen: 2, hata: 0 });
    expect((await sql("SELECT ad, maliyet_merkezi_kodu FROM org_birim WHERE kod = 'D-LD'"))[0]).toEqual({ ad: "Lojistik, Depo ve Dağıtım", maliyet_merkezi_kodu: "MM-1" });
    const g = (await sql("SELECT ad, seviye, sgk_meslek_kodu, bagli_gorev_id FROM org_gorev WHERE kod = 'LD-OPR'"))[0];
    expect(g).toMatchObject({ ad: "Tasnif Uzmanı", seviye: "OPERASYON", sgk_meslek_kodu: "9333.01" }); expect(g.bagli_gorev_id).not.toBeNull();
    expect((await sql("SELECT count(*)::int AS n FROM org_birim"))[0].n).toBe(3);
  });

  it("görev tanımı: TASLAK güncellenir; yürürlüğe girmiş sürümün değişen içeriği yeni TASLAK açar", async () => {
    const tanim = (metin: string) => orgDosya([], [], [["LD-OPR", "", "", "", "", "GOREV", metin]]);
    const u1 = await tamam(admin, "org:excelUygula", await yukle(admin, "org", await tanim("Yalnız tek madde.")), fX);
    expect(u1.satirlar[0]).toMatchObject({ durum: "GUNCELLE", kod: "GT-LD-OPR/v1" });
    expect((await sql("SELECT count(*)::int AS n FROM org_gorev_madde"))[0].n).toBe(1);
    const tid = (await sql("SELECT id FROM org_gorev_tanimi"))[0].id;
    await sql("UPDATE org_gorev_tanimi SET durum = 'YURURLUKTE', onaylayan = 'Onaylayan A' WHERE id = $1", [tid]);
    const u2 = await tamam(admin, "org:excelUygula", await yukle(admin, "org", await tanim("Yürürlük sonrası değişen madde.")), fX);
    expect(u2.satirlar[0]).toMatchObject({ durum: "YENI", kod: "GT-LD-OPR/v2" });
    expect((await sql("SELECT surum, durum FROM org_gorev_tanimi ORDER BY surum")).map((r: any) => `${r.surum}:${r.durum}`)).toEqual(["1:YURURLUKTE", "2:TASLAK"]);
  });

  it("iş analizi: süreç, thread (madde kodu ve gölge iş), pipeline; ikinci yükleme çoğaltmaz", async () => {
    const madde = (await sql("SELECT m.kod FROM org_gorev_madde m JOIN org_gorev_tanimi t ON t.id = m.tanim_id WHERE t.surum = 1"))[0].kod as string;
    const dosya = () => xlsx([
      { ad: "Süreçler", basliklar: ["Birim Kodu *", "Süreç Adı *", "Grup", "Süreç Sahibi Görev Kodu"], satirlar: [["D-LD-TT", "Gelen Mal Kabul", "Depo", "LD-MUD"]] },
      { ad: "Threadler", basliklar: ["Süreç (Kod veya Ad) *", "Görev Kodu *", "Alıcı Görev Kodu", "Görev Maddesi Kodu", "Thread Adı *", "Çıktı Birimi *", "Standart Süre (dk) *", "Aylık Hacim *", "Sınıf *", "Otomasyon *"],
        satirlar: [["Gelen Mal Kabul", "LD-OPR", "LD-MUD", madde, "Koli sayımı", "koli", "3", "12000", "KD", "ORTA"], ["P-LD-01", "LD-OPR", "", "", "Tutanak", "tutanak", "10", "1,5", "IG", "YUKSEK"]] },
      { ad: "Pipeline", basliklar: ["Pipeline Adı *", "Başlangıç Tetiği", "Bitiş Çıktısı", "Adım Etiketi *", "Thread Kodu", "Birim Kodu", "Bekleme (saat)"],
        satirlar: [["Mal girişi", "Araç gelir", "Raf", "Boşaltma", "", "D-LD-TT", 0], ["Mal girişi", "", "", "Sayım", "P-LD-01-T01", "D-LD", 2]] },
    ]);
    const o = await tamam(admin, "isa:excelOnizle", await yukle(admin, "isa", await dosya()), fX);
    expect(o.ozet).toEqual({ yeni: 4, guncellenen: 0, ayni: 0, hata: 0 });
    expect((await sql("SELECT count(*)::int AS n FROM isa_surec"))[0].n).toBe(0);
    const u = await tamam(admin, "isa:excelUygula", await yukle(admin, "isa", await dosya()), fX);
    expect(u.uygulandi).toBe(true);
    expect((await sql("SELECT kod FROM isa_surec"))[0].kod).toBe("P-LD-01");
    expect((await sql("SELECT kod, madde_id IS NULL AS golge, std_dk, aylik_hacim FROM isa_thread ORDER BY kod")).map((r: any) => [r.kod, r.golge, Number(r.std_dk), Number(r.aylik_hacim)]))
      .toEqual([["P-LD-01-T01", false, 3, 12000], ["P-LD-01-T02", true, 10, 1.5]]);
    const adimlar = await sql("SELECT sira, etiket, bekleme_saat FROM isa_pipeline_adim ORDER BY sira");
    expect(adimlar.map((a: any) => [a.sira, a.etiket, Number(a.bekleme_saat)])).toEqual([[1, "Boşaltma", 0], [2, "Sayım", 2]]);
    const ikinci = await tamam(admin, "isa:excelOnizle", await yukle(admin, "isa", await dosya()), fX);
    expect(ikinci.ozet).toEqual({ yeni: 0, guncellenen: 0, ayni: 4, hata: 0 });
    expect((await sql("SELECT count(*)::int AS n FROM isa_thread"))[0].n).toBe(2);
    expect((await sql("SELECT count(*)::int AS n FROM isa_pipeline"))[0].n).toBe(1);
  });

  it("izin ve firma sınırı: görüntüleyici içe aktaramaz; başka firmanın dosyası kullanılamaz", async () => {
    const dosya = await orgDosya([["ZZ", "", "Yetkisiz", "", "", ""]], [], []);
    const r = await fetch(`${taban}/api/yukle?amac=org&ad=a.xlsx&firmaId=${fX}`, { method: "POST", headers: { authorization: `Bearer ${goruntuleyici}`, "content-length": String(dosya.length) }, body: dosya as unknown as BodyInit });
    expect(r.status).toBe(403);
    const id = await yukle(admin, "org", dosya, fY);
    const y = await rpc(goruntuleyici, "org:excelOnizle", id, fX);
    expect([403, 404]).toContain(y.durum);
    expect((await rpc(goruntuleyici, "org:sablon")).durum).toBe(200);   // okuma izni olan şablonu indirebilir
    expect((await rpc(goruntuleyici, "isa:excelUygula", id, fX)).durum).toBe(403);
  });

  it("grup geneli (firmaId: null) Excel aktarımı: yeni seviyeler ve eski YONETIM uyumluluğu", async () => {
    const dosya = await orgDosya(
      [["OZ", "", "Özel Grup", "", "", ""]],
      [
        ["D-OZ", "GM", "Genel Müdür", "", "", "UST_YONETIM", "", "", ""],
        ["D-OZ", "YN", "Eski Yönetim", "", "", "YONETIM", "", "", ""],
        ["D-OZ", "KU", "Kıdemli", "", "", "KIDEMLI_UZMAN", "", "", ""],
        ["D-OZ", "SY", "Özel Görev", "", "", "OZEL", "4110.08", "H", ""],
      ],
      [],
    );
    const u = await tamam(admin, "org:excelUygula", await yukle(admin, "org", dosya, null), null);
    expect(u.uygulandi).toBe(true);
    expect(u.ozet).toEqual({ yeni: 5, guncellenen: 0, ayni: 0, hata: 0 });
    expect((await sql("SELECT kod, seviye FROM org_gorev WHERE firma_id IS NULL ORDER BY kod")).map((r: any) => [r.kod, r.seviye]))
      .toEqual([["OZ-GM", "UST_YONETIM"], ["OZ-KU", "KIDEMLI_UZMAN"], ["OZ-SY", "OZEL"], ["OZ-YN", "YONETICI"]]);
  });
});
