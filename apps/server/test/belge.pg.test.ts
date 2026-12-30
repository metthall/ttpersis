import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { PythonIsci, type Isci } from "../src/cikti/isci.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PYTHON = fileURLToPath(new URL("../../../python", import.meta.url));
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Belgeler (şablon, belge üretme, özlük) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", sorumluA = "", sorumluB = "";
  const sema = `t_blg_${Date.now().toString(36)}`;
  // gerçek Python işçisi; pdfBozuk iken PDF çevirmesi başarısız sayılır (sunucuda Word/LibreOffice yok durumu)
  const gercek = new PythonIsci();
  let pdfBozuk = false;
  const isci: Isci = {
    cagir: (y, p, t) => (y === "belge.doldur" && pdfBozuk && (p as { pdf?: boolean })?.pdf ? Promise.reject(new Error("pdf cevirici yok")) : gercek.cagir(y, p, t)) as never,
    durdur: () => gercek.durdur(),
  };
  let fA = 0, fB = 0, pA = 0, pB = 0;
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

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan, vergi_no) VALUES ('PA','Örnek Firma A A.Ş.','1234567890') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    const ekle = async (ad: string, tc: string) => (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, gorev) VALUES ($1,$2,$3,'X','2025-01-05',4000050,$4,'Garson') RETURNING id`, [fA, sube, ad, tc]))[0].id;
    pA = await ekle("Personel A", "10000000146"); pB = await ekle("Personel B", "10000000278");
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("blg.goruntule", "GORUNTULEYICI", [fA]);
    sorumluA = await kullanici("blg.sorumluA", "BORDRO_SORUMLUSU", [fA]);
    sorumluB = await kullanici("blg.sorumluB", "BORDRO_SORUMLUSU", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  async function yukle(bearer: string, amac: string, ad: string, icerik: Buffer, firma: number | null): Promise<string> {
    const r = await fetch(`${taban}/api/yukle?amac=${amac}&ad=${encodeURIComponent(ad)}${firma ? `&firmaId=${firma}` : ""}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-length": String(icerik.length) }, body: new Uint8Array(icerik) });
    expect(r.status, await r.clone().text()).toBe(201);
    return `yukleme:${(await r.json()).id}`;
  }
  async function indir(bearer: string, yol: string) {
    const r = await fetch(`${taban}${yol}`, { headers: { authorization: `Bearer ${bearer}` } });
    return { durum: r.status, bayt: Buffer.from(await r.arrayBuffer()) };
  }
  /** docx/zip içindeki metin ve dosya adlarını Python ile okur (içerik doğrulaması). */
  function zipIcerigi(bayt: Buffer): { adlar: string[]; metin: string } {
    const dir = mkdtempSync(join(tmpdir(), "hrblgt-"));
    try {
      const yol = join(dir, "x.zip");
      writeFileSync(yol, bayt);
      const kod = "import sys,zipfile,re,json\nz=zipfile.ZipFile(sys.argv[1])\nad=z.namelist()\nm=''\nfor a in ad:\n  if a=='word/document.xml': m=re.sub(r'<[^>]+>','',z.read(a).decode('utf-8'))\nprint(json.dumps({'adlar':ad,'metin':m}))";
      const c = execFileSync("uv", ["run", "--quiet", "python", "-c", kod.replace(/\\n/g, "\n"), yol], { cwd: PYTHON, encoding: "utf8" });
      return JSON.parse(c);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  it("ŞABLON: örnek şablonlar bir kez yüklenir; ekle/güncelle/alanlar/indir/sil; yetki", async () => {
    const l1 = (await rpc(admin, "sablon:liste", fA)).json;
    expect(l1.sonuc.length).toBeGreaterThanOrEqual(5);
    expect((await rpc(admin, "sablon:liste", fA)).json.sonuc).toHaveLength(l1.sonuc.length);   // ikinci çağrıda çoğalmaz
    const sozlesme = l1.sonuc.find((s: any) => s.tur === "İŞ SÖZLEŞMESİ");
    expect(sozlesme).toBeTruthy();
    // indir → aynı dosyayı yeni şablon olarak yükle
    const d = await indir(admin, `/api/belge/sablon/${sozlesme.id}`);
    expect(d.durum).toBe(200);
    expect(d.bayt.subarray(0, 2).toString()).toBe("PK");
    const y = await yukle(admin, "sablon", "Deneme sablonu.docx", d.bayt, null);
    const e = await rpc(admin, "sablon:ekle", null, y);
    expect(e.durum, JSON.stringify(e.json)).toBe(200);
    const yeniId = e.json.sonuc as number;
    const al = (await rpc(admin, "sablon:alanlar", yeniId)).json.sonuc;
    expect(al.hata).toBeNull();
    expect(al.degiskenler).toContain("personel");
    expect((await rpc(admin, "sablon:guncelle", yeniId, { ad: "Yeni ad", tur: "İBRANAME", aciklama: "x" })).durum).toBe(200);
    const g = (await rpc(admin, "sablon:liste", fA)).json.sonuc.find((s: any) => s.id === yeniId);
    expect(g).toMatchObject({ ad: "Yeni ad", tur: "İBRANAME", aciklama: "x", aktif: 1, firma_id: null });
    expect((await rpc(admin, "sablon:guncelle", yeniId, { tur: "YOK" })).json.hata).toBe("gecersiz-girdi");
    // yetki: bordro sorumlusu şablon yönetemez, listeleyebilir; başka firmanın kullanıcısı firma şablonunu göremez
    expect((await rpc(sorumluA, "sablon:ekle", null, y)).json.hata).toBe("izin-yok");
    expect((await rpc(sorumluA, "sablon:sil", yeniId)).json.hata).toBe("izin-yok");
    expect((await rpc(sorumluA, "sablon:liste", fA)).durum).toBe(200);
    expect((await rpc(sorumluB, "sablon:liste", fA)).json.hata).toBe("firma-izni-yok");
    // docx olmayan dosya reddedilir (içerik imzası)
    const kotu = await fetch(`${taban}/api/yukle?amac=sablon&ad=x.docx`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": "5" }, body: Buffer.from("deneme") .subarray(0, 5) });
    expect(kotu.status).toBe(415);
    // firmaya özel şablon: yalnız o firmanın kullanıcıları görür
    const yf = await yukle(admin, "sablon", "Firma sablonu.docx", d.bayt, null);
    const fid = (await rpc(admin, "sablon:ekle", fA, yf)).json.sonuc as number;
    expect((await rpc(sorumluA, "sablon:liste", fA)).json.sonuc.some((s: any) => s.id === fid)).toBe(true);
    expect((await indir(sorumluB, `/api/belge/sablon/${fid}`)).durum).toBe(403);
    expect((await rpc(admin, "sablon:sil", fid)).durum).toBe(200);
    expect((await rpc(admin, "sablon:sil", yeniId)).durum).toBe(200);
    expect((await rpc(admin, "sablon:sil", yeniId)).json.hata).toBe("bulunamadi");
    const den = await sql("SELECT islem FROM denetim_izi WHERE tablo = 'belge_sablonu' AND kayit_id = $1 ORDER BY id", [yeniId]);
    expect(den.map((x: any) => x.islem)).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
  });

  it("BELGE ÜRETME: tek personel docx, birden çok personel zip; özlüğe ekleme; yetki ve firma kapsamı", async () => {
    const sozlesme = (await rpc(admin, "sablon:liste", fA)).json.sonuc.find((s: any) => s.tur === "İŞ SÖZLEŞMESİ");
    const tek = await rpc(sorumluA, "belge:uret", { sablonId: sozlesme.id, personelIdler: [pA], pdf: false, ozluk: true });
    expect(tek.durum, JSON.stringify(tek.json)).toBe(200);
    const s1 = tek.json.sonuc;
    expect(s1.hatalar).toEqual([]);
    expect(s1.mime).toContain("wordprocessingml");
    expect(s1.dosyaAdi).toMatch(/Personel A X\.docx$/);
    const ic = zipIcerigi(Buffer.from(s1.veri, "base64"));
    expect(ic.metin).toContain("Personel A X");
    expect(ic.metin).toContain("10000000146");
    expect(ic.metin).toContain("40.000,50");
    expect(ic.metin).toContain("Örnek Firma A A.Ş.");
    // özlüğe eklendi
    const oz = (await rpc(sorumluA, "ozluk:liste", pA)).json.sonuc;
    expect(oz).toHaveLength(1);
    expect(oz[0]).toMatchObject({ tur: "ÜRETİLEN BELGE", personel_id: pA });
    const od = await indir(sorumluA, `/api/belge/ozluk/${oz[0].id}`);
    expect(od.durum).toBe(200);
    expect(zipIcerigi(od.bayt).metin).toContain("Personel A X");
    // iki personel → zip (iki docx)
    const cok = await rpc(admin, "belge:uret", { sablonId: sozlesme.id, personelIdler: [pA, pB], pdf: false, ozluk: false });
    expect(cok.durum, JSON.stringify(cok.json)).toBe(200);
    expect(cok.json.sonuc.mime).toBe("application/zip");
    expect(cok.json.sonuc.dosyalar).toHaveLength(2);
    const z = zipIcerigi(Buffer.from(cok.json.sonuc.veri, "base64"));
    expect(z.adlar).toHaveLength(2);
    expect(z.adlar.every((a: string) => a.endsWith(".docx"))).toBe(true);
    expect((await rpc(admin, "ozluk:liste", pB)).json.sonuc).toHaveLength(0);   // ozluk:false
    // yetki: görüntüleyici (alan.tc yok), başka firmanın sorumlusu (firma yetkisi yok), geçersiz istek
    expect((await rpc(goruntuleyici, "belge:uret", { sablonId: sozlesme.id, personelIdler: [pA], pdf: false, ozluk: false })).json.hata).toBe("izin-yok");
    expect((await rpc(sorumluB, "belge:uret", { sablonId: sozlesme.id, personelIdler: [pA], pdf: false, ozluk: false })).json.hata).toBe("firma-izni-yok");
    expect((await rpc(admin, "belge:uret", { sablonId: sozlesme.id, personelIdler: [], pdf: false, ozluk: false })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "belge:uret", { sablonId: 999999, personelIdler: [pA], pdf: false, ozluk: false })).json.hata).toBe("bulunamadi");
    // izin kaydı seçilirse veri sözlüğüne girer; başkasının kaydı reddedilir
    const iz = (await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'YILLIK','2026-07-06','2026-07-10',5) RETURNING id", [pA]))[0].id;
    const izinli = (await rpc(admin, "sablon:liste", fA)).json.sonuc.find((s: any) => s.tur === "İZİN FORMU");
    const iu = await rpc(admin, "belge:uret", { sablonId: izinli.id, personelIdler: [pA], izinId: iz, pdf: false, ozluk: false });
    expect(iu.durum, JSON.stringify(iu.json)).toBe(200);
    expect(zipIcerigi(Buffer.from(iu.json.sonuc.veri, "base64")).metin).toContain("06.07.2026");
    const bos = await rpc(admin, "belge:uret", { sablonId: izinli.id, personelIdler: [pB], izinId: iz, pdf: false, ozluk: false });
    expect(bos.durum).toBe(422);
  }, 120_000);

  it("PDF çevrilemezse belge Word olarak verilir ve uyarı döner", async () => {
    const sozlesme = (await rpc(admin, "sablon:liste", fA)).json.sonuc.find((s: any) => s.tur === "İŞ SÖZLEŞMESİ");
    pdfBozuk = true;
    try {
      const r = await rpc(admin, "belge:uret", { sablonId: sozlesme.id, personelIdler: [pA], pdf: true, ozluk: false });
      expect(r.durum, JSON.stringify(r.json)).toBe(200);
      expect(r.json.sonuc.mime).toContain("wordprocessingml");
      expect(r.json.sonuc.dosyaAdi.endsWith(".docx")).toBe(true);
      expect(r.json.sonuc.hatalar[0]).toContain("PDF'e çevrilemedi");
    } finally { pdfBozuk = false; }
  }, 60_000);

  it("RAPOR ÇIKTISI: rapor:excel ve rapor:pdf tabloyu dosyaya çevirir; yetki ve firma kapsamı denetlenir", async () => {
    const tablo = {
      baslik: "Deneme Raporu", uyarilar: ["Veriler uydurmadır"],
      kolonlar: [{ alan: "ad", baslik: "Ad", tur: "metin" }, { alan: "tutar", baslik: "Tutar", tur: "para" }, { alan: "gizli", baslik: "Gizli", tur: "metin" }],
      satirlar: [{ ad: "Personel A", tutar: "1234.50", gizli: "x" }, { ad: "Personel B", tutar: "10.25", gizli: "y" }],
      toplam: { ad: "TOPLAM", tutar: "1244.75", gizli: null },
    };
    const x = await rpc(admin, "rapor:excel", fA, tablo, ["ad", "tutar"]);
    expect(x.durum, JSON.stringify(x.json)).toBe(200);
    expect(x.json.sonuc.dosyaAdi).toBe("Deneme Raporu.xlsx");
    const xb = Buffer.from(x.json.sonuc.veri, "base64");
    expect(xb.subarray(0, 2).toString()).toBe("PK");
    const dir = mkdtempSync(join(tmpdir(), "hrxl-"));
    writeFileSync(join(dir, "r.xlsx"), xb);
    const oku = execFileSync("uv", ["run", "--quiet", "python", "-c", "import sys,openpyxl;ws=openpyxl.load_workbook(sys.argv[1]).active;print([[c.value for c in r] for r in ws.iter_rows()])", join(dir, "r.xlsx")], { cwd: PYTHON, encoding: "utf8" });
    rmSync(dir, { recursive: true, force: true });
    expect(oku).toContain("Personel A");
    expect(oku).toContain("1234.5");
    expect(oku).not.toContain("'Gizli'"); // seçilmeyen sütun çıktıya girmez
    // Sütun seçilmemişken arayüz üçüncü değeri boş (null) gönderebilir: bütün sütunlar yazılır
    expect((await rpc(admin, "rapor:excel", fA, tablo, null)).durum).toBe(200);
    expect((await rpc(admin, "rapor:pdf", fA, tablo, null)).durum).toBe(200);
    const p = await rpc(admin, "rapor:pdf", null, tablo);
    expect(p.durum, JSON.stringify(p.json)).toBe(200);
    expect(Buffer.from(p.json.sonuc.veri, "base64").subarray(0, 4).toString()).toBe("%PDF");
    expect((await rpc(goruntuleyici, "rapor:excel", fA, tablo)).durum).toBe(200); // rapor.oku yeter
    expect((await rpc(sorumluA, "rapor:pdf", fB, tablo)).durum).toBe(403);       // başka firma
    expect((await rpc(admin, "rapor:excel", fA, { ...tablo, satirlar: "yok" })).durum).toBe(422);
  }, 90_000);

  it("ÖZLÜK: ekle (personel + kişi), listele, indir, güncelle, sil; yetki; büyük/yanlış dosya", async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("uydurma resim")]);
    const y = await yukle(sorumluA, "belge", "kimlik on yuz.png", png, fA);
    const n = await rpc(sorumluA, "ozluk:ekle", pB, "KİMLİK", "2026-10-05", [y]);
    expect(n.json.sonuc).toBe(1);
    const l = (await rpc(sorumluA, "ozluk:liste", pB)).json.sonuc;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ ad: "kimlik on yuz", tur: "KİMLİK", tarih: "2026-10-05", dosya_adi: "kimlik on yuz.png", boyut: png.length, personel_id: pB });
    const d = await indir(sorumluA, `/api/belge/ozluk/${l[0].id}`);
    expect(d.durum).toBe(200);
    expect(d.bayt.equals(png)).toBe(true);
    expect((await rpc(sorumluA, "ozluk:guncelle", l[0].id, { ad: "Kimlik", tarih: "2026-10-06", aciklama: "ön yüz" })).durum).toBe(200);
    expect((await rpc(sorumluA, "ozluk:liste", pB)).json.sonuc[0]).toMatchObject({ ad: "Kimlik", tarih: "2026-10-06", aciklama: "ön yüz" });
    expect((await rpc(sorumluA, "ozluk:guncelle", l[0].id, { tur: "YOK" })).json.hata).toBe("gecersiz-girdi");
    // başkasının yüklediği dosya kullanılamaz
    const baska = await kullanici("blg.sorumluA2", "BORDRO_SORUMLUSU", [fA]);
    expect((await rpc(baska, "ozluk:ekle", pB, "DİĞER", "2026-10-05", [y])).json.hata).toBe("bulunamadi");
    // yetki
    expect((await rpc(goruntuleyici, "ozluk:ekle", pB, "KİMLİK", "2026-10-05", [y])).json.hata).toBe("izin-yok");
    expect((await rpc(goruntuleyici, "ozluk:liste", pB)).durum).toBe(200);
    expect((await rpc(sorumluB, "ozluk:liste", pB)).json.hata).toBe("firma-izni-yok");
    expect((await indir(sorumluB, `/api/belge/ozluk/${l[0].id}`)).durum).toBe(404);
    expect((await rpc(sorumluB, "ozluk:sil", l[0].id)).json.hata).toBe("bulunamadi");
    // kişi kartı özlüğü: kişiye ait belge, kişinin personel kaydı olan firmadan görülür
    const kisi = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000411','Personel C','X') RETURNING id"))[0].id;
    await sql("UPDATE personel SET kisi_id = $1 WHERE id = $2", [kisi, pA]);
    const y2 = await yukle(sorumluA, "belge", "diploma.png", png, fA);
    expect((await rpc(sorumluA, "kisi:ozlukEkle", kisi, "DİPLOMA / SERTİFİKA", "2026-10-05", [y2])).json.sonuc).toBe(1);
    const kl = (await rpc(sorumluA, "kisi:ozlukListe", kisi)).json.sonuc;
    expect(kl).toHaveLength(1);
    expect(kl[0]).toMatchObject({ kisi_id: kisi, personel_id: null });
    // personel listesi, kişiye bağlı belgeleri de içerir (üretilen sözleşme + diploma)
    expect((await rpc(sorumluA, "ozluk:liste", pA)).json.sonuc.map((x: any) => x.tur).sort()).toEqual(["DİPLOMA / SERTİFİKA", "ÜRETİLEN BELGE"].sort());
    expect((await rpc(sorumluB, "kisi:ozlukListe", kisi)).json.hata).toBe("bulunamadi");
    expect((await rpc(sorumluA, "ozluk:sil", l[0].id)).durum).toBe(200);
    expect((await rpc(sorumluA, "ozluk:liste", pB)).json.sonuc).toHaveLength(0);
    const den = await sql("SELECT islem, olay, kullanici, yeni FROM denetim_izi WHERE tablo = 'personel_belgesi' AND kayit_id = $1 AND olay IS NULL ORDER BY id", [l[0].id]);
    expect(den.map((x: any) => x.islem), JSON.stringify(den)).toEqual(["EKLE", "GÜNCELLE", "SİL"]);
    expect((await sql("SELECT 1 FROM denetim_izi WHERE tablo = 'personel_belgesi' AND olay = 'OZLUK_INDIRILDI'")).length).toBeGreaterThan(0);   // indirme de izlenir
    expect(JSON.stringify(den)).not.toContain("uydurma resim");   // içerik denetim izine yazılmaz
  });

  it("ÖZLÜK TAKİBİ: eksik türler; aynı kişinin önceki dönemindeki kimlik sayılır, sözleşme sayılmaz; çıkmış kişi yok; liste ayarı ve yetki", async () => {
    const kisiId = (await sql("INSERT INTO kisi (ad, soyad, tc_kimlik_no) VALUES ('Personel','C','10000000388') RETURNING id"))[0].id;
    const ekle = async (firma: number, cikis: string | null) => {
      const s = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,$2,'Takip','9') RETURNING id", [firma, `T${Math.random().toString(36).slice(2, 7)}`]))[0].id;
      return Number((await sql("INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus) VALUES ($1,$2,$3,'Personel','C',$4,$5,4000000) RETURNING id", [firma, s, kisiId, cikis ? "2024-01-01" : "2025-06-01", cikis]))[0].id);
    };
    const eski = await ekle(fB, "2025-05-31"), yeni = await ekle(fA, null);
    for (const tur of ["KİMLİK", "SÖZLEŞME"]) await sql("INSERT INTO personel_belgesi (kisi_id, personel_id, ad, tur, tarih, dosya_adi, icerik, boyut) VALUES ($1,$2,'x',$3,'2024-01-01','x.pdf','\\x25',1)", [kisiId, eski, tur]);
    const takip = async (firma: number) => (await rpc(admin, "ozluk:takip", firma)).json.sonuc;
    const v = await takip(fA), s = v.satirlar.find((x: any) => x.personelId === yeni);
    expect(v.zorunlu).toEqual(["SÖZLEŞME", "KİMLİK", "SAĞLIK RAPORU"]);
    expect([s.turler, s.eksik]).toEqual([{ "KİMLİK": 1 }, ["SÖZLEŞME", "SAĞLIK RAPORU"]]);
    expect((await takip(fB)).satirlar.some((x: any) => x.personelId === eski)).toBe(false);
    expect((await rpc(sorumluB, "ozluk:takip", fA)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(goruntuleyici, "ozluk:zorunluKaydet", ["KİMLİK"])).durum).toBe(403);
    expect((await rpc(admin, "ozluk:zorunluKaydet", ["YOK"])).durum).toBe(422);
    expect((await rpc(admin, "ozluk:zorunluKaydet", ["KİMLİK"])).durum).toBe(200);
    expect((await takip(fA)).satirlar.find((x: any) => x.personelId === yeni).eksik).toEqual([]);
  });
});
