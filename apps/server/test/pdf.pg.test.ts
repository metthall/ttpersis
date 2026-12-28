import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { PythonIsci } from "../src/cikti/isci.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PYTHON = fileURLToPath(new URL("../../../python", import.meta.url));
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("PDF araçları (birleştir / böl) — gerçek PostgreSQL + gerçek Python işçisi", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const isci = new PythonIsci();
  const sema = `t_pdf_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  /** n sayfalık boş PDF (pypdf ile). */
  function pdfUret(sayfa: number): Buffer {
    const dir = mkdtempSync(join(tmpdir(), "hrpdft-"));
    try {
      const yol = join(dir, "x.pdf");
      const kod = `import sys\nfrom pypdf import PdfWriter\nw=PdfWriter()\nfor _ in range(int(sys.argv[2])): w.add_blank_page(200,200)\nw.write(open(sys.argv[1],'wb'))`;
      execFileSync("uv", ["run", "--quiet", "python", "-c", kod, yol, String(sayfa)], { cwd: PYTHON });
      return readFileSync(yol);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  function pdfSayfa(bayt: Buffer): number {
    const dir = mkdtempSync(join(tmpdir(), "hrpdft-"));
    try {
      const yol = join(dir, "y.pdf"); writeFileSync(yol, bayt);
      return Number(execFileSync("uv", ["run", "--quiet", "python", "-c", "import sys\nfrom pypdf import PdfReader\nprint(len(PdfReader(sys.argv[1]).pages))", yol], { cwd: PYTHON, encoding: "utf8" }).trim());
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  function zipAdlar(bayt: Buffer): string[] {
    const dir = mkdtempSync(join(tmpdir(), "hrpdft-"));
    try {
      const yol = join(dir, "z.zip"); writeFileSync(yol, bayt);
      return JSON.parse(execFileSync("uv", ["run", "--quiet", "python", "-c", "import sys,zipfile,json\nprint(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))", yol], { cwd: PYTHON, encoding: "utf8" }));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  async function yukle(bearer: string, ad: string, icerik: Buffer): Promise<{ durum: number; yol: string }> {
    const r = await fetch(`${taban}/api/yukle?amac=pdf&ad=${encodeURIComponent(ad)}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: new Uint8Array(icerik) });
    const j = await r.json().catch(() => ({}));
    return { durum: r.status, yol: `yukleme:${j.id}` };
  }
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pdf.goruntule", "GORUNTULEYICI");
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); isci.durdur(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("bilgi, birleştir ve böl çalışır; kötü girdi ve sahte PDF reddedilir", async () => {
    const a = await yukle(admin, "Belge A.pdf", pdfUret(2)), b = await yukle(admin, "Belge B.pdf", pdfUret(3));
    expect([a.durum, b.durum]).toEqual([201, 201]);
    expect((await rpc(admin, "pdf:bilgi", a.yol)).json.sonuc).toEqual({ sayfa: 2, sifreli: false });

    const bir = (await rpc(admin, "pdf:birlestir", [a.yol, b.yol])).json.sonuc;
    expect(bir).toMatchObject({ mime: "application/pdf", sayfa: 5 });
    expect(pdfSayfa(Buffer.from(bir.veri, "base64"))).toBe(5);

    const bol = (await rpc(admin, "pdf:bol", b.yol, "1-2, 3")).json.sonuc;
    expect(bol.mime).toBe("application/zip");
    expect(bol.dosyalar).toEqual(["Belge B_1.pdf", "Belge B_2.pdf"]);
    expect(zipAdlar(Buffer.from(bol.veri, "base64")).sort()).toEqual(["Belge B_1.pdf", "Belge B_2.pdf"]);
    const hepsi = (await rpc(admin, "pdf:bol", b.yol, "")).json.sonuc;     // boş = her sayfa ayrı
    expect(hepsi.dosyalar).toHaveLength(3);

    expect((await rpc(admin, "pdf:birlestir", [a.yol])).json.hata).toBe("gecersiz-girdi");          // en az iki
    expect((await rpc(admin, "pdf:birlestir", [a.yol, "C:/gizli.pdf"])).json.hata).toBe("gecersiz-girdi");   // yol yok, yalnız yükleme kimliği
    expect((await rpc(admin, "pdf:bol", b.yol, "9-12")).json.hata).toBe("gecersiz-girdi");          // belge dışı aralık
    const sahte = await fetch(`${taban}/api/yukle?amac=pdf&ad=sahte.pdf`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": "5" }, body: Buffer.from("MZ...!") .subarray(0, 5) });
    expect(sahte.status).toBe(415);
    expect((await yukle(admin, "kitap.docx", pdfUret(1))).durum).toBe(415);                                    // uzantı
  }, 180_000);

  it("başkasının yüklemesi kullanılamaz; yetki; denetim izi", async () => {
    const a = await yukle(admin, "Gizli.pdf", pdfUret(1)), b = await yukle(admin, "Gizli2.pdf", pdfUret(1));
    const diger = await kullanici("pdf.diger", "BORDRO_SORUMLUSU");
    const r = await rpc(diger, "pdf:birlestir", [a.yol, b.yol]);
    expect(r.durum).toBeGreaterThanOrEqual(400);
    expect(r.json.sonuc).toBeUndefined();
    // görüntüleyici (personel.oku var) kendi yüklemesiyle kullanabilir
    const g = await yukle(goruntuleyici, "Benim.pdf", pdfUret(2));
    expect((await rpc(goruntuleyici, "pdf:bilgi", g.yol)).json.sonuc.sayfa).toBe(2);
    const kayit = (await havuz.query("SELECT olay FROM denetim_izi WHERE olay IN ('PDF_BIRLESTIRILDI','PDF_BOLUNDU')")).rows;
    expect(kayit.length).toBeGreaterThanOrEqual(2);
  }, 120_000);
});
