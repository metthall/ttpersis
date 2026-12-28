import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { AktarimPersonel, ZirveOnizleme } from "@bordro/db/tipler";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { uydurmaTc } from "../src/tasima/tasima.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 1000 };
const PAROLA = "Sifre-Deneme-4471";
const TC = "16000000490"; // uydurma

describe.skipIf(!process.env.TT_PG_PASSWORD)("Zirve aktarımı: Tüm firmalar (firma belirleme, seçtirme, firma başına yazma)", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_zak_${Date.now().toString(36)}`;
  let fA = 0, fB = 0;
  let sahte: ZirveOnizleme;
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
  const rpcHam = (kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, admin, { a });
  const rpc = async (kanal: string, ...a: unknown[]) => {
    const r = await rpcHam(kanal, ...a);
    expect(r.durum, `${kanal}: ${JSON.stringify(r.json)}`).toBe(200);
    return r.json.sonuc;
  };
  async function yukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma")]);
    const r = await fetch(`${taban}/api/yukle?amac=zirve&ad=z.xlsx`, { method: "POST", headers: { authorization: `Bearer ${admin}`, "content-length": String(icerik.length) }, body: icerik });
    return `yukleme:${(await r.json()).id}`;
  }
  const TC1 = uydurmaTc(77100001), TC2 = uydurmaTc(77100002), TC3 = uydurmaTc(77100003); // uydurma, geçerli sağlamalı
  const kisi = (tc: string, ad: string, sube: string): AktarimPersonel => ({
    tc_kimlik_no: tc, ad, soyad: "Örnek", cinsiyet: null, dogum_tarihi: null, dogum_yeri: null,
    ise_giris: "2026-01-01", isten_cikis: null, cikis_nedeni: null, kidem_baslangic: null, grup: "NORMAL",
    ucret_kurus: 3303000, ucret_tipi: "DİĞER", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "05510",
    engelli_derece: null, sube_kod: sube, departman: null, gorev: null, ogrenim: null, telefon: null, adres: null,
    son_donem: "2026-03", aktarim_devir_kurus: 0, aktarim_au_devir_kurus: 0, devir_kaynagi: "2026-03", uyarilar: [],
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
    await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'5','A özel','1'),($1,'1','Ortak A','3'),($2,'1','Ortak B','4')", [fA, fB]);
    const sB = (await sql("SELECT id FROM sube WHERE firma_id = $1 AND kod = '1'", [fB]))[0].id;
    // TC2: yalnız FB'de açık kartı var (şube kodu '1' iki firmada da var → açık karttan çözülür)
    await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel 2','Örnek','2026-01-01',3303000,$3)`, [fB, sB, TC2]);
    const ilk = (await ilkYoneticiOlustur(havuz, AYAR))!;
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: ilk.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ilk.kullaniciAdi, parola: PAROLA })).json.belirtec;
    sahte = {
      dosya: "uydurma.xlsx", donemler: ["2026-03"], sonDonem: "2026-03", baslangic: "2026-04", satirSayisi: 3,
      subeler: [{ kod: "5", personelSayisi: 1, isveren_istisna_orani: "0.02" }, { kod: "1", personelSayisi: 2, isveren_istisna_orani: "0.02" }],
      personeller: [kisi(TC1, "Personel 1", "5"), kisi(TC2, "Personel 2", "1"), kisi(TC3, "Personel 3", "1")],
      uyarilar: [],
    };
  }, 120_000);
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("önizleme: şube eşlemesi ve açık kart firmayı belirler; belirsiz satır firmasız ve seçenekli döner; özet firma başına sayar", async () => {
    const r = await rpc("aktarim:onizle", null, await yukle(), "2026-04", {});
    const by = (tc: string) => r.personeller.find((p: { tc_kimlik_no: string }) => p.tc_kimlik_no === tc);
    expect([by(TC1).firmaKod, by(TC1).firmaKaynagi]).toEqual(["FA", "şube eşlemesi"]);
    expect([by(TC2).firmaKod, by(TC2).firmaKaynagi, by(TC2).personelId !== null]).toEqual(["FB", "o ay açık kart", true]);
    expect(by(TC3).firmaId).toBeNull();
    expect(by(TC3).firmaSecenekleri.map((x: { kod: string }) => x.kod).sort()).toEqual(["FA", "FB"]);
    expect(by(TC3).uyarilar.join(" ")).toMatch(/Firma belirlenemedi/);
    const ozet = r.firmaOzeti as Array<{ firmaKod: string; kisi: number }>;
    expect(ozet.map((o) => [o.firmaKod, o.kisi])).toEqual([["FA", 1], ["FB", 1], ["Firma seçilmedi", 1]]);
  });

  it("firma seçilince (firmaAtama) satır o firmaya bağlanır", async () => {
    const r = await rpc("aktarim:onizle", null, await yukle(), "2026-04", { firmaAtama: { [`${TC3}|1`]: fA } });
    const p = r.personeller.find((x: { tc_kimlik_no: string }) => x.tc_kimlik_no === TC3);
    expect([p.firmaKod, p.firmaKaynagi]).toEqual(["FA", "kullanıcı seçimi"]);
    expect(r.firmaOzeti.some((o: { firmaId: number | null }) => o.firmaId === null)).toBe(false);
  });

  it("uygula (Tüm firmalar): firmasız satır reddedilir; firmalı satırlar kendi firmasına yazılır", async () => {
    const yol = await yukle();
    const onizle = await rpc("aktarim:onizle", null, yol, "2026-04", {});
    const red = await rpcHam("aktarim:uygula", null, "2026-04", onizle.subeler, onizle.personeller);
    expect(red.durum).toBe(422);
    expect(JSON.stringify(red.json)).toMatch(/firması belirlenmedi/);
    expect((await sql("SELECT 1 FROM personel WHERE tc_kimlik_no = $1", [TC1])).length).toBe(0);

    const onizle2 = await rpc("aktarim:onizle", null, yol, "2026-04", { firmaAtama: { [`${TC3}|1`]: fA } });
    const ok = await rpc("aktarim:uygula", null, "2026-04", onizle2.subeler, onizle2.personeller);
    expect(ok.eklenen).toBe(2);
    const nerede = Object.fromEntries((await sql("SELECT tc_kimlik_no AS tc, firma_id FROM personel ORDER BY tc_kimlik_no")).map((x) => [x.tc, Number(x.firma_id)]));
    expect(nerede).toEqual({ [TC1]: fA, [TC2]: fB, [TC3]: fA });
    // ortak şube kodu '1': TC3 FA'daki şubeye bağlandı
    expect((await sql("SELECT s.firma_id FROM personel p JOIN sube s ON s.id = p.sube_id WHERE p.tc_kimlik_no = $1", [TC3]))[0].firma_id).toBe(fA);
  });
});
