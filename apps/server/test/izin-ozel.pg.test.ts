import { rolIzinleri } from "./yetki-yardimci.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, ekle as sqliteEkle, yillikIzinDurumlari as sqliteYillik, izinGunuOner as sqliteOner } from "@bordro/db";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";

/** Uydurma ama algoritmaya uyan TC üretir (gerçek kişi değildir). */
function tcUret(n: number): string {
  const d = [1, ...String(n).padStart(8, "0").split("").map(Number)];
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!, cift = d[1]! + d[3]! + d[5]! + d[7]!;
  d.push(((tek * 7 - cift) % 10 + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}

describe.skipIf(!process.env.TT_DB_PASSWORD)("İzin & avans özel kanalları — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_izn_${Date.now().toString(36)}`;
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("EŞİTLİK: izin:yillik (hak/devir/kullanılan), izin:gunOner, izin:liste, avans:liste SQLite ile aynı; yetki ve firma yalıtımı", async () => {
    const klasor = mkdtempSync(join(tmpdir(), "bordro-izn-"));
    const vt = new Veritabani(join(klasor, "i.db"), { kullanici: "test" });
    try {
      vt.migrasyonUygula();
      const f = sqliteEkle(vt, "firma", { kod: "KX", unvan: "Örnek Firma X A.Ş." });
      const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez X" });
      const kisiler = [
        { ad: "Personel A", ise: "2018-03-15", dogum: "1990-05-01", devirGun: 0, devirT: null as string | null },
        { ad: "Personel B", ise: "2010-02-29".replace("02-29", "02-28"), dogum: "1972-11-20", devirGun: 6, devirT: "2024-01-01" },
        { ad: "Personel C", ise: "2025-06-01", dogum: null as string | null, devirGun: 0, devirT: null },
      ];
      const pid: number[] = [], sid: number[] = [];
      for (const k of kisiler) {
        pid.push((await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, dogum_tarihi, ucret_kurus, yillik_izin_devir_gun, yillik_izin_devir_tarihi) VALUES ($1,$2,$3,'Örnek',$4,$5,100,$6,$7) RETURNING id`, [fX, sX, k.ad, k.ise, k.dogum, k.devirGun, k.devirT]))[0].id);
        sid.push(sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: k.ad, soyad: "Örnek", ise_giris: k.ise, dogum_tarihi: k.dogum, ucret_kurus: 100, yillik_izin_devir_gun: k.devirGun, yillik_izin_devir_tarihi: k.devirT }));
      }
      const izinler = [[0, "YILLIK", "2026-03-02", "2026-03-06", 5], [0, "YILLIK", "2025-07-01", "2025-07-03", 3], [1, "YILLIK", "2026-01-12", "2026-01-14", 3], [1, "YILLIK", "2023-05-01", "2023-05-02", 2], [0, "RAPOR", "2026-12-28", "2027-01-03", 7]] as const;
      for (const [i, tur, b, e, gun] of izinler) {
        await sql("INSERT INTO personel_izni (personel_id, tur, baslangic, bitis, gun) VALUES ($1,$2,$3,$4,$5)", [pid[i], tur, b, e, gun]);
        sqliteEkle(vt, "izin", { personel_id: sid[i]!, tur, baslangic: b, bitis: e, gun });
      }
      for (const [i, t, k, ucret] of [[0, "2026-02-10", "2026-02", 150000], [2, "2026-05-05", "2026-05", 90000]] as const) {
        await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi) VALUES ($1,$2,$3,$4)", [pid[i], t, ucret, k]);
        sqliteEkle(vt, "avans", { personel_id: sid[i]!, tarih: t, tutar_kurus: ucret, kesinti_donemi: k });
      }
      // yıllık izin durumu: farklı tarihler (yıldönümü sınırı, artık yıl, devir tarihi)
      for (const tarih of ["2026-03-14", "2026-03-15", "2026-12-31", "2024-06-01", "2027-02-28"]) {
        const p = (await rpc(admin, "izin:yillik", fX, tarih)).json.sonuc as any[];
        const q = sqliteYillik(vt, f, tarih);
        expect(p.length).toBe(q.length);
        for (const y of q) {
          const x = p.find((r) => r.ad === y.ad)!;
          for (const alan of ["baslangic", "kidemYili", "devirGun", "hakEdilen", "kullanilan", "kalan", "sonrakiHakTarihi", "sonrakiHakGun"] as const)
            expect(x[alan], `${tarih} ${y.ad} ${alan}`).toEqual((y as any)[alan]);
        }
      }
      // tek personel süzgeci
      expect(((await rpc(admin, "izin:yillik", fX, "2026-12-31", pid[1])).json.sonuc as any[]).map((x) => x.ad)).toEqual(["Personel B"]);
      // gün önerisi
      for (const [tur, b, e] of [["YILLIK", "2026-03-02", "2026-03-08"], ["RAPOR", "2026-03-02", "2026-03-08"], ["YILLIK", "2026-04-22", "2026-05-02"], ["YILLIK", "2026-03-08", "2026-03-02"]] as const) {
        const r = await rpc(admin, "izin:gunOner", tur, b, e);
        expect(r.json.sonuc, `${tur} ${b} ${e}`).toBe(sqliteOner(tur, b, e));
      }
      expect((await rpc(admin, "izin:gunOner", "YILLIK", "2026-3-2", "2026-03-08")).durum).toBe(422);
      // liste: yıl kesişimi (28 Aralık–3 Ocak raporu iki yılda da görünür)
      const l26 = (await rpc(admin, "izin:liste", fX, 2026)).json.sonuc as any[];
      const l27 = (await rpc(admin, "izin:liste", fX, 2027)).json.sonuc as any[];
      expect(l26.map((x) => x.tur + x.baslangic)).toEqual(vt.tum<any>("SELECT i.tur, i.baslangic FROM izin i JOIN personel p ON p.id=i.personel_id WHERE p.firma_id=:f AND i.baslangic<='2026-12-31' AND i.bitis>='2026-01-01' ORDER BY i.baslangic DESC, p.ad, p.soyad", { f }).map((x: any) => x.tur + x.baslangic));
      expect(l27).toHaveLength(1); expect(l27[0]).toMatchObject({ tur: "RAPOR", gun: 7, ad: "Personel A" });
      const av = (await rpc(admin, "avans:liste", fX, 2026)).json.sonuc as any[];
      expect(av.map((x) => [x.kesinti_donemi, x.tutar_kurus, x.tarih])).toEqual(vt.tum<any>("SELECT kesinti_donemi, tutar_kurus, tarih FROM avans ORDER BY kesinti_donemi DESC, tarih DESC").map((x: any) => [x.kesinti_donemi, x.tutar_kurus, x.tarih]));
      // yetki: alan.ucret yoksa avans tutarı gizli; firma yalıtımı; rol; oturumsuz; geçersiz girdi
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('SAYMAN','Sayman',FALSE) ON CONFLICT DO NOTHING");
      await rolIzinleri(havuz, "SAYMAN", ["firma.oku", "bordro.oku"]);
      const say = await kullanici("izn.say", "SAYMAN", [fX]);
      expect(((await rpc(say, "avans:liste", fX, 2026)).json.sonuc as any[]).every((x) => x.tutar_kurus === null)).toBe(true);
      expect((await rpc(say, "izin:liste", fX, 2026)).durum).toBe(200);
      const by = await kullanici("izn.by", "BORDRO_SORUMLUSU", [fY]);
      for (const [kanal, ...args] of [["izin:liste", fX, 2026], ["avans:liste", fX, 2026], ["izin:yillik", fX, "2026-12-31"]] as const) {
        const r = await rpc(by, kanal, ...args);
        expect(r.durum, kanal).toBe(403); expect(r.json.hata).toBe("firma-izni-yok");
      }
      expect((await rpc(by, "izin:liste", fY, 2026)).json.sonuc).toEqual([]);
      // Tüm firmalar (firmaId null): bağlam alanları gelir; firma kapsamlı kullanıcı yalnız kendi firmasını görür
      const tum26 = (await rpc(admin, "izin:liste", null, 2026)).json.sonuc as any[];
      expect(tum26.length).toBe(l26.length);
      expect(tum26[0]).toMatchObject({ firma_kod: expect.any(String), sube_kod: "01" });
      expect(((await rpc(admin, "avans:liste", null, 2026)).json.sonuc as any[]).length).toBe(av.length);
      expect(((await rpc(admin, "izin:yillik", null, "2026-12-31")).json.sonuc as any[]).length).toBeGreaterThanOrEqual(3);
      for (const kanal of ["izin:liste", "avans:liste"]) expect((await rpc(by, kanal, null, 2026)).json.sonuc, kanal).toEqual([]);
      expect((await rpc(by, "izin:yillik", null, "2026-12-31")).json.sonuc).toEqual([]);
      await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('YOKRAPOR','Yok',FALSE) ON CONFLICT DO NOTHING");
      const yok = await kullanici("izn.yok", "YOKRAPOR", [fX]);
      expect((await rpc(yok, "izin:liste", fX, 2026)).json.hata).toBe("izin-yok");
      expect((await rpc(yok, "izin:liste", null, 2026)).json.hata).toBe("izin-yok");
      expect((await rpc(yok, "izin:gunOner", "YILLIK", "2026-03-02", "2026-03-08")).json.hata).toBe("izin-yok");
      expect((await rpc(admin, "izin:liste", fX, "2026")).durum).toBe(422);
      expect((await rpc(admin, "izin:liste", -1, 2026)).durum).toBe(422);
      expect((await http("POST", "/api/rpc/izin:liste", undefined, { a: [fX, 2026] })).durum).toBe(401);
    } finally { vt.kapat(); rmSync(klasor, { recursive: true, force: true }); }
  });
});
