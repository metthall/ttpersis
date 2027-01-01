/**
 * Yeniden işe giriş (`personel:yenidenGiris`): masaüstü (SQLite) ile sunucu (PostgreSQL) aynı kartı, aynı istihdam geçmişini ve ay içi çift bordroyu üretir.
 * Ayrıca: kilitli ay reddi, çıkışsız kart, yetki, firma kapsamı, denetim izi, Excel ile yeniden giriş (masaüstüyle aynı sonuç).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { Veritabani, bordroGetir as sqliteGetir, cikisKaydet as sqliteCikis, ekle as sqliteEkle, iceDenetle, iceUygula, puantajKaydet as sqlitePuantaj, yenidenIseGiris, donemKilitle as sqliteKilitle, pdksKadroTasi } from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yeniden işe giriş — masaüstü ve sunucu aynı", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", dar = "";
  let kaynak: unknown = null;
  const isci = { cagir: async () => kaynak, durdur: () => undefined } as never;
  const sema = `t_ist_${Date.now().toString(36)}`;
  const klasor = mkdtempSync(join(tmpdir(), "istihdam-"));
  const vt = new Veritabani(join(klasor, "b.db"), { kullanici: "test" });
  let fA = 0, fB = 0, fS = 0;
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
  const kilitAl = async (f: number, yil: number, ay: number) => expect((await http("POST", "/api/kilit", admin, { firmaId: f, yil, ay })).durum).toBe(200);
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }
  let sA1 = 0, sA2 = 0, sS1 = 0, sS2 = 0;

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
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('IA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('IB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    sA1 = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'01','Merkez','0.02') RETURNING id", [fA]))[0].id;
    sA2 = (await sql("INSERT INTO sube (firma_id, kod, ad, isveren_istisna_orani) VALUES ($1,'02','Depo','0.05') RETURNING id", [fA]))[0].id;
    fS = sqliteEkle(vt, "firma", { kod: "IA", unvan: "Örnek Firma A A.Ş." });
    sS1 = sqliteEkle(vt, "sube", { firma_id: fS, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    sS2 = sqliteEkle(vt, "sube", { firma_id: fS, kod: "02", ad: "Depo", isveren_istisna_orani: "0.05" });
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    dar = await kullanici("ist.goruntule", "GORUNTULEYICI", [fA]);
  }, 60_000);
  afterAll(async () => {
    vt.kapat(); rmSync(klasor, { recursive: true, force: true });
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const alanlar = ["brutToplam", "netOdenecek", "gvMatrahi", "gv", "damga", "sgkIsci", "sgkMatrahi", "devirMatrahSonra", "isverenIstisna"];
  const kartS = (id: number) => vt.tek<any>("SELECT ise_giris, isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus FROM personel WHERE id = :id", { id });
  const kartP = async (id: number) => (await sql(`SELECT to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus FROM personel WHERE id = $1`, [id]))[0];

  it("EŞİTLİK: kart, istihdam geçmişi (şube/grup/ücret/devir), çıkış kaydı arşivi ve ay içi çift bordro aynı", async () => {
    // Personel A: 01.01'de girdi, ücret 40.000, 10.03'te çıktı (çıkış kaydı var), 20.03'te yeniden giriyor (şube/ücret değişmiş)
    const pP = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, grup, ise_giris_devir_kurus) VALUES ($1,$2,'Personel A','Örnek','2026-01-01',4000000,'NORMAL',123400) RETURNING id", [fA, sA1]))[0].id;
    const pS = sqliteEkle(vt, "personel", { firma_id: fS, sube_id: sS1, ad: "Personel A", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4000000, grup: "NORMAL", ise_giris_devir_kurus: 123400 });
    for (const [yil, ay] of [[2026, 1], [2026, 2]] as const) {
      await kilitAl(fA, yil, ay);
      const g = (await rpc(admin, "bordro:getir", fA, yil, ay)).json.sonuc;
      expect((await rpc(admin, "bordro:puantajKaydet", fA, yil, ay, g.satirlar.map((x: any) => ({ personelId: x.personelId, istihdamId: x.istihdamId, surum: x.kayitSurum, puantaj: x.puantaj })))).durum).toBe(200);
      const gs = sqliteGetir(vt, fS, yil, ay);
      sqlitePuantaj(vt, fS, yil, ay, gs.satirlar.map((x) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: x.puantaj })));
      await rpc(admin, "bordro:kilitle", fA, yil, ay); sqliteKilitle(vt, fS, yil, ay);
    }
    await kilitAl(fA, 2026, 3);   // dönem düzenleme kilidi (çıkış ve puantaj yazımı için)
    // Çıkış (ihbar/kıdem hesabı) iki tarafta
    const girdi = { cikisTarihi: "2026-03-10", cikisKodu: "04" };
    expect((await rpc(admin, "cikis:kaydet", pP, girdi)).durum).toBe(200);
    // Eski sürümde kesin tahakkuk oluşturmuş çıkışın arşiv uyumluluğu. Yeni öneri akışı ayrı testtedir.
    await sql('UPDATE cikis_kaydi SET tazminat_oneri=FALSE WHERE personel_id=$1',[pP]);
    sqliteCikis(vt, pS, girdi);
    expect((await sql("SELECT count(*)::int n FROM cikis_kaydi WHERE personel_id = $1", [pP]))[0].n).toBe(1);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM cikis_kaydi WHERE personel_id = :p", { p: pS })!.n).toBe(1);
    // Mart bordrosu çıkış satırı kaydedilmiş olsun (aynı ayda yeniden girişte önceki dönem satırı olarak işaretlenir)
    const m = (await rpc(admin, "bordro:getir", fA, 2026, 3)).json.sonuc;
    await rpc(admin, "bordro:puantajKaydet", fA, 2026, 3, m.satirlar.map((x: any) => ({ personelId: x.personelId, istihdamId: x.istihdamId, surum: x.kayitSurum, puantaj: x.puantaj })));
    const ms = sqliteGetir(vt, fS, 2026, 3);
    sqlitePuantaj(vt, fS, 2026, 3, ms.satirlar.map((x) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: x.puantaj })));

    // YENİDEN GİRİŞ
    const r = await rpc(admin, "personel:yenidenGiris", pP, "2026-03-20");
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    yenidenIseGiris(vt, pS, "2026-03-20");

    // Yeni dönem için kart sonradan değişir (önceki dönem eski değerlerle geçmişte kalır)
    const sv = (await rpc(admin, "kayit:getir", "personel", pP)).json.sonuc.surum;
    expect((await rpc(admin, "kayit:guncelle", "personel", pP, { surum: sv, sube_id: sA2, ucret_kurus: 4500000, grup: "EMEKLİ" })).durum).toBe(200);
    vt.calistir("UPDATE personel SET sube_id = :s, ucret_kurus = 4500000, grup = 'EMEKLİ' WHERE id = :p", { s: sS2, p: pS });
    expect(await kartP(pP)).toEqual(kartS(pS));
    expect(await kartP(pP)).toMatchObject({ ise_giris: "2026-03-20", isten_cikis: null, ise_giris_devir_kurus: 0 });
    const gP = (await sql(`SELECT to_char(ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus, cikis_kaydi FROM istihdam_gecmisi WHERE personel_id = $1`, [pP]));
    const gS = vt.tum<any>("SELECT ise_giris, isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus, ise_giris_au_devir_kurus, cikis_kaydi FROM istihdam_gecmisi WHERE personel_id = :p", { p: pS });
    expect(gP).toHaveLength(1); expect(gS).toHaveLength(1);
    const sade = (x: any, sube: string) => ({ ...x, sube_id: undefined, sube, ucret_kurus: Number(x.ucret_kurus), cikis_kaydi: undefined, ck: { kod: (typeof x.cikis_kaydi === "string" ? JSON.parse(x.cikis_kaydi) : x.cikis_kaydi).cikis_kodu, kidem: Number((typeof x.cikis_kaydi === "string" ? JSON.parse(x.cikis_kaydi) : x.cikis_kaydi).kidem_brut_kurus) } });
    expect(sade(gP[0], gP[0].sube_id === sA1 ? "01" : "02")).toEqual(sade(gS[0], gS[0].sube_id === sS1 ? "01" : "02"));
    expect(gP[0].sube_id).toBe(sA1); expect(gP[0].grup).toBe("NORMAL"); expect(Number(gP[0].ucret_kurus)).toBe(4000000);
    expect(Number(gP[0].ise_giris_devir_kurus)).toBe(123400);   // bitmiş dönemin devri saklanır, kart sıfırlanır
    expect((await sql("SELECT count(*)::int n FROM cikis_kaydi WHERE personel_id = $1", [pP]))[0].n).toBe(0);

    // Ay içi çift bordro (Mart) ve sonraki ay aynı sonuçları verir
    let cift = 0;
    for (const [yil, ay] of [[2026, 3], [2026, 4]] as const) {
      const sunucu = (await rpc(admin, "bordro:getir", fA, yil, ay)).json.sonuc;
      const yerel = sqliteGetir(vt, fS, yil, ay);
      expect(sunucu.satirlar.length, `${yil}/${ay} satır sayısı`).toBe(yerel.satirlar.length);
      for (const y of yerel.satirlar) {
        const ps = sunucu.satirlar.find((x: any) => x.ad === y.ad && x.iseGiris === y.iseGiris)!;
        expect(ps, `${y.ad} ${y.iseGiris}`).toBeTruthy();
        for (const a of alanlar) expect(String(ps.sonuc[a]), `${yil}/${ay} ${y.iseGiris} ${a}`).toBe(String((y.sonuc as any)[a]));
        expect(ps.istihdamId === null).toBe(y.istihdamId === null);
        if (y.istihdamId !== null) cift++;
      }
      if (yil === 2026 && ay === 3) expect(sunucu.satirlar.length).toBe(2);
    }
    expect(cift).toBeGreaterThan(0);
    // denetim izi + işe giriş geçmişi + kişi durumu
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo IN ('istihdam_gecmisi','cikis_kaydi','personel') AND kayit_id = $1 OR (tablo = 'istihdam_gecmisi')", [pP]))[0].n).toBeGreaterThan(0);
    expect((await sql("SELECT count(*)::int n FROM personel_gecmis WHERE personel_id = $1 AND tur = 'GİRİŞ'", [pP]))[0].n).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("RED: kilitli ay, çıkışsız kart, geçersiz/eski tarih, yetki, firma kapsamı", async () => {
    const pC = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, isten_cikis) VALUES ($1,$2,'Personel C','Örnek','2026-05-01',4000000,'2026-05-10') RETURNING id", [fA, sA1]))[0].id;
    const pD = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel D','Örnek','2026-05-01',4000000) RETURNING id", [fA, sA1]))[0].id;
    expect((await rpc(admin, "personel:yenidenGiris", pD, "2026-06-01")).json.hata).toBe("gecersiz-girdi");        // çıkış yok
    expect((await rpc(admin, "personel:yenidenGiris", pC, "2026-05-10")).json.hata).toBe("gecersiz-girdi");        // çıkıştan sonra değil
    expect((await rpc(admin, "personel:yenidenGiris", pC, "20.05.2026")).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(dar, "personel:yenidenGiris", pC, "2026-05-20")).durum).toBe(403);
    // dönem düzenleme kilidi yokken yazma reddedilir ve hangi ayın/firmanın kilidi gerektiği bildirilir (web istemcisi kilidi alıp yineler)
    const kilitsiz = await rpc(admin, "cikis:kaydet", pD, { cikisTarihi: "2026-05-15", cikisKodu: "04" });
    expect(kilitsiz.durum).toBe(423);
    expect(kilitsiz.json.hata).toBe("donem-kilidi-yok");
    expect(kilitsiz.json.aylar).toEqual(["05.2026"]);
    expect(Number(kilitsiz.json.firmaId)).toBe(Number(fA));
    // kilitli ay (Mayıs) reddedilir, kilit açılınca olur
    await kilitAl(fA, 2026, 5);
    await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1, 2026, 5, 'KİLİTLİ')", [sA1]);
    expect((await rpc(admin, "personel:yenidenGiris", pC, "2026-05-20")).json.hata).toBe("ay-kilitli");
    expect((await sql("SELECT isten_cikis FROM personel WHERE id = $1", [pC]))[0].isten_cikis).not.toBeNull();   // yarım yazma yok
    await sql("DELETE FROM bordro_donemi WHERE yil = 2026 AND ay = 5");
    expect((await rpc(admin, "personel:yenidenGiris", pC, "2026-05-20")).durum).toBe(200);
    // başka firma kullanıcısı 404 (varlık sızmaz)
    const yabanci = await kullanici("ist.yabanci", "BORDRO_SORUMLUSU", [fB]);
    const pE = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, isten_cikis) VALUES ($1,$2,'Personel E','Örnek','2026-05-01',4000000,'2026-05-10') RETURNING id", [fA, sA1]))[0].id;
    expect((await rpc(yabanci, "personel:yenidenGiris", pE, "2026-05-20")).json.hata).toBe("bulunamadi");
  });

  it("EXCEL: yeniden işe giriş masaüstüyle aynı sonucu verir", async () => {
    const tc = "10000000146";
    const pP = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, isten_cikis, tahakkuk_sekli) VALUES ($1,$2,'Personel X','Örnek','2025-01-01',4000000,$3,'2025-06-30','NET') RETURNING id", [fA, sA1, tc]))[0].id;
    const pS = sqliteEkle(vt, "personel", { firma_id: fS, sube_id: sS1, ad: "Personel X", soyad: "Örnek", ise_giris: "2025-01-01", ucret_kurus: 4000000, tc_kimlik_no: tc, isten_cikis: "2025-06-30", tahakkuk_sekli: "NET" });
    const k = { dosya: "u.xlsx", sayfalar: ["S"], sayfa: "S", baslikSatiri: 1, basliklar: ["TC", "Ad", "Giriş", "Şube"], satirlar: [{ no: 2, h: [tc, "Personel X", "2026-07-01", "01"] }] };
    const secim = { tur: "personel" as const, guncelle: true, eslesme: { tc: { sutun: 0 }, ad: { sutun: 1 }, ise_giris: { sutun: 2 }, sube: { sutun: 3 } } };
    kaynak = k;
    const ic = await fetch(`${taban}/api/yukle?amac=excel&ad=i.xlsx&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": "11" }, body: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]) });
    const anahtar = (await rpc(admin, "ice:oku", `yukleme:${(await ic.json()).id}`)).json.sonuc.anahtar;
    const d = (await rpc(admin, "ice:denetle", fA, anahtar, secim)).json.sonuc.satirlar[0];
    const ds = iceDenetle(vt, fS, k as never, secim).satirlar[0]!;
    expect({ durum: d.durum, ozet: d.ozet, hatalar: d.hatalar }).toEqual({ durum: ds.durum, ozet: ds.ozet, hatalar: ds.hatalar });
    expect(d.durum).toBe("YENİDEN İŞE GİRİŞ");
    const u = await rpc(admin, "ice:uygula", fA, anahtar, secim, [2]);
    expect(u.durum, JSON.stringify(u.json)).toBe(200);
    expect(u.json.sonuc).toMatchObject({ yenidenGiris: 1 });
    iceUygula(vt, fS, k as never, secim, [2]);
    expect(await kartP(pP)).toEqual(kartS(pS));
    expect((await sql("SELECT count(*)::int n FROM istihdam_gecmisi WHERE personel_id = $1", [pP]))[0].n).toBe(1);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM istihdam_gecmisi WHERE personel_id = :p", { p: pS })!.n).toBe(1);
    // ikinci uygulama: artık çıkışı yok → yeniden değil, çoğaltmaz
    const iki = await rpc(admin, "ice:uygula", fA, anahtar, secim, [2]);
    expect(iki.json.sonuc).toMatchObject({ yenidenGiris: 0 });
    expect((await sql("SELECT count(*)::int n FROM istihdam_gecmisi WHERE personel_id = $1", [pP]))[0].n).toBe(1);
  });
  it("Kişi kartı tekilliği: aynı kişi aynı şubede ikinci aktif kart olamaz; reddedilirse hiçbir şey yazılmaz", async () => {
    const kid = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000412','Personel T','Örnek') RETURNING id"))[0].id;
    const eski = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, kisi_id, tc_kimlik_no, isten_cikis) VALUES ($1,$2,'Personel T','Örnek','2025-01-01',4000000,$3,'10000000412','2025-03-01') RETURNING id", [fA, sA1, kid]))[0].id;
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, kisi_id, tc_kimlik_no) VALUES ($1,$2,'Personel T','Örnek','2025-06-01',4000000,$3,'10000000412')", [fA, sA1, kid]);
    const r = await rpc(admin, "personel:yenidenGiris", eski, "2026-08-01");
    expect(r.durum).toBeGreaterThanOrEqual(400);
    expect((await sql("SELECT to_char(isten_cikis,'YYYY-MM-DD') AS c FROM personel WHERE id = $1", [eski]))[0].c).toBe("2025-03-01");
    expect((await sql("SELECT count(*)::int n FROM istihdam_gecmisi WHERE personel_id = $1", [eski]))[0].n).toBe(0);
  });
  it("pdks:kadroTasi: masaüstüyle aynı (geçmiş satırı, kart yalnız en güncel tarihte değişir), yetki, firma kapsamı", async () => {
    const l1 = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'M1','Mağaza Bir') RETURNING id", [fA]))[0].id;
    const l2 = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'M2','Mağaza İki') RETURNING id", [fA]))[0].id;
    const lb = (await sql("INSERT INTO lokasyon (firma_id, kod, ad) VALUES ($1,'MB','Başka Firma Lok') RETURNING id", [fB]))[0].id;
    const x1 = sqliteEkle(vt, "lokasyon", { firma_id: fS, kod: "M1", ad: "Mağaza Bir" });
    const x2 = sqliteEkle(vt, "lokasyon", { firma_id: fS, kod: "M2", ad: "Mağaza İki" });
    const p = (await sql("INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,$3,'Personel L','Örnek','2026-01-01',4000000) RETURNING id", [fA, sA1, l1]))[0].id;
    const ps = sqliteEkle(vt, "personel", { firma_id: fS, sube_id: sS1, lokasyon_id: x1, ad: "Personel L", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4000000 });
    const gir = (hedef: number, tarih: string) => [{ personelId: p, lokasyonId: hedef, tarih, aciklama: "Deneme" }];
    // 1) ileri tarih: kart değişir; 2) daha eski tarih: geçmişe yazılır, kart değişmez
    expect((await rpc(admin, "pdks:kadroTasi", fA, gir(l2, "2026-06-01"))).json.sonuc).toEqual({ tasinan: 1 });
    pdksKadroTasi(vt, fS, [{ personelId: ps, lokasyonId: x2, tarih: "2026-06-01", aciklama: "Deneme" }]);
    expect((await rpc(admin, "pdks:kadroTasi", fA, gir(l1, "2026-03-01"))).json.sonuc).toEqual({ tasinan: 1 });
    pdksKadroTasi(vt, fS, [{ personelId: ps, lokasyonId: x1, tarih: "2026-03-01", aciklama: "Deneme" }]);
    expect(Number((await sql("SELECT lokasyon_id FROM personel WHERE id = $1", [p]))[0].lokasyon_id)).toBe(Number(l2));
    expect(vt.tek<{ l: number }>("SELECT lokasyon_id l FROM personel WHERE id = :p", { p: ps })!.l).toBe(x2);
    const gp = (await sql("SELECT tur, eski_deger, yeni_deger, kaynak, aciklama FROM personel_gecmis WHERE personel_id = $1 AND tur = 'LOKASYON' ORDER BY id", [p]));
    const gs = vt.tum<any>("SELECT tur, eski_deger, yeni_deger, kaynak, aciklama FROM personel_gecmis WHERE personel_id = :p AND tur = 'LOKASYON' ORDER BY id", { p: ps });
    expect(gp).toEqual(gs);
    expect(gp).toHaveLength(2);
    // red: kullanıcının erişemediği firmanın lokasyonu, yetki, geçersiz tarih; erişebiliyorsa ortak katalogdan kabul edilir
    const yalnizA = await kullanici("ist.yalnizA", "BORDRO_SORUMLUSU", [fA]);
    expect((await rpc(yalnizA, "pdks:kadroTasi", fA, gir(lb, "2026-07-01"))).durum).toBe(404);
    expect((await rpc(admin, "pdks:kadroTasi", fA, gir(lb, "2026-07-01"))).json.sonuc).toEqual({ tasinan: 1 });
    expect((await rpc(dar, "pdks:kadroTasi", fA, gir(l1, "2026-07-01"))).durum).toBe(403);
    expect((await rpc(admin, "pdks:kadroTasi", fA, gir(l1, "01.07.2026"))).durum).toBe(422);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE tablo = 'personel' AND kayit_id = $1", [p]))[0].n).toBeGreaterThanOrEqual(2);
  });

  it("pdks:eslesmeKaydet/eslesmeler/eslesmeSil: kaydeder, aynı adın üstüne yazar, siler; yetkisiz 403", async () => {
    const s = { ad: "Deneme Eşleşme", bicim: "AYLIK", baslikSatiri: 1, eslesme: { sicil: { baslik: "Sicil" } } };
    expect((await rpc(admin, "pdks:eslesmeKaydet", s)).durum).toBe(200);
    expect((await rpc(admin, "pdks:eslesmeKaydet", { ...s, baslikSatiri: 2 })).durum).toBe(200);
    const l = (await rpc(admin, "pdks:eslesmeler")).json.sonuc;
    expect(l.filter((x: any) => x.ad === "Deneme Eşleşme")).toHaveLength(1);
    expect(l.find((x: any) => x.ad === "Deneme Eşleşme").baslikSatiri).toBe(2);
    expect((await rpc(dar, "pdks:eslesmeKaydet", s)).durum).toBe(403);
    expect((await rpc(admin, "pdks:eslesmeSil", "AYLIK", "Deneme Eşleşme")).durum).toBe(200);
    expect((await rpc(admin, "pdks:eslesmeler")).json.sonuc.filter((x: any) => x.ad === "Deneme Eşleşme")).toHaveLength(0);
  });
  it("Boş şablonlar: PDKS (iki biçim) ve lokasyon eşleştirme Excel'i; lokasyon şablonu yalnız erişilen firmanın kodlarını içerir; yetki", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const oku = async (r: any) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(Buffer.from(r.json.sonuc.veri, "base64") as never); return w; };
    for (const b of ["AYLIK", "LISTE"]) {
      const r = await rpc(admin, "pdks:sablonBos", b);
      expect(r.durum).toBe(200);
      expect((await oku(r)).worksheets.length).toBeGreaterThan(0);
    }
    expect((await rpc(admin, "pdks:sablonBos", "BASKA")).durum).toBe(422);
    expect((await rpc(dar, "pdks:sablonBos", "AYLIK")).durum).toBe(403);
    const lA = await oku(await rpc(admin, "lokasyon:eslesmeSablon"));
    const kodlarA = lA.getWorksheet("Eşleştirme")!.getColumn(1).values as unknown[];
    expect(kodlarA).toContain("M1"); expect(kodlarA).toContain("MB");
    const lD = await oku(await rpc(dar, "lokasyon:eslesmeSablon"));
    const kodlarD = lD.getWorksheet("Eşleştirme")!.getColumn(1).values as unknown[];
    expect(kodlarD).toContain("M1"); expect(kodlarD).not.toContain("MB");
  });
});
