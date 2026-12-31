/** 340+ araçlık Persis AI kataloğu: benzersizlik, şema, dinamik arama/yürütme ve motor tutarlılık testleri. */
import { describe, expect, it } from "vitest";
import { hesapla, kidemTazminati, parametre } from "@bordro/motor";
import { ARACLAR, ARAC_KATALOGU } from "../src/ai/araclar.js";
import { EYLEM_ARACLARI } from "../src/ai/eylem-araclari.js";
import { jsonSema, kumeYap, type KumeAraci } from "../src/ai/arac-kumesi.js";
import { PAKET_ARACLARI, PAKET_ARAC_SAYISI } from "../src/ai/paketler/index.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";

const tumKumeAraclari = (): KumeAraci[] =>
  Object.entries(ARACLAR).map(([ad, a]) => ({
    ad,
    modul: a.modul,
    etiket: a.etiket,
    sayfa: a.sayfa,
    aciklama: a.aciklama,
    girdi: a.girdi,
    yurut: a.yurut,
    gorsel: a.gorsel,
    kaynak: "program" as const,
    yazan: false,
  }));

describe("Persis AI 340+ araç kataloğu", () => {
  it("toplam araç sayısı (okuma + paketler + meta + eylem) en az 330'dur ve adlar benzersizdir", () => {
    const okumaAdlari = Object.keys(ARACLAR);
    const eylemAdlari = Object.keys(EYLEM_ARACLARI);
    const toplam = okumaAdlari.length + eylemAdlari.length;
    expect(PAKET_ARAC_SAYISI).toBeGreaterThanOrEqual(260);
    expect(toplam).toBeGreaterThanOrEqual(330);
    expect(new Set([...okumaAdlari, ...eylemAdlari]).size).toBe(toplam);
    expect(ARAC_KATALOGU.length).toBe(okumaAdlari.length);
  });

  it("tüm paket araçlarının Zod şemaları geçerli JSON şeması üretir", () => {
    for (const [ad, def] of Object.entries(PAKET_ARACLARI)) {
      const s = jsonSema(def.girdi);
      expect(s.type, ad).toBe("object");
      expect(def.modul.length, ad).toBeGreaterThan(2);
      expect(def.etiket.length, ad).toBeGreaterThan(2);
      expect(def.aciklama.length, ad).toBeGreaterThan(10);
    }
  });

  it("kumeYap doğrudan modele tüm 340+ şemayı göndermez, arac_ara ve arac_calistir ile erişir", async () => {
    const kume = kumeYap(tumKumeAraclari(), []);
    expect(kume.araclar.length).toBeGreaterThanOrEqual(320);
    expect(kume.tanimlar.length).toBeLessThan(95);
    const adlar = new Set(kume.tanimlar.map((t) => t.ad));
    expect(adlar.has("arac_ara")).toBe(true);
    expect(adlar.has("arac_calistir")).toBe(true);

    const ara = await kume.yurut({} as never, { ad: "arac_ara", girdi: { sorgu: "kıdem tazminat", limit: 5 } });
    expect(ara.hata).toBe(false);
    const parsed = JSON.parse(ara.metin) as { sonuclar: Array<{ ad: string }> };
    expect(parsed.sonuclar.some((s) => s.ad === "hukuk_kidem_tazminati_hesapla")).toBe(true);

    const cal = await kume.yurut({} as never, {
      ad: "arac_calistir",
      girdi: { ad: "hukuk_kidem_tazminati_hesapla", girdi: { baslangic: "2022-01-01", cikisTarihi: "2026-06-30", giydirilmisBrut: 45000 } },
    });
    expect(cal.hata).toBe(false);
    const beklenen = kidemTazminati("2022-01-01", "2026-06-30", 45000);
    expect(JSON.parse(cal.metin).net).toBe(beklenen.net.toFixed(2));
  });

  it("kapalı/listede olmayan araç arac_calistir ile çalıştırılamaz ve iç içe meta çağrısı reddedilir", async () => {
    const sinirli = kumeYap(tumKumeAraclari().filter((a) => ["arac_ara", "arac_calistir", "mevzuat_4857_ara"].includes(a.ad)), []);
    expect((await sinirli.yurut({} as never, { ad: "arac_calistir", girdi: { ad: "sgk_5510_tesvik_hesapla", girdi: {} } })).hata).toBe(true);
    expect((await sinirli.yurut({} as never, { ad: "arac_calistir", girdi: { ad: "arac_ara", girdi: {} } })).hata).toBe(true);
  });

  it("temsili SGK, Vergi, İş Hukuku, Mevzuat ve Generative UI araçları doğru çalışır ve TC/IBAN maskeler", async () => {
    const kume = kumeYap(tumKumeAraclari(), []);
    const p = parametre(2026, 6);
    const sgk = await kume.yurut({} as never, { ad: "sgk_5510_tesvik_hesapla", girdi: { yil: 2026, ay: 6, brutUcret: 50000, gun: 30, oran: "0.02" } });
    expect(sgk.hata).toBe(false);
    expect(JSON.parse(sgk.metin).aylikIndirim).toBe("1000.00");

    const vergi = await kume.yurut({} as never, { ad: "vergi_damga_hesapla", girdi: { yil: 2026, ay: 6, brutToplam: p.asgariBrut.toNumber() + 10000 } });
    expect(vergi.hata).toBe(false);
    expect(Number(JSON.parse(vergi.metin).damgaVergisi)).toBeGreaterThan(70);

    const kiyas = await kume.yurut({} as never, { ad: "sgk_tesvik_karsilastir", girdi: { yil: 2026, ay: 6, aylikNetUcret: 40000, oranA: "0.02", oranB: "0.05" } });
    const m2 = hesapla({ yil: 2026, ay: 6, ucret: 40000, isverenIstisnaOrani: "0.02" }).toplamMaliyet;
    const m5 = hesapla({ yil: 2026, ay: 6, ucret: 40000, isverenIstisnaOrani: "0.05" }).toplamMaliyet;
    expect(JSON.parse(kiyas.metin).aylikFark).toBe(m2.minus(m5).toFixed(2));

    const mevz = await kume.yurut({} as never, { ad: "mevzuat_tum_kanunlarda_ara", girdi: { sorgu: "ihbar" } });
    expect(mevz.hata).toBe(false);
    expect(JSON.parse(mevz.metin).sonuclar.length).toBeGreaterThan(0);

    const bosCtx = { db: { query: async () => ({ rows: [] }) }, log: () => {} } as never;
    const ui = await kume.yurut(bosCtx, {
      ad: "arac_calistir",
      girdi: { ad: "etkilesimli_ekran", girdi: { baslik: "Örnek", html: "<div>TC 10000000146 kontrol</div>" } },
    });
    expect(ui.hata).toBe(false);
    expect(ui.metin).not.toContain("10000000146");
    const gorsel = kume.gorsel("arac_calistir", { ad: "etkilesimli_ekran", girdi: { baslik: "Örnek", html: "<div>TC 10000000146 kontrol</div>" } }, ui.metin);
    expect(gorsel).toMatchObject({ tur: "etkilesimli", baslik: "Örnek" });
  });

  it("uzman inceleme düzeltmeleri (DB_DISLANAN, istisnalar, 2026 yasaları, takvim) doğrudur", async () => {
    expect(DB_DISLANAN).toContain("ai_cikti");
    expect(DB_DISLANAN).toContain("ai_gorsel_rapor");

    const kume = kumeYap(tumKumeAraclari(), []);

    const yemek = JSON.parse((await kume.yurut({} as never, { ad: "vergi_yemek_istisna_kontrol", girdi: { yil: 2026, ay: 6, gunlukTutar: 350, gunSayisi: 20 } })).metin);
    expect(Number(yemek.gvIstisna)).toBeGreaterThan(0);
    expect(Number(yemek.gunlukGvLimiti)).toBeGreaterThan(0);

    const yol = JSON.parse((await kume.yurut({} as never, { ad: "vergi_yol_istisna_kontrol", girdi: { yil: 2026, ay: 6, gunlukTutar: 200, gunSayisi: 20 } })).metin);
    expect(Number(yol.gvIstisna)).toBeGreaterThan(0);

    const cocuk = JSON.parse((await kume.yurut({} as never, { ad: "vergi_cocuk_yardimi_istisna", girdi: { yil: 2026, ay: 6, cocukSayisi: 3, odenenToplam: 2000 } })).metin);
    expect(cocuk.dikkateAlinanCocuk).toBe(2);
    expect(Number(cocuk.sgkIstisna)).toBe(1321.2); // 660.60 * 2 (çift çarpım yok)

    const aile = JSON.parse((await kume.yurut({} as never, { ad: "vergi_aile_yardimi_istisna", girdi: { yil: 2026, ay: 6, odenen: 4000, evli: true } })).metin);
    expect(Number(aile.sgkIstisna)).toBe(3303);

    const borc = JSON.parse((await kume.yurut({} as never, { ad: "sgk_borclanma_gun_tutar", girdi: { yil: 2026, ay: 6, gunSayisi: 100, tur: "askerlik_diger" } })).metin);
    expect(borc.oran).toBe("0.45");

    const mazeret = JSON.parse((await kume.yurut({} as never, { ad: "izin_mazeret_sureleri", girdi: { tur: "babalik" } })).metin);
    expect(mazeret.gun).toBe(10);

    const analik = JSON.parse((await kume.yurut({} as never, { ad: "izin_analik_dogum_takvimi", girdi: { tahminiDogumTarihi: "2026-06-15", cogulGebelik: false } })).metin);
    expect(analik.toplamHafta).toBe(24);
    expect(analik.dogumSonrasiHafta).toBe(16);

    const takvimSubat = JSON.parse((await kume.yurut({} as never, { ad: "mevzuat_bordro_takvim_son_gunler", girdi: { yil: 2026, ay: 1 } })).metin);
    expect(takvimSubat.sgkPrimOdemeSonGun).toBe("2026-02-28");

    const takvimMart = JSON.parse((await kume.yurut({} as never, { ad: "mevzuat_bordro_takvim_son_gunler", girdi: { yil: 2026, ay: 2 } })).metin);
    expect(takvimMart.sgkPrimOdemeSonGun).toBe("2026-03-31");
  });
});
