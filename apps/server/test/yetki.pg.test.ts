import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonDosyalari, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { ciktiRotalari } from "../src/rotalar/cikti.js";
import { kilitRotalari } from "../src/rotalar/kilit.js";
import { kimlikRotalari } from "../src/rotalar/kimlik.js";
import { parametreRotalari } from "../src/rotalar/parametre.js";
import { veriRotalari } from "../src/rotalar/veri.js";
import { yetkiRotalari } from "../src/rotalar/yetki.js";
import { yonetimRotalari } from "../src/rotalar/yonetim.js";
import { yuklemeRotalari } from "../src/rotalar/yukleme.js";
import { TABLOLAR } from "../src/rpc/kayit.js";
import { TUR_IZINLERI } from "../src/cikti/belgeler.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { KATALOG, KATALOG_KODLARI, katalogEsitle } from "../src/yetki/katalog.js";
import { izinleriCoz, acikIzinler } from "../src/yetki/cozucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const MIGRASYONLAR = fileURLToPath(new URL("../../../packages/db-pg/migrations", import.meta.url));

describe("yetki kataloğu bütünlüğü (veritabanı gerekmez)", () => {
  it("her RPC kanalının izin kaydı var; kayıtlı her anahtar katalogda; kayıtsız kanal yok", () => {
    const eksik = Object.keys(KANALLAR).filter((k) => !Object.hasOwn(KANAL_IZIN, k));
    expect(eksik, "KANAL_IZIN kaydı olmayan kanallar").toEqual([]);
    const fazla = Object.keys(KANAL_IZIN).filter((k) => !Object.hasOwn(KANALLAR, k));
    expect(fazla, "KANALLAR'da olmayan izin kaydı").toEqual([]);
    for (const [k, v] of Object.entries(KANAL_IZIN)) for (const iz of v.gerek) expect(KATALOG_KODLARI.has(iz), `${k} → ${iz} katalogda yok`).toBe(true);
  });
  it("HTTP uçlarının, kayıt tablolarının ve çıktı türlerinin izin anahtarları katalogda", () => {
    const rotalar = [...ciktiRotalari, ...kilitRotalari, ...kimlikRotalari, ...parametreRotalari, ...veriRotalari, ...yetkiRotalari, ...yonetimRotalari, ...yuklemeRotalari];
    for (const r of rotalar) if (r.izin) expect(KATALOG_KODLARI.has(r.izin), `${r.yontem} ${r.desen} → ${r.izin}`).toBe(true);
    for (const [ad, t] of Object.entries(TABLOLAR)) {
      for (const iz of [t.oku, t.yaz, ...Object.keys(t.maske ?? {})]) expect(KATALOG_KODLARI.has(iz), `${ad} → ${iz}`).toBe(true);
    }
    for (const [tur, t] of Object.entries(TUR_IZINLERI)) for (const iz of t.izinler) expect(KATALOG_KODLARI.has(iz), `çıktı ${tur} → ${iz}`).toBe(true);
  });
  it("katalog: kodlar tekil, her maddenin Türkçe adı + açıklaması var, 'değiştirme' görmeyi ister, alan çiftleri tam", () => {
    expect(new Set(KATALOG.map((m) => m.kod)).size).toBe(KATALOG.length);
    for (const m of KATALOG) {
      expect(m.ad.length, m.kod).toBeGreaterThan(2); expect(m.aciklama.length, m.kod).toBeGreaterThan(5);
      expect(m.modul && m.ekran, m.kod).toBeTruthy();
      if (m.kod.endsWith(".degistir")) expect(m.gerektirir, m.kod).toBe(m.kod.replace(/\.degistir$/, ""));
      if (m.gerektirir) expect(KATALOG_KODLARI.has(m.gerektirir)).toBe(true);
      if (m.ima) expect(KATALOG_KODLARI.has(m.ima), `${m.kod} ima ${m.ima}`).toBe(true);
    }
    for (const m of KATALOG.filter((x) => x.kod.startsWith("alan.") && !x.kod.endsWith(".degistir"))) expect(KATALOG_KODLARI.has(`${m.kod}.degistir`), m.kod).toBe(true);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yetki grupları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_yet_${Date.now().toString(36)}`;
  const gecici = mkdtempSync(join(tmpdir(), "yetki-mig-"));
  let fX = 0;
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
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<{ belirtec: string; id: number }> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return { belirtec: (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec, id: o.json.id };
  }
  let eskiRolIzinleri: Record<string, string[]> = {};

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    // Geçiş testi: önce yalnız 0001–0011 (eski rol_izin modeli), eski etkin yetkiler okunur; sonra 0012 uygulanır
    const eskiKlasor = join(gecici, "eski"); mkdirSync(eskiKlasor);
    for (const f of readdirSync(MIGRASYONLAR).filter((x) => /^\d{4}_.+\.sql$/.test(x) && Number(x.slice(0, 4)) <= 11)) copyFileSync(join(MIGRASYONLAR, f), join(eskiKlasor, f));
    await migrasyonUygula(havuz, eskiKlasor);
    for (const r of (await havuz.query<{ rol_kod: string; izin_kod: string }>("SELECT rol_kod, izin_kod FROM rol_izin ORDER BY 1,2")).rows) (eskiRolIzinleri[r.rol_kod] ??= []).push(r.izin_kod);
    await migrasyonUygula(havuz);
    expect(migrasyonDosyalari().length).toBeGreaterThanOrEqual(12);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    rmSync(gecici, { recursive: true, force: true });
  });

  it("GEÇİŞ: 6 eski rol, aynı etkin izinleri veren hazır gruplara çevrildi (önce/sonra birebir aynı)", async () => {
    expect(Object.keys(eskiRolIzinleri).sort()).toEqual(["BORDRO_SORUMLUSU", "FIRMA_GORUNTULEYICI", "GORUNTULEYICI", "HUKUK", "MUHASEBE", "YONETICI"]);
    const eski21 = new Set(Object.values(eskiRolIzinleri).flat());
    expect(eski21.size).toBe(21);
    const rg = await sql("SELECT rg.rol_kod, g.id, g.kod, g.ad FROM rol_grup rg JOIN izin_grubu g ON g.id = rg.grup_id");
    const izin = await sql("SELECT grup_id, izin_kod, durum FROM izin_grubu_izin");
    const kat21 = [...eski21].map((kod) => ({ kod }));
    for (const rol of Object.keys(eskiRolIzinleri)) {
      const atamalar = rg.filter((x) => x.rol_kod === rol).map((x) => ({ kaynak: "rol" as const, grupKod: x.kod, grupAd: x.ad, izinler: izin.filter((i) => i.grup_id === x.id).map((i) => ({ izin: i.izin_kod, durum: i.durum })) }));
      expect(atamalar.length, rol).toBe(1);
      const sonra = [...acikIzinler(izinleriCoz(atamalar, kat21))].sort();
      expect(sonra, rol).toEqual([...eskiRolIzinleri[rol]!].sort());
    }
    expect((await sql("SELECT to_regclass('rol_izin') AS t"))[0].t).toBeNull();
  });

  it("KATALOG EŞİTLEME: ilk istekte eşitlenir, idempotent; yeni ince taneli anahtarlar eski davranışı koruyan gruplara 'ima' ile eklenir; YONETICI hepsini alır", async () => {
    const r1 = await katalogEsitle(havuz);
    expect(r1.eklenen).toBe(0);
    const n = Number((await sql("SELECT count(*)::int AS n FROM izin WHERE aktif"))[0].n);
    expect(n).toBe(KATALOG.length);
    const yon = Number((await sql("SELECT count(*)::int AS n FROM izin_grubu_izin gi JOIN izin_grubu g ON g.id = gi.grup_id WHERE g.kod = 'G_YONETICI' AND gi.durum = 'ver'"))[0].n);
    expect(yon).toBe(KATALOG.length);
    const bs = await sql("SELECT gi.izin_kod FROM izin_grubu_izin gi JOIN izin_grubu g ON g.id = gi.grup_id WHERE g.kod = 'G_BORDRO_SORUMLUSU'");
    const ks = new Set(bs.map((x) => x.izin_kod));
    expect(ks.has("personel.ekle") && ks.has("alan.ucret.degistir") && ks.has("cikti.dokum")).toBe(true); // coarse'dan türedi
    expect(ks.has("kullanici.yonet")).toBe(false);
    const gr = new Set((await sql("SELECT gi.izin_kod FROM izin_grubu_izin gi JOIN izin_grubu g ON g.id = gi.grup_id WHERE g.kod = 'G_GORUNTULEYICI'")).map((x) => x.izin_kod));
    expect(gr.has("personel.ekle")).toBe(false); expect(gr.has("izin.ekle")).toBe(false); expect(gr.has("alan.ucret.degistir")).toBe(false);
  });

  it("GRUP + ROL + KİŞİYE ÖZEL: yasak kazanır, açık oturuma hemen yansır, etkin izin nedeni, denetim, karşılaştırma", async () => {
    const g1 = await http("POST", "/api/izin-gruplari", admin, { ad: "İşe Alım 1", izinler: { "firma.oku": "ver", "personel.oku": "ver", "personel.yaz": "ver", "personel.ekle": "ver", "alan.tc": "ver" } });
    expect(g1.durum, JSON.stringify(g1.json)).toBe(201);
    const g2 = await http("POST", "/api/izin-gruplari", admin, { ad: "İşe Alım 2", izinler: { "personel.ekle": "yasakla", "alan.tc.degistir": "ver" } });
    expect(g2.durum).toBe(201);
    expect(g2.json.uyarilar.length).toBe(1); // değiştirme verildi, görme bu grupta yok
    const rol = await http("POST", "/api/roller", admin, { kod: "ISE_ALIM", ad: "İşe alım uzmanı", gruplar: [g1.json.id] });
    expect(rol.durum, JSON.stringify(rol.json)).toBe(201);
    const u = await kullanici("yet.ualim", "ISE_ALIM", [fX]);
    const ekle = () => rpc(u.belirtec, "kayit:ekle", "personel", { firma_id: fX, sube_id: 0, ad: "Personel", soyad: "Z", ise_giris: "2026-01-05", ucret_kurus: 1 });
    // personel.ekle açık ama ucret yazma izni yok → alan izni reddi (403 alan-izni-yok), izin-yok DEĞİL
    expect((await ekle()).json?.hata).toBe("alan-izni-yok");
    // 1) kişiye özel grup ekle: g2 'personel.ekle' yasaklar → AÇIK OTURUMDA HEMEN kapanır
    expect((await http("PUT", `/api/kullanicilar/${u.id}/gruplar`, admin, { gruplar: [g2.json.id] })).durum).toBe(200);
    const kapali = await ekle();
    expect(kapali.durum).toBe(403); expect(kapali.json.hata).toBe("izin-yok"); expect(kapali.json.mesaj).toContain("personel.ekle");
    // etkin izin + neden
    const e = await http("GET", `/api/kullanicilar/${u.id}/etkin-izinler`, admin);
    const ekleK = e.json.izinler.find((x: any) => x.kod === "personel.ekle");
    expect(ekleK.acik).toBe(false); expect(ekleK.neden).toContain("İşe Alım 2"); expect(ekleK.neden).toContain("kişiye özel");
    // değiştirme tek başına (görme tc açık, rolden): g1 alan.tc veriyor, g2 alan.tc.degistir veriyor → geçerli
    expect(e.json.izinler.find((x: any) => x.kod === "alan.tc.degistir").acik).toBe(true);
    // kişiye özel 'ver', rolün yasağını ezmez: rolün grubuna yasak koy, kişisel gruba ver
    expect((await http("PUT", `/api/izin-gruplari/${g1.json.id}`, admin, { izinler: { "firma.oku": "ver", "personel.oku": "yasakla", "alan.tc": "ver" } })).durum).toBe(200);
    expect((await http("PUT", `/api/izin-gruplari/${g2.json.id}`, admin, { izinler: { "personel.oku": "ver" } })).durum).toBe(200);
    expect((await rpc(u.belirtec, "kayit:liste", "personel")).durum).toBe(403); // yasak kazandı, oturum aynı
    // karşılaştırma
    const k = await http("GET", `/api/yetki/karsilastir?a=${g1.json.id}&b=${g2.json.id}`, admin);
    expect(k.json.fark.map((x: any) => x.kod)).toEqual(expect.arrayContaining(["personel.oku", "firma.oku", "alan.tc"]));
    // denetim izi
    const d = await sql("SELECT olay FROM denetim_izi WHERE olay LIKE 'YETKI_%' ORDER BY id");
    expect(d.map((x) => x.olay)).toEqual(expect.arrayContaining(["YETKI_GRUBU_DEGISTI", "YETKI_ROLU_DEGISTI", "YETKI_KISIYE_OZEL_DEGISTI"]));
    // bilinmeyen anahtar ve kullanımdaki grup silme
    expect((await http("POST", "/api/izin-gruplari", admin, { ad: "Kötü", izinler: { "yok.boyle": "ver" } })).json.hata).toBe("bilinmeyen-izin");
    expect((await http("DELETE", `/api/izin-gruplari/${g1.json.id}`, admin)).json.hata).toBe("grup-kullanimda");
  });

  it("YETKİSİZ: yetki.yonet olmayan kullanıcı grup/rol değiştiremez", async () => {
    const u = await kullanici("yet.bs", "BORDRO_SORUMLUSU", [fX]);
    for (const [y, yol, g] of [["POST", "/api/izin-gruplari", { ad: "X", izinler: {} }], ["POST", "/api/roller", { kod: "XX", ad: "X", gruplar: [] }]] as const) {
      expect((await http(y, yol, u.belirtec, g)).durum, yol).toBe(403);
    }
  });

  it("SON YÖNETİCİ KORUMASI: etkin yönetim yetkisi olan son kullanıcı kalmayacak değişiklik reddedilir", async () => {
    const yg = (await sql("SELECT id FROM izin_grubu WHERE kod = 'G_YONETICI'"))[0].id;
    // sistem grubu arayüzden değişmez
    expect((await http("PUT", `/api/izin-gruplari/${yg}`, admin, { izinler: {} })).json.hata).toBe("sistem-grubu");
    // yönetim yetkisini başka (yasaklayan) bir gruba verip yöneticiye kişiye özel atamak: tek yönetici kendini kilitleyemez
    const yasak = await http("POST", "/api/izin-gruplari", admin, { ad: "Yönetim Yasak", izinler: { "yetki.yonet": "yasakla" } });
    const yid = (await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'yonetici'"))[0].id;
    // ikinci bir yönetici varken (yet.* kullanıcıları yönetici değil) tek yönetici = 'yonetici'
    const r = await http("PUT", `/api/kullanicilar/${yid}/gruplar`, admin, { gruplar: [yasak.json.id] });
    expect(r.durum).toBe(409); expect(r.json.hata).toBe("son-yonetici");
    expect((await sql("SELECT count(*)::int AS n FROM kullanici_grup WHERE kullanici_id = $1", [yid]))[0].n).toBe(0);
    // rol üzerinden de: yasaklayan grubu ISE_ALIM rolüne bağlamak sorun değil (yönetici değil), ama YONETICI rolü değiştirilemez
    expect((await http("PUT", "/api/roller/YONETICI", admin, { gruplar: [] })).json.hata).toBe("sistem-rolu");
    // kullanıcı pasifleştirme yolu da korunur (tek yönetici kendini kapatamaz: mevcut 'kendi-yetkisi' kuralı)
  });
});
