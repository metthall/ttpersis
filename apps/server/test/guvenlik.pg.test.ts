import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { sunucuYapilandirmasi } from "../src/yapilandirma.js";

const KOK = fileURLToPath(new URL("../../..", import.meta.url));
envYukle(KOK);
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Güvenlik testleri — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const gunluk: string[] = [];
  const sema = `t_gvn_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: (sev, ileti, alan) => { gunluk.push(JSON.stringify({ sev, ileti, ...(alan ?? {}) })); }, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const kanallar = Object.keys(KANALLAR);
  const YAZMA = /kaydet|ekle|sil|guncelle|sabitle|Ac$|coz|geriAl|kilit|nakil|iseGiris|puantajKaydet|donemAc|baslat|kalemSirasi/i;

  it("YETKİ ATLATMA: oturumsuz hiçbir kanal 200 vermez; izinsiz rol hiçbir kanalda 200 almaz; görüntüleyici yazma kanallarında 403", async () => {
    expect(kanallar.length).toBeGreaterThan(30);
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('YOKIZIN','İzinsiz',FALSE) ON CONFLICT DO NOTHING");
    const yok = await kullanici("gvn.yok", "YOKIZIN", [fX]);
    const gor = await kullanici("gvn.gor", "FIRMA_GORUNTULEYICI", [fX]);
    // Kişisel tercihler için modül izni gerekmez; başka kullanıcının düzeni görünmemeli.
    expect((await rpc(admin, "ozet:duzenKaydet", { profil: "yonetici", duzen: [], notMetin: "Yalnız yöneticiye ait örnek not" })).durum).toBe(200);
    expect((await rpc(admin, "ozet:duzenGetir")).json.sonuc.notMetin).toBe("Yalnız yöneticiye ait örnek not");
    const sorunlar: string[] = [];
    for (const kanal of kanallar) {
      for (const args of [[], [fX, 2026, 1], [1]] as unknown[][]) {
        const a = await http("POST", `/api/rpc/${encodeURIComponent(kanal)}`, undefined, { a: args });
        if (a.durum !== 401) sorunlar.push(`oturumsuz ${kanal} → ${a.durum}`);
        const y = await rpc(yok, kanal, ...args);
        // cikti:liste yalnız ÇAĞIRANIN kendi işlerini döner (kimlik süzgeçli); izni olmayan kullanıcı için boş olmalı
        if (kanal === "cikti:liste") { if (y.durum !== 200 || (y.json.sonuc as unknown[]).length !== 0) sorunlar.push("cikti:liste izinsiz kullanıcıda boş değil"); continue; }
        if (kanal === "ozet:duzenGetir") { if (y.durum !== 200 || y.json.sonuc !== null) sorunlar.push("ozet:duzenGetir başka kullanıcının tercihini döndürdü"); continue; }
        if (y.durum === 200) sorunlar.push(`izinsiz rol ${kanal}(${JSON.stringify(args)}) → 200`);
      }
      if (YAZMA.test(kanal) && kanal !== "bordro:kisiKilitleri") { // kisiKilitleri yalnız okur (bordro.oku)
        const g = await rpc(gor, kanal, fX, 2026, 1, { personelId: 1 });
        if (g.durum === 200) sorunlar.push(`görüntüleyici yazma ${kanal} → 200`);
      }
    }
    expect(sorunlar).toEqual([]);
    // varolmayan kanal ve geçersiz biçim
    expect((await rpc(admin, "yok:boyle")).durum).toBe(404);
    expect((await http("POST", "/api/rpc/kayit:liste", admin, "düz metin")).durum).toBeGreaterThanOrEqual(400);
    // yöntem ve yol: GET ile rpc çağrılamaz
    expect((await http("GET", "/api/rpc/kayit:liste", admin)).durum).toBeGreaterThanOrEqual(400);
  });

  it("FİRMA YALITIMI: firma Y yetkilisi X firmasının hiçbir verisini okuyamaz/yazamaz (genel tarama)", async () => {
    const pX = (await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel A','Örnek','2026-01-01',100) RETURNING id", [fX, sX]))[0].id;
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) VALUES ($1,$2,'Personel Y','Örnek','2026-01-01',100)", [fY, sY]);
    const y = await kullanici("gvn.y", "BORDRO_SORUMLUSU", [fY]);
    const liste = (await rpc(y, "kayit:liste", "personel")).json.sonuc as any[];
    expect(liste.length).toBe(1); expect(liste.every((p) => p.firma_id === fY)).toBe(true);
    expect((await rpc(y, "kayit:getir", "personel", pX)).durum).toBe(404);
    expect((await rpc(y, "kayit:guncelle", "personel", pX, { surum: 1, gorev: "x" })).durum).toBe(404);
    expect((await rpc(y, "kayit:sil", "personel", pX)).durum).toBe(404);
    expect((await rpc(y, "kayit:ekle", "personel", { firma_id: fX, sube_id: sX, ad: "Hack", soyad: "Hack", ise_giris: "2026-01-01" })).json.hata).toBe("firma-izni-yok");
    for (const [kanal, ...args] of [["bordro:getir", fX, 2026, 1], ["bordro:gecmis", pX], ["cikis:getir", pX], ["izin:liste", fX, 2026], ["odeme:ay", fX, 2026, 1], ["beyanname:aphb", fX, 2026, 1], ["cikti:baslat", fX, 2026, 1, "dokum", "pdf", null]] as const) {
      const r = await rpc(y, kanal, ...args);
      expect([403, 404], `${kanal} → ${r.durum}`).toContain(r.durum);
    }
    const f = (await rpc(y, "kayit:liste", "firma")).json.sonuc as any[];
    expect(f.map((x) => x.id)).toEqual([fY]);
  });

  it("SQL ENJEKSİYONU: tablo/kolon/süzgeç/sıralama/değer saldırıları işlenmez; veri bozulmaz", async () => {
    const once = { firma: (await sql("SELECT count(*)::int n FROM firma"))[0].n, kul: (await sql("SELECT count(*)::int n FROM kullanici"))[0].n };
    const saldiri = ["firma; DROP TABLE firma; --", "firma UNION SELECT * FROM kullanici", "kullanici", "pg_catalog.pg_tables", "../etc"];
    for (const t of saldiri) expect((await rpc(admin, "kayit:liste", t)).durum, t).toBe(400);
    expect((await rpc(admin, "kayit:liste", "firma", { "id=1 OR 1=1": 1 })).durum).toBe(422);
    expect((await rpc(admin, "kayit:liste", "firma", { "kod; DROP TABLE firma": "x" })).durum).toBe(422);
    expect((await rpc(admin, "kayit:liste", "firma", {}, ["id; DROP TABLE firma"])).durum).toBe(422);
    expect((await rpc(admin, "kayit:liste", "firma", {}, ["-id) --"])).durum).toBe(422);
    const deger = await rpc(admin, "kayit:liste", "firma", { kod: "' OR '1'='1" });
    expect(deger.durum).toBe(200); expect(deger.json.sonuc).toEqual([]);
    expect((await rpc(admin, "kayit:ekle", "firma", { "kod) VALUES ('x'); DROP TABLE firma; --": "x" })).durum).toBe(422);
    expect((await rpc(admin, "kayit:guncelle", "firma", fX, { surum: 1, "unvan = 'x', kod": "y" })).durum).toBe(422);
    expect((await rpc(admin, "kayit:getir", "firma", "1 OR 1=1")).durum).toBe(422);
    // URL parametreleri
    for (const yol of ["/api/denetim?kullanici=' OR 1=1 --", "/api/denetim?tablo=firma;DROP TABLE firma", "/api/denetim?olay=%27%20OR%20%271%27=%271"]) {
      const r = await http("GET", yol, admin);
      expect(r.durum, yol).toBe(200); expect(r.json.kayitlar).toEqual([]);
    }
    expect((await http("GET", "/api/denetim?once=1;DROP TABLE firma", admin)).durum).toBe(422);
    expect((await sql("SELECT count(*)::int n FROM firma"))[0].n).toBe(once.firma);
    expect((await sql("SELECT count(*)::int n FROM kullanici"))[0].n).toBe(once.kul);
  });

  it("XSS: web sayfasında tehlikeli DOM/eval yok, satır içi betik yok, CSP/nosniff var; depolanan <script> yalnız veri olarak döner", async () => {
    const klasor = join(KOK, "apps", "server", "public");
    const dosyalar = ["index.html", "uygulama.js", "yetki.js", "genel.js", "duzen.js", "stil.css"];
    for (const d of dosyalar) {
      const m = readFileSync(join(klasor, d), "utf8");
      expect(m, d).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\s*\(/);
      if (d === "index.html") {
        expect(m).not.toMatch(/\son[a-z]+\s*=/i);                       // onclick= gibi satır içi olay işleyici yok
        expect(m).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>[^<]/i);      // satır içi betik yok
        expect(m).not.toMatch(/javascript:/i);
      }
    }
    const ana = await fetch(`${taban}/`);
    const csp = ana.headers.get("content-security-policy") ?? "";
    expect(csp).toMatch(/default-src 'self'|default-src 'none'/);
    expect(csp).not.toMatch(/unsafe-inline'?\s*[;]?.*script-src|script-src[^;]*unsafe-(inline|eval)/);
    expect(csp).toMatch(/frame-ancestors 'none'/);
    expect(ana.headers.get("x-content-type-options")).toBe("nosniff");
    // depolanan XSS dizgesi JSON olarak ve nosniff ile döner (tarayıcı HTML olarak yorumlamaz)
    const yük = "<img src=x onerror=alert(1)><script>alert(2)</script>";
    const id = (await rpc(admin, "kayit:ekle", "firma", { kod: "XSS", unvan: yük })).json.sonuc as number;
    const r = await fetch(`${taban}/api/rpc/kayit:getir`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${admin}` }, body: JSON.stringify({ a: ["firma", id] }) });
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await r.json()).sonuc.unvan).toBe(yük);
  });

  it("KİŞİSEL VERİ LOGDA YOK: parola, belirteç, TC, IBAN, ücret sunucu günlüğüne yazılmaz", async () => {
    const tcDeger = "10000000146", ibanDeger = "TR330006100519786457841326";
    gunluk.length = 0;
    await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: "YanlisParola-9999" });
    await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yok.kullanici", parola: "BaskaParola-8888" });
    await http("POST", "/api/rpc/kayit:ekle", "gecersiz-belirtec-123456", { a: ["kisi", { tc_kimlik_no: tcDeger, iban: ibanDeger }] });
    await rpc(admin, "kisi:kaydet", { tc_kimlik_no: tcDeger, ad: "Personel Log", soyad: "Örnek", iban: ibanDeger });
    await rpc(admin, "kayit:ekle", "personel", { firma_id: fX, sube_id: sX, ad: "Personel Log", soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 98765432, tc_kimlik_no: tcDeger, iban: ibanDeger });
    await http("POST", "/api/rpc/kisi:kaydet", admin, "{bozuk json");
    const hepsi = gunluk.join("\n");
    for (const sir of ["YanlisParola-9999", "BaskaParola-8888", "gecersiz-belirtec-123456", admin, tcDeger, ibanDeger, "98765432", PAROLA]) expect(hepsi, `günlükte sızıntı: ${sir.slice(0, 6)}…`).not.toContain(sir);
    // denetim izi arayüzü de parola özetini/belirteç özetini döndürmez
    const den = JSON.stringify((await http("GET", "/api/denetim?limit=500", admin)).json.kayitlar);
    expect(den).not.toMatch(/parola_ozeti|belirtec_ozeti|scrypt/);
  });

  it("SIRLAR REPODA YOK: izlenen dosyalarda .env/sertifika/anahtar/yedek/veri dosyası ve gömülü parola yok", () => {
    const liste = execFileSync("git", ["ls-files"], { cwd: KOK, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    const yasakAd = liste.filter((f) => /(^|\/)\.env($|\.(?!example))|\.(pem|key|pfx|p12|hryedek|sqlite|sqlite3)$|(^|\/)bordro\.db$|^data\/|^zirve\//.test(f));
    expect(yasakAd).toEqual([]);
    const kendi = "apps/server/test/guvenlik.pg.test.ts";
    const sizan: string[] = [];
    for (const f of liste) {
      if (f === kendi || !/\.(ts|tsx|js|mjs|cjs|json|md|sql|ps1|py|html|css|cmd|yml|yaml|env\.example)$/.test(f) || f.endsWith("package-lock.json")) continue;
      let m: string;
      try { m = readFileSync(join(KOK, f), "utf8"); } catch { continue; }
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(m)) sizan.push(`${f}: özel anahtar`);
      if (/postgres(ql)?:\/\/[^\s:@/]+:[^\s@/]{3,}@/.test(m)) sizan.push(`${f}: bağlantı adresinde parola`);
      for (const s of m.split(/\r?\n/)) {
        const e = /^\s*(?:export\s+)?(TT_DB_PASSWORD|TT_BACKUP_PASSWORD)\s*=\s*["']?([^"'\s]+)/.exec(s);
        if (e && !/^(<|\$|%|\.\.\.|xxx|değer|parola|gizli|BURAYA|dolduru)/i.test(e[2]!) && e[2]!.length > 3 && f !== ".env.example") sizan.push(`${f}: ${e[1]} değeri gömülü`);
      }
    }
    expect(sizan).toEqual([]);
  });

  it("DÜZ HTTP YALNIZ YEREL: ağ adresinde TLS'siz sunucu yapılandırılamaz", () => {
    expect(() => sunucuYapilandirmasi({})).toThrow();                                            // TLS da dev bayrağı da yok
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "0.0.0.0" })).toThrow(/loopback/);
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "10.0.0.5" })).toThrow(/loopback/);
    expect(() => sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "ornek.firma.local" })).toThrow(/loopback/);
    expect(sunucuYapilandirmasi({ TT_DEV_HTTP: "1", TT_HOST: "::1" }).tls).toBeNull();
  });
});
