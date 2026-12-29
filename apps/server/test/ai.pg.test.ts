/** Asistan uçları: gerçek PostgreSQL, sahte model. Gerçek yapay zekâ servisine istek GİTMEZ. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SaglayiciHatasi, type Ajan, type AjanIstegi, type Blok, type Durma, type ModelIstegi, type Saglayici } from "@bordro/ai";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import type { Isci } from "../src/cikti/isci.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const TC = "10000000146", IBAN = "TR330006100519786457841326"; // uydurma sınama değerleri

type Adim = [Durma, ...Blok[]] | Error | ((i: ModelIstegi) => Promise<[Durma, ...Blok[]]>);
type AjanAdimi = (i: AjanIstegi) => Promise<void>;
class SahteAjan implements Ajan {
  istekler: AjanIstegi[] = [];
  adim: AjanAdimi = async () => {};
  async calistir(i: AjanIstegi) {
    this.istekler.push(i);
    await this.adim(i);
    i.metin("ajan yanıtı");
    return { mesajlar: [{ role: "assistant" as const, content: [metin("ajan yanıtı")] }], durma: "bitti" as const, model: "sahte-ajan", kullanim: { girdi: 100, cikti: 50, onbellek: 0 } };
  }
}
class SahteModel implements Saglayici {
  model = "sahte-model";
  ajan = new SahteAjan();
  uyelik?: Saglayici["uyelik"];
  yalnizUyelik = false;
  adimlar: Adim[] = [];
  istekler: ModelIstegi[] = [];
  async uret(i: ModelIstegi) {
    this.istekler.push({ ...i, mesajlar: structuredClone(i.mesajlar) });
    let a = this.adimlar.shift() ?? ["bitti", metin("tamam")] as Adim;
    if (a instanceof Error) throw a;
    if (typeof a === "function") a = await a(i);
    const [durma, ...bloklar] = a as [Durma, ...Blok[]];
    for (const b of bloklar) if (b.type === "text") i.metin(String(b.text));
    return { bloklar, durma, model: this.model, kullanim: { girdi: 10, cikti: 5, onbellek: 0 } };
  }
}
const metin = (t: string): Blok => ({ type: "text", text: t });
let sayac = 0;
const arac = (ad: string, girdi: object): Blok => ({ type: "tool_use", id: `a${++sayac}`, name: ad, input: girdi });

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yapay zekâ asistanı", () => {
  const model = new SahteModel(), sema = `t_ai_${Date.now().toString(36)}`;
  const isci = { cagir: async () => { throw new Error("işçi yok"); }, durdur() {} } as unknown as Isci;
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban = "", admin = "", fX = 0, fY = 0, pX = 0, pY = 0;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, b?: string, govde?: unknown): Promise<{ durum: number; json: any }> {
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { ...(govde === undefined ? {} : { "content-type": "application/json" }), ...(b ? { authorization: `Bearer ${b}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: r.headers.get("content-type")?.includes("ndjson") ? m.trim().split("\n").map((s) => JSON.parse(s)) : m ? JSON.parse(m) : null };
  }
  const sor = (b: string, govde: object) => http("POST", "/api/ai/sohbet", b, govde);
  const sonuclar = (n = -1): string[] => model.istekler.at(n)!.mesajlar.at(-1)!.content.filter((b) => b.type === "tool_result").map((b) => String(b.content));
  async function kullanici(ad: string, rol: string, firmalar: number[], asistan: boolean): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    if (asistan) await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT rg.grup_id, 'ai.kullan', 'ver' FROM rol_grup rg WHERE rg.rol_kod = $1 ON CONFLICT DO NOTHING", [rol]);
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci, ai: model });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id);
    fY = Number((await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id);
    const kisi = async (f: number, ad: string, tc: string) => {
      const sb = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez') RETURNING id", [f]))[0].id;
      return Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, iban, ucret_kurus) VALUES ($1,$2,$3,'Örnek',$4,'2024-01-10',$5,4000000) RETURNING id", [f, sb, ad, tc, IBAN]))[0].id);
    };
    pX = await kisi(fX, "İrem", TC); pY = await kisi(fY, "Yasin", "10000000078");
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => { await durdur?.(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });
  beforeEach(() => { model.adimlar = []; model.istekler = []; model.ajan = new SahteAjan(); model.uyelik = undefined; model.yalnizUyelik = false; });

  it("oturum ve izin ister", async () => {
    expect((await http("GET", "/api/ai/durum")).durum).toBe(401);
    const y = await kullanici("ai.izinsiz", "FIRMA_GORUNTULEYICI", [fX], false);
    expect((await sor(y, { metin: "merhaba" })).durum).toBe(403);
    const d = await http("GET", "/api/ai/durum", admin);
    expect(d.json).toMatchObject({ hazir: true, model: "sahte-model" });
    expect(d.json.komutlar.map((k: any) => k.komut).sort()).toEqual(["acikla", "denetle", "izin", "net", "rapor", "soru"]);
  });

  it("her araç gerçek kanallarla çalışır ve hiçbir sonuçta TC ya da IBAN geçmez", async () => {
    await sql("INSERT INTO avans (personel_id, tarih, tutar_kurus, kesinti_donemi, aciklama) VALUES ($1,'2026-11-10',150000,'2026-11',$2)", [pX, `TC ${TC} hesap ${IBAN}`]);
    const cagrilar = [
      arac("firmalar", { yerler: true }), arac("personel_ara", { metin: "irem örn" }), arac("personel_karti", { personelId: pX }), arac("ay_ozeti", { yil: 2026, ay: 11 }),
      arac("bordro_ayi", { firmaId: fX, yil: 2026, ay: 11 }), arac("bordro_ayi", { firmaId: fX, yil: 2026, ay: 11, personelId: pX }), arac("rapor", { firmaId: null, istek: { tur: "personel", tarih: null } }),
      arac("izin_durumu", { firmaId: null, tarih: "2026-12-31" }), arac("izin_kayitlari", { firmaId: fX, yil: 2026 }), arac("avans_kayitlari", { firmaId: fX, yil: 2026 }),
      arac("hizli_hesap", { yil: 2026, ay: 11, ucret: 40000 }), arac("yasal_parametreler", { yil: 2026, ay: 11 }), arac("cikis_onizle", { personelId: pX, cikisTarihi: "2026-11-30", cikisKodu: "04" }),
      arac("veri_modeli", {}), arac("veri_sorgula", { firmaId: null, sorgu: { kaynak: "personel", boyutlar: ["firma.unvan"], olculer: [{ alan: "personel.kisi", toplama: "tekil" }] } }), arac("veri_kontrol", {}), arac("skill_oku", { ad: "hizli-hesap" }),
    ];
    model.adimlar = [["arac", ...cagrilar], ["bitti", metin("Bitti")]];
    const y = await sor(admin, { metin: "hepsini dene", sayfa: "bordro", firmaId: fX });
    expect(y.durum).toBe(200);
    const icerik = model.istekler[1]!.mesajlar.at(-1)!.content;
    const s = new Map(cagrilar.map((c, i) => [`${c.name}${c === cagrilar[5] ? "+kisi" : ""}`, icerik[i]!]));
    for (const [ad, b] of s) expect(b.is_error, `${ad}: ${String(b.content).slice(0, 300)}`).toBeUndefined();
    const hepsi = JSON.stringify(model.istekler);
    for (const x of [TC, "10000000078", IBAN, IBAN.slice(2)]) expect(hepsi).not.toContain(x);
    const al = (ad: string) => JSON.parse(String(s.get(ad)!.content));
    expect(al("personel_ara")).toMatchObject({ toplam: 1 });
    expect(al("personel_karti").kart).toMatchObject({ ad: "İrem", ucret_tl: "40000.00" });
    const kisi = al("bordro_ayi+kisi").satirlar[0], ozet = al("bordro_ayi");
    expect(kisi).toMatchObject({ ucret_tl: "40000.00", avans_tl: "1500.00" });
    expect(ozet.toplam.netOdenecek).toBe(Number(kisi.sonuc.netOdenecek).toFixed(2));
    expect(ozet.satirlar.satirlar[0][ozet.satirlar.kolonlar.indexOf("netOdenecek")]).toBe(kisi.sonuc.netOdenecek);
    expect(Number(al("hizli_hesap").sonuc.netOdenecek)).toBe(40000);
    expect(String(s.get("avans_kayitlari")!.content)).toContain("[TC gizlendi] hesap [IBAN gizlendi]");
    expect(y.json.filter((o: any) => o.t === "arac")).toHaveLength(cagrilar.length);
  });

  it("asistan kullanıcının firma ve ücret yetkisini aşamaz; hatalı girdi modele döner", async () => {
    await sql("DELETE FROM izin_grubu_izin WHERE izin_kod LIKE 'alan.ucret%' AND grup_id IN (SELECT grup_id FROM rol_grup WHERE rol_kod = 'FIRMA_GORUNTULEYICI')");
    const y = await kullanici("ai.x", "FIRMA_GORUNTULEYICI", [fX], true);
    model.adimlar = [["arac", arac("personel_ara", {}), arac("personel_karti", { personelId: pY }), arac("bordro_ayi", { firmaId: fY, yil: 2026, ay: 11 }), arac("bordro_ayi", { firmaId: fX, yil: 2026, ay: 11 }), arac("veri_kontrol", {}), arac("olmayan", {}), arac("ay_ozeti", { yil: "x" }), arac("rapor", { firmaId: fX, istek: { tur: "banka", yil: 2026, ay: 11 } })], ["bitti", metin("ok")]];
    await sor(y, { metin: "dene" });
    const r = sonuclar();
    expect(r[0]).toContain("İrem"); expect(r[0]).not.toContain("Yasin");
    const hatalar = model.istekler.at(-1)!.mesajlar.at(-1)!.content.map((b) => b.is_error === true);
    expect(hatalar).toEqual([false, true, true, false, true, true, true, true]);
    expect((await http("GET", "/api/ben", y)).json.izinler).not.toContain("alan.ucret");
    expect(r.join("")).not.toMatch(/40000|ucret_tl|ucret_kurus|netOdenecek/i);
    expect(r[3]).toContain("izni yok; tutarlar verilmedi");
    expect((await sor(y, { metin: "x", firmaId: fY })).durum).toBe(403);
  });

  it("kullanıcının yazdığı TC ve IBAN gitmez, saklanmaz; /komut skill metnini ekler", async () => {
    const y = await sor(admin, { metin: `/denetle ${TC} ve ${IBAN} için bak`, firmaId: fX });
    const g = JSON.stringify(model.istekler[0]!.mesajlar);
    expect(g).toContain("[TC gizlendi] ve [IBAN gizlendi]"); expect(g).not.toContain(TC); expect(g).toContain("# Bordro denetimi"); expect(g).toContain("Örnek Firma X");
    const id = y.json[0].id;
    expect(JSON.stringify(await sql("SELECT m.icerik, m.metin, s.baslik FROM ai_mesaj m JOIN ai_sohbet s ON s.id = m.sohbet_id"))).not.toContain(TC);
    expect((await http("GET", `/api/ai/sohbetler/${id}`, admin)).json.mesajlar).toEqual([{ rol: "user", metin: "/denetle [TC gizlendi] ve [IBAN gizlendi] için bak", araclar: [], gorseller: [], goruntuler: [] }, { rol: "assistant", metin: "tamam", araclar: [], gorseller: [], goruntuler: [] }]);
  });

  it("sohbet sürer: geçmiş bayt bayt aynı kalır, yönerge ve araç listesi değişmez", async () => {
    const dusunce: Blok = { type: "thinking", thinking: "", signature: "z-imza", a: { z: 1, b: 2 } };
    model.adimlar = [["arac", dusunce, arac("ay_ozeti", { yil: 2026, ay: 11 })], ["bitti", dusunce, metin("ilk")]];
    const id = (await sor(admin, { metin: "bir" })).json[0].id;
    expect((await sor(admin, { metin: "iki", sohbetId: id })).json.at(-1)).toEqual({ t: "bitti", durma: "bitti" });
    const [, b, c] = model.istekler;
    expect(JSON.stringify(c!.mesajlar.slice(0, 3))).toBe(JSON.stringify(b!.mesajlar));
    expect(JSON.stringify(c!.mesajlar[3])).toBe(JSON.stringify({ role: "assistant", content: [dusunce, metin("ilk")] }));
    expect([c!.sistem, c!.araclar]).toEqual([b!.sistem, b!.araclar]);
    const kayit = (await sql("SELECT durum, araclar, girdi, model FROM ai_kayit WHERE sohbet_id = $1 ORDER BY id", [id]));
    expect(kayit).toEqual([{ durum: "bitti", araclar: ["ay_ozeti"], girdi: 20, model: "sahte-model" }, { durum: "bitti", araclar: [], girdi: 10, model: "sahte-model" }]);
  });

  it("uzun iş ajanla yürür: aynı yetki ve süzgeç, önceki konuşma, sonrasında kısa soru", async () => {
    const id = (await sor(admin, { metin: "ilk soru" })).json[0].id;
    model.ajan.adim = async (i) => { i.altGorev("Ekim"); const s = await i.aracYurut({ id: "1", ad: "personel_karti", girdi: { personelId: pX } }); expect(s.hata).toBe(false); expect(s.metin).toContain("İrem"); expect(s.metin).not.toContain(TC); };
    const y = await sor(admin, { metin: `uzun ${TC}`, sohbetId: id, bicim: "ajan" });
    expect(y.json.slice(1)).toEqual([{ t: "altGorev", ad: "Ekim" }, { t: "arac", etiket: expect.any(String), sayfa: "personel" }, { t: "metin", p: "ajan yanıtı" }, { t: "bitti", durma: "bitti" }]);
    const i = model.ajan.istekler[0]!;
    expect(i.onceki).toEqual([{ rol: "user", metin: "ilk soru" }, { rol: "assistant", metin: "tamam" }]);
    expect(JSON.stringify(i.ileti)).not.toContain(TC);
    expect(i.araclar.length).toBeGreaterThan(10);
    await sor(admin, { metin: "kısa", sohbetId: id });
    expect(JSON.stringify(model.istekler.at(-1)!.mesajlar)).toContain("ajan yanıtı");
    expect(await sql("SELECT bicim, model, araclar, girdi FROM ai_kayit WHERE sohbet_id = $1 ORDER BY id", [id])).toEqual([
      { bicim: "hizli", model: "sahte-model", araclar: [], girdi: 10 }, { bicim: "ajan", model: "sahte-ajan", araclar: ["personel_karti"], girdi: 100 }, { bicim: "hizli", model: "sahte-model", araclar: [], girdi: 10 }]);
  });

  it("Claude üyeliği yalnız sahibinin hesabında kullanılır", async () => {
    const uyelik = new SahteAjan(), y = await kullanici("ai.z", "FIRMA_GORUNTULEYICI", [fX], true);
    model.uyelik = { kullanici: "admin", ajan: uyelik };
    await sor(admin, { metin: "a", bicim: "ajan" }); await sor(y, { metin: "b", bicim: "ajan" });
    expect([uyelik.istekler.length, model.ajan.istekler.length]).toEqual([1, 1]);
    // API anahtarı yoksa sahibinin her sorusu ajanla yanıtlanır, başkası asistanı hiç kullanamaz.
    model.yalnizUyelik = true;
    expect((await http("GET", "/api/ai/durum", admin)).json).toMatchObject({ hazir: true, yalnizAjan: true, uyelikle: true });
    expect((await http("GET", "/api/ai/durum", y)).json).toMatchObject({ hazir: false, ajan: false });
    await sor(admin, { metin: "c" });
    expect((await sor(y, { metin: "d", bicim: "ajan" })).durum).toBe(503); expect((await sor(y, { metin: "d" })).durum).toBe(503);
    expect([uyelik.istekler.length, model.ajan.istekler.length, model.istekler.length]).toEqual([2, 1, 0]);
  });

  it("aynı anda en çok üç uzun iş; biten iş yer açar", async () => {
    let birak!: () => void; const bekle = new Promise<void>((c) => { birak = c; });
    model.ajan.adim = () => bekle;
    const isler = [1, 2, 3].map(() => sor(admin, { metin: "uzun", bicim: "ajan" }));
    await expect.poll(() => model.ajan.istekler.length).toBe(3);
    expect((await sor(admin, { metin: "dört", bicim: "ajan" })).durum).toBe(429);
    birak(); await Promise.all(isler);
    expect((await sor(admin, { metin: "beş", bicim: "ajan" })).durum).toBe(200);
  });

  it("geçersiz düşünme blokları kalıcı temizlenir; reddedilen soru sonraki isteğe girmez", async () => {
    model.adimlar = [["bitti", { type: "thinking", thinking: "", signature: "eski" }, metin("ilk")]];
    const id = (await sor(admin, { metin: "bir" })).json[0].id;
    model.adimlar = [new SaglayiciHatasi("gecmis", "x"), ["bitti", metin("oldu")]];
    expect((await sor(admin, { metin: "iki", sohbetId: id })).json.at(-1).durma).toBe("bitti");
    expect(JSON.stringify(await sql("SELECT icerik FROM ai_mesaj WHERE sohbet_id = $1", [id]))).not.toContain("eski");
    model.adimlar = [["ret", metin("yarım")]];
    expect((await sor(admin, { metin: "reddedilecek", sohbetId: id })).json.at(-1)).toMatchObject({ t: "bitti", durma: "ret" });
    await sor(admin, { metin: "sonraki", sohbetId: id });
    expect(JSON.stringify(model.istekler.at(-1)!.mesajlar)).not.toContain("reddedilecek");
    expect((await http("GET", `/api/ai/sohbetler/${id}`, admin)).json.mesajlar.map((m: any) => m.metin)).toContain("reddedilecek");
  });

  it("servis hatası anlaşılır iletiyle döner; sohbet sürdürülebilir", async () => {
    model.adimlar = [new SaglayiciHatasi("yogun", "Yoğun")];
    const y = await sor(admin, { metin: "bir" });
    expect(y.json.at(-1)).toEqual({ t: "hata", mesaj: "Yoğun" });
    expect((await sor(admin, { metin: "tekrar", sohbetId: y.json[0].id })).json.at(-1).t).toBe("bitti");
  });

  it("bağlantı kapanınca model isteği kesilir, aynı sohbette eşzamanlı ikinci soru reddedilir", async () => {
    const id = (await sor(admin, { metin: "bir" })).json[0].id;
    let kesildi!: () => void; const kesilme = new Promise<void>((c) => { kesildi = c; });
    model.adimlar = [(i) => new Promise((_, red) => i.sinyal.addEventListener("abort", () => { kesildi(); red(new Error("kesildi")); }))];
    const iptal = new AbortController();
    const r = await fetch(`${taban}/api/ai/sohbet`, { method: "POST", signal: iptal.signal, headers: { "content-type": "application/json", authorization: `Bearer ${admin}` }, body: JSON.stringify({ metin: "uzun", sohbetId: id }) });
    expect(r.status).toBe(200);
    expect((await sor(admin, { metin: "ikinci", sohbetId: id })).durum).toBe(409);
    iptal.abort();
    await kesilme;
    await expect.poll(async () => (await sql("SELECT durum FROM ai_kayit WHERE sohbet_id = $1 ORDER BY id DESC LIMIT 1", [id]))[0].durum).toBe("durduruldu");
    expect((await sor(admin, { metin: "devam", sohbetId: id })).durum).toBe(200);
  });

  it("grafik: Ankara mağazaları, yatayda aylar, her mağaza ayrı seri; o ayın lokasyonu ve kullanıcının firmaları", async () => {
    const lok = async (kod: string, ad: string, il: string) => Number((await sql("INSERT INTO lokasyon (firma_id, kod, ad, birim, il) VALUES ($1,$2,$3,'MAĞAZA',$4) RETURNING id", [fX, kod, ad, il]))[0].id);
    const a = await lok("A1", "Ankara Kızılay", "Ankara"), b = await lok("A2", "Ankara Çankaya", "Ankara"), c = await lok("I1", "İzmir Alsancak", "İzmir");
    // Kart bugün İzmir'de; geçmiş aylar satırda saklı lokasyona yazılır.
    await sql("UPDATE personel SET lokasyon_id = $2 WHERE id = $1", [pX, c]);
    const bordro = async (firma: number, kisi: number, ay: number, l: number | null, tutar: number) => {
      const sube = (await sql("SELECT id FROM sube WHERE firma_id = $1", [firma]))[0].id;
      const d = (await sql("INSERT INTO bordro_donemi (sube_id, yil, ay, durum) SELECT $1,2026,$2,'TASLAK' WHERE NOT EXISTS (SELECT 1 FROM bordro_donemi WHERE sube_id=$1 AND yil=2026 AND ay=$2) RETURNING id", [sube, ay]))[0]?.id ?? (await sql("SELECT id FROM bordro_donemi WHERE sube_id=$1 AND yil=2026 AND ay=$2", [sube, ay]))[0].id;
      await sql("INSERT INTO bordro_satiri (donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus, devir_sonra_kurus, au_devir_sonra_kurus) VALUES ($1,$2,$3,$4,0,0,0,0,0)", [d, kisi, JSON.stringify({ lokasyonId: l }), JSON.stringify({ toplamMaliyet: String(tutar) })]);
    };
    const pZ = Number((await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) SELECT $1, id, 'Zeynep', 'Örnek', '2024-01-10', 1 FROM sube WHERE firma_id = $1 RETURNING id", [fX]))[0].id);
    for (const ay of [1, 2, 3]) { await bordro(fX, pX, ay, ay < 3 ? a : c, 100 + ay); await bordro(fX, pZ, ay, b, 200 + ay); }
    await bordro(fY, pY, 1, a, 9999);
    const sorgu = { kaynak: "bordro", boyutlar: ["bordro.donem"], sutunlar: ["bordro.lokasyon"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }], filtreler: [{ alan: "bordro.donem", op: "arasinda", deger: ["2026-01", "2026-11"] }, { alan: "bordro.lokasyonIl", op: "esit", deger: "Ankara" }] };
    const bosSorgu = { ...sorgu, filtreler: [{ alan: "bordro.lokasyonIl", op: "esit", deger: "Mars" }] };
    const y = await kullanici("ai.grafik", "BORDRO_SORUMLUSU", [fX], true);
    model.adimlar = [["arac", arac("grafik_goster", { baslik: "Ankara", tur: "cizgi", firmaId: null, sorgu }), arac("grafik_goster", { baslik: "boş", tur: "cizgi", firmaId: null, sorgu: bosSorgu }), arac("grafik_goster", { baslik: "pay", tur: "pasta", firmaId: null, sorgu }), arac("veri_modeli_hazirla", { baslik: "Ekran", gorunum: "line", firmaId: null, sorgu }), arac("veri_modeli_hazirla", { baslik: "yetkisiz", gorunum: "line", firmaId: fY, sorgu })], ["bitti", metin("ok")]];
    const r = await sor(y, { metin: "çiz" });
    expect(JSON.parse(sonuclar()[0]!)).toEqual({ gosterildi: true, kolonlar: ["Dönem (YYYY-AA)", "Ankara Çankaya", "Ankara Kızılay"], satirlar: [["2026-01", 201, 101], ["2026-02", 202, 102], ["2026-03", 203, null]] });
    expect(sonuclar()[1]).toContain("kayıt yok"); expect(sonuclar()[2]).toContain("tek ölçü");
    const beklenen = [{ tur: "grafik", baslik: "Ankara", gorunum: "cizgi", firmaId: null, sorgu: { ...sorgu, limit: 5000 } }, { tur: "ekran", baslik: "Ekran", gorunum: "line", firmaId: null, sorgu }];
    const gelen = r.json.filter((o: any) => o.t === "gorsel").map((o: any) => o.gorsel);
    expect(gelen).toHaveLength(2); expect(gelen).toEqual(expect.arrayContaining(beklenen));
    expect((await http("GET", `/api/ai/sohbetler/${r.json[0].id}`, y)).json.mesajlar.flatMap((m: any) => m.gorseller)).toEqual(beklenen);
  });

  it("açık ekranın sorgusu ve hatası iletilir, TC ve IBAN süzülür; bozuk ekran bilgisi soruyu engellemez", async () => {
    const ekran = { sekme: "kesfet", gorunum: "line", tumFirmalar: true, hata: `Hata: ${TC}`, sorgu: { kaynak: "bordro", boyutlar: ["bordro.donem"], olculer: [], filtreler: [{ alan: "personel.adSoyad", op: "icinde", deger: [IBAN, Number(TC), ...Array.from({ length: 60 }, (_, i) => `Kişi-${i}`)] }] } };
    await sor(admin, { metin: "bu ne", sayfa: "veriModeli", ekran });
    const g = String(model.istekler[0]!.mesajlar[0]!.content[0]!.text);
    expect(g).toContain('"kaynak":"bordro"'); expect(g).toContain("Hata: [TC gizlendi]"); expect(g).toContain("Kişi-20"); expect(g).not.toContain("Kişi-40"); expect(g).toContain("62 değerin ilk 30");
    for (const x of [TC, IBAN]) expect(g).not.toContain(x);
    expect((await sor(admin, { metin: "bu ne", ekran: { sekme: 5, sorgu: "x" } })).durum).toBe(200);
    expect(String(model.istekler[1]!.mesajlar[0]!.content[0]!.text)).not.toContain('"ekran"');
  });

  it("ekran görüntüsü karartılıp gider, saklanır, sonraki uzun işe de verilir; başkasının görüntüsü kullanılamaz", async () => {
    const png = readFileSync(new URL("fikstur/asistan-goruntu.png", import.meta.url));
    const yukle = async (b: string, govde: Buffer) => { const r = await fetch(`${taban}/api/ai/goruntu`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-type": "image/png" }, body: new Uint8Array(govde) }); return { durum: r.status, json: await r.json() as any }; };
    const y = await yukle(admin, png);
    expect(y.durum).toBe(200); expect(y.json.gizlenen).toBeGreaterThan(3); expect(Buffer.from(y.json.veri, "base64").readUInt16BE(0)).toBe(0xffd8);
    const baska = await kullanici("ai.goruntu", "FIRMA_GORUNTULEYICI", [fX], true), izinsiz = await kullanici("ai.goruntusuz", "HUKUK", [fX], false);
    expect((await sor(baska, { metin: "x", goruntuler: [y.json.id] })).durum).toBe(422);
    expect((await yukle(izinsiz, png)).durum).toBe(403); expect((await yukle(admin, Buffer.from("bozuk"))).durum).toBe(422);
    const r = await sor(admin, { metin: "buna bak", goruntuler: [y.json.id] }), id = r.json[0].id;
    const blok = { type: "image", source: { type: "base64", media_type: "image/jpeg", data: y.json.veri } };
    expect(model.istekler[0]!.mesajlar[0]!.content.slice(1)).toEqual([blok, metin("buna bak")]);
    expect((await sor(admin, { metin: "yine", goruntuler: [y.json.id] })).durum).toBe(422);
    expect((await http("GET", `/api/ai/sohbetler/${id}`, admin)).json.mesajlar[0].goruntuler).toEqual([y.json.veri]);
    await sor(admin, { metin: "uzun", sohbetId: id, bicim: "ajan" });
    expect(model.ajan.istekler[0]!.oncekiGoruntuler).toEqual([blok]);
  }, 60_000);

  it("sohbet yalnız sahibinindir; silme denetim izine yazılır", async () => {
    const id = (await sor(admin, { metin: "gizli konu" })).json[0].id;
    const y = await kullanici("ai.y", "FIRMA_GORUNTULEYICI", [fY], true);
    expect((await http("GET", `/api/ai/sohbetler/${id}`, y)).durum).toBe(404);
    expect((await http("DELETE", `/api/ai/sohbetler/${id}`, y)).durum).toBe(404);
    expect((await sor(y, { metin: "x", sohbetId: id })).durum).toBe(404);
    expect((await http("GET", "/api/ai/sohbetler", y)).json.liste).toEqual([]);
    expect((await http("DELETE", `/api/ai/sohbetler/${id}`, admin)).durum).toBe(200);
    expect(await sql("SELECT 1 FROM ai_mesaj WHERE sohbet_id = $1", [id])).toEqual([]);
    expect((await sql("SELECT islem, eski, yeni FROM denetim_izi WHERE tablo = 'ai_sohbet' AND kayit_id = $1", [id]))).toEqual([{ islem: "SİL", eski: null, yeni: null }]);
  });
});
