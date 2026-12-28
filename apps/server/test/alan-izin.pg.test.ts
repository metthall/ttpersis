import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KATALOG, katalogEsitle } from "../src/yetki/katalog.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const ALANLAR = ["alan.saglik", "alan.iletisim", "alan.notlar", "alan.dogum", "alan.aile", "alan.bes", "alan.icra"];

describe.skipIf(!process.env.TT_PG_PASSWORD)("Alan düzeyi yetki (görme / değiştirme) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_alan_${Date.now().toString(36)}`;
  let fA = 0, pA = 0;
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
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<{ belirtec: string; id: number }> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return { belirtec: (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec, id: o.json.id };
  }
  async function rolVeKullanici(kod: string, izinler: Record<string, "ver" | "yasakla">) {
    const g = await http("POST", "/api/izin-gruplari", admin, { ad: `Grup ${kod}`, izinler });
    expect(g.durum, JSON.stringify(g.json)).toBe(201);
    expect((await http("POST", "/api/roller", admin, { kod, ad: `Rol ${kod}`, gruplar: [g.json.id] })).durum).toBe(201);
    return { g: g.json.id as number, ...(await kullanici(`alan.${kod.toLowerCase()}`, kod, [fA])) };
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    pA = (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, telefon, eposta, adres, engelli_derece, notlar,
        dogum_tarihi, dogum_yeri, baba_adi, ana_adi, evli, cocuk_sayisi, bes_uygula, bes_orani)
      VALUES ($1,$2,'Personel A','X','2025-01-05',3303000,'10000000146','0500 000 00 00','a@ornek.test','Örnek Mah. 1',1,'Örnek not',
        '1990-01-01','Örnek Şehir','Baba A','Ana A',TRUE,2,TRUE,'0.03') RETURNING id`, [fA, sube]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("katalogda her alan için görme + değiştirme çifti var", () => {
    for (const a of ALANLAR) {
      expect(KATALOG.some((m) => m.kod === a), a).toBe(true);
      expect(KATALOG.some((m) => m.kod === `${a}.degistir`), `${a}.degistir`).toBe(true);
    }
  });

  it("MEVCUT ROLLERİN ETKİN YETKİSİ AYNI: personel.oku verenler tüm kişisel alanları görür, personel.yaz verenler değiştirir; icra bordro izniyle", async () => {
    const roller = (await sql(`SELECT r.kod AS rol, array_agg(DISTINCT gi.izin_kod) FILTER (WHERE gi.durum = 'ver') AS ver
      FROM rol r JOIN rol_grup rg ON rg.rol_kod = r.kod JOIN izin_grubu_izin gi ON gi.grup_id = rg.grup_id WHERE r.kod NOT LIKE 'HAZIR\\_%' GROUP BY r.kod`));
    expect(roller.length).toBeGreaterThanOrEqual(5);
    for (const r of roller) {
      const v = new Set<string>(r.ver ?? []);
      for (const a of ["alan.saglik", "alan.iletisim", "alan.notlar", "alan.dogum", "alan.aile", "alan.bes"]) {
        expect(v.has(a), `${r.rol} ${a}`).toBe(v.has("personel.oku"));
        if (v.has("personel.oku")) expect(v.has(`${a}.degistir`), `${r.rol} ${a}.degistir`).toBe(v.has("personel.yaz"));
      }
      expect(v.has("alan.icra"), `${r.rol} alan.icra`).toBe(v.has("bordro.oku"));
      if (v.has("bordro.oku")) expect(v.has("alan.icra.degistir"), `${r.rol} alan.icra.degistir`).toBe(v.has("bordro.yaz"));
    }
  });

  it("İNDİR / ONAYLA / GERİ AL ayrı izinler; eski yetkisi olan her grup yenisini de alır (etkin yetki aynı)", async () => {
    const eslesme: Array<[string, string]> = [["mesai.geriAl", "mesai.onayla"], ["puantaj.kirpmaOnayla", "puantaj.yaz"], ["eksikgun.onayla", "puantaj.yaz"],
      ["eksikgun.geriAl", "puantaj.yaz"], ["rapor.indir", "rapor.oku"], ["muhasebe.indir", "muhasebe.oku"]];
    // Hazır roller (G_HAZIR_*) bilinçli olarak kısıtlı kümelerdir (ima zincirine uymaz); bu denetim geçişten gelen eski gruplar içindir.
    const gruplar = await sql("SELECT id, kod FROM izin_grubu WHERE kod NOT LIKE 'G_HAZIR\\_%'");
    expect(gruplar.length).toBeGreaterThan(3);
    for (const [yeni, eski] of eslesme) {
      expect(KATALOG.some((m) => m.kod === yeni && m.ima === eski), yeni).toBe(true);
      for (const g of gruplar) {
        const d = async (k: string) => (await sql("SELECT durum FROM izin_grubu_izin WHERE grup_id=$1 AND izin_kod=$2", [g.id, k]))[0]?.durum;
        const eskiDurum = await d(eski);
        if (eskiDurum === "ver") expect(await d(yeni), `${g.kod} ${yeni}`).toBe("ver");
        if (eskiDurum === undefined || eskiDurum === "yasakla") expect(await d(yeni), `${g.kod} ${yeni} (eski yok)`).not.toBe("ver");
      }
    }
  });

  it("GEÇİŞ: eski kurulum (sağlık/iletişim/notlar satırları eksik) bir kez doldurulur; yasak satırına dokunulmaz; ikinci çalıştırma yeniden vermez", async () => {
    const muh = (await sql("SELECT id FROM izin_grubu WHERE kod = 'G_MUHASEBE'"))[0].id;
    const ik = (await sql("SELECT id FROM izin_grubu WHERE kod = 'G_IK'"))?.[0]?.id ?? (await sql("SELECT grup_id AS id FROM izin_grubu_izin WHERE izin_kod = 'personel.yaz' AND durum = 'ver' LIMIT 1"))[0].id;
    // Eski durum: saglik/iletisim/notlar ve değiştirme satırları yok; birinde açık yasak var; işaret yok
    await sql("DELETE FROM izin_grubu_izin WHERE izin_kod IN ('alan.saglik','alan.saglik.degistir','alan.iletisim','alan.notlar','alan.iletisim.degistir','alan.notlar.degistir')");
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'alan.saglik','yasakla')", [muh]);
    await sql("DELETE FROM ayar WHERE anahtar = 'katalog_geri_doldur_alanlar_v1'");
    await katalogEsitle(havuz);
    const ver = async (g: number, k: string) => (await sql("SELECT durum FROM izin_grubu_izin WHERE grup_id=$1 AND izin_kod=$2", [g, k]))[0]?.durum;
    expect(await ver(muh, "alan.saglik")).toBe("yasakla");           // yasağa dokunulmadı
    expect(await ver(ik, "alan.saglik")).toBe("ver");                 // personel.oku veren grup doldu
    expect(await ver(ik, "alan.iletisim")).toBe("ver");
    // Yönetici açıkça kaldırırsa işaret yüzünden geri gelmez
    await sql("DELETE FROM izin_grubu_izin WHERE grup_id=$1 AND izin_kod='alan.notlar'", [ik]);
    await katalogEsitle(havuz);
    expect(await ver(ik, "alan.notlar")).toBeUndefined();
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'alan.notlar','ver') ON CONFLICT DO NOTHING", [ik]);
  });

  it("GÖRME YOK → alan yanıtta yok; DEĞİŞTİRME YOK → salt okunur; ikisi de varsa yazılır", async () => {
    // Görme: notlar, doğum, aile, bes (değiştirme yok); sağlık ve iletişim HİÇ yok
    const u = await rolVeKullanici("ALAN1", {
      "firma.oku": "ver", "personel.oku": "ver", "personel.yaz": "ver", "personel.guncelle": "ver",
      "alan.notlar": "ver", "alan.dogum": "ver", "alan.aile": "ver", "alan.bes": "ver",
    });
    const k = (await rpc(u.belirtec, "kayit:getir", "personel", pA)).json.sonuc;
    expect(k.ad).toBe("Personel A");
    for (const a of ["engelli_derece", "telefon", "eposta", "adres"]) expect(a in k, `${a} yanıtta olmamalı`).toBe(false);
    expect(k.notlar).toBe("Örnek not"); expect(k.dogum_yeri).toBe("Örnek Şehir"); expect(k.evli).toBe(1); expect(k.cocuk_sayisi).toBe(2); expect(k.bes_orani).toBeDefined();
    const liste = (await rpc(u.belirtec, "kayit:liste", "personel")).json.sonuc;
    for (const a of ["engelli_derece", "telefon", "eposta", "adres"]) expect(a in liste[0], `liste: ${a}`).toBe(false);
    // Görme yoksa yazma da reddedilir; görme var ama değiştirme yoksa da reddedilir
    expect((await rpc(u.belirtec, "kayit:guncelle", "personel", pA, { surum: 1, telefon: "0" })).json.hata).toBe("alan-izni-yok");
    expect((await rpc(u.belirtec, "kayit:guncelle", "personel", pA, { surum: 1, notlar: "yeni" })).json.hata).toBe("alan-izni-yok");
    expect((await rpc(u.belirtec, "kayit:guncelle", "personel", pA, { surum: 1, dogum_yeri: "X" })).json.hata).toBe("alan-izni-yok");
    // Hassas olmayan alan yazılır
    expect((await rpc(u.belirtec, "kayit:guncelle", "personel", pA, { surum: 1, ad: "Personel A2" })).durum).toBe(200);
    // Değiştirme izni eklenince notlar yazılır
    expect((await http("PUT", `/api/izin-gruplari/${u.g}`, admin, { izinler: {
      "firma.oku": "ver", "personel.oku": "ver", "personel.yaz": "ver", "personel.guncelle": "ver",
      "alan.notlar": "ver", "alan.notlar.degistir": "ver", "alan.dogum": "ver", "alan.aile": "ver", "alan.bes": "ver",
    } })).durum).toBe(200);
    const s = (await rpc(u.belirtec, "kayit:getir", "personel", pA)).json.sonuc.surum;
    expect((await rpc(u.belirtec, "kayit:guncelle", "personel", pA, { surum: s, notlar: "yeni not" })).durum).toBe(200);
    expect((await sql("SELECT notlar FROM personel WHERE id=$1", [pA]))[0].notlar).toBe("yeni not");
    // Yasak kazanır
    expect((await http("PUT", `/api/izin-gruplari/${u.g}`, admin, { izinler: {
      "firma.oku": "ver", "personel.oku": "ver", "alan.dogum": "yasakla",
    } })).durum).toBe(200);
    expect("dogum_yeri" in (await rpc(u.belirtec, "kayit:getir", "personel", pA)).json.sonuc).toBe(false);
  });

  it("KİŞİ KARTI ve İCRA dosyası alanları da aynı kuralla gizlenir", async () => {
    const kid = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad, telefon, eposta, notlar, dogum_tarihi, kan_grubu) VALUES ('10000000278','Personel B','X','0500','b@ornek.test','Örnek','1991-02-02','A Rh+') RETURNING id"))[0].id;
    await sql("UPDATE personel SET kisi_id = $1 WHERE id = $2", [kid, pA]);
    await sql("INSERT INTO icra_dosyasi (personel_id, tur, baslangic, alacakli, dosya_no, icra_dairesi, toplam_borc_kurus) VALUES ($1,'HACİZ','2026-01','Örnek Alacaklı','2026/1','Örnek Daire',100000)", [pA]);
    const u = await rolVeKullanici("ALAN2", { "firma.oku": "ver", "personel.oku": "ver", "kisi.oku": "ver", "bordro.oku": "ver", "alan.ucret": "ver" });
    const d = (await rpc(u.belirtec, "kayit:liste", "icra_dosyasi")).json.sonuc[0];
    expect(d.tur).toBe("HACİZ"); expect(d.toplam_borc_kurus).toBe(100000);
    for (const a of ["alacakli", "dosya_no", "icra_dairesi"]) expect(a in d, `icra ${a}`).toBe(false);
    {
      const kisi = (await rpc(u.belirtec, "kayit:getir", "kisi", kid)).json.sonuc;
      for (const a of ["telefon", "eposta", "kan_grubu", "dogum_tarihi", "notlar"]) expect(a in kisi, `kişi ${a}`).toBe(false);
    }
    // Yönetici hepsini görür
    const a = (await rpc(admin, "kayit:liste", "icra_dosyasi")).json.sonuc[0];
    expect(a.alacakli).toBe("Örnek Alacaklı");
  });
});
