import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bankaListesi, bordroGetir, donemKilitle, ekle, guncelle, listele,
  odemeAyi, odemeBirinciAc, odemeBirinciSabitle, odemeEksiCoz, odemeEksiGeriAl,
  odemeKalemSirasiDegistir, puantajKaydet,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;
let ali: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-odeme-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd.", otomatik_bes: "DAHIL" });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  ali = ekle(vt, "personel", {
    firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Yılmaz",
    ise_giris: "2020-01-01", ucret_kurus: 4_500_000, iban: "TR330006100519786457841326",
  });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("ikinci ödeme takibi (Faz 10a-2)", () => {
  it("şema v22: ödeme tanımlarında varsayılan ödeme sırası doğru yüklenir", () => {
    const tanimlar = listele<{ ad: string; odeme_sirasi: number }>(vt, "odeme_tanimi", { firma_id: null }, ["sira"]);
    const harita = new Map(tanimlar.map((t) => [t.ad, t.odeme_sirasi]));
    expect(harita.get("FAZLA MESAİ")).toBe(2);
    expect(harita.get("TEŞVİK PRİMİ")).toBe(2);
    expect(harita.get("EK ÖDEME")).toBe(1);
    expect(harita.get("YEMEK ÜCRETİ")).toBe(1);
  });

  it("1. ödeme sabitlenir; sonradan mesai ve BES farkı 2. ödemeye yansır", () => {
    const bas = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    const ilkNet = Math.round(Number(bas.sonuc!.netOdenecek) * 100);
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]).toMatchObject({
      onerilenBirinciKurus: ilkNet, birinciKurus: null, ikinciKurus: 0,
    });

    expect(odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }])).toEqual({
      sabitlenen: 1, toplamKurus: ilkNet,
    });

    // Sonradan BES açılır + FAZLA MESAİ eklenir → 1. ödeme sabit kalır, fark 2. ödemeye yansır
    guncelle(vt, "personel", ali, { bes_uygula: 1 });
    puantajKaydet(vt, firma, 2026, 11, [{
      personelId: ali,
      puantaj: { ...bas.puantaj, odemeler: { "FAZLA MESAİ": 500_000 } },
    }]);

    const sonra = odemeAyi(vt, firma, 2026, 11).satirlar[0]!;
    expect(sonra.birinciKurus).toBe(ilkNet);
    expect(sonra.ikinciKurus).toBe(sonra.sonNetKurus - ilkNet);
    expect(sonra.ikinciKurus).toBeGreaterThan(0);
    expect(sonra.ikinciKurus).toBeLessThan(500_000); // BES artışı 2. ödemeden düştü
  });

  it("kişi-ay ödeme zamanı istisnası 1. ödeme sabitlenince kilitlenir, açılınca değişir", () => {
    const s = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    puantajKaydet(vt, firma, 2026, 11, [{
      personelId: ali,
      puantaj: { ...s.puantaj, odemeler: { "İKRAMİYE": 300_000 } },
    }]);
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]!.ikinciKalemNetKurus).toBe(0);

    odemeKalemSirasiDegistir(vt, firma, 2026, 11, ali, "İKRAMİYE", 2);
    const istisnali = odemeAyi(vt, firma, 2026, 11).satirlar[0]!;
    expect(istisnali.istisnaSayisi).toBe(1);
    expect(istisnali.ikinciKalemNetKurus).toBe(300_000);
    expect(istisnali.ikinciKurus).toBe(300_000);

    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }]);
    expect(() => odemeKalemSirasiDegistir(vt, firma, 2026, 11, ali, "İKRAMİYE", 1)).toThrow(/sabitlenmiş/);

    expect(odemeBirinciAc(vt, firma, 2026, 11, [ali])).toEqual({ acilan: 1 });
    odemeKalemSirasiDegistir(vt, firma, 2026, 11, ali, "İKRAMİYE", null);
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]!.istisnaSayisi).toBe(0);
  });

  it("eksi farkta 196 avans çözümü sonraki aya düşer ve kilidi açar", () => {
    const bas = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    const ilkNet = Math.round(Number(bas.sonuc!.netOdenecek) * 100);
    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }]);

    // 1. ödemeden sonra ücretsiz izin girilince son net düşer → 2. ödeme eksi
    ekle(vt, "izin", { personel_id: ali, tur: "ÜCRETSİZ", baslangic: "2026-11-25", bitis: "2026-11-26", gun: 2 });
    const eksi = odemeAyi(vt, firma, 2026, 11).satirlar[0]!;
    expect(eksi.ikinciKurus).toBeLessThan(0);
    expect(eksi.cozulmemisEksi).toBe(true);
    expect(() => donemKilitle(vt, firma, 2026, 11)).toThrow(/eksi/);

    odemeEksiCoz(vt, firma, 2026, 11, { personelId: ali, tur: "AVANS", kesintiDonemi: "2026-12" });
    const cozulmus = odemeAyi(vt, firma, 2026, 11).satirlar[0]!;
    expect(cozulmus.cozulmemisEksi).toBe(false);
    expect(cozulmus.eksiKarar).toMatchObject({
      tur: "AVANS", avansKesintiDonemi: "2026-12", avansTutarKurus: -eksi.ikinciKurus, guncel: true,
    });
    expect(bordroGetir(vt, firma, 2026, 12).satirlar[0]!.avansKurus).toBe(-eksi.ikinciKurus);

    // Kilit artık geçer; geri alınırsa avans silinir
    expect(odemeEksiGeriAl(vt, firma, 2026, 11, [ali])).toEqual({ geriAlinan: 1 });
    expect(bordroGetir(vt, firma, 2026, 12).satirlar[0]!.avansKurus).toBe(0);
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]!.birinciKurus).toBe(ilkNet);

    // Yeniden çözüp kilitle
    odemeEksiCoz(vt, firma, 2026, 11, { personelId: ali, tur: "AVANS" });
    donemKilitle(vt, firma, 2026, 11);
    expect(bordroGetir(vt, firma, 2026, 11).durum).toBe("KİLİTLİ");
  });

  it("eksi farkta ek ödemeyle tamamlama BES/icra varken de farkı kapatır ve geri alınabilir", () => {
    guncelle(vt, "personel", ali, { bes_uygula: 1 });
    const bas = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    const ilkNet = Math.round(Number(bas.sonuc!.netOdenecek) * 100);
    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }]);

    ekle(vt, "izin", { personel_id: ali, tur: "ÜCRETSİZ", baslangic: "2026-11-25", bitis: "2026-11-27", gun: 3 });
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]!.ikinciKurus).toBeLessThan(0);

    odemeEksiCoz(vt, firma, 2026, 11, { personelId: ali, tur: "TAMAMLA", kalem: "EK ÖDEME" });
    const tamam = odemeAyi(vt, firma, 2026, 11).satirlar[0]!;
    expect(tamam.ikinciKurus).toBeGreaterThanOrEqual(0);
    expect(tamam.sonNetKurus).toBeGreaterThanOrEqual(ilkNet);
    expect(tamam.cozulmemisEksi).toBe(false);
    expect(tamam.eksiKarar).toMatchObject({ tur: "TAMAMLA", tamamlaKalem: "EK ÖDEME", guncel: true });

    expect(odemeEksiGeriAl(vt, firma, 2026, 11, [ali])).toEqual({ geriAlinan: 1 });
    expect(bordroGetir(vt, firma, 2026, 11).satirlar[0]!.puantaj.odemeler["EK ÖDEME"]).toBeUndefined();
    expect(odemeAyi(vt, firma, 2026, 11).satirlar[0]!.cozulmemisEksi).toBe(true);
  });

  it("banka ödeme listesi Tümü / 1. Ödeme / 2. Ödeme ayrımlarını verir", () => {
    const bas = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    const ilkNet = Math.round(Number(bas.sonuc!.netOdenecek) * 100);
    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }]);
    puantajKaydet(vt, firma, 2026, 11, [{
      personelId: ali,
      puantaj: { ...bas.puantaj, odemeler: { "FAZLA MESAİ": 250_000 } },
    }]);

    const b1 = bankaListesi(vt, firma, 2026, 11, "BIRINCI");
    const b2 = bankaListesi(vt, firma, 2026, 11, "IKINCI");
    const bt = bankaListesi(vt, firma, 2026, 11, "TUMU");
    expect(b1.satirlar[0]!.tutar).toBe((ilkNet / 100).toFixed(2));
    expect(b2.satirlar[0]!.tutar).toBe("2500.00");
    expect(bt.satirlar[0]!.tutar).toBe(((ilkNet + 250_000) / 100).toFixed(2));
  });
});
