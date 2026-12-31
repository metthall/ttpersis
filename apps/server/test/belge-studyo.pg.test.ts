import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { PythonIsci } from "../src/cikti/isci.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { rolIzinleri } from "./yetki-yardimci.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";
const alan = (ad: string) => ({ type: "alan", attrs: { ad } });
const metin = (t: string) => ({ type: "text", text: t });
const KAYNAK = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1, textAlign: "center" }, content: [metin("ÇALIŞMA BELGESİ")] },
    { type: "paragraph", content: [metin("Sayın "), alan("personel.ad_soyad"), metin(" — "), alan("firma.unvan")] },
  ],
};
const ORNEK_TASARIM = {
  tasarimDili: "modern" as const,
  kagitTonu: "pastel" as const,
  doku: "dots" as const,
  vurguSeridi: "left" as const,
  koseYaricapi: 14 as const,
  ustRozet: "KURUMSAL",
  qrGoster: true,
  muhurGoster: true,
  yogunluk: "balanced" as const,
  vurguRengi: "#1E3A5F",
  antetDuzeni: "classic" as const,
  yazi: "Inter",
  boyutPt: 10.5,
  satirAraligi: 1.4,
  kenarMm: 16,
  filigran: "",
  isoAltbilgi: true,
  iletisimAltbilgi: true,
};

