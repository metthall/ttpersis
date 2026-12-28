/**
 * Genel yetki sızıntısı testi: korunan alanlara uydurma "işaret değerleri" yerleştirilir; korunan alan izinlerinin HİÇBİRİNE
 * sahip olmayan (ama tüm .oku izinleri açık) kullanıcı KATALOGDAKİ HER RPC kanalını ve her GET uç noktasını çeşitli argümanlarla çağırır.
 * Hiçbir yanıtta (hata iletileri dahil) işaret değeri geçmemeli. Kanal listesi koddan gelir → sonradan eklenen kanal kendiliğinden kapsanır.
 * Kontrol: yönetici aynı işaretleri GÖRÜR (tarama gerçekten çalışıyor).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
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
import { KATALOG } from "../src/yetki/katalog.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

// Uydurma işaretler (hiçbiri gerçek veri değil). Sayısal olanlar benzersiz ve hiçbir normal tutarla çakışmaz.
const M = {
  ucret: 7771234501, devir: 7771234502, bes_tutar: 7771234503, borc: 7771234504, aylik: 7771234505,
  tc: "90000000XT1", iban: "TR00IBANXMARK1", banka: "BANKAXMARK1",
  tel: "TELXMARK1", eposta: "epostaxmark1@ornek.test", adres: "ADRESXMARK1", not: "NOTXMARK1",
  dogumYeri: "DOGUMYERIXMARK1", baba: "BABAXMARK1", ana: "ANAXMARK1", alacakli: "ALACAKLIXMARK1", dosya: "DOSYAXMARK1", daire: "DAIREXMARK1",
  kan: "KANXMARK1", kara: "KARALISTEXMARK1", sgkSicil: "SGKSICILXMARK1",
};
const SAYISAL = [M.ucret, M.devir, M.bes_tutar, M.borc, M.aylik].map(String);
const METIN = [M.tc, M.iban, M.banka, M.tel, M.eposta, M.adres, M.not, M.dogumYeri, M.baba, M.ana, M.alacakli, M.dosya, M.daire, M.kan, M.kara, M.sgkSicil];
const TUMU = [...SAYISAL, ...METIN];
const ISARETLER_DEGERI = (s: string): string[] => TUMU.filter((m) => s.includes(m));

describe.skipIf(!process.env.TT_PG_PASSWORD)("Yetki sızıntısı taraması — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", kisitli = "";
  const sema = `t_siz_${Date.now().toString(36)}`;
  let fA = 0, pA = 0, kid = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, metin: m, ikili: !(r.headers.get("content-type") ?? "").match(/json|text/) };
  }
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function giris(ad: string, rol: string): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar: [fA], tumFirmalar: false });
    const j = JSON.parse(o.metin);
    const g = JSON.parse((await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: j.geciciParola })).metin);
    await http("POST", "/api/ben/parola", g.belirtec, { eski: j.geciciParola, yeni: PAROLA });
    return JSON.parse((await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).metin).belirtec;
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
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('SZ','Örnek Firma Z A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    kid = (await sql(`INSERT INTO kisi (tc_kimlik_no, ad, soyad, sgk_sicil_no, telefon, eposta, adres, notlar, dogum_yeri, baba_adi, ana_adi, kan_grubu, iban, banka_adi, kara_liste_nedeni)
      VALUES ($1,'Personel Z','Örnek',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [M.tc, M.sgkSicil, M.tel, M.eposta, M.adres, M.not, M.dogumYeri, M.baba, M.ana, M.kan, M.iban, M.banka, M.kara]))[0].id;
    pA = (await sql(`INSERT INTO personel (firma_id, sube_id, kisi_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, sgk_sicil_no, iban, banka_adi, telefon, eposta, adres, notlar,
        dogum_yeri, baba_adi, ana_adi, ise_giris_devir_kurus, bes_uygula, bes_tutar_kurus, bes_sekli)
      VALUES ($1,$2,$3,'Personel Z','Örnek','2025-01-05',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,TRUE,$17,'TUTAR') RETURNING id`,
      [fA, sube, kid, M.ucret, M.tc, M.sgkSicil, M.iban, M.banka, M.tel, M.eposta, M.adres, M.not, M.dogumYeri, M.baba, M.ana, M.devir, M.bes_tutar]))[0].id;
    await sql(`INSERT INTO icra_dosyasi (personel_id, tur, baslangic, alacakli, dosya_no, icra_dairesi, toplam_borc_kurus, aylik_tutar_kurus, icra_iban)
      VALUES ($1,'HACİZ','2026-01',$2,$3,$4,$5,$6,$7)`, [pA, M.alacakli, M.dosya, M.daire, M.borc, M.aylik, M.iban]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = JSON.parse((await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola })).metin);
    await http("POST", "/api/ben/parola", g.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = JSON.parse((await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).metin).belirtec;
    // Denetim izine eski/yeni değer yaz (yönetici güncellemesi): değerler denetim kaydında da bulunur
    const sv = JSON.parse((await http("POST", "/api/rpc/kayit:getir", admin, { a: ["personel", pA] })).metin).sonuc.surum;
    expect((await http("POST", "/api/rpc/kayit:guncelle", admin, { a: ["personel", pA, { surum: sv, telefon: M.tel + "-2", ucret_kurus: M.ucret + 1 }] })).durum).toBe(200);
    // Kısıtlı rol: tüm okuma/çıktı izinleri açık, korunan alan izinleri (alan.*) kapalı
    const izinler: Record<string, "ver"> = {};
    // Yalnız OKUMA ve ÇIKTI izinleri (yazma izinleri verilirse finans:senkronize gibi kanallar türev kayıt üretir; tutarlar finans modülünün
    // ödeme planı verisidir ve bu testin konusu değildir). Korunan alan izinleri (alan.*) kesinlikle verilmez.
    for (const m of KATALOG) if (!m.kod.startsWith("alan.") && (m.kod.endsWith(".oku") || m.kod.startsWith("cikti."))) izinler[m.kod] = "ver";
    const grup = JSON.parse((await http("POST", "/api/izin-gruplari", admin, { ad: "Sızıntı denemesi", izinler })).metin);
    expect((await http("POST", "/api/roller", admin, { kod: "SIZINTI", ad: "Sızıntı", gruplar: [grup.id] })).durum).toBe(201);
    kisitli = await giris("siz.kisitli", "SIZINTI");
  }, 60000);
  const TEK_IZIN: Record<string, string[]> = {
    "alan.tc": [M.tc, M.sgkSicil], "alan.iban": [M.iban, M.banka], "alan.ucret": [String(M.ucret), String(M.devir), String(M.borc), String(M.aylik)],
    "alan.saglik": [M.kan], "alan.iletisim": [M.tel, M.eposta, M.adres], "alan.notlar": [M.not, M.kara],
    "alan.dogum": [M.dogumYeri, M.baba, M.ana], "alan.icra": [M.alacakli, M.dosya, M.daire],
  };
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const ARGLAR = (): unknown[][] => [
    [], [fA], [pA], [kid], [fA, 2026, 1], [fA, 2026], [2026, 1], [{ firmaId: fA }], [{ firmaId: fA, yil: 2026, ay: 1 }], [{ personelId: pA }],
    [{ firmaId: fA, personelId: pA, yil: 2026, ay: 1 }], ["personel", pA], ["kisi", kid], ["icra_dosyasi", 1], [{ q: "Personel", limit: 50 }], ["Personel"], [fA, pA],
    [{ firmaIdler: [fA], yil: 2026, ay: 1 }], [{ tur: "personel", firmaId: fA }],
  ];

  it("yönetici işaretleri görür (tarama gerçekten çalışıyor)", async () => {
    const l = await http("POST", "/api/rpc/kayit:getir", admin, { a: ["personel", pA] });
    expect(ISARETLER_DEGERI(l.metin).length).toBeGreaterThan(8);
    const d = await http("POST", "/api/rpc/kayit:liste", admin, { a: ["icra_dosyasi"] });
    expect(ISARETLER_DEGERI(d.metin)).toContain(M.alacakli);
  });

  it("kısıtlı kullanıcı HİÇBİR RPC kanalı yanıtında (hata dahil) işaret değeri görmez", async () => {
    const sizan: string[] = [];
    let cagri = 0;
    for (const kanal of Object.keys(KANALLAR)) {
      for (const a of ARGLAR()) {
        const r = await http("POST", `/api/rpc/${kanal}`, kisitli, { a });
        cagri++;
        const bulunan = ISARETLER_DEGERI(r.metin);
        if (bulunan.length) sizan.push(`${kanal}(${JSON.stringify(a).slice(0, 60)}) → ${bulunan.join(",")}`);
      }
    }
    expect(cagri).toBeGreaterThan(1000);
    expect(sizan, "sızan kanallar").toEqual([]);
  }, 300000);

  it("TEK EKSİK İZİN: her korunan alan için, yalnız o izni olmayan kullanıcı o alanın işaretini hiçbir kanalda göremez", async () => {
    const sizan: string[] = [];
    for (const [eksik, isaretler] of Object.entries(TEK_IZIN)) {
      const izinler: Record<string, "ver"> = {};
      for (const m of KATALOG) {
        if (m.kod === eksik || m.kod === `${eksik}.degistir`) continue;
        if (m.kod.startsWith("alan.") || m.kod.endsWith(".oku") || m.kod.startsWith("cikti.")) izinler[m.kod] = "ver";
      }
      const ad = eksik.replace("alan.", "");
      const grup = JSON.parse((await http("POST", "/api/izin-gruplari", admin, { ad: `Eksik ${ad}`, izinler })).metin);
      const rol = `EKS_${ad.toUpperCase()}`;
      expect((await http("POST", "/api/roller", admin, { kod: rol, ad: `Eksik ${ad}`, gruplar: [grup.id] })).durum).toBe(201);
      const b = await giris(`siz.eks.${ad}`, rol);
      const tara = (kaynak: string, metin: string): void => { for (const i of isaretler) if (metin.includes(i)) sizan.push(`[-${eksik}] ${kaynak} → ${i}`); };
      for (const kanal of Object.keys(KANALLAR)) {
        for (const a of ARGLAR()) tara(`${kanal}(${JSON.stringify(a).slice(0, 50)})`, (await http("POST", `/api/rpc/${kanal}`, b, { a })).metin);
      }
      const { TABLOLAR } = await import("../src/rpc/kayit.js");
      for (const t of Object.keys(TABLOLAR)) for (const a of [[t], [t, pA], [t, kid], [t, 1]]) for (const kanal of ["kayit:liste", "kayit:getir"]) tara(`${kanal} ${t}`, (await http("POST", `/api/rpc/${kanal}`, b, { a })).metin);
      for (const y of ["/api/denetim", `/api/denetim?tablo=personel&kayitId=${pA}`, "/api/personel", `/api/personel/${pA}`, `/api/personel?q=Personel`, "/api/rapor/personel-ozet", `/api/rapor/personel-ozet?firmaId=${fA}`]) tara(`GET ${y}`, (await http("GET", y, b)).metin);
    }
    expect([...new Set(sizan)]).toEqual([]);
  }, 600000);

  it("kayit:liste / kayit:getir her TABLO için işaret sızdırmaz", async () => {
    const { TABLOLAR } = await import("../src/rpc/kayit.js");
    const sizan: string[] = [];
    for (const t of Object.keys(TABLOLAR)) {
      for (const a of [[t], [t, pA], [t, kid], [t, 1], [t, { personel_id: pA }], [t, { firma_id: fA }]]) {
        for (const kanal of ["kayit:liste", "kayit:getir"]) {
          const r = await http("POST", `/api/rpc/${kanal}`, kisitli, { a });
          const b = ISARETLER_DEGERI(r.metin);
          if (b.length) sizan.push(`${kanal} ${t} ${JSON.stringify(a).slice(0, 50)} → ${b.join(",")}`);
        }
      }
    }
    expect(sizan).toEqual([]);
  }, 120000);

  it("kısıtlı kullanıcı hiçbir GET uç noktasında (denetim izi, rapor, dosya, hata dahil) işaret görmez", async () => {
    const rotalar = [...ciktiRotalari, ...kilitRotalari, ...kimlikRotalari, ...parametreRotalari, ...veriRotalari, ...yetkiRotalari, ...yonetimRotalari, ...yuklemeRotalari];
    const sizan: string[] = [];
    let cagri = 0;
    for (const r of rotalar) {
      if (r.yontem !== "GET") continue;
      const yollar = r.desen.includes(":")
        ? [fA, pA, kid, 1, 2].map((id) => r.desen.replace(/:[a-zA-Z]+/g, String(id)))
        : [r.desen];
      for (const y of yollar) {
        for (const sorgu of ["", `?firmaId=${fA}&yil=2026&ay=1&limit=500`, "?q=Personel", `?personelId=${pA}&tablo=personel&kayitId=${pA}`]) {
          const x = await http("GET", `${y}${sorgu}`, kisitli);
          cagri++;
          if (x.ikili) continue;
          const b = ISARETLER_DEGERI(x.metin);
          if (b.length) sizan.push(`GET ${y}${sorgu} → ${b.join(",")} :: ${x.metin.slice(Math.max(0, x.metin.indexOf(b[0]!) - 160), x.metin.indexOf(b[0]!) + 60)}`);
        }
      }
    }
    expect(cagri).toBeGreaterThan(50);
    expect(sizan).toEqual([]);
  }, 120000);
});
