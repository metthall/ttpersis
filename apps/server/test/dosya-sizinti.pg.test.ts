/**
 * Dosya ve rapor sızıntısı testi: korunan alanlara uydurma işaret değerleri konur; HER KORUMA İÇİN yalnız o izni olmayan kullanıcı
 * (diğer tüm okuma/çıktı/alan izinleri açık) şunları dener: Rapor Merkezi'nin tüm türleri (rapor:getir), tüm bordro çıktıları
 * (PDF / Excel / XML), muhasebe Excel paketleri. Sonuç ya reddedilmeli (izin) ya da yanıtta/dosyada o korumanın işareti bulunmamalı.
 * Dosya içi taranır: XML metin, XLSX/DOCX (zip içindeki tüm parçalar), PDF (pypdf ile metin). Python (uv) yoksa dosya kısmı atlanır.
 * Kontrol: yönetici aynı çıktılarda işaretleri GÖRÜR (tarama gerçekten çalışıyor).
 */
import { execFileSync } from "node:child_process";
import { inflateRawSync } from "node:zlib";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { PythonIsci } from "../src/cikti/isci.js";
import { KATALOG } from "../src/yetki/katalog.js";
import { belgeVerisi } from "../src/rpc/belge.js";
import type { Kimlik } from "../src/kimlik.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const uvVar = (() => { try { execFileSync("uv", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const PYTHON_KLASORU = fileURLToPath(new URL("../../../python", import.meta.url));

// Uydurma işaretler. TC/IBAN biçimi geçerli olmak zorunda değil ama TC 11 hane (XML şeması için sayısal).
const M = {
  tc: "10000000146", iban: "TR00IBANXMARK1", banka: "BANKAXMARK1", tel: "TELXMARK1", eposta: "epostaxmark1@ornek.test", adres: "ADRESXMARK1", not: "NOTXMARK1",
  dogumYeri: "DOGUMYERIXMARK1", baba: "BABAXMARK1", ana: "ANAXMARK1", alacakli: "ALACAKLIXMARK1", dosya: "DOSYAXMARK1", daire: "DAIREXMARK1",
};
const TEK_IZIN: Record<string, string[]> = {
  "alan.tc": [M.tc], "alan.iban": [M.iban, M.banka], "alan.iletisim": [M.tel, M.eposta, M.adres], "alan.notlar": [M.not],
  "alan.dogum": [M.dogumYeri, M.baba, M.ana], "alan.icra": [M.alacakli, M.dosya, M.daire],
};
const TUMU = Object.values(TEK_IZIN).flat();

