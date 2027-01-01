/** AI > Agentlar, Skill'ler, Araçlar ve otomasyonun yapay zekâ adımları: gerçek PostgreSQL, uydurma veri, sahte model. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Blok, Durma, ModelIstegi, Saglayici } from "@bordro/ai";
import type { AiAgentGirdisi, AiCalismasi, AiGelistirme, AracTarifi } from "@bordro/db/ai-gelistirme";
import { varsayilanAyar, type AkisCizimi, type AkisOnerisi, type DenemeSonucu, type Oge } from "@bordro/db/akis";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ARACLAR } from "../src/ai/araclar.js";
import { hedefKumesi } from "../src/ai/arac-kumesi.js";
import type { Isci } from "../src/cikti/isci.js";
import { DENEME_PAROLASI, denemeVerisiYukle } from "../src/deneme-veri.js";
import { VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PAROLA = "Sifre-Deneme-4471";
type Adim = [Durma, ...Blok[]] | ((i: ModelIstegi) => Promise<[Durma, ...Blok[]]>);
const metin = (t: string): Blok => ({ type: "text", text: t });
let sayac = 0;
const arac = (ad: string, girdi: object): Blok => ({ type: "tool_use", id: `a${++sayac}`, name: ad, input: girdi });
class SahteModel implements Saglayici {
  model = "sahte-model"; adimlar: Adim[] = []; istekler: ModelIstegi[] = [];
  async uret(i: ModelIstegi) {
    this.istekler.push({ ...i, mesajlar: structuredClone(i.mesajlar) });
    const a = this.adimlar.shift() ?? ["bitti", metin("tamam")] as Adim, [durma, ...bloklar] = typeof a === "function" ? await a(i) : a;
    for (const b of bloklar) if (b.type === "text") i.metin(String(b.text));
    return { bloklar, durma, model: this.model, kullanim: { girdi: 10, cikti: 5, onbellek: 0 } };
  }
}
const AGENT: AiAgentGirdisi = { ad: "Ay sonu denetçisi", aciklama: "Ay sonuna bakar", yonerge: "Eksikleri bul.", araclar: { yeni: false, liste: ["ay_ozeti", "gorev_ac", "odeme_oner"] }, skiller: { yeni: false, liste: ["bordro-denetimi"] }, model: null, bicim: "hizli", serbestlik: "sor", enCokAdim: 20, herkes: false, takvim: null, gorev: "", acik: false };
const VERI: Extract<AracTarifi, { tur: "veri" }> = { tur: "veri", kaynak: "personeller", ayar: { durum: "calisan" }, aiDoldurur: ["firma"], girdiler: [{ ad: "enAz", etiket: "En az kıdem", tip: "sayi" }], kosullar: { bagla: "ve", satirlar: [{ alan: "kidemYili", op: "≥", deger: "{enAz}" }] }, sirala: { alan: "adSoyad", yon: "artan" }, enCok: 200, alanlar: ["adSoyad", "sube", "kidemYili"] };

describe.skipIf(!process.env.TT_DB_PASSWORD)("AI geliştirme ekranları", () => {
  const model = new SahteModel(), sema = `t_aig_${Date.now().toString(36)}`, isci = { cagir: async () => { throw new Error("işçi yok"); }, durdur() {} } as unknown as Isci;
  let yonetim: Havuz, havuz: Havuz, s: ReturnType<typeof sunucuOlustur>, taban = "", admin = "", adminId = 0, fA = 0, p1 = 0;
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function http(yontem: string, yol: string, b?: string, govde?: unknown): Promise<{ durum: number; json: any }> {
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: { "content-type": "application/json", ...(b ? { authorization: `Bearer ${b}` } : {}) }, body: govde === undefined ? undefined : JSON.stringify(govde) }), m = await r.text();
    return { durum: r.status, json: r.headers.get("content-type")?.includes("ndjson") ? m.trim().split("\n").map((x) => JSON.parse(x)) : m ? JSON.parse(m) : null };
  }
  const ok = async (yontem: string, yol: string, govde?: unknown, b = admin) => { const r = await http(yontem, yol, b, govde); expect(r.durum, `${yontem} ${yol}: ${JSON.stringify(r.json)}`).toBeLessThan(300); return r.json; };
  const rpc = async <T>(kanal: string, ...a: unknown[]): Promise<T> => (await ok("POST", `/api/rpc/${kanal}`, { a })).sonuc as T;
  const hepsi = (): Promise<AiGelistirme> => ok("GET", "/api/ai/gelistirme");
  const bul = async (ad: string) => (await hepsi()).agentlar.find((a) => a.ad === ad)!;
  const calisma = async (id: number): Promise<AiCalismasi> => { await s.otomasyon.agentlar.sakinles(); return ok("GET", `/api/ai/calismalar/${id}`); };
  const verilen = (n = -1): string[] => model.istekler.at(n)!.araclar.map((a) => a.ad);
  const sonuc = (n = -1): string[] => model.istekler.at(n)!.mesajlar.at(-1)!.content.filter((b) => b.type === "tool_result").map((b) => String(b.content));
  async function kullanici(ad: string, izinler: string[], firmalar: number[]): Promise<string> {
    const grup = await ok("POST", "/api/izin-gruplari", { ad: `Grup ${ad}`, izinler: Object.fromEntries(izinler.map((i) => [i, "ver"])) }), rol = ad.toUpperCase().replace(".", "");
    await ok("POST", "/api/roller", { kod: rol, ad, gruplar: [grup.id] });
    const o = await ok("POST", "/api/kullanicilar", { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false }), g = await ok("POST", "/api/oturum", { kullaniciAdi: ad, parola: o.geciciParola });
    await ok("POST", "/api/ben/parola", { eski: o.geciciParola, yeni: PAROLA }, g.belirtec);
    return (await ok("POST", "/api/oturum", { kullaniciAdi: ad, parola: PAROLA })).belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    await denemeVerisiYukle(havuz);
    process.env.TT_OTOMASYON_ZAMANLAYICI = "0";
    s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 }, isci, ai: model });
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "deneme.yonetici", parola: DENEME_PAROLASI })).json.belirtec;
    adminId = Number((await sql("SELECT id FROM kullanici WHERE kullanici_adi = 'deneme.yonetici'"))[0].id);
    const p = (await sql("SELECT id, firma_id FROM personel WHERE isten_cikis IS NULL ORDER BY id LIMIT 1"))[0];
    p1 = Number(p.id); fA = Number(p.firma_id);
  }, 180_000);
  afterAll(async () => { await s?.durdur(); await havuz?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });
  beforeEach(() => { model.adimlar = []; model.istekler = []; });

  it("liste programdaki bütün araçları kendiliğinden gösterir; ekran ai.yonet ister", async () => {
    const g = await hepsi(), adlar = g.araclar.map((a) => a.ad);
    expect(Object.keys(ARACLAR).filter((a) => a !== "skill_oku" && !adlar.includes(a))).toEqual([]);
    expect(g.araclar.find((a) => a.ad === "gorev_ac")).toMatchObject({ kaynak: "eylem", yazan: true, kapali: false });
    expect(g.araclar.find((a) => a.ad === "ay_ozeti")!.girdiler.length).toBeGreaterThan(0);
    expect(g.skiller.every((x) => x.kaynak === "program")).toBe(true);
    expect(g.agentlar).toMatchObject([{ asistan: true, ad: "Asistan" }]);
    const y = await kullanici("ai.kullanan", ["ai.kullan"], [fA]);
    for (const [m, u] of [["GET", "/api/ai/gelistirme"], ["POST", "/api/ai/skiller"], ["POST", "/api/ai/kapali"], ["GET", "/api/ai/calismalar"]] as const) expect((await http(m, u, y, m === "POST" ? {} : undefined)).durum).toBe(403);
  });

  it("asistana araç kapatılır, kapalı araç çağrılsa da çalışmaz, herkese kapatma geçerlidir", async () => {
    const a = (await hepsi()).agentlar[0]!;
    await ok("POST", "/api/ai/dagitim", { agentId: a.id, tur: "arac", adlar: ["firmalar"], acik: false });
    model.adimlar = [["arac", arac("firmalar", {}), arac("gorev_ac", { baslik: "x" })], ["bitti", metin("olmadı")]];
    await ok("POST", "/api/ai/sohbet", { metin: "firmaları say" });
    expect(verilen()).not.toContain("firmalar"); expect(verilen()).toContain("personel_ara");
    expect(verilen().filter((x) => ["gorev_ac", "eposta_hazirla", "uyari_ver"].includes(x))).toEqual([]); // asistana yazan araç girmez
    expect(sonuc()).toEqual(["Bilinmeyen araç: firmalar", "Bilinmeyen araç: gorev_ac"]);
    await ok("POST", "/api/ai/dagitim", { agentId: a.id, tur: "arac", adlar: ["firmalar"], acik: true });
    await ok("POST", "/api/ai/kapali", { tur: "arac", adlar: ["personel_ara"], kapali: true });
    await ok("POST", "/api/ai/kapali", { tur: "skill", adlar: ["hizli-hesap"], kapali: true });
    await ok("POST", "/api/ai/sohbet", { metin: "yeniden" });
    expect(verilen()).toContain("firmalar"); expect(verilen()).not.toContain("personel_ara");
    expect(model.istekler.at(-1)!.sistem).not.toContain("- hizli-hesap:");
    expect((await ok("GET", "/api/ai/durum")).komutlar.map((k: any) => k.komut)).not.toContain("net");
    await ok("POST", "/api/ai/kapali", { tur: "arac", adlar: ["personel_ara"], kapali: false });
    await ok("POST", "/api/ai/kapali", { tur: "skill", adlar: ["hizli-hesap"], kapali: false });
    expect((await http("POST", "/api/ai/kapali", admin, { tur: "arac", adlar: ["skill_oku"], kapali: true })).durum).toBe(422);
  });

  it("skill yazılır, sürümü tutulur, programdakinin yerine geçer ve silinince geri gelir", async () => {
    const g = { ad: "magaza-yorumu", baslik: "Mağaza yorumu", aciklama: "Mağaza maliyeti sorulunca", komut: "/magaza", metin: "Önce veri_sorgula ile bak. TC 10000000146" };
    const { id } = await ok("POST", "/api/ai/skiller", g);
    await ok("PUT", `/api/ai/skiller/${id}`, { ...g, metin: "Önce ay_ozeti ile bak." });
    const x = (await hepsi()).skiller.find((k) => k.ad === g.ad)!;
    expect(x).toMatchObject({ kaynak: "kendi", komut: "magaza", surum: 2, araclar: ["ay_ozeti"] });
    const v = (await ok("GET", `/api/ai/surumler/skill/${id}`)).liste;
    expect(v.map((y: any) => y.no)).toEqual([2, 1]); expect(v[1].icerik.metin).toContain("[TC gizlendi]");
    expect((await http("POST", "/api/ai/skiller", admin, { ...g, ad: "baska", komut: "rapor" })).durum).toBe(409);
    expect((await http("PUT", `/api/ai/skiller/${id}`, admin, { ...g, ad: "yeni-ad" })).durum).toBe(422);
    await ok("POST", "/api/ai/sohbet", { metin: "/magaza kasım" });
    expect(JSON.stringify(model.istekler.at(-1)!.mesajlar)).toContain("Önce ay_ozeti ile bak.");

    const kopya = (await ok("POST", "/api/ai/skiller", { ad: "izin-durumu", baslik: "İzin", aciklama: "İzin sorulunca", komut: "izin", metin: "Benim yöntemim" })).id;
    expect((await hepsi()).skiller.filter((k) => k.ad === "izin-durumu")).toMatchObject([{ kaynak: "degisik", metin: "Benim yöntemim" }]);
    await ok("DELETE", `/api/ai/skiller/${kopya}`);
    expect((await hepsi()).skiller.find((k) => k.ad === "izin-durumu")).toMatchObject({ kaynak: "program" });
    expect(await ok("POST", "/api/ai/skiller/oku", { dosya: "---\nname: dis-skill\ndescription: Dışarıdan\n---\nYöntem" })).toMatchObject({ ad: "dis-skill", metin: "Yöntem" });
    expect((await http("POST", "/api/ai/skiller/oku", admin, { dosya: "başlıksız" })).durum).toBe(422);
    model.adimlar = [["bitti", metin("Denendi")]];
    const d = await calisma((await ok("POST", "/api/ai/skiller/dene", { baslik: "Taslak", metin: "Şu yöntemle yap", model: null, gorev: "kasım" })).calismaId);
    expect(d).toMatchObject({ durum: "BİTTİ", baslatan: "deneme", sonuc: "Denendi", agentId: null });
    expect(model.istekler.at(-1)!.sistem).toContain("Şu yöntemle yap");
  });

  it("kendi aracı: veri kaynağı, sabitlenmiş hazır araç; denenir, dağıtılır, asistanda çalışır", async () => {
    expect(await ok("POST", "/api/ai/araclar/denetle", { tanim: VERI })).toMatchObject({ sorun: null, girdiler: [{ ad: "firmaId", zorunlu: true }, { ad: "enAz", tip: "sayi", zorunlu: false }] });
    const dene = async (girdi: object) => { const r = await ok("POST", "/api/ai/araclar/dene", { tanim: VERI, girdi }); expect(r.hata, r.metin).toBe(false); return JSON.parse(r.metin); };
    const hep = await dene({ firmaId: null }), az = await dene({ firmaId: fA, enAz: 3 });
    expect(hep.kolonlar).toEqual(["Ad soyad", "Şube", "Kıdem (yıl)"]);
    expect(az.toplam).toBeLessThan(hep.toplam); expect(az.satirlar.every((x: any[]) => x[2] >= 3)).toBe(true);
    for (const [t, m] of [[{ ...VERI, kaynak: "yok" }, "Veri kaynağı"], [{ ...VERI, alanlar: ["maaşı"] }, "alanlardan"], [{ ...VERI, girdiler: [{ ad: "adSoyad", etiket: "Ad", tip: "metin" }], kosullar: null }, "zaten var"], [{ tur: "hazir", arac: "ay_ozeti", sabit: { yok: 1 } }, "girdisi değil"], [{ tur: "akis", akisId: 999 }, "Akış bulunamadı"]] as const)
      expect((await ok("POST", "/api/ai/araclar/denetle", { tanim: t })).sorun).toContain(m);
    const g = { ad: "kidemli_personel", etiket: "Kıdemliler", aciklama: "Kıdemi yüksek çalışanlar", tanim: VERI };
    const { id } = await ok("POST", "/api/ai/araclar", g);
    await ok("POST", "/api/ai/araclar", { ad: "bu_ay_ozeti", etiket: "Kasım özeti", aciklama: "Kasım 2026", tanim: { tur: "hazir", arac: "ay_ozeti", sabit: { yil: 2026, ay: 11 } } });
    expect((await http("POST", "/api/ai/araclar", admin, { ...g, ad: "ay_ozeti" })).durum).toBe(409);
    model.adimlar = [["arac", arac("kidemli_personel", { firmaId: null }), arac("bu_ay_ozeti", {})], ["bitti", metin("oldu")]];
    await ok("POST", "/api/ai/sohbet", { metin: "kıdemliler" });
    expect(model.istekler.at(-1)!.mesajlar.at(-1)!.content.map((b) => b.is_error)).toEqual([undefined, undefined]);
    expect(JSON.parse(sonuc()[0]!).toplam).toBe(hep.toplam);
    expect((await hepsi()).araclar.find((a) => a.ad === "kidemli_personel")).toMatchObject({ kaynak: "kendi", kullanim: 1, surum: 1, id });
    await ok("DELETE", `/api/ai/araclar/${id}`);
    expect((await hepsi()).araclar.some((a) => a.ad === "kidemli_personel")).toBe(false);
  });

  it("kişinin göremediği firma kendi araçta da görünmez", async () => {
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus) SELECT f.id, s.id, 'Gizli', 'Kişi', '2020-01-01', 100 FROM firma f JOIN sube s ON s.firma_id = f.id WHERE f.id <> $1 LIMIT 1", [fA]);
    const { id } = await ok("POST", "/api/ai/araclar", { ad: "kisiler", etiket: "Kişiler", aciklama: "Kişiler", tanim: { ...VERI, aiDoldurur: ["firma"], girdiler: [], kosullar: null } });
    const y = await kullanici("dar.kullanici", ["ai.kullan", "personel.oku"], [fA]);
    model.adimlar = [["arac", arac("kisiler", { firmaId: null })], ["bitti", metin("oldu")]];
    await ok("POST", "/api/ai/sohbet", { metin: "kim var" }, y);
    expect(sonuc()[0]).toContain("toplam"); expect(sonuc()[0]).not.toContain("Gizli Kişi");
    await ok("DELETE", `/api/ai/araclar/${id}`);
  });

  it("agent: sorarak yapar, yapar, yalnız hazırlar; ödeme her durumda onaya düşer", async () => {
    const { id } = await ok("POST", "/api/ai/agentlar", AGENT);
    expect(await bul(AGENT.ad)).toMatchObject({ id, benim: true, asistan: false, surum: 1 });
    const isler = (): Adim[] => [["arac", arac("ay_ozeti", { yil: 2026, ay: 11 }), arac("gorev_ac", { baslik: "IBAN'ları tamamla", personelId: p1 }), arac("odeme_oner", { baslik: "SGK", tutar: 1500.5, firmaId: fA })], ["bitti", metin("İki iş var")]];
    const gorev = async () => Number((await sql("SELECT count(*) AS n FROM calisma_gorev WHERE baslik LIKE 'IBAN''ları%'"))[0].n);
    model.adimlar = isler();
    let c = await calisma((await ok("POST", `/api/ai/agentlar/${id}/calistir`, { gorev: "Kasımı denetle" })).calismaId);
    expect(c).toMatchObject({ durum: "BİTTİ", sonuc: "İki iş var", baslatan: "elle", model: "sahte-model" });
    expect(c.isler.map((x) => [x.tur, x.durum]).sort()).toEqual([["gorev", "onayda"], ["odeme", "onayda"]]);
    expect(c.adimlar).toHaveLength(3); expect(await gorev()).toBe(0);
    expect(verilen().sort()).toEqual(["arac_ara", "arac_calistir", "ay_ozeti", "gorev_ac", "odeme_oner", "skill_oku"]);
    expect(model.istekler.at(-1)!.sistem).toContain("Eksikleri bul."); expect(model.istekler.at(-1)!.sistem).toContain("- bordro-denetimi:"); expect(model.istekler.at(-1)!.sistem).not.toContain("- izin-durumu:");
    // Onay kutusundan onaylanınca yapılır
    const o = (await rpc<AkisOnerisi[]>("otomasyon:oneriler", true)).find((x) => x.eylem.tur === "gorev")!;
    await rpc("otomasyon:karar", o.id, "onayla");
    expect(await gorev()).toBe(1);

    await ok("PUT", `/api/ai/agentlar/${id}`, { ...AGENT, serbestlik: "yap" });
    model.adimlar = isler();
    c = await calisma((await ok("POST", `/api/ai/agentlar/${id}/calistir`, { gorev: "Kasımı denetle" })).calismaId);
    expect(c.isler.map((x) => `${x.tur} ${x.durum}`).sort()).toEqual(["gorev yapildi", "odeme onayda"]); expect(await gorev()).toBe(2);
    model.adimlar = isler();
    c = await calisma((await ok("POST", "/api/ai/agentlar/dene", { agent: { ...AGENT, serbestlik: "yap" }, gorev: "Dene" })).calismaId);
    expect(c.isler.map((x) => x.durum)).toEqual(["hazirlandi", "hazirlandi"]); expect(await gorev()).toBe(2);
    expect((await sql("SELECT count(*)::int AS n FROM odeme_kaydi WHERE baslik = 'SGK'").catch(() => [{ n: 0 }]))[0].n).toBe(0);
    expect((await ok("GET", `/api/ai/calismalar?agent=${id}`)).liste).toHaveLength(2);
    // Çalışmayı başkası göremez
    const y = await kullanici("baska.yonetici", ["ai.yonet", "ai.kullan"], [fA]);
    expect((await http("GET", `/api/ai/calismalar/${c.id}`, y)).durum).toBe(404);
  });

  it("agentın dinamik araçları seçili araç listesini aşamaz", async () => {
    const kume = await hedefKumesi(havuz, AGENT.araclar, [], null);
    expect(kume.bul("ay_ozeti")).toBeDefined();
    expect(kume.bul("personel_ara")).toBeUndefined();
    const arama = await kume.yurut({} as never, { ad: "arac_ara", girdi: { sorgu: "personel_ara", limit: 30 } });
    expect(arama.hata).toBe(false);
    expect(JSON.parse(arama.metin).sonuclar.some((a: { ad: string }) => a.ad === "personel_ara")).toBe(false);
    const sonuc = await kume.yurut({} as never, { ad: "arac_calistir", girdi: { ad: "personel_ara", girdi: {} } });
    expect(sonuc.hata).toBe(true);
    expect(sonuc.metin).toContain("bu hedefe kapalı");
  });

  it("agentla asistan panelinden konuşulur; herkese açık değilse başkası konuşamaz", async () => {
    const a = await bul(AGENT.ad), y = await kullanici("konusan.kisi", ["ai.kullan"], [fA]);
    expect((await ok("GET", "/api/ai/durum")).agentlar).toMatchObject([{ id: a.id, ad: a.ad, komutlar: [{ komut: "denetle" }] }]);
    expect((await ok("GET", "/api/ai/durum", undefined, y)).agentlar).toEqual([]);
    expect((await http("POST", "/api/ai/sohbet", y, { metin: "selam", agentId: a.id })).durum).toBe(403);
    const r = await ok("POST", "/api/ai/sohbet", { metin: "selam", agentId: a.id }), sohbetId = r[0].id;
    expect(verilen()).toContain("gorev_ac"); expect(model.istekler.at(-1)!.sistem).toContain(a.ad);
    await ok("POST", "/api/ai/sohbet", { metin: "devam", sohbetId }); // sohbetin muhatabı sürer
    expect(verilen()).toContain("gorev_ac");
    expect(await ok("GET", `/api/ai/sohbetler/${sohbetId}`)).toMatchObject({ agentId: a.id });
    await ok("PUT", `/api/ai/agentlar/${a.id}`, { ...AGENT, herkes: true });
    await ok("POST", "/api/ai/sohbet", { metin: "selam", agentId: a.id }, y);
  });

  it("zamanı gelince bir kez çalışır, sonucu sahibinin onay kutusuna yazar", async () => {
    const a = await bul(AGENT.ad);
    expect((await http("PUT", `/api/ai/agentlar/${a.id}`, admin, { ...AGENT, acik: true })).durum).toBe(422);
    expect((await http("PUT", `/api/ai/agentlar/${a.id}`, admin, { ...AGENT, acik: true, takvim: { siklik: "gunluk", saat: "09:00" } })).durum).toBe(422);
    await ok("PUT", `/api/ai/agentlar/${a.id}`, { ...AGENT, acik: true, takvim: { siklik: "gunluk", saat: "09:00" }, gorev: "Günü özetle" });
    const an = Date.parse((await bul(AGENT.ad)).sonraki!); expect(an).toBeGreaterThan(Date.now());
    model.adimlar = [["bitti", metin("Bugün sorun yok")]];
    await s.otomasyon.tik(new Date(an + 1000)); await s.otomasyon.tik(new Date(an + 2000)); await s.otomasyon.agentlar.sakinles();
    expect(model.istekler).toHaveLength(1);
    expect((await ok("GET", `/api/ai/calismalar?agent=${a.id}`)).liste[0]).toMatchObject({ baslatan: "zaman", durum: "BİTTİ", gorev: "Günü özetle" });
    expect((await rpc<AkisOnerisi[]>("otomasyon:oneriler", true)).find((x) => x.eylem.metin === `${AGENT.ad} çalıştı`)?.eylem.aciklama).toBe("Bugün sorun yok");
    expect(Date.parse((await bul(AGENT.ad)).sonraki!)).toBeGreaterThan(an);
    // Hata da haber verilir
    await sql("UPDATE ai_agent SET model = 'yok:model', sonraki = now() - interval '1 minute' WHERE id = $1", [a.id]);
    await s.otomasyon.tik(); await s.otomasyon.agentlar.sakinles();
    expect((await rpc<AkisOnerisi[]>("otomasyon:oneriler", true)).some((x) => x.eylem.metin === `${AGENT.ad} çalışamadı`)).toBe(true);
    await ok("PUT", `/api/ai/agentlar/${a.id}`, AGENT);
  });

  it("süren çalışma durdurulur; sunucu kapanınca yarım kalan hatalı görünür", async () => {
    const a = await bul(AGENT.ad);
    model.adimlar = [(i) => new Promise((_, red) => i.sinyal.addEventListener("abort", () => red(new Error("kesildi"))))];
    const { calismaId } = await ok("POST", `/api/ai/agentlar/${a.id}/calistir`, { gorev: "uzun iş" });
    for (let n = 0; n < 50 && !model.istekler.length; n++) await new Promise((r) => setTimeout(r, 50));
    await ok("POST", `/api/ai/calismalar/${calismaId}/durdur`);
    expect(await calisma(calismaId)).toMatchObject({ durum: "DURDURULDU", hata: null });
    await sql("UPDATE ai_calisma SET durum = 'ÇALIŞIYOR' WHERE id = $1", [calismaId]);
    await s.otomasyon.agentlar.toparla();
    expect((await calisma(calismaId)).hata).toContain("Sunucu");
  });

  it("yazıyla kurar: agent, araç, skill taslağı; olmayan araç adı atılır", async () => {
    model.adimlar = [["arac", arac("sonuc_ver", { ad: "İzin bekçisi", aciklama: "İzinlere bakar", yonerge: "Bak", gorev: "Bugün bak", araclar: ["izin_durumu", "uydurma_arac"], skiller: ["izin-durumu"], serbestlik: "sor", takvim: { siklik: "gunluk", saat: "08:30" } })]];
    expect((await ok("POST", "/api/ai/taslak", { tur: "agent", istek: "her sabah izinlere bak" })).taslak).toMatchObject({ araclar: { yeni: false, liste: ["izin_durumu"] }, takvim: { saat: "08:30" } });
    const { tur: _t, ...v } = VERI;
    model.adimlar = [["arac", arac("sonuc_ver", { etiket: "Kıdem", aciklama: "Kıdemliler", ...v })]];
    expect(await ok("POST", "/api/ai/taslak", { tur: "arac", istek: "kıdemliler", mevcut: { etiket: "x" } })).toMatchObject({ sorun: null, taslak: { tanim: { kaynak: "personeller" } } });
    model.adimlar = [["bitti", metin("Yapamam")]];
    expect((await http("POST", "/api/ai/taslak", admin, { tur: "skill", istek: "bir şey" })).json.mesaj).toContain("istenen biçimde");
  });

  // ---------- Otomasyon ----------
  const ciz = (adimlar: Array<[string, string, Record<string, unknown>?]>, baglar: string[]): AkisCizimi => ({ nodes: adimlar.map(([id, tur, ayar]) => ({ id, data: { tur, ayar: { ...varsayilanAyar(tur), ...ayar } } })), edges: baglar.map((b) => { const [x, target] = b.split(">") as [string, string], [source, h] = x.split(":") as [string, string?]; return { id: b, source, target, sourceHandle: h ?? "cikis" }; }) });
  const kur = async (ad: string, taslak: AkisCizimi) => { const id = await rpc<number>("otomasyon:akisKaydet", { ad, firmaId: null, taslak }); await rpc("otomasyon:akisYayimla", id); return id; };
  const calistir = async (id: number, girdiler = {}) => { const n = await rpc<number>("otomasyon:calistir", id, girdiler); await s.otomasyon.sakinles(); return rpc<{ durum: string; hata: string | null; adimlar: Array<{ dugumId: string; cikan: Record<string, number>; cikanOrnek?: Record<string, Oge[]> }> }>("otomasyon:calisma", n); };

  it("akışta modele sorar, sınıflandırır ve agenta yaptırır", async () => {
    const a = await bul(AGENT.ad);
    const id = await kur("AI akışı", ciz([["t", "elle"], ["p", "personeller", { firma: String(fA) }], ["i", "sinirla", { adet: 2 }], ["s", "siniflandir", { siniflar: ["Kıdemli", "Yeni"], metin: "kıdem 3 yıldan çoksa Kıdemli" }], ["b", "birlestir"],
      ["m", "modeleSor", { metin: "Özetle", cikanlar: [{ ad: "sayı", etiket: "Kaç kişi", tip: "sayi", zorunlu: true }] }], ["g", "agent", { agentId: a.id, metin: "{sayı} kişi için görev aç" }]], ["t>p", "p>i", "i>s", "s:s0>b", "s:s1>b", "s:diger>b", "b>m", "m>g"]));
    model.adimlar = [["arac", arac("sonuc_ver", { sinif: "Yeni", neden: "az" })], ["bitti"], ["arac", arac("sonuc_ver", { sinif: "HİÇBİRİ", neden: "?" })], ["bitti"], ["arac", arac("sonuc_ver", { yanit: "İki kişi", sayi: 2 })], ["bitti"], ["arac", arac("gorev_ac", { baslik: "Akıştan görev" })], ["bitti", metin("Görev önerildi")]];
    const c = await calistir(id);
    expect(c.durum, c.hata ?? "").toBe("BİTTİ");
    const son = (await sql("SELECT cikan_ornek FROM otomasyon_adimi ad JOIN otomasyon_calismasi ca ON ca.id = ad.calisma_id WHERE ca.akis_id = $1 AND dugum_id = 'g'", [id]))[0].cikan_ornek.cikis[0];
    expect(son).toMatchObject({ "sayı": 2, aiYaniti: "Görev önerildi" });
    expect(model.istekler.some((i) => JSON.stringify(i.mesajlar).includes("2 kişi için görev aç"))).toBe(true);
    expect((await ok("GET", `/api/ai/calismalar?agent=${a.id}`)).liste[0]).toMatchObject({ baslatan: "akis", durum: "BİTTİ", isSayisi: 1 });
    // Deneme hiçbir yere yazmaz
    const once = Number((await sql("SELECT count(*) AS n FROM otomasyon_onerisi"))[0].n);
    model.adimlar = [["arac", arac("gorev_ac", { baslik: "Denemeden" })], ["bitti", metin("d")]];
    const d = await rpc<DenemeSonucu>("otomasyon:dene", { cizim: ciz([["t", "elle"], ["g", "agent", { agentId: a.id, metin: "aç" }]], ["t>g"]), firmaId: null, girdiler: {} });
    expect(JSON.stringify(d)).toContain("aiYaniti"); expect(Number((await sql("SELECT count(*) AS n FROM otomasyon_onerisi"))[0].n)).toBe(once);
  });

  it("akış araç olur: okuyan akış asistanda çalışır, sormadan yazan akış sorarak yapan agentta çalışmaz", async () => {
    const okuyan = await kur("Kişi say", ciz([["t", "elle", { girdiler: [{ ad: "firmaId", etiket: "Firma", tip: "sayi", zorunlu: true }] }], ["p", "personeller"], ["o", "ozetle"]], ["t>p", "p>o"])), yazan = await kur("Görev açan", ciz([["t", "elle"], ["g", "gorev", { metin: "Akış görevi" }]], ["t>g"]));
    for (const [ad, akisId] of [["kisi_say", okuyan], ["gorev_akisi", yazan]] as const) await ok("POST", "/api/ai/araclar", { ad, etiket: ad, aciklama: ad, tanim: { tur: "akis", akisId } });
    expect((await hepsi()).araclar.find((x) => x.ad === "gorev_akisi")).toMatchObject({ yazan: true });
    model.adimlar = [["arac", arac("kisi_say", { firmaId: fA })], ["bitti", metin("oldu")]];
    await ok("POST", "/api/ai/sohbet", { metin: "say" });
    expect(verilen()).not.toContain("gorev_akisi"); expect(JSON.parse(sonuc()[0]!)).toMatchObject({ durum: "BİTTİ", sonuc: { toplam: 1 } });
    const dene = async (serbestlik: "sor" | "yap") => { model.adimlar = [["arac", arac("gorev_akisi", {})], ["bitti", metin("x")]]; const a = await bul(AGENT.ad); await ok("PUT", `/api/ai/agentlar/${a.id}`, { ...AGENT, serbestlik, araclar: { yeni: false, liste: ["gorev_akisi"] } }); await calisma((await ok("POST", `/api/ai/agentlar/${a.id}/calistir`, { gorev: "aç" })).calismaId); return sonuc()[0]!; };
    expect(await dene("sor")).toContain("sormadan"); expect(await dene("yap")).toContain("BİTTİ");
    await rpc("otomasyon:akisSil", okuyan);
    expect((await hepsi()).araclar.find((x) => x.ad === "kisi_say")!.sorun).toContain("Akış bulunamadı");
  });

  it("silinen agent sohbeti bozmaz; asistan silinemez", async () => {
    const l = await hepsi(), a = l.agentlar.find((x) => x.ad === AGENT.ad)!, as = l.agentlar.find((x) => x.asistan)!;
    expect((await http("DELETE", `/api/ai/agentlar/${as.id}`, admin)).durum).toBe(422);
    await ok("PUT", `/api/ai/agentlar/${as.id}`, { ...AGENT, ad: "Başka", yonerge: "Kısa yaz.", araclar: { yeni: true, liste: ["firmalar"] }, skiller: { yeni: true, liste: [] } });
    await ok("POST", "/api/ai/sohbet", { metin: "selam" });
    expect(model.istekler.at(-1)!.sistem).toContain("Kısa yaz."); expect((await hepsi()).agentlar.find((x) => x.asistan)!.ad).toBe("Asistan");
    await ok("DELETE", `/api/ai/agentlar/${a.id}`);
    expect((await sql("SELECT count(*)::int AS n FROM ai_calisma WHERE agent_id = $1", [a.id]))[0].n).toBe(0);
    expect(adminId).toBeGreaterThan(0);
  });
});