describe.skipIf(!process.env.TT_DB_PASSWORD)("Belge Stüdyosu — gerçek PostgreSQL ve Python işçisi", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", sadecePersonel = "", sorumluA = "", sorumluB = "", yazarA = "", yazarB = "";
  const sema = `t_stu_${Date.now().toString(36)}`;
  const isci = new PythonIsci();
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
  const sonuc = (j: any) => j?.sonuc ?? j;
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
    fA = (await sql("INSERT INTO firma (kod, unvan, eposta) VALUES ('PA','Örnek Firma A A.Ş.','a@ornek.test') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan, eposta) VALUES ('PB','Örnek Firma B A.Ş.','b@ornek.test') RETURNING id"))[0].id;
    const sA = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'S1','Merkez Şube') RETURNING id", [fA]))[0].id;
    const sB = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'S2','Şube B') RETURNING id", [fB]))[0].id;
    pA = (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, iban, ucret_kurus, ise_giris, gorev, ucret_sekli, tahakkuk_sekli)
       VALUES ($1,$2,'Deniz','Örnek','10000000146','TR000000000000000000000001',4000000,'2025-01-01','Satış Danışmanı','AYLIK','NET') RETURNING id`,
      [fA, sA],
    ))[0].id;
    pB = (await sql(
      `INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, iban, ucret_kurus, ise_giris, gorev, ucret_sekli, tahakkuk_sekli)
       VALUES ($1,$2,'Ekin','Deneme','10000000146','TR000000000000000000000002',3500000,'2025-01-01','Kasiyer','AYLIK','NET') RETURNING id`,
      [fB, sB],
    ))[0].id;

    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "admin", parola: PAROLA })).json.belirtec;
    await sql("INSERT INTO rol (kod, ad) VALUES ('SADECE_PERSONEL', 'Sadece Personel')");
    await rolIzinleri(havuz, "SADECE_PERSONEL", ["firma.oku", "personel.oku"]);
    await sql("INSERT INTO rol (kod, ad) VALUES ('SABLON_YAZAR', 'Şablon Yazar')");
    await rolIzinleri(havuz, "SABLON_YAZAR", ["firma.oku", "personel.oku", "parametre.yaz"]);
    goruntuleyici = await kullanici("stu.goruntule", "GORUNTULEYICI", [fA]);
    sadecePersonel = await kullanici("stu.sadeceper", "SADECE_PERSONEL", [fA]);
    sorumluA = await kullanici("stu.sorumluA", "BORDRO_SORUMLUSU", [fA]);
    sorumluB = await kullanici("stu.sorumluB", "BORDRO_SORUMLUSU", [fB]);
    yazarA = await kullanici("stu.yazarA", "SABLON_YAZAR", [fA]);
    yazarB = await kullanici("stu.yazarB", "SABLON_YAZAR", [fB]);
  }, 60_000);
  afterAll(async () => {
    await durdur?.(); await isci.durdur(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  it("her studyo:* kanalının izin kaydı var", () => {
    expect(Object.keys(KANAL_IZIN).filter((k) => k.startsWith("studyo:")).sort()).toEqual([
      "studyo:ac",
      "studyo:belgeKaydet",
      "studyo:belgeListe",
      "studyo:belgeOnayla",
      "studyo:belgeSil",
      "studyo:evrakKaydet",
      "studyo:evrakListe",
      "studyo:icKontrol",
      "studyo:kaydet",
      "studyo:kopyala",
      "studyo:liste",
      "studyo:semaAc",
      "studyo:semaKaydet",
      "studyo:semaListe",
      "studyo:semaSil",
      "studyo:tarifKaydet",
      "studyo:tarifListe",
      "studyo:tarifSil",
      "studyo:veriOnizle",
    ]);
  });

  let id = 0;
  it("kaynak Word şablonuna çevrilip tasarım ve tür koduyla kaydedilir; listede görünür", async () => {
    const o = await rpc(admin, "studyo:kaydet", {
      firmaId: fA,
      ad: "Çalışma belgesi",
      tur: "DİĞER",
      turKodu: "FRM",
      kaynak: KAYNAK,
      tasarim: ORNEK_TASARIM,
    });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    id = sonuc(o.json).id;
    expect(sonuc(o.json).surum).toBe(1);
    expect(sonuc(o.json).degiskenler.sort()).toEqual(["belge", "bugun", "firma", "personel"]);
    expect(sonuc(o.json).bilinmeyen).toEqual([]);

    const liste = sonuc((await rpc(sorumluA, "studyo:liste", null)).json) as Array<{ id: number; studyo: boolean; tur_kodu: string; surum: number }>;
    const bulunan = liste.find((x) => x.id === id);
    expect(bulunan?.studyo).toBe(true);
    expect(bulunan?.tur_kodu).toBe("FRM");
    expect(bulunan?.surum).toBe(1);

    // Firma B kullanıcısı firma A şablonunu listede göremez
    const listeB = sonuc((await rpc(sorumluB, "studyo:liste", null)).json) as Array<{ id: number }>;
    expect(listeB.some((x) => x.id === id)).toBe(false);

    const ac = sonuc((await rpc(sorumluA, "studyo:ac", id)).json);
    expect(ac.kaynak).toEqual(KAYNAK);
    expect(ac.turKodu).toBe("FRM");
    expect(ac.tasarim.kagitTonu).toBe("pastel");

    const [r] = await sql("SELECT octet_length(icerik)::int AS n, left(encode(icerik,'hex'),8) AS ba FROM belge_sablonu WHERE id=$1", [id]);
    expect(r.n).toBeGreaterThan(2000);
    expect(r.ba).toBe("504b0304");
    expect(sonuc((await rpc(sorumluA, "sablon:alanlar", id)).json).hata).toBeNull();
  });

  it("aynı şablonu sürüm artırarak günceller ve bilinmeyen alanı uyarır", async () => {
    const k2 = { type: "doc", content: [{ type: "paragraph", content: [alan("personel.ad"), alan("uydurma.alan")] }] };
    const o = await rpc(admin, "studyo:kaydet", {
      id,
      firmaId: fA,
      ad: "Çalışma belgesi v2",
      tur: "İZİN FORMU",
      turKodu: "IZN",
      kaynak: k2,
      surumArtir: true,
    });
    expect(o.durum, JSON.stringify(o.json)).toBe(200);
    expect(sonuc(o.json).id).toBe(id);
    expect(sonuc(o.json).surum).toBe(2);
    expect(sonuc(o.json).bilinmeyen).toEqual(["uydurma"]);
    expect((await sql("SELECT count(*)::int AS n FROM belge_sablonu WHERE ad LIKE 'Çalışma belgesi%'"))[0].n).toBe(1);

    // Kısmi tasarım güncellemesi önceki alanları ezmez
    const kismiRes = await rpc(admin, "studyo:kaydet", {
      id,
      firmaId: fA,
      ad: "Çalışma belgesi v2",
      tur: "İZİN FORMU",
      turKodu: "IZN",
      kaynak: k2,
      tasarim: { vurguRengi: "#112233" },
    });
    expect(kismiRes.durum).toBe(200);
    const acKismi = sonuc((await rpc(admin, "studyo:ac", id)).json);
    expect(acKismi.tasarim.vurguRengi).toBe("#112233");
    expect(acKismi.tasarim.kagitTonu).toBe("pastel");
  });

  it("studyo:kopyala yetki ve firma kapsamını koruyarak çoğaltır", async () => {
    expect((await rpc(sorumluA, "studyo:kopyala", id)).durum).toBe(403);
    const kopyaRes = await rpc(admin, "studyo:kopyala", id);
    expect(kopyaRes.durum).toBe(200);
    const kopyaId = sonuc(kopyaRes.json) as number;
    expect(kopyaId).not.toBe(id);
    const ac = sonuc((await rpc(admin, "studyo:ac", kopyaId)).json);
    expect(ac.surum).toBe(1);
    expect(ac.ad).toContain("(Kopya)");
  });

  it("özel tasarım tarifleri CRUD ve yetki denetimi", async () => {
    expect((await rpc(sorumluA, "studyo:tarifKaydet", { ad: "Yetkisiz", tasarim: ORNEK_TASARIM })).durum).toBe(403);
    const ekle = await rpc(admin, "studyo:tarifKaydet", { ad: "Kurumsal Özel", tasarim: ORNEK_TASARIM });
    expect(ekle.durum, JSON.stringify(ekle.json)).toBe(200);
    const tarifId = sonuc(ekle.json) as number;

    const liste = sonuc((await rpc(goruntuleyici, "studyo:tarifListe")).json) as Array<{ id: number; ad: string }>;
    expect(liste.some((x) => x.id === tarifId && x.ad === "Kurumsal Özel")).toBe(true);

    expect((await rpc(sorumluA, "studyo:tarifSil", tarifId)).durum).toBe(403);
    expect((await rpc(admin, "studyo:tarifSil", tarifId)).durum).toBe(200);
    const listeSon = sonuc((await rpc(admin, "studyo:tarifListe")).json) as Array<{ id: number }>;
    expect(listeSon.some((x) => x.id === tarifId)).toBe(false);
  });

  it("studyo:veriOnizle KVKK alan iznini ve firma sınırını zorlar", async () => {
    // Başka firmanın personeline erişim reddedilir
    expect((await rpc(sorumluA, "studyo:veriOnizle", { personelId: pB })).durum).toBe(403);

    // Admin tam veriyi görür
    const tam = sonuc((await rpc(admin, "studyo:veriOnizle", { personelId: pA })).json);
    expect(tam.veri.personel.ad_soyad).toBe("Deniz Örnek");
    expect(tam.veri.personel.tc).toBe("10000000146");
    expect(tam.veri.personel.ucret).toBe("40.000,00");

    // Görüntüleyici (alan.tc/iban ve hukuk/cikis izni yok)
    const maskeli = sonuc((await rpc(goruntuleyici, "studyo:veriOnizle", { personelId: pA })).json);
    expect(maskeli.veri.personel.ad_soyad).toBe("Deniz Örnek");
    expect(maskeli.veri.personel.tc).toBe("");
    expect(maskeli.veri.personel.iban).toBe("");
    expect(maskeli.veri.cikis).toBeUndefined();
    expect((await rpc(goruntuleyici, "studyo:veriOnizle", { personelId: pA, icraId: 1 })).durum).toBe(403);
    expect((await rpc(goruntuleyici, "studyo:veriOnizle", { personelId: pA, arabuluculukId: 1 })).durum).toBe(403);

    // alan.ucret ve modül okuma izinleri olmayan kullanıcı ücret alanlarını maskeli alır, alt modül kayıtlarına 403 alır
    const ucretsiz = sonuc((await rpc(sadecePersonel, "studyo:veriOnizle", { personelId: pA })).json);
    expect(ucretsiz.veri.personel.ad_soyad).toBe("Deniz Örnek");
    expect(ucretsiz.veri.personel.tc).toBe("");
    expect(ucretsiz.veri.personel.iban).toBe("");
    expect(ucretsiz.veri.personel.ucret).toBe("");
    expect(ucretsiz.veri.personel.ucret_yazi).toBe("");
    expect((await rpc(sadecePersonel, "studyo:veriOnizle", { personelId: pA, izinId: 1 })).durum).toBe(403);
    expect((await rpc(sadecePersonel, "studyo:veriOnizle", { personelId: pA, avansId: 1 })).durum).toBe(403);
    expect((await rpc(sadecePersonel, "studyo:veriOnizle", { personelId: pA, icraId: 1 })).durum).toBe(403);
    expect((await rpc(sadecePersonel, "studyo:veriOnizle", { personelId: pA, arabuluculukId: 1 })).durum).toBe(403);

    // Denetim izi yazılmış olmalı
    const izler = await sql("SELECT count(*)::int AS n FROM denetim_izi WHERE olay = 'STUDYO_ONIZLEME' AND kayit_id = $1", [pA]);
    expect(izler[0].n).toBeGreaterThanOrEqual(3);
  });

  it("yetki: şablon yazma izni olmayan kaydedemez ama açar; başka firmanın kullanıcısı açamaz", async () => {
    expect((await rpc(sorumluA, "studyo:kaydet", { firmaId: fA, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(goruntuleyici, "studyo:ac", id)).durum).toBe(200);
    expect((await rpc(sorumluB, "studyo:kaydet", { firmaId: fA, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(sorumluB, "studyo:kaydet", { id, firmaId: fB, ad: "x", tur: "DİĞER", kaynak: KAYNAK })).durum).toBe(403);
    expect((await rpc(sorumluB, "studyo:ac", id)).durum).toBe(403);
  });

  it("geçersiz girdiler reddedilir (alan adı enjeksiyonu, bozuk belge, geçersiz renk)", async () => {
    const kotu = { type: "doc", content: [{ type: "paragraph", content: [alan("x }} {% import os")] }] };
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "DİĞER", kaynak: kotu })).durum).toBe(422);
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "DİĞER", kaynak: { type: "x" } })).durum).toBe(422);
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "YOK", kaynak: KAYNAK })).durum).toBe(422);
    expect((await rpc(admin, "studyo:kaydet", { firmaId: fA, ad: "kötü", tur: "DİĞER", kaynak: KAYNAK, tasarim: { vurguRengi: "red" } })).durum).toBe(422);
    expect((await sql("SELECT count(*)::int AS n FROM belge_sablonu WHERE ad = 'kötü'"))[0].n).toBe(0);
  });

  it("kaynağı olmayan (Word) şablonda ac kaynak: null döner; wordIcerikOku: true ile dönüştürür", async () => {
    await sql("UPDATE belge_sablonu SET studyo_kaynak = NULL WHERE id=$1", [id]);
    expect(sonuc((await rpc(sorumluA, "studyo:ac", id)).json).kaynak).toBeNull();

    const okunan = sonuc((await rpc(sorumluA, "studyo:ac", id, { wordIcerikOku: true })).json);
    expect(okunan.worddenAktarildi).toBe(true);
    expect(okunan.kaynak?.type).toBe("doc");
    expect(JSON.stringify(okunan.kaynak)).toContain('"type":"alan"');
  });

  it("Faz 4: Envanter CRUD, mükerrer kod reddi, firma sınırı ve İç Kontrol radarı", async () => {
    // Yetkisiz yazma reddedilir
    expect((await rpc(sorumluA, "studyo:belgeKaydet", {
      kod: "İK-YNT-11001", turKodu: "YNT", surecKodu: "11", ad: "Yetkisiz", durum: "TASLAK", firmaId: fA,
    })).durum).toBe(403);

    // Bağlı şablonla YNT (YK + İç Kontrol zorunlu) belgesi ekle
    const kRes = await rpc(admin, "studyo:belgeKaydet", {
      kod: "İK-YNT-11001",
      turKodu: "YNT",
      surecKodu: "11",
      ad: "Prim Uygulama Yönetmeliği",
      durum: "YAYINDA",
      firmaId: fA,
      sablonId: id,
      revizyon: 1,
      duzenleyen: "İK Ekibi",
      onaylayan: "Yönetim Kurulu",
    });
    expect(kRes.durum, JSON.stringify(kRes.json)).toBe(200);
    const belgeId = sonuc(kRes.json).id as number;

    // Mükerrer kod 422
    expect((await rpc(admin, "studyo:belgeKaydet", {
      kod: "İK-YNT-11001", turKodu: "YNT", surecKodu: "11", ad: "Çift", durum: "TASLAK", firmaId: fA,
    })).durum).toBe(422);

    // Firma B kullanıcısı firma A belgesini göremez
    const listeA = sonuc((await rpc(sorumluA, "studyo:belgeListe", {})).json) as Array<{ id: number }>;
    const listeB = sonuc((await rpc(sorumluB, "studyo:belgeListe", {})).json) as Array<{ id: number }>;
    expect(listeA.some((x) => x.id === belgeId)).toBe(true);
    expect(listeB.some((x) => x.id === belgeId)).toBe(false);

    // İç kontrol: YK onayı (HATA) ve İç Kontrol parmak izi (KONTROL) bekleniyor olmalı
    const ik1 = sonuc((await rpc(admin, "studyo:icKontrol", fA)).json);
    expect(ik1.ozet.hata).toBe(1);
    expect(ik1.ozet.kontrol).toBe(1);

    // Onayları ver
    expect((await rpc(sorumluA, "studyo:belgeOnayla", { id: belgeId, tur: "YK" })).durum).toBe(403);
    expect((await rpc(admin, "studyo:belgeOnayla", { id: belgeId, tur: "YK" })).durum).toBe(200);
    expect((await rpc(admin, "studyo:belgeOnayla", { id: belgeId, tur: "IC_KONTROL" })).durum).toBe(200);

    const ik2 = sonuc((await rpc(admin, "studyo:icKontrol", fA)).json);
    expect(ik2.ozet.hata).toBe(0);
    expect(ik2.ozet.kontrol).toBe(0);
    expect(ik2.ozet.uyumlu).toBe(1);

    // Bağlı şablon güncellendiğinde iç kontrol parmak izi tekrar tetiklenmeli
    await sql("UPDATE belge_sablonu SET guncelleme = now() + interval '5 seconds' WHERE id = $1", [id]);
    const ik3 = sonuc((await rpc(admin, "studyo:icKontrol", fA)).json);
    expect(ik3.ozet.kontrol).toBe(1);

    // Sil
    expect((await rpc(admin, "studyo:belgeSil", belgeId)).durum).toBe(200);
    const listeSon = sonuc((await rpc(admin, "studyo:belgeListe", {})).json) as Array<{ id: number }>;
    expect(listeSon.some((x) => x.id === belgeId)).toBe(false);
  });

  it("Faz 4: Resmî Evrak firma bazlı atomik sayaç ve belge:uret entegrasyonu", async () => {
    const yil = Number(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 4));
    expect((await rpc(goruntuleyici, "studyo:evrakKaydet", { firmaId: fA, baslik: "Yetkisiz" })).durum).toBe(403);

    const e1 = sonuc((await rpc(admin, "studyo:evrakKaydet", { firmaId: fA, baslik: "SGK Yazısı 1", muhatap: "SGK" })).json);
    const e2 = sonuc((await rpc(admin, "studyo:evrakKaydet", { firmaId: fA, baslik: "SGK Yazısı 2", muhatap: "SGK" })).json);
    const eB = sonuc((await rpc(admin, "studyo:evrakKaydet", { firmaId: fB, baslik: "Firma B Yazısı", muhatap: "İŞKUR" })).json);
    expect(e1.evrakNo).toBe(`${yil}-PA-0001`);
    expect(e2.evrakNo).toBe(`${yil}-PA-0002`);
    expect(eB.evrakNo).toBe(`${yil}-PB-0001`);

    // Firma B kullanıcısı firma A evrakını göremez
    const lB = sonuc((await rpc(sorumluB, "studyo:evrakListe", {})).json) as { kayitlar: Array<{ evrakNo: string }> };
    expect(lB.kayitlar.some((x) => x.evrakNo === eB.evrakNo)).toBe(true);
    expect(lB.kayitlar.some((x) => x.evrakNo === e1.evrakNo)).toBe(false);

    // Tek-firma kullanıcısı Ortak/GRUP (firmaId: null) evrak oluşturamaz (çapraz firma sızıntısı engeli)
    expect((await rpc(sorumluA, "studyo:evrakKaydet", { firmaId: null, personelId: pA, baslik: "Sızıntı Deneme" })).durum).toBe(403);
    // Admin dahi personelId bağlı evrakı firmaId: null olarak kaydedemez (422)
    expect((await rpc(admin, "studyo:evrakKaydet", { firmaId: null, personelId: pA, baslik: "Hatalı Grup Evrak" })).durum).toBe(422);

    // belge:uret ile evrakKayit: true
    const evrakSablonRes = await rpc(admin, "studyo:kaydet", {
      firmaId: fA,
      ad: "Evraklı Şablon",
      tur: "HUKUKİ",
      turKodu: "BLG",
      kaynak: { type: "doc", content: [{ type: "paragraph", content: [metin("Evrak: "), alan("belge.evrak_no"), metin(" / "), alan("personel.ad_soyad")] }] },
    });
    expect(evrakSablonRes.durum).toBe(200);
    const evrakSablonId = sonuc(evrakSablonRes.json).id as number;
    const uretRes = await rpc(admin, "belge:uret", {
      sablonId: evrakSablonId,
      personelIdler: [pA],
      pdf: false,
      ozluk: false,
      evrakKayit: true,
      muhatap: "Deneme Kurumu",
    });
    expect(uretRes.durum, JSON.stringify(uretRes.json)).toBe(200);
    const lA = sonuc((await rpc(sorumluA, "studyo:evrakListe", { firmaId: fA })).json) as { kayitlar: Array<{ evrakNo: string }>; sonrakiOnizleme: string };
    expect(lA.kayitlar.some((x) => x.evrakNo === `${yil}-PA-0003`)).toBe(true);
    expect(lA.sonrakiOnizleme).toBe(`${yil}-PA-0004`);

    // Başarısız belge:uret sonrasında evrak_kayit'te hayalet kayıt kalmamalı
    const bozukSablonRes = await rpc(admin, "studyo:kaydet", {
      firmaId: fA,
      ad: "Eksik Alanlı Şablon",
      tur: "HUKUKİ",
      turKodu: "BLG",
      kaynak: { type: "doc", content: [{ type: "paragraph", content: [alan("olmayan.alan")] }] },
    });
    expect(bozukSablonRes.durum).toBe(200);
    const bozukSablonId = sonuc(bozukSablonRes.json).id as number;
    const oncekiSayi = (await sql("SELECT count(*)::int AS n FROM evrak_kayit WHERE firma_id = $1", [fA]))[0].n;
    const hataliUret = await rpc(admin, "belge:uret", {
      sablonId: bozukSablonId,
      personelIdler: [pA],
      pdf: false,
      ozluk: false,
      evrakKayit: true,
    });
    expect(hataliUret.durum).toBe(422);
    const sonrakiSayi = (await sql("SELECT count(*)::int AS n FROM evrak_kayit WHERE firma_id = $1", [fA]))[0].n;
    expect(sonrakiSayi).toBe(oncekiSayi);
  });

  it("Faz 5: Whiteboard şema CRUD, firma sınırı ve yetki kontrolü", async () => {
    const cizim = { nodes: [{ id: "n1", type: "doc", position: { x: 10, y: 20 }, data: { title: "Başlangıç" } }], edges: [] };
    expect((await rpc(sorumluA, "studyo:semaKaydet", { ad: "Yetkisiz", firmaId: fA, cizim })).durum).toBe(403);
    // Tek-firma parametre.yaz kullanıcısı Ortak/GRUP (firmaId: null) oluşturamaz
    expect((await rpc(yazarA, "studyo:semaKaydet", { ad: "Grup Yetkisiz", firmaId: null, cizim })).durum).toBe(403);
    expect((await rpc(yazarA, "studyo:belgeKaydet", { kod: "İK-FRM-09999", turKodu: "FRM", surecKodu: "09", ad: "Grup Yetkisiz", durum: "TASLAK", firmaId: null })).durum).toBe(403);

    const kRes = await rpc(yazarA, "studyo:semaKaydet", { ad: "İK Süreç Şeması", firmaId: fA, cizim });
    expect(kRes.durum).toBe(200);
    const semaId = sonuc(kRes.json) as number;

    // Başka firmanın parametre.yaz kullanıcısı Firma A şemasını değiştiremez / silemez
    expect((await rpc(yazarB, "studyo:semaKaydet", { id: semaId, ad: "Hack", firmaId: fB, cizim })).durum).toBe(403);
    expect((await rpc(yazarB, "studyo:semaSil", semaId)).durum).toBe(403);

    // Aynı kural Envanter belgesi için de geçerli
    const bA = sonuc((await rpc(yazarA, "studyo:belgeKaydet", { kod: "İK-FRM-08888", turKodu: "FRM", surecKodu: "08", ad: "Firma A Belge", durum: "TASLAK", firmaId: fA })).json).id as number;
    expect((await rpc(yazarB, "studyo:belgeOnayla", { id: bA, tur: "YK" })).durum).toBe(403);
    expect((await rpc(yazarB, "studyo:belgeSil", bA)).durum).toBe(403);
    expect((await rpc(yazarA, "studyo:belgeSil", bA)).durum).toBe(200);

    const lA = sonuc((await rpc(sorumluA, "studyo:semaListe", null)).json) as Array<{ id: number; dugumSayisi: number }>;
    const lB = sonuc((await rpc(sorumluB, "studyo:semaListe", null)).json) as Array<{ id: number }>;
    expect(lA.find((x) => x.id === semaId)?.dugumSayisi).toBe(1);
    expect(lB.some((x) => x.id === semaId)).toBe(false);

    expect((await rpc(sorumluB, "studyo:semaAc", semaId)).durum).toBe(403);
    const ac = sonuc((await rpc(sorumluA, "studyo:semaAc", semaId)).json);
    expect(ac.cizim.nodes).toHaveLength(1);

    expect((await rpc(admin, "studyo:semaSil", semaId)).durum).toBe(200);
    expect((await rpc(admin, "studyo:semaAc", semaId)).durum).toBe(404);
  });
});
