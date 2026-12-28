import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { ZirveKarsilastirmaVerisi } from "@bordro/db/tipler";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";
const TC = "16000000490"; // uydurma

describe.skipIf(!process.env.TT_PG_PASSWORD)("Zirve karşılaştırma: iki firma iç içe (Tüm firmalar / tek firma nedeni)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_zck_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  let sahte: ZirveKarsilastirmaVerisi;
  const isci = { cagir: async () => sahte, durdur: () => undefined } as never;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  const rpc = async (kanal: string, ...a: unknown[]) => {
    const r = await http("POST", `/api/rpc/${kanal}`, admin, { a });
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200);
    return r.json.sonuc;
  };
  async function yukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=zirve&ad=z.xlsx&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    return `yukleme:${(await r.json()).id}`;
  }
  const kisiAy = (donem: string, subeKodu: string) => ({
    tc: TC, donem, subeKodu, iseGiris: "2026-07-01", grup: "NORMAL", ucret: 3303000, devir: 0, auDevir: 0, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} },
    zirve: { brutToplam: 3996024, netOdenecek: 3303001 },
  });

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('FA','Örnek Firma A') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('FB','Örnek Firma B') RETURNING id"))[0].id;
    const sA = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'5','Merkez A','1') RETURNING id", [fA]))[0].id;
    const sB = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'7','Merkez B','2') RETURNING id", [fB]))[0].id;
    const kisi = (await sql("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ($1,'Personel G','Örnek') RETURNING id", [TC]))[0].id;
    // eski firmada kapanmış, yeni firmada 01.07.2026'da açılmış kart (kıdem eski tarihte kalır)
    await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, cikis_nedeni, ucret_kurus, tc_kimlik_no, kisi_id, kidem_baslangic)
      VALUES ($1,$2,'Personel G','Örnek','2025-08-04','2026-06-30','22',3303000,$3,$4,'2025-08-04')`, [fA, sA, TC, kisi]);
    await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, kisi_id, kidem_baslangic)
      VALUES ($1,$2,'Personel G','Örnek','2026-07-01',3303000,$3,$4,'2025-08-04')`, [fB, sB, TC, kisi]);
    const ilk = (await ilkYoneticiOlustur(havuz, AYAR))!;
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: ilk.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: PAROLA })).json.belirtec;
    sahte = { dosya: "uydurma.xlsx", donemler: ["2026-05", "2026-12"], alanlar: ["brutToplam", "netOdenecek"], puantajli: true, uyarilar: [],
      satirlar: [kisiAy("2026-05", "5"), kisiAy("2026-12", "7")] };
  }, 120_000);
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  const sec = { bas: "2026-05", son: "2026-12", toleransKurus: 100 };

  it("Tüm firmalar: her ay o ay açık kartı olan firmayla eşleşir, satırda firma ve ad yazar", async () => {
    const ozet = await rpc("zirve:oku", await yukle());
    const s = await rpc("zirve:karsilastir", null, ozet.anahtar, sec);
    const satirlar = s.tablo.satirlar as Array<Record<string, string | null>>;
    expect(satirlar.map((x) => [x.donem, x.firma, x.durum === "YALNIZ ZİRVE" ? "YALNIZ ZİRVE" : "ESLESTI"])).toEqual([["2026-05", "FA", "ESLESTI"], ["2026-12", "FB", "ESLESTI"]]);
    expect(satirlar.every((x) => x.personel === "Personel G Örnek")).toBe(true);
    expect(s.tablo.kolonlar.some((k: { alan: string }) => k.alan === "firma")).toBe(true);
  });

  it("Tek firma (eski firma): kişi o ay başka firmada çalışıyorsa satır bu firmanın listesinde çıkmaz, nedeni uyarıda yazar; açık kart eşleşmesi bozulmaz", async () => {
    const ozet = await rpc("zirve:oku", await yukle());
    const s = await rpc("zirve:karsilastir", fA, ozet.anahtar, sec);
    const satirlar = s.tablo.satirlar as Array<Record<string, string | null>>;
    expect(satirlar.find((x) => x.donem === "2026-12")).toBeUndefined();
    expect(satirlar.find((x) => x.donem === "2026-05")!.durum).not.toBe("YALNIZ ZİRVE");
    expect((s.tablo.uyarilar as string[]).join(" ")).toMatch(/başka firmada çalıştığı için/);
    // diğer firma (FB) seçilince Mayıs satırı onun listesinde yok (o ay FA'da), Aralık satırı eşleşir
    const sB = await rpc("zirve:karsilastir", fB, ozet.anahtar, sec);
    const lB = sB.tablo.satirlar as Array<Record<string, string | null>>;
    expect(lB.find((x) => x.donem === "2026-05")).toBeUndefined();
    expect(lB.find((x) => x.donem === "2026-12")!.durum).not.toBe("YALNIZ ZİRVE");
    // seçili firmada gerçekten ayrılmış, başka yerde de çalışmayan kişi eskisi gibi listelenir
    await sql("UPDATE personel SET ise_giris = '2027-02-01' WHERE firma_id = $1", [fB]);
    const s2 = await rpc("zirve:karsilastir", fA, ozet.anahtar, sec);
    expect((s2.tablo.satirlar as Array<Record<string, string | null>>).find((x) => x.donem === "2026-12")!.neden).toBe("Kartta çıkış tarihi bu aydan önce");
  });
});
