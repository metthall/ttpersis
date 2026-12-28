import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { Veritabani, ekle as sqliteEkle, kisiKaydet as sqliteKisiKaydet, kisiListe as sqliteKisiListe, kisiSil as sqliteKisiSil, kisiTcAra as sqliteTcAra } from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { tcGecerli } from "../src/rpc/kisi.js";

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

describe.skipIf(!process.env.TT_PG_PASSWORD)("Kişi Kartı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_kisi_${Date.now().toString(36)}`;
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

  it("TC algoritması masaüstüyle aynı", () => {
    expect(tcGecerli(tcUret(12345678))).toBe(true);
    expect(tcGecerli("12345678901")).toBe(false);
    expect(tcGecerli("0123456789")).toBe(false);
  });

  it("EŞİTLİK: kaydet/güncelle/durum senkronu/personele yansıma/sil SQLite ile aynı; doğrulama hataları", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-kisi-"));
    const vt = new Veritabani(join(klasor, "k.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KX", unvan: "Örnek Firma X A.Ş." });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez X" });
      const tc = tcUret(11111111);
      const veri = { tc_kimlik_no: tc, ad: "Personel A", soyad: "Örnek", telefon: "5550000000", evli: 1, cocuk_sayisi: 2, cocuk_0_6_sayisi: 1, iban: "TR000000000000000000000001" };
      const yg = await rpc(admin, "kisi:kaydet", veri);
      expect(yg.durum, JSON.stringify(yg.json)).toBe(200);
      const kisiP = yg.json.sonuc as number;
      const kisiS = sqliteKisiKaydet(vt, veri);
      const norm = (x: any) => ({ tc: x.tc_kimlik_no, ad: x.ad, soyad: x.soyad, tel: x.telefon, evli: Number(x.evli), c: x.cocuk_sayisi, c06: x.cocuk_0_6_sayisi, durum: x.durum, iban: x.iban, aktif: x.aktif_personel_sayisi, top: x.toplam_personel_sayisi });
      const listeP = (await rpc(admin, "kisi:liste")).json.sonuc;
      expect(norm(listeP[0])).toEqual(norm(sqliteKisiListe(vt)[0]));
      expect(listeP[0].durum).toBe("PASİF");

      // aktif istihdam → AKTİF; telefon güncellemesi personele yansır
      const pP = (await sql("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Personel A','Örnek','2026-01-01',3303000) RETURNING id", [fX, sX, kisiP]))[0].id;
      const pS = sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, kisi_id: kisiS, ad: "Personel A", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 3303000 });
      expect((await rpc(admin, "kisi:kaydet", { telefon: "5551112233" }, kisiP)).durum).toBe(200);
      sqliteKisiKaydet(vt, { telefon: "5551112233" }, kisiS);
      expect((await sql("SELECT telefon FROM personel WHERE id = $1", [pP]))[0].telefon).toBe("5551112233");
      expect(vt.tek<{ telefon: string }>("SELECT telefon FROM personel WHERE id = :p", { p: pS })!.telefon).toBe("5551112233");
      const ikinci = (await rpc(admin, "kisi:liste")).json.sonuc[0];
      expect(norm(ikinci)).toEqual(norm(sqliteKisiListe(vt)[0]));
      expect(ikinci.durum).toBe("AKTİF"); expect(ikinci.aktif_firmalar).toBe("KX");

      // istihdamlar + tcAra
      const ist = (await rpc(admin, "kisi:istihdamlar", kisiP)).json.sonuc;
      expect(ist).toHaveLength(1); expect(ist[0]).toMatchObject({ firma_kod: "KX", sube_ad: "Merkez X", ucret_kurus: 3303000 });
      const ara = (await rpc(admin, "kisi:tcAra", ` ${tc.slice(0, 5)} ${tc.slice(5)} `)).json.sonuc;
      expect(ara.kisi.id).toBe(kisiP); expect(sqliteTcAra(vt, tc)!.kisi.id).toBe(kisiS);
      expect((await rpc(admin, "kisi:tcAra", tcUret(99999999))).json.sonuc).toBeNull();

      // doğrulama hataları (SQLite de reddeder)
      expect((await rpc(admin, "kisi:kaydet", { tc_kimlik_no: "12345678901", ad: "X", soyad: "Y" })).durum).toBe(422);
      expect(() => sqliteKisiKaydet(vt, { tc_kimlik_no: "12345678901", ad: "X", soyad: "Y" })).toThrow();
      expect((await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcUret(22222222), ad: "", soyad: "Y" })).durum).toBe(422);
      expect((await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcUret(22222222), ad: "A", soyad: "Y", cocuk_sayisi: 1, cocuk_0_6_sayisi: 2 })).durum).toBe(422);
      const tekrar = await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tc, ad: "Başka", soyad: "Kişi" });
      expect(tekrar.durum).toBe(409); expect(tekrar.json.hata).toBe("tekrar-kayit");
      expect((await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcUret(33333333), ad: "A", soyad: "B", bilinmeyen: { x: 1 } })).durum).toBe(422);
      expect((await rpc(admin, "kisi:kaydet", { ad: "A" }, 999999)).durum).toBe(404);

      // kara liste korunur; sil: bağlı kayıt varken 409, sonra silinir
      const kara = (await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcUret(44444444), ad: "Personel K", soyad: "Örnek", durum: "KARA_LİSTE", kara_liste_nedeni: "Deneme" })).json.sonuc;
      expect((await sql("SELECT durum FROM kisi WHERE id = $1", [kara]))[0].durum).toBe("KARA_LİSTE");
      const sil1 = await rpc(admin, "kisi:sil", kisiP);
      expect(sil1.durum).toBe(409); expect(sil1.json.hata).toBe("bagli-kayit");
      expect(() => sqliteKisiSil(vt, kisiS)).toThrow();
      expect((await rpc(admin, "kisi:sil", kara)).durum).toBe(200);
      expect((await sql("SELECT count(*)::int n FROM kisi WHERE id = $1", [kara]))[0].n).toBe(0);

      // çıkış verilince PASİF olur
      await sql("UPDATE personel SET isten_cikis = '2026-03-01' WHERE id = $1", [pP]);
      vt.calistir("UPDATE personel SET isten_cikis = '2026-03-01' WHERE id = :p", { p: pS });
      await rpc(admin, "kisi:kaydet", { ogrenim: "Lise" }, kisiP); sqliteKisiKaydet(vt, { ogrenim: "Lise" }, kisiS);
      expect((await rpc(admin, "kisi:liste")).json.sonuc.find((x: any) => x.id === kisiP).durum).toBe(sqliteKisiListe(vt)[0]!.durum);
      // denetim izi yazıldı
      const den = await sql("SELECT olay, islem FROM denetim_izi WHERE tablo = 'kisi'");
      expect(den.length).toBeGreaterThanOrEqual(4);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("yetki: firma kapsamı, TC/IBAN alan izni, rol, oturumsuz", async () => {
    // Y firmasında ayrı kişi
    const tcY = tcUret(55555555);
    const kY = (await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcY, ad: "Personel Y", soyad: "Örnek", iban: "TR000000000000000000000009" })).json.sonuc;
    await sql("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Personel Y','Örnek','2026-01-01',100)", [fY, sY, kY]);
    const kX = (await sql("SELECT id FROM kisi WHERE tc_kimlik_no = $1", [tcUret(11111111)]))[0].id;
    // yalnız X firmasına yetkili bordro sorumlusu (alan.tc / alan.iban var): Y kişisini görmez
    const bx = await kullanici("kisi.bx", "BORDRO_SORUMLUSU", [fX]);
    const liste = (await rpc(bx, "kisi:liste")).json.sonuc;
    expect(liste.map((x: any) => x.id)).toContain(kX);
    expect(liste.map((x: any) => x.id)).not.toContain(kY);
    expect((await rpc(bx, "kisi:istihdamlar", kY)).durum).toBe(404);
    expect((await rpc(bx, "kisi:tcAra", tcY)).json.sonuc).toBeNull();
    expect((await rpc(bx, "kisi:kaydet", { ad: "Hack" }, kY)).durum).toBe(404);
    expect((await rpc(bx, "kisi:sil", kY)).durum).toBe(404);
    // alan izni olmayan rol (SAYMAN: personel.oku var, personel.yaz ve alan.* yok)
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku"]);
    const say = await kullanici("kisi.say", "SAYMAN", [fX]);
    const sl = (await rpc(say, "kisi:liste")).json.sonuc.find((x: any) => x.id === kX);
    expect(sl.tc_kimlik_no).toBeNull(); expect(sl.iban).toBeNull(); expect(sl.ad).toBe("Personel A");
    expect((await rpc(say, "kisi:tcAra", tcUret(11111111))).json.hata).toBe("izin-yok");
    expect((await rpc(say, "kisi:kaydet", { ad: "X" }, kX)).json.hata).toBe("izin-yok");
    expect((await rpc(say, "kisi:sil", kX)).json.hata).toBe("izin-yok");
    const ist = (await rpc(say, "kisi:istihdamlar", kX)).json.sonuc;
    expect(ist[0].ucret_kurus).toBeNull();
    // görüntüleyici yazamaz
    const gor = await kullanici("kisi.gor", "FIRMA_GORUNTULEYICI", [fX]);
    expect((await rpc(gor, "kisi:kaydet", { ad: "X" }, kX)).json.hata).toBe("izin-yok");
    // oturumsuz
    expect((await http("POST", "/api/rpc/kisi:liste", undefined, { a: [] })).durum).toBe(401);
  });
});
