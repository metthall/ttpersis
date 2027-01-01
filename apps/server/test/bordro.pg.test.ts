import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { Veritabani, bordroGetir as sqliteGetir, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, odemeAyi as sqliteOdemeAyi, odemeBirinciSabitle as sqliteBirinci, odemeEksiCoz as sqliteEksi, odemeBirinciAc as sqliteBirinciAc, odemeKalemSirasiDegistir as sqliteKalemSirasi, odemeEksiGeriAl as sqliteEksiGeriAl, donemKilitle as sqliteKilitle, cikisKaydet as sqliteCikis, cikisGetir as sqliteCikisGetir, cikisSil as sqliteCikisSil, type PuantajGirdi } from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { bordroGetir as pgBordroGetir } from "../src/bordro/servis.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

const pt = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });

// Uydurma veri: kişi → [ücret kuruş, ise giriş, tahakkuk]
const KISILER = [
  { ad: "Personel A", ucret: 3303000, giris: "2026-01-01", sekil: "NET" },
  { ad: "Personel B", ucret: 5000000, giris: "2026-01-01", sekil: "NET" },
  { ad: "Personel C", ucret: 4200000, giris: "2026-02-10", sekil: "NET" },
];
// ay → kişi sırası → puantaj
const PUANTAJ: Record<number, Array<Partial<PuantajGirdi>>> = {
  1: [{}, { fm1Saat: "10", odemeler: { "TEST PRİM": 150000 } }, {}],
  2: [{ primGunu: 28 }, { kesintiler: { "ÖZEL KESİNTİ": 25000 } }, { primGunu: 19 }],
  3: [{ odemeler: { "TEST PRİM": 50000 }, fm2Saat: "4" }, { fm1Saat: "6.5" }, {}],
};

