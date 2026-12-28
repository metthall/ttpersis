/**
 * Web arayüzünün GERÇEK istemci katmanı (`apps/desktop/src/renderer/src/web/api-istemci.ts`: `window.api` sarmalayıcısı) gerçek sunucuya
 * (PostgreSQL) karşı. Sunucu testleri `surum`'u elle verir; arayüz ise masaüstü sözleşmesiyle (sürümsüz) çağırır — "Güncellemede kayıt
 * sürümü gerekli" hatası bu boşluktan kaçmıştı. Burada ekranların yaptığı çağrılar (ekle → düzenle → TEKRAR düzenle → yeniden oku)
 * sürüm vermeden yapılır ve veritabanında doğrulanır; başkasının araya girmesi 409 verir ve ezilmez.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Web istemci katmanı (window.api) — gerçek sunucu, sürümsüz çağrılar", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban = "", belirtec = "", api: any;
  const sema = `t_wi_${Date.now().toString(36)}`;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows as any[];
  const eskiFetch = globalThis.fetch;
  let firmaId = 0, subeId = 0, p1 = 0;

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const oturum = async (parola: string) => (await (await eskiFetch(`${taban}/api/oturum`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kullaniciAdi: "yonetici", parola }) })).json()) as any;
    const g = await oturum(ilk!.parola);
    await eskiFetch(`${taban}/api/ben/parola`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${g.belirtec}` }, body: JSON.stringify({ eski: ilk!.parola, yeni: PAROLA }) });
    belirtec = (await oturum(PAROLA)).belirtec;
    // Tarayıcı ortamı: göreli yol + oturum (Bearer) ile aynı sunucu
    (globalThis as any).window = globalThis;
    (globalThis as any).location = { origin: taban, pathname: "/uygulama/" };
    (globalThis as any).fetch = (u: any, o: any = {}) => eskiFetch(typeof u === "string" && u.startsWith("/") ? taban + u : u, { ...o, headers: { ...(o.headers ?? {}), authorization: `Bearer ${belirtec}` } });
    const { apiKur } = await import("../../desktop/src/renderer/src/web/api-istemci.js");
    apiKur(() => null);
    api = (globalThis as any).api;

    firmaId = (await sql("INSERT INTO firma (kod, unvan) VALUES ('WA','Örnek Firma Web A.Ş.') RETURNING id"))[0].id;
    subeId = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'1','Merkez') RETURNING id", [firmaId]))[0].id;
    p1 = (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, iban, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel A','Örnek','10000000146','TR000000000000000000000001','2026-01-01',3303000) RETURNING id`,
      [firmaId, subeId]))[0].id;
  });
  afterAll(async () => {
    (globalThis as any).fetch = eskiFetch;
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  /** Ekranların yaptığı gibi: yaz, TEKRAR yaz (yanıttaki sürümle), yeniden oku, DB'de doğrula. */
  async function ikiKezDuzenle(tablo: string, id: number, alan: string, a: unknown, b: unknown) {
    const y1 = await api["kayit:guncelle"](tablo, id, { [alan]: a });
    const y2 = await api["kayit:guncelle"](tablo, id, { [alan]: b });
    expect(y2.surum).toBe(y1.surum + 1);
    expect((await api["kayit:getir"](tablo, id))[alan]).toBe(b);
    expect((await sql(`SELECT ${alan} AS d FROM ${tablo} WHERE id=$1`, [id]))[0].d).toBe(b);
  }

  it("verilmeyen isteğe bağlı son değişken (undefined) sunucuya null olarak gitmez", async () => {
    const govdeler: string[] = [];
    const onceki = globalThis.fetch;
    (globalThis as any).fetch = (u: any, o: any = {}) => { if (o.body) govdeler.push(String(o.body)); return onceki(u, o); };
    try { await api["finans:maasListesi"](firmaId, 2026, 1, undefined); } finally { (globalThis as any).fetch = onceki; }
    expect(JSON.parse(govdeler.at(-1)!).a).toEqual([firmaId, 2026, 1]);
  });

  it("firma: ekle → Kısa kod düzenle → tekrar düzenle → liste yeniden oku (Metin'in hatası)", async () => {
    const id = await api["kayit:ekle"]("firma", { kod: "WB", unvan: "Örnek Firma Web B A.Ş." });
    await ikiKezDuzenle("firma", id, "kisa_kod", "AA", "BB");
    const liste = await api["kayit:liste"]("firma", {});
    expect(liste.find((f: any) => f.id === id).kisa_kod).toBe("BB");
    await api["kayit:guncelle"]("firma", id, { kisa_kod: "CC" }); // yeniden okuma sonrası da çalışır
    expect((await sql("SELECT kisa_kod FROM firma WHERE id=$1", [id]))[0].kisa_kod).toBe("CC");
  });

  it("şube, lokasyon, personel, ödeme tanımı: ekle/düzenle/tekrar düzenle", async () => {
    await ikiKezDuzenle("sube", subeId, "ad", "Merkez Şube", "Merkez Şube 2");
    const lk = await api["kayit:ekle"]("lokasyon", { firma_id: firmaId, kod: "L1", ad: "Lokasyon A" });
    await ikiKezDuzenle("lokasyon", lk, "ad", "Lokasyon B", "Lokasyon C");
    await ikiKezDuzenle("personel", p1, "departman", "Satış", "Muhasebe");
    const od = await api["kayit:ekle"]("odeme_tanimi", { firma_id: firmaId, ad: "ÖRNEK PRİM", baslangic: "2026-01" });
    await ikiKezDuzenle("odeme_tanimi", od, "ad", "ÖRNEK PRİM 2", "ÖRNEK PRİM 3");
    await api["kayit:sil"]("odeme_tanimi", od);
    expect(await sql("SELECT 1 FROM odeme_tanimi WHERE id=$1", [od])).toHaveLength(0);
  });

  it("izin: masaüstü adıyla (\"izin\") ekle → düzenle → tekrar düzenle → sil; denetim izinde sunucu adı", async () => {
    const id = await api["kayit:ekle"]("izin", { personel_id: p1, tur: "MAZERET", baslangic: "2026-03-02", bitis: "2026-03-03", gun: 2, aciklama: null });
    expect(id).toBeGreaterThan(0);
    await ikiKezDuzenle("personel_izni", id, "aciklama", "İlk not", "İkinci not");
    await api["kayit:guncelle"]("izin", id, { personel_id: p1, tur: "MAZERET", baslangic: "2026-03-02", bitis: "2026-03-04", gun: 3, aciklama: "Üçüncü" }); // form: tüm alanlar
    expect((await api["kayit:liste"]("izin", { personel_id: p1 })).find((x: any) => x.id === id).gun).toBe(3);
    expect((await sql("SELECT gun::int g FROM personel_izni WHERE id=$1", [id]))[0].g).toBe(3);
    await api["kayit:sil"]("izin", id);
    expect(await sql("SELECT 1 FROM personel_izni WHERE id=$1", [id])).toHaveLength(0);
    expect((await sql("SELECT islem FROM denetim_izi WHERE tablo='personel_izni' AND kayit_id=$1 ORDER BY id", [id])).map((x) => x.islem)).toEqual(["EKLE", "GÜNCELLE", "GÜNCELLE", "GÜNCELLE", "SİL"]);
  });

  it("tanım kopyalama: okunan satır (surum/olusturma/guncelleme/id ile) başka firmaya ekle; ayrıca okunan satır geri güncelleme", async () => {
    const f2 = (await sql("INSERT INTO firma (kod, unvan) VALUES ('WK','Örnek Firma Kopya A.Ş.') RETURNING id"))[0].id;
    const kaynak = await api["kayit:ekle"]("odeme_tanimi", { firma_id: firmaId, ad: "KOPYA PRİM", baslangic: "2026-01" });
    const okunan = (await api["kayit:liste"]("odeme_tanimi", { firma_id: firmaId })).find((x: any) => x.id === kaynak);
    expect(okunan.surum).toBeGreaterThan(0);
    const { id: _i, firma_id: _f, ...alanlar } = okunan; // Tanimlar.tsx firmayaKopyala ile aynı
    const yeni = await api["kayit:ekle"]("odeme_tanimi", { ...alanlar, firma_id: f2 });
    expect((await sql("SELECT firma_id, ad FROM odeme_tanimi WHERE id=$1", [yeni]))[0]).toMatchObject({ firma_id: f2, ad: "KOPYA PRİM" });
    await api["kayit:guncelle"]("odeme_tanimi", yeni, { ...okunan, ad: "KOPYA PRİM 2" }); // okunan satırın tamamını geri yazan ekran
    expect((await sql("SELECT ad FROM odeme_tanimi WHERE id=$1", [yeni]))[0].ad).toBe("KOPYA PRİM 2");
  });

  it("hiç okunmamış kayıt (özet kanaldan gelen satır): güncel sürüm önce okunur, yazma çalışır", async () => {
    const id = (await sql("INSERT INTO firma (kod, unvan) VALUES ('WC','Örnek Firma Web C A.Ş.') RETURNING id"))[0].id;
    const y = await api["kayit:guncelle"]("firma", id, { kisa_kod: "ZZ" });
    expect(y.surum).toBe(2);
  });

  it("başkası araya girerse: 409 + sade Türkçe ileti, başkasının değeri EZİLMEZ", async () => {
    const id = await api["kayit:ekle"]("firma", { kod: "WD", unvan: "Örnek Firma Web D A.Ş." });
    await api["kayit:getir"]("firma", id); // bu ekranın okuduğu sürüm
    await sql("UPDATE firma SET kisa_kod='BASKASI', surum=surum+1 WHERE id=$1", [id]); // başka kullanıcı yazdı
    await expect(api["kayit:guncelle"]("firma", id, { kisa_kod: "BENIM" })).rejects.toMatchObject({ durum: 409, message: expect.stringContaining("başka biri değiştirmiş") });
    expect((await sql("SELECT kisa_kod FROM firma WHERE id=$1", [id]))[0].kisa_kod).toBe("BASKASI");
    // yeniden yükleme sonrası (güncel sürümü okuyup) yazma çalışır
    await api["kayit:getir"]("firma", id);
    await api["kayit:guncelle"]("firma", id, { kisa_kod: "BENIM" });
    expect((await sql("SELECT kisa_kod FROM firma WHERE id=$1", [id]))[0].kisa_kod).toBe("BENIM");
  });

  it("açık form: formun yüklendiği sürüm açıkça verilirse yenileme onu ilerletip başkasını ezemez", async () => {
    const id = await api["kayit:ekle"]("firma", { kod: "WE", unvan: "Örnek Firma Web E A.Ş." });
    const acilis = (await api["kayit:getir"]("firma", id)).surum; // form bu sürümle açıldı
    await sql("UPDATE firma SET kisa_kod='BASKASI', surum=surum+1 WHERE id=$1", [id]);
    await api["kayit:liste"]("firma", {}); // arka plan yenilemesi önbelleği ilerletti
    await expect(api["kayit:guncelle"]("firma", id, { kisa_kod: "ESKI-FORM", surum: acilis })).rejects.toMatchObject({ durum: 409 });
    expect((await sql("SELECT kisa_kod FROM firma WHERE id=$1", [id]))[0].kisa_kod).toBe("BASKASI");
  });

  it("aylık bordro hücreleri: aynı satıra art arda yazma (satır sürümü), yeniden okuma, başkası araya girerse 409", async () => {
    const d = await api["bordro:getir"](firmaId, 2026, 11);
    const s = d.satirlar.find((x: any) => x.personelId === p1);
    expect(s.kayitSurum).toBeNull(); // henüz hiç yazılmamış satır
    const kayit = () => ({ personelId: p1, istihdamId: null, puantaj: { ...structuredClone(s.puantaj), odemeler: { "PRİM": 100000 } } });
    const s1 = (await api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()]))[0];
    const s2 = (await api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()]))[0];
    const s3 = (await api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()]))[0];
    expect([s1.kayitSurum, s2.kayitSurum, s3.kayitSurum]).toEqual([1, 2, 3]);
    await api["bordro:getir"](firmaId, 2026, 11); // yeniden okuma
    await api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()]);
    // başkası araya girdi
    await sql("UPDATE bordro_satiri SET surum=surum+1 WHERE personel_id=$1", [p1]);
    await expect(api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()])).rejects.toMatchObject({ durum: 409 });
    // yeniden yükleyip tekrar denenince yazılır
    await api["bordro:getir"](firmaId, 2026, 11);
    expect((await api["bordro:puantajKaydet"](firmaId, 2026, 11, [kayit()]))[0].kayitSurum).toBe(6); // 4. yazma + başkasının yazması (5) + bizim yeniden yüklenmiş yazmamız
  });
  it("AYRILIŞ UZLAŞTIRMA: dönem kilidi ELDE YOKKEN istemci kilidi kendisi alır (Onayla / Geri al / Açığı kapat çalışır)", async () => {
    const depo = (await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim) VALUES ($1,'DP','Örnek Depo','DEPO') RETURNING id", [firmaId]))[0].id;
    const pid = (await sql(
      `INSERT INTO personel (firma_id, sube_id, lokasyon_id, ad, soyad, tc_kimlik_no, ise_giris, isten_cikis, ucret_kurus) VALUES ($1,$2,$3,'Personel B','Örnek','10000000278','2025-01-05','2026-10-01',3303000) RETURNING id`,
      [firmaId, subeId, depo]))[0].id;
    await sql("INSERT INTO cikis_kaydi (personel_id, cikis_tarihi, cikis_kodu, kidem_baslangic, giydirilmis_brut_kurus) VALUES ($1,'2026-10-01','03','2025-01-05',3303000)", [pid]);
    await sql("DELETE FROM donem_kilidi");                                   // kilit elde değil
    await api["yemek:ayrilisKaydet"](firmaId, 2026, 10, pid, 0);
    await sql("DELETE FROM donem_kilidi");
    const o = await api["yemek:ayrilisOnayla"](firmaId, 2026, 10, pid);      // 423 → istemci kilidi alır → yineler
    expect(o.kesintiKurus + o.acikKurus).toBe(967_742);
    expect(o.acikKurus).toBeGreaterThan(0);                                   // 1 günlük net 10.000 ₺'yi karşılamaz
    await sql("DELETE FROM donem_kilidi");
    await api["yemek:ayrilisAcikKapat"](firmaId, 2026, 10, pid, true, "ödendi");
    await sql("DELETE FROM donem_kilidi");
    expect((await api["yemek:ayrilisGeriAl"](firmaId, 2026, 10, pid)).uyari).toBeNull();
    expect((await api["yemek:ayrilis"](firmaId, 2026, 10)).find((x: any) => x.personelId === pid).durum).toBe("ONERI");
  });

  it("yıllık izin ödemesi: tarihsiz eklenir, listede ve bakiyede görünür, izne çevrilebilir; yanlış girişler reddedilir", async () => {
    const satir = async (id: number) => (await sql("SELECT kullanim, to_char(baslangic,'YYYY-MM-DD') b, to_char(isbasi,'YYYY-MM-DD') i, odeme_donemi d, gun::int g FROM personel_izni WHERE id=$1", [id]))[0];
    const odeme = { personel_id: p1, tur: "YILLIK", kullanim: "ÖDEME", odeme_donemi: "2026-05", baslangic: null, bitis: null, isbasi: null, gun: 6, aciklama: null };
    const id = await api["kayit:ekle"]("izin", odeme);
    expect((await api["izin:liste"](firmaId, 2026)).find((x: any) => x.id === id)).toMatchObject({ kullanim: "ÖDEME", odeme_donemi: "2026-05", baslangic: null, gun: 6 });
    expect((await api["izin:liste"](firmaId, 2025)).some((x: any) => x.id === id)).toBe(false);
    expect((await api["izin:yillik"](firmaId, "2026-12-31", p1))[0]).toMatchObject({ kullanilan: 6, odenen: 6 });
    expect((await api["izin:yillik"](firmaId, "2026-04-30", p1))[0].kullanilan).toBe(0);
    const rapor = await api["rapor:getir"](firmaId, { tur: "izin", bas: "2026-05-01", son: "2026-05-31" });
    expect(rapor.satirlar).toHaveLength(1);
    expect(rapor.satirlar[0]).toMatchObject({ kullanim: "Ödeme", odeme_donemi: "2026-05" });
    await api["kayit:guncelle"]("izin", id, { kullanim: "İZİN", baslangic: "2026-05-04", bitis: "2026-05-09", odeme_donemi: null });
    expect(await satir(id)).toEqual({ kullanim: "İZİN", b: "2026-05-04", i: "2026-05-11", d: null, g: 6 }); // Cumartesi biter, Pazartesi işbaşı
    await api["kayit:guncelle"]("izin", id, { bitis: "2026-05-11" });
    expect((await satir(id)).i).toBe("2026-05-12");
    await expect(api["kayit:guncelle"]("izin", id, { isbasi: "2026-05-01" })).rejects.toThrow(/İşbaşı/);
    await api["kayit:guncelle"]("izin", id, { kullanim: "ÖDEME", odeme_donemi: "2026-06" });
    expect(await satir(id)).toEqual({ kullanim: "ÖDEME", b: null, i: null, d: "2026-06", g: 6 });
    await expect(api["kayit:ekle"]("izin", { ...odeme, tur: "RAPOR" })).rejects.toThrow(/yıllık/);
    await expect(api["kayit:ekle"]("izin", { ...odeme, odeme_donemi: null })).rejects.toThrow(/Ödeme ayı/);
    await api["kayit:sil"]("izin", id);
  });

  it("tüm firmalar aktarımı: eksik kilitler birden çok firmanınsa istemci hepsini alıp çağrıyı yineler", async () => {
    const f2 = (await sql("INSERT INTO firma (kod, unvan) VALUES ('WKLT','Örnek Firma Kilit A.Ş.') RETURNING id"))[0].id;
    await sql("DELETE FROM donem_kilidi");
    const kilitler = [{ firmaId, yil: 2026, ay: 1 }, { firmaId, yil: 2026, ay: 2 }, { firmaId: f2, yil: 2026, ay: 1 }];
    const onceki = globalThis.fetch;
    let cagri = 0;
    (globalThis as any).fetch = (u: any, o: any) => {
      if (!String(u).includes("ice%3Auygula")) return onceki(u, o);
      const json = (durum: number, j: unknown) => Promise.resolve(new Response(JSON.stringify(j), { status: durum, headers: { "content-type": "application/json" } }));
      return ++cagri === 1
        ? json(423, { hata: "donem-kilidi-yok", mesaj: "Önce kilit", firmaId: null, aylar: ["01.2026 (WA)", "02.2026 (WA)", "01.2026 (WKLT)"], kilitler })
        : json(200, { sonuc: { eklenen: 3, guncellenen: 0, atlanan: 0 } });
    };
    try { expect((await api["ice:uygula"](null, "x", { tur: "izin" }, [1])).eklenen).toBe(3); } finally { (globalThis as any).fetch = onceki; }
    expect(cagri).toBe(2);
    const alinan = await sql("SELECT firma_id, yil, ay FROM donem_kilidi WHERE bitis > now() ORDER BY firma_id, ay");
    expect(alinan.map((x) => ({ firmaId: Number(x.firma_id), yil: x.yil, ay: x.ay }))).toEqual(kilitler);
  });

  it("423 yanıtındaki aylar HER kanalda \"AA.YYYY\" biçiminde ve firmaId ile gelir", async () => {
    const cagir = async (kanal: string, ...a: unknown[]) => {
      await sql("DELETE FROM donem_kilidi");
      const r = await eskiFetch(`${taban}/api/rpc/${kanal}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${belirtec}` }, body: JSON.stringify({ a }) });
      return { durum: r.status, json: await r.json() };
    };
    const kontrol = (r: { durum: number; json: any }, kanal: string) => {
      expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(423);
      expect(r.json.hata).toBe("donem-kilidi-yok");
      expect(r.json.firmaId, kanal).toBe(firmaId);
      expect(r.json.aylar, kanal).toEqual(expect.arrayContaining([expect.stringMatching(/^(0[1-9]|1[0-2])\.\d{4}$/)]));
    };
    const pg = (await api["bordro:getir"](firmaId, 2026, 11)).satirlar[0];
    kontrol(await cagir("bordro:puantajKaydet", firmaId, 2026, 11, [{ personelId: p1, istihdamId: null, puantaj: pg.puantaj }]), "bordro:puantajKaydet");
    kontrol(await cagir("mesai:onayla", firmaId, 2026, 10, [p1]), "mesai:onayla");
    kontrol(await cagir("yemek:ayrilisOnayla", firmaId, 2026, 10, p1), "yemek:ayrilisOnayla");
    kontrol(await cagir("yemek:ayrilisGeriAl", firmaId, 2026, 10, p1), "yemek:ayrilisGeriAl");
  });
});
