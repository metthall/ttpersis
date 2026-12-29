/**
 * SGK iş göremezlik raporları (göç 0047): klasördeki PDF'ler artımlı okunur, aynı rapor çift satır olmaz, TC ile kişi eşleşir, firma kapsamı ve izin.
 * Veriler UYDURMADIR (TC'ler ve adlar örnektir); gerçek rapor testlere girmez. Python işçisi (pypdf + reportlab) gerekir.
 */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { izinAraligi } from "../src/rpc/sgk-rapor.js";
import { kaynakCek, kaynakIscisi } from "../src/kaynak/motor.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { venvPython } from "../src/cikti/isci.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { rolIzinleri } from "./yetki-yardimci.js";
import { execFileSync } from "node:child_process";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PAROLA = "Sifre-Deneme-4471";

/** Python/reportlab ile uydurma rapor PDF'i (her rapor ayrı sayfa). */
function pdfYaz(yol: string, raporlar: Array<{ tc: string; ad: string; takip: string; sira: number; bas: string; bit: string }>): void {
  const kod = `
import json,sys
from reportlab.pdfgen import canvas
r=json.loads(sys.argv[2]); c=canvas.Canvas(sys.argv[1])
for x in r:
    c.drawString(60,800,"IS GOREMEZLIK RAPORU"); y=770
    for e,d in [("TC Kimlik No:",x["tc"]),("Ad Soyad:",x["ad"]),("Rapor Takip No:",x["takip"]),("Rapor Sira No:",x["sira"]),("Tesis Kodu:","12345678"),("Brans Kodu:","2600"),("Poliklinik Tarihi:",x["bas"]),("Ekrana Dustugu Tarih:",x["bas"]),("Vaka:","HASTALIK"),("Rapor Durumu:","CALISIR"),("Hastane Yatis Tarihi:","0001-01-01"),("Hastane Cikis Tarihi:","0001-01-01"),("Ayakta Baslama Tarihi:",x["bas"]),("Ayakta Bitis Tarihi:",x["bit"])]:
        c.drawString(60,y,e); c.drawString(240,y,str(d)); y-=18
    c.showPage()
c.save()`;
  execFileSync(process.env.TT_PYTHON ?? venvPython() ?? "python3", ["-c", kod, yol, JSON.stringify(raporlar)]);
  const t = new Date(Date.now() - 60_000); utimesSync(yol, t, t);   // durulma süresi geçmiş
}

