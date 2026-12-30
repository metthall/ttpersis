import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, arabuluculukKaydet, bordroGetir, cikisKaydet, ekle,
  finansDurumDegistir, finansHareketEkle, finansHareketSil, finansOdemeKaydet, finansOdemeSil,
  finansOzeti, finansRaporTablosu, finansSenkronize, finansTopluOde,
  guncelle, maasListesi, maasListesiRaporTablosu, odemeBirinciSabitle, puantajKaydet,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;
let ali: number;
let veli: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-finans-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd.", otomatik_bes: "DAHIL" });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  ali = ekle(vt, "personel", {
    firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Kaya",
    ise_giris: "2020-01-01", ucret_kurus: 4_000_000, iban: "TR330006100519786457841326",
    bes_uygula: 1, bes_sekli: "TUTAR", bes_tutar_kurus: 100_000,
  });
  veli = ekle(vt, "personel", {
    firma_id: firma, sube_id: sube, ad: "Veli", soyad: "Demir",
    ise_giris: "2022-05-01", ucret_kurus: 3_000_000, iban: "TR330006100519786457841326",
  });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("finans modülü (Faz 10e)", () => {
  it("bordro, ikinci ödeme, BES, icra, SGK ve muhtasar kalemlerini senkronize eder", () => {
    const icraId = ekle(vt, "icra_dosyasi", {
      personel_id: ali, tur: "HACİZ", sira: 1, icra_dairesi: "İstanbul 1. İcra", dosya_no: "2026/100",
      alacakli: "ABC Finans", toplam_borc_kurus: 5_000_000, oran: "0.25", baslangic: "2026-11",
      durum: "AÇIK", icra_iban: "TR330006100519786457841326",
    });

    const taslak = bordroGetir(vt, firma, 2026, 11);
    const aliSatir = taslak.satirlar.find((s) => s.personelId === ali)!;
    const veliSatir = taslak.satirlar.find((s) => s.personelId === veli)!;
    aliSatir.puantaj.fm1Saat = "4"; // 2. ödemede çıksın
    puantajKaydet(vt, firma, 2026, 11, [
      { personelId: ali, puantaj: aliSatir.puantaj },
      { personelId: veli, puantaj: veliSatir.puantaj },
    ]);
    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }, { personelId: veli }]);

    const s1 = finansSenkronize(vt, firma, 2026, 11);
    expect(s1.eklenen).toBe(6); // MAAS_1, MAAS_2, SGK, MUHTASAR, BES, ICRA
    expect(s1.farkUyarilari).toEqual([]);

    const guncelBordro = bordroGetir(vt, firma, 2026, 11);
    const aliBesKurus = guncelBordro.satirlar.find((s) => s.personelId === ali)!.puantaj.kesintiler["BES KESİNTİSİ"]!;

    const ozet = finansOzeti(vt, { firmaId: firma, bugun: "2026-11-28" });
    const turBul = (t: string) => ozet.satirlar.find((x) => x.tur === t)!;
    expect(turBul("MAAS_1").vadeTarihi).toBe("2026-11-30");
    expect(turBul("MAAS_2").vadeTarihi).toBe("2026-12-05");
    expect(turBul("BES")).toMatchObject({ vadeTarihi: "2026-12-01", tutarKurus: aliBesKurus });
    expect(turBul("SGK").vadeTarihi).toBe("2026-12-31");
    expect(turBul("MUHTASAR").vadeTarihi).toBe("2026-12-26");
    expect(turBul("ICRA")).toMatchObject({
      vadeTarihi: "2026-12-05",
      kaynakId: icraId,
      aliciIban: "TR330006100519786457841326",
    });
    expect(turBul("ICRA").tutarKurus).toBeGreaterThan(0);

    // İkinci senkronizasyon yeni satır eklemez (idempotent)
    const s2 = finansSenkronize(vt, firma, 2026, 11);
    expect(s2.eklenen).toBe(0);
    expect(s2.guncellenen).toBe(0);
    expect(s2.atlanan).toBe(6);
  });

  it("arabuluculukta bordro/kıdem çift sayımını önler ve arabulucu ücret payını oluşturur", () => {
    const b = bordroGetir(vt, firma, 2026, 10);
    puantajKaydet(vt, firma, 2026, 10, b.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));

    const aliCikis = cikisKaydet(vt, ali, { cikisTarihi: "2026-10-15", cikisKodu: "17" });
    const veliCikis = cikisKaydet(vt, veli, { cikisTarihi: "2026-10-20", cikisKodu: "17" });
    const aliNetKidem = Math.round(Number(aliCikis.kidem!.net) * 100);
    const veliNetKidem = Math.round(Number(veliCikis.kidem!.net) * 100);

    // Ali için Ekim bordrosu + kıdemini kapsayan arabuluculuk anlaşması
    arabuluculukKaydet(vt, firma, {
      personelId: ali,
      basvurucu: null,
      basvuruTarihi: "2026-10-25",
      arabulucu: "Av. Can Ak",
      buroDosyaNo: "2026/99",
      toplantiTarihi: "2026-11-01",
      durum: "ANLAŞMA",
      anlasmaTarihi: "2026-11-01",
      anlasmaTutarKurus: aliNetKidem + 3_000_000,
      odemeVadesi: "2026-11-15",
      odemeTarihi: null,
      bordroDonemi: "2026-10",
      arabulucuUcretPayi: "ORTAK",
      arabulucuUcretKurus: 1_000_000,
      aciklama: null,
      kalemler: [
        { yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "KIDEM", tutarKurus: aliNetKidem, aciklama: null, sira: 1 },
        { yon: "HAKEDİŞ", tur: "MAAS", ad: "Maaş", kaynak: "BORDRO", tutarKurus: 3_000_000, aciklama: null, sira: 2 },
      ],
      vadeler: [
        { vadeTarihi: "2026-11-15", tutarKurus: 2_000_000, odemeTarihi: null, aciklama: "1. Taksit", sira: 1 },
        { vadeTarihi: "2026-12-15", tutarKurus: aliNetKidem + 1_000_000, odemeTarihi: null, aciklama: "2. Taksit", sira: 2 },
      ],
    });

    const { farkUyarilari } = finansSenkronize(vt, firma, 2026, 10);
    expect(farkUyarilari.join(" ")).toContain("ihbar kalemi yok");
    const ozet = finansOzeti(vt, { firmaId: firma, bugun: "2026-11-10" });

    // MAAS_1 içinde yalnız Veli olmalı (Ali arabuluculukta olduğu için hariç)
    const ekimSonra = bordroGetir(vt, firma, 2026, 10);
    const veliNetKurus = Math.round(Number(ekimSonra.satirlar.find((s) => s.personelId === veli)!.sonuc!.netOdenecek) * 100);
    const maas1 = ozet.satirlar.find((s) => s.tur === "MAAS_1")!;
    expect(maas1.baslik).toContain("(1 kişi)");
    expect(maas1.tutarKurus).toBe(veliNetKurus);

    // TAZMINAT yalnızca Veli için oluşmalı; Ali'nin kıdemi arabuluculuk içinde
    const tazminatlar = ozet.satirlar.filter((s) => s.tur === "TAZMINAT");
    expect(tazminatlar).toHaveLength(1);
    expect(tazminatlar[0]!.personelId).toBe(veli);
    expect(tazminatlar[0]!.tutarKurus).toBe(veliNetKidem + Math.round(Number(veliCikis.ihbar!.vergi!.net) * 100));

    // Arabuluculuk 2 vade + Ortak arabulucu ücreti (%50)
    const arabVadeler = ozet.satirlar.filter((s) => s.tur === "ARABULUCULUK");
    expect(arabVadeler).toHaveLength(2);
    expect(arabVadeler[0]!.tutarKurus).toBe(2_000_000);

    const ucret = ozet.satirlar.find((s) => s.tur === "ARABULUCU_UCRET")!;
    expect(ucret.tutarKurus).toBe(500_000);
    expect(ucret.alici).toBe("Av. Can Ak");
  });

  it("kısmi/tam ödeme hareketleri, arabuluculuk vade senkronizasyonu ve silme", () => {
    const arabId = arabuluculukKaydet(vt, firma, {
      personelId: ali, basvurucu: null, basvuruTarihi: "2026-10-01", arabulucu: "Av. X",
      buroDosyaNo: "2026/5", toplantiTarihi: "2026-10-10", durum: "ANLAŞMA", anlasmaTarihi: "2026-10-10",
      anlasmaTutarKurus: 1_500_000, odemeVadesi: "2026-11-10", odemeTarihi: null,
      bordroDonemi: null, arabulucuUcretPayi: null, arabulucuUcretKurus: null, aciklama: null,
      kalemler: [],
      vadeler: [
        { vadeTarihi: "2026-11-10", tutarKurus: 1_000_000, odemeTarihi: null, aciklama: null, sira: 1 },
        { vadeTarihi: "2026-12-10", tutarKurus: 500_000, odemeTarihi: null, aciklama: null, sira: 2 },
      ],
    });

    finansSenkronize(vt, firma, 2026, 11);
    const vadeler = finansOzeti(vt, { firmaId: firma, tur: "ARABULUCULUK", bugun: "2026-11-12" }).satirlar;
    expect(vadeler).toHaveLength(2);
    const v1 = vadeler[0]!;
    const v2 = vadeler[1]!;

    // Vade 1'e kısmi ödeme
    const h1 = finansHareketEkle(vt, v1.id, { tarih: "2026-11-08", tutarKurus: 400_000, banka: "Garanti", dekontNo: "D-1" });
    let g1 = finansOzeti(vt, { firmaId: firma, tur: "ARABULUCULUK", bugun: "2026-11-12" }).satirlar[0]!;
    expect(g1).toMatchObject({ durum: "KISMI", odenenKurus: 400_000, kalanKurus: 600_000 });

    // Vade 1'i tamamla
    const h2 = finansHareketEkle(vt, v1.id, { tarih: "2026-11-10", tutarKurus: 600_000, banka: "Garanti", dekontNo: "D-2" });
    g1 = finansOzeti(vt, { firmaId: firma, tur: "ARABULUCULUK", bugun: "2026-11-12" }).satirlar[0]!;
    expect(g1).toMatchObject({ durum: "ODENDI", odenenKurus: 1_000_000, kalanKurus: 0, odemeTarihi: "2026-11-10" });

    // Vade 2'yi toplu öde -> arabuluculuk KAPANDI olmalı
    const odenen = finansTopluOde(vt, [v2.id], { tarih: "2026-12-09", banka: "Akbank", dekontNo: "D-3" });
    expect(odenen).toBe(1);
    const arab = vt.tek<{ durum: string; odeme_tarihi: string | null }>(
      "SELECT durum, odeme_tarihi FROM arabuluculuk WHERE id = :id", { id: arabId })!;
    expect(arab).toEqual({ durum: "KAPANDI", odeme_tarihi: "2026-12-09" });

    // Hareket silinince geri açılır
    finansHareketSil(vt, h2);
    expect(h1).toBeGreaterThan(0);
    g1 = finansOzeti(vt, { firmaId: firma, tur: "ARABULUCULUK", bugun: "2026-11-12" }).satirlar[0]!;
    expect(g1).toMatchObject({ durum: "KISMI", odenenKurus: 400_000, kalanKurus: 600_000 });
    const arabAcik = vt.tek<{ durum: string; odeme_tarihi: string | null }>(
      "SELECT durum, odeme_tarihi FROM arabuluculuk WHERE id = :id", { id: arabId })!;
    expect(arabAcik).toEqual({ durum: "ANLAŞMA", odeme_tarihi: null });
  });

  it("ödenmiş kaynak tutarı değişince fark uyarısı üretir; iptal kaydını atlar", () => {
    const b = bordroGetir(vt, firma, 2026, 11);
    puantajKaydet(vt, firma, 2026, 11, b.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));
    finansSenkronize(vt, firma, 2026, 11);

    const maas1 = finansOzeti(vt, { firmaId: firma, tur: "MAAS_1" }).satirlar[0]!;
    const bes = finansOzeti(vt, { firmaId: firma, tur: "BES" }).satirlar[0]!;

    // MAAS_1'i öde, BES'i iptal et
    finansTopluOde(vt, [maas1.id], { tarih: "2026-11-30" });
    expect(finansDurumDegistir(vt, [bes.id], "IPTAL")).toBe(1);

    // Bordroda Ali'nin ek ödemesini değiştir -> kaynak net tutar artar
    const guncel = bordroGetir(vt, firma, 2026, 11);
    const aliS = guncel.satirlar.find((s) => s.personelId === ali)!;
    aliS.puantaj.odemeler["YOL YARDIMI"] = 200_000;
    puantajKaydet(vt, firma, 2026, 11, guncel.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));

    const son = finansSenkronize(vt, firma, 2026, 11);
    expect(son.farkUyarilari.length).toBeGreaterThanOrEqual(1);
    const ozet = finansOzeti(vt, { firmaId: firma });
    expect(ozet.satirlar.find((x) => x.id === maas1.id)!.tutarKurus).toBe(maas1.tutarKurus);
    expect(ozet.satirlar.find((x) => x.id === bes.id)!.durum).toBe("IPTAL");
  });

  it("konsolide firma özeti, geciken/yaklaşan vadeler, nakit akışı, silme ve Excel raporu", () => {
    const f2 = ekle(vt, "firma", { kod: "BETA", unvan: "Beta A.Ş." });
    const id1 = finansOdemeKaydet(vt, {
      firmaId: firma, tur: "DIGER", donem: "2026-11", baslik: "Gecikmiş yemek faturası",
      alici: "Yemek A.Ş.", vadeTarihi: "2026-11-05", tutarKurus: 250_000, durum: "ONAYLANDI",
    });
    const id2 = finansOdemeKaydet(vt, {
      firmaId: f2, tur: "SGK", donem: "2026-11", baslik: "Beta SGK",
      alici: "SGK", vadeTarihi: "2026-11-15", tutarKurus: 500_000,
    });
    const id3 = finansOdemeKaydet(vt, {
      firmaId: f2, tur: "MUHTASAR", donem: "2026-11", baslik: "Beta Muhtasar",
      alici: "GİB", vadeTarihi: "2026-12-26", tutarKurus: 300_000,
    });

    const ozet = finansOzeti(vt, { firmaId: null, bugun: "2026-11-10" });
    expect(ozet.satirlar).toHaveLength(3);
    expect(ozet.toplamPlanlananKurus).toBe(1_050_000);
    expect(ozet.toplamKalanKurus).toBe(1_050_000);
    expect(ozet.gecikenAdet).toBe(1);
    expect(ozet.gecikenKurus).toBe(250_000);
    expect(ozet.buHaftaAdet).toBe(1);
    expect(ozet.buHaftaKurus).toBe(500_000);
    expect(ozet.onayliKurus).toBe(250_000);
    expect(ozet.ayAkisi.map((a) => [a.ay, a.planlananKurus])).toEqual([
      ["2026-11", 750_000],
      ["2026-12", 300_000],
    ]);

    const rapor = finansRaporTablosu(vt, { firmaId: null, bugun: "2026-11-10" });
    expect(rapor.satirlar).toHaveLength(3);
    expect(rapor.toplam?.tutar).toBe("10500.00");

    // Güncelleme ve silme
    finansOdemeKaydet(vt, {
      id: id2, firmaId: f2, tur: "SGK", donem: "2026-11", baslik: "Beta SGK Güncel",
      alici: "SGK", vadeTarihi: "2026-11-15", tutarKurus: 550_000,
    });
    finansOdemeSil(vt, id3);
    expect(finansOzeti(vt, { firmaId: null }).satirlar.map((x) => x.id)).toEqual([id1, id2]);
  });

  it("maasListesi: 1./2. ödeme ayrımı, IBAN doğrulama, arabuluculuk hariç tutma ve finans bağı", () => {
    const sube2 = ekle(vt, "sube", { firma_id: firma, kod: "02", ad: "Şube 2", isveren_istisna_orani: "0.02" });
    guncelle(vt, "personel", ali, { banka_adi: "Garanti", iban: "TR330006100519786457841326" });
    guncelle(vt, "personel", veli, { sube_id: sube2, banka_adi: "Akbank", iban: "TR000000000000000000000000" }); // hatalı IBAN
    const can = ekle(vt, "personel", {
      firma_id: firma, sube_id: sube, ad: "Can", soyad: "Ak",
      ise_giris: "2024-01-01", ucret_kurus: 2_500_000, banka_adi: null, iban: null, // IBAN yok
    });

    const taslak = bordroGetir(vt, firma, 2026, 11);
    const sAli = taslak.satirlar.find((s) => s.personelId === ali)!;
    const sVeli = taslak.satirlar.find((s) => s.personelId === veli)!;
    const sCan = taslak.satirlar.find((s) => s.personelId === can)!;
    sAli.puantaj.fm1Saat = "4";
    puantajKaydet(vt, firma, 2026, 11, [
      { personelId: ali, puantaj: sAli.puantaj },
      { personelId: veli, puantaj: sVeli.puantaj },
      { personelId: can, puantaj: sCan.puantaj },
    ]);
    odemeBirinciSabitle(vt, firma, 2026, 11, [{ personelId: ali }, { personelId: veli }, { personelId: can }]);

    // Can için Kasım arabuluculuk anlaşması -> Maaş Listesinde ödemeye çıkmaz
    arabuluculukKaydet(vt, firma, {
      personelId: can, basvurucu: null, basvuruTarihi: "2026-11-20", arabulucu: "Av. X",
      buroDosyaNo: "2026/10", toplantiTarihi: "2026-11-25", durum: "ANLAŞMA", anlasmaTarihi: "2026-11-25",
      anlasmaTutarKurus: 2_500_000, odemeVadesi: "2026-12-05", odemeTarihi: null,
      bordroDonemi: "2026-11", arabulucuUcretPayi: null, arabulucuUcretKurus: null, aciklama: null,
      kalemler: [], vadeler: [],
    });

    finansSenkronize(vt, firma, 2026, 11);

    const m1 = maasListesi(vt, firma, 2026, 11, "BIRINCI");
    expect(m1.odenecekKisi).toBe(2); // Ali + Veli (Can arabuluculukta hariç)
    expect(m1.hazirKisi).toBe(1); // Ali
    expect(m1.ibanSorunluKisi).toBe(1); // Veli hatalı IBAN
    expect(m1.arabuluculukHaricKisi).toBe(1); // Can
    expect(m1.satirlar.find((s) => s.personelId === ali)!.durum).toBe("HAZIR");
    expect(m1.satirlar.find((s) => s.personelId === veli)!.durum).toBe("IBAN_HATALI");
    expect(m1.satirlar.find((s) => s.personelId === can)!).toMatchObject({ durum: "ARABULUCULUK", odenecekKurus: 0 });
    expect(m1.bankaOzeti.map((b) => b.ad)).toEqual(expect.arrayContaining(["Garanti", "Akbank"]));
    expect(m1.subeOzeti).toHaveLength(2);
    expect(m1.finansBag).toMatchObject({ tur: "MAAS_1", farkKurus: 0 });

    const m2 = maasListesi(vt, firma, 2026, 11, "IKINCI");
    expect(m2.odenecekKisi).toBe(1); // Yalnız Ali'nin FM1 2. ödemesi
    expect(m2.finansBag).toMatchObject({ tur: "MAAS_2", farkKurus: 0 });

    // Excel tablosu filtreleri
    const tumExcel = maasListesiRaporTablosu(vt, firma, 2026, 11, "BIRINCI");
    expect(tumExcel.satirlar).toHaveLength(2);
    const sadeceHazir = maasListesiRaporTablosu(vt, firma, 2026, 11, "BIRINCI", { sadeceHazir: true });
    expect(sadeceHazir.satirlar).toHaveLength(1);
    expect(sadeceHazir.satirlar[0]!.banka).toBe("Garanti");
    const akbankExcel = maasListesiRaporTablosu(vt, firma, 2026, 11, "BIRINCI", { banka: "Akbank" });
    expect(akbankExcel.satirlar).toHaveLength(1);
  });
});
