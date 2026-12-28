import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Çalışma alanı içerik tipleri: karar kaydı ve form — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_icerik_${Date.now().toString(36)}`;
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
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<{ belirtec: string; id: number }> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return { belirtec: (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec, id: o.json.id };
  }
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
    const grup = await http("POST", "/api/izin-gruplari", admin, { ad: "Alan deneme", izinler: { "firma.oku": "ver", "calisma.oku": "ver" } });
    expect((await http("POST", "/api/roller", admin, { kod: "ALANCI", ad: "Alancı", gruplar: [grup.json.id] })).durum).toBe(201);
    A = await kullanici("ic.a", "ALANCI", [fA]);
    B = await kullanici("ic.b", "ALANCI", [fB]);
    C = await kullanici("ic.c", "ALANCI", [fB]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const sonuc = (r: { json: any }) => r.json.sonuc ?? r.json;
  let alan = 0;
  it("üyeler karar kaydı ve form görür; görüntüleyici yazamaz, yabancı 404", async () => {
    alan = sonuc(await rpc(admin, "alan:olustur", { tur: "EKIP", ad: "İşe alım" })).id;
    expect((await rpc(admin, "alan:uyeleriBelirle", { alanId: alan, uyeler: [{ kullaniciId: A.id, yetki: "DUZENLE" }, { kullaniciId: B.id, yetki: "GORUNTULE" }] })).durum).toBe(200);
    const k = await rpc(A.belirtec, "alan:kararKaydet", { alanId: alan, baslik: "Mülakat sırası", karar: "Önce telefon görüşmesi", durum: "KABUL", kararTarihi: "2026-12-26" });
    expect(k.durum, JSON.stringify(k.json)).toBe(200);
    expect((await rpc(B.belirtec, "alan:kararKaydet", { alanId: alan, baslik: "Yetkisiz" })).durum).toBe(403);
    expect((await rpc(C.belirtec, "alan:icerik", { alanId: alan })).durum).toBe(404);
    const ic = sonuc(await rpc(B.belirtec, "alan:icerik", { alanId: alan }));
    expect(ic.kararlar).toHaveLength(1);
    expect(ic.kararlar[0]).toMatchObject({ baslik: "Mülakat sırası", durum: "KABUL", kararTarihi: "2026-12-26" });
    expect((await rpc(A.belirtec, "alan:kararKaydet", { alanId: alan, baslik: "x", durum: "BILINMEZ" })).durum).toBe(422);
  });

  it("form: sorular doğrulanır, kişi başına tek cevap, sonuçları yalnız düzenleyen görür", async () => {
    const sorular = [
      { id: "ad", etiket: "Aday kaynağı", tur: "SECIM", secenekler: ["İlan", "Tavsiye"], zorunlu: true },
      { id: "puan", etiket: "Puan", tur: "SAYI", zorunlu: false },
      { id: "uygun", etiket: "Uygun mu?", tur: "EVET_HAYIR", zorunlu: false },
    ];
    expect((await rpc(A.belirtec, "alan:formKaydet", { alanId: alan, baslik: "Hatalı", sorular: [{ id: "s", etiket: "Seç", tur: "SECIM", secenekler: ["tek"], zorunlu: false }] })).durum).toBe(422);
    const f = await rpc(A.belirtec, "alan:formKaydet", { alanId: alan, baslik: "Aday değerlendirme", sorular });
    expect(f.durum, JSON.stringify(f.json)).toBe(200);
    const formId = sonuc(f).id;
    expect((await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { puan: 3 } })).durum).toBe(422);   // zorunlu eksik
    expect((await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "Diğer" } })).durum).toBe(422);  // listede yok
    expect((await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "İlan", puan: "4", uygun: true, fazla: "atılır" } })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "Tavsiye" } })).durum).toBe(200);  // günceller
    expect((await rpc(A.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "İlan", puan: 5 } })).durum).toBe(200);
    expect((await sql("SELECT count(*)::int AS n FROM calisma_form_cevap"))[0].n).toBe(2);
    expect((await rpc(B.belirtec, "alan:formSonuc", { alanId: alan, formId })).durum).toBe(403);   // görüntüleyici sonucu göremez
    const sn = sonuc(await rpc(A.belirtec, "alan:formSonuc", { alanId: alan, formId })) as Array<{ cevaplar: Record<string, unknown> }>;
    expect(sn).toHaveLength(2);
    expect(JSON.stringify(sn)).not.toContain("atılır");
    const benim = sonuc(await rpc(B.belirtec, "alan:icerik", { alanId: alan })).formlar[0];
    expect(benim.benimCevabim).toMatchObject({ ad: "Tavsiye" });
    expect(benim.cevapSayisi).toBeNull();                       // görüntüleyiciye toplam sayı verilmez
    expect((await rpc(C.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "İlan" } })).durum).toBe(404);
    expect((await rpc(A.belirtec, "alan:formKaydet", { id: formId, alanId: alan, baslik: "Aday değerlendirme", acik: false, sorular })).durum).toBe(200);
    expect((await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId, cevaplar: { ad: "İlan" } })).durum).toBe(409);  // kapalı
  });

  it("talep formu: gönderim alanda görev açar, yeniden gönderim aynı görevi günceller", async () => {
    const f = sonuc(await rpc(A.belirtec, "alan:formKaydet", { alanId: alan, baslik: "Yıllık izin talebi", gorevOlustur: true, sorular: [{ id: "gun", etiket: "Kaç gün?", tur: "SAYI", zorunlu: true }] }));
    expect(sonuc(await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId: f.id, cevaplar: { gun: 3 } })).gorevAcildi).toBe(true);   // B görüntüleyici: talep gönderebilir
    expect(sonuc(await rpc(B.belirtec, "alan:formCevapla", { alanId: alan, formId: f.id, cevaplar: { gun: 5 } })).gorevAcildi).toBe(false);
    const g = await sql("SELECT baslik, aciklama, durum FROM calisma_gorev WHERE baslik LIKE 'Yıllık izin talebi%'");
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ durum: "YAPILACAK" });
    expect(g[0].aciklama).toContain("Kaç gün?: 5");
    const duz = sonuc(await rpc(A.belirtec, "alan:formKaydet", { id: f.id, alanId: alan, baslik: "Yıllık izin talebi", gorevOlustur: false, sorular: [{ id: "gun", etiket: "Kaç gün?", tur: "SAYI", zorunlu: true }] }));
    expect(duz.id).toBe(f.id);
    expect(sonuc(await rpc(A.belirtec, "alan:formCevapla", { alanId: alan, formId: f.id, cevaplar: { gun: 2 } })).gorevAcildi).toBe(false);   // talep kapalıysa görev açılmaz
    expect((await sql("SELECT count(*)::int AS n FROM calisma_gorev WHERE baslik LIKE 'Yıllık izin talebi%'"))[0].n).toBe(1);
  });

  it("kişisel alanda karar ve form yalnız sahibine açık", async () => {
    const kid = sonuc(await rpc(A.belirtec, "alan:olustur", { tur: "KISISEL", ad: "Özel" })).id;
    expect((await rpc(A.belirtec, "alan:kararKaydet", { alanId: kid, baslik: "Özel karar" })).durum).toBe(200);
    expect((await rpc(admin, "alan:icerik", { alanId: kid })).durum).toBe(404);
  });
});
