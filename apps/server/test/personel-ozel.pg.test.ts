import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, ekle as sqliteEkle, kisiListe as sqliteKisiListe, personelGecmisEkle as sqliteGecmisEkle, personelGecmisListe as sqliteGecmis, personelGecmisSil as sqliteGecmisSil, personelIseGiris as sqliteIseGiris, personelGuncelle as sqliteGuncelle, personelNakil as sqliteNakil } from "@bordro/db";
import { tcGecerli } from "../src/rpc/kisi.js";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

/** Uydurma ama algoritmaya uyan TC üretir (gerçek kişi değildir). */
function tcUret(n: number): string {
  const d = [1, ...String(n).padStart(8, "0").split("").map(Number)];
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
  d.push(((tek * 7 - cift) % 10 + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}

describe.skipIf(!process.env.TT_DB_PASSWORD)("Personel işe giriş / nakil / geçmiş — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_prs_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  function tcUret(n: number): string {
    const d = [1, ...String(n).padStart(8, "0").split("").map(Number)];
    const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
    d.push(((tek * 7 - cift) % 10 + 10) % 10); d.push(d.reduce((x, y) => x + y, 0) % 10);
    return d.join("");
  }
  const ozet = (g: any) => ({ tarih: g.tarih, tur: g.tur, eski: g.eski_deger, yeni: g.yeni_deger, kaynak: g.kaynak, aciklama: g.aciklama, ucret: g.ucret_kurus });

  it("EŞİTLİK: işe giriş, kara liste, çift aktif engeli, nakil, geçmiş ekle/sil SQLite ile aynı; firma yalıtımı ve alan izni", async () => {
    expect(tcGecerli(tcUret(1))).toBe(true);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-prs-"));
    const vt = new Veritabani(join(klasor, "p.db"), { kullanici: "yonetici" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KX", unvan: "Örnek Firma X A.Ş." });
      const s1 = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez X" });
      const s2 = sqliteEkle(vt, "sube", { firma_id: f, kod: "02", ad: "Depo X" });
      const sX2 = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'02','Depo X') RETURNING id", [fX]))[0].id;
      const sY2 = sY;
      const lokP = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'L1','Lokasyon Bir') RETURNING id", [fX]))[0].id;
      const lokS = sqliteEkle(vt, "lokasyon", { firma_id: f, kod: "L1", ad: "Lokasyon Bir" });
      const lokY = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'LY','Başka Firma Lok') RETURNING id", [fY]))[0].id;

      // ---- işe giriş (yeni kişi)
      const tc = tcUret(21212121);
      const kisi = { tc_kimlik_no: tc, ad: "Personel A", soyad: "Örnek", telefon: "5550001122", evli: 1, cocuk_sayisi: 1, cocuk_0_6_sayisi: 0 };
      const pers = (sube: number, lok: number | null) => ({ sube_id: sube, lokasyon_id: lok, ise_giris: "2026-01-05", ucret_kurus: 4500000, gorev: "Kasiyer", departman: "Satış", bordro_no: "  " });
      const yP = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: pers(sX, lokP) });
      expect(yP.durum, JSON.stringify(yP.json)).toBe(200);
      const yS = sqliteIseGiris(vt, { firmaId: f, kisi, personel: pers(s1, lokS) });
      const pP = yP.json.sonuc.personelId as number, pS = yS.personelId;
      const kart = async (id: number) => (await sql("SELECT ad, soyad, tc_kimlik_no, telefon, evli, cocuk_sayisi, gorev, departman, ucret_kurus, bordro_no, isten_cikis FROM personel WHERE id = $1", [id]))[0];
      const kartS = (id: number) => vt.tek<any>("SELECT ad, soyad, tc_kimlik_no, telefon, evli, cocuk_sayisi, gorev, departman, ucret_kurus, bordro_no, isten_cikis FROM personel WHERE id = :i", { i: id })!;
      const kp = await kart(pP), ks = kartS(pS);
      expect({ ...kp, evli: kp.evli ? 1 : 0 }).toEqual({ ...ks, evli: ks.evli ? 1 : 0, isten_cikis: null, bordro_no: ks.bordro_no });
      const gP = (await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[];
      expect(gP.map((g) => ozet(g))).toEqual(sqliteGecmis(vt, pS).map(ozet));
      expect(gP[0]).toMatchObject({ tur: "GİRİŞ", sube_ad: "Merkez X", lokasyon_ad: "Lokasyon Bir" });
      expect((await rpc(admin, "kisi:liste")).json.sonuc.find((x: any) => x.tc_kimlik_no === tc).durum).toBe(sqliteKisiListe(vt)[0]!.durum);

      // ---- aynı şubede ikinci aktif kayıt engeli; kara liste
      const cift = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: pers(sX, null) });
      expect(cift.durum).toBe(409); expect(cift.json.hata).toBe("zaten-aktif");
      expect(() => sqliteIseGiris(vt, { firmaId: f, kisi, personel: pers(s1, null) })).toThrow();
      const kisiId = (await sql("SELECT id FROM kisi WHERE tc_kimlik_no = $1", [tc]))[0].id;
      await rpc(admin, "kisi:kaydet", { durum: "KARA_LİSTE", kara_liste_nedeni: "Deneme" }, kisiId);
      await sql("UPDATE personel SET isten_cikis = '2026-02-01' WHERE id = $1", [pP]);
      const kara = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: pers(sX, null) });
      expect(kara.durum).toBe(409); expect(kara.json.hata).toBe("kara-liste");
      const onay = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: { ...pers(sX, null), ise_giris: "2026-03-01" }, karaListeOnay: true });
      expect(onay.durum, JSON.stringify(onay.json)).toBe(200);
      expect((await sql("SELECT durum FROM kisi WHERE id = $1", [kisiId]))[0].durum).toBe("KARA_LİSTE");
      const cik = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: { ...pers(sX2, null), ise_giris: "2026-03-02" }, karaListedenCikar: true });
      expect(cik.durum, JSON.stringify(cik.json)).toBe(200);
      expect((await sql("SELECT durum FROM kisi WHERE id = $1", [kisiId]))[0].durum).toBe("AKTİF");

      // ---- doğrulama ve yalıtım
      for (const [ad, g, durum] of [
        ["geçersiz TC", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: "12345678901" }, personel: pers(sX, null) }, 422],
        ["başka firmanın şubesi", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(31313131) }, personel: pers(sY, null) }, 422],
        ["başka firmanın lokasyonu", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(31313131) }, personel: pers(sX, lokY) }, 422],
        ["geçersiz tarih", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(31313131) }, personel: { ...pers(sX, null), ise_giris: "2026-1-5" } }, 422],
        ["bilinmeyen alan", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(31313131) }, personel: { ...pers(sX, null), yok_boyle_alan: 1 } }, 422],
      ] as const) {
        const r = await rpc(admin, "personel:iseGiris", g);
        expect(r.durum, `${ad} ${JSON.stringify(r.json)}`).toBe(durum);
      }
      // istemci kisi_id / firma_id göndermeye çalışırsa sunucu kendi değerini yazar (başka firmaya kayıt açılamaz)
      const enj = await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(31313131) }, personel: { ...pers(sX, null), kisi_id: 999999, firma_id: fY } });
      expect(enj.durum, JSON.stringify(enj.json)).toBe(200);
      const enjP = (await sql("SELECT firma_id, kisi_id FROM personel WHERE id = $1", [enj.json.sonuc.personelId]))[0];
      expect(enjP.firma_id).toBe(fX); expect(enjP.kisi_id).toBe(enj.json.sonuc.kisiId);
      const by = await kullanici("prs.by", "BORDRO_SORUMLUSU", [fY]);
      expect((await rpc(by, "personel:iseGiris", { firmaId: fX, kisi: { ...kisi, tc_kimlik_no: tcUret(41414141) }, personel: pers(sX, null) })).json.hata).toBe("firma-izni-yok");
      expect((await rpc(by, "personel:gecmis", pP)).durum).toBe(404);
      expect((await rpc(by, "personel:gecmisEkle", pP, { tarih: "2026-01-01", tur: "DİĞER" })).durum).toBe(404);
      expect((await rpc(by, "personel:nakil", pP, { cikisTarihi: "2026-05-01", girisTarihi: "2026-05-01", subeId: sY })).durum).toBe(404);

      // ---- nakil: Personel B, Merkez → Depo
      const kisiB = { tc_kimlik_no: tcUret(51515151), ad: "Personel B", soyad: "Örnek", iban: "TR000000000000000000000002", telefon: "5559998877" };
      const bP = (await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi: kisiB, personel: { ...pers(sX, lokP), ise_giris: "2025-02-01", ucret_kurus: 5000000 } })).json.sonuc.personelId;
      const bS = sqliteIseGiris(vt, { firmaId: f, kisi: kisiB, personel: { ...pers(s1, lokS), ise_giris: "2025-02-01", ucret_kurus: 5000000 } }).personelId;
      const nakilG = { cikisTarihi: "2026-06-30", girisTarihi: "2026-07-01", subeId: sX2 };
      const nP = await rpc(admin, "personel:nakil", bP, nakilG);
      expect(nP.durum, JSON.stringify(nP.json)).toBe(200);
      const nS = sqliteNakil(vt, bS, { ...nakilG, subeId: s2 });
      const yeniAlan = "ad, soyad, tc_kimlik_no, iban, telefon, ucret_kurus, gorev, ise_giris, isten_cikis, cikis_nedeni, kidem_baslangic";
      const normalize = (r: any) => JSON.parse(JSON.stringify(r, (_k, v) => v instanceof Date ? v.toISOString().slice(0, 10) : v));
      const eskiP = normalize((await sql(`SELECT ${yeniAlan} FROM personel WHERE id = $1`, [bP]))[0]);
      const eskiS = vt.tek<any>(`SELECT ${yeniAlan} FROM personel WHERE id = :i`, { i: bS });
      expect(eskiP.isten_cikis).toBe(eskiS.isten_cikis); expect(eskiP.cikis_nedeni).toBe("NAKİL");
      const yeniP = (await sql(`SELECT ${yeniAlan}, sube_id, lokasyon_id, kisi_id FROM personel WHERE id = $1`, [nP.json.sonuc.personelId]))[0];
      const yeniS = vt.tek<any>(`SELECT ${yeniAlan}, sube_id, lokasyon_id FROM personel WHERE id = :i`, { i: nS.personelId })!;
      for (const alan of yeniAlan.split(", ")) expect(normalize(yeniP)[alan], alan).toEqual(yeniS[alan]);
      expect(yeniP.sube_id).toBe(sX2); expect(yeniP.lokasyon_id).toBe(lokP);
      const gEski = (await rpc(admin, "personel:gecmis", bP)).json.sonuc.map(ozet);
      expect(gEski).toEqual(sqliteGecmis(vt, bS).map(ozet));
      expect(((await rpc(admin, "personel:gecmis", nP.json.sonuc.personelId)).json.sonuc as any[]).map(ozet)).toEqual(sqliteGecmis(vt, nS.personelId).map(ozet));
      expect((await rpc(admin, "personel:nakil", bP, nakilG)).json.hata).toBe("kart-kapali");
      expect((await rpc(admin, "personel:nakil", nP.json.sonuc.personelId, { ...nakilG, subeId: sX2 })).durum).toBe(422);
      expect((await rpc(admin, "personel:nakil", nP.json.sonuc.personelId, { cikisTarihi: "2026-08-01", girisTarihi: "2026-07-01", subeId: sX })).durum).toBe(422);
      // nakil: ücret/IBAN izni olmayan rol yapamaz
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "personel.yaz", "alan.tc"]);
      const say = await kullanici("prs.say", "SAYMAN", [fX]);
      expect((await rpc(say, "personel:nakil", nP.json.sonuc.personelId, { cikisTarihi: "2026-09-01", girisTarihi: "2026-09-01", subeId: sX })).json.hata).toBe("izin-yok");

      // ---- geçmiş ekle (kartı güncelle) / sil
      const gg = { tarih: "2026-08-01", tur: "ÜCRET", ucret_kurus: 5500000, aciklama: "  Zam  ", kartiGuncelle: true } as const;
      const geP = await rpc(admin, "personel:gecmisEkle", nP.json.sonuc.personelId, gg);
      expect(geP.durum, JSON.stringify(geP.json)).toBe(200);
      const geS = sqliteGecmisEkle(vt, nS.personelId, gg);
      expect((await sql("SELECT ucret_kurus FROM personel WHERE id = $1", [nP.json.sonuc.personelId]))[0].ucret_kurus).toBe(5500000);
      expect(vt.tek<any>("SELECT ucret_kurus FROM personel WHERE id = :i", { i: nS.personelId })!.ucret_kurus).toBe(5500000);
      const gl = (await rpc(admin, "personel:gecmis", nP.json.sonuc.personelId)).json.sonuc as any[];
      expect(gl.map(ozet)).toEqual(sqliteGecmis(vt, nS.personelId).map(ozet));
      expect((await rpc(admin, "personel:gecmisEkle", nP.json.sonuc.personelId, { tarih: "2026-8-1", tur: "ÜCRET" })).durum).toBe(422);
      expect((await rpc(admin, "personel:gecmisEkle", nP.json.sonuc.personelId, { tarih: "2026-08-01", tur: "BILINMEZ" })).durum).toBe(422);
      expect((await rpc(admin, "personel:gecmisEkle", nP.json.sonuc.personelId, { tarih: "2026-08-01", tur: "ŞUBE", sube_id: sY, kartiGuncelle: true })).durum).toBe(422);
      // ücret izni olmayan: ücret satırları maskeli, ücret geçmişi ekleyemez
      const gSay = (await rpc(say, "personel:gecmis", nP.json.sonuc.personelId)).json.sonuc as any[];
      expect(gSay.every((g) => g.ucret_kurus === null)).toBe(true);
      expect(gSay.filter((g) => g.tur === "ÜCRET").every((g) => g.yeni_deger === null)).toBe(true);
      expect((await rpc(say, "personel:gecmisEkle", nP.json.sonuc.personelId, { tarih: "2026-08-02", tur: "ÜCRET", ucret_kurus: 1 })).json.hata).toBe("izin-yok");
      // sil
      expect((await rpc(by, "personel:gecmisSil", geP.json.sonuc)).durum).toBe(404);
      expect((await rpc(admin, "personel:gecmisSil", geP.json.sonuc)).durum).toBe(200);
      sqliteGecmisSil(vt, geS);
      expect(((await rpc(admin, "personel:gecmis", nP.json.sonuc.personelId)).json.sonuc as any[]).map(ozet)).toEqual(sqliteGecmis(vt, nS.personelId).map(ozet));
      expect((await rpc(admin, "personel:gecmisSil", geP.json.sonuc)).durum).toBe(404);
      expect((await http("POST", "/api/rpc/personel:gecmis", undefined, { a: [pP] })).durum).toBe(401);
      expect(sY2).toBeTruthy();
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("OTOMATİK GEÇMİŞ: kayit:guncelle ile personel değişince geçmiş satırı yazılır ve kişi alanları yansır (SQLite ile aynı)", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-prs2-"));
    const vt = new Veritabani(join(klasor, "p.db"), { kullanici: "yonetici" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KO", unvan: "Örnek Firma O A.Ş." });
      const s1 = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez O" });
      const s2 = sqliteEkle(vt, "sube", { firma_id: f, kod: "02", ad: "Depo O" });
      const lS = sqliteEkle(vt, "lokasyon", { firma_id: f, kod: "L9", ad: "Lokasyon Dokuz" });
      const s3 = sqliteEkle(vt, "sube", { firma_id: f, kod: "04", ad: "Yeni O" });
      const sX4 = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'04','Yeni O') RETURNING id", [fX]))[0].id;
      const sX3 = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'03','Depo O') RETURNING id", [fX]))[0].id;
      const lP = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'L9','Lokasyon Dokuz') RETURNING id", [fX]))[0].id;
      const tc = tcUret(61616161);
      const kisi = { tc_kimlik_no: tc, ad: "Personel C", soyad: "Örnek", telefon: "5550000001" };
      const pers = (sube: number) => ({ sube_id: sube, ise_giris: "2026-01-05", ucret_kurus: 4000000, gorev: "Kasiyer", departman: "Satış" });
      const pP = (await rpc(admin, "personel:iseGiris", { firmaId: fX, kisi, personel: pers(sX) })).json.sonuc.personelId as number;
      const pS = sqliteIseGiris(vt, { firmaId: f, kisi, personel: pers(s1) }).personelId;
      // ikinci kart (aynı kişi, başka şube): kişi alanı yansıması
      const pP2 = (await rpc(admin, "personel:iseGiris", { firmaId: fX, kisiId: (await sql("SELECT id FROM kisi WHERE tc_kimlik_no = $1", [tc]))[0].id, kisi, personel: { ...pers(sX3), ise_giris: "2026-02-01" } })).json.sonuc.personelId as number;
      const pS2 = sqliteIseGiris(vt, { firmaId: f, kisiId: vt.tek<any>("SELECT id FROM kisi WHERE tc_kimlik_no = :t", { t: tc })!.id, kisi, personel: { ...pers(s2), ise_giris: "2026-02-01" } }).personelId;
      const guncelP = async (id: number, d: Record<string, unknown>) => {
        const g = (await rpc(admin, "kayit:getir", "personel", id)).json.sonuc;
        return rpc(admin, "kayit:guncelle", "personel", id, { ...d, surum: g.surum });
      };
      const adimlar: Array<Record<string, unknown>> = [
        { lokasyon_id: [lP, lS] }, { gorev: ["Müdür", "Müdür"], departman: ["Yönetim", "Yönetim"] },
        { ucret_kurus: [4500000, 4500000] }, { sube_id: [sX4, s3] }, { telefon: ["5559998877", "5559998877"] },
      ].map((o) => o);
      for (const adim of adimlar) {
        const dP = Object.fromEntries(Object.entries(adim).map(([k, v]) => [k, (v as unknown[])[0]]));
        const dS = Object.fromEntries(Object.entries(adim).map(([k, v]) => [k, (v as unknown[])[1]]));
        // şube değişimi: aktif aynı kişi kartı başka şubede (pP2 sX3'te) çakışırdı; bu adımı pP2 olmayan şubeye taşır
        const r = await guncelP(pP, dP);
        expect(r.durum, JSON.stringify(r.json)).toBe(200);
        sqliteGuncelle(vt, pS, dS as any);
      }
      const ozet = (g: any) => ({ tarih: g.tarih === undefined ? undefined : "T", tur: g.tur, eski: g.eski_deger, yeni: g.yeni_deger, ucret: g.ucret_kurus });
      const gP = ((await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[]).filter((g) => g.tur !== "GİRİŞ").map(ozet).reverse();
      const gS = sqliteGecmis(vt, pS).filter((g: any) => g.tur !== "GİRİŞ").map(ozet).reverse();
      expect(gP.map((g) => g.tur).sort()).toEqual(["GÖREV", "LOKASYON", "ÜCRET", "ŞUBE"].sort());
      const sirala = (a: any[]) => [...a].sort((x, y) => x.tur.localeCompare(y.tur));
      // etiketler şube kodu/adına bağlı olduğundan karşılaştırma tür + ücret metni üzerinden
      expect(sirala(gP).map((g) => [g.tur, g.ucret, g.tur === "ÜCRET" ? g.yeni : null])).toEqual(sirala(gS).map((g) => [g.tur, g.ucret, g.tur === "ÜCRET" ? g.yeni : null]));
      // değişmeyen alan geçmişe satır yazmaz
      const once = ((await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[]).length;
      expect((await guncelP(pP, { gorev: "Müdür" })).durum).toBe(200);
      expect(((await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[]).length).toBe(once);
      // telefon kişi kartına ve diğer personel kartına yansıdı
      expect((await sql("SELECT telefon FROM kisi WHERE tc_kimlik_no = $1", [tc]))[0].telefon).toBe("5559998877");
      expect((await sql("SELECT telefon FROM personel WHERE id = $1", [pP2]))[0].telefon).toBe("5559998877");
      expect(vt.tek<any>("SELECT telefon FROM personel WHERE id = :i", { i: pS2 })!.telefon).toBe("5559998877");
      // çıkış ve geri alma: geçmiş + kişi durumu
      expect((await guncelP(pP, { isten_cikis: "2026-06-30", cikis_nedeni: "03" })).durum).toBe(200);
      let g2 = (await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[];
      expect(g2.find((g) => g.tur === "ÇIKIŞ")).toMatchObject({ tarih: "2026-06-30", yeni_deger: "2026-06-30 (kod 03)" });
      expect((await guncelP(pP, { isten_cikis: null })).durum).toBe(200);
      g2 = (await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[];
      expect(g2.filter((g) => g.tur === "ÇIKIŞ").map((g) => g.yeni_deger).sort()).toEqual(["2026-06-30 (kod 03)", "Aktif"]);
      // alan izni: ücret iznine sahip olmayan rol ücret değiştiremez, geçmiş yazılmaz
      const sayK = await kullanici("prs.say2", "SAYMAN", [fX]);
      const sonSurum = (await rpc(admin, "kayit:getir", "personel", pP)).json.sonuc.surum;
      const r = await rpc(sayK, "kayit:guncelle", "personel", pP, { ucret_kurus: 1, surum: sonSurum });
      expect(r.durum).toBe(403);
      expect(((await rpc(admin, "personel:gecmis", pP)).json.sonuc as any[]).filter((g) => g.tur === "ÜCRET").length).toBe(1);
    } finally { vt.kapat(); try { rmSync(klasor, { recursive: true, force: true }); } catch { /* kilit */ } }
  });
});
