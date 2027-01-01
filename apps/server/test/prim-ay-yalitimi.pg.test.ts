/** Aylık prim kopyaları ve kilit. Bütün kişi, mağaza ve tutarlar uydurmadır. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, copyFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { envYukle, havuzOlustur, islem, migrasyonUygula, pgYapilandirmasi, MIGRASYON_KLASORU, type Havuz, type Istemci } from "@bordro/db-pg";
import { PRIM_BASLANGIC } from "@bordro/motor";
import { dosyaYaz } from "../src/prim/aktar.js";
import * as s from "../src/prim/servis.js";
import { primKanallari } from "../src/rpc/prim.js";
import type { Ctx } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const y = { kullanici: "test", ip: null }, tl = (v: number) => v * 100;
describe.skipIf(!process.env.TT_DB_PASSWORD)("prim ayı yalıtımı", () => {
  let yonetim: Havuz, db: Havuz, firma: number, sube: number, l1: number, l2: number, p1: number, pr: number, grup: number;
  const sema = `t_prim_ay_${Date.now().toString(36)}`;
  const tx = <T>(f: (q: Istemci) => Promise<T>) => islem(db, async q => { await q.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"); return f(q); });
  const oku = (ay: number) => s.ayGetir(db, 2026, ay);
  const mod = async (ay: number, alanlar: Array<"veriler" | "parametreler" | "gonderim">) => {
    const a = await oku(ay); await tx(q => s.ayModuKaydet(q, 2026, ay, alanlar, a.ayModu.surum, y));
  };
  const hazirla = async (ay: number) => {
    await mod(ay, ["veriler", "parametreler", "gonderim"]);
    await tx(async q => {
      await dosyaYaz(q, 2026, ay, { okunan: [], taninmayan: [],
        magazaKotalari: [{ kod: "M1", ad: "Mağaza A", adlar: [], belgeOrt: "1.88", kotaKurus: tl(1_000_000) }, { kod: "M2", ad: "Mağaza B", adlar: [], belgeOrt: "1.88", kotaKurus: tl(1_000_000) }],
        satisMagazalari: [{ kod: "M1", ad: "Mağaza A", ciroKurus: tl(1_000_000) }, { kod: "M2", ad: "Mağaza B", ciroKurus: tl(1_000_000) }],
      }, "uydurma.xlsx", y);
      const cid = (await q.query("SELECT id FROM prim_calisma WHERE yil=2026 AND ay=$1", [ay])).rows[0].id;
      await q.query(`INSERT INTO prim_gorev (calisma_id,personel_id,gorev,unvan,lokasyon_id,ucret_kurus,prim_gunu)
        VALUES ($1,$2,'MUDUR','Mağaza Müdürü',$4,$5,30),($1,$3,'BOLGE','Bölge Müdürü',NULL,$6,30)`, [cid, p1, pr, l1, tl(40_000), tl(50_000)]);
    });
    await tx(q => s.bolgeGruplarindanAl(q, 2026, ay, y));
  };
  beforeAll(async () => {
    yonetim = havuzOlustur(pgYapilandirmasi()); await yonetim.query(`CREATE SCHEMA ${sema}`);
    db = havuzOlustur(pgYapilandirmasi(), { sema });
    // 0105 dolu bir 0104 veritabanına eklenir; yayımlanmış göç dosyaları değiştirilmez.
    const eski = mkdtempSync(join(tmpdir(), "prim-ay-goc-"));
    for (const ad of readdirSync(MIGRASYON_KLASORU).filter(ad => /^\d{4}.*\.sql$/.test(ad) && Number(ad.slice(0, 4)) <= 104)) copyFileSync(join(MIGRASYON_KLASORU, ad), join(eski, ad));
    await migrasyonUygula(db, eski);
    firma = (await db.query("INSERT INTO firma(kod,unvan) VALUES ('UY','Uydurma Firma') RETURNING id")).rows[0].id;
    sube = (await db.query("INSERT INTO sube(firma_id,kod,ad,sgk_sicil_no) VALUES ($1,'01','Uydurma Şube','1') RETURNING id", [firma])).rows[0].id;
    const lok = async (kod: string, ad: string) => (await db.query("INSERT INTO lokasyon(firma_id,kod,ad,birim) VALUES ($1,$2,$3,'MAĞAZA') RETURNING id", [firma, kod, ad])).rows[0].id as number;
    l1 = await lok("M1", "Mağaza A"); l2 = await lok("M2", "Mağaza B");
    const kisi = async (ad: string, sicil: string, gorev: string, lokId: number | null) => (await db.query("INSERT INTO personel(firma_id,sube_id,lokasyon_id,ad,soyad,sicil_no,gorev,ucret_kurus,ise_giris) VALUES ($1,$2,$3,$4,'Örnek',$5,$6,$7,'2025-01-01') RETURNING id", [firma, sube, lokId, ad, sicil, gorev, tl(40_000)])).rows[0].id as number;
    p1 = await kisi("Personel A", "901", "Mağaza Müdürü", l1); pr = await kisi("Personel R", "902", "Bölge Müdürü", null);
    await db.query("INSERT INTO prim_calisma(yil,ay,olusturan) VALUES (2025,12,'test')");
    expect(await migrasyonUygula(db)).toEqual([105,106,107]);
    expect((await db.query("SELECT count(*)::int AS n FROM prim_calisma WHERE yil=2025")).rows[0].n).toBe(1);
    const tip = (await db.query("INSERT INTO lokasyon_tipi(kod,ad,gruplamali) VALUES ('BOLGE_MUDURU','Bölge Müdürü',1) RETURNING id")).rows[0].id;
    grup = (await db.query("INSERT INTO lokasyon_grup(tip_id,kod,ad) VALUES ($1,'R','Personel R Örnek') RETURNING id", [tip])).rows[0].id;
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2),($1,$3)", [grup, l1, l2]);
  }, 60_000);
  afterAll(async () => { await db?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("Bölge Müdürü gruplarının tüm mağazalarını aya kopyalar ve müdürü eşleştirir", async () => {
    await hazirla(12);
    const a = await oku(12), b = a.bolgeler.find(b => b.bolge === "Personel R Örnek")!;
    expect(b.reelMagazalar).toHaveLength(2);
    expect(a.kisiler.find(k => k.personelId === pr)!.gorevler[0]!.bolge).toBe("Personel R Örnek");
    expect(a.kisiler.find(k => k.personelId === p1)!.sonuc.netKurus).toBe(tl(45_000));
  });
  it("kilitli ayda dış grup, kişi ve genel prim parametresi değişince hesap ve adlar aynı kalır", async () => {
    await mod(12, []); const once = await oku(12);
    await db.query("DELETE FROM lokasyon_grup_uye WHERE grup_id=$1 AND lokasyon_id=$2", [grup, l2]);
    await db.query("UPDATE personel SET ad='Personel Degisen',sicil_no='999',ucret_kurus=$2 WHERE id=$1", [p1, tl(90_000)]);
    const yeni = structuredClone(PRIM_BASLANGIC); yeni.belge[1]!.kurus = tl(9_000);
    await tx(q => s.parametreKaydet(q, "2026-08", yeni, 0, y));
    const son = await oku(12);
    expect(son.kisiler).toEqual(once.kisiler); expect(son.magazalar).toEqual(once.magazalar); expect(son.bolgeler).toEqual(once.bolgeler); expect(son.parametre).toEqual(once.parametre);
    // Hesap sırasında dış kaynaklara tekrar sorgu atılmadığını da doğrula.
    const q = { query: async (sql: string, p?: unknown[]) => {
      if (/\b(?:FROM|JOIN)\s+(?:personel|lokasyon(?:_grup)?|pdks_basim|sayim_hareket|prim_parametre)\b/i.test(sql)) throw new Error("Dış kaynak yeniden okundu");
      return db.query(sql, p);
    } };
    expect((await s.ayGetir(q as Pick<Istemci, "query">, 2026, 12)).ozet.netKurus).toBe(once.ozet.netKurus);
    await db.query("UPDATE personel SET ad='Personel A',sicil_no='901',ucret_kurus=$2 WHERE id=$1", [p1, tl(40_000)]);
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2)", [grup, l2]);
  });
  it("kilit veri yazma, dosya aktarımı, kadro, bölge aktarımı ve gönderimi sunucuda engeller", async () => {
    const denemeler = [
      (q: Istemci) => s.hucreYaz(q, 2026, 12, p1, "mud", 0, "2", y),
      (q: Istemci) => s.kadroYenile(q, 2026, 12, y),
      (q: Istemci) => s.bolgeGruplarindanAl(q, 2026, 12, y),
      (q: Istemci) => dosyaYaz(q, 2026, 12, { okunan: [], taninmayan: [] }, "uydurma.xlsx", y),
      (q: Istemci) => s.gonder(q, 2026, 12, y), (q: Istemci) => s.geriCek(q, 2026, 12, y),
    ];
    for (const f of denemeler) await expect(tx(async q => { await f(q); })).rejects.toMatchObject({ kod: "prim-ayi-kilitli" });
  });
  it("yalnız parametreler açıldığında diğer alanlar kapalı kalır, yeni ay ve eski ay birbirini değiştirmez", async () => {
    const once = await oku(12); await mod(12, ["parametreler"]);
    const acik = await oku(12), p = structuredClone(acik.parametre); p.belge[1]!.kurus = tl(6_000);
    await tx(q => s.ayParametreKaydet(q, 2026, 12, p, acik.ayModu.surum, y));
    expect((await oku(12)).kisiler.find(k => k.personelId === p1)!.sonuc.netKurus).toBe(tl(46_000));
    await expect(tx(q => s.hucreYaz(q, 2026, 12, p1, "mud", 0, "2", y))).rejects.toMatchObject({ kod: "prim-ayi-kilitli" });
    await hazirla(11); const diger = await oku(11);
    expect(diger.parametre.belge[1]!.kurus).toBe(tl(9_000));
    expect((await oku(12)).parametre.belge[1]!.kurus).toBe(tl(6_000));
    expect((await oku(12)).kisiler.find(k => k.personelId === p1)!.adSoyad).toBe(once.kisiler.find(k => k.personelId === p1)!.adSoyad);
  });
  it("yeniden açmak dış kaynakları yenilemez; borç kopyası yalnız bilinçli yenilemeyle değişir", async () => {
    await mod(12, ["veriler"]); const once = await oku(12);
    await tx(q => s.sayimElle(q, p1, tl(1_000), "Uydurma borç", y));
    expect((await oku(12)).kisiler.find(k => k.personelId === p1)!.sayimBorcKurus).toBe(0);
    await tx(q => s.ayBorcYenile(q, 2026, 12, y));
    expect((await oku(12)).kisiler.find(k => k.personelId === p1)!.sayimBorcKurus).toBe(tl(1_000));
    expect((await oku(11)).kisiler.find(k => k.personelId === p1)!.sayimBorcKurus).toBe(0);
    expect((await oku(12)).parametre).toEqual(once.parametre);
  });
  it("aynı sürümle eşzamanlı iki mod değişikliğinden yalnız biri uygulanır", async () => {
    const a = await oku(12), sonuc = await Promise.allSettled([
      tx(q => s.ayModuKaydet(q, 2026, 12, [], a.ayModu.surum, y)),
      tx(q => s.ayModuKaydet(q, 2026, 12, ["parametreler"], a.ayModu.surum, y)),
    ]);
    expect(sonuc.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(sonuc.filter(x => x.status === "rejected")).toHaveLength(1);
    const hata = sonuc.find(x => x.status === "rejected") as PromiseRejectedResult;
    expect(hata.reason.kod === "surum-cakismasi" || hata.reason.code === "40001").toBe(true);
    expect((await oku(12)).ayModu.surum).toBe(a.ayModu.surum + 1);
  });
  it.each([false, true])("eski RR görüntüsündeki yazar, ay kilitlenirken yazamaz (ilk kopya: %s)", async (ilk) => {
    const ay = ilk ? 8 : 9;
    if (ilk) await db.query("INSERT INTO prim_calisma(yil,ay,olusturan) VALUES (2026,$1,'test')", [ay]);
    else await mod(ay, ["veriler"]);
    const once = await oku(ay), kilitleyen = await db.connect(), yazan = await db.connect();
    try {
      await yazan.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await yazan.query("SELECT id FROM prim_calisma WHERE yil=2026 AND ay=$1", [ay]); // Eski görüntü bilerek önce kurulur.
      await kilitleyen.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await s.ayModuKaydet(kilitleyen, 2026, ay, [], once.ayModu.surum, y);
      // Yazar c kilidinde bekler. Kilit sahibi commit edince eski görüntüyle devam etmemeli.
      const yazma = s.sayimSecimi(yazan, 2026, ay, true, y).then(() => ({ basarili: true, code: "" }), e => ({ basarili: false, code: e.code ?? e.kod }));
      await kilitleyen.query("COMMIT");
      expect(await yazma).toEqual({ basarili: false, code: "40001" });
      await yazan.query("ROLLBACK");
      expect((await oku(ay)).ozet.sayimKesintisi).toBeNull();
      expect((await oku(ay)).ayModu.acikAlanlar).toEqual([]);
    } finally {
      await yazan.query("ROLLBACK"); await kilitleyen.query("ROLLBACK"); yazan.release(); kilitleyen.release();
    }
  });
  it("dosya yeniden alınırken dış sicil değişimi ve başka ayın eşlemesi bu ayın kişisini değiştirmez", async () => {
    await mod(7, ["veriler"]);
    await db.query("UPDATE personel SET sicil_no='903' WHERE id=$1", [p1]);
    await db.query("UPDATE personel SET sicil_no='901' WHERE id=$1", [pr]);
    await tx(q => dosyaYaz(q, 2026, 7, { okunan: [], taninmayan: [], satisMagazalari: [{ kod: "M1", ad: "Mağaza A", ciroKurus: tl(100_000) }], satislar: [{ sicil: "901", ad: "Personel A Örnek", magaza: "Mağaza A", satisKurus: tl(100_000), iadeKurus: 0, netKurus: tl(100_000) }] }, "uydurma.xlsx", y));
    const kisi = (await oku(7)).kisiler.find(k => k.satisKurus > 0)!;
    expect(kisi.personelId).toBe(p1);
    await db.query("UPDATE personel SET sicil_no='902' WHERE id=$1", [pr]);
    await db.query("UPDATE personel SET sicil_no='901' WHERE id=$1", [p1]);
  });
  it("müdür atama/kaldırma canlı lokasyon adı ve eşleşmesi değişse de aylık haritayı kullanır", async () => {
    await hazirla(6);
    await tx(async q => {
      const cid = (await q.query("SELECT id FROM prim_calisma WHERE yil=2026 AND ay=6")).rows[0].id;
      // Eski aylarda lokasyon yalnız ad üzerinden çözülmüş olabilir.
      await q.query("UPDATE prim_magaza SET lokasyon_id=NULL WHERE calisma_id=$1", [cid]);
    });
    const once = await oku(6), mid = once.magazalar.find(m => m.ad === "Mağaza A")!.id;
    await db.query("UPDATE lokasyon SET ad='Lokasyon Degisen A',kod='LDA' WHERE id=$1", [l1]);
    const kaynak = (await db.query("SELECT id FROM lokasyon_kaynak ORDER BY id LIMIT 1")).rows[0].id;
    await db.query("INSERT INTO lokasyon_eslesme(kaynak_id,lokasyon_id,harici_ad) VALUES ($1,$2,'Mağaza A') ON CONFLICT(kaynak_id,lokasyon_id) DO UPDATE SET harici_ad='Mağaza A'", [kaynak, l2]);
    await tx(q => s.mkdAta(q, 2026, 6, mid, p1, "MUDUR", 30, 100, y));
    const son = (await oku(6)).kisiler.find(k => k.personelId === p1)!;
    expect(son.gorevler).toHaveLength(1); expect(son.gorevler[0]!.magazaId).toBe(mid);
    expect(son.sonuc.netKurus).toBe(once.kisiler.find(k => k.personelId === p1)!.sonuc.netKurus);
    await tx(q => s.mkdKaldir(q, 2026, 6, mid, p1, "MUDUR", y));
    expect((await oku(6)).kisiler.find(k => k.personelId === p1)?.gorevler.some(g => g.gorev === "MUDUR") ?? false).toBe(false);
    await db.query("DELETE FROM lokasyon_eslesme WHERE kaynak_id=$1 AND lokasyon_id=$2", [kaynak, l2]);
    await db.query("UPDATE lokasyon SET ad='Mağaza A',kod='M1' WHERE id=$1", [l1]);
  });
  it("kadroyu ilk almada bölge gruplarını otomatik kopyalar; sonraki kadro yenileme bölgeleri kendiliğinden değiştirmez", async () => {
    await mod(10, ["veriler"]);
    await tx(q => s.kadroYenile(q, 2026, 10, y));
    expect((await oku(10)).bolgeler.find(b => b.bolge === "Personel R Örnek")!.reelMagazalar).toHaveLength(2);
    await db.query("DELETE FROM lokasyon_grup_uye WHERE grup_id=$1 AND lokasyon_id=$2", [grup, l2]);
    await tx(q => s.kadroYenile(q, 2026, 10, y));
    expect((await oku(10)).bolgeler.find(b => b.bolge === "Personel R Örnek")!.reelMagazalar).toHaveLength(2);
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2)", [grup, l2]);
  });
  it("bilinçli grup yenileme, yeni mağazayı alır ve eski grup adı/üyeliğini yalnız o ayda temizler", async () => {
    const l3 = (await db.query("INSERT INTO lokasyon(firma_id,kod,ad,birim) VALUES ($1,'M3','Mağaza C','MAĞAZA') RETURNING id", [firma])).rows[0].id;
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2)", [grup, l3]);
    await db.query("DELETE FROM lokasyon_grup_uye WHERE grup_id=$1 AND lokasyon_id=$2", [grup, l2]);
    await db.query("UPDATE lokasyon_grup SET ad='Bölge Yeni' WHERE id=$1", [grup]);
    await tx(q => s.bolgeGruplarindanAl(q, 2026, 10, y));
    const son = await oku(10);
    expect(son.bolgeler.some(b => b.bolge === "Personel R Örnek")).toBe(false);
    expect(son.bolgeler.find(b => b.bolge === "Bölge Yeni")!.reelMagazalar.map(m => m.ad).sort()).toEqual(["Mağaza A", "Mağaza C"]);
    expect((await oku(12)).bolgeler.find(b => b.bolge === "Personel R Örnek")!.reelMagazalar).toHaveLength(2);
    await db.query("DELETE FROM lokasyon_grup_uye WHERE grup_id=$1 AND lokasyon_id=$2", [grup, l3]);
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2)", [grup, l2]);
    await db.query("UPDATE lokasyon_grup SET ad='Personel R Örnek' WHERE id=$1", [grup]);
  });
  it("aynı mağazanın iki bölgeye atanmasını reddeder ve yarım aktarım bırakmaz", async () => {
    await mod(11, ["veriler"]); const once = await oku(11);
    const tip = (await db.query("SELECT tip_id FROM lokasyon_grup WHERE id=$1", [grup])).rows[0].tip_id;
    const g2 = (await db.query("INSERT INTO lokasyon_grup(tip_id,kod,ad) VALUES ($1,'S','Personel S Örnek') RETURNING id", [tip])).rows[0].id;
    await db.query("INSERT INTO lokasyon_grup_uye(grup_id,lokasyon_id) VALUES ($1,$2)", [g2, l1]);
    await expect(tx(q => s.bolgeGruplarindanAl(q, 2026, 11, y))).rejects.toMatchObject({ kod: "bolge-cakismasi" });
    expect((await oku(11)).magazalar).toEqual(once.magazalar);
  });
  it("düzenleme modu seçimi ek parametre ve gönderim yetkilerini sunucuda denetler", async () => {
    const c = { db, kimlik: { tumFirmalar: true, kullaniciAdi: "test", izinler: new Set(["prim.yaz", "alan.ucret"]) }, ip: null } as unknown as Ctx;
    await expect(primKanallari.ayModu(c, [2026, 12, ["parametreler"], 1])).rejects.toMatchObject({ durum: 403 });
    await expect(primKanallari.ayModu(c, [2026, 12, ["gonderim"], 1])).rejects.toMatchObject({ durum: 403 });
  });
  it("bilinmeyen bölüm, bozuk JSON ve tutarsız kilit durumu veritabanında reddedilir", async () => {
    const cid = (await db.query("SELECT id FROM prim_calisma WHERE yil=2026 AND ay=12")).rows[0].id;
    await expect(db.query("UPDATE prim_ay_yalitim SET acik_alanlar=ARRAY['bilinmeyen'] WHERE calisma_id=$1", [cid])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE prim_ay_yalitim SET baglam='{}' WHERE calisma_id=$1", [cid])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE prim_ay_yalitim SET baglam='{\"bicim\":null}' WHERE calisma_id=$1", [cid])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("UPDATE prim_ay_yalitim SET acik_alanlar='{}',kilit_zamani=NULL WHERE calisma_id=$1", [cid])).rejects.toMatchObject({ code: "23514" });
  });
});