describe.skipIf(!process.env.TT_DB_PASSWORD)("SGK raporlu günler", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", okur = "", baska = "", izinsiz = "", kok = "", dis = "";
  const sema = `t_sgk_${Date.now().toString(36)}`, eskiKok = process.env.TT_VERI_KLASOR;
  let fA = 0, fB = 0, kid = 0;
  const http = async (yontem: string, yol: string, bearer?: string, govde?: unknown) => {
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { ...(govde === undefined ? {} : { "content-type": "application/json" }), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text(); return { durum: r.status, json: m ? JSON.parse(m) : null };
  };
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  async function kullanici(ad: string, rol: string, izinler: string[], firmalar: number[]): Promise<string> {
    await havuz.query("INSERT INTO rol (kod, ad) VALUES ($1, $1) ON CONFLICT DO NOTHING", [rol]);
    await rolIzinleri(havuz, rol, izinler);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    kok = mkdtempSync(join(tmpdir(), "sgk-")); dis = mkdtempSync(join(tmpdir(), "sgkdis-"));
    process.env.TT_VERI_KLASOR = kok; process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(dis, "anahtar"); mkdirSync(join(kok, "SGK"));
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const ayar = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar, isci: { cagir: async () => ({}), durdur: () => undefined } as never });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const firma = async (kod: string) => Number((await havuz.query("INSERT INTO firma (kod, unvan) VALUES ($1, 'Örnek ' || $1) RETURNING id", [kod])).rows[0].id);
    fA = await firma("SA"); fB = await firma("SB");
    const sube = async (f: number) => Number((await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1, '1', 'Merkez') RETURNING id", [f])).rows[0].id);
    const personel = async (f: number, tc: string, ad: string) => havuz.query("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris) VALUES ($1, $2, $3, 'Örnek', $4, '2025-01-01')", [f, await sube(f), ad, tc]);
    await personel(fA, "10000000146", "Ayşe"); await personel(fB, "20000000046", "Bora");
    const ilk = (await ilkYoneticiOlustur(havuz, ayar))!, g = await http("POST", "/api/oturum", undefined, ilk);
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    okur = await kullanici("okur", "SGKOKUR", ["sgkrapor.oku", "alan.tc", "kaynak.oku"], [fA]);
    baska = await kullanici("baska", "SGKOKUR", ["sgkrapor.oku", "alan.tc", "kaynak.oku"], [fB]);
    izinsiz = await kullanici("izinsiz", "SGKYOK", ["kaynak.oku"], [fA]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    kaynakIscisi().durdur(); delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
    if (eskiKok === undefined) delete process.env.TT_VERI_KLASOR; else process.env.TT_VERI_KLASOR = eskiKok;
    for (const k of [kok, dis]) if (k) rmSync(k, { recursive: true, force: true });
  });
  const raporlar = async (b = admin, suzgec: unknown = {}) => { const r = await rpc(b, "sgkrapor:liste", suzgec); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc.satirlar as Array<Record<string, any>>; };

  it("kaynak tanımlanır, PDF'ler okunur; boş SGK tarihi (0001-01-01) boş kalır", async () => {
    const k = await rpc(admin, "vk:kaydet", { ad: "SGK raporları", hedef: "sgk_rapor", klasor: "SGK", desen: "*", firmaId: null, aciklama: null, aktif: true, siklikDk: 5 });
    expect(k.durum, JSON.stringify(k.json)).toBe(200); kid = k.json.sonuc;
    pdfYaz(join(kok, "SGK", "a.pdf"), [{ tc: "10000000146", ad: "AYSE ORNEK", takip: "100000000000001111", sira: 1, bas: "2026-11-03", bit: "2026-11-09" }]);
    pdfYaz(join(kok, "SGK", "b.pdf"), [{ tc: "20000000046", ad: "BORA ORNEK", takip: "100000000000002222", sira: 1, bas: "2026-11-10", bit: "2026-11-12" }, { tc: "30000000046", ad: "KARTSIZ KISI", takip: "100000000000003333", sira: 2, bas: "2026-11-20", bit: "2026-11-21" }]);
    writeFileSync(join(kok, "SGK", "notlar.txt"), "x");     // PDF/resim değil: izlenmez
    await kaynakCek(havuz, kid);
    const t = await raporlar();
    expect(t.map((r) => [r.tc, r.baslama, r.bitis, r.gun, r.yatis, r.cikis])).toEqual([
      ["30000000046", "2026-11-20", "2026-11-21", 2, null, null], ["20000000046", "2026-11-10", "2026-11-12", 3, null, null], ["10000000146", "2026-11-03", "2026-11-09", 7, null, null]]);
    expect(t.find((r) => r.tc === "10000000146")!.personel.map((p: any) => p.ad)).toEqual(["Ayşe Örnek"]);
    expect(t.find((r) => r.tc === "30000000046")!.personel).toEqual([]);
  }, 60_000);

  it("artımlı: yeni dosya eklenir, okunmuş dosya yeniden okunmaz, aynı rapor ikinci kez gelirse çift satır olmaz", async () => {
    const once = (await havuz.query("SELECT id, okundu FROM veri_kaynagi_dosya WHERE okundu IS NOT NULL ORDER BY id")).rows;
    expect(once).toHaveLength(2);
    pdfYaz(join(kok, "SGK", "a-kopya.pdf"), [{ tc: "10000000146", ad: "AYSE ORNEK", takip: "100000000000001111", sira: 1, bas: "2026-11-03", bit: "2026-11-09" }]);   // aynı rapor, başka dosya adı
    pdfYaz(join(kok, "SGK", "c.pdf"), [{ tc: "10000000146", ad: "AYSE ORNEK", takip: "100000000000004444", sira: 1, bas: "2026-12-01", bit: "2026-12-02" }]);
    await kaynakCek(havuz, kid);
    expect(await raporlar()).toHaveLength(4);
    const sonra = (await havuz.query("SELECT id, okundu FROM veri_kaynagi_dosya WHERE id = ANY($1::bigint[]) ORDER BY id", [once.map((x) => x.id)])).rows;
    expect(sonra.map((x) => x.okundu.getTime())).toEqual(once.map((x) => x.okundu.getTime()));     // eskiler dokunulmadı
    expect((await havuz.query("SELECT count(*)::int AS n FROM sgk_rapor WHERE takip_no = '100000000000001111'")).rows[0].n).toBe(1);
    const dosya = (await rpc(admin, "sgkrapor:dosyalar")).json.sonuc as Array<{ ad: string; not: string | null; rapor: number }>;
    expect(dosya.find((d) => d.ad === "a-kopya.pdf")).toMatchObject({ not: null, rapor: 0 });      // zaten kayıtlı: yeni satır yok
    expect((await havuz.query("SELECT son_bilgi FROM veri_kaynagi WHERE id = $1", [kid])).rows[0].son_bilgi).toMatch(/Yeni dosya yok|yeni rapor/);
  }, 60_000);

  it("tanınmayan dosya sorun olarak işaretlenir, tekrar tekrar okunmaz; yeniden dene sıfırlar", async () => {
    writeFileSync(join(kok, "SGK", "bos.pdf"), "%PDF-1.4 bozuk"); const t = new Date(Date.now() - 60_000); utimesSync(join(kok, "SGK", "bos.pdf"), t, t);
    await kaynakCek(havuz, kid);
    let d = (await rpc(admin, "sgkrapor:dosyalar")).json.sonuc as Array<{ ad: string; not: string | null }>;
    expect(d.find((x) => x.ad === "bos.pdf")!.not).toMatch(/OKUNAMADI|TANINMADI/);
    expect((await rpc(admin, "sgkrapor:yenidenOku", kid)).json.sonuc).toBe(1);
    d = (await rpc(admin, "sgkrapor:dosyalar")).json.sonuc;
    expect(d.find((x) => x.ad === "bos.pdf")!.not).toMatch(/OKUNAMADI|TANINMADI/);                    // yine okunamadı ama döngüye girmedi
  }, 60_000);

  it("izin ve firma kapsamı: firmasız kullanıcı yalnız kendi firmasının kişilerini görür; eşleşmeyeni yalnız tüm firma yetkilisi", async () => {
    expect((await raporlar(okur)).map((r) => r.tc).sort()).toEqual(["10000000146", "10000000146"]);
    expect((await raporlar(baska)).map((r) => r.tc)).toEqual(["20000000046"]);
    expect((await raporlar(admin, { eslesmeyen: true })).map((r) => r.tc)).toEqual(["30000000046"]);
    expect((await raporlar(admin, { bas: "2026-12-01" })).map((r) => r.takipNo)).toEqual(["100000000000004444"]);
    expect((await rpc(izinsiz, "sgkrapor:liste")).durum).toBe(403);
    expect((await rpc(okur, "sgkrapor:yenidenOku", kid)).durum).toBe(403);       // kaynak.isle yok
  });

  it("SGK kaynağının dosyası aktarım ekranında açılamaz; önceden veri_kaynagi_veri yazılmaz", async () => {
    expect((await havuz.query("SELECT count(*)::int AS n FROM veri_kaynagi_veri WHERE kaynak_id = $1", [kid])).rows[0].n).toBe(0);
    const d = (await havuz.query("SELECT id FROM veri_kaynagi_dosya WHERE kaynak_id = $1 LIMIT 1", [kid])).rows[0].id;
    expect((await rpc(admin, "vk:durum", Number(d), "ISLENDI")).durum).toBe(409);
  });

  it("klasör penceresi: boş 'dosyalar' listesiyle listeleme/test hata vermez, SGK kaynağı boş listeyle kaydedilir", async () => {
    // pencere, form yarımken (tür Klasör, dosyalar: [] ya da hedef sonradan seçilmiş) listeleme ve bağlantı denemesi gönderir
    const form = (hedef: string | null, ayar: Record<string, unknown>) => ({ ad: "Yeni kaynak", tur: "KLASOR", hedef, klasor: "SGK", desen: "*", firmaId: null, aciklama: null, aktif: true, siklikDk: 5, ayar: { sayfa: null, baslikSatiri: 1, gizliSutunlar: [], kullanici: "kullanici", ...ayar } });
    for (const hedef of ["sgk_rapor", null, "excel"]) for (const dosyalar of [[], null]) {
      const g = form(hedef, { dosyalar });
      const r = await rpc(admin, "vk:gozat", join(kok, "SGK"), g);
      expect(r.durum, `${hedef} ${JSON.stringify(dosyalar)} ${JSON.stringify(r.json)}`).toBe(200);
      expect((r.json.sonuc as Array<{ ad: string }>).some((o) => o.ad === "a.pdf")).toBe(true);
      const y = await rpc(admin, "vk:yapi", g);
      expect(y.durum, JSON.stringify(y.json)).toBe(200);
    }
    // SGK hedefinde kayıt: boş liste yok sayılır; SGK dışı hedefte kayıt yine "en az bir dosya" ister
    const k = await rpc(admin, "vk:kaydet", form("sgk_rapor", { dosyalar: [] }));
    expect(k.durum, JSON.stringify(k.json)).toBe(200); await rpc(admin, "vk:sil", k.json.sonuc);
    expect((await rpc(admin, "vk:kaydet", form("excel", { dosyalar: [] }))).json.mesaj).toMatch(/en az bir dosya/);
  }, 60_000);

  it("izne aktarım: aralık kuralı, önizleme yazmaz, dönem kilidi istenir, tekrar aktarılmaz, çakışma ve eşleşmeyen atlanır", async () => {
    // yeni kural: başlangıç = yatış ?? rapor başlangıcı; bitiş = yazan bitiş olduğu gibi; işbaşı = ertesi gün
    expect(izinAraligi({ yatis: null, baslama: "2026-11-10", bitis: "2026-11-12" })).toEqual({ baslangic: "2026-11-10", bitis: "2026-11-12", isbasi: "2026-11-13", gun: 3 });
    expect(izinAraligi({ yatis: "2026-11-08", baslama: "2026-11-10", bitis: "2026-11-12" })).toMatchObject({ baslangic: "2026-11-08", bitis: "2026-11-12", gun: 5 });
    expect(izinAraligi({ yatis: null, baslama: "2026-11-10", bitis: "2026-11-10" })).toEqual({ baslangic: "2026-11-10", bitis: "2026-11-10", isbasi: "2026-11-11", gun: 1 });
    expect(izinAraligi({ yatis: "2026-11-12", baslama: "2026-11-10", bitis: "2026-11-12" })).toMatchObject({ baslangic: "2026-11-12", bitis: "2026-11-12", gun: 1 });
    expect(izinAraligi({ yatis: "2026-11-13", baslama: "2026-11-10", bitis: "2026-11-12" })).toBeNull();                       // yatış yazan bitişten sonra
    expect(izinAraligi({ yatis: null, baslama: "2026-11-11", bitis: "2026-11-10" })).toBeNull();
    expect(izinAraligi({ yatis: null, baslama: null, bitis: "2026-11-10" })).toBeNull();
    expect(izinAraligi({ yatis: null, baslama: "2026-12-30", bitis: "2027-01-02" })).toMatchObject({ bitis: "2027-01-02", isbasi: "2027-01-03" });   // yıl geçişi

    const idDe = async (takip: string) => Number((await havuz.query("SELECT id FROM sgk_rapor WHERE takip_no = $1", [takip])).rows[0].id);
    const bora = await idDe("100000000000002222"), kartsiz = await idDe("100000000000003333"), ayse = await idDe("100000000000001111");
    const izinSayisi = async () => Number((await havuz.query("SELECT count(*) AS n FROM personel_izni")).rows[0].n);
    expect((await raporlar()).find((r) => r.id === bora)).toMatchObject({ izinBaslangic: "2026-11-10", izinBitis: "2026-11-12", izinGun: 3, izinId: null });

    const onizleme = await rpc(admin, "sgkrapor:izneAktar", [bora, kartsiz], true);
    expect(onizleme.durum, JSON.stringify(onizleme.json)).toBe(200);
    expect(onizleme.json.sonuc.satirlar.map((x: any) => [x.id, x.durum, x.baslangic, x.bitis])).toEqual(expect.arrayContaining([[bora, "HAZIR", "2026-11-10", "2026-11-12"], [kartsiz, "ATLANDI", "2026-11-20", "2026-11-21"]]));
    expect(await izinSayisi()).toBe(0);

    const kilitsiz = await rpc(admin, "sgkrapor:izneAktar", [bora]);
    expect(kilitsiz.durum).toBe(423);                                                                        // dönem düzenleme kilidi gerekli
    expect((await http("POST", "/api/kilit", admin, { firmaId: fB, yil: 2026, ay: 11 })).durum).toBe(200);
    const r = await rpc(admin, "sgkrapor:izneAktar", [bora, kartsiz]);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc).toMatchObject({ eklenen: 1 });
    const izin = (await havuz.query("SELECT tur, baslangic::text AS b, bitis::text AS s, isbasi::text AS i, aciklama FROM personel_izni")).rows;
    expect(izin).toEqual([{ tur: "RAPOR", b: "2026-11-10", s: "2026-11-12", i: "2026-11-13", aciklama: "SGK raporu 100000000000002222/1" }]);
    expect((await raporlar()).find((x) => x.id === bora)!.izinId).not.toBeNull();
    expect((await raporlar()).find((x) => x.id === kartsiz)!.izinId).toBeNull();

    const tekrar = await rpc(admin, "sgkrapor:izneAktar", [bora]);                                          // ikinci kez: çift kayıt yok
    expect(tekrar.json.sonuc.satirlar[0]).toMatchObject({ durum: "ATLANDI", mesaj: expect.stringMatching(/zaten izne aktarılmış/) });
    expect(await izinSayisi()).toBe(1);

    // çakışma: Ayşe'nin 03–08 Kasım izni, 07–08 Kasım'da başka bir izinle çakışır → satır hatası, diğerleri etkilenmez
    await havuz.query("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) SELECT id, 'YILLIK', '2026-11-07', '2026-11-08', 2 FROM personel WHERE tc_kimlik_no = '10000000146'");
    expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 11 })).durum).toBe(200);
    const c = await rpc(admin, "sgkrapor:izneAktar", [ayse]);
    expect(c.json.sonuc.satirlar[0]).toMatchObject({ durum: "HATA", mesaj: expect.stringMatching(/başka bir izin/) });
    expect((await raporlar()).find((x) => x.id === ayse)!.izinId).toBeNull();

    // eski kuralla (bitiş −1) aktarılmış kayıt: listede ESKI_KURAL; önizleme yazmaz; onayla düzeltir; elle değişmiş ve kilitli ay atlanır
    await havuz.query("UPDATE personel_izni SET bitis = '2026-11-11', isbasi = '2026-11-12', gun = 2 WHERE tur = 'RAPOR'");
    expect((await raporlar()).find((x) => x.id === bora)).toMatchObject({ izinDurum: "ESKI_KURAL", izinKayitBitis: "2026-11-11" });
    const dz = await rpc(admin, "sgkrapor:izinDuzelt", [bora], true);
    expect(dz.json.sonuc.satirlar[0]).toMatchObject({ durum: "DUZELTILECEK", bitis: "2026-11-12", eskiBitis: "2026-11-11" });
    expect((await havuz.query("SELECT bitis::text AS s FROM personel_izni WHERE tur = 'RAPOR'")).rows[0].s).toBe("2026-11-11");   // önizleme yazmadı
    expect((await rpc(okur, "sgkrapor:izinDuzelt", [bora], true)).durum).toBe(403);
    await havuz.query("UPDATE personel_izni SET bitis = '2026-11-14', isbasi = '2026-11-15' WHERE tur = 'RAPOR'");                                         // elle değiştirilmiş
    const el = await rpc(admin, "sgkrapor:izinDuzelt", [bora]);
    expect(el.json.sonuc.satirlar[0]).toMatchObject({ durum: "ELLE" });
    expect((await havuz.query("SELECT bitis::text AS s FROM personel_izni WHERE tur = 'RAPOR'")).rows[0].s).toBe("2026-11-14");
    await havuz.query("UPDATE personel_izni SET bitis = '2026-11-11', isbasi = '2026-11-12' WHERE tur = 'RAPOR'");
    const ok = await rpc(admin, "sgkrapor:izinDuzelt", [bora]);
    expect(ok.durum, JSON.stringify(ok.json)).toBe(200);
    expect(ok.json.sonuc).toMatchObject({ eklenen: 1 });
    expect((await havuz.query("SELECT bitis::text AS s, isbasi::text AS i, gun FROM personel_izni WHERE tur = 'RAPOR'")).rows[0]).toMatchObject({ s: "2026-11-12", i: "2026-11-13" });
    expect((await raporlar()).find((x) => x.id === bora)).toMatchObject({ izinDurum: "GUNCEL" });
    expect((await rpc(admin, "sgkrapor:izinDuzelt", [bora])).json.sonuc.satirlar[0]).toMatchObject({ durum: "GUNCEL" });

    // izin silinirse bağ düşer, rapor yeniden aktarılabilir
    await havuz.query("DELETE FROM personel_izni WHERE tur = 'RAPOR'");
    expect((await raporlar()).find((x) => x.id === bora)!.izinId).toBeNull();

    expect((await rpc(okur, "sgkrapor:izneAktar", [ayse])).durum).toBe(403);                                // izin.ekle yok
  }, 60_000);
});