describe.skipIf(!process.env.TT_DB_PASSWORD)("Aylık Bordro — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_brd_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, sA = 0, sB = 0;
  const pA: number[] = [];
  let pBdis = 0;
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
  const kilitAl = (b: string, f: number, yil: number, ay: number) => http("POST", "/api/kilit", b, { firmaId: f, yil, ay });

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
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    sA = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'01','Merkez','0.02') RETURNING id", [fA]))[0].id;
    sB = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez B') RETURNING id", [fB]))[0].id;
    await sql("INSERT INTO odeme_tanimi (firma_id, baslangic, ad) VALUES (NULL,'2026-01','TEST PRİM')");
    await sql("INSERT INTO kesinti_tanimi (firma_id, baslangic, ad) VALUES (NULL,'2026-01','ÖZEL KESİNTİ')");
    for (const k of KISILER) {
      pA.push((await sql(
        `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tahakkuk_sekli) VALUES ($1,$2,$3,'Örnek',$4,$5,$6) RETURNING id`,
        [fA, sA, k.ad, k.giris, k.ucret, k.sekil]))[0].id);
    }
    pBdis = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel B','Örnek','2026-01-01',3303000) RETURNING id", [fB, sB]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const ayYaz = async (b: string, ay: number) => {
    const kayitlar = pA.map((id, i) => ({ personelId: id, puantaj: pt(PUANTAJ[ay]![i]) }));
    return rpc(b, "bordro:puantajKaydet", fA, 2026, ay, kayitlar);
  };

  it("EŞİTLİK: aynı girdi PG/sunucu yolu ile SQLite/Electron yolunda kuruşu kuruşuna aynı sonucu verir (3 ay, devir zinciri, kilit)", async () => {
    // --- SQLite yolu (masaüstü) ---
    const klasor = mkdtempSync(join(tmpdir(), "bordro-esit-"));
    const vt = new Veritabani(join(klasor, "e.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BA", unvan: "Örnek Firma A A.Ş." });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
      sqliteEkle(vt, "odeme_tanimi", { firma_id: null, baslangic: "2026-01", ad: "TEST PRİM" });
      sqliteEkle(vt, "kesinti_tanimi", { firma_id: null, baslangic: "2026-01", ad: "ÖZEL KESİNTİ" });
      const sid = KISILER.map((k) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: k.ad, soyad: "Örnek", ise_giris: k.giris, ucret_kurus: k.ucret }));
      // --- PG yolu ---
      expect((await kilitAl(admin, fA, 2026, 1)).durum).toBe(200);
      for (const ay of [1, 2, 3]) {
        if (ay > 1) expect((await kilitAl(admin, fA, 2026, ay)).durum).toBe(200);
        const y = await ayYaz(admin, ay);
        expect(y.durum).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, sid.map((id, i) => ({ personelId: id, puantaj: pt(PUANTAJ[ay]![i]) })));
        // taslak sonuç karşılaştırma
        const sunucu = (await rpc(admin, "bordro:getir", fA, 2026, ay)).json.sonuc;
        const yerel = sqliteGetir(vt, f, 2026, ay);
        expect(sunucu.satirlar).toHaveLength(yerel.satirlar.length);
        for (const ys of yerel.satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === ys.ad);
          expect(ps, `${ys.ad} ay ${ay}`).toBeTruthy();
          const a = ps.sonuc, b = ys.sonuc as any;
          for (const alan of ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "sgkIsci", "damga", "devirMatrahSonra", "auDevirMatrahSonra"]) {
            if (b[alan] !== undefined) expect(String(a[alan]), `${ys.ad} ay ${ay} ${alan}`).toBe(String(b[alan]));
          }
          expect(ps.devirMatrah).toBe(ys.devirMatrah);
          expect(ps.auDevirMatrah).toBe(ys.auDevirMatrah);
        }
        // kilitle → kilitli ay da aynı (kayıtlı sonuçtan)
        expect((await rpc(admin, "bordro:kilitle", fA, 2026, ay)).durum).toBe(200);
        sqliteKilitle(vt, f, 2026, ay);
        const sunucuK = (await rpc(admin, "bordro:getir", fA, 2026, ay)).json.sonuc;
        const yerelK = sqliteGetir(vt, f, 2026, ay);
        expect(sunucuK.durum).toBe("KİLİTLİ");
        for (const ys of yerelK.satirlar) {
          const ps = sunucuK.satirlar.find((x: any) => x.ad === ys.ad);
          expect(String(ps.sonuc.netOdenecek)).toBe(String((ys.sonuc as any).netOdenecek));
          expect(String(ps.sonuc.brutToplam)).toBe(String((ys.sonuc as any).brutToplam));
        }
      }
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
    // sonuç satırlarında motor sürümü ve parametre özeti kayıtlı
    const k = await sql("SELECT motor_surumu, parametre_ozeti FROM bordro_satiri LIMIT 1");
    expect(k[0].motor_surumu).toBeTruthy();
    expect(k[0].parametre_ozeti).toMatch(/^[0-9a-f]{16}$/);
    const g = (await rpc(admin, "bordro:getir", fA, 2026, 1)).json.sonuc;
    expect(g.motorSurumu).toBeTruthy();
    expect(g.parametreOzeti).toBe(k[0].parametre_ozeti);
    expect(g.satirlar[0].brd).toMatch(/^BA-01-0126-/);
  });

  it("kilit zinciri: sırasız kilit/açma reddedilir; kilitli aya yazılamaz; sırayla açılır", async () => {
    // önceki testten 1-3. aylar kilitli. Ocak kilidini açmayı dene → 3. ay kilitli olduğu için reddedilir
    await kilitAl(admin, fA, 2026, 1);
    const ac1 = await rpc(admin, "bordro:kilidiAc", fA, 2026, 1);
    expect(ac1.durum).toBe(409);
    expect(ac1.json.hata).toBe("kilit-sirasi");
    // kilitli aya yazma
    await kilitAl(admin, fA, 2026, 3);
    const yaz = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 3, [{ personelId: pA[0], puantaj: pt({ primGunu: 20 }) }]);
    expect(yaz.durum).toBe(409);
    expect(yaz.json.hata).toBe("ay-kilitli");
    // 3 → 2 → 1 sırayla aç
    for (const ay of [3, 2, 1]) {
      await kilitAl(admin, fA, 2026, ay);
      expect((await rpc(admin, "bordro:kilidiAc", fA, 2026, ay)).durum).toBe(200);
    }
    // Şubat, Ocak TASLAKken kilitlenemez? Önce Ocak'ı kilitle gerekmeden Şubat'ı kilitlemeyi dene
    await kilitAl(admin, fA, 2026, 2);
    const sirasiz = await rpc(admin, "bordro:kilitle", fA, 2026, 2);
    expect(sirasiz.durum).toBe(409);
    expect(sirasiz.json.hata).toBe("kilit-sirasi");
    // denetim izinde kilit olayları
    const d = await sql("SELECT olay FROM denetim_izi WHERE olay IN ('AY_KILITLENDI','AY_KILIDI_ACILDI')");
    expect(d.length).toBeGreaterThanOrEqual(6);
  });

  it("devir zinciri: Mart satırı Şubat'ın GV matrahı devrini taşır; kilitliyken kaynak 'ay bordrosu'", async () => {
    for (const ay of [1, 2, 3]) {
      await kilitAl(admin, fA, 2026, ay);
      expect((await rpc(admin, "bordro:kilitle", fA, 2026, ay)).durum).toBe(200);
    }
    const sat = (ay: number) => rpc(admin, "bordro:getir", fA, 2026, ay).then((r) => r.json.sonuc.satirlar.find((s: any) => s.ad === "Personel B"));
    const [o, s, m] = [await sat(1), await sat(2), await sat(3)];
    expect(m.devirKaynagi).toMatch(/2\. ay bordrosu/);
    expect(Number(s.devirMatrah)).toBeCloseTo(Number(o.sonuc.devirMatrahSonra), 2);
    expect(Number(m.devirMatrah)).toBeCloseTo(Number(s.sonuc.devirMatrahSonra), 2);
    for (const ay of [3, 2, 1]) { await kilitAl(admin, fA, 2026, ay); await rpc(admin, "bordro:kilidiAc", fA, 2026, ay); }
  });

  it("dönem kilidi (423): kilitsiz yazma/kilitleme reddedilir; başkası tutarken reddedilir", async () => {
    const b2 = await kullanici("bordrocu2", "BORDRO_SORUMLUSU", [fA]);
    const kilitsiz = await rpc(b2, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }]);
    expect(kilitsiz.durum).toBe(423);
    expect((await rpc(b2, "bordro:donemAc", fA, 2026, 4)).durum).toBe(423);
    expect((await rpc(b2, "bordro:kilitle", fA, 2026, 4)).durum).toBe(403); // bordro.kilitle rolde yok
    const y2 = await kullanici("yonetici2", "YONETICI", [fA]);
    expect((await rpc(y2, "bordro:kilitle", fA, 2026, 4)).durum).toBe(423); // izni var, dönem kilidi yok
    expect((await kilitAl(admin, fA, 2026, 4)).durum).toBe(200);
    expect((await kilitAl(b2, fA, 2026, 4)).durum).toBe(409); // başkası tutuyor
    expect((await rpc(b2, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }])).durum).toBe(423);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }])).durum).toBe(200);
  });

  it("kişi kilidi: kilitli kişi yazılamaz (409), diğeri yazılır; açınca yazılır; başka firmanın kişisi reddedilir", async () => {
    await kilitAl(admin, fA, 2026, 9);
    const k = await rpc(admin, "bordro:kisiKilidi", fA, 2026, 9, [pA[0]], true);
    expect(k.durum).toBe(200);
    expect((await rpc(admin, "bordro:kisiKilitleri", fA, 2026, 9)).json.sonuc).toEqual([pA[0]]);
    const red = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 9, [{ personelId: pA[0], puantaj: pt() }]);
    expect(red.durum).toBe(409);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 9, [{ personelId: pA[1], puantaj: pt() }])).durum).toBe(200);
    expect((await rpc(admin, "bordro:kisiKilidi", fA, 2026, 9, [pBdis], true)).durum).toBe(404);
    expect((await rpc(admin, "bordro:kisiKilidi", fA, 2026, 9, [pA[0]], false)).durum).toBe(200);
    const acilan = (await rpc(admin, "bordro:getir", fA, 2026, 9)).json.sonuc.satirlar.find((s: any) => s.personelId === pA[0]);
    expect(acilan.kilitli).toBe(false);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 9, [{ personelId: pA[0], surum: acilan.kayitSurum, puantaj: pt() }])).durum).toBe(200);
  });

  it("kayıt sürümü (409): bayat sürümle yazma reddedilir; doğru sürümle yazılır ve sürüm artar", async () => {
    await kilitAl(admin, fA, 2026, 4);
    const g = (await rpc(admin, "bordro:getir", fA, 2026, 4)).json.sonuc.satirlar.find((s: any) => s.personelId === pA[0]);
    expect(g.kayitSurum).toBeGreaterThanOrEqual(1);
    const ilk = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], surum: g.kayitSurum, puantaj: pt({ primGunu: 25 }) }]);
    expect(ilk.durum).toBe(200);
    expect(ilk.json.sonuc[0].kayitSurum).toBe(g.kayitSurum + 1);
    const bayat = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], surum: g.kayitSurum, puantaj: pt({ primGunu: 20 }) }]);
    expect(bayat.durum).toBe(409);
    expect(bayat.json.hata).toBe("surum-cakismasi");
    expect(bayat.json.guncelSurum).toBe(g.kayitSurum + 1);
    const surumsuz = await rpc(admin, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt({ primGunu: 20 }) }]);
    expect(surumsuz.durum).toBe(400);
    // denetim: eski/yeni puantaj
    const d = await sql("SELECT eski, yeni FROM denetim_izi WHERE tablo='bordro_satiri' AND islem='GÜNCELLE' ORDER BY id DESC LIMIT 1");
    expect(d[0].eski.puantaj.primGunu).toBe(30);
    expect(d[0].yeni.puantaj.primGunu).toBe(25);
  });

  it("firma yalıtımı: B firması kullanıcısı A firmasının bordrosunu göremez/yazamaz; A kişisi B firmasına işlenemez", async () => {
    const kb = await kullanici("firmab.bordro", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(kb, "bordro:getir", fA, 2026, 4)).durum).toBe(403);
    expect((await rpc(kb, "bordro:getir", fA, 2026, 4)).json.hata).toBe("firma-izni-yok");
    expect((await kilitAl(kb, fA, 2026, 4)).durum).toBe(403);
    expect((await rpc(kb, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }])).durum).toBe(403);
    expect((await rpc(kb, "bordro:gecmis", pA[0])).durum).toBe(404);
    expect((await rpc(kb, "bordro:kilitle", fA, 2026, 4)).durum).toBe(403);
    // B kendi firmasında çalışır, A'nın personelini B ayına yazamaz
    expect((await kilitAl(kb, fB, 2026, 4)).durum).toBe(200);
    const capraz = await rpc(kb, "bordro:puantajKaydet", fB, 2026, 4, [{ personelId: pA[0], puantaj: pt() }]);
    expect(capraz.durum).toBe(404);
    const kendi = await rpc(kb, "bordro:puantajKaydet", fB, 2026, 4, [{ personelId: pBdis, puantaj: pt() }]);
    expect(kendi.durum).toBe(200);
    // B'nin listesinde A personeli yok
    const lst = (await rpc(kb, "bordro:getir", fB, 2026, 4)).json.sonuc.satirlar;
    expect(lst.map((s: any) => s.personelId)).toEqual([pBdis]);
  });

  it("rol izinleri: görüntüleyici yalnız okur; yazma ve kilit ayrı izinler", async () => {
    const gor = await kullanici("goruntuleyici.b", "GORUNTULEYICI", [fA]);
    expect((await rpc(gor, "bordro:getir", fA, 2026, 4)).durum).toBe(200);
    expect((await rpc(gor, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }])).json.hata).toBe("izin-yok");
    expect((await rpc(gor, "bordro:kilitle", fA, 2026, 4)).durum).toBe(403);
    expect((await rpc(gor, "bordro:donemAc", fA, 2026, 4)).durum).toBe(403);
    expect((await http("POST", "/api/rpc/bordro:getir", undefined, { a: [fA, 2026, 4] })).durum).toBe(401);
    // geçersiz girdi
    expect((await rpc(admin, "bordro:getir", fA, 2026, 13)).durum).toBe(422);
    expect((await rpc(admin, "bordro:getir", "x", 2026, 4)).durum).toBe(422);
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: { ...pt(), hileli: 1 } }])).durum).toBe(422);
  });

  it("alan maskeleme: alan.ucret izni yoksa tutarlar yanıtta yok, tutar yazma reddedilir", async () => {
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "bordro.oku", "bordro.yaz"]);
    const m = await kullanici("maskeli.k", "SAYMAN", [fA]);
    const g = (await rpc(m, "bordro:getir", fA, 2026, 4)).json.sonuc;
    expect(g.satirlar.length).toBeGreaterThan(0);
    for (const s of g.satirlar) {
      expect(s.ucretKurus).toBe(0);
      expect(s.sonuc).toBeNull();
      expect(s.devirMatrah).toBe("");
      expect(s.puantaj.odemeler).toEqual({});
    }
    expect(JSON.stringify(g)).not.toContain("3303000");
    await kilitAl(m, fA, 2026, 4);
    expect((await rpc(m, "bordro:puantajKaydet", fA, 2026, 4, [{ personelId: pA[0], puantaj: pt() }])).json.hata).toBe("alan-izni-yok");
    const h = await rpc(m, "bordro:gecmis", pA[0]);
    expect(h.durum).toBe(200);
    for (const x of h.json.sonuc) expect(x.netOdenecekKurus).toBe(0);
    // yönetici tutarı görür
    const a = (await rpc(admin, "bordro:getir", fA, 2026, 4)).json.sonuc.satirlar[0];
    expect(a.ucretKurus).toBeGreaterThan(0);
  });

  it("dönem aç: şubesiz firma 422; açılan dönem tekrar açılınca yeni oluşmaz", async () => {
    const fs = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BS','Örnek Şubesiz A.Ş.') RETURNING id"))[0].id;
    await kilitAl(admin, fs, 2026, 5);
    expect((await rpc(admin, "bordro:donemAc", fs, 2026, 5)).json.hata).toBe("sube-yok");
    await kilitAl(admin, fA, 2026, 6);
    expect((await rpc(admin, "bordro:donemAc", fA, 2026, 6)).json.sonuc.yeni).toBe(1);
    expect((await rpc(admin, "bordro:donemAc", fA, 2026, 6)).json.sonuc.yeni).toBe(0);
  });

  it("şube ekleme: kimlik/rol/firma yetkisinden geçer, denetim yazılır; başka firmaya eklenemez", async () => {
    const yeni = await rpc(admin, "kayit:ekle", "sube", { firma_id: fA, kod: "02", ad: "Şube 2", sgk_sicil_no: "0000000000000000000000000", isveren_istisna_orani: "0.05" });
    expect(yeni.durum).toBe(200);
    expect((await rpc(admin, "kayit:ekle", "sube", { firma_id: fA, kod: "02", ad: "Yine" })).json.hata).toBe("tekrar-kayit");
    expect((await http("POST", "/api/rpc/kayit:ekle", undefined, { a: ["sube", { firma_id: fA, kod: "09", ad: "x" }] })).durum).toBe(401);
    const gor = await kullanici("sube.gor", "GORUNTULEYICI", [fA]);
    expect((await rpc(gor, "kayit:ekle", "sube", { firma_id: fA, kod: "03", ad: "x" })).durum).toBe(403);
    const kb = await kullanici("sube.b", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(kb, "kayit:ekle", "sube", { firma_id: fA, kod: "04", ad: "x" })).durum).toBe(403);
    const d = await sql("SELECT kullanici FROM denetim_izi WHERE tablo='sube' AND islem='EKLE' AND kayit_id=$1", [yeni.json.sonuc]);
    expect(d).toHaveLength(1);
  });

  it("EŞİTLİK — her ay tekrarlanan kalemler: önceki aydan gelir, elle girilen/durdurulan korunur (SQLite ile aynı)", async () => {
    const fC = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BC','Örnek Firma C A.Ş.') RETURNING id"))[0].id;
    const sC = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez C') RETURNING id", [fC]))[0].id;
    await sql("INSERT INTO odeme_tanimi (firma_id, baslangic, ad, tekrar) VALUES ($1,'2026-01','AYLIK YARDIM', TRUE)", [fC]);
    await sql("INSERT INTO kesinti_tanimi (firma_id, baslangic, ad, tekrar) VALUES ($1,'2026-01','SABİT KESİNTİ', TRUE)", [fC]);
    const kisiler = ["Personel A", "Personel B", "Personel C"];
    const pc: number[] = [];
    for (const ad of kisiler) pc.push((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek','2026-01-01',4000000) RETURNING id", [fC, sC, ad]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-tekrar-"));
    const vt = new Veritabani(join(klasor, "t.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BC", unvan: "Örnek Firma C A.Ş." });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez C", isveren_istisna_orani: "0.02" });
      sqliteEkle(vt, "odeme_tanimi", { firma_id: f, baslangic: "2026-01", ad: "AYLIK YARDIM", tekrar: 1 });
      sqliteEkle(vt, "kesinti_tanimi", { firma_id: f, baslangic: "2026-01", ad: "SABİT KESİNTİ", tekrar: 1 });
      const sid = kisiler.map((ad) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4000000 }));
      const plan: Record<number, Array<Partial<PuantajGirdi>>> = {
        1: [{ odemeler: { "AYLIK YARDIM": 200000 }, kesintiler: { "SABİT KESİNTİ": 30000 } }, { odemeler: { "AYLIK YARDIM": 100000 } }, {}],
        2: [{}, { elleTekrar: ["o:AYLIK YARDIM"] }, { odemeler: { "AYLIK YARDIM": 50000 } }],
        3: [{ odemeler: { "AYLIK YARDIM": 250000 } }, {}, {}],
      };
      for (const ay of [1, 2, 3]) {
        expect((await kilitAl(admin, fC, 2026, ay)).durum).toBe(200);
        const y = await rpc(admin, "bordro:puantajKaydet", fC, 2026, ay, pc.map((id, i) => ({ personelId: id, puantaj: pt(plan[ay]![i]) })));
        expect(y.durum, JSON.stringify(y.json)).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, sid.map((id, i) => ({ personelId: id, puantaj: pt(plan[ay]![i]) })));
        const sunucu = (await rpc(admin, "bordro:getir", fC, 2026, ay)).json.sonuc;
        const yerel = sqliteGetir(vt, f, 2026, ay);
        for (const ys of yerel.satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === ys.ad);
          for (const alan of ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "devirMatrahSonra"]) expect(String(ps.sonuc[alan]), `${ys.ad} ay ${ay} ${alan}`).toBe(String((ys.sonuc as any)[alan]));
          expect(ps.puantaj.odemeler).toEqual(ys.puantaj.odemeler);
          expect(ps.puantaj.kesintiler).toEqual(ys.puantaj.kesintiler);
        }
        await rpc(admin, "bordro:kilitle", fC, 2026, ay); sqliteKilitle(vt, f, 2026, ay);
      }
      // taşınan değerler gerçekten geldi mi: Şubat'ta A'nın yardımı 200000, B durdurulmuş (0), C kendi 50000; Mart'ta B yardımı yok
      const sub = (await rpc(admin, "bordro:getir", fC, 2026, 2)).json.sonuc.satirlar;
      expect(sub.find((x: any) => x.ad === "Personel A").puantaj.odemeler["AYLIK YARDIM"]).toBe(200000);
      expect(sub.find((x: any) => x.ad === "Personel B").puantaj.odemeler["AYLIK YARDIM"]).toBeUndefined();
      expect(sub.find((x: any) => x.ad === "Personel A").puantaj.kesintiler["SABİT KESİNTİ"]).toBe(30000);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("EŞİTLİK — izin ve avans otomasyonu: prim günü izinden, avans kesintisi avanstan (SQLite ile aynı); kilitli ay, çakışma, 409, yalıtım", async () => {
    const fD = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BD','Örnek Firma D A.Ş.') RETURNING id"))[0].id;
    const sD = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez D') RETURNING id", [fD]))[0].id;
    const ad = ["Personel A", "Personel B", "Personel C"];
    const pd: number[] = [];
    for (const a of ad) pd.push((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek','2026-01-01',4500000) RETURNING id", [fD, sD, a]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-izin-"));
    const vt = new Veritabani(join(klasor, "i.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BD", unvan: "Örnek Firma D A.Ş." });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez D", isveren_istisna_orani: "0.02" });
      const sid = ad.map((a) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: a, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4500000 }));
      const izinler = [
        { i: 0, tur: "ÜCRETSİZ", b: "2026-02-03", s: "2026-02-05" },
        { i: 1, tur: "RAPOR", b: "2026-02-10", s: "2026-02-11" },
        { i: 1, tur: "ÜCRETSİZ", b: "2026-02-20", s: "2026-02-20" },
        { i: 2, tur: "YILLIK", b: "2026-02-16", s: "2026-02-20" },
      ];
      // dönem düzenleme kilidi olmadan izin/avans yazılamaz (423)
      const kilitsiz = await kullanici("izin.kilitsiz", "BORDRO_SORUMLUSU", [fD]);
      const k423 = await rpc(kilitsiz, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "MAZERET", baslangic: "2026-02-24", bitis: "2026-02-24" });
      expect(k423.durum).toBe(423); expect(k423.json.hata).toBe("donem-kilidi-yok");
      expect((await rpc(kilitsiz, "kayit:ekle", "avans", { personel_id: pd[0], tarih: "2026-02-25", tutar_kurus: 5000, kesinti_donemi: "2026-02" })).durum).toBe(423);
      expect((await kilitAl(admin, fD, 2026, 2)).durum).toBe(200);
      for (const z of izinler) {
        const r = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: pd[z.i], tur: z.tur, baslangic: z.b, bitis: z.s });
        expect(r.durum, JSON.stringify(r.json)).toBe(200);
        sqliteEkle(vt, "izin", { personel_id: sid[z.i]!, tur: z.tur, baslangic: z.b, bitis: z.s, gun: ((await sql("SELECT gun::float8 g FROM personel_izni WHERE id=$1", [r.json.sonuc]))[0].g) });
      }
      const av = (await rpc(admin, "kayit:ekle", "avans", { personel_id: pd[2], tarih: "2026-02-05", tutar_kurus: 100000, kesinti_donemi: "2026-02" })).json.sonuc;
      sqliteEkle(vt, "avans", { personel_id: sid[2]!, tarih: "2026-02-05", tutar_kurus: 100000, kesinti_donemi: "2026-02" });
      // Ocak (izinsiz) + Şubat (izinli/avanslı); prim günü otomatik
      for (const ay of [1, 2]) {
        expect((await kilitAl(admin, fD, 2026, ay)).durum).toBe(200);
        const g = ad.map((_, i) => ({ personelId: pd[i]!, puantaj: pt({ primGunuElle: false, avansElle: false }) }));
        expect((await rpc(admin, "bordro:puantajKaydet", fD, 2026, ay, g)).durum).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, sid.map((id) => ({ personelId: id, puantaj: pt({ primGunuElle: false, avansElle: false }) })));
        const sunucu = (await rpc(admin, "bordro:getir", fD, 2026, ay)).json.sonuc;
        for (const ys of sqliteGetir(vt, f, 2026, ay).satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === ys.ad);
          for (const alan of ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "sgkIsci", "devirMatrahSonra"]) expect(String(ps.sonuc[alan]), `${ys.ad} ay ${ay} ${alan}`).toBe(String((ys.sonuc as any)[alan]));
          expect(ps.puantaj.primGunu, `${ys.ad} gün`).toBe(ys.puantaj.primGunu);
          expect(ps.puantaj.kesintiler).toEqual(ys.puantaj.kesintiler);
          expect(ps.izin).toEqual(ys.izin);
        }
        if (ay === 2) {
          const sat = sunucu.satirlar;
          expect(sat.find((x: any) => x.ad === "Personel A").puantaj.primGunu).toBe(25);
          expect(sat.find((x: any) => x.ad === "Personel B").puantaj.primGunu).toBe(25);
          expect(sat.find((x: any) => x.ad === "Personel C").puantaj.kesintiler["AVANS KESİNTİSİ"]).toBe(100000);
          expect(sat.find((x: any) => x.ad === "Personel A").izin.neden).toBe("21");
          expect(sat.find((x: any) => x.ad === "Personel B").izin.neden).toBe("12");
        }
      }
      // Şubat kilitli (Ocak önce)
      await rpc(admin, "bordro:kilitle", fD, 2026, 1);
      await kilitAl(admin, fD, 2026, 2);
      await rpc(admin, "bordro:kilitle", fD, 2026, 2);
      // kilitli aya izin/avans ekleme, değiştirme, silme reddedilir
      const kil = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "MAZERET", baslangic: "2026-02-24", bitis: "2026-02-24" });
      expect(kil.durum).toBe(409); expect(kil.json.hata).toBe("ay-kilitli");
      expect((await rpc(admin, "kayit:sil", "avans", av)).json.hata).toBe("ay-kilitli");
      expect((await rpc(admin, "kayit:ekle", "avans", { personel_id: pd[0], tarih: "2026-02-25", tutar_kurus: 5000, kesinti_donemi: "2026-02" })).json.hata).toBe("ay-kilitli");
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
    expect((await kilitAl(admin, fD, 2026, 4)).durum).toBe(200);
    // açık ayda: çakışan izin 409, geçersiz tarih 422, sürüm çakışması 409
    const c = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "MAZERET", baslangic: "2026-04-01", bitis: "2026-04-03" });
    expect(c.durum).toBe(200);
    expect((await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "RAPOR", baslangic: "2026-04-03", bitis: "2026-04-05" })).json.hata).toBe("izin-cakismasi");
    expect((await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "RAPOR", baslangic: "2026-04-10", bitis: "2026-04-05" })).json.hata).toBe("gecersiz-tarih");
    expect((await rpc(admin, "kayit:guncelle", "personel_izni", c.json.sonuc, { surum: 1, bitis: "2026-04-02" })).durum).toBe(200);
    expect((await rpc(admin, "kayit:guncelle", "personel_izni", c.json.sonuc, { surum: 1, bitis: "2026-04-03" })).json.hata).toBe("surum-cakismasi");
    expect((await rpc(admin, "kayit:ekle", "avans", { personel_id: pd[0], tarih: "2026-04-01", tutar_kurus: 100, kesinti_donemi: "2026-4" })).json.hata).toBe("gecersiz-donem");
    // firma yalıtımı: firma B kullanıcısı D firmasının izin/avanslarına erişemez
    const kb = await kullanici("izin.b", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(kb, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "MAZERET", baslangic: "2026-05-01", bitis: "2026-05-01" })).durum).toBe(403);
    expect((await rpc(kb, "kayit:getir", "personel_izni", c.json.sonuc)).durum).toBe(404);
    expect((await rpc(kb, "kayit:liste", "avans")).json.sonuc).toEqual([]);
    // alan maskesi: ücret izni olmayan avans tutarını görmez
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "bordro.oku", "bordro.yaz"]);
    const say = await kullanici("izin.say", "SAYMAN", [fD]);
    const liste = (await rpc(say, "kayit:liste", "avans")).json.sonuc;
    expect(liste.length).toBeGreaterThan(0);
    expect(liste[0]).not.toHaveProperty("tutar_kurus");
    const gor = await kullanici("izin.gor", "GORUNTULEYICI", [fD]);
    expect((await rpc(gor, "kayit:ekle", "personel_izni", { personel_id: pd[0], tur: "MAZERET", baslangic: "2026-05-01", bitis: "2026-05-01" })).durum).toBe(403);
  });

  it("EŞİTLİK — BES ve icra/nafaka: SGK matrahından BES, nafaka önce, haciz 1/4, kalan borç ay ay (SQLite ile aynı); dosya kuralları, yalıtım, maske", async () => {
    const fE = (await sql("INSERT INTO firma (kod, unvan, otomatik_bes) VALUES ('BE','Örnek Firma E A.Ş.','DAHIL') RETURNING id"))[0].id;
    const sE = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez E') RETURNING id", [fE]))[0].id;
    const kart = [
      { ad: "Personel A", bes: ["ORAN", "4", null] }, { ad: "Personel B", bes: ["TUTAR", null, 150000] },
      { ad: "Personel C", bes: null }, { ad: "Personel D", bes: null },
    ] as const;
    const pe: number[] = [];
    for (const k of kart) pe.push((await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, bes_uygula, bes_sekli, bes_orani, bes_tutar_kurus) VALUES ($1,$2,$3,'Örnek','2026-01-01',4800000,$4,$5,$6,$7) RETURNING id`,
      [fE, sE, k.ad, !!k.bes, k.bes?.[0] ?? null, k.bes?.[1] ?? null, k.bes?.[2] ?? null]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-bes-"));
    const vt = new Veritabani(join(klasor, "b.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BE", unvan: "Örnek Firma E A.Ş.", otomatik_bes: "DAHIL" });
      const sb = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez E", isveren_istisna_orani: "0.02" });
      const sid = kart.map((k) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad: k.ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4800000,
        bes_uygula: k.bes ? 1 : 0, bes_sekli: k.bes?.[0] ?? null, bes_orani: k.bes?.[1] ?? null, bes_tutar_kurus: k.bes?.[2] ?? null }));
      const dosyalar = [
        { i: 2, tur: "HACİZ", sira: 1, toplam_borc_kurus: 700000, oran: "0.25", baslangic: "2026-01" },
        { i: 3, tur: "NAFAKA", sira: 1, aylik_tutar_kurus: 150000, oran: "0.25", baslangic: "2026-01" },
        { i: 3, tur: "HACİZ", sira: 2, toplam_borc_kurus: 5000000, aylik_tutar_kurus: 300000, oran: "0.25", baslangic: "2026-01" },
      ];
      for (const d of dosyalar) {
        const { i, ...alan } = d;
        const r = await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pe[i], ...alan });
        expect(r.durum, JSON.stringify(r.json)).toBe(200);
        sqliteEkle(vt, "icra_dosyasi", { personel_id: sid[i]!, ...alan } as any);
      }
      for (const ay of [1, 2, 3]) {
        expect((await kilitAl(admin, fE, 2026, ay)).durum).toBe(200);
        expect((await rpc(admin, "bordro:puantajKaydet", fE, 2026, ay, pe.map((id) => ({ personelId: id, puantaj: pt() })))).durum).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, sid.map((id) => ({ personelId: id, puantaj: pt() })));
        const sunucu = (await rpc(admin, "bordro:getir", fE, 2026, ay)).json.sonuc;
        for (const ys of sqliteGetir(vt, f, 2026, ay).satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === ys.ad);
          for (const alan of ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "sgkIsci", "sgkMatrahi", "sairKesinti", "devirMatrahSonra"]) expect(String(ps.sonuc[alan]), `${ys.ad} ay ${ay} ${alan}`).toBe(String((ys.sonuc as any)[alan]));
          expect(ps.puantaj.kesintiler, `${ys.ad} kesinti`).toEqual(ys.puantaj.kesintiler);
          expect(Object.values(ps.icra ?? {}).sort(), `${ys.ad} icra`).toEqual(Object.values(ys.icra ?? {}).sort());
        }
        const sat = sunucu.satirlar;
        const k = (ad: string, ka: string) => sat.find((x: any) => x.ad === ad).puantaj.kesintiler[ka];
        expect(k("Personel A", "BES KESİNTİSİ")).toBeGreaterThan(0);
        expect(k("Personel B", "BES KESİNTİSİ")).toBeGreaterThan(0);
        expect(k("Personel D", "NAFAKA KESİNTİSİ")).toBe(150000);
        if (ay === 1) expect(k("Personel C", "HACİZ KESİNTİSİ")).toBeGreaterThan(0);
        await rpc(admin, "bordro:kilitle", fE, 2026, ay); sqliteKilitle(vt, f, 2026, ay);
      }
      // kalan borç bitince haciz durur (700000 toplam: üçüncü ayda kalan ≤ aylık kesinti)
      const mart = (await rpc(admin, "bordro:getir", fE, 2026, 3)).json.sonuc.satirlar.find((x: any) => x.ad === "Personel C");
      const toplamC = [1, 2, 3].reduce(async (a, ay) => (await a) + ((await rpc(admin, "bordro:getir", fE, 2026, ay)).json.sonuc.satirlar.find((x: any) => x.ad === "Personel C").puantaj.kesintiler["HACİZ KESİNTİSİ"] ?? 0), Promise.resolve(0));
      expect(await toplamC).toBeLessThanOrEqual(700000);
      expect(mart).toBeTruthy();
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
    // dosya kuralları
    expect((await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pe[0], tur: "NAFAKA", baslangic: "2026-04" })).json.hata).toBe("nafaka-tutar-yok");
    expect((await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pe[0], tur: "HACİZ", baslangic: "2026-4" })).json.hata).toBe("gecersiz-donem");
    expect((await rpc(admin, "kayit:ekle", "icra_dosyasi", { personel_id: pe[0], tur: "HACİZ", baslangic: "2026-04", oran: "1.5" })).json.hata).toBe("gecersiz-oran");
    // yalıtım: başka firma kullanıcısı göremez/yazamaz
    const kb = await kullanici("icra.b", "BORDRO_SORUMLUSU", [fB]);
    expect((await rpc(kb, "kayit:liste", "icra_dosyasi")).json.sonuc).toEqual([]);
    expect((await rpc(kb, "kayit:ekle", "icra_dosyasi", { personel_id: pe[0], tur: "HACİZ", baslangic: "2026-04" })).durum).toBe(403);
    // maske: ücret izni olmayan tutarları ve icra IBAN'ını görmez
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "bordro.oku", "bordro.yaz"]);
    const say = await kullanici("icra.say", "SAYMAN", [fE]);
    const l = (await rpc(say, "kayit:liste", "icra_dosyasi")).json.sonuc;
    expect(l.length).toBeGreaterThan(0);
    expect(l[0]).not.toHaveProperty("toplam_borc_kurus"); expect(l[0]).not.toHaveProperty("aylik_tutar_kurus"); expect(l[0]).not.toHaveProperty("icra_iban");
    expect((await rpc(say, "kayit:ekle", "icra_dosyasi", { personel_id: pe[0], tur: "NAFAKA", baslangic: "2026-04", aylik_tutar_kurus: 100 })).json.hata).toBe("alan-izni-yok");
  });

  it("EŞİTLİK — otomatik BES 5 çalışan eşiği (4632 s. K. ek m.2): SQLite ve PG aynı; tek kişilik sorguda da eşik korunur", async () => {
    const fEs = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BES5','Örnek Firma BES5 A.Ş.') RETURNING id"))[0].id;
    const sEs = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez BES5') RETURNING id", [fEs]))[0].id;
    const pIds: number[] = [];
    for (const [i, ad] of ["Personel 1", "Personel 2", "Personel 3", "Personel 4"].entries()) {
      pIds.push((await sql(
        "INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, bes_uygula) VALUES ($1,$2,$3,'Örnek','2026-01-01',4800000,$4) RETURNING id",
        [fEs, sEs, ad, i === 0],
      ))[0].id);
    }
    const klasor = mkdtempSync(join(tmpdir(), "bordro-bes5-"));
    const vt = new Veritabani(join(klasor, "b5.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BES5", unvan: "Örnek Firma BES5 A.Ş." });
      const sb = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez BES5", isveren_istisna_orani: "0.02" });
      const sIds = ["Personel 1", "Personel 2", "Personel 3", "Personel 4"].map((ad, i) =>
        sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4800000, bes_uygula: i === 0 ? 1 : 0 }),
      );
      // 4 sigortalı + OTOMATIK: BES yok ve uyarı var
      const pg4 = (await rpc(admin, "bordro:getir", fEs, 2026, 11)).json.sonuc;
      const sq4 = sqliteGetir(vt, f, 2026, 11);
      expect(pg4.satirlar.find((x: any) => x.ad === "Personel 1").puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
      expect(sq4.satirlar.find((x) => x.ad === "Personel 1")!.puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
      expect(pg4.uyarilar.some((u: string) => u.includes("5 kişi") && u.includes("4632"))).toBe(true);
      expect(sq4.uyarilar.some((u) => u.includes("5 kişi") && u.includes("4632"))).toBe(true);

      // 5. sigortalı (emekli SGDP): BES kesilir ve tek kişilik sorguda da aynı sonucu verir
      await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, grup) VALUES ($1,$2,'Personel 5','Örnek','2026-01-01',4800000,'EMEKLİ')", [fEs, sEs]);
      sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad: "Personel 5", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4800000, grup: "EMEKLİ" });
      const pg5 = (await rpc(admin, "bordro:getir", fEs, 2026, 11)).json.sonuc;
      const sq5 = sqliteGetir(vt, f, 2026, 11);
      const bes5Pg = pg5.satirlar.find((x: any) => x.ad === "Personel 1").puantaj.kesintiler["BES KESİNTİSİ"];
      const bes5Sq = sq5.satirlar.find((x) => x.ad === "Personel 1")!.puantaj.kesintiler["BES KESİNTİSİ"];
      expect(bes5Pg).toBeGreaterThan(0);
      expect(bes5Pg).toBe(bes5Sq);
      const tekKisi = await pgBordroGetir(havuz, fEs, 2026, 11, pIds[0]);
      expect(tekKisi.satirlar).toHaveLength(1);
      expect(tekKisi.satirlar[0]!.puantaj.kesintiler["BES KESİNTİSİ"]).toBe(bes5Pg);

      // 5 çalışan + HARIC: BES kesilmez
      await sql("UPDATE firma SET otomatik_bes = 'HARIC' WHERE id = $1", [fEs]);
      vt.calistir("UPDATE firma SET otomatik_bes = 'HARIC' WHERE id = :f", { f });
      const pgH = (await rpc(admin, "bordro:getir", fEs, 2026, 11)).json.sonuc;
      const sqH = sqliteGetir(vt, f, 2026, 11);
      expect(pgH.satirlar.find((x: any) => x.ad === "Personel 1").puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
      expect(sqH.satirlar.find((x) => x.ad === "Personel 1")!.puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();

      // 2 çalışan + DAHIL (sadece kontrol amaçlı yeni firma veya mevcutları çıkarıp test): DAHIL iken kesilir
      await sql("UPDATE firma SET otomatik_bes = 'DAHIL' WHERE id = $1", [fEs]);
      await sql("UPDATE personel SET isten_cikis = '2026-10-31' WHERE firma_id = $1 AND ad IN ('Personel 3','Personel 4','Personel 5')", [fEs]);
      vt.calistir("UPDATE firma SET otomatik_bes = 'DAHIL' WHERE id = :f", { f });
      vt.calistir("UPDATE personel SET isten_cikis = '2026-10-31' WHERE firma_id = :f AND id NOT IN (:p1,:p2)", { f, p1: sIds[0]!, p2: sIds[1]! });
      const pgD = (await rpc(admin, "bordro:getir", fEs, 2026, 11)).json.sonuc;
      const sqD = sqliteGetir(vt, f, 2026, 11);
      expect(pgD.satirlar.find((x: any) => x.ad === "Personel 1").puantaj.kesintiler["BES KESİNTİSİ"]).toBe(bes5Pg);
      expect(sqD.satirlar.find((x) => x.ad === "Personel 1")!.puantaj.kesintiler["BES KESİNTİSİ"]).toBe(bes5Pg);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("EŞİTLİK — kısmi istisna (yemek/yol/çocuk/aile) ve çok kalemli ay: SQLite ile aynı", async () => {
    const fF = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BF','Örnek Firma F A.Ş.') RETURNING id"))[0].id;
    const sF = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez F') RETURNING id", [fF]))[0].id;
    const kisi = [{ ad: "Personel A", evli: true, c: 2, c6: 1 }, { ad: "Personel B", evli: false, c: 0, c6: 0 }];
    const pf: number[] = [];
    for (const k of kisi) pf.push((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, evli, cocuk_sayisi, cocuk_0_6_sayisi) VALUES ($1,$2,$3,'Örnek','2026-01-01',4000000,$4,$5,$6) RETURNING id", [fF, sF, k.ad, k.evli, k.c, k.c6]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-ist-"));
    const vt = new Veritabani(join(klasor, "s.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BF", unvan: "Örnek Firma F A.Ş." });
      const sb = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez F", isveren_istisna_orani: "0.02" });
      const sid = kisi.map((k) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad: k.ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4000000, evli: k.evli ? 1 : 0, cocuk_sayisi: k.c, cocuk_0_6_sayisi: k.c6 }));
      const turler = (await sql("SELECT ad, istisna_turu FROM odeme_tanimi WHERE firma_id IS NULL AND istisna_turu IS NOT NULL")).map((r: any) => r.ad);
      expect(turler.length).toBeGreaterThanOrEqual(4);
      const odeme: Record<string, number> = {};
      for (const ad of turler) odeme[ad] = 150000;
      odeme["EK ÖDEME"] = 80000;
      for (const ay of [1, 2]) {
        expect((await kilitAl(admin, fF, 2026, ay)).durum).toBe(200);
        const pu = pt({ odemeler: odeme, istisnaGunu: 22, fm1Saat: "8" });
        expect((await rpc(admin, "bordro:puantajKaydet", fF, 2026, ay, pf.map((id) => ({ personelId: id, puantaj: pu })))).durum).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, sid.map((id) => ({ personelId: id, puantaj: pu })));
        const sunucu = (await rpc(admin, "bordro:getir", fF, 2026, ay)).json.sonuc;
        for (const ys of sqliteGetir(vt, f, 2026, ay).satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === ys.ad);
          for (const alan of ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "sgkIsci", "sgkMatrahi", "devirMatrahSonra"]) expect(String(ps.sonuc[alan]), `${ys.ad} ay ${ay} ${alan}`).toBe(String((ys.sonuc as any)[alan]));
        }
        // istisna gerçekten uygulandı: çocuksuz/bekâr B için çocuk/aile uyarısı var
        expect(sunucu.uyarilar.join(" ")).toMatch(/çocuk sayısı yok|evli değil/);
        await rpc(admin, "bordro:kilitle", fF, 2026, ay); sqliteKilitle(vt, f, 2026, ay);
      }
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("EŞİTLİK — ikinci ödeme: 1. ödeme sabitleme, eksi fark (avans / tamamlama) ve çözülmemiş eksi farkta ay kilidi reddi", async () => {
    const fG = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BG','Örnek Firma G A.Ş.') RETURNING id"))[0].id;
    const sG = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez G') RETURNING id", [fG]))[0].id;
    const kisi = ["Personel A", "Personel B", "Personel C"];
    const pg: number[] = [];
    for (const ad of kisi) pg.push((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek','2026-01-01',4500000) RETURNING id", [fG, sG, ad]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-odm-"));
    const vt = new Veritabani(join(klasor, "o.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BG", unvan: "Örnek Firma G A.Ş." });
      const sb = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez G" });
      const sid = kisi.map((ad) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4500000 }));
      expect((await kilitAl(admin, fG, 2026, 1)).durum).toBe(200);
      const pu = (i: number) => pt(i === 0 ? { fm1Saat: "12" } : i === 1 ? { fm1Saat: "8" } : {});
      expect((await rpc(admin, "bordro:puantajKaydet", fG, 2026, 1, pg.map((id, i) => ({ personelId: id, puantaj: pu(i) })))).durum).toBe(200);
      sqlitePuantaj(vt, f, 2026, 1, sid.map((id, i) => ({ personelId: id, puantaj: pu(i) })));
      const ys = () => rpc(admin, "odeme:ay", fG, 2026, 1).then((r) => r.json.sonuc.satirlar as any[]);
      const karsilastir = async (etiket: string) => {
        const a = await ys(); const b = sqliteOdemeAyi(vt, f, 2026, 1).satirlar;
        for (const x of b) {
          const p = a.find((t) => t.ad === x.ad)!;
          for (const [pa, sa] of [["sonNetKurus", "sonNetKurus"], ["ikinciKalemNetKurus", "ikinciKalemNetKurus"], ["onerilenBirinciKurus", "onerilenBirinciKurus"], ["birinciKurus", "birinciKurus"], ["ikinciKurus", "ikinciKurus"], ["cozulmemisEksi", "cozulmemisEksi"]] as const)
            expect(p[pa], `${etiket} ${x.ad} ${pa}`).toEqual((x as any)[sa]);
        }
        return a;
      };
      const ilk = await karsilastir("ilk");
      expect(ilk[0].ikinciKalemNetKurus).toBeGreaterThan(0);
      // A: öneriden fazla sabitle -> eksi fark; B: öneri; C: öneri
      const aOner = ilk.find((x) => x.ad.startsWith("Personel A"))!.onerilenBirinciKurus;
      const fazla = aOner + ilk.find((x) => x.ad.startsWith("Personel A"))!.ikinciKalemNetKurus + 200000;
      expect((await rpc(admin, "odeme:birinciSabitle", fG, 2026, 1, [{ personelId: pg[0], tutarKurus: fazla }, { personelId: pg[1] }, { personelId: pg[2] }])).durum).toBe(200);
      sqliteBirinci(vt, f, 2026, 1, [{ personelId: sid[0]!, tutarKurus: fazla }, { personelId: sid[1]! }, { personelId: sid[2]! }]);
      const eksi = await karsilastir("sabit");
      expect(eksi.find((x) => x.ad.startsWith("Personel A"))!.cozulmemisEksi).toBe(true);
      // çözülmemiş eksi fark: kilit reddi
      const red = await rpc(admin, "bordro:kilitle", fG, 2026, 1);
      expect(red.durum).toBe(409); expect(red.json.hata).toBe("odeme-eksi-fark");
      // çözüm: A avans
      expect((await rpc(admin, "odeme:eksiCoz", fG, 2026, 1, { personelId: pg[0], tur: "AVANS" })).durum).toBe(200);
      sqliteEksi(vt, f, 2026, 1, { personelId: sid[0]!, tur: "AVANS" });
      const avG = (await sql("SELECT tutar_kurus, kesinti_donemi FROM avans WHERE personel_id = $1", [pg[0]]))[0];
      const avS = vt.tek<{ tutar_kurus: number; kesinti_donemi: string }>("SELECT tutar_kurus, kesinti_donemi FROM avans WHERE personel_id = :p", { p: sid[0]! })!;
      expect(Number(avG.tutar_kurus)).toBe(avS.tutar_kurus); expect(avG.kesinti_donemi).toBe(avS.kesinti_donemi);
      const sonra = await karsilastir("avans");
      expect(sonra.find((x) => x.ad.startsWith("Personel A"))!.cozulmemisEksi).toBe(false);
      // tamamlama: B'nin 1. ödemesini aç, fazla sabitle, TAMAMLA ile çöz
      await rpc(admin, "odeme:birinciAc", fG, 2026, 1, [pg[1]]); sqliteBirinciAc(vt, f, 2026, 1, [sid[1]!]);
      const bOner = sonra.find((x) => x.ad.startsWith("Personel B"))!;
      const bFazla = bOner.onerilenBirinciKurus + bOner.ikinciKalemNetKurus + 150000;
      await rpc(admin, "odeme:birinciSabitle", fG, 2026, 1, [{ personelId: pg[1], tutarKurus: bFazla }]);
      sqliteBirinci(vt, f, 2026, 1, [{ personelId: sid[1]!, tutarKurus: bFazla }]);
      expect((await rpc(admin, "odeme:eksiCoz", fG, 2026, 1, { personelId: pg[1], tur: "TAMAMLA" })).durum).toBe(200);
      sqliteEksi(vt, f, 2026, 1, { personelId: sid[1]!, tur: "TAMAMLA" });
      const tm = await karsilastir("tamamla");
      expect(tm.find((x) => x.ad.startsWith("Personel B"))!.cozulmemisEksi).toBe(false);
      // sonuç eşitliği (net)
      const sunucu = (await rpc(admin, "bordro:getir", fG, 2026, 1)).json.sonuc;
      for (const y of sqliteGetir(vt, f, 2026, 1).satirlar) {
        const ps = sunucu.satirlar.find((x: any) => x.ad === y.ad);
        for (const alan of ["brutToplam", "netOdenecek", "gv", "damga"]) expect(String(ps.sonuc[alan]), `${y.ad} ${alan}`).toBe(String((y.sonuc as any)[alan]));
      }
      // eksi çözüldü: kilit geçer
      expect((await rpc(admin, "bordro:kilitle", fG, 2026, 1)).durum).toBe(200);
      // kilitli ayda 1. ödeme değişmez
      expect((await rpc(admin, "odeme:birinciAc", fG, 2026, 1, [pg[2]])).durum).toBe(409);
      // firma yalıtımı + rol
      const kb = await kullanici("odm.b", "BORDRO_SORUMLUSU", [fB]);
      expect((await rpc(kb, "odeme:ay", fG, 2026, 1)).durum).toBe(403);
      expect((await rpc(kb, "odeme:birinciSabitle", fG, 2026, 1, [{ personelId: pg[2] }])).durum).toBe(403);
      const gor = await kullanici("odm.gor", "FIRMA_GORUNTULEYICI", [fG]);
      expect((await rpc(gor, "odeme:birinciSabitle", fG, 2026, 1, [{ personelId: pg[2] }])).durum).toBe(403);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("EŞİTLİK — ay içi çift bordro (istihdam geçmişi) ve SGK tavan aşımı devri: SQLite ile aynı", async () => {
    const fH = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BH','Örnek Firma H A.Ş.') RETURNING id"))[0].id;
    const s1 = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'01','Merkez H','0.02') RETURNING id", [fH]))[0].id;
    const s2 = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'02','Depo H','0.05') RETURNING id", [fH]))[0].id;
    await sql("UPDATE odeme_tanimi SET net_mi = FALSE WHERE ad = 'İKRAMİYE' AND firma_id IS NULL");
    const pa = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, grup) VALUES ($1,$2,'Personel A','Örnek','2026-03-16',4000000,'EMEKLİ') RETURNING id", [fH, s2]))[0].id;
    await sql(`INSERT INTO istihdam_gecmisi (personel_id, ise_giris, isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli) VALUES ($1,'2026-01-01','2026-03-10','04',$2,'NORMAL',4500000,'AYLIK')`, [pa, s1]);
    const pb = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tahakkuk_sekli) VALUES ($1,$2,'Personel B','Örnek','2025-12-01',28727000,'BRÜT') RETURNING id", [fH, s1]))[0].id;
    const klasor = mkdtempSync(join(tmpdir(), "bordro-cift-"));
    const vt = new Veritabani(join(klasor, "c.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      vt.calistir("UPDATE odeme_tanimi SET net_mi = 0 WHERE ad = 'İKRAMİYE'");
      const f = sqliteEkle(vt, "firma", { kod: "BH", unvan: "Örnek Firma H A.Ş." });
      const x1 = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez H", isveren_istisna_orani: "0.02" });
      const x2 = sqliteEkle(vt, "sube", { firma_id: f, kod: "02", ad: "Depo H", isveren_istisna_orani: "0.05" });
      const sa = sqliteEkle(vt, "personel", { firma_id: f, sube_id: x2, ad: "Personel A", soyad: "Örnek", ise_giris: "2026-03-16", ucret_kurus: 4000000, grup: "EMEKLİ" });
      vt.calistir(`INSERT INTO istihdam_gecmisi (personel_id, ise_giris, isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli) VALUES (:p,'2026-01-01','2026-03-10','04',:s,'NORMAL',4500000,'AYLIK')`, { p: sa, s: x1 });
      const sb = sqliteEkle(vt, "personel", { firma_id: f, sube_id: x1, ad: "Personel B", soyad: "Örnek", ise_giris: "2025-12-01", ucret_kurus: 28727000, tahakkuk_sekli: "BRÜT" });
      const alanlar = ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "sgkIsci", "sgkMatrahi", "devirMatrahSonra", "isverenIstisna"];
      const donemler: Array<[number, number]> = [[2025, 12], [2026, 1], [2026, 2], [2026, 3], [2026, 4]];
      let cift = 0, sgkBakiyeli = 0;
      for (const [yil, ay] of donemler) {
        expect((await kilitAl(admin, fH, yil, ay)).durum).toBe(200);
        const g = (await rpc(admin, "bordro:getir", fH, yil, ay)).json.sonuc;
        const ekle = (satir: any) => ({ personelId: satir.personelId, istihdamId: satir.istihdamId, surum: satir.kayitSurum, puantaj: yil === 2025 && satir.ad === "Personel B"
          ? { ...satir.puantaj, ucretKurus: 19504140, odemeler: { "İKRAMİYE": 3000001 } } : satir.puantaj });
        if (g.satirlar.length) expect((await rpc(admin, "bordro:puantajKaydet", fH, yil, ay, g.satirlar.map(ekle))).durum).toBe(200);
        const gs = sqliteGetir(vt, f, yil, ay);
        sqlitePuantaj(vt, f, yil, ay, gs.satirlar.map((x) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: yil === 2025 && x.ad === "Personel B" ? { ...x.puantaj, ucretKurus: 19504140, odemeler: { "İKRAMİYE": 3000001 } } : x.puantaj })));
        const sunucu = (await rpc(admin, "bordro:getir", fH, yil, ay)).json.sonuc;
        const sq = sqliteGetir(vt, f, yil, ay);
        expect(sunucu.satirlar.length, `${yil}/${ay} satır sayısı`).toBe(sq.satirlar.length);
        for (const y of sq.satirlar) {
          const ps = sunucu.satirlar.find((x: any) => x.ad === y.ad && x.iseGiris === y.iseGiris)!;
          expect(ps, `${y.ad} ${y.iseGiris}`).toBeTruthy();
          for (const a of alanlar) expect(String(ps.sonuc[a]), `${yil}/${ay} ${y.ad} ${y.iseGiris} ${a}`).toBe(String((y.sonuc as any)[a]));
          expect(ps.puantaj.primGunu, `${y.ad} gün`).toBe(y.puantaj.primGunu);
          expect(ps.devirMatrah, `${y.ad} devir`).toBe(y.devirMatrah);
          expect(ps.auDevirMatrah).toBe(y.auDevirMatrah);
          expect(ps.istihdamId === null, `${y.ad} son satır`).toBe(y.istihdamId === null);
          expect(ps.sgkDevir ?? null, `${y.ad} sgk devri`).toEqual(y.sgkDevir ?? null);
          if (y.sgkDevir?.gelen.length || y.sgkDevir?.kalan.length) sgkBakiyeli++;
          if (y.istihdamId !== null) cift++;
        }
        expect(sunucu.uyarilar.slice().sort()).toEqual(sq.uyarilar.slice().sort());
        await rpc(admin, "bordro:kilitle", fH, yil, ay); sqliteKilitle(vt, f, yil, ay);
      }
      expect(cift).toBeGreaterThan(0);        // mart: önceki dönem satırı
      expect(sgkBakiyeli).toBeGreaterThan(0); // aralık ikramiyesi → ocak/şubat bakiyesi
      expect(pb).toBeGreaterThan(0); expect(sb).toBeGreaterThan(0);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("EŞİTLİK — işten çıkış: kıdem/ihbar/izin ve çıkış ayı bordrosu SQLite ile aynı; kilit, silme, yetki", async () => {
    const fC = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    const sX = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'01','Merkez X','0.02') RETURNING id", [fC]))[0].id;
    const px = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel A','Örnek','2022-05-01',4500000) RETURNING id", [fC, sX]))[0].id;
    const klasor = mkdtempSync(join(tmpdir(), "bordro-cikis-"));
    const vt = new Veritabani(join(klasor, "x.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BX", unvan: "Örnek Firma X A.Ş." });
      const s1 = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez X", isveren_istisna_orani: "0.02" });
      const sp = sqliteEkle(vt, "personel", { firma_id: f, sube_id: s1, ad: "Personel A", soyad: "Örnek", ise_giris: "2022-05-01", ucret_kurus: 4500000 });
      for (const ay of [1, 2]) {
        expect((await kilitAl(admin, fC, 2026, ay)).durum).toBe(200);
        const g = [{ personelId: px, puantaj: pt({ primGunuElle: false, avansElle: false }) }];
        expect((await rpc(admin, "bordro:puantajKaydet", fC, 2026, ay, g)).durum).toBe(200);
        sqlitePuantaj(vt, f, 2026, ay, [{ personelId: sp, puantaj: pt({ primGunuElle: false, avansElle: false }) }]);
        await rpc(admin, "bordro:kilitle", fC, 2026, ay); sqliteKilitle(vt, f, 2026, ay);
      }
      // çıkış kaydı için Mart dönem kilidi gerekir (423)
      const girdi = { cikisTarihi: "2026-03-20", cikisKodu: "04" };
      const kilitsiz = await rpc(admin, "cikis:kaydet", px, girdi);
      expect(kilitsiz.durum).toBe(423);
      expect((await kilitAl(admin, fC, 2026, 3)).durum).toBe(200);
      const onizle = await rpc(admin, "cikis:onizle", px, girdi);
      expect(onizle.durum, JSON.stringify(onizle.json)).toBe(200);
      const r = await rpc(admin, "cikis:kaydet", px, girdi);
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      const ys = sqliteCikis(vt, sp, girdi as any);
      // Eski sürümün kesin çıkış tahakkuku için SQLite uyumluluğu. Yeni öneriler tazminat-bordrosu testindedir.
      await sql('UPDATE cikis_kaydi SET tazminat_oneri=FALSE WHERE personel_id=$1',[px]);
      const ps = (await rpc(admin,'cikis:getir',px)).json.sonuc;
      for (const alan of ["hizmet", "kidem", "ihbar", "izin", "toplamOdenecek", "bordro"]) expect(ps[alan], `çıkış ${alan}`).toEqual((ys as any)[alan]);
      expect(ps.girdi).toEqual(ys.girdi);
      expect(ps.ihbar).not.toBeNull(); expect(ps.kidem).not.toBeNull();
      // çıkış ayı satırı SQLite ile aynı: ihbar ücret bordrosunda yok, vergisi sonuc.tazminat içinde
      const sunucu = (await rpc(admin, "bordro:getir", fC, 2026, 3)).json.sonuc.satirlar[0];
      const yb = sqliteGetir(vt, f, 2026, 3).satirlar[0]!;
      expect(sunucu.puantaj.odemeler["İHBAR TAZMİNATI"]).toBeUndefined();
      expect(Number(sunucu.sonuc.tazminat.net)).toBeGreaterThan(0);
      expect(sunucu.sonuc.tazminat).toEqual((yb.sonuc as any).tazminat);
      // finans: net kıdem + net ihbar tek ödeme; satır kaydedilmemişken başka aydan da aynı net bulunur
      for (const ay of [4, 3]) {
        const fs = await rpc(admin, "finans:senkronize", fC, 2026, ay);
        expect(fs.durum, JSON.stringify(fs.json)).toBe(200);
        const o = await sql("SELECT baslik, tutar_kurus::bigint::int t FROM finans_odeme WHERE firma_id = $1 AND tur = 'TAZMINAT'", [fC]);
        expect(o).toEqual([{ baslik: "Kıdem ve İhbar Tazminatı — Personel A Örnek", t: Math.round((Number(ps.kidem.net) + Number(ps.ihbar.vergi.net)) * 100) }]);
      }
      expect(sunucu.puantaj.odemeler).toEqual(yb.puantaj.odemeler);
      for (const a of ["brutToplam", "netOdenecek", "gv", "damga", "sgkIsci"]) expect(String(sunucu.sonuc[a]), a).toBe(String((yb.sonuc as any)[a]));
      // kayıtlı çıkış okunur, kartta çıkış tarihi/nedeni yazıldı
      expect((await rpc(admin, "cikis:getir", px)).json.sonuc.girdi.cikisTarihi).toBe("2026-03-20");
      expect((await sql("SELECT to_char(isten_cikis,'YYYY-MM-DD') t, cikis_nedeni n FROM personel WHERE id=$1", [px]))[0]).toEqual({ t: "2026-03-20", n: "04" });
      expect(sqliteCikisGetir(vt, sp)?.kayitli).toBe(true);
      // yetki: ücret alanı izni olmayan çıkış hesabını göremez; başka firma kullanıcısı erişemez
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "bordro.oku", "bordro.yaz"]);
      const gor = await kullanici("cikis.say", "SAYMAN", [fC]);
      expect((await rpc(gor, "cikis:getir", px)).json.hata).toBe("alan-izni-yok");
      const yb2 = await kullanici("cikis.b", "BORDRO_SORUMLUSU", [fB]);
      expect((await rpc(yb2, "cikis:getir", px)).durum).toBe(404);
      // ücreti yalnız gören kullanıcı çıkışı kaydedemez, geri alamaz; çıkış hesabını göremeyen Tazminat Bordrosu'nu alamaz
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('GORUR','Görür',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "GORUR", ["firma.oku", "personel.oku", "bordro.oku", "bordro.yaz", "cikis.oku", "cikis.yaz", "alan.ucret", "rapor.oku"]);
      const gorur = await kullanici("cikis.gorur", "GORUR", [fC]);
      for (const c of [["cikis:kaydet", px, girdi], ["cikis:sil", px]] as const) expect((await rpc(gorur, c[0], ...c.slice(1))).json.hata, c[0]).toBe("alan-izni-yok");
      const tzIstek = { tur: "tazminat", yil: 2026, ay: 3 };
      expect((await rpc(gorur, "rapor:getir", fC, tzIstek)).durum).toBe(200);
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('GORMEZ','Görmez',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "GORMEZ", ["firma.oku", "personel.oku", "bordro.oku", "alan.ucret", "rapor.oku"]);
      await sql("DELETE FROM izin_grubu_izin WHERE izin_kod = 'cikis.oku' AND grup_id = (SELECT id FROM izin_grubu WHERE kod = 'G_GORMEZ')"); // bordro.oku ile kendiliğinden gelir
      expect((await rpc(await kullanici("cikis.gormez", "GORMEZ", [fC]), "rapor:getir", fC, tzIstek)).durum).toBe(403);
      // geri alma: kayıt silinir, karttaki çıkış temizlenir
      expect((await rpc(admin, "cikis:sil", px)).durum).toBe(200);
      sqliteCikisSil(vt, sp);
      expect((await rpc(admin, "cikis:getir", px)).json.sonuc).toBeNull();
      expect((await sql("SELECT isten_cikis FROM personel WHERE id=$1", [px]))[0].isten_cikis).toBeNull();
      // kilitli aya çıkış yazılamaz
      await rpc(admin, "bordro:kilitle", fC, 2026, 3);
      await kilitAl(admin, fC, 2026, 2);
      const kl = await rpc(admin, "cikis:kaydet", px, { cikisTarihi: "2026-02-10", cikisKodu: "04" });
      expect(kl.json.hata).toBe("ay-kilitli");
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });

  it("işten çıkış: izin ücreti ücret bordrosuna, ihbar Tazminat Bordrosu'na girer; istisna ihbar silinince geri gelmez, geri alma satırı temizler", async () => {
    const fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BXY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    const sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const p = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel A','Örnek','2022-05-01',4500000) RETURNING id", [fY, sY]))[0].id;
    expect((await kilitAl(admin, fY, 2026, 3)).durum).toBe(200);
    const satir = async () => (await rpc(admin, "bordro:getir", fY, 2026, 3)).json.sonuc.satirlar.find((x: any) => x.personelId === p);
    const yaz = async (puantaj: Record<string, unknown>) => {
      const r = await rpc(admin, "bordro:puantajKaydet", fY, 2026, 3, [{ personelId: p, surum: (await satir()).kayitSurum, puantaj }]);
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
    };
    const cikis = async (g: Record<string, unknown>) => {
      const r = await rpc(admin, "cikis:kaydet", p, { cikisTarihi: "2026-03-20", cikisKodu: "04", izinGun: "5", ...g });
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      // Önceki sürümden devralınmış tahakkukun istisna/elle düzeltme uyumluluğu.
      await sql('UPDATE cikis_kaydi SET tazminat_oneri=FALSE WHERE personel_id=$1',[p]);
      return (await rpc(admin,'cikis:getir',p)).json.sonuc;
    };
    const IHBAR = "İHBAR TAZMİNATI", IZIN = "YILLIK İZİN ÜCRETİ";
    const adlar = async () => Object.keys((await satir()).puantaj.odemeler).sort();
    // varsayılan: önizleme yazmaz, kayıtla aynıdır; yalnız izin ücreti girer, ihbarın vergisi satırda ayrı saklanır
    const o = (await rpc(admin, "cikis:onizle", p, { cikisTarihi: "2026-03-20", cikisKodu: "04", izinGun: "5" })).json.sonuc;
    expect(await adlar()).toEqual([]);
    const h = await cikis({});
    expect({ ...o, kayitli: true, brutKaynagi: h.brutKaynagi }).toEqual(h);
    expect(h.girdi.ihbarBordroyaYaz).toBe(false);
    expect(await adlar()).toEqual([IZIN]);
    expect(Number(h.ihbar.vergi.net)).toBeCloseTo(Number(h.ihbar.brut) - Number(h.ihbar.vergi.gelirVergisi) - Number(h.ihbar.vergi.damga), 2);
    expect(Number(h.toplamOdenecek)).toBeCloseTo(Number(h.kidem.net) + Number(h.ihbar.vergi.net) + Number(h.bordro.netOdenecek), 2);
    const tz = (await rpc(admin, "rapor:getir", null, { tur: "tazminat", yil: 2026, ay: 3 })).json.sonuc;
    expect(tz.satirlar.find((x: any) => x.firma === "BXY")).toMatchObject({ kidemNet: h.kidem.net, ihbarNet: h.ihbar.vergi.net, ihbarGv: h.ihbar.vergi.gelirVergisi });
    const muh = async () => (await rpc(admin, "bordro:getir", fY, 2026, 3)).json.sonuc.satirlar.find((x: any) => x.personelId === p).sonuc;
    const ayri = await muh();
    // istisna: ihbar ücret bordrosuna girer, toplam ve devreden matrah değişmez; başka bir düzeltmeyle satıra işlenir
    const ist = await cikis({ ihbarBordroyaYaz: true });
    expect(ist.toplamOdenecek).toBe(h.toplamOdenecek);
    expect((await muh()).devirMatrahSonra).toBe(ayri.devirMatrahSonra);
    let s = await satir();
    expect(await adlar()).toEqual([IZIN, IHBAR].sort());
    await yaz({ ...s.puantaj, fm1Saat: "2" });
    // ihbar hücresi silinir: geri gelmez, izin ücreti durur
    s = await satir();
    await yaz({ ...s.puantaj, cikisElle: true, odemeler: { ...s.puantaj.odemeler, [IHBAR]: 0 } });
    expect(await adlar()).toEqual([IZIN]);
    // belirtilmeden yeniden kaydetmek elle değişikliği korur; açıkça istemek tutarı yeniden yazar
    await cikis({});
    expect(await adlar()).toEqual([IZIN]);
    await cikis({ ihbarBordroyaYaz: true });
    expect((await satir()).puantaj.odemeler[IHBAR]).toBeGreaterThan(0);
    // istisna kalkınca ihbar satırdan çıkar, izin ve diğer düzeltme kalır; kayıttaki seçim belirtilmeden korunur
    await cikis({ ihbarBordroyaYaz: false });
    expect(await adlar()).toEqual([IZIN]);
    expect((await satir()).puantaj.fm1Saat).toBe("2");
    expect((await cikis({})).girdi.ihbarBordroyaYaz).toBe(false);
    await cikis({ ihbarBordroyaYaz: true });
    // çıkış tarihi yalnız karttan silinemez
    const surum = Number((await sql("SELECT surum FROM personel WHERE id = $1", [p]))[0].surum);
    const kart = await rpc(admin, "kayit:guncelle", "personel", p, { surum, isten_cikis: null, cikis_nedeni: null });
    expect(kart.json.hata, JSON.stringify(kart.json)).toBe("cikis-kaydi-var");
    expect((await sql("SELECT isten_cikis FROM personel WHERE id=$1", [p]))[0].isten_cikis).not.toBeNull();
    // ihbar elle silinmişken geri alma izin ücretini de kaldırır
    s = await satir();
    await yaz({ ...s.puantaj, cikisElle: true, odemeler: { ...s.puantaj.odemeler, "İHBAR TAZMİNATI": 0 } });
    // geri alma: satıra işlenmiş tutarlar da gider, diğer düzeltme kalır
    expect((await rpc(admin, "cikis:sil", p)).durum).toBe(200);
    s = await satir();
    expect(s.puantaj.odemeler).toEqual({});
    expect(s.puantaj.fm1Saat).toBe("2");
    expect((await sql("SELECT count(*)::int n FROM bordro_satiri WHERE personel_id = $1 AND (girdi->'puantaj'->'odemeler') ? 'İHBAR TAZMİNATI'", [p]))[0].n).toBe(0);
  });

  it("tazminat planı: istisnada, geri almada iptal; geri gelince açılır; ödenmişse uyarı. Yeniden işe girişte eski çıkışın tazminatı, vergisi ve matrahı kalır", async () => {
    const fT = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BXT','Örnek Firma T A.Ş.') RETURNING id"))[0].id;
    const sT = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez T') RETURNING id", [fT]))[0].id;
    const kisiEkle = async (ad: string, giris: string) => (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek',$4,4500000) RETURNING id", [fT, sT, ad, giris]))[0].id;
    expect((await kilitAl(admin, fT, 2026, 3)).durum).toBe(200);
    // Bu test eski kesin çıkış kayıtlarının ödeme planı ve arşiv uyumluluğunu korur.
    const cikis = async (p: number, g: Record<string, unknown> = {}) => { const r = await rpc(admin, "cikis:kaydet", p, { cikisTarihi: "2026-03-20", cikisKodu: "04", ...g }); expect(r.durum, JSON.stringify(r.json)).toBe(200); await sql('UPDATE cikis_kaydi SET tazminat_oneri=FALSE WHERE personel_id=$1',[p]); return (await rpc(admin,'cikis:getir',p)).json.sonuc; };
    const plan = async (p: number) => {
      const r = await rpc(admin, "finans:senkronize", fT, 2026, 3);
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      const o = await sql("SELECT durum, tutar_kurus::int t FROM finans_odeme WHERE personel_id = $1 AND tur = 'TAZMINAT' ORDER BY id", [p]);
      return { planlar: o.map((x: any) => `${x.durum}:${x.t}`), uyari: r.json.sonuc.farkUyarilari.join(" ") as string };
    };
    const a = await kisiEkle("Personel A", "2026-01-02"); // yalnız ihbar
    const net = Math.round(Number((await cikis(a)).ihbar.vergi.net) * 100);
    expect((await plan(a)).planlar).toEqual([`PLANLANDI:${net}`]);
    await cikis(a, { ihbarBordroyaYaz: true });
    const ip = await plan(a);
    expect(ip.planlar).toEqual([`IPTAL:${net}`]); expect(ip.uyari).toContain("plan iptal edildi");
    await cikis(a, { ihbarBordroyaYaz: false });
    expect((await plan(a)).planlar).toEqual([`PLANLANDI:${net}`]);
    expect((await rpc(admin, "cikis:sil", a)).durum).toBe(200);
    expect((await plan(a)).planlar).toEqual([`IPTAL:${net}`]);
    await sql("UPDATE finans_odeme SET durum = 'ODENDI', odenen_kurus = tutar_kurus WHERE personel_id = $1", [a]);
    const od = await plan(a);
    expect(od.planlar).toEqual([`ODENDI:${net}`]); expect(od.uyari).toContain("karşılığı kalmamış");

    for (const [ad, giris] of [["Personel B", "2026-03-25"], ["Personel C", "2026-05-04"]] as const) {
      const p = await kisiEkle(ad, "2022-05-01");
      const h = await cikis(p);
      const oku = async () => {
        const s = (await rpc(admin, "bordro:getir", fT, 2026, 3)).json.sonuc.satirlar.filter((x: any) => x.personelId === p);
        const eski = s.find((x: any) => x.istenCikis === "2026-03-20");
        const r = (await rpc(admin, "rapor:getir", fT, { tur: "tazminat", yil: 2026, ay: 3 })).json.sonuc.satirlar.filter((x: any) => x.personel.startsWith(ad));
        return { tazminat: eski.sonuc.tazminat, devir: eski.sonuc.devirMatrahSonra, rapor: r, plan: (await plan(p)).planlar };
      };
      const once = await oku();
      expect(once.rapor).toHaveLength(1);
      expect(once.plan).toEqual([`PLANLANDI:${Math.round((Number(h.kidem.net) + Number(h.ihbar.vergi.net)) * 100)}`]);
      const g = await rpc(admin, "personel:yenidenGiris", p, giris);
      expect(g.durum, JSON.stringify(g.json)).toBe(200);
      expect(await oku(), ad).toEqual(once);
      if (giris.startsWith("2026-03")) {
        const ciftBrd = (await rpc(admin, "bordro:getir", fT, 2026, 3)).json.sonuc.satirlar
          .filter((x: any) => x.personelId === p)
          .map((x: any) => x.brd);
        expect(ciftBrd.some((k: string) => k.endsWith("/2"))).toBe(true);
      }
    }
  });

  it("EŞİTLİK — odeme:kalemSirasi (kişi-ay kalem 1./2. ödeme) ve odeme:eksiGeriAl: SQLite ile aynı; sabit/kilit/yetki reddi", async () => {
    const fH = (await sql("INSERT INTO firma (kod, unvan) VALUES ('BKS','Örnek Firma KS A.Ş.') RETURNING id"))[0].id;
    const sH = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez H') RETURNING id", [fH]))[0].id;
    const kisi = ["Personel A", "Personel B"];
    const ph: number[] = [];
    for (const ad of kisi) ph.push((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Örnek','2026-01-01',4500000) RETURNING id", [fH, sH, ad]))[0].id);
    const klasor = mkdtempSync(join(tmpdir(), "bordro-ksr-"));
    const vt = new Veritabani(join(klasor, "k.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "BKS", unvan: "Örnek Firma KS A.Ş." });
      const sb = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez H" });
      const sid = kisi.map((ad) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: sb, ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4500000 }));
      expect((await kilitAl(admin, fH, 2026, 1)).durum).toBe(200);
      const pu = () => pt({ fm1Saat: "12" });
      expect((await rpc(admin, "bordro:puantajKaydet", fH, 2026, 1, ph.map((id) => ({ personelId: id, puantaj: pu() })))).durum).toBe(200);
      sqlitePuantaj(vt, f, 2026, 1, sid.map((id) => ({ personelId: id, puantaj: pu() })));
      const ys = () => rpc(admin, "odeme:ay", fH, 2026, 1).then((r) => r.json.sonuc);
      const kars = async (e: string) => {
        const a = (await ys()).satirlar as any[]; const b = sqliteOdemeAyi(vt, f, 2026, 1).satirlar;
        for (const x of b) { const p = a.find((t) => t.ad === x.ad)!;
          for (const alan of ["sonNetKurus", "ikinciKalemNetKurus", "onerilenBirinciKurus", "birinciKurus", "ikinciKurus", "cozulmemisEksi", "istisnaSayisi", "kalemler"]) expect(p[alan], `${e} ${x.ad} ${alan}`).toEqual((x as any)[alan]); }
        return a;
      };
      const ilk = await kars("ilk");
      expect(ilk[0].kalemler.find((k: any) => k.ad === "F.MESAİ 1")).toMatchObject({ varsayilan: 2, sira: 2, degisti: false });
      // A'nın F.MESAİ 1 kalemi 1. ödemeye alınır; B değişmez
      expect((await rpc(admin, "odeme:kalemSirasi", fH, 2026, 1, ph[0], "F.MESAİ 1", 1)).durum).toBe(200);
      sqliteKalemSirasi(vt, f, 2026, 1, sid[0]!, "F.MESAİ 1", 1);
      const degisti = await kars("sira-1");
      expect(degisti[0].istisnaSayisi).toBe(1); expect(degisti[0].ikinciKalemNetKurus).toBe(0); expect(degisti[1].istisnaSayisi).toBe(0);
      // varsayılana dön
      expect((await rpc(admin, "odeme:kalemSirasi", fH, 2026, 1, ph[0], "F.MESAİ 1", null)).durum).toBe(200);
      sqliteKalemSirasi(vt, f, 2026, 1, sid[0]!, "F.MESAİ 1", null);
      expect((await kars("sira-null"))[0].istisnaSayisi).toBe(0);
      // geçersiz sıra
      expect((await rpc(admin, "odeme:kalemSirasi", fH, 2026, 1, ph[0], "F.MESAİ 1", 3)).durum).toBe(422);
      // sabitlenmiş kişide reddedilir
      await rpc(admin, "odeme:birinciSabitle", fH, 2026, 1, [{ personelId: ph[0] }]);
      expect((await rpc(admin, "odeme:kalemSirasi", fH, 2026, 1, ph[0], "F.MESAİ 1", 1)).durum).toBe(409);
      // eksi fark + AVANS, sonra geri al: avans silinir, karar temizlenir
      const a0 = (await ys()).satirlar.find((x: any) => x.ad.startsWith("Personel A"));
      const fazla = a0.sonNetKurus + 100000;
      await rpc(admin, "odeme:birinciAc", fH, 2026, 1, [ph[0]]); sqliteBirinciAc(vt, f, 2026, 1, [sid[0]!]);
      await rpc(admin, "odeme:birinciSabitle", fH, 2026, 1, [{ personelId: ph[0], tutarKurus: fazla }]);
      sqliteBirinci(vt, f, 2026, 1, [{ personelId: sid[0]!, tutarKurus: fazla }]);
      expect((await rpc(admin, "odeme:eksiCoz", fH, 2026, 1, { personelId: ph[0], tur: "AVANS" })).durum).toBe(200);
      sqliteEksi(vt, f, 2026, 1, { personelId: sid[0]!, tur: "AVANS" });
      expect((await sql("SELECT count(*)::int n FROM avans WHERE personel_id = $1", [ph[0]]))[0].n).toBe(1);
      expect(((await ys()).satirlar[0].eksiKarar)).toMatchObject({ tur: "AVANS", guncel: true });
      const gg = await rpc(admin, "odeme:eksiGeriAl", fH, 2026, 1, [ph[0], ph[1]]);
      expect(gg.durum).toBe(200); expect(gg.json.sonuc).toEqual({ geriAlinan: 1 });
      expect(sqliteEksiGeriAl(vt, f, 2026, 1, [sid[0]!, sid[1]!])).toEqual({ geriAlinan: 1 });
      expect((await sql("SELECT count(*)::int n FROM avans WHERE personel_id = $1", [ph[0]]))[0].n).toBe(0);
      const son = await kars("geri-al");
      expect(son[0].eksiKarar).toBeNull(); expect(son[0].cozulmemisEksi).toBe(true);
      // yetki: görüntüleyici yazamaz; başka firma
      const gor = await kullanici("ksr.gor", "FIRMA_GORUNTULEYICI", [fH]);
      expect((await rpc(gor, "odeme:kalemSirasi", fH, 2026, 1, ph[0], "F.MESAİ 1", 1)).durum).toBe(403);
      expect((await rpc(gor, "odeme:eksiGeriAl", fH, 2026, 1, [ph[0]])).durum).toBe(403);
      const kb = await kullanici("ksr.b", "BORDRO_SORUMLUSU", [fB]);
      expect((await rpc(kb, "odeme:eksiGeriAl", fH, 2026, 1, [ph[0]])).durum).toBe(403);
      // kilitli ayda reddedilir
      await rpc(admin, "odeme:eksiCoz", fH, 2026, 1, { personelId: ph[0], tur: "AVANS" });
      await rpc(admin, "bordro:kilitle", fH, 2026, 1);
      expect((await rpc(admin, "odeme:kalemSirasi", fH, 2026, 1, ph[1], "F.MESAİ 1", 1)).durum).toBe(409);
      expect((await rpc(admin, "odeme:eksiGeriAl", fH, 2026, 1, [ph[0]])).durum).toBe(409);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  }, 120_000);

  it("firma kapsamı 2001 kişide de kişi listesi sınırına takılmadan kilitlenir ve şube kapsamından açılır", async () => {
    const firma = (await sql("INSERT INTO firma(kod,unvan) VALUES ('K2001','Kurgusal Büyük Firma') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube(firma_id,kod,ad) VALUES ($1,'1','Kurgusal Şube') RETURNING id", [firma]))[0].id;
    await sql("INSERT INTO personel(firma_id,sube_id,ad,soyad,ise_giris,ucret_kurus,bes_uygula) SELECT $1,$2,'Personel '||g,'Örnek','2026-01-01',4741329,false FROM generate_series(1,2001) g", [firma, sube]);
    await kilitAl(admin, firma, 2026, 11);
    const k = await rpc(admin, "bordro:kisiKilidi", firma, 2026, 11, { kapsam: "FIRMA" }, true);
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    const say = () => sql("SELECT count(*)::int n FROM bordro_kisi_kilidi k JOIN personel p ON p.id=k.personel_id WHERE p.firma_id=$1 AND k.yil=2026 AND k.ay=11", [firma]);
    expect((await say())[0].n).toBe(2001);
    expect((await rpc(admin, "bordro:kisiKilidi", firma, 2026, 11, { kapsam: "SUBE", subeId: sube }, false)).durum).toBe(200);
    expect((await say())[0].n).toBe(0);
  }, 90_000);

  it("asgari istemci sürümü: Bearer ile gelen eski/sürümsüz istemci 426, yeterli sürüm geçer, sağlık etkilenmez", async () => {
    const s2 = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null, minIstemci: "0.2.0" }, havuz, log: sessizLog, ayar: AYAR });
    const ad = await s2.baslat();
    const t2 = `http://127.0.0.1:${ad.port}`;
    try {
      const cagri = (surum?: string) => fetch(`${t2}/api/rpc/kayit:liste`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${admin}`, ...(surum ? { "x-istemci-surum": surum } : {}) }, body: JSON.stringify({ a: ["firma"] }) });
      const eski = await cagri("0.1.0");
      expect(eski.status).toBe(426);
      expect((await eski.json()).hata).toBe("istemci-eski");
      expect((await cagri()).status).toBe(426);
      expect((await cagri("0.2.0")).status).toBe(200);
      expect((await fetch(`${t2}/api/saglik`)).status).toBe(200);
    } finally { await s2.durdur(); }
  });
});
