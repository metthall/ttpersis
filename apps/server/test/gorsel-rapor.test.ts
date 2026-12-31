/** Görsel rapor servisi, yetki denetimi, dağıtım kanalları (Klasör/Telegram/Gmail MIME) ve skill doğrulamaları. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skilleriOku } from "@bordro/ai";
import type { Havuz } from "@bordro/db-pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gorselRaporMeta, gorselRaporOku, satirlardanGrafikSpec, ucretTespitEt } from "../src/ai/gorsel-rapor.js";
import { SERVIS_ADRESI, type Baglanti } from "../src/baglanti/depo.js";
import { klasorIslemleri } from "../src/baglanti/klasor.js";
import { telegramIslemleri } from "../src/baglanti/telegram.js";
import { mimeOlustur } from "../src/google/gmail.js";
import type { Kimlik } from "../src/kimlik.js";

const SAHTE_UUID = "11111111-2222-4333-8444-555555555555";
const PNG_BAYT = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF_BAYT = Buffer.from("%PDF-1.4\n%test\n");

const kimlikYap = (ek: Partial<Kimlik> = {}): Kimlik => ({
  oturumId: 1,
  kullaniciId: 10,
  kullaniciAdi: "ornek.kullanici",
  adSoyad: "Kullanıcı A",
  rol: "MUDUR",
  izinler: new Set(["ai.kullan", "rapor.oku", "alan.ucret", "baglanti.kullan", "google.gmail"]),
  tumFirmalar: false,
  firmalar: new Set([1]),
  parolaDegistirmeli: false,
  csrf: "csrf",
  ...ek,
});

const sahteDb = (satir: Record<string, unknown> | undefined) =>
  ({
    query: vi.fn(async () => ({ rows: satir ? [satir] : [] })),
  }) as unknown as Havuz;

const kayitSatiri = (ek: Record<string, unknown> = {}) => ({
  id: SAHTE_UUID,
  kullanici_id: "10",
  firma_id: "1",
  baslik: "Mağaza Özeti",
  tema: "koyu_neon",
  bicim: "png",
  dosya_adi: "magaza-ozeti.png",
  mime: "image/png",
  boyut: PNG_BAYT.length,
  kart_sayisi: 1,
  spec: { baslik: "Mağaza Özeti", tema: "koyu_neon", kartlar: [] },
  icerik: PNG_BAYT,
  ucret_icerir: false,
  ...ek,
});

const geciciKlasorler: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (geciciKlasorler.length) {
    await rm(geciciKlasorler.pop()!, { recursive: true, force: true });
  }
});

describe("satirlardanGrafikSpec", () => {
  it("çubuk, ısı haritası, dağılım ve yoğunluk spec'i üretir", () => {
    const ogeler = [
      { lokasyon: "Mağaza 01", donem: "2026-10", mesaiSaat: "12.5", firmaId: 1 },
      { lokasyon: "Mağaza 02", donem: "2026-10", mesaiSaat: 18, firmaId: 1 },
      { lokasyon: "Mağaza 01", donem: "2026-11", mesaiSaat: 21, firmaId: 1 },
    ];
    const cubuk = satirlardanGrafikSpec(ogeler, { baslik: "Mesai Özeti", tur: "cubuk", etiketAlani: "lokasyon", degerAlani: "mesaiSaat" }, "2026-12-31");
    expect(cubuk.kartlar[0]?.tur).toBe("cubuk");
    expect(cubuk.kartlar[0]?.veri.degerler).toEqual([12.5, 18, 21]);
    expect(cubuk.firmaId).toBe(1);

    const isi = satirlardanGrafikSpec(ogeler, { baslik: "Isı", tur: "isi_haritasi", etiketAlani: "lokasyon", degerAlani: "mesaiSaat", grupAlani: "donem" }, "2026-12-31");
    expect(isi.kartlar[0]?.veri.matris).toEqual([
      [12.5, 21],
      [18, 0],
    ]);

    const yog = satirlardanGrafikSpec(ogeler, { baslik: "Yoğunluk", tur: "yogunluk", etiketAlani: "lokasyon", degerAlani: "mesaiSaat", grupAlani: "donem" }, "2026-12-31");
    expect(Array.isArray(yog.kartlar[0]?.veri.seriler)).toBe(true);

    const dag = satirlardanGrafikSpec(
      [
        { ciro: 1.5, maliyet: 150 },
        { ciro: 2.2, maliyet: 210 },
      ],
      { baslik: "Ciro vs Maliyet", tur: "dagilim_bant", etiketAlani: "ciro", degerAlani: "maliyet" },
      "2026-12-31",
    );
    expect(dag.ucretIcerir).toBe(true);
    expect(dag.kartlar[0]?.veri.x).toEqual([1.5, 2.2]);
  });

  it("gizli alanları, boş listeyi ve sayısal olmayan değeri reddeder", () => {
    expect(() =>
      satirlardanGrafikSpec([{ tc: "12345678901", mesaiSaat: 5 }], { etiketAlani: "tc", degerAlani: "mesaiSaat" }, "2026-12-31"),
    ).toThrow(/gizli/);
    expect(() =>
      satirlardanGrafikSpec([{ iban: "TR120006200119000006672315", mesaiSaat: 5 }], { etiketAlani: "iban", degerAlani: "mesaiSaat" }, "2026-12-31"),
    ).toThrow(/gizli/);
    expect(() => satirlardanGrafikSpec([], { etiketAlani: "a", degerAlani: "b" }, "2026-12-31")).toThrow(/kayıt yok/);
    expect(() =>
      satirlardanGrafikSpec([{ ad: "Mağaza 01", deger: "metin" }], { etiketAlani: "ad", degerAlani: "deger" }, "2026-12-31"),
    ).toThrow(/sayısal/);

    // Türkçe ve camelCase ücret/tutar terimleri yakalanır; uzun başlık kart sınırına kırpılır
    expect(ucretTespitEt({ baslik: "Aylık ücret özeti" })).toBe(true);
    expect(ucretTespitEt({ baslik: "Ödeme", alt: "100 ₺" })).toBe(true);
    expect(ucretTespitEt({ alan: "avansTutari" })).toBe(true);
    expect(ucretTespitEt({ alan: "kalanBorc" })).toBe(true);
    expect(ucretTespitEt({ baslik: "Mağaza devamsızlık saatleri" })).toBe(false);

    const uzun = satirlardanGrafikSpec(
      [{ lokasyon: "Mağaza 01", saat: 10 }],
      { baslik: "X".repeat(120), tur: "cubuk", etiketAlani: "lokasyon", degerAlani: "saat" },
      "2026-12-31",
    );
    expect(uzun.kartlar[0]!.baslik.length).toBeLessThanOrEqual(80);
  });

  it("karma veya eksik firmaId varsa raporu tek firmaya atamaz", () => {
    const karma = satirlardanGrafikSpec(
      [
        { lokasyon: "Mağaza 01", saat: 5, firmaId: 1 },
        { lokasyon: "Mağaza 02", saat: 8 },
      ],
      { baslik: "Mesai", tur: "cubuk", etiketAlani: "lokasyon", degerAlani: "saat" },
      "2026-12-31",
    );
    expect(karma.firmaId).toBeNull();
  });

  it("halka, selale ve hedef_halka türlerini dönüştürür", () => {
    const h = satirlardanGrafikSpec(
      [{ tur: "Yemek", sayi: 240 }, { tur: "Yol", sayi: 120 }],
      { baslik: "Dağılım", tur: "halka", etiketAlani: "tur", degerAlani: "sayi" },
      "2026-12-31",
    );
    expect(h.kartlar[0]?.tur).toBe("halka");

    const s = satirlardanGrafikSpec(
      [{ adim: "Önceki", fark: 100 }, { adim: "Artış", fark: 25 }],
      { baslik: "Köprü", tur: "selale", etiketAlani: "adim", degerAlani: "fark" },
      "2026-12-31",
    );
    expect(s.kartlar[0]?.tur).toBe("selale");

    const hh = satirlardanGrafikSpec(
      [{ x: 12, y: 8 }, { x: 10.5, y: 5 }],
      { baslik: "Hedef", tur: "hedef_halka", etiketAlani: "x", degerAlani: "y" },
      "2026-12-31",
    );
    expect(hh.kartlar[0]?.tur).toBe("hedef_halka");
    expect(hh.kartlar[0]?.veri.hedefX).toBe(10.5);
    expect(hh.kartlar[0]?.veri.hedefY).toBe(5);
  });
});

describe("gorselRaporOku yetki matrisi", () => {
  it("geçersiz UUID, bulunamayan, farklı kullanıcı, firma yetkisiz ve alan.ucret eksikliğini reddeder", async () => {
    await expect(gorselRaporOku(sahteDb(kayitSatiri()), kimlikYap(), "bozuk-id")).rejects.toMatchObject({ durum: 422 });
    await expect(gorselRaporOku(sahteDb(undefined), kimlikYap(), SAHTE_UUID)).rejects.toMatchObject({ durum: 404 });
    await expect(gorselRaporOku(sahteDb(kayitSatiri({ kullanici_id: "99" })), kimlikYap(), SAHTE_UUID)).rejects.toMatchObject({ durum: 403 });
    await expect(gorselRaporOku(sahteDb(kayitSatiri({ firma_id: "2" })), kimlikYap({ firmalar: new Set([1]) }), SAHTE_UUID)).rejects.toMatchObject({ durum: 403 });
    await expect(
      gorselRaporOku(sahteDb(kayitSatiri({ ucret_icerir: true })), kimlikYap({ izinler: new Set(["ai.kullan"]) }), SAHTE_UUID),
    ).rejects.toMatchObject({ durum: 403 });
  });

  it("yetkili sahibi kaydı eksiksiz okur", async () => {
    const r = await gorselRaporOku(sahteDb(kayitSatiri({ ucret_icerir: true })), kimlikYap(), SAHTE_UUID);
    expect(r.id).toBe(SAHTE_UUID);
    expect(r.dosyaAdi).toBe("magaza-ozeti.png");
    expect(r.icerik.equals(PNG_BAYT)).toBe(true);
  });

  it("çapraz kullanıcı aktif onay kaydıyla erişebilir ama alan.ucret hâlâ zorunludur", async () => {
    const onayDb = (onayVar: boolean) =>
      ({
        query: vi.fn(async (sqlText: string) => {
          if (sqlText.includes("FROM otomasyon_onerisi")) return { rows: onayVar ? [{ "?column?": 1 }] : [] };
          return { rows: [kayitSatiri({ kullanici_id: "99", ucret_icerir: true })] };
        }),
      }) as unknown as Havuz;

    const onayci = kimlikYap({ kullaniciId: 55, izinler: new Set(["otomasyon.onayla", "alan.ucret"]) });
    const r = await gorselRaporOku(onayDb(true), onayci, SAHTE_UUID);
    expect(r.id).toBe(SAHTE_UUID);

    // Aktif onay kaydı yoksa 403
    await expect(gorselRaporOku(onayDb(false), onayci, SAHTE_UUID)).rejects.toMatchObject({ durum: 403 });

    // Onay kaydı olsa bile alan.ucret yoksa 403
    const ucretsiOnayci = kimlikYap({ kullaniciId: 55, izinler: new Set(["otomasyon.onayla"]) });
    await expect(gorselRaporOku(onayDb(true), ucretsiOnayci, SAHTE_UUID)).rejects.toMatchObject({ durum: 403 });

    // Rapor firma_id=null iken tüm firmalara yetkisi olmayan onaylayıcı erişemez
    const cokFirmaliDb = {
      query: vi.fn(async (sqlText: string) => {
        if (sqlText.includes("FROM otomasyon_onerisi")) return { rows: [{ "?column?": 1 }] };
        return { rows: [kayitSatiri({ kullanici_id: "99", firma_id: null, ucret_icerir: false })] };
      }),
    } as unknown as Havuz;
    const tekFirmaOnayci = kimlikYap({ kullaniciId: 55, tumFirmalar: false, izinler: new Set(["otomasyon.onayla"]) });
    await expect(gorselRaporOku(cokFirmaliDb, tekFirmaOnayci, SAHTE_UUID)).rejects.toMatchObject({ durum: 403 });

    // gorselRaporMeta yetkisiz kullanıcıya başlığı/dosya adını açmaz
    const metaGizli = await gorselRaporMeta(sahteDb(kayitSatiri({ kullanici_id: "99", baslik: "Gizli Ücret Raporu", ucret_icerir: true })), SAHTE_UUID, ucretsiOnayci);
    expect(metaGizli?.erisimVar).toBe(false);
    expect(metaGizli?.baslik).toBe("Ücret içerikli görsel rapor");
    expect(metaGizli?.dosyaAdi).toBe("rapor.png");
  });
});

describe("dağıtım kanalları (Gmail MIME, Telegram, Klasör)", () => {
  it("mimeOlustur PNG/PDF ekiyle multipart/mixed üretir", () => {
    const raw = mimeOlustur({
      kime: ["yonetici@ornek.test"],
      konu: "Aylık Görsel Özet",
      metin: "Ekte özet rapor yer almaktadır.",
      ekler: [{ ad: "ozet.png", mimeType: "image/png", icerik: PNG_BAYT }],
    });
    const cozulen = Buffer.from(raw, "base64url").toString("utf8");
    expect(cozulen).toContain("multipart/mixed");
    expect(cozulen).toContain("Content-Type: image/png");
    expect(cozulen).toContain('filename="ozet.png"');
  });

  it("telegram_gonder raporId ile PNG için sendPhoto, PDF için sendDocument çağırır", async () => {
    const eskiAdres = SERVIS_ADRESI.telegram;
    const cagrilar: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        cagrilar.push({ url: String(url), body: init?.body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const baglanti: Baglanti = {
      id: 1,
      tur: "telegram",
      ad: "Yönetim Botu",
      adres: null,
      sir: null,
      acik: true,
      araclar: [],
      imlec: {},
      ayar: { sohbetler: [{ id: "-100123456", ad: "Yönetim Grubu", izinli: true }] },
      sonBasari: null,
      sonHata: null,
    };
    try {
      await telegramIslemleri.telegram_gonder!({
        db: sahteDb(kayitSatiri()),
        kimlik: kimlikYap(),
        ip: null,
        b: baglanti,
        s: { anahtar: "123456:ABCDEF1234567890abcdef123456" },
        g: { sohbet: "-100123456", metin: "Günlük özet", raporId: SAHTE_UUID },
        bugun: "2026-12-31",
      });
      await telegramIslemleri.telegram_gonder!({
        db: sahteDb(kayitSatiri({ bicim: "pdf", mime: "application/pdf", dosya_adi: "ozet.pdf", icerik: PDF_BAYT, boyut: PDF_BAYT.length })),
        kimlik: kimlikYap(),
        ip: null,
        b: baglanti,
        s: { anahtar: "123456:ABCDEF1234567890abcdef123456" },
        g: { sohbet: "-100123456", metin: "Aylık PDF", raporId: SAHTE_UUID },
        bugun: "2026-12-31",
      });
      expect(cagrilar[0]?.url).toContain("/sendPhoto");
      expect(cagrilar[0]?.body).toBeInstanceOf(FormData);
      expect((cagrilar[0]?.body as FormData).get("photo")).toBeInstanceOf(Blob);
      expect(cagrilar[1]?.url).toContain("/sendDocument");
      expect((cagrilar[1]?.body as FormData).get("document")).toBeInstanceOf(Blob);
    } finally {
      SERVIS_ADRESI.telegram = eskiAdres;
    }
  });

  it("klasore_yaz raporId ile PNG yazar, üstüne yazmaz ve uyumsuz uzantıyı reddeder", async () => {
    const klasor = await mkdtemp(join(tmpdir(), "ttklasor-test-"));
    geciciKlasorler.push(klasor);
    const baglanti: Baglanti = {
      id: 2,
      tur: "klasor",
      ad: "Rapor Klasörü",
      adres: klasor,
      sir: null,
      acik: true,
      araclar: [],
      imlec: {},
      ayar: {},
      sonBasari: null,
      sonHata: null,
    };
    const ortak = { db: sahteDb(kayitSatiri()), kimlik: kimlikYap(), ip: null, b: baglanti, s: {}, bugun: "2026-12-31" };

    await klasorIslemleri.klasore_yaz!({ ...ortak, g: { dosyaAdi: "nabiz.png", raporId: SAHTE_UUID } });
    expect((await readFile(join(klasor, "nabiz.png"))).equals(PNG_BAYT)).toBe(true);

    await expect(
      klasorIslemleri.klasore_yaz!({ ...ortak, g: { dosyaAdi: "nabiz.png", raporId: SAHTE_UUID } }),
    ).rejects.toThrow(/zaten var/);

    await expect(
      klasorIslemleri.klasore_yaz!({ ...ortak, g: { dosyaAdi: "nabiz.pdf", raporId: SAHTE_UUID } }),
    ).rejects.toThrow(/\.png/);

    // Var olan metin/CSV davranışı bozulmadı
    await writeFile(join(klasor, "eski.txt"), "x", "utf8");
    await klasorIslemleri.klasore_yaz!({ ...ortak, g: { dosyaAdi: "yeni.txt", icerik: "Merhaba" } });
    expect(await readFile(join(klasor, "yeni.txt"), "utf8")).toBe("Merhaba");
  });
});

describe("yeni görsel rapor skill'leri", () => {
  it("gorsel-rapor ve yonetici-gorsel-ozet skill'leri hatasız yüklenir", () => {
    const skiller = skilleriOku();
    const gorsel = skiller.find((s) => s.ad === "gorsel-rapor");
    const nabiz = skiller.find((s) => s.ad === "yonetici-gorsel-ozet");
    expect(gorsel?.komut).toBe("gorsel");
    expect(nabiz?.komut).toBe("nabiz");
    expect(gorsel?.metin).toContain("gorsel_rapor");
    expect(nabiz?.metin).toContain("gorsel_rapor");
  });
});
