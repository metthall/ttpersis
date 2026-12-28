import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

// Python işçisi yerine uydurma okuyucu (gerçek kişi/TC yok)
const PUANTAJ = {
  sayfalar: [{ ad: "1-15 Aralık", satir: 4, excelToplamKurus: 0 }],
  satirlar: [
    { sayfa: "1-15 Aralık", tarih: "2026-12-01", ad: "Personel A", yer: "Yer 1", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: null },
    { sayfa: "1-15 Aralık", tarih: "2026-12-02", ad: "Personel A", yer: "Yer 1", giris: "08:30", cikis: "22:00", mesaiSaat: null, excelTutarKurus: null },
    { sayfa: "1-15 Aralık", tarih: "2026-12-01", ad: "Personel B", yer: "Yer 2", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: null },
    { sayfa: "1-15 Aralık", tarih: "2026-12-02", ad: "Personel B", yer: "Yer 2", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: null },
  ],
};
const SGK = {
  donem: "2026-12", belgeCesidi: "01", isyeriSicil: null, unvan: null,
  satirlar: [
    { sno: 1, tc: "10000000146", ad: "Personel", soyad: "A", ucretKurus: 100000, ikramiyeKurus: 0, primGun: 2, eksikGun: 0, girisGg: 0, cikisGg: 0, cikisNedeni: "", eksikGunNedeni: "", meslekKodu: "" },
    { sno: 2, tc: "10000000247", ad: "Personel", soyad: "B", ucretKurus: 100000, ikramiyeKurus: 0, primGun: 3, eksikGun: 0, girisGg: 0, cikisGg: 0, cikisNedeni: "", eksikGunNedeni: "", meslekKodu: "" },
    { sno: 3, tc: "10000000348", ad: "Personel", soyad: "C", ucretKurus: 0, ikramiyeKurus: 0, primGun: 0, eksikGun: 0, girisGg: 0, cikisGg: 0, cikisNedeni: "", eksikGunNedeni: "", meslekKodu: "" },
  ],
};
const FATURA = { faturaNo: "ABC2026000001", tarih: "2026-12-16", alici: "Örnek Firma A A.Ş.", matrahKurus: 1_095_000, kdvOrani: 20, kdvKurus: 219_000, tevkifatYuzde: 90, tevkifatKurus: 197_100, odenecekKurus: 1_116_900 };
const isci = {
  cagir: async (yontem: string) => {
    if (yontem === "taseron.puantaj_oku") return PUANTAJ;
    if (yontem === "taseron.sgk_oku") return SGK;
    if (yontem === "taseron.fatura_oku") return FATURA;
    throw new Error(`beklenmeyen yöntem ${yontem}`);
  },
  durdur: () => undefined,
} as never;

const PARAMETRE = {
  hesapBirimi: "GUN", fiyatlarKurus: { A: 310_000, B: 365_000 },
  mesai: { acik: true, esikCikis: "18:00", saatUcretiKurus: 27_500, yuvarlama: "TAM" },
  haftaSonuCarpan: 1, kdvOrani: 20, tevkifat: { pay: 9, payda: 10 },
};

