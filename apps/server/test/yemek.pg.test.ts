/**
 * Yan Haklar > Multinet (`yemek:*`): masaüstü (SQLite) ile sunucu (PostgreSQL) aynı yükleme önerisini, aynı kuruşu, aynı onay/geri alma/mahsup/defter/maliyete aktarma sonucunu üretir.
 * Ayrıca: yetki, firma kapsamı, denetim izi, onay engeli (ay bitmeden), 2026 öncesi dönem reddi.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import {
  Veritabani, ekle as sqliteEkle, maliyetYanHakListe, yanHakTarifeListe, yemekBakiyeDefteri, yemekDonemleri, yemekMahsupKaydet, yemekMaliyeteAktar,
  yemekYuklemeHesapla, yemekYuklemeOnayGeriAl, yemekYuklemeOnayla,
} from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Multinet / yemek kartı — masaüstü ve sunucu aynı", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntule = "", baskaFirma = "";
  const isci = { cagir: async () => null, durdur: () => undefined } as never;
  const sema = `t_yem_${Date.now().toString(36)}`;
  const klasor = mkdtempSync(join(tmpdir(), "yemek-"));
  const vt = new Veritabani(join(klasor, "b.db"), { kullanici: "test" });
  let fA = 0, fB = 0, fS = 0;
  const pg: Record<string, number> = {}, sq: Record<string, number> = {};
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
  /** Kimlikleri karşılaştırma dışında bırak: personelId'yi anahtar adına çevir, lokasyonId'yi varlık kontrolüne indirge. */
  const norm = (o: any, harita: Record<string, number>) => JSON.parse(JSON.stringify(o, (k, v) => (
    k === "personelId" ? Object.entries(harita).find(([, id]) => id === v)?.[0]
      : k === "lokasyonId" ? (v == null ? null : "lokasyon")
        : v
  )));

  beforeAll(async () => {
    vt.migrasyonUygula();
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('YA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('YB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    fS = sqliteEkle(vt, "firma", { kod: "YA", unvan: "Örnek Firma A A.Ş." });
    const subeP = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [fA]))[0].id;
    const subeS = sqliteEkle(vt, "sube", { firma_id: fS, kod: "01", ad: "Merkez" });
    const lok: Array<[string, string, string, string | null]> = [["M1", "Mağaza İstanbul", "MAĞAZA", "İstanbul"], ["M2", "Mağaza Ankara", "MAĞAZA", "Ankara"], ["D1", "Depo Bir", "DEPO", "İstanbul"], ["B1", "Bölge Ofisi", "BÖLGE", null]];
    const lokP: Record<string, number> = {}, lokS: Record<string, number> = {};
    for (const [kod, ad, birim, il] of lok) {
      lokP[kod] = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim, il) VALUES ($1,$2,$3,$4,$5) RETURNING id", [fA, kod, ad, birim, il]))[0].id;
      lokS[kod] = sqliteEkle(vt, "lokasyon", { firma_id: fS, kod, ad, birim, il });
    }
    const aktP = (await sql("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'uydurma.xlsx','Kasım','AYLIK','t','2026-11-01','2026-11-30',4,0,0) RETURNING id", [fA]))[0].id;
    const aktS = vt.calistir("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES (:f,'uydurma.xlsx','Kasım','AYLIK','t','2026-11-01','2026-11-30',4,0,0)", { f: fS }).sonId;
    // Personel, lokasyon, puantaj günü (Kasım 2026'da giriş-çıkış olan gün sayısı)
    const kisiler: Array<[string, string, string | null, number, string | null]> = [
      ["P1", "M1", null, 10, null], ["P2", "M2", null, 5, null], ["P3", "D1", null, 0, null], ["P4", "B1", null, 3, null], ["P5", "M1", null, 4, "2026-09-30"],
    ];
    for (const [ad, kod, , gun, cikis] of kisiler) {
      pg[ad] = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, lokasyon_id, sicil_no) VALUES ($1,$2,$3,'Örnek','2025-01-05',$4,3303000,$5,$3) RETURNING id", [fA, subeP, ad, cikis, lokP[kod]]))[0].id;
      sq[ad] = sqliteEkle(vt, "personel", { firma_id: fS, sube_id: subeS, ad, soyad: "Örnek", ise_giris: "2025-01-05", isten_cikis: cikis, ucret_kurus: 3303000, lokasyon_id: lokS[kod]!, sicil_no: ad });
      if (!gun) continue;
      const kp = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES ($1,$2,$2,$3) RETURNING id", [fA, ad, pg[ad]]))[0].id;
      const ks = vt.calistir("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES (:f,:a,:a,:p)", { f: fS, a: ad, p: sq[ad]! }).sonId;
      for (let g = 2; g < 2 + gun; g++) {
        const t = `2026-11-${String(g).padStart(2, "0")}`;
        await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id) VALUES ($1,$2,'09:00','18:00',$3)", [kp, t, aktP]);
        vt.calistir("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id) VALUES (:k,:t,'09:00','18:00',:a)", { k: ks, t, a: aktS });
      }
    }
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntule = await kullanici("yem.goruntule", "GORUNTULEYICI", [fA]);
    baskaFirma = await kullanici("yem.baska", "MUHASEBE", [fB]);
  }, 60_000);
  afterAll(async () => {
    vt.kapat(); rmSync(klasor, { recursive: true, force: true });
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("tarife, dönemler ve Kasım yükleme önerisi masaüstüyle aynı (kuruşu kuruşuna); bölge ofisi ve eski çıkış hariç", async () => {
    const t = (await rpc(admin, "yemek:tarife")).json.sonuc;
    // Sunucuya özgü iki yol kuralı (göç 0036) dışında tarife masaüstüyle birebir aynı
    const yalin = t.map(({ tamAyGun, kapsam, ...x }: any) => ({ ...x, id: 0 }));
    expect(yalin).toEqual(yanHakTarifeListe(vt).map((x) => ({ ...x, id: 0 })));
    expect(t.filter((x: any) => x.tamAyGun || x.kapsam).map((x: any) => [x.bolge, x.tamAyGun ?? null, x.kapsam ?? null])).toEqual([["ISTANBUL", 26, null], ["IZMIR", null, "Westpark, Novada"]]);
    expect((await rpc(admin, "yemek:donemler", fA)).json.sonuc).toEqual(yemekDonemleri(vt, fS));
    const sunucu = (await rpc(admin, "yemek:yukleme", fA, 2026, 11)).json.sonuc;
    const masa = yemekYuklemeHesapla(vt, fS, 2026, 11);
    expect(norm({ ...sunucu, firmaId: 0 }, pg)).toEqual(norm({ ...masa, firmaId: 0 }, sq));
    const ad = (o: any) => o.satirlar.map((s: any) => s.ad);
    expect(ad(sunucu)).toEqual(expect.arrayContaining(["P1 Örnek", "P2 Örnek", "P3 Örnek"]));
    expect(ad(sunucu)).not.toContain("P4 Örnek"); // BÖLGE birimi yemek kartı almaz
    // somut kuruş: P1 10 gün × 423 TL yemek + İstanbul yolu min(139×10, 3628)
    const p1 = sunucu.satirlar.find((s: any) => s.ad === "P1 Örnek");
    expect(p1.lokasyonId).toBeGreaterThan(0);
    expect(p1.fiiliGun).toBe(10); expect(p1.yemekKurus).toBe(423000); expect(p1.yolKurus).toBe(139000);
    expect(sunucu.satirlar.find((s: any) => s.ad === "P3 Örnek").yemekKurus).toBe(1000000); // Depo: sabit
  });

  it("mahsup → onayla → defter → maliyete aktar → geri al: her adımda masaüstüyle aynı; denetim izi", async () => {
    expect((await rpc(admin, "yemek:mahsup", fA, pg.P1, 2026, 11, 50000)).durum).toBe(200);
    yemekMahsupKaydet(vt, fS, sq.P1!, 2026, 11, 50000);
    const ek = (await rpc(admin, "yemek:yukleme", fA, 2026, 11)).json.sonuc;
    expect(norm({ ...ek, firmaId: 0 }, pg)).toEqual(norm({ ...yemekYuklemeHesapla(vt, fS, 2026, 11), firmaId: 0 }, sq));
    expect(ek.satirlar.find((s: any) => s.ad === "P1 Örnek").yuklenecekKurus).toBe(423000 + 139000 - 50000);

    const o = await rpc(admin, "yemek:onayla", fA, 2026, 11, [pg.P1, pg.P3]);
    expect(o.json.sonuc).toEqual(yemekYuklemeOnayla(vt, fS, 2026, 11, [sq.P1!, sq.P3!]));
    expect(norm((await rpc(admin, "yemek:yukleme", fA, 2026, 11)).json.sonuc.satirlar, pg)).toEqual(norm(yemekYuklemeHesapla(vt, fS, 2026, 11).satirlar, sq));
    // onaylı satırın mahsubu değişmez
    expect((await rpc(admin, "yemek:mahsup", fA, pg.P1, 2026, 11, 1)).json.hata).toBe("onayli");
    const d = (await rpc(admin, "yemek:defter", fA, 2026)).json.sonuc;
    expect(norm(d, pg)).toEqual(norm(yemekBakiyeDefteri(vt, fS, 2026), sq));
    expect(d).toHaveLength(2);

    expect((await rpc(admin, "yemek:maliyeteAktar", fA, 2026, 11)).json.sonuc).toEqual(yemekMaliyeteAktar(vt, fS, 2026, 11));
    const maliyetP = (await sql("SELECT birim, tur, toplam_kurus::int AS t, net_kurus::int AS n FROM maliyet_yan_hak WHERE firma_id = $1 ORDER BY birim", [fA]));
    const maliyetS = maliyetYanHakListe(vt, fS, 2026, 11).map((m) => ({ birim: m.birim, tur: m.tur, t: m.toplamKurus, n: m.netKurus })).sort((a, b) => a.birim.localeCompare(b.birim, "tr"));
    expect(maliyetP.map((m: any) => ({ birim: m.birim, tur: m.tur, t: m.t, n: m.n }))).toEqual(maliyetS);
    expect(maliyetP.length).toBeGreaterThan(0);

    expect((await rpc(admin, "yemek:onayGeriAl", fA, 2026, 11, [pg.P1, pg.P2])).json.sonuc).toBe(yemekYuklemeOnayGeriAl(vt, fS, 2026, 11, [sq.P1!, sq.P2!]));
    expect(norm((await rpc(admin, "yemek:yukleme", fA, 2026, 11)).json.sonuc.satirlar, pg)).toEqual(norm(yemekYuklemeHesapla(vt, fS, 2026, 11).satirlar, sq));
    expect((await rpc(admin, "yemek:defter", fA, 2026)).json.sonuc).toHaveLength(1);
    const izler = (await sql("SELECT islem FROM denetim_izi WHERE tablo = 'yemek_yukleme' ORDER BY id")).map((r: any) => r.islem);
    expect(izler).toEqual(["EKLE", "EKLE", "GÜNCELLE", "GÜNCELLE"]); // mahsup P1, onay P3 (ekle), onay P1 (güncelle), geri al P1
  });

  it("ay bitmeden onay engeli, 2026 öncesi red, yetki ve firma kapsamı", async () => {
    const simdi = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
    const yil = simdi.getFullYear(), ay = simdi.getMonth() + 1;
    const gelecek = (await rpc(admin, "yemek:yukleme", fA, yil, ay)).json.sonuc;
    expect(gelecek.onayEngeli).toBe(yemekYuklemeHesapla(vt, fS, yil, ay).onayEngeli);
    expect(gelecek.onayEngeli).toContain("henüz bitmedi");
    expect((await rpc(admin, "yemek:onayla", fA, yil, ay, [pg.P1])).json.hata).toBe("onay-engeli");
    expect((await rpc(admin, "yemek:yukleme", fA, 2025, 12)).durum).toBe(422);
    // muhasebe izni olmayan görüntüleyici ne okuyabilir ne yazabilir
    expect((await rpc(goruntule, "yemek:yukleme", fA, 2026, 11)).durum).toBe(403);
    expect((await rpc(goruntule, "yemek:mahsup", fA, pg.P2, 2026, 11, 100)).durum).toBe(403);
    expect((await rpc(goruntule, "yemek:onayla", fA, 2026, 11, [pg.P2])).durum).toBe(403);
    expect((await rpc(goruntule, "yemek:maliyeteAktar", fA, 2026, 11)).durum).toBe(403);
    // başka firmaya yetkili kullanıcı bu firmayı göremez/yazamaz
    for (const [kanal, ...a] of [["yemek:yukleme", fA, 2026, 11], ["yemek:donemler", fA], ["yemek:defter", fA, 2026], ["yemek:mahsup", fA, pg.P2, 2026, 11, 100], ["yemek:onayla", fA, 2026, 11, [pg.P2]], ["yemek:onayGeriAl", fA, 2026, 11, [pg.P2]], ["yemek:maliyeteAktar", fA, 2026, 11]] as Array<[string, ...unknown[]]>) {
      const r = await rpc(baskaFirma, kanal, ...a);
      expect([403], `${kanal} → ${r.durum}`).toContain(r.durum);
    }
    // oturumsuz
    expect((await rpc("", "yemek:yukleme", fA, 2026, 11)).durum).toBe(401);
  });
});
