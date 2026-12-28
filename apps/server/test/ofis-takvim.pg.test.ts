import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { denemeSonu, type OfisTakvimOgesi } from "../src/rpc/ofis-takvim.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const ARALIK = { bas: "2027-03-01", son: "2027-03-31" };

describe("denemeSonu", () => {
  it("işe giriş + 2 ay (ay sonuna taşmaz)", () => {
    expect(denemeSonu("2027-01-05")).toBe("2027-03-05");
    expect(denemeSonu("2026-12-31")).toBe("2027-02-28");
    expect(denemeSonu("2027-06-30")).toBe("2027-08-30");
  });
});

describe.skipIf(!process.env.TT_PG_PASSWORD)("Ofis Araçları > Takvim (tek takvimin bütünü) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_ofistk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sonuc = (j: any) => j?.sonuc ?? j;
  async function kullanici(ad: string, rol: string, firmalar: number[]) {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return { belirtec: (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string, id: o.json.id as number };
  }
  const takvim = async (b: string): Promise<OfisTakvimOgesi[]> => { const r = await rpc(b, "takvim:ofis", ARALIK); expect(r.durum, JSON.stringify(r.json)).toBe(200); return sonuc(r.json); };
  const basliklar = (l: OfisTakvimOgesi[]) => l.map((x) => x.baslik);
  let A = { belirtec: "", id: 0 }, B = { belirtec: "", id: 0 }, C = { belirtec: "", id: 0 };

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
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    const rol = async (kod: string, izinler: string[]) => {
      const grup = await http("POST", "/api/izin-gruplari", admin, { ad: `Grup ${kod}`, izinler: Object.fromEntries(izinler.map((i) => [i, "ver"])) });
      expect((await http("POST", "/api/roller", admin, { kod, ad: kod, gruplar: [grup.json.id] })).durum).toBe(201);
    };
    await rol("OFISA", ["firma.oku", "calisma.oku", "takvim.oku", "takvim.yaz", "izin.oku", "personel.oku", "alan.dogum"]);
    await rol("OFISB", ["firma.oku", "calisma.oku", "takvim.oku"]);
    await rol("OFISC", ["firma.oku", "takvim.oku", "izin.oku", "personel.oku"]);
    A = await kullanici("ofis.a", "OFISA", [fA]);
    B = await kullanici("ofis.b", "OFISB", [fA]);
    C = await kullanici("ofis.c", "OFISC", [fB]);
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    const p = (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, dogum_tarihi) VALUES ($1,$2,'Deniz','Örnek','2027-01-05',4000050,'10000000146','1990-03-15') RETURNING id`, [fA, sube]))[0].id;
    await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,'YILLIK','2027-03-10','2027-03-12',3)", [p]);
  });
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("her takvim:ofis* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("takvim:ofis")).sort()).toEqual(["takvim:ofis", "takvim:ofisKaydet", "takvim:ofisSil"]);
  });

  it("ofis etkinliğini yalnız takvim.yaz olan ekler; okuyan görür ama düzenleyemez", async () => {
    expect((await rpc(B.belirtec, "takvim:ofisKaydet", { baslik: "Yetkisiz", baslangic: "2027-03-02", tumGun: true })).durum).toBe(403);
    const o = await rpc(A.belirtec, "takvim:ofisKaydet", { baslik: "Ofis toplantısı", baslangic: "2027-03-02", tumGun: true });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    const b = (await takvim(B.belirtec)).find((x) => x.baslik === "Ofis toplantısı");
    expect(b?.kaynak).toBe("etkinlik");
    expect(b?.duzenlenebilir).toBe(false);
    expect((await takvim(A.belirtec)).find((x) => x.baslik === "Ofis toplantısı")?.duzenlenebilir).toBe(true);
    expect((await rpc(B.belirtec, "takvim:ofisSil", { id: b!.kayitId })).durum).toBe(403);
  });

  it("kişisel alan etkinliği yalnız sahibine görünür; yönetici dahil kimse göremez", async () => {
    const o = await rpc(A.belirtec, "alan:olustur", { tur: "KISISEL", ad: "A kişisel" });
    const alanId = sonuc(o.json).id;
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId, baslik: "Kişisel gizli not", baslangic: "2027-03-03", tumGun: true })).durum).toBe(200);
    expect((await rpc(A.belirtec, "alan:gorevKaydet", { alanId, baslik: "Kişisel gizli görev", sonTarih: "2027-03-04" })).durum).toBe(200);
    const a = basliklar(await takvim(A.belirtec));
    expect(a).toContain("Kişisel gizli not"); expect(a).toContain("Görev: Kişisel gizli görev");
    for (const b of [admin, B.belirtec]) {
      const l = JSON.stringify(await takvim(b));
      expect(l).not.toContain("Kişisel gizli");
    }
  });

  it("ekip alanı yalnız üyesine görünür (üye olmayan yönetici de görmez)", async () => {
    const o = await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "Ekip X", firmaId: fA });
    const alanId = sonuc(o.json).id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId, uyeler: [{ kullaniciId: A.id, yetki: "DUZENLE" }] })).durum).toBe(200);
    expect((await rpc(A.belirtec, "alan:takvimKaydet", { alanId, baslik: "Ekip toplantısı", baslangic: "2027-03-08", tumGun: true })).durum).toBe(200);
    expect(basliklar(await takvim(A.belirtec))).toContain("Ekip toplantısı");
    expect(basliklar(await takvim(B.belirtec))).not.toContain("Ekip toplantısı");
    expect(basliklar(await takvim(admin))).not.toContain("Ekip toplantısı");
  });

  it("izin, deneme süresi ve doğum günü kullanıcının izinlerine ve firma erişimine göre süzülür", async () => {
    const a = basliklar(await takvim(A.belirtec));
    expect(a.some((t) => t.startsWith("Deniz Örnek · yıllık"))).toBe(true);
    expect(a).toContain("Deneme süresi sonu: Deniz Örnek");
    expect(a).toContain("Doğum günü: Deniz Örnek");
    // B: izin.oku/personel.oku yok → hiçbiri
    expect(JSON.stringify(await takvim(B.belirtec))).not.toContain("Deniz");
    // C: izin+personel var ama firma B → A firmasının personeli görünmez
    expect(JSON.stringify(await takvim(C.belirtec))).not.toContain("Deniz");
  });

  it("doğum günü alan.dogum olmadan görünmez", async () => {
    const grup = await http("POST", "/api/izin-gruplari", admin, { ad: "Dogumsuz", izinler: { "firma.oku": "ver", "takvim.oku": "ver", "personel.oku": "ver" } });
    expect((await http("POST", "/api/roller", admin, { kod: "DOGUMSUZ", ad: "Dogumsuz", gruplar: [grup.json.id] })).durum).toBe(201);
    const D = await kullanici("ofis.d", "DOGUMSUZ", [fA]);
    const l = basliklar(await takvim(D.belirtec));
    expect(l).toContain("Deneme süresi sonu: Deniz Örnek");
    expect(l.some((t) => t.startsWith("Doğum günü"))).toBe(false);
  });

  it("aralık 400 günü aşamaz", async () => {
    expect((await rpc(A.belirtec, "takvim:ofis", { bas: "2027-01-01", son: "2028-12-31" })).durum).toBe(422);
  });
});