describe.skipIf(!process.env.TT_PG_PASSWORD)("Taşeron personel takibi — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", gorA = "", gorB = "";
  const sema = `t_tas_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, tf = 0, il = 0, yer1 = 0, yer2 = 0;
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
  async function yukle(b: string, ad: string): Promise<string> {
    const icerik = Buffer.concat([Buffer.from(ad.endsWith(".pdf") ? "%PDF-1.4\n" : [0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=taseron&ad=${ad}`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-length": String(icerik.length) }, body: icerik });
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
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('TA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('TB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    gorA = await kullanici("tas.goruntuleA", "GORUNTULEYICI", [fA]);
    gorB = await kullanici("tas.goruntuleB", "GORUNTULEYICI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("KURULUM: taşeron firma, ilişki, yerler kayit:* ile açılır; yinelenen ilişki reddedilir; başka firmaya ilişki açılamaz", async () => {
    const e = await rpc(admin, "kayit:ekle", "taseron_firma", { ad: "Örnek Taşeron Ltd.", vergi_no: "1234567890" });
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    tf = e.json.sonuc;
    const i = await rpc(admin, "kayit:ekle", "taseron_iliski", { firma_id: fA, taseron_firma_id: tf, hizmet: "Temizlik" });
    expect(i.durum, JSON.stringify(i.json)).toBe(200);
    il = i.json.sonuc;
    expect((await rpc(admin, "kayit:ekle", "taseron_iliski", { firma_id: fA, taseron_firma_id: tf, hizmet: "Temizlik" })).durum).toBeGreaterThanOrEqual(400);
    yer1 = (await rpc(admin, "kayit:ekle", "taseron_yer", { iliski_id: il, ad: "Yer 1", grup: "A" })).json.sonuc;
    yer2 = (await rpc(admin, "kayit:ekle", "taseron_yer", { iliski_id: il, ad: "Yer 2", grup: "B" })).json.sonuc;
    expect(yer1).toBeGreaterThan(0);
    expect((await rpc(admin, "kayit:ekle", "taseron_yer", { iliski_id: il, ad: "Boş grup", grup: "" })).durum).toBe(422);
    const o = (await rpc(admin, "taseron:ozet", fA, "2026-12-01")).json.sonuc;
    expect(o.iliskiler).toHaveLength(1);
    expect(o.iliskiler[0]).toMatchObject({ taseron: "Örnek Taşeron Ltd.", hizmet: "Temizlik", surumSayisi: 0 });
    expect(o.iliskiler[0].yerler.map((y: any) => y.ad)).toEqual(["Yer 1", "Yer 2"]);
  });

  it("SÜRÜM: parametre kaydı tarihten geçerli; hatalı parametre 422; aynı tarih güncellenir", async () => {
    expect((await rpc(admin, "taseron:surumKaydet", { iliskiId: il, gecerliFrom: "2026-12-01", parametre: { ...PARAMETRE, hesapBirimi: "X" } })).durum).toBe(422);
    const a = await rpc(admin, "taseron:surumKaydet", { iliskiId: il, gecerliFrom: "2026-12-01", parametre: PARAMETRE });
    expect(a.durum, JSON.stringify(a.json)).toBe(200);
    const b = await rpc(admin, "taseron:surumKaydet", { iliskiId: il, gecerliFrom: "2026-12-01", parametre: { ...PARAMETRE, kdvOrani: 20 } });
    expect(b.json.sonuc).toBe(a.json.sonuc);
    expect((await rpc(admin, "taseron:ozet", fA, "2026-12-01")).json.sonuc.iliskiler[0]).toMatchObject({ surumSayisi: 1, aktifSurum: "2026-12-01" });
    // teklif dökümü parametrede saklanır; geçersiz tutar reddedilir
    const teklif = { netKurus: 100_000, yolKurus: 0, yemekKurus: 0, kiyafetKurus: 0, isgKurus: 0, digerPersonelKurus: 0, sgkIsciKurus: 0, issizlikIsciKurus: 0, gvKurus: 0, damgaKurus: 0, sgkIsverenKurus: 0, issizlikIsverenKurus: 0, digerGiderKurus: 0, hizmetBedeliYuzde: 14 };
    expect((await rpc(admin, "taseron:surumKaydet", { iliskiId: il, gecerliFrom: "2026-12-01", parametre: { ...PARAMETRE, teklif: { A: { ...teklif, gvKurus: -5 } } } })).durum).toBe(422);
    expect((await rpc(admin, "taseron:surumKaydet", { iliskiId: il, gecerliFrom: "2026-12-01", parametre: { ...PARAMETRE, teklif: { A: teklif } } })).durum).toBe(200);
    expect((await rpc(admin, "taseron:ozet", fA, "2026-12-01")).json.sonuc.surumler[0].parametre.teklif.A).toMatchObject({ netKurus: 100_000, hizmetBedeliYuzde: 14 });
  });

  it("PUANTAJ: yükle → oku → önizle → aktar; tekrar aktarma çoğaltmaz; dönem hesabı kuruşu kuruşuna tutar", async () => {
    expect((await rpc(admin, "taseron:puantajOku", il, "C:\\x.xlsx")).json.hata).toBe("gecersiz-girdi");
    const o = (await rpc(admin, "taseron:puantajOku", il, await yukle(admin, "puantaj.xlsx"))).json.sonuc;
    expect(o.onizleme).toMatchObject({ satir: 4, bas: "2026-12-01", bit: "2026-12-02", mevcutSatir: 0 });
    expect(o.onizleme.yerler.map((y: any) => [y.ad, y.yerId, y.grup])).toEqual([["Yer 1", yer1, "A"], ["Yer 2", yer2, "B"]]);
    expect(o.onizleme.kisiler).toEqual([{ ad: "Personel A", gun: 2, var: false }, { ad: "Personel B", gun: 2, var: false }]);
    const eslesme = o.onizleme.yerler.map((y: any) => ({ ad: y.ad, yerId: y.yerId, grup: y.grup }));
    const s = (await rpc(admin, "taseron:puantajAktar", il, o.anahtar, eslesme)).json.sonuc;
    expect(s).toEqual({ yazilan: 4, yeniKisi: 2, yeniYer: 0, silinen: 0 });
    // aynı dosya ikinci kez: çoğaltmaz (Excel kaynaklı satırlar yerine yazılır)
    const o2 = (await rpc(admin, "taseron:puantajOku", il, await yukle(admin, "puantaj.xlsx"))).json.sonuc;
    expect(o2.onizleme.mevcutSatir).toBe(4);
    expect((await rpc(admin, "taseron:puantajAktar", il, o2.anahtar, eslesme)).json.sonuc).toEqual({ yazilan: 4, yeniKisi: 0, yeniYer: 0, silinen: 4 });
    expect((await sql("SELECT COUNT(*)::int AS n FROM taseron_puantaj"))[0].n).toBe(4);
    expect((await rpc(admin, "taseron:puantajAktar", il, "yok|x|1", eslesme)).json.hata).toBe("dosya-yeniden-okunmali");

    const d = (await rpc(admin, "taseron:donem", il, "2026-12-01")).json.sonuc;
    // A: 2 gün × 3.100 + 4 saat mesai × 275 ; B: 2 gün × 3.650
    expect(d.hesap).toMatchObject({ toplamGun: 4, gunTutarKurus: 310_000 * 2 + 365_000 * 2, mesaiTutarKurus: 4 * 27_500, matrahKurus: 1_350_000 + 110_000 - 0 });
    expect(d.satirlar).toHaveLength(4);
    expect(d.fatura).toBeNull();
    expect((await rpc(admin, "taseron:donem", il, "2026-12-03")).json.hata).toBe("gecersiz-girdi");
  });

  it("FATURA: dönem 15 günlük; faturaOku okur; kaydet → özet fark; güncelle/sil; denetim izi", async () => {
    const f = (await rpc(admin, "taseron:faturaOku", await yukle(admin, "fatura.pdf"))).json.sonuc;
    expect(f.fatura).toMatchObject({ faturaNo: "ABC2026000001", matrahKurus: 1_095_000 });
    const girdi = { iliskiId: il, bas: "2026-12-01", bit: "2026-12-15", faturaNo: f.fatura.faturaNo, tarih: "2026-12-16", matrahKurus: 1_095_000, kdvKurus: 219_000, tevkifatKurus: 197_100, odenecekKurus: 1_116_900 };
    expect((await rpc(admin, "taseron:faturaKaydet", { ...girdi, bit: "2026-12-14" })).durum).toBe(422);
    const id = (await rpc(admin, "taseron:faturaKaydet", girdi)).json.sonuc;
    expect((await rpc(admin, "taseron:faturaKaydet", { ...girdi, faturaNo: "X2" })).json.sonuc).toBe(id);     // aynı dönem: güncelle
    expect((await rpc(admin, "taseron:faturalar", il)).json.sonuc).toHaveLength(1);
    const d = (await rpc(admin, "taseron:donem", il, "2026-12-01")).json.sonuc;
    expect(d.fatura.faturaNo).toBe("X2");
    expect(d.fark).toMatchObject({ matrahKurus: 1_095_000 - d.hesap.matrahKurus });
    const ozet = (await rpc(admin, "taseron:ozet", fA, "2026-12-01")).json.sonuc;
    expect(ozet.donemler[0]).toMatchObject({ iliskiId: il, gun: 4, kisi: 2 });
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='taseron_fatura' ORDER BY id")).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE"]);
    expect((await rpc(admin, "taseron:faturaSil", id)).durum).toBe(200);
    expect((await rpc(admin, "taseron:faturalar", il)).json.sonuc).toEqual([]);
  });

  it("SGK: PDF oku+kaydet; tekrar yerine yazar; mutabakat farkı ve 0 günlü satırı ayırır", async () => {
    const r = (await rpc(admin, "taseron:sgkOku", tf, await yukle(admin, "hizmet.pdf"))).json.sonuc;
    expect(r).toMatchObject({ donem: "2026-12", belgeCesidi: "01", satir: 3 });
    expect((await rpc(admin, "taseron:sgkOku", tf, await yukle(admin, "hizmet.pdf"))).json.sonuc.satir).toBe(3);
    expect((await sql("SELECT COUNT(*)::int AS n FROM taseron_sgk_liste"))[0].n).toBe(1);
    const m = (await rpc(admin, "taseron:sgkMutabakat", il, "2026-12")).json.sonuc;
    const durum = Object.fromEntries(m.satirlar.map((s: any) => [s.ad, s.durum]));
    expect(durum).toEqual({ "Personel A": "UYUMLU", "Personel B": "SGK_FAZLA" });
    expect(m.ozet).toMatchObject({ uyumlu: 1, fark: 1, sifirGun: 1 });
  });

  it("YETKİ ve FİRMA KAPSAMI: görüntüleyici okur ama yazamaz/yükleyemez; başka firmanın kullanıcısı göremez", async () => {
    expect((await rpc(gorA, "taseron:ozet", fA, "2026-12-01")).durum).toBe(200);
    expect((await rpc(gorA, "taseron:donem", il, "2026-12-01")).durum).toBe(200);
    expect((await rpc(gorA, "taseron:faturaKaydet", { iliskiId: il, bas: "2026-12-01", bit: "2026-12-15", matrahKurus: 1, kdvKurus: 0, tevkifatKurus: 0, odenecekKurus: 1 })).durum).toBe(403);
    expect((await rpc(gorA, "kayit:ekle", "taseron_yer", { iliski_id: il, ad: "Yetkisiz", grup: "A" })).durum).toBe(403);
    const y = await fetch(`${taban}/api/yukle?amac=taseron&ad=x.pdf`, { method: "POST", headers: { authorization: `Bearer ${gorA}`, "content-length": "5" }, body: "%PDF-" });
    expect(y.status).toBe(403);
    // başka firma
    expect((await rpc(gorB, "taseron:ozet", fA, "2026-12-01")).durum).toBe(403);
    expect((await rpc(gorB, "taseron:donem", il, "2026-12-01")).durum).toBe(403);
    expect((await rpc(gorB, "taseron:sgkMutabakat", il, "2026-12")).durum).toBe(403);
    expect((await rpc(gorB, "kayit:liste", "taseron_yer", { iliski_id: il })).json.sonuc).toEqual([]);
    expect((await rpc(gorB, "kayit:liste", "taseron_puantaj")).json.sonuc).toEqual([]);
    expect((await rpc(gorB, "kayit:liste", "taseron_firma")).json.sonuc).toEqual([]);
    expect((await rpc(gorA, "kayit:liste", "taseron_personel", { taseron_firma_id: tf })).json.sonuc).toHaveLength(2);
    expect((await rpc(gorB, "kayit:liste", "taseron_personel")).json.sonuc).toEqual([]);
  });

  it("PERSONEL: taşeron personeli kaydet; aynı ad ikinci kez 409; TC 11 hane", async () => {
    const id = (await rpc(admin, "taseron:personelKaydet", { taseronFirmaId: tf, adSoyad: "Personel C", tc: "10000000348" })).json.sonuc;
    expect(id).toBeGreaterThan(0);
    expect((await rpc(admin, "taseron:personelKaydet", { taseronFirmaId: tf, adSoyad: "personel  c" })).durum).toBe(409);
    expect((await rpc(admin, "taseron:personelKaydet", { taseronFirmaId: tf, adSoyad: "Personel D", tc: "123" })).durum).toBe(422);
    expect((await rpc(admin, "taseron:personelKaydet", { id, taseronFirmaId: tf, adSoyad: "Personel C", aktif: false })).json.sonuc).toBe(id);
    expect((await sql("SELECT aktif FROM taseron_personel WHERE id=$1", [id]))[0].aktif).toBe(false);
  });

  it("SİLME: sürüm silinir (denetim izli); ilişki silinince yer/puantaj/fatura/sözleşme gider", async () => {
    const sid = (await sql("SELECT id FROM taseron_surum"))[0].id;
    expect((await rpc(admin, "taseron:surumSil", sid)).durum).toBe(200);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='taseron_surum' ORDER BY id")).map((r: any) => r.islem)).toEqual(["EKLE", "GÜNCELLE", "GÜNCELLE", "SİL"]);
    expect((await rpc(admin, "kayit:sil", "taseron_iliski", il)).durum).toBe(200);
    expect((await sql("SELECT COUNT(*)::int AS n FROM taseron_puantaj"))[0].n).toBe(0);
    expect((await sql("SELECT COUNT(*)::int AS n FROM taseron_yer"))[0].n).toBe(0);
  });
});
