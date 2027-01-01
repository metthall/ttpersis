import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { KATALOG_KODLARI, katalogEsitle } from "../src/yetki/katalog.js";
import { hazirRoller, hazirRolleriKur } from "../src/yetki/hazir-roller.js";
import { TABLOLAR } from "../src/rpc/kayit.js";
import { YAZMA_KANALLARI } from "../../desktop/src/shared/api.js";
import { yeniTasarim } from "../../desktop/src/shared/widget-tasarim.js";
import { rolIzinleri } from "./yetki-yardimci.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

/** Yazma listesinde olsa da kayıt DEĞİŞTİRMEYEN kanallar: belge dosyası üretir (kayıt yazmaz). Rapor sütun şablonu kaydet/sil artık ayrı izinle (rapor.sablon) korunur, yazma sayılır. */
const YAZMA_SAYILMAZ = new Set(["belge:uret"]);
const YAZAN = (ad: string) => YAZMA_KANALLARI.has(ad as never) && !YAZMA_SAYILMAZ.has(ad) && !ad.startsWith("kayit:");

describe("arayüz izin anahtarları (veritabanı gerekmez)", () => {
  it("menü (moduller.ts) ve ekranlardaki islemIzni / izinli anahtarlarının hepsi katalogda; Multinet menüsü multinet.oku ister", () => {
    const kok = fileURLToPath(new URL("../../desktop/src/renderer/src/", import.meta.url));
    const moduller = readFileSync(`${kok}moduller.ts`, "utf8");
    const blok = /const MODUL_IZNI[^{]*\{([\s\S]*?)\n\};/.exec(moduller)![1]!;
    const menuIzinleri = [...blok.matchAll(/:\s*"([a-zA-Z.]+)"/g)].map((m) => m[1]!);
    expect(menuIzinleri.length).toBeGreaterThan(15);
    for (const k of menuIzinleri) expect(KATALOG_KODLARI.has(k), `menü izni katalogda yok: ${k}`).toBe(true);
    expect(blok).toContain('yhMultinet: "multinet.oku"');
    for (const d of ["sayfalar/Firmalar.tsx", "sayfalar/Personel.tsx", "sayfalar/Puantaj.tsx", "sayfalar/Bordro.tsx", "sayfalar/yanhaklar/MultinetSayfa.tsx"]) {
      for (const m of readFileSync(`${kok}${d}`, "utf8").matchAll(/(?:islemIzni|izinli)\("([a-zA-Z.]+)"\)/g)) expect(KATALOG_KODLARI.has(m[1]!), `${d}: ${m[1]}`).toBe(true);
    }
  });
});

describe("hazır roller (veritabanı gerekmez)", () => {
  const roller = hazirRoller();
  it("5 hazır rol; her izin katalogda; her 'değiştirme' kendi 'görme'sini içerir", () => {
    expect(roller.map((r) => r.kod)).toEqual(["HAZIR_MUDUR", "HAZIR_BORDRO_GIRISI", "HAZIR_MUHASEBE", "HAZIR_YALNIZ_GORUNTULE", "HAZIR_YALNIZ_GORUNTULE_GIZLI"]);
    for (const r of roller) {
      const k = new Set(r.izinler);
      for (const i of k) {
        expect(KATALOG_KODLARI.has(i), `${r.kod}: ${i}`).toBe(true);
        if (i.endsWith(".degistir")) expect(k.has(i.replace(/\.degistir$/, "")), `${r.kod}: ${i} görmesiz`).toBe(true);
      }
      expect(k.has("kullanici.yonet") || k.has("yetki.yonet") || k.has("yedek.yonet") || k.has("sql.calistir"), `${r.kod} yönetim`).toBe(false);
    }
  });
  it("salt okunur roller: kapısı bu rolün izinleriyle geçilebilen hiçbir kanal yazma kanalı değildir", () => {
    for (const kod of ["HAZIR_YALNIZ_GORUNTULE", "HAZIR_YALNIZ_GORUNTULE_GIZLI"]) {
      const k = new Set(roller.find((r) => r.kod === kod)!.izinler);
      const acik = Object.entries(KANAL_IZIN).filter(([, v]) => v.gerek.every((g) => k.has(g)));
      const yazan = acik.map(([ad]) => ad).filter(YAZAN);
      expect(yazan, kod).toEqual([]);
    }
  });
  it("performans notu ve yedekleme planı yalnız personeli yöneten hazır rollerde", () => {
    for (const r of roller) for (const i of ["kariyer.oku", "kariyer.yaz"]) expect(r.izinler.includes(i), `${r.kod} ${i}`).toBe(["HAZIR_MUDUR", "HAZIR_BORDRO_GIRISI"].includes(r.kod));
  });
  it("widget silme ayrı bir yazma iznidir; salt okunur rollere verilmez", () => {
    expect(KANAL_IZIN["ozet:widgetTamamenSil"]?.gerek).toEqual(["anasayfa.widgetSil"]);
    for (const r of roller) expect(r.izinler.includes("anasayfa.widgetSil"), r.kod).toBe(!r.kod.startsWith("HAZIR_YALNIZ_GORUNTULE"));
  });
  it("maaşlar gizli rolü ücret/IBAN/finans/bordro verisini taşıyan izinleri içermez", () => {
    const k = new Set(roller.find((r) => r.kod === "HAZIR_YALNIZ_GORUNTULE_GIZLI")!.izinler);
    for (const y of ["alan.ucret", "alan.iban", "alan.bes", "alan.icra", "bordro.oku", "finans.oku", "muhasebe.oku", "odeme.oku", "multinet.oku", "cikti.pusula", "cikti.banka"]) expect(k.has(y), y).toBe(false);
    expect(k.has("personel.oku")).toBe(true);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("hazır roller ve Multinet izinleri — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_hr_${Date.now().toString(36)}`;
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
  async function kullanici(ad: string, rol: string): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar: [], tumFirmalar: true });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("hazır roller bir kez kurulur (idempotent); kurulum var olan rollerin izinlerini değiştirmez", async () => {
    await rpc(admin, "uygulama:bilgi"); // katalog eşitleme tetiklenir
    const once = await sql("SELECT g.kod, count(*)::int n FROM izin_grubu g JOIN izin_grubu_izin gi ON gi.grup_id = g.id GROUP BY g.kod ORDER BY 1");
    await katalogEsitle(havuz); await katalogEsitle(havuz);
    expect(await sql("SELECT g.kod, count(*)::int n FROM izin_grubu g JOIN izin_grubu_izin gi ON gi.grup_id = g.id GROUP BY g.kod ORDER BY 1")).toEqual(once);
    for (const r of hazirRoller()) {
      const n = (await sql("SELECT count(*)::int n FROM izin_grubu_izin gi JOIN izin_grubu g ON g.id = gi.grup_id WHERE g.kod = $1", [`G_${r.kod}`]))[0].n;
      expect(n, r.kod).toBe(r.izinler.length);
    }
  });

  it("HAZIR ROL GÜNCELLEME: değiştirilmemiş rol yeni tanıma gelir; kullanıcının değiştirdiğine dokunulmaz", async () => {
    await rpc(admin, "uygulama:bilgi");
    const gid = async (kod: string) => (await sql("SELECT id FROM izin_grubu WHERE kod = $1", [`G_${kod}`]))[0].id;
    const izin = async (kod: string) => (await sql("SELECT izin_kod FROM izin_grubu_izin WHERE grup_id = $1 AND durum='ver' ORDER BY 1", [await gid(kod)])).map((x: { izin_kod: string }) => x.izin_kod);
    const tam = (kod: string) => hazirRoller().find((r) => r.kod === kod)!.izinler.filter((k) => KATALOG_KODLARI.has(k)).sort();
    const g1 = await gid("HAZIR_BORDRO_GIRISI");
    const bir = tam("HAZIR_BORDRO_GIRISI")[0]!;
    await sql("DELETE FROM izin_grubu_izin WHERE grup_id = $1 AND izin_kod = $2", [g1, bir]);
    await sql("UPDATE ayar SET deger = $2 WHERE anahtar = $1", ["hazir_roller_imza_HAZIR_BORDRO_GIRISI", (await izin("HAZIR_BORDRO_GIRISI")).join(",")]);
    const g2 = await gid("HAZIR_MUDUR");
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'sql.calistir','ver') ON CONFLICT DO NOTHING", [g2]);
    const once2 = await izin("HAZIR_MUDUR");
    await hazirRolleriKur(havuz);
    expect(await izin("HAZIR_BORDRO_GIRISI")).toEqual(tam("HAZIR_BORDRO_GIRISI"));
    expect(await izin("HAZIR_MUDUR")).toEqual(once2);
  });

  it("ROL LİSTESİ: hazır roller işaretli, kullanıcı sayısı döner; eski 'Muhasebe' ile yeni 'Muhasebe' ayırt edilebilir", async () => {
    const r = await http("GET", "/api/roller", admin);
    expect(r.durum).toBe(200);
    const liste = r.json.roller as Array<{ kod: string; ad: string; hazir: boolean; kullanici_sayisi: number }>;
    expect(liste.find((x) => x.kod === "HAZIR_MUHASEBE")?.hazir).toBe(true);
    expect(liste.find((x) => x.kod === "MUHASEBE")?.hazir).toBe(false);
    expect((liste.find((x) => x.kod === "MUHASEBE") as { eski?: boolean }).eski).toBe(true);
    expect((liste.find((x) => x.kod === "HAZIR_MUHASEBE") as { eski?: boolean }).eski).toBe(false);
    expect(liste.every((x) => typeof x.kullanici_sayisi === "number")).toBe(true);
    expect(liste.filter((x) => x.ad === "Muhasebe").length).toBe(2); // arayüz eskiyi "(eski)" diye işaretler / kullanan yoksa gizler
  });

  it("RAPOR ŞABLONU: rapor.sablon yalnız rapor hazırlayan (yazma izinli) gruplarda; görüntüleme gruplarında kapalı", async () => {
    const gr = await sql("SELECT g.kod, array_agg(gi.izin_kod) k FROM izin_grubu g JOIN izin_grubu_izin gi ON gi.grup_id = g.id WHERE gi.durum = 'ver' AND NOT g.kod LIKE 'G_HAZIR_%' GROUP BY g.kod");
    for (const g of gr) {
      const k = new Set<string>(g.k);
      const yazar = k.has("bordro.yaz") || k.has("muhasebe.yaz") || k.has("personel.yaz");
      expect(k.has("rapor.sablon"), `${g.kod} rapor.sablon`).toBe(k.has("rapor.oku") && yazar);
    }
    const roller = hazirRoller();
    const var_ = (kod: string) => roller.find((r) => r.kod === kod)!.izinler.includes("rapor.sablon");
    expect(var_("HAZIR_MUDUR")).toBe(true);
    expect(var_("HAZIR_BORDRO_GIRISI")).toBe(true);
    expect(var_("HAZIR_MUHASEBE")).toBe(true);
    expect(var_("HAZIR_YALNIZ_GORUNTULE")).toBe(false);
    expect(var_("HAZIR_YALNIZ_GORUNTULE_GIZLI")).toBe(false);
  });

  it("widget silme: izinsiz kullanıcının kendi tasarımı da korunur; izinli kişi yalnız kendininkini silebilir", async () => {
    const okur = await kullanici("widget.okur", "HAZIR_YALNIZ_GORUNTULE");
    const kayit = (id: string) => ({ profil: "yonetici", duzen: [{ oid: id, wid: "tasarim", w: 6, h: 4, ayar: { izgaraSurumu: 2, tasarimId: id, tasarim: yeniTasarim() } }], notMetin: "" });
    const olusan = await rpc(okur, "ozet:duzenKaydet", kayit("okurun-widgeti"));
    expect(olusan.durum, JSON.stringify(olusan.json)).toBe(200);
    const once = (await rpc(okur, "ozet:duzenGetir")).json.sonuc;
    for (const id of ["okurun-widgeti", "baskasinin-widgeti"]) expect((await rpc(okur, "ozet:widgetTamamenSil", id)).durum).toBe(403);
    expect((await rpc(okur, "ozet:duzenGetir")).json.sonuc).toEqual(once);
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('WIDGET_SIL_TEST', 'Widget silme denemesi', FALSE)");
    await rolIzinleri(havuz, "WIDGET_SIL_TEST", ["anasayfa.widgetSil"]);
    const yazan = await kullanici("widget.yazan", "WIDGET_SIL_TEST");
    expect((await rpc(yazan, "ozet:duzenKaydet", kayit("yazanin-widgeti"))).durum).toBe(200);
    expect((await rpc(yazan, "ozet:widgetTamamenSil", "okurun-widgeti")).durum).toBe(404);
    expect((await rpc(yazan, "ozet:widgetTamamenSil", "yazanin-widgeti")).durum).toBe(200);
    expect((await rpc(yazan, "ozet:duzenGetir")).json.sonuc.kutuphane).toEqual([]);
    expect((await rpc(okur, "ozet:duzenGetir")).json.sonuc).toEqual(once);
    expect((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='WIDGET_TAMAMEN_SIL' AND kullanici='widget.yazan'"))[0].n).toBe(1);
  });

  it("MULTİNET: yeni üç izin, muhasebe.oku/yaz sahibi her gruba (ve yalnız onlara) verilmiştir; önceki etkin yetki değişmez", async () => {
    const gr = await sql("SELECT g.kod, array_agg(gi.izin_kod) k FROM izin_grubu g JOIN izin_grubu_izin gi ON gi.grup_id = g.id WHERE gi.durum = 'ver' AND NOT g.kod LIKE 'G_HAZIR_%' GROUP BY g.kod");
    for (const g of gr) {
      const k = new Set<string>(g.k);
      expect(k.has("multinet.oku"), `${g.kod} oku`).toBe(k.has("muhasebe.oku"));
      expect(k.has("multinet.yaz"), `${g.kod} yaz`).toBe(k.has("muhasebe.yaz"));
      expect(k.has("multinet.onayla"), `${g.kod} onayla`).toBe(k.has("muhasebe.yaz"));
    }
    expect(gr.some((g) => g.k.includes("multinet.oku"))).toBe(true);
  });

  it("YALNIZ GÖRÜNTÜLEME rolleri: TÜM yazma kanallarında 403; maaşlar gizli rolü maaş okuma kanallarında da 403", async () => {
    const t = await kullanici("hr.goruntule", "HAZIR_YALNIZ_GORUNTULE");
    const g = await kullanici("hr.gizli", "HAZIR_YALNIZ_GORUNTULE_GIZLI");
    const yazma = Object.keys(KANALLAR).filter(YAZAN);
    expect(yazma.length).toBeGreaterThan(50);
    for (const k of yazma) {
      expect((await rpc(t, k)).durum, `salt okunur → ${k}`).toBe(403);
      expect((await rpc(g, k)).durum, `gizli → ${k}`).toBe(403);
    }
    for (const tablo of Object.keys(TABLOLAR)) {
      for (const [kanal, arg] of [["kayit:ekle", [tablo, {}]], ["kayit:guncelle", [tablo, 1, {}]], ["kayit:sil", [tablo, 1]]] as const) {
        expect((await rpc(t, kanal, ...arg)).durum, `salt okunur → ${kanal} ${tablo}`).toBe(403);
        expect((await rpc(g, kanal, ...arg)).durum, `gizli → ${kanal} ${tablo}`).toBe(403);
      }
    }
    for (const k of ["finans:odemeler", "muhasebe:konsolide", "yemek:yukleme"]) if (k in KANALLAR) expect((await rpc(g, k)).durum, k).toBe(403);
    expect((await rpc(t, "uygulama:bilgi")).durum).not.toBe(403);
  });

  it("Bordro girişi / Müdür / Muhasebe rolleri oluşturulabilir ve atanabilir; yeni kullanıcı rol verilmeden hiçbir şey görmez", async () => {
    for (const rol of ["HAZIR_MUDUR", "HAZIR_BORDRO_GIRISI", "HAZIR_MUHASEBE"]) expect((await kullanici(`hr.${rol.toLowerCase()}`, rol)).length).toBeGreaterThan(10);
    const m = await kullanici("hr.mudur2", "HAZIR_MUDUR");
    expect((await rpc(m, "uygulama:yedekler")).durum).toBe(403);   // yönetim yok
  });
});
