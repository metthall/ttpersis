/**
 * Belge Okuyucu (göç 0088): klasörden ve elle gelen belge, şablon seçimi, "elle bak", kişi eşleşmesi, onay, izinler. Veriler UYDURMADIR.
 * Python işçisi (calamine, pypdfium2, reportlab) gerekir.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { BelgeDenetimi, BelgeSablonTanimi, GelenBelge } from "@bordro/db/belge-okuyucu";
import { gelenEkle } from "../src/belge-oku/gelen.js";
import { ocrKapat } from "../src/belge-oku/ocr.js";
import { PythonIsci, venvPython, type Isci } from "../src/cikti/isci.js";
import { kaynakCek, kaynakIscisi } from "../src/kaynak/motor.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { rolIzinleri } from "./yetki-yardimci.js";

import { IZLEMELER } from "../src/otomasyon/olaylar.js";
import type { Kimlik } from "../src/kimlik.js";
envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PAROLA = "Sifre-Deneme-4471", AYSE = "10000000146", BORA = "20000000046";
const python = (kod: string, ...a: string[]) => execFileSync(process.env.TT_PYTHON ?? venvPython() ?? "python3", ["-c", kod, ...a]);
const IZIN_SABLONU: BelgeSablonTanimi = { hedef: "izin", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: {
  _sicil: { yer: "sutun", baslik: "Sicil", sutun: 0 }, _adSoyad: { yer: "sutun", baslik: "Personel", sutun: 1 }, baslangic: { yer: "sutun", baslik: "Çıkış", sutun: 2 }, bitis: { yer: "sutun", baslik: "Dönüş", sutun: 3 }, tur: { yer: "sabit", deger: "YILLIK" } } };
const OZLUK_SABLONU: BelgeSablonTanimi = { hedef: "ozluk", bicim: "FORM", dosyaDeseni: null, sayfa: null, tanima: ["SAGLIK RAPORU"], kayit: "DOSYA", alanlar: {
  tc: { yer: "yan", etiket: "TC Kimlik No" }, tarih: { yer: "yan", etiket: "Rapor Tarihi" }, tur: { yer: "sabit", deger: "SAĞLIK RAPORU" } } };

describe.skipIf(!process.env.TT_DB_PASSWORD)("Belge Okuyucu", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, isci: Isci, taban: string, admin = "", dar = "", baska = "", okur = "", kok = "", dis = "";
  const sema = `t_belge_${Date.now().toString(36)}`, eskiKok = process.env.TT_VERI_KLASOR;
  let fA = 0, fB = 0, kid = 0;
  const http = async (yontem: string, yol: string, bearer?: string, govde?: unknown) => {
    const ham = govde instanceof Buffer;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { ...(govde === undefined ? {} : { "content-type": ham ? "application/octet-stream" : "application/json" }), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: govde === undefined ? undefined : ham ? new Uint8Array(govde) : JSON.stringify(govde) });
    const m = await r.text(); return { durum: r.status, json: m ? JSON.parse(m) : null };
  };
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/belgeoku:${kanal}`, b, { a });
  const tamam = async <T>(b: string, kanal: string, ...a: unknown[]): Promise<T> => { const r = await rpc(b, kanal, ...a); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc as T; };
  const yukle = async (b: string, ad: string, veri: Buffer, hedef: string | null = null): Promise<GelenBelge> => {
    const y = await http("POST", `/api/yukle?amac=belgeOku&ad=${encodeURIComponent(ad)}`, b, veri); expect(y.durum, JSON.stringify(y.json)).toBe(201);
    return tamam(b, "yukle", `yukleme:${y.json.id}`, hedef);
  };
  async function kullanici(ad: string, rol: string, izinler: string[], firmalar: number[]): Promise<string> {
    await havuz.query("INSERT INTO rol (kod, ad) VALUES ($1, $1) ON CONFLICT DO NOTHING", [rol]);
    await rolIzinleri(havuz, rol, izinler);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  /** Ekranın yaptığı gibi: önce denetim, sonra gördüğü sonucun iziyle onay */
  const onayla = async (b: string, id: number, idler: number[], iz?: string) => rpc(b, "uygula", id, null, {}, idler, iz ?? (await tamam<BelgeDenetimi>(b, "denetle", id, null, {})).iz);
  const onayTamam = async (b: string, id: number, idler: number[]): Promise<any> => { const r = await onayla(b, id, idler); expect(r.durum, JSON.stringify(r.json)).toBe(200); return r.json.sonuc; };
  const csv = (...satirlar: string[]) => Buffer.from(["Sicil;Personel;Çıkış;Dönüş", ...satirlar].join("\r\n"), "utf8");
  const klasoreYaz = (ad: string, veri: Buffer) => { const y = join(kok, "Gelen", ad); writeFileSync(y, veri); const t = new Date(Date.now() - 60_000); utimesSync(y, t, t); };
  const kilitAl = (yil: number, ay: number, firmaId: number) => http("POST", "/api/kilit", admin, { firmaId, yil, ay });

  beforeAll(async () => {
    kok = mkdtempSync(join(tmpdir(), "belge-")); dis = mkdtempSync(join(tmpdir(), "belgedis-"));
    process.env.TT_VERI_KLASOR = kok; process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(dis, "anahtar"); mkdirSync(join(kok, "Gelen"));
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const ayar = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
    isci = new PythonIsci();
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const firma = async (kod: string) => Number((await havuz.query("INSERT INTO firma (kod, unvan) VALUES ($1, 'Örnek ' || $1) RETURNING id", [kod])).rows[0].id);
    fA = await firma("BA"); fB = await firma("BB");
    const personel = async (f: number, tc: string, ad: string, sicil: string) => {
      const sube = (await havuz.query("INSERT INTO sube (firma_id, kod, ad) VALUES ($1, '1', 'Merkez') RETURNING id", [f])).rows[0].id;
      await havuz.query("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, sicil_no, ise_giris) VALUES ($1, $2, $3, 'Örnek', $4, $5, '2025-01-01')", [f, sube, ad, tc, sicil]);
    };
    await personel(fA, AYSE, "Ayşe", "0012"); await personel(fB, BORA, "Bora", "0034");
    const ilk = (await ilkYoneticiOlustur(havuz, ayar))!, g = await http("POST", "/api/oturum", undefined, ilk);
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    const hepsi = ["belgeoku.oku", "belgeoku.yaz", "alan.tc", "alan.ucret"];
    dar = await kullanici("dar", "BELGEDAR", hepsi, [fA]); baska = await kullanici("baska", "BELGEDAR", hepsi, [fB]);
    okur = await kullanici("okur", "BELGEOKUR", ["belgeoku.oku"], [fA]);
  }, 90_000);
  afterAll(async () => {
    await durdur?.(); isci?.durdur(); await ocrKapat(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    kaynakIscisi().durdur(); delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
    if (eskiKok === undefined) delete process.env.TT_VERI_KLASOR; else process.env.TT_VERI_KLASOR = eskiKok;
    for (const k of [kok, dis]) if (k) rmSync(k, { recursive: true, force: true });
  });

  it("şablonsuz belge elle bak listesine girer; şablon kaydedilince kendiliğinden hazır olur", async () => {
    const b = await yukle(admin, "izinler.csv", csv("12;Ayşe Örnek;07.12.2026;09.12.2026", "0034;Bora Başkası;14.12.2026;15.12.2026", "99;Yok Kişi;14.12.2026;15.12.2026", "Toplam;;;"));
    expect([b.durum, b.neden]).toEqual(["ELLE_BAK", "Henüz şablon tanımlanmamış"]);
    const ic = await tamam<any>(admin, "icerik", b.id);
    expect(ic.sayfalar[0].satirlar[0].p.map((p: any) => [p.sutun, p.m])).toEqual([[0, "Sicil"], [1, "Personel"], [2, "Çıkış"], [3, "Dönüş"]]);
    expect(await tamam<any>(admin, "sablonDene", b.id, IZIN_SABLONU)).toMatchObject({ neden: null, toplam: 3, eksikler: [] });
    expect((await rpc(admin, "sablonKaydet", { id: null, ad: "İzin listesi", tanim: { ...IZIN_SABLONU, alanlar: { tur: { yer: "sabit", deger: "YILLIK" } } }, aktif: true })).durum).toBe(422);
    expect(await tamam<any>(admin, "sablonKaydet", { id: null, ad: "İzin listesi", tanim: IZIN_SABLONU, aktif: true })).toMatchObject({ eslesen: 1 });
    expect((await rpc(admin, "sablonKaydet", { id: null, ad: "izin listesi", tanim: IZIN_SABLONU, aktif: true })).durum).toBe(409);
    expect((await tamam<GelenBelge[]>(admin, "liste", false))[0]).toMatchObject({ id: b.id, durum: "HAZIR", sablon: "İzin listesi", hedef: "izin", satirSayisi: 3 });
  }, 60_000);

  it("şablon adları Türkçe harflerle veritabanında tekildir; güncelleme ve eşzamanlı kayıtta da korunur", async () => {
    const kaydet = (ad: string, id: number | null = null) => rpc(admin, "sablonKaydet", { id, ad, tanim: IZIN_SABLONU, aktif: false });
    for (const [ilk, ayni] of [["ÇIĞ ŞÖLEN", "çığ şölen"], ["İZİN ÖRNEĞİ", "izin örneği"]]) {
      expect((await kaydet(ilk!)).durum).toBe(200);
      expect((await kaydet(ayni!)).durum).toBe(409);
    }
    await expect(havuz.query("INSERT INTO belge_okuma_sablonu (ad, hedef, tanim, aktif, olusturan) VALUES ($1,'izin',$2,FALSE,'test')", ["  izin örneği  ", JSON.stringify(IZIN_SABLONU)])).rejects.toMatchObject({ code: "23505" });
    const diger = await kaydet("Bağımsız şablon");
    expect(diger.durum).toBe(200);
    expect((await kaydet("çığ şölen", diger.json.sonuc.id)).durum).toBe(409);
    expect((await havuz.query("SELECT ad FROM belge_okuma_sablonu WHERE id=$1", [diger.json.sonuc.id])).rows[0].ad).toBe("Bağımsız şablon");
    const yarisan = await Promise.all([kaydet("ÖĞE DENEMESİ"), kaydet("öğe denemesi")]);
    expect(yarisan.map((r) => r.durum).sort()).toEqual([200, 409]);
    const goc = readFileSync(new URL("../../../packages/db-pg/migrations/0104_belge_sablonu_turkce_ad.sql", import.meta.url), "utf8");
    await havuz.query(goc); // Göçün tekrarı mevcut kayıtları değiştirmez.
  });

  it("önizleme kişiyi sicille bulur, uymayan adı uyarır, bulunamayanı reddeder; onay yalnız seçileni bir kez yazar", async () => {
    const b = (await tamam<GelenBelge[]>(admin, "liste", false))[0]!, d = await tamam<BelgeDenetimi>(admin, "denetle", b.id, null, {});
    expect(d.genelHatalar).toEqual([]);
    expect(d.satirlar.map((s) => [s.durum, s.tc, s.kontrol])).toEqual([["YENİ", AYSE, false], ["YENİ", BORA, true], ["HATA", "", false]]);
    expect(d.satirlar[1]!.uyarilar[0]).toMatch(/Belgedeki ad «Bora Başkası»/);
    expect(d.satirlar[2]!.hatalar[0]).toMatch(/Sicil no «99» ile personel bulunamadı/);
    expect(d.atlanan.map((x) => x.neden)).toEqual(["Toplam satırı"]);
    expect((await havuz.query("SELECT count(*)::int AS n FROM personel_izni")).rows[0].n).toBe(0);       // önizleme yazmaz
    const kilitsiz = await onayla(admin, b.id, [d.satirlar[0]!.id], d.iz);
    expect(kilitsiz.durum).toBe(423);
    expect((await kilitAl(2026, 12, fA)).durum).toBe(200);
    expect((await onayTamam(admin, b.id, [d.satirlar[0]!.id])).mesaj).toBe("1 kayıt eklendi");
    const izin = (await havuz.query("SELECT p.tc_kimlik_no AS tc, i.tur, to_char(i.baslangic,'YYYY-MM-DD') AS bas, to_char(i.bitis,'YYYY-MM-DD') AS bit FROM personel_izni i JOIN personel p ON p.id = i.personel_id")).rows;
    expect(izin).toEqual([{ tc: AYSE, tur: "YILLIK", bas: "2026-12-07", bit: "2026-12-09" }]);
    expect((await onayla(admin, b.id, [d.satirlar[0]!.id], d.iz)).durum).toBe(409);
    expect((await tamam<GelenBelge[]>(admin, "liste", true))[0]).toMatchObject({ id: b.id, durum: "TAMAM", sonuc: "1 kayıt eklendi", islemKullanici: "admin" });
    const iz = (await havuz.query("SELECT olay, yeni::text AS y FROM denetim_izi WHERE tablo = 'belge_gelen' ORDER BY id")).rows;
    expect(iz.map((x) => x.olay)).toEqual(["BELGE_YUKLENDI", "BELGE_ONAYLANDI"]);
    expect(JSON.stringify(iz)).not.toMatch(/Ayşe|10000000146/);                                           // belgenin içeriği ize girmez
    // aynı dosya yeniden gelirse uyarılır; yeniden açılınca zaten kayıtlı olduğu görünür
    const ikinci = await yukle(admin, "izinler.csv", csv("12;Ayşe Örnek;07.12.2026;09.12.2026", "0034;Bora Başkası;14.12.2026;15.12.2026", "99;Yok Kişi;14.12.2026;15.12.2026", "Toplam;;;"));
    expect((await tamam<any>(admin, "icerik", ikinci.id)).oncekiAktarim).toBeTruthy();
    expect((await tamam<BelgeDenetimi>(admin, "denetle", ikinci.id, null, {})).satirlar[0]!.durum).toBe("AYNI");
    await tamam(admin, "yoksay", ikinci.id);
  }, 60_000);

  it("klasör izlenir: yeni belge okunur, aynı içerik ikinci kez alınmaz, bozuk dosya döngüye girmez", async () => {
    const k = await http("POST", "/api/rpc/vk:kaydet", admin, { a: [{ ad: "Gelen belgeler", hedef: "belge", klasor: "Gelen", desen: "*", firmaId: fA, aciklama: null, aktif: true, siklikDk: 5 }] });
    expect(k.durum, JSON.stringify(k.json)).toBe(200); kid = k.json.sonuc;
    klasoreYaz("ocak.csv", csv("0012;Örnek Ayşe;04.01.2027;05.01.2027")); klasoreYaz("ocak-kopya.csv", csv("0012;Örnek Ayşe;04.01.2027;05.01.2027")); klasoreYaz("bozuk.pdf", Buffer.from("%PDF-1.4 bozuk")); klasoreYaz("not.docx", Buffer.from("x"));
    klasoreYaz("baska.csv", Buffer.from("Bir;İki\n1;2\n"));
    await kaynakCek(havuz, kid);
    const l = (await tamam<GelenBelge[]>(admin, "liste", false)).filter((x) => x.kaynak === "Gelen belgeler");
    expect(l.map((x) => x.durum).sort()).toEqual(["ELLE_BAK", "HAZIR", "OKUNAMADI"]);
    expect(l.find((x) => x.durum === "ELLE_BAK")).toMatchObject({ dosyaAdi: "baska.csv", neden: "Hiçbir şablona uymuyor" });
    await kaynakCek(havuz, kid);
    expect((await havuz.query("SELECT count(*)::int AS n FROM belge_gelen WHERE kaynak_id = $1", [kid])).rows[0].n).toBe(3);
    const d = await tamam<BelgeDenetimi>(admin, "denetle", l.find((x) => x.durum === "HAZIR")!.id, null, {});
    expect(d.satirlar.map((s) => [s.durum, s.kontrol])).toEqual([["YENİ", false]]);                       // "Soyad Ad" sırası uyarı vermez
    const dosya = (await havuz.query("SELECT id FROM veri_kaynagi_dosya WHERE kaynak_id = $1 LIMIT 1", [kid])).rows[0].id;
    expect((await http("POST", "/api/rpc/vk:durum", admin, { a: [Number(dosya), "ISLENDI"] })).durum).toBe(409);
  }, 60_000);

  it("otomasyon: klasöre gelen dosya olay olur, Belgeyi oku adımı denetlenmiş satırları TC'siz verir ve hiçbir şey yazmaz", async () => {
    const k = (tumFirmalar: boolean) => ({ tumFirmalar } as Kimlik), l = await IZLEMELER.belgeGeldi!(havuz, new Date(0), k(true));
    expect(l.map((x) => x.belgeDurumu).sort()).toEqual(["ELLE_BAK", "HAZIR", "OKUNAMADI"]);
    expect(l.find((x) => x.belgeDurumu === "HAZIR")).toMatchObject({ firma: "BA", firmaId: fA, hedef: "İzin", satirSayisi: 1 });
    const izinSayisi = async () => (await havuz.query("SELECT count(*)::int AS n FROM personel_izni")).rows[0].n, once = await izinSayisi();
    const cizim = { nodes: [["t", "zaman", {}], ["b", "belgeOku", { hangi: "bekleyen" }], ["u", "uyari", { metin: "x" }]].map(([id, tur, ayar], i) => ({ id, type: "adim", position: { x: i * 100, y: 0 }, data: { tur, ayar } })),
      edges: [["t", "b"], ["b", "u"]].map(([source, target]) => ({ id: `${source}-${target}`, source, target, sourceHandle: "cikis" })) };
    const dene = (kim: string) => http("POST", "/api/rpc/otomasyon:dene", kim, { a: [{ cizim, firmaId: null }] });
    const r = await dene(admin); expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const adim = r.json.sonuc.adimlar.find((x: any) => x.dugum === "b"), satirlar = adim.cikanOrnek.cikis;
    expect(adim.durum, adim.mesaj).toBe("TAMAM");
    expect(satirlar.find((x: any) => x.dosya.startsWith("ocak"))).toMatchObject({ adSoyad: "Ayşe Örnek", firma: "BA", satirDurumu: "YENİ", okunanBaslangic: "2027-01-04", okunanBitis: "2027-01-05" });
    expect(JSON.stringify(satirlar)).not.toContain(AYSE);
    expect(await izinSayisi()).toBe(once);
  }, 60_000);

  it("izin ve firma kapsamı", async () => {
    const gorunen = async (b: string) => (await tamam<GelenBelge[]>(b, "liste", false)).map((x) => x.dosyaAdi).sort();
    expect(await gorunen(dar)).toEqual(expect.arrayContaining(["baska.csv", "bozuk.pdf"])); expect(await gorunen(baska)).toEqual([]);
    const id = (await tamam<GelenBelge[]>(dar, "liste", false)).find((x) => x.durum === "HAZIR")!.id;
    expect((await rpc(baska, "denetle", id, null, {})).durum).toBe(404); expect((await rpc(baska, "dosya", id)).durum).toBe(404);
    expect((await rpc(okur, "liste", false)).durum).toBe(200); expect((await rpc(okur, "icerik", id)).durum).toBe(403); expect((await rpc(okur, "yoksay", id)).durum).toBe(403);
    expect((await rpc(dar, "denetle", id, null, {})).durum).toBe(403);                                   // hedefin kendi izni (izin.ekle) yok
    expect((await rpc(dar, "sablonSil", 1)).durum).toBe(403);
    // Kısıtlı kullanıcının yüklediği belgede başka firmanın personeli bulunmaz
    await rolIzinleri(havuz, "BELGEDAR", ["belgeoku.oku", "belgeoku.yaz", "alan.tc", "alan.ucret", "bordro.yaz", "izin.ekle"]);
    expect((await rpc(dar, "icerik", id)).json?.mesaj ?? "").toMatch(/izin\.oku/);                          // içerik, hedefin görme iznini de ister
    await rolIzinleri(havuz, "BELGEDAR", ["belgeoku.oku", "belgeoku.yaz", "alan.tc", "alan.ucret", "bordro.yaz", "izin.ekle", "izin.oku"]);
    const b = await yukle(dar, "kendi.csv", csv("0034;Bora Örnek;14.12.2026;15.12.2026"));
    expect((await tamam<BelgeDenetimi>(dar, "denetle", b.id, null, {})).satirlar[0]!.hatalar[0]).toMatch(/Sicil no «0034» ile personel bulunamadı/);
  }, 60_000);

  it("taranmış belge yerel OCR ile okunur ve dosyanın kendisi kişinin özlüğüne eklenir", async () => {
    await tamam(admin, "sablonKaydet", { id: null, ad: "Sağlık raporu", tanim: OZLUK_SABLONU, aktif: true });
    const yol = join(dis, "tarama.png");
    python(`
import sys, matplotlib
from PIL import Image, ImageDraw, ImageFont
f=ImageFont.truetype(matplotlib.get_data_path()+"/fonts/ttf/DejaVuSans.ttf",34); i=Image.new("RGB",(1240,900),"white"); d=ImageDraw.Draw(i)
for y,(a,b) in enumerate([("SAĞLIK RAPORU",""),("TC Kimlik No:","${AYSE}"),("Rapor Tarihi:","03.12.2026")]): d.text((100,100+y*110),a,font=f,fill="black"); d.text((560,100+y*110),b,font=f,fill="black")
i.save(sys.argv[1])`, yol);
    const icerik = readFileSync(yol), b = await yukle(admin, "tarama.png", icerik);
    expect(b).toMatchObject({ durum: "HAZIR", ocr: true, hedef: "ozluk", satirSayisi: 1 });
    const d = await tamam<BelgeDenetimi>(admin, "denetle", b.id, null, {});
    expect(d).toMatchObject({ ocr: true, yol: "OZLUK" }); expect(d.satirlar[0]).toMatchObject({ durum: "YENİ", tc: AYSE, kisi: "Ayşe Örnek", hatalar: [] });
    await onayTamam(admin, b.id, [1]);
    const o = (await havuz.query("SELECT p.tc_kimlik_no AS tc, b.tur, to_char(b.tarih,'YYYY-MM-DD') AS tarih, b.icerik FROM personel_belgesi b JOIN personel p ON p.id = b.personel_id")).rows;
    expect(o).toHaveLength(1); expect(o[0]).toMatchObject({ tc: AYSE, tur: "SAĞLIK RAPORU", tarih: "2026-12-03" }); expect(Buffer.compare(o[0].icerik, icerik)).toBe(0);
  }, 90_000);

  it("başka ekranın hedefi: denetlenen satırlar o ekranın başlıklarıyla Excel olur ve ekranın okuyucusu tanır", async () => {
    const kota = Buffer.from("Kod;İsim;Şube;Hedef Tutar;Ay\r\n0012;Ayşe Örnek;MERKEZ;150.000,50;12.2026\r\n0034;Bora Örnek;MERKEZ;abc;12.2026\r\n");
    const s = (baslik: string, sutun: number) => ({ yer: "sutun", baslik, sutun });
    await tamam(admin, "sablonKaydet", { id: null, ad: "Kota listesi", tanim: { hedef: "primKota", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: { sicil: s("Kod", 0), ad: s("İsim", 1), magaza: s("Şube", 2), kota: s("Hedef Tutar", 3), donem: s("Ay", 4) } }, aktif: true });
    const b = await yukle(admin, "kota.csv", kota, "primKota"), d = await tamam<BelgeDenetimi>(admin, "denetle", b.id, null, {});
    expect(d.satirlar.map((x) => x.durum)).toEqual(["YENİ", "HATA"]);
    const r = await onayTamam(admin, b.id, [2, 3]);
    expect(r).toMatchObject({ mesaj: "1 satır ilgili ekrana verildi", dosya: { modul: "prim", dosyaAdi: "kota (okunan).xlsx" } });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(r.dosya.veri, "base64") as never);
    expect((wb.worksheets[0]!.getRow(2).values as unknown[]).slice(1)).toEqual(["0012", "Ayşe Örnek", "MERKEZ", 150000.5, "12.2026"]);
  }, 60_000);

  it("bakarken şablon değişirse onay reddedilir; aynı dosyanın iki yüklemesi aynı anda onaylanınca kayıt bir kez yazılır", async () => {
    const S = (baslik: string, sutun: number) => ({ yer: "sutun", baslik, sutun });
    const tanim = { hedef: "avans", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: { _sicil: S("Sicili", 0), tarih: S("Gün", 1), tutar: S("Net", 2) } };
    const s = await tamam<{ id: number }>(admin, "sablonKaydet", { id: null, ad: "Avans listesi", tanim, aktif: true });
    const veri = Buffer.from("Sicili;Gün;Net;Brüt\r\n0012;10.12.2026;500,00;900,00\r\n"), b = await yukle(admin, "avans1.csv", veri), b2 = await yukle(admin, "avans2.csv", veri);
    const d = await tamam<BelgeDenetimi>(admin, "denetle", b.id, null, {}), idler = d.satirlar.map((x) => x.id);
    expect(d.satirlar[0]).toMatchObject({ durum: "YENİ", degerler: { tutar: "500,00" } });
    await tamam(admin, "sablonKaydet", { id: s.id, ad: "Avans listesi", tanim: { ...tanim, alanlar: { ...tanim.alanlar, tutar: S("Brüt", 3) } }, aktif: true });
    expect((await onayla(admin, b.id, idler, d.iz)).json).toMatchObject({ hata: "belge-degisti" });
    await tamam(admin, "sablonKaydet", { id: s.id, ad: "Avans listesi", tanim, aktif: true });
    const iz2 = (await tamam<BelgeDenetimi>(admin, "denetle", b2.id, null, {})).iz;
    const r = await Promise.all([onayla(admin, b.id, idler, d.iz), onayla(admin, b2.id, idler, iz2)]);
    expect(r.map((x) => x.durum).sort()).toEqual([200, 409]);
    expect((await havuz.query("SELECT tutar_kurus::int AS t FROM avans")).rows).toEqual([{ t: 50000 }]);
  }, 60_000);

  it("90 gün bekleyen belge kapanır ve içeriği silinir; 89 günlük ve yeniden açılan belge kalır", async () => {
    const yas = (id: number, gun: number) => havuz.query("UPDATE belge_gelen SET olusturma = now() - $2 * interval '1 day', bekleme_basi = now() - $2 * interval '1 day' WHERE id = $1", [id, gun]);
    const [eski, yeni, acilan] = [await yukle(admin, "e.csv", Buffer.from("x;y\r\n1;2")), await yukle(admin, "y.csv", Buffer.from("x;y\r\n1;3")), await yukle(admin, "a.csv", Buffer.from("x;y\r\n1;4"))];
    await tamam(admin, "yoksay", acilan.id); await yas(eski.id, 91); await yas(yeni.id, 89); await yas(acilan.id, 91);
    await tamam(admin, "yenidenAc", acilan.id);
    const bekleyen = (await tamam<GelenBelge[]>(admin, "liste", false)).map((x) => x.id);
    expect(bekleyen).toEqual(expect.arrayContaining([yeni.id, acilan.id])); expect(bekleyen).not.toContain(eski.id);
    expect((await havuz.query("SELECT durum, icerik, okuma, sonuc FROM belge_gelen WHERE id = $1", [eski.id])).rows[0]).toEqual({ durum: "YOKSAYILDI", icerik: null, okuma: null, sonuc: "90 gün onaylanmadı; dosyası silindi" });
    expect((await havuz.query("SELECT count(*)::int AS n FROM denetim_izi WHERE olay = 'BELGE_SURESI_DOLDU'")).rows[0].n).toBe(1);
    expect((await rpc(admin, "yenidenAc", eski.id)).durum).toBe(409);
  }, 60_000);

  it("yok sayılan belgede şablon seçilince süre yenilenir; aktarılmış belge şablon seçimiyle ya da yok saymayla değişmez", async () => {
    const s = await tamam<{ id: number }>(admin, "sablonKaydet", { id: null, ad: "Süre denemesi", tanim: { ...IZIN_SABLONU, tanima: ["SURE DENEMESI"] }, aktif: true });
    const b = await yukle(admin, "sure.csv", csv("0012;Ayşe Örnek;21.12.2026;22.12.2026"));
    await tamam(admin, "yoksay", b.id); await havuz.query("UPDATE belge_gelen SET bekleme_basi = now() - interval '95 days' WHERE id = $1", [b.id]);
    await tamam(admin, "sec", b.id, s.id);
    expect((await tamam<GelenBelge[]>(admin, "liste", false)).map((x) => x.id)).toContain(b.id);
    await havuz.query("UPDATE belge_gelen SET durum = 'TAMAM', islem_zaman = now() WHERE id = $1", [b.id]);
    expect((await rpc(admin, "sec", b.id, s.id)).durum).toBe(409);
    expect((await rpc(admin, "yoksay", b.id)).durum).toBe(409);
    await expect(havuz.query("UPDATE belge_gelen SET islem_zaman = NULL WHERE id = $1", [b.id])).rejects.toThrow(/belge_gelen_kapanis/);
    await havuz.query("DELETE FROM belge_okuma_sablonu WHERE id = $1", [s.id]);
  }, 60_000);

  it("klasörden gelen belgenin okuması başarısızsa aynı dosya yeniden okunur, okunmuş dosya tekrar alınmaz", async () => {
    const kaynakId = Number((await havuz.query("SELECT min(id) AS id FROM veri_kaynagi")).rows[0].id), d = { dosyaAdi: "gecici.csv", icerik: Buffer.from("x;y\r\n5;6\ud83d"), kaynakId, firmaId: null, yukleyenId: null };
    const isci = (f: () => unknown) => ({ cagir: async () => f() }) as never;
    const ilk = (await gelenEkle(havuz, isci(() => { throw new Error("işçi kapalı"); }), d))!;
    expect(ilk.durum).toBe("OKUNAMADI");
    const oku = isci(() => ({ sayfalar: [{ ad: "x", tur: "TABLO", satirlar: [{ no: 1, h: ["x", "bozuk \ud83d"] }, { no: 2, h: ["5", "6"] }] }] }));
    expect(await gelenEkle(havuz, oku, d)).toEqual({ id: ilk.id, durum: "ELLE_BAK" });
    expect(await gelenEkle(havuz, oku, d)).toBeNull();
  }, 60_000);

  it("özlük: iki kişinin yazdığı PDF hazır olmaz. Multinet: iki firmanın kişileri tek seferde ekrana verilmez", async () => {
    const yol = join(dis, "iki.pdf");
    python(`
import sys
from reportlab.pdfgen import canvas
c=canvas.Canvas(sys.argv[1])
for tc in ("${AYSE}","${BORA}"):
    for y,m in ((800,"SAGLIK RAPORU"),(780,"TC Kimlik No: "+tc),(760,"Rapor Tarihi: 03.12.2026")): c.drawString(60,y,m)
    c.showPage()
c.save()`, yol);
    expect(await yukle(admin, "iki.pdf", readFileSync(yol))).toMatchObject({ durum: "ELLE_BAK" });
    await havuz.query("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, sicil_no, ise_giris) SELECT firma_id, id, 'Cem', 'Örnek', '30000000056', '0077', '2025-01-01' FROM sube WHERE firma_id = $1 LIMIT 1", [fB]);
    const S = (baslik: string, sutun: number) => ({ yer: "sutun", baslik, sutun });
    await tamam(admin, "sablonKaydet", { id: null, ad: "Kartlar", tanim: { hedef: "multinet", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: { _sicil: S("Sicil", 0), kart: S("Kart No", 1) } }, aktif: true });
    const b = await yukle(admin, "kartlar.csv", Buffer.from("Sicil;Kart No\r\n0012;6360000000000012\r\n0077;6360000000000077\r\n")), d = await tamam<BelgeDenetimi>(admin, "denetle", b.id, null, {});
    expect(d.satirlar.map((x) => [x.firma, x.hatalar])).toEqual([["BA", []], ["BB", []]]);
    expect((await onayla(admin, b.id, d.satirlar.map((x) => x.id), d.iz)).json.mesaj).toMatch(/birden çok firma/);
    expect((await tamam<GelenBelge>(admin, "icerik", b.id)).durum).toBe("HAZIR");
    expect((await onayTamam(admin, b.id, [d.satirlar[1]!.id])).dosya.firmaId).toBe(fB);
  }, 60_000);
});
