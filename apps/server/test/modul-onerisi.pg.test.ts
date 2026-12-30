/**
 * Modül → bordro sözleşmesi (migration 0028; Prim şartnamesi kabul testleri 14–20): çift gönderim, geri alma, kilitli ay, çakışma ve üstüne yazma,
 * sonradan değişen kalem, şube kilidi (firma-ay birlikte), ay içinde iki dönem; ayrıca yeni sürüm, red, yetki, düzenleme kilidi. Kişi ve tutarlar UYDURMADIR.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, islem, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { kancaKaydet, oner, oneriGeriCek, type ModulOnerisi } from "../src/bordro/modul-onerisi.js";
import { puantajYaz } from "../src/bordro/servis.js";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const KALEM = "TEŞVİK PRİMİ";
const tl = (n: number) => n * 100;
const Y = { kullanici: "test", ip: null };

describe.skipIf(!process.env.TT_DB_PASSWORD)("modül önerisi (uçtan uca)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntule = "";
  const sema = `t_onr_${Date.now().toString(36)}`;
  let firma = 0, sube1 = 0, sube2 = 0, kaynak = 0;
  const p = { A: 0, B: 0, IKI: 0 };
  const kanca: string[] = [];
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
  const oneri = (personelId: number, netKurus: number): ModulOnerisi => ({ firmaId: firma, personelId, yil: 2026, ay: 10, kalem: KALEM, netKurus, dokumBaglantisi: "prim/1" });
  const gonder = (l: ModulOnerisi[], surum = 1, id = kaynak) => islem(havuz, (q) => oner(q, { modul: "test", id, surum }, l, Y));
  const liste = async (durum?: string) => ((await rpc(admin, "oneri:liste", firma, 2026, 10)).json.sonuc as any[]).filter((o) => !durum || o.durum === durum);
  const satirlar = async (pid: number) => ((await rpc(admin, "bordro:getir", firma, 2026, 10)).json.sonuc.satirlar as any[]).filter((x) => x.personelId === pid);
  const kalem = async (pid: number, ad = KALEM) => (await satirlar(pid)).find((x) => x.istihdamId === null)!.puantaj.odemeler[ad] ?? 0;
  const elle = async (pid: number, odemeler: Record<string, number>) => {
    const s = (await satirlar(pid)).find((x) => x.istihdamId === null)!;
    await islem(havuz, (q) => puantajYaz(q, "test", null, firma, 2026, 10, [{ personelId: pid, istihdamId: null, puantaj: { ...s.puantaj, odemeler } }], false));
  };
  const onay = (idler: number[], ustune?: boolean) => rpc(admin, "oneri:onayla", firma, 2026, 10, idler, ...(ustune === undefined ? [] : [ustune]));
  const geri = (idler: number[]) => rpc(admin, "oneri:geriAl", firma, 2026, 10, idler);
  const bekleyenler = async () => (await liste("onerildi")).map((o) => o.id as number);

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    kancaKaydet("test", { onaylandi: async (_q, o) => void kanca.push(`+${o.netKurus}`), geriAlindi: async (_q, o) => void kanca.push(`-${o.netKurus}`) });
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci: { cagir: async () => ({}), durdur: () => undefined } as never });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    firma = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    sube1 = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [firma]))[0].id;
    sube2 = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'02','Şube 2','2') RETURNING id", [firma]))[0].id;
    const ekle = async (ad: string, sube: number, tc: string, giris = "2025-01-05") =>
      (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,$3,'Örnek',$4,4000000,$5) RETURNING id", [firma, sube, ad, giris, tc]))[0].id as number;
    p.A = await ekle("Personel A", sube1, "10000000146");
    p.B = await ekle("Personel B", sube2, "10000000278");
    p.IKI = await ekle("Personel İki", sube1, "10000000380", "2026-10-15");                    // 1–8 Ekim ilk dönem, 15 Ekim'de yeniden giriş
    await sql("INSERT INTO istihdam_gecmisi (personel_id, ise_giris, isten_cikis, cikis_nedeni, sube_id, ucret_kurus) VALUES ($1,'2026-01-05','2026-10-08','04',$2,4000000)", [p.IKI, sube1]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "onr.goruntule", adSoyad: "onr", rol: "HAZIR_YALNIZ_GORUNTULE", firmalar: [firma], tumFirmalar: false });
    const g2 = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "onr.goruntule", parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g2.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    goruntule = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "onr.goruntule", parola: PAROLA })).json.belirtec;
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });
  beforeEach(async () => {
    await sql("DELETE FROM modul_onerisi"); await sql("DELETE FROM bordro_satiri"); await sql("DELETE FROM bordro_donemi");
    kanca.length = 0; kaynak++;
    expect((await http("POST", "/api/kilit", admin, { firmaId: firma, yil: 2026, ay: 10 })).durum).toBeLessThan(300);
  });

  it("14: aynı gönderim ikinci kez kayıt çoğaltmaz", async () => {
    expect(await gonder([oneri(p.A, tl(5_000))])).toBe(1);
    expect(await gonder([oneri(p.A, tl(5_000))])).toBe(0);
    expect(await liste()).toHaveLength(1);
    expect(await kalem(p.A)).toBe(0);                                                           // onaydan önce bordroya yazılmaz
  });
  it("15: onay kaleme yazar, geri alma yalnız prim tutarını kaldırır, modülün kancası çalışır", async () => {
    await elle(p.A, { UGBT: tl(700) });
    await gonder([oneri(p.A, tl(5_000)), oneri(p.B, tl(2_000))]);
    const r = await onay(await bekleyenler());
    expect(r.json.sonuc).toMatchObject({ onaylanan: 2, toplamKurus: tl(7_000), cakisan: [] });
    expect([await kalem(p.A), await kalem(p.B), await kalem(p.A, "UGBT")]).toEqual([tl(5_000), tl(2_000), tl(700)]);
    const a = (await liste("onaylandi")).find((o) => o.personelId === p.A);
    expect((await geri([a.id])).json.sonuc).toEqual({ geriAlinan: 1, degisen: [] });
    expect([await kalem(p.A), await kalem(p.B), await kalem(p.A, "UGBT")]).toEqual([0, tl(2_000), tl(700)]);
    expect(kanca).toEqual([`+${tl(5_000)}`, `+${tl(2_000)}`, `-${tl(5_000)}`]);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo = 'modul_onerisi' AND olay = 'ONERI_ONAYLANDI'"))[0].n).toBeGreaterThanOrEqual(2);
  });
  it("16 ve 19: kilitli aya öneri gönderilmez, onay ve geri alma yapılmaz; bir şube kilitliyse firma-ayın tamamı reddedilir", async () => {
    await gonder([oneri(p.A, tl(5_000)), oneri(p.B, tl(2_000))]);
    const [ilk, ikinci] = await bekleyenler();
    expect((await onay([ilk!])).durum).toBe(200);
    await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1,2026,10,'KİLİTLİ') ON CONFLICT (sube_id, yil, ay, puantaj_no) DO UPDATE SET durum = 'KİLİTLİ'", [sube2]);
    kaynak++;
    await expect(gonder([oneri(p.A, tl(1_000))])).rejects.toMatchObject({ kod: "ay-kilitli" });
    expect((await onay([ikinci!])).durum).toBe(409);
    expect((await geri([ilk!])).durum).toBe(409);
    expect((await liste()).map((o) => o.durum).sort()).toEqual(["onaylandi", "onerildi"]);
  });
  it("17: kalemde başka tutar varsa onay durur; üstüne yazınca önceki değer saklanır ve geri almada döner", async () => {
    await elle(p.A, { [KALEM]: tl(1_000) });
    await gonder([oneri(p.A, tl(5_000)), oneri(p.B, tl(2_000))]);
    const idler = await bekleyenler();
    const r = (await onay(idler)).json.sonuc;
    expect(r.onaylanan).toBe(0);
    expect(r.cakisan).toMatchObject([{ personelId: p.A, mevcutKurus: tl(1_000), yeniKurus: tl(5_000) }]);
    expect([await kalem(p.A), await kalem(p.B)]).toEqual([tl(1_000), 0]);                       // hiçbiri yazılmadı
    expect((await onay(idler, true)).json.sonuc.onaylanan).toBe(2);
    expect(await kalem(p.A)).toBe(tl(5_000));
    expect((await geri([idler[0]!])).json.sonuc.geriAlinan).toBe(1);
    expect(await kalem(p.A)).toBe(tl(1_000));
  });
  it("17b: başka modülün onaylı önerisiyle aynı kalemde, tutar eşit olsa da onay sorar", async () => {
    await islem(havuz, (q) => oner(q, { modul: "test2", id: kaynak, surum: 1 }, [oneri(p.B, tl(3_000))], Y));
    expect((await onay(await bekleyenler())).json.sonuc.onaylanan).toBe(1);
    await gonder([oneri(p.B, tl(3_000))]);
    const r = (await onay(await bekleyenler())).json.sonuc;
    expect([r.onaylanan, r.cakisan.length]).toEqual([0, 1]);
  });
  it("18: onaydan sonra kalem elle değiştirildiyse geri alma o kişiye dokunmaz ve bildirir", async () => {
    await gonder([oneri(p.A, tl(5_000))]);
    const [id] = await bekleyenler();
    await onay([id!]);
    await elle(p.A, { [KALEM]: tl(6_000) });
    expect((await geri([id!])).json.sonuc).toMatchObject({ geriAlinan: 0, degisen: [{ personelId: p.A, mevcutKurus: tl(6_000), yeniKurus: tl(5_000) }] });
    expect(await kalem(p.A)).toBe(tl(6_000));
    expect((await liste())[0].durum).toBe("onaylandi");
  });
  it("20: ay içinde iki dönemi olan kişide tutar yalnız son döneme, bir kez yazılır", async () => {
    await gonder([oneri(p.IKI, tl(3_000))]);
    await onay(await bekleyenler());
    const s = await satirlar(p.IKI);
    expect(s).toHaveLength(2);
    expect(s.map((x) => [x.istihdamId === null, x.puantaj.odemeler[KALEM] ?? 0]).sort()).toEqual([[false, 0], [true, tl(3_000)]]);
  });
  it("yeni sürüm: bekleyen düşer; onaylının yerine geçer, geri alınınca ilk değere döner", async () => {
    await elle(p.A, { [KALEM]: tl(400) });
    await gonder([oneri(p.A, tl(5_000))], 1);
    await onay(await bekleyenler(), true);
    await gonder([oneri(p.A, tl(5_500)), oneri(p.B, tl(100))], 2);
    await gonder([oneri(p.A, tl(6_500))], 3);                                                    // B artık listede yok
    expect((await liste("onerildi")).map((o) => [o.personelId, o.netKurus])).toEqual([[p.A, tl(6_500)]]);
    const [id] = await bekleyenler();
    expect((await onay([id!])).json.sonuc).toMatchObject({ onaylanan: 1, cakisan: [] });         // kalemdeki 5.000 bizim: çakışma değil
    expect(kanca).toEqual([`+${tl(5_000)}`, `-${tl(5_000)}`, `+${tl(6_500)}`]);
    await geri([id!]);
    expect(await kalem(p.A)).toBe(tl(400));
  });
  it("0 tutarlı yeni sürüm onaylanınca prim kalemden kalkar", async () => {
    await gonder([oneri(p.A, tl(5_000))], 1);
    await onay(await bekleyenler());
    await gonder([oneri(p.A, 0)], 2);
    expect((await onay(await bekleyenler())).json.sonuc.onaylanan).toBe(1);
    expect(await kalem(p.A)).toBe(0);
  });
  it("red ve geri çekme bordroya dokunmaz; kapanan öneri yeniden onaylanamaz", async () => {
    await gonder([oneri(p.A, tl(5_000)), oneri(p.B, tl(1_000))]);
    const [a] = await bekleyenler();
    expect((await rpc(admin, "oneri:reddet", firma, 2026, 10, [a], "")).durum).toBe(422);       // neden zorunlu
    expect((await rpc(admin, "oneri:reddet", firma, 2026, 10, [a], "Tutar yanlış")).json.sonuc).toBe(1);
    expect((await onay([a!])).durum).toBe(409);
    expect(await islem(havuz, (q) => oneriGeriCek(q, "test", kaynak, Y))).toBe(1);
    expect(await bekleyenler()).toEqual([]);
    expect([await kalem(p.A), await kalem(p.B)]).toEqual([0, 0]);
  });
  it("yetki ve düzenleme kilidi: görüntüleyici onaylayamaz; başkası düzenliyorken yazılmaz; başka firmanın önerisi seçilemez", async () => {
    await gonder([oneri(p.A, tl(5_000))]);
    const [id] = await bekleyenler();
    expect((await rpc(goruntule, "oneri:onayla", firma, 2026, 10, [id])).durum).toBe(403);
    expect((await rpc(admin, "oneri:onayla", firma, 2026, 9, [id])).durum).toBe(423);           // kilit alınmamış ay
    expect((await onay([id! + 999])).durum).toBe(404);
    await expect(gonder([{ ...oneri(p.A, tl(1)), firmaId: firma + 50 }], 9, 999)).rejects.toMatchObject({ kod: "bulunamadi" });
  });
});