/** ZIP (xlsx/docx) içindeki tüm parçaların metni (merkezi dizinden; yalnız stored/deflate). */
function zipMetni(b: Buffer): string {
  const parcalar: string[] = [];
  let son = -1;
  for (let i = b.length - 22; i >= 0 && i > b.length - 70000; i--) if (b.readUInt32LE(i) === 0x06054b50) { son = i; break; }
  if (son < 0) return b.toString("latin1");
  const adet = b.readUInt16LE(son + 10);
  let p = b.readUInt32LE(son + 16);
  for (let n = 0; n < adet; n++) {
    const yontem = b.readUInt16LE(p + 10), sikBoy = b.readUInt32LE(p + 20), adBoy = b.readUInt16LE(p + 28), ekBoy = b.readUInt16LE(p + 30), yorumBoy = b.readUInt16LE(p + 32), yerel = b.readUInt32LE(p + 42);
    const yAdBoy = b.readUInt16LE(yerel + 26), yEkBoy = b.readUInt16LE(yerel + 28), bas = yerel + 30 + yAdBoy + yEkBoy;
    const ham = b.subarray(bas, bas + sikBoy);
    try { parcalar.push((yontem === 0 ? ham : inflateRawSync(ham)).toString("utf8")); } catch { /* sıkıştırılamayan parça atlanır */ }
    p += 46 + adBoy + ekBoy + yorumBoy;
  }
  return parcalar.join("\n");
}
function pdfMetni(b: Buffer): string {
  const d = mkdtempSync(join(tmpdir(), "pdf-tara-"));
  try {
    const yol = join(d, "x.pdf"); writeFileSync(yol, b);
    return execFileSync("uv", ["run", "python", "-X", "utf8", "-c", "import sys,pypdf;r=pypdf.PdfReader(sys.argv[1]);sys.stdout.buffer.write('\\n'.join((p.extract_text() or '') for p in r.pages).encode('utf-8','replace'))", yol], { cwd: PYTHON_KLASORU, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } finally { rmSync(d, { recursive: true, force: true }); }
}
function dosyaMetni(b: Buffer, ad: string): string {
  if (b.subarray(0, 4).toString("latin1") === "%PDF") return pdfMetni(b);
  if (b.subarray(0, 2).toString("latin1") === "PK") return zipMetni(b);
  void ad; return b.toString("latin1") + "\n" + b.toString("utf8");
}

describe.skipIf(!process.env.TT_DB_PASSWORD)("Rapor ve çıktı dosyası sızıntısı — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_dsz_${Date.now().toString(36)}`;
  const isci = new PythonIsci();
  let fA = 0, sA = 0; const pid: number[] = [];
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    return { durum: r.status, bayt: Buffer.from(await r.arrayBuffer()) };
  }
  const json = (r: { bayt: Buffer }): any => { try { return JSON.parse(r.bayt.toString("utf8")); } catch { return null; } };
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function giris(ad: string, rol: string): Promise<string> {
    const o = json(await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar: [fA], tumFirmalar: false }));
    const g = json(await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.geciciParola }));
    await http("POST", "/api/ben/parola", g.belirtec, { eski: o.geciciParola, yeni: PAROLA });
    return json(await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).belirtec;
  }
  const eksikOnbellek = new Map<string, string>();
  async function eksikKullanici(eksik: string): Promise<string> {
    const var_ = eksikOnbellek.get(eksik); if (var_) return var_;
    const izinler: Record<string, "ver"> = {};
    for (const m of KATALOG) {
      if (m.kod === eksik || m.kod === `${eksik}.degistir`) continue;
      if (m.kod.startsWith("alan.") || m.kod.endsWith(".oku") || m.kod.startsWith("cikti.") || m.kod.endsWith(".indir")) izinler[m.kod] = "ver";
    }
    const ad = eksik.replace("alan.", "");
    const g = json(await http("POST", "/api/izin-gruplari", admin, { ad: `DEksik ${ad}`, izinler }));
    expect((await http("POST", "/api/roller", admin, { kod: `DEK_${ad.toUpperCase()}`, ad: `DEksik ${ad}`, gruplar: [g.id] })).durum).toBe(201);
    const b = await giris(`dsz.${ad}`, `DEK_${ad.toUpperCase()}`); eksikOnbellek.set(eksik, b); return b;
  }
  /** İş bitene kadar bekler; dosya baytı ya da null (reddedildi/hata). */
  async function ciktiAl(b: string, tur: string, bicim: string, sec?: unknown): Promise<{ retli: boolean; bayt: Buffer | null }> {
    const s = await rpc(b, "cikti:baslat", fA, 2026, 5, tur, bicim, sec ?? null);
    if (s.durum !== 200) return { retli: true, bayt: null };
    const isId = json(s).sonuc.isId;
    for (let i = 0; i < 240; i++) {
      const d = json(await rpc(b, "cikti:durum", isId)).sonuc;
      if (d.durum === "TAMAM") return { retli: false, bayt: (await http("GET", `/api/cikti/${isId}/indir`, b)).bayt };
      if (d.durum === "HATA") return { retli: false, bayt: null };
      await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error("çıktı işi zaman aşımı");
  }
  const RAPORLAR: unknown[] = [
    { tur: "maliyet", bas: "2026-05", son: "2026-05", grup: "PERSONEL" }, { tur: "personel", tarih: null }, { tur: "ucret", bas: null, son: null },
    { tur: "izin", bas: "2026-01-01", son: "2026-12-31" }, { tur: "avans", bas: "2026-01-01", son: "2026-12-31" }, { tur: "banka", yil: 2026, ay: 5 },
    { tur: "fis", yil: 2026, ay: 5 }, { tur: "karsilastirma", yil1: 2026, ay1: 4, yil2: 2026, ay2: 5 }, { tur: "turnover", bas: "2026-01", son: "2026-12", grup: "DETAY" },
    { tur: "tazminat", yil: 2026, ay: 5 }, { tur: "karsilik", tarih: "2026-05-31" }, { tur: "demografi", tarih: "2026-05-31" }, { tur: "tesvik", bas: "2026-05", son: "2026-05", grup: "KANUN" },
    { tur: "kalem", bas: "2026-05", son: "2026-05", altTur: "ODEME" }, { tur: "mesaiDevamsizlik", yil: 2026, basAy: 1, sonAy: 12 },
  ];

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql(`INSERT INTO firma (kod, unvan, vergi_no, adres, vergi_dairesi_kodu, telefon, eposta) VALUES ('DZ','Örnek Dosya Firması A.Ş.','1234567890','Deneme Cad. No:1','034250','0 (212) 555 12 34','a@b.com') RETURNING id`))[0].id;
    sA = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no, isveren_istisna_orani) VALUES ($1,'01','Merkez','2 4772 07 07 1234567 034 24 94 000','0.02') RETURNING id", [fA]))[0].id;
    for (const [i, tc] of [M.tc, "10000000247"].entries()) {
      pid.push((await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, meslek_kodu, iban, banka_adi, telefon, eposta, adres, notlar, dogum_yeri, baba_adi, ana_adi)
        VALUES ($1,$2,$3,'Örnek','2026-01-05',3000000,$4,'5223.03',$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [fA, sA, `Personel ${"AB"[i]}`, tc, i === 0 ? M.iban : "TR000000000000000000000002", M.banka, M.tel, M.eposta, M.adres, M.not, M.dogumYeri, M.baba, M.ana]))[0].id);
    }
    await sql(`INSERT INTO icra_dosyasi (personel_id, tur, baslangic, alacakli, dosya_no, icra_dairesi, toplam_borc_kurus, aylik_tutar_kurus, aciklama) VALUES ($1,'HACİZ','2026-01',$2,$3,$4,100000,50000,$5)`, [pid[0], M.alacakli, M.dosya, M.daire, M.not]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = json(await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola }));
    await http("POST", "/api/ben/parola", g.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = json(await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).belirtec;
    expect((await http("POST", "/api/kilit", admin, { firmaId: fA, yil: 2026, ay: 5 })).durum).toBe(200);
    const pt = { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} };
    expect((await rpc(admin, "bordro:puantajKaydet", fA, 2026, 5, pid.map((id) => ({ personelId: id, puantaj: pt })))).durum).toBe(200);
  }, 120_000);
  afterAll(async () => {
    isci.durdur(); await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("RAPOR MERKEZİ: yönetici işaretleri görür; tek eksik izinli kullanıcı o korumanın işaretini hiçbir rapor türünde görmez", async () => {
    let yoneticiGorur = 0;
    for (const r of RAPORLAR) {
      const x = await rpc(admin, "rapor:getir", fA, r);
      expect(x.durum, `${JSON.stringify(r)} ${x.bayt.toString().slice(0, 200)}`).toBe(200);
      if (TUMU.some((m) => x.bayt.toString("utf8").includes(m))) yoneticiGorur++;
    }
    expect(yoneticiGorur, "yönetici raporlarda işaret görmeli (tarama çalışıyor)").toBeGreaterThan(1);
    const sizan: string[] = [];
    for (const [eksik, isaretler] of Object.entries(TEK_IZIN)) {
      const b = await eksikKullanici(eksik);
      for (const r of RAPORLAR) {
        const x = await rpc(b, "rapor:getir", fA, r);
        const metin = x.bayt.toString("utf8");
        for (const i of isaretler) if (metin.includes(i)) sizan.push(`[-${eksik}] rapor ${(r as { tur: string }).tur} → ${i}`);
      }
    }
    expect(sizan).toEqual([]);
  }, 180_000);

  it.skipIf(!uvVar)("ÇIKTI DOSYALARI (PDF/Excel/XML) ve muhasebe Excel'leri: tek eksik izinli kullanıcının dosyasında o korumanın işareti yok", async () => {
    const TURLER: Array<[string, string, unknown?]> = [
      ["dokum", "pdf"], ["dokum", "xlsx"], ["pusula", "pdf", { personelIdler: [pid[0]] }], ["icmal-sgk", "pdf"], ["icmal-sgk", "xlsx"], ["icmal-muhtasar", "xlsx"], ["icmal-maliyet", "xlsx"],
      ["banka", "pdf"], ["banka", "xlsx"], ["aphb-xml", "xml", { subeId: sA }], ["muhsgk-xml", "xml"],
    ];
    // Kontrol: yönetici dosyalarında işaretler var (taramanın çalıştığı kanıtı)
    let gorulen = 0; const gorulenIsaret = new Set<string>();
    for (const [tur, bicim, sec] of TURLER) {
      const o = await ciktiAl(admin, tur, bicim, sec);
      expect(o.bayt, `yönetici ${tur}.${bicim}`).not.toBeNull();
      const t = dosyaMetni(o.bayt!, `${tur}.${bicim}`);
      if (TUMU.some((m) => t.includes(m))) gorulen++;
      for (const m of TUMU) if (t.includes(m)) gorulenIsaret.add(m);
    }
    expect(gorulen, "yönetici dosyalarında işaret görünmeli").toBeGreaterThan(2);
    expect([...gorulenIsaret], "TC ve IBAN dosyalarda gerçekten bulunuyor (tarama körlemesine boş geçmiyor)").toEqual(expect.arrayContaining([M.tc, M.iban]));
    const sizan: string[] = [];
    for (const [eksik, isaretler] of Object.entries(TEK_IZIN)) {
      const b = await eksikKullanici(eksik);
      for (const [tur, bicim, sec] of TURLER) {
        const o = await ciktiAl(b, tur, bicim, sec);
        if (o.retli || !o.bayt) continue;   // reddedildi: sızıntı yok
        const t = dosyaMetni(o.bayt, `${tur}.${bicim}`);
        for (const i of isaretler) if (t.includes(i)) sizan.push(`[-${eksik}] ${tur}.${bicim} → ${i}`);
      }
      for (const kanal of ["muhasebe:aylikExcel", "muhasebe:yillikExcel"]) {
        const x = await rpc(b, kanal, fA, 2026, ...(kanal.includes("aylik") ? [5] : []));
        const j = json(x);
        if (x.durum !== 200 || !j?.sonuc?.veri) continue;
        const t = dosyaMetni(Buffer.from(j.sonuc.veri, "base64"), kanal);
        for (const i of isaretler) if (t.includes(i)) sizan.push(`[-${eksik}] ${kanal} → ${i}`);
      }
    }
    expect(sizan).toEqual([]);
  }, 900_000);
  it("BELGE (Word/PDF) şablon verisi: iletişim, doğum/aile ve icra alanları ilgili izin yoksa boş gelir; izinli kullanıcıda dolu", async () => {
    const kimlik = (izinler: string[]): Kimlik => ({ kullaniciId: 1, kullaniciAdi: "x", adSoyad: "x", rol: "X", izinler: new Set(izinler), tumFirmalar: true, firmalar: new Set(), oturumId: 1, csrf: "", parolaDegistirmeli: false });
    const icraId = (await sql("SELECT id FROM icra_dosyasi LIMIT 1"))[0].id;
    const tam = await belgeVerisi(havuz, pid[0]!, { icraId }, kimlik(["alan.iletisim", "alan.dogum", "alan.icra", "alan.tc"]));
    const t = JSON.stringify(tam);
    for (const m of [M.tel, M.eposta, M.adres, M.dogumYeri, M.baba, M.ana, M.alacakli, M.dosya, M.daire]) expect(t, `izinli kullanıcı ${m}`).toContain(m);
    const bos = await belgeVerisi(havuz, pid[0]!, {}, kimlik(["alan.tc"]));
    const b = JSON.stringify(bos);
    for (const m of [M.tel, M.eposta, M.adres, M.dogumYeri, M.baba, M.ana]) expect(b, `izinsiz kullanıcı ${m}`).not.toContain(m);
    await expect(belgeVerisi(havuz, pid[0]!, { icraId }, kimlik(["alan.tc"]))).rejects.toMatchObject({ kod: "izin-yok" });
  });
});
