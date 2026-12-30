import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Puantajdan izin önerileri ve form numarası — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const sema = `t_pizn_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, aktarim = 0, sube = 0;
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


  /** Uydurma kişi: kart + PDKS kişisi */
  async function kisi(sicil: string, eslesmis = true): Promise<{ kisiId: number; personelId: number }> {
    const personelId = Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, sicil_no) VALUES ($1,$2,'Personel',$3,'2025-01-05',3303000,$3) RETURNING id", [fA, sube, sicil]))[0].id);
    const kisiId = Number((await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES ($1,$2,$3,$4) RETURNING id", [fA, sicil, `Personel ${sicil}`, eslesmis ? personelId : null]))[0].id);
    return { kisiId, personelId };
  }
  /** ay "2026-11", günler: ç çalışma, . yok, diğerleri kod */
  async function gunler(kisiId: number, ay: string, dizi: string, ilk = 1): Promise<void> {
    for (const [i, x] of dizi.split(" ").entries()) {
      if (x === ".") continue;
      await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, kod, aktarim_id) VALUES ($1,$2::date,$3,$4,$5,$6)", [kisiId, `${ay}-${String(ilk + i).padStart(2, "0")}`, x === "ç" ? "09:00" : null, x === "ç" ? "18:00" : null, x === "ç" ? null : x, aktarim]);
    }
  }
  const oneriler = async (kisiId?: number, firma: number | null = fA) => ((await rpc(admin, "puantaj:izinOnerileri", firma)).json.sonuc as any[]).filter((o) => !kisiId || o.kisiId === kisiId);
  const sec = (o: any) => ({ kisiId: o.kisiId, tur: o.tur, baslangic: o.baslangic, bitis: o.bitis });
  const kilitAl = async (yil: number, ay: number) => { expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil, ay })).durum).toBe(200); };

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id);
    fB = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id);
    sube = Number((await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id);
    aktarim = Number((await sql("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'uydurma.xlsx','x','AYLIK','t','2026-10-01','2026-12-31',2,0,0) RETURNING id", [fA]))[0].id);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pizn.goruntule", "GORUNTULEYICI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("dönemleri, işbaşını ve gün sayısını bulur; onaylanınca izin kaydı olur, listeden düşer ve prim gününü etkilemez", async () => {
    const p = await kisi("8001");
    await gunler(p.kisiId, "2026-11", "ç Yİ Yİ ç Yİ ç ç Aİ Aİ Hİ ç");   // 2–5 tek izin, 8–9 alacak
    const l = await oneriler(p.kisiId);
    expect(l).toHaveLength(2);
    expect(l.find((o) => o.tur === "YILLIK")).toMatchObject({ baslangic: "2026-11-02", bitis: "2026-11-05", gun: 3, isbasi: "2026-11-06", durum: "YENİ", arada: "04.11.2026 çalışma" });
    expect(l.find((o) => o.tur === "ALACAK")).toMatchObject({ baslangic: "2026-11-08", bitis: "2026-11-09", gun: 2, isbasi: "2026-11-11", durum: "YENİ" });
    const kilitsiz = await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY");
    expect(kilitsiz.durum).toBe(423);
    expect(JSON.stringify(kilitsiz.json)).toContain(`"kilitler":[{"firmaId":${fA},"yil":2026,"ay":11}]`);
    await kilitAl(2026, 11);
    const r = await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY");
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.sonuc).toEqual({ islenen: 2, atlanan: [] });
    expect(await oneriler(p.kisiId)).toEqual([]);
    const kayit = await sql("SELECT tur, gun::float8 AS gun, to_char(isbasi,'YYYY-MM-DD') AS isbasi, puantajdan, form_no FROM personel_izni WHERE personel_id=$1 ORDER BY baslangic", [p.personelId]);
    expect(kayit).toEqual([
      { tur: "YILLIK", gun: 3, isbasi: "2026-11-06", puantajdan: true, form_no: "FRM-YI-8001-00001" }, { tur: "ALACAK", gun: 2, isbasi: "2026-11-11", puantajdan: true, form_no: "FRM-AI-8001-00002" }]);
    const y = (await rpc(admin, "izin:yillik", fA, "2026-12-31")).json.sonuc.find((x: any) => Number(x.personel_id ?? x.personelId ?? x.id) === p.personelId);
    expect(y.kullanilan).toBe(3);   // alacak izin yıllık bakiyeden düşmez
    const b = (await rpc(admin, "bordro:getir", fA, 2026, 11)).json.sonuc.satirlar.find((x: any) => x.personelId === p.personelId);
    expect(b.puantaj.primGunu).toBe(30);
    expect((await sql("SELECT count(*)::int AS n FROM denetim_izi WHERE olay='PUANTAJDAN_IZIN'"))[0].n).toBe(2);
    // ikinci kez onay: aynı dönem yeniden yazılmaz
    expect((await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY")).json.sonuc).toMatchObject({ islenen: 0, atlanan: [{}, {}] });
  });

  it("ay sınırını aşan izin tek dönemdir; sonradan gelen devam günleri ayrı önerilir; işbaşı yoksa boş gelir", async () => {
    const p = await kisi("8002");
    await gunler(p.kisiId, "2026-10", "Yİ Yİ", 30);
    let o = await oneriler(p.kisiId);
    expect(o).toMatchObject([{ baslangic: "2026-10-30", bitis: "2026-10-31", isbasi: null, durum: "YENİ" }]);
    await gunler(p.kisiId, "2026-11", "Hİ Yİ ç");
    o = await oneriler(p.kisiId);
    expect(o).toMatchObject([{ baslangic: "2026-10-30", bitis: "2026-11-02", gun: 3, isbasi: "2026-11-03" }]);
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'YILLIK','2026-10-30','2026-10-31',2)", [p.personelId]);
    expect(await oneriler(p.kisiId)).toMatchObject([{ baslangic: "2026-11-02", bitis: "2026-11-02", gun: 1 }]);
  });

  it("tek günlük başka izin dönemin içinde kalır ve iki kayıt birlikte durur; elle girilen kayıtta çakışma kuralı sürer", async () => {
    const p = await kisi("8003");
    await gunler(p.kisiId, "2026-11", "Yİ Aİ Yİ ç");
    const l = await oneriler(p.kisiId);
    expect(l.map((o) => [o.tur, o.baslangic, o.bitis, o.gun])).toEqual(expect.arrayContaining([["YILLIK", "2026-11-01", "2026-11-03", 2], ["ALACAK", "2026-11-02", "2026-11-02", 1]]));
    expect((await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY")).json.sonuc).toEqual({ islenen: 2, atlanan: [] });
    const r = await rpc(admin, "kayit:ekle", "personel_izni", { personel_id: p.personelId, tur: "MAZERET", baslangic: "2026-11-01", bitis: "2026-11-02", gun: 2 });
    expect(r.json.hata).toBe("izin-cakismasi");
  });

  it("çakışan, kartsız ve kilitli aydaki dönem nedeniyle görünür ama yazılmaz; düzeltilen gün hesaba katılır", async () => {
    const c = await kisi("8004"), e = await kisi("8005", false), d = await kisi("8006");
    await gunler(c.kisiId, "2026-11", "Yİ Yİ ç");
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'RAPOR','2026-11-02','2026-11-04',3)", [c.personelId]);
    await gunler(e.kisiId, "2026-11", "Yİ ç");
    await gunler(d.kisiId, "2026-11", "Yİ Yİ ç");
    expect((await oneriler(c.kisiId))[0]).toMatchObject({ durum: "ÇAKIŞMA", neden: "Bu günlerde rapor kayıtlı (02.11.2026 – 04.11.2026)" });
    expect((await oneriler(e.kisiId))[0].durum).toBe("EŞLEŞMEMİŞ");
    await rpc(admin, "puantaj:duzelt", fA, { kisiId: d.kisiId, tarih: "2026-11-02", giris: "09:00", cikis: "18:00", kaynak: "E-POSTA", aciklama: "Çalışmış" });
    expect(await oneriler(d.kisiId)).toMatchObject([{ baslangic: "2026-11-01", bitis: "2026-11-01", isbasi: "2026-11-02" }]);
    const l = [...await oneriler(c.kisiId), ...await oneriler(e.kisiId)];
    const r = (await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY")).json.sonuc;
    expect(r.islenen).toBe(0); expect(r.atlanan).toHaveLength(2);
    await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) VALUES ($1,2026,11,'KİLİTLİ') ON CONFLICT DO NOTHING", [sube]);
    await sql("UPDATE bordro_donemi SET durum='KİLİTLİ' WHERE sube_id=$1 AND yil=2026 AND ay=11", [sube]);
    expect((await oneriler(d.kisiId))[0]).toMatchObject({ durum: "KİLİTLİ", neden: "11.2026 bordrosu kilitli; önce kilidi açın" });
    await sql("DELETE FROM bordro_donemi WHERE sube_id=$1 AND yil=2026 AND ay=11", [sube]);
  });

  it("R, Üİ, DZ: çalışma ve tatil böler, onaylanınca prim gününden düşer; Dİ, Cİ ücretlidir ve yasal süreyi aşınca uyarır; SGK raporu varsa oradan aktarılır", async () => {
    const p = await kisi("8010"), c = await kisi("8011"), r = await kisi("8012");
    await gunler(p.kisiId, "2026-11", "Üİ Hİ Üİ ç Üİ DZ R R ç");
    const l = await oneriler(p.kisiId);
    expect(l.map((o) => [o.tur, o.baslangic, o.bitis, o.gun]).sort((a, b) => a[1].localeCompare(b[1]))).toEqual([
      ["ÜCRETSİZ", "2026-11-01", "2026-11-01", 1], ["ÜCRETSİZ", "2026-11-03", "2026-11-03", 1], ["ÜCRETSİZ", "2026-11-05", "2026-11-05", 1], ["DEVAMSIZLIK", "2026-11-06", "2026-11-06", 1], ["RAPOR", "2026-11-07", "2026-11-08", 2]]);
    await kilitAl(2026, 11);
    expect((await rpc(admin, "puantaj:izinKarar", l.map(sec), "ONAY")).json.sonuc).toEqual({ islenen: 5, atlanan: [] });
    await gunler(c.kisiId, "2026-11", "Cİ Cİ Hİ Cİ Cİ ç Dİ Dİ ç Eİ Eİ Eİ Eİ ç");
    const m = await oneriler(c.kisiId);
    expect(m.find((o) => o.kod === "Cİ")).toMatchObject({ tur: "MAZERET", gun: 4, bitis: "2026-11-05", uyari: "Yasal süre 3 gün, puantajda 4 gün yazıyor" });
    expect(m.find((o) => o.kod === "Eİ")).toMatchObject({ tur: "MAZERET", gun: 4, uyari: "Yasal süre 3 gün, puantajda 4 gün yazıyor" });
    expect(m.find((o) => o.kod === "Dİ")).toMatchObject({ gun: 2, uyari: null });
    expect((await rpc(admin, "puantaj:izinKarar", [sec(m.find((o) => o.kod === "Cİ"))], "RET")).json.sonuc.islenen).toBe(1);
    expect((await rpc(admin, "puantaj:izinKarar", [sec(m.find((o) => o.kod === "Dİ"))], "ONAY")).json.sonuc.islenen).toBe(1);
    const satirlar = (await rpc(admin, "bordro:getir", fA, 2026, 11)).json.sonuc.satirlar;
    const gun = (id: number) => satirlar.find((x: any) => x.personelId === id).puantaj.primGunu;
    expect([gun(p.personelId), gun(c.personelId)]).toEqual([24, 30]);   // 6 kodlu gün düşer, Hİ düşmez
    await gunler(r.kisiId, "2026-11", "R R ç");
    await sql("UPDATE personel SET tc_kimlik_no='10000000146' WHERE id=$1", [r.personelId]);
    await sql("INSERT INTO sgk_rapor (dosya_ad, okuma, tc_kimlik_no, takip_no, ayakta_baslama, ayakta_bitis) VALUES ('uydurma.pdf','METIN','10000000146','T1','2026-11-01','2026-11-03')");
    expect((await oneriler(r.kisiId))[0]).toMatchObject({ durum: "ÇAKIŞMA", neden: "Bu günler için SGK raporu var; SGK Raporlu Günler ekranından aktarın" });
  });

  it("yok sayılan listeden ayrılır, geri alınır; dönem değişirse yeniden sorulur", async () => {
    const p = await kisi("8007");
    await gunler(p.kisiId, "2026-11", "Yİ ç");
    const o = (await oneriler(p.kisiId))[0];
    expect((await rpc(admin, "puantaj:izinKarar", [sec(o)], "RET")).json.sonuc.islenen).toBe(1);
    expect((await oneriler(p.kisiId))[0].durum).toBe("YOK SAYILDI");
    expect((await rpc(admin, "puantaj:izinKarar", [sec(o)], null)).json.sonuc.islenen).toBe(1);
    expect((await oneriler(p.kisiId))[0].durum).toBe("YENİ");
    await rpc(admin, "puantaj:izinKarar", [sec(o)], "RET");
    await rpc(admin, "puantaj:duzelt", fA, { kisiId: p.kisiId, tarih: "2026-11-02", kod: "Yİ", kaynak: "E-POSTA", aciklama: "İzinli" });
    expect(await oneriler(p.kisiId)).toMatchObject([{ bitis: "2026-11-02", durum: "YENİ" }]);
  });

  it("YETKİ ve FİRMA: görüntüleyici karar veremez, başka firmanın önerisini göremez", async () => {
    const hepsi = await oneriler(undefined, null);
    expect(hepsi.length).toBeGreaterThan(0);
    expect((await rpc(goruntuleyici, "puantaj:izinOnerileri", fA)).json.hata).toBe("firma-izni-yok");
    const g = await rpc(goruntuleyici, "puantaj:izinOnerileri", null);
    if (g.durum === 200) expect(g.json.sonuc).toEqual([]);
    expect((await rpc(goruntuleyici, "puantaj:izinKarar", [sec(hepsi[0])], "ONAY")).durum).toBe(403);
  });

  it("FORM NO: elle eklenen kayda da verilir, silinen numara yeniden kullanılmaz, Türkçe harf içermez, dışarıdan yazılamaz", async () => {
    const p = await kisi("Şğ-İı9");
    const ekle = async (tur: string, gun: string, ek: object = {}) => rpc(admin, "kayit:ekle", "personel_izni", { personel_id: p.personelId, tur, baslangic: gun, bitis: gun, gun: 1, ...ek });
    const son = Number((await sql("SELECT son FROM form_sayaci WHERE ad='IZIN'"))[0].son);
    const no = (n: number) => String(son + n).padStart(5, "0");
    const a = await ekle("YILLIK", "2026-11-16");
    expect(a.durum, JSON.stringify(a.json)).toBe(200);
    const satir = async (g: string) => (await sql("SELECT id, form_no FROM personel_izni WHERE personel_id=$1 AND baslangic=$2::date", [p.personelId, g]))[0];
    const ilk = await satir("2026-11-16");
    expect(ilk.form_no).toBe(`FRM-YI-SGII9-${no(1)}`);
    expect((await rpc(admin, "kayit:sil", "personel_izni", Number(ilk.id))).durum).toBe(200);
    await ekle("YILLIK", "2026-11-17");
    expect((await satir("2026-11-17")).form_no).toBe(`FRM-YI-SGII9-${no(2)}`);
    await ekle("RAPOR", "2026-11-18");
    expect((await satir("2026-11-18")).form_no).toBeNull();
    expect((await ekle("YILLIK", "2026-11-19", { form_no: "X" })).json.hata).toBe("gecersiz-alan");
    expect((await ekle("YILLIK", "2026-11-19", { puantajdan: true })).json.hata).toBe("gecersiz-alan");
    await sql("UPDATE personel_izni SET tur='ALACAK' WHERE personel_id=$1 AND baslangic='2026-11-17'", [p.personelId]);
    expect((await satir("2026-11-17")).form_no).toBe(`FRM-AI-SGII9-${no(2)}`);   // sıra kalır, ön ek türü izler
    const liste = (await rpc(admin, "izin:liste", fA, 2026)).json.sonuc.find((x: any) => Number(x.personel_id) === p.personelId && x.tur === "ALACAK");
    expect(liste.form_no).toBe(`FRM-AI-SGII9-${no(2)}`);
  });
});
