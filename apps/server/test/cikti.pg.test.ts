import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { Veritabani, aphbVerisi, aphbXml, cikisKaydet as sqliteCikis, donemKilitle as sqliteKilitle, ekle as sqliteEkle, iso88599, muhsgkVerisi, muhsgkXml, puantajKaydet as sqlitePuantaj, type PuantajGirdi } from "@bordro/db";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { tarayiciBul } from "../src/cikti/tarayici.js";
import { PythonIsci } from "../src/cikti/isci.js";
import ExcelJS from "exceljs";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";
const pt = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });
const uvVar = (() => { try { execFileSync("uv", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const SICIL = "2 4772 07 07 1234567 034 24 94 000";
// Uydurma kişiler: TC/IBAN gerçek değildir
const KISILER = [
  { ad: "Personel A", tc: "10000000146", iban: "TR000000000000000000000001", giris: "2026-01-01", extra: {} },
  { ad: "Personel B", tc: "10000000247", iban: "TR000000000000000000000002", giris: "2026-05-11", extra: {} },
  { ad: "Personel C", tc: "10000000348", iban: null, giris: "2025-01-01", extra: { ucret_tipi: "ASGARİ" } },
];

describe.skipIf(!process.env.TT_DB_PASSWORD)("Çıktılar ve beyannameler — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_cikti_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0;
  const pid: number[] = [];
  const isci = new PythonIsci();
  type Y = { durum: number; json: any };

  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    let json: any = null;
    try { json = m ? JSON.parse(m) : null; } catch { json = null; }
    return { durum: r.status, json };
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
  /** İş bitene kadar bekler; indirir. */
  async function isBekle(b: string, isId: number): Promise<{ durum: any; bayt: Buffer; baslik: Headers }> {
    for (let i = 0; i < 240; i++) {
      const d = (await rpc(b, "cikti:durum", isId)).json.sonuc;
      if (d.durum === "TAMAM" || d.durum === "HATA") {
        if (d.durum === "HATA") return { durum: d, bayt: Buffer.alloc(0), baslik: new Headers() };
        const r = await fetch(`${taban}/api/cikti/${isId}/indir`, { headers: { authorization: `Bearer ${b}` } });
        return { durum: d, bayt: Buffer.from(await r.arrayBuffer()), baslik: r.headers };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("çıktı işi zaman aşımı");
  }
  const baslat = (b: string, f: number, tur: string, bicim: string, sec?: unknown, ay = 5) => rpc(b, "cikti:baslat", f, 2026, ay, tur, bicim, sec ?? null);
  const dogrula = async (xml: Buffer, sema: "ebildirge" | "muhsgk") => {
    const d = mkdtempSync(join(tmpdir(), "xmldog-"));
    try { const y = join(d, "x.xml"); writeFileSync(y, xml); return await isci.cagir<{ gecerli: boolean; hatalar: string[] }>("xml.dogrula", { yol: y, sema }); }
    finally { rmSync(d, { recursive: true, force: true }); }
  };

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql(`INSERT INTO firma (kod, unvan, vergi_no, adres, vergi_dairesi_kodu, telefon, eposta) VALUES ('CX','Örnek Çıktı Firması A.Ş.','1234567890','Deneme Cad. No:1','034250','0 (212) 555 12 34','a@b.com') RETURNING id`))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('CY','Örnek Başka Firma A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no, isveren_istisna_orani) VALUES ($1,'01','Merkez',$2,'0.02') RETURNING id", [fX, SICIL]))[0].id;
    for (const k of KISILER) {
      pid.push((await sql(
        `INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, meslek_kodu, iban, ucret_tipi) VALUES ($1,$2,$3,'Örnek',$4,3000000,$5,'5223.03',$6,$7) RETURNING id`,
        [fX, sX, k.ad, k.giris, k.tc, k.iban, (k.extra as { ucret_tipi?: string }).ucret_tipi ?? "DİĞER"]))[0].id);
    }
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    // Mayıs bordrosu (taslak): Personel B ay içinde girdi
    expect((await kilitAl(admin, fX, 2026, 5)).durum).toBe(200);
    const pu = [pt({ primGunuElle: false }), pt({ primGunu: 21 }), pt()];
    expect((await rpc(admin, "bordro:puantajKaydet", fX, 2026, 5, pid.map((id, i) => ({ personelId: id, puantaj: pu[i] })))).durum).toBe(200);
  }, 60_000);
  afterAll(async () => {
    isci.durdur(); await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("beyanname verisi ve XML'ler SQLite çıktısıyla bayt bayt aynı; XSD'ye uygun; taslak/kilitli bayrağı", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-beyan-pg-"));
    const vt = new Veritabani(join(klasor, "b.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "CX", unvan: "Örnek Çıktı Firması A.Ş.", vergi_no: "1234567890", adres: "Deneme Cad. No:1", vergi_dairesi_kodu: "034250", telefon: "0 (212) 555 12 34", eposta: "a@b.com" });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", sgk_sicil_no: SICIL, isveren_istisna_orani: "0.02" });
      const sid = KISILER.map((k) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: k.ad, soyad: "Örnek", ise_giris: k.giris, ucret_kurus: 3000000, tc_kimlik_no: k.tc, meslek_kodu: "5223.03", ...(k.extra as Record<string, string>) }));
      const pu = [pt({ primGunuElle: false }), pt({ primGunu: 21 }), pt()];
      sqlitePuantaj(vt, f, 2026, 5, sid.map((id, i) => ({ personelId: id, puantaj: pu[i]! })));

      // --- ekran verisi ---
      const aphb = (await rpc(admin, "beyanname:aphb", fX, 2026, 5)).json.sonuc;
      const yerel = aphbVerisi(vt, f, 2026, 5);
      const norm = (v: any) => JSON.parse(JSON.stringify(v, (k, x) => (k === "personelId" || k === "firmaId" || k === "subeId" || k === "anahtar" ? undefined : x)));
      expect(norm(aphb)).toEqual(norm(yerel));
      const muh = (await rpc(admin, "beyanname:muhsgk", fX, 2026, 5)).json.sonuc;
      expect(norm(muh)).toEqual(norm(muhsgkVerisi(vt, f, 2026, 5)));
      expect(aphb.durum).not.toBe("KİLİTLİ");

      // --- APHB XML ---
      const ia = await baslat(admin, fX, "aphb-xml", "xml", { subeId: sX });
      expect(ia.durum, JSON.stringify(ia.json)).toBe(200);
      const a = await isBekle(admin, ia.json.sonuc.isId);
      expect(a.durum.durum, JSON.stringify(a.durum)).toBe("TAMAM");
      expect(a.durum.taslak).toBe(true);
      const sidDonem = aphbVerisi(vt, f, 2026, 5).subeler[0]!.subeId;
      expect(a.bayt.toString("utf8")).toBe(aphbXml(aphbVerisi(vt, f, 2026, 5), sidDonem));
      expect(a.baslik.get("content-disposition")).toContain("APHB_01_CX_2026-05.xml");
      if (uvVar) expect(await dogrula(a.bayt, "ebildirge")).toEqual({ gecerli: true, hatalar: [] });

      // --- MUHSGK XML ---
      const im = await baslat(admin, fX, "muhsgk-xml", "xml");
      const m = await isBekle(admin, im.json.sonuc.isId);
      expect(m.durum.durum, JSON.stringify(m.durum)).toBe("TAMAM");
      expect(Buffer.compare(m.bayt, Buffer.from(iso88599(muhsgkXml(vt, f, 2026, 5).xml)))).toBe(0);
      if (uvVar) expect(await dogrula(m.bayt, "muhsgk")).toEqual({ gecerli: true, hatalar: [] });

      // --- kilitli ay: taslak bayrağı kalkar ---
      await rpc(admin, "bordro:kilitle", fX, 2026, 5); sqliteKilitle(vt, f, 2026, 5);
      const ik = await baslat(admin, fX, "muhsgk-xml", "xml");
      const k = await isBekle(admin, ik.json.sonuc.isId);
      expect(k.durum.taslak).toBe(false);
      expect(Buffer.compare(k.bayt, Buffer.from(iso88599(muhsgkXml(vt, f, 2026, 5).xml)))).toBe(0);
      await kilitAl(admin, fX, 2026, 5);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  }, 120_000);

  it.skipIf(!uvVar)("döküm, pusula, icmal, banka listesi ve çıkış dökümü: PDF/Excel üretilir (Python işçisi), TASLAK damgası", async () => {
    await rpc(admin, "bordro:kilidiAc", fX, 2026, 5);
    const iste = async (tur: string, bicim: string, sec?: unknown) => {
      const r = await baslat(admin, fX, tur, bicim, sec);
      expect(r.durum, `${tur} ${JSON.stringify(r.json)}`).toBe(200);
      return isBekle(admin, r.json.sonuc.isId);
    };
    const d = await iste("dokum", "pdf");
    expect(d.durum.durum, JSON.stringify(d.durum)).toBe("TAMAM");
    expect(d.durum.taslak).toBe(true);
    expect(d.bayt.subarray(0, 5).toString()).toBe("%PDF-");
    const x = await iste("dokum", "xlsx");
    expect(x.bayt.subarray(0, 2).toString()).toBe("PK");
    expect(x.baslik.get("content-type")).toContain("spreadsheetml");
    for (const t of ["icmal-sgk", "icmal-muhtasar", "icmal-maliyet", "banka"]) {
      const o = await iste(t, "pdf");
      expect(o.durum.durum, `${t} ${JSON.stringify(o.durum)}`).toBe("TAMAM");
      expect(o.bayt.subarray(0, 5).toString()).toBe("%PDF-");
    }
    const p = await iste("pusula", "pdf", { personelIdler: [pid[0]!] });
    expect(p.bayt.subarray(0, 5).toString()).toBe("%PDF-");
    // çıkış dökümü: çıkış kaydı (Mayıs kilidi bizde)
    expect((await rpc(admin, "cikis:kaydet", pid[2], { cikisTarihi: "2026-05-20", cikisKodu: "04" })).durum).toBe(200);
    const c = await iste("cikis", "pdf", { personelId: pid[2] });
    expect(c.durum.durum, JSON.stringify(c.durum)).toBe("TAMAM");
    expect(c.bayt.subarray(0, 5).toString()).toBe("%PDF-");
    // liste yalnız kendi işleri; denetim izi
    expect((await rpc(admin, "cikti:liste")).json.sonuc.length).toBeGreaterThanOrEqual(8);
    const den = await sql("SELECT olay FROM denetim_izi WHERE olay IN ('CIKTI_ISTENDI','CIKTI_INDIRILDI')");
    expect(den.some((x: any) => x.olay === "CIKTI_INDIRILDI")).toBe(true);
  }, 180_000);

  it("Excel: seçili kişinin net ödemeleri ve kesinti kalemleri motor sonucuyla aynı; Python gerektirmez", async () => {
    expect((await kilitAl(admin, fX, 2026, 7)).durum).toBe(200);
    const p = pt({ odemeler: { "İKRAMİYE": 12345 }, kesintiler: { "AVANS KESİNTİSİ": 6789 }, avansElle: true });
    expect((await rpc(admin, "bordro:puantajKaydet", fX, 2026, 7, [{ personelId: pid[0], puantaj: p }])).durum).toBe(200);
    const donem = (await rpc(admin, "bordro:getir", fX, 2026, 7)).json.sonuc;
    const satir = donem.satirlar.find((s: any) => s.personelId === Number(pid[0]));
    const r = await baslat(admin, fX, "dokum", "xlsx", { personelIdler: [pid[0]!] }, 7);
    expect(r.durum).toBe(200);
    const c = await isBekle(admin, r.json.sonuc.isId);
    expect(c.durum.durum, JSON.stringify(c.durum)).toBe("TAMAM");
    expect(c.durum.dosyaAdi).toContain("secili-1-kisi");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(c.bayt.buffer.slice(c.bayt.byteOffset, c.bayt.byteOffset + c.bayt.byteLength) as ArrayBuffer);
    const ws = wb.getWorksheet("Bordro ayrıntısı")!;
    const hucre = (baslik: string) => ws.getCell(8, (ws.getRow(7).values as ExcelJS.CellValue[]).indexOf(baslik)).value;
    expect(ws.rowCount).toBe(9); // 7 başlık + yalnız seçilen kişi + toplam.
    expect(hucre("Ad Soyad")).toBe("Personel A Örnek");
    expect(hucre("İKRAMİYE (net)")).toBe(123.45);
    expect(hucre("AVANS KESİNTİSİ")).toBe(67.89);
    expect(hucre("Net ödenecek (TL)")).toBe(Number(satir.sonuc.netOdenecek));
    expect(hucre("Sair kesinti toplamı (TL)")).toBe(Number(satir.sonuc.sairKesinti));
    const metin = JSON.stringify(wb.model);
    for (const kisi of KISILER) { expect(metin).not.toContain(kisi.tc); if (kisi.iban) expect(metin).not.toContain(kisi.iban); }
  });

  it("pusula: izin tarihleri, onaylı mesainin FM1/FM2 ayrımı, ek ödemeler ve kanun veritabanından gelir", async () => {
    const eski = process.env.TT_TARAYICI;
    process.env.TT_TARAYICI = "/yok/tarayici";
    try {
      expect((await kilitAl(admin, fX, 2026, 6)).durum).toBe(200);
      await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'ÜCRETSİZ','2026-05-30','2026-06-02',4)", [pid[0]]);
      await sql("INSERT INTO mesai_onay (personel_id, yil, ay, kaynak, fazla_dk, tatil_dk, tutar_kurus, kullanici) VALUES ($1,2026,6,'PDKS',600,450,300000,'test')", [pid[0]]);
      expect((await rpc(admin, "bordro:puantajKaydet", fX, 2026, 6, [{ personelId: pid[0], puantaj: { ...pt({ primGunuElle: false }), odemeler: { "FAZLA MESAİ": 300000, "İKRAMİYE": 100000 } } }])).durum).toBe(200);
      const r = await baslat(admin, fX, "pusula", "pdf", { personelIdler: [pid[0]!] }, 6);
      const h = (await isBekle(admin, r.json.sonuc.isId)).bayt.toString("utf8");
      const metin = h.replace(/<style>.*?<\/style>/s, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      expect(metin).toMatch(/FM1 Fazla mesai 10 2\.000,00 /);
      expect(metin).toMatch(/FM2 Resmi tatil 7,5 1\.000,00 /);
      expect(metin).toMatch(/Ek ödemeler Net Brüt İKRAMİYE 1\.000,00 /);
      expect(metin).toContain("Üİ Ücretsiz izin 01.06.2026 – 02.06.2026 2");
      expect(metin).toContain("Tabi olduğu kanun 05510");
      expect(metin).toContain("Haziran 2026 dönemine ait bordromun bir nüshasını aldım");
    } finally {
      if (eski === undefined) delete process.env.TT_TARAYICI; else process.env.TT_TARAYICI = eski;
    }
  }, 60_000);

  it("seçili kişi: döküm ve pusulada yalnız o kişi; masaüstü tasarımları; TC yalnız izni olana; tarayıcı yoksa yazdırılabilir HTML döner", async () => {
    const eski = process.env.TT_TARAYICI;
    const iste = async (b: string, tur: string, sec: unknown) => {
      const r = await baslat(b, fX, tur, "pdf", sec);
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      const c = await isBekle(b, r.json.sonuc.isId);
      expect(c.durum.durum, JSON.stringify(c.durum)).toBe("TAMAM");
      return c;
    };
    try {
      if (tarayiciBul()) expect((await iste(admin, "pusula", { personelIdler: [pid[0]!] })).bayt.subarray(0, 5).toString()).toBe("%PDF-");
      process.env.TT_TARAYICI = "/yok/tarayici";
      const BASLIK = { klasik_yatay: "ÜCRET BORDROSU", ozet_dikey: "YÖNETİCİ BORDRO ÖZETİ", detayli_yatay: "TAM DETAYLI ÜCRET BORDROSU", kisi_bordro_dikey: "RESMİ ÜCRET BORDROSU", nokta_vuruslu: "<pre>" };
      for (const [tasarim, baslik] of Object.entries(BASLIK)) {
        const c = await iste(admin, "dokum", { personelIdler: [pid[0]!], tasarim });
        const h = c.bayt.toString("utf8");
        expect(c.baslik.get("content-type")).toContain("text/html");
        expect(c.durum.dosyaAdi).toContain("secili-1-kisi");
        expect(h).toContain(baslik);
        expect(h.toLocaleUpperCase("tr")).toContain("PERSONEL A");
        expect(h.toLocaleUpperCase("tr")).not.toMatch(/PERSONEL [BC]/);
      }
      const p = (await iste(admin, "pusula", { personelIdler: [pid[1]!] })).bayt.toString("utf8");
      expect(p).toContain("ÜCRET HESAP PUSULASI");
      expect(p).toContain(KISILER[1]!.tc);
      expect(p).not.toContain("Personel A");
      expect((await iste(admin, "pusula", null)).bayt.toString("utf8").match(/class="pusula"/g)).toHaveLength(3);
      // TC ve IBAN alan izni olmayana görünmez
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('TCSIZ','TC görmez',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "TCSIZ", ["firma.oku", "personel.oku", "bordro.oku", "rapor.oku", "alan.ucret", "cikti.dokum", "cikti.pusula"]);
      const tcsiz = await kullanici("cikti.tcsiz", "TCSIZ", [fX]);
      const g = (await iste(tcsiz, "dokum", { personelIdler: [pid[0]!], tasarim: "kisi_bordro_dikey" })).bayt.toString("utf8");
      expect(g).toContain("Personel A");
      expect(g).not.toContain(KISILER[0]!.tc);
      expect(g).not.toContain(KISILER[0]!.iban!);
    } finally { if (eski === undefined) delete process.env.TT_TARAYICI; else process.env.TT_TARAYICI = eski; }
  }, 120_000);

  it("yetki: rol/alan izni, firma yalıtımı, başkasının işi, oturumsuz, geçersiz girdi", async () => {
    // alan.ucret/tc yok
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
    await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "personel.oku", "bordro.oku", "rapor.oku"]);
    const say = await kullanici("cikti.say", "SAYMAN", [fX]);
    expect((await baslat(say, fX, "dokum", "pdf")).json.hata).toBe("izin-yok");
    expect((await rpc(say, "beyanname:aphb", fX, 2026, 5)).json.hata).toBe("izin-yok");
    // bordro sorumlusu (alan.tc var) ama başka firmanın kullanıcısı
    const yb = await kullanici("cikti.yb", "BORDRO_SORUMLUSU", [fY]);
    expect((await baslat(yb, fX, "dokum", "pdf")).json.hata).toBe("firma-izni-yok");
    expect((await rpc(yb, "beyanname:muhsgk", fX, 2026, 5)).json.hata).toBe("firma-izni-yok");
    // başkasının iş kaydı: görünmez (404), indirilemez
    const mevcut = (await rpc(admin, "cikti:liste")).json.sonuc[0].isId;
    expect((await rpc(yb, "cikti:durum", mevcut)).durum).toBe(404);
    expect((await fetch(`${taban}/api/cikti/${mevcut}/indir`, { headers: { authorization: `Bearer ${yb}` } })).status).toBe(404);
    expect((await fetch(`${taban}/api/cikti/${mevcut}/indir`)).status).toBe(401);
    // başka firmanın personeli ile çıkış dökümü → 404; geçersiz tür/biçim → 422
    expect((await baslat(admin, fX, "cikis", "pdf", { personelId: 999999 })).durum).toBe(404);
    expect((await baslat(admin, fX, "dokum", "xml")).durum).toBe(422);
    expect((await baslat(admin, fX, "bilinmeyen", "pdf")).durum).toBe(422);
    expect((await baslat(admin, fX, "aphb-xml", "xml", { subeId: 999999 }).then((r) => isBekle(admin, r.json.sonuc.isId))).durum.durum).toBe("HATA");
    // hata iletisi teknik ayrıntı içermez
    const hataliIs = (await rpc(admin, "cikti:liste")).json.sonuc.find((x: any) => x.durum === "HATA");
    expect(hataliIs.hata).not.toMatch(/at |\.ts|SELECT/);
  }, 120_000);
});
