import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Firma geçişi — izin devri, geçiş bilgisi, çift firma uyarıları (PostgreSQL)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_gec_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, pEski = 0, pYeni = 0, kisi = 0;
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
  const bakiye = async (firma: number, id: number) => (await rpc(admin, "izin:yillik", firma, "2026-12-31", id)).json.sonuc[0];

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
    const sX = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez X','1') RETURNING id", [fX]))[0].id;
    const sY = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez Y','2') RETURNING id", [fY]))[0].id;
    kisi = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000146','Personel G','Örnek') RETURNING id"))[0].id;
    pEski = (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, ucret_kurus, tc_kimlik_no, kisi_id, kidem_baslangic)
       VALUES ($1,$2,'Personel G','Örnek','2025-08-04','2026-06-30','22',3303000,'10000000146',$3,'2025-08-04') RETURNING id`, [fX, sX, kisi]))[0].id;
    pYeni = (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, kisi_id, kidem_baslangic)
       VALUES ($1,$2,'Personel G','Örnek','2026-07-01',3303000,'10000000146',$3,'2025-08-04') RETURNING id`, [fY, sY, kisi]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("personel:gecis: yeni kartta önceki firma, çıkış ve devam eden kıdem görünür; çift açık kart yok", async () => {
    const r = await rpc(admin, "personel:gecis", pYeni);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc).toMatchObject({ kidemDevam: true, hizmetDevam: true, ciftKartlar: [] });
    expect(r.json.sonuc.onceki).toMatchObject({ id: Number(pEski), firmaKod: "KX", istenCikis: "2026-06-30", ayniFirma: false });
    expect((await rpc(admin, "personel:gecis", pEski)).json.sonuc.onceki).toBeNull();
  });

  it("izin devri: ödenmemiş kalan devreder; eski firmada kullanılan düşer; ÖDEME kaydı da düşer; çıkış ayı bordro kaydı belirsiz uyarısı verir", async () => {
    const ilk = await bakiye(fY, pYeni);
    expect(ilk.oncekiKartGun ?? 0).toBe(0);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'YILLIK','2026-02-09','2026-02-11',3)", [pEski]);
    const b1 = await bakiye(fY, pYeni);
    expect([b1.oncekiKartGun, ilk.kalan - b1.kalan]).toEqual([3, 3]);
    await sql("INSERT INTO personel_izni (personel_id, tur, kullanim, odeme_donemi, gun) VALUES ($1,'YILLIK','ÖDEME','2026-06',2)", [pEski]);
    const b2 = await bakiye(fY, pYeni);
    expect([b2.oncekiKartGun, b1.kalan - b2.kalan]).toEqual([5, 2]);
    expect(b2.oncekiBelirsiz ?? []).toEqual([]);
    // gün kaydı olmayan ama çıkış kaydında izin ücreti olan eski kart
    await sql("DELETE FROM personel_izni WHERE personel_id = $1 AND kullanim = 'ÖDEME'", [pEski]);
    await sql("INSERT INTO cikis_kaydi (personel_id, cikis_tarihi, cikis_kodu, kidem_baslangic, giydirilmis_brut_kurus, izin_gun, izin_kurus) VALUES ($1,'2026-06-30','22','2025-08-04',4000000,'2',100000)", [pEski]);
    const b3 = await bakiye(fY, pYeni);
    expect(b3.oncekiBelirsiz?.[0] ?? "").toMatch(/izin ücreti ödenmiş/);
    expect(b3.oncekiKartGun).toBe(3);   // gün kaydı olmadığından yalnız kayıtlı kullanım düşer; tahmin yok
    await sql("DELETE FROM cikis_kaydi WHERE personel_id = $1", [pEski]);
  });

  it("Veri kontrolü: iki firmada birden açık kart yakalanır, kapatılınca kalkar; bordro uyarısı çıkar", async () => {
    const kural = async () => ((await rpc(admin, "uygulama:veriKontrol")).json.sonuc as Array<{ kod: string; adet: number; ornekler: string[] }>).find((x) => x.kod === "kisi-cift-firma")!;
    expect((await kural()).adet).toBe(0);
    await sql("UPDATE personel SET isten_cikis = NULL, cikis_nedeni = NULL WHERE id = $1", [pEski]);
    const k = await kural();
    expect(k.adet).toBe(1);
    expect(JSON.stringify(k)).not.toContain("10000000146");
    expect((await rpc(admin, "personel:gecis", pYeni)).json.sonuc.ciftKartlar).toHaveLength(1);
    const ay = await rpc(admin, "bordro:getir", fY, 2026, 12);
    expect(JSON.stringify(ay.json.sonuc.uyarilar ?? ay.json.sonuc), "bordro uyarısı").toMatch(/başka bir firmada/);
    await sql("UPDATE personel SET isten_cikis = '2026-06-30', cikis_nedeni = '22' WHERE id = $1", [pEski]);
    expect((await kural()).adet).toBe(0);
  });
});
