import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ICRA_CEVAP_GUN, Veritabani, arabuluculukBordroDahilKisiler, arabuluculukBordrodanOner, arabuluculukKaydet,
  arabuluculukKontrol, bankaListesi, belgeVerisi, bordroGetir, cevapSonTarihiOner, cikisKaydet,
  ekle, guncelle, hukukOzeti, icraDosyasiKontrol, puantajKaydet, sil,
} from "../src/index.js";

/** Testlerde gerçek sicil numarası = kayıt numarası (ekranlar dahili id'yi sicil diye göstermez). */
const ekleSicilli = (vt: Veritabani, d: Record<string, string | number | null>) => { const id = ekle(vt, "personel", d); guncelle(vt, "personel", id, { sicil_no: String(id) }); return id; };


let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;
let ali: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-hukuk-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  ali = ekleSicilli(vt, {
    firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Kaya",
    ise_giris: "2020-01-01", ucret_kurus: 4_000_000,
  });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("hukuki takip (Faz 10c)", () => {
  it("cevap son tarihi +7 gün önerir ve ay/yıl geçişini doğru hesaplar", () => {
    expect(ICRA_CEVAP_GUN).toBe(7);
    expect(cevapSonTarihiOner("2026-12-28")).toBe("2027-01-04");
    expect(() => cevapSonTarihiOner("2026-02-30")).toThrow(/tebliğ/);
  });

  it("Tüm firmalar (firmaId null): firmaların dosyaları birleşir, satırlar firma/şube/lokasyon bağlamı taşır", () => {
    const icraA = ekle(vt, "icra_dosyasi", { personel_id: ali, tur: "NAFAKA", sira: 1, oran: "0.25", baslangic: "2026-11", teblig_tarihi: "2026-11-01", cevap_son_tarihi: "2026-11-08", durum: "AÇIK" });
    const f2 = ekle(vt, "firma", { kod: "ZETA", unvan: "Zeta Ltd." });
    const s2 = ekle(vt, "sube", { firma_id: f2, kod: "ZS", ad: "Z şube" });
    const l2 = ekle(vt, "lokasyon", { firma_id: f2, kod: "ZL", ad: "Z mağaza" });
    const veli = ekleSicilli(vt, { firma_id: f2, sube_id: s2, lokasyon_id: l2, ad: "Veli", soyad: "Demir", ise_giris: "2020-01-01", ucret_kurus: 100 });
    const icraB = ekle(vt, "icra_dosyasi", { personel_id: veli, tur: "HACİZ", sira: 1, oran: "0.25", baslangic: "2026-11", teblig_tarihi: "2026-11-02", cevap_son_tarihi: "2026-11-09", durum: "AÇIK" });
    const tum = hukukOzeti(vt, null, "2026-11-10");
    expect(tum.icralar.map((i) => i.id).sort()).toEqual([icraA, icraB].sort());
    const b = tum.icralar.find((i) => i.id === icraB)!;
    expect([b.firmaKod, b.subeKod, b.lokasyonAd]).toEqual(["ZETA", "ZS", "Z mağaza"]);
    expect(tum.icralar.find((i) => i.id === icraA)!.firmaKod).toBe("ACME");
    expect(tum.sureler.map((x) => x.kayitId)).toEqual([icraA, icraB]); // en gecikmiş önce
    expect(hukukOzeti(vt, f2, "2026-11-10").icralar.map((i) => i.id)).toEqual([icraB]);
  });

  it("icra takip özeti kesilen/kalan tutarları ve cevap sürelerini hesaplar", () => {
    const icraId = ekle(vt, "icra_dosyasi", {
      personel_id: ali, tur: "HACİZ", sira: 1, icra_dairesi: "İstanbul 1. İcra", dosya_no: "2026/100",
      alacakli: "ABC Finans", toplam_borc_kurus: 2_500_000, oran: "0.25", baslangic: "2026-11",
      teblig_tarihi: "2026-11-01", cevap_son_tarihi: "2026-11-08", durum: "AÇIK",
      icra_iban: "TR330006100519786457841326",
    });

    // Kasım bordrosunu kaydet (icra kesintisi otomatik bordroya girer)
    const b = bordroGetir(vt, firma, 2026, 11).satirlar[0]!;
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: ali, puantaj: b.puantaj }]);

    const ozet = hukukOzeti(vt, firma, "2026-11-10");
    expect(ozet.icralar).toHaveLength(1);
    const satir = ozet.icralar[0]!;
    expect(satir.kesilenKurus).toBe(1_000_000); // 40.000 TL netin 1/4'ü = 10.000 TL
    expect(satir.kalanKurus).toBe(1_500_000);
    expect(satir.cevapKalanGun).toBe(-2); // 10 Kasım'da 8 Kasım son tarih 2 gün gecikmiş
    expect(ozet.sureler[0]).toMatchObject({ kaynak: "İCRA", kayitId: icraId, kalanGun: -2 });

    // Cevaplandı işaretlenince yaklaşan sürelerden düşer
    guncelle(vt, "icra_dosyasi", icraId, { durum: "CEVAPLANDI", cevap_tarihi: "2026-11-10" });
    expect(hukukOzeti(vt, firma, "2026-11-10").sureler).toHaveLength(0);

    // Geçersiz tebliğ tarihi kontrolü
    expect(() => icraDosyasiKontrol(vt, { personel_id: ali, baslangic: "2026-11", teblig_tarihi: "01.11.2026" }))
      .toThrow(/Tebliğ tarihi/);
  });

  it("arabuluculuk kontrolleri, toplantı/ödeme süreleri ve denetim izi", () => {
    const f2 = ekle(vt, "firma", { kod: "B", unvan: "B Ltd." });
    expect(() => arabuluculukKontrol(vt, { firma_id: f2, personel_id: ali, basvuru_tarihi: "2026-11-01" }))
      .toThrow(/firmaya ait değil/);
    expect(() => arabuluculukKontrol(vt, { firma_id: firma, basvuru_tarihi: "2026-11-01" }))
      .toThrow(/başvurucu/);
    expect(() => arabuluculukKontrol(vt, { firma_id: firma, personel_id: ali, basvuru_tarihi: "2026-13-01" }))
      .toThrow(/Başvuru tarihi/);

    const a1 = ekle(vt, "arabuluculuk", {
      firma_id: firma, personel_id: ali, basvuru_tarihi: "2026-11-01",
      arabulucu: "Av. Can Ak", buro_dosya_no: "2026/45", toplanti_tarihi: "2026-11-20", durum: "GÖRÜŞME",
    });
    const a2 = ekle(vt, "arabuluculuk", {
      firma_id: firma, basvurucu: "Eski Çalışan", basvuru_tarihi: "2026-10-15",
      buro_dosya_no: "2026/12", durum: "ANLAŞMA", anlasma_tarihi: "2026-11-05",
      anlasma_tutar_kurus: 7_500_000, odeme_vadesi: "2026-11-15",
    });

    const ozet = hukukOzeti(vt, firma, "2026-11-12");
    expect(ozet.arabuluculuklar).toHaveLength(2);
    expect(ozet.sureler.map((s) => [s.tur, s.kalanGun])).toEqual([
      ["ODEME", 3],
      ["TOPLANTI", 8],
    ]);

    guncelle(vt, "arabuluculuk", a2, { odeme_tarihi: "2026-11-14" });
    expect(hukukOzeti(vt, firma, "2026-11-12").sureler.map((s) => s.kayitId)).toEqual([a1]);

    sil(vt, "arabuluculuk", a1);
    const iz = vt.tum<{ islem: string }>("SELECT islem FROM denetim_izi WHERE tablo = 'arabuluculuk' ORDER BY id");
    expect(iz.map((x) => x.islem)).toEqual(["EKLE", "EKLE", "GÜNCELLE", "SİL"]);
  });

  it("belgeVerisi icra ve arabuluculuk alanlarını biçimli doldurur", () => {
    const icraId = ekle(vt, "icra_dosyasi", {
      personel_id: ali, tur: "HACİZ", sira: 2, icra_dairesi: "Ankara 4. İcra", dosya_no: "2026/77",
      alacakli: "XYZ A.Ş.", toplam_borc_kurus: 1_200_000, baslangic: "2026-11",
      teblig_tarihi: "2026-11-02", cevap_son_tarihi: "2026-11-09", icra_iban: "TR330006100519786457841326",
    });
    const arabId = ekle(vt, "arabuluculuk", {
      firma_id: firma, personel_id: ali, basvuru_tarihi: "2026-11-01",
      arabulucu: "Av. Deniz", buro_dosya_no: "2026/88", durum: "ANLAŞMA",
      anlasma_tarihi: "2026-11-10", anlasma_tutar_kurus: 5_000_000, odeme_vadesi: "2026-11-25",
    });

    const v = belgeVerisi(vt, ali, { icraId, arabuluculukId: arabId }) as Record<string, Record<string, string | number>>;
    expect(v.icra).toMatchObject({
      daire: "Ankara 4. İcra", dosya_no: "2026/77", sira: 2,
      toplam_borc: "12.000,00", toplam_borc_yazi: "on iki bin Türk lirası",
      teblig_tarihi: "02.11.2026", iban: "TR33 0006 1005 1978 6457 8413 26",
    });
    expect(v.arabuluculuk).toMatchObject({
      arabulucu: "Av. Deniz", dosya_no: "2026/88",
      anlasma_tutar: "50.000,00", anlasma_tutar_yazi: "elli bin Türk lirası",
      odeme_vadesi: "25.11.2026",
    });

    const veli = ekleSicilli(vt, { firma_id: firma, sube_id: sube, ad: "Veli", soyad: "Ak", ise_giris: "2021-01-01" });
    expect(() => belgeVerisi(vt, veli, { icraId })).toThrow(/ait değil/);
    expect(() => belgeVerisi(vt, veli, { arabuluculukId: arabId })).toThrow(/ait değil/);
  });

  it("arabuluculuk bordro/çıkış önerisi, çoklu vade, mutabakat ve banka listesi dışlama", () => {
    // 12.10.2026 çıkışlı personel: kıdem + Ekim bordrosu (maaş + mesai + prim)
    guncelle(vt, "personel", ali, {
      ise_giris: "2024-01-01", ucret_kurus: 4_000_000, iban: "TR330006100519786457841326",
    });
    const veli = ekleSicilli(vt, {
      firma_id: firma, sube_id: sube, ad: "Veli", soyad: "Normal",
      ise_giris: "2023-01-01", ucret_kurus: 3_500_000, iban: "TR330006100519786457841326",
    });
    const cikis = cikisKaydet(vt, ali, { cikisTarihi: "2026-10-12", cikisKodu: "17", kidemHak: true, ihbarHak: true, izinGun: "13" });
    const ekimAli = bordroGetir(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ali)!;
    puantajKaydet(vt, firma, 2026, 10, [{
      personelId: ali,
      puantaj: {
        ...ekimAli.puantaj,
        odemeler: { ...ekimAli.puantaj.odemeler, "FAZLA MESAİ": 650_000, "TEŞVİK PRİMİ": 1_280_000 },
      },
    }]);
    const ekimSon = bordroGetir(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ali)!;
    const ekimNet = Math.round(Number(ekimSon.sonuc!.netOdenecek) * 100);

    const oneri = arabuluculukBordrodanOner(vt, firma, ali);
    expect(oneri.bordroDonemi).toBe("2026-10");
    expect(oneri.bordroNetKurus).toBe(ekimNet);
    const kalemBordroNet = oneri.kalemler
      .filter((k) => k.kaynak === "BORDRO")
      .reduce((t, k) => t + (k.yon === "HAKEDİŞ" ? k.tutarKurus : -k.tutarKurus), 0);
    expect(kalemBordroNet).toBe(ekimNet);
    expect(oneri.kalemler.find((k) => k.tur === "KIDEM")!.tutarKurus).toBe(Math.round(Number(cikis.kidem!.net) * 100));

    // Kaydet: hakediş + ek kesinti + 2 taksit vade + arabulucu ücreti
    const kalemler = [
      ...oneri.kalemler,
      { yon: "KESİNTİ" as const, tur: "AVANS" as const, ad: "Avans Kesintisi", kaynak: "EK" as const, tutarKurus: 100_000, aciklama: null, sira: 99 },
    ];
    const hakedisTop = kalemler.filter((k) => k.yon === "HAKEDİŞ").reduce((t, k) => t + k.tutarKurus, 0);
    const kesintiTop = kalemler.filter((k) => k.yon === "KESİNTİ").reduce((t, k) => t + k.tutarKurus, 0);
    const beklenenAnlasma = hakedisTop - kesintiTop;

    const arabId = arabuluculukKaydet(vt, firma, {
      personelId: ali, basvurucu: null, basvuruTarihi: "2026-10-20",
      arabulucu: "Av. Ece", buroDosyaNo: "2026/301", toplantiTarihi: "2026-11-01",
      durum: "ANLAŞMA", anlasmaTarihi: "2026-11-01", anlasmaTutarKurus: null,
      odemeVadesi: null, odemeTarihi: null, bordroDonemi: "2026-10",
      arabulucuUcretPayi: "İŞVEREN", arabulucuUcretKurus: 1_500_000, aciklama: "Mağaza kapanış",
      kalemler,
      vadeler: [
        { vadeTarihi: "2026-11-13", tutarKurus: 1_000_000, odemeTarihi: "2026-11-13", aciklama: "1. taksit", sira: 1 },
        { vadeTarihi: "2026-11-30", tutarKurus: beklenenAnlasma - 1_000_000, odemeTarihi: null, aciklama: "2. taksit", sira: 2 },
      ],
    });

    const ozet = hukukOzeti(vt, firma, "2026-11-15");
    const kayit = ozet.arabuluculuklar.find((a) => a.id === arabId)!;
    expect(kayit.anlasmaTutarKurus).toBe(beklenenAnlasma);
    expect(kayit.arabulucuUcretPayi).toBe("İŞVEREN");
    expect(kayit.arabulucuUcretKurus).toBe(1_500_000);
    expect(kayit.mutabakat).toMatchObject({ donem: "2026-10", bordroNetKurus: ekimNet, kalemBordroNetKurus: ekimNet, uyumlu: true });
    expect(kayit.vadeFarkKurus).toBe(0);
    // Ödenmemiş 2. taksit sürelerde görünür
    expect(ozet.sureler.filter((s) => s.kayitId === arabId)).toHaveLength(1);
    expect(ozet.sureler.find((s) => s.kayitId === arabId)!.tarih).toBe("2026-11-30");

    // Banka listesi: Ali Ekim ayında arabuluculuk anlaşmasına dahil olduğu için çıkmaz, Veli çıkar
    expect([...arabuluculukBordroDahilKisiler(vt, firma, 2026, 10)]).toEqual([ali]);
    const banka = bankaListesi(vt, firma, 2026, 10, "TUMU");
    expect(banka.satirlar.map((r) => Number(r.sicil))).toEqual([veli]);
    expect(banka.uyarilar.some((u) => u.includes("arabuluculuk anlaşmasına dahil"))).toBe(true);

    // Belge sözlüğü yeni alanlar
    const bv = belgeVerisi(vt, ali, { arabuluculukId: arabId }) as Record<string, Record<string, string | number>>;
    expect(bv.arabuluculuk!.ucret_payi).toBe("1/1 İşveren");
    expect(bv.arabuluculuk!.ucret).toBe("15.000,00");
    expect(String(bv.arabuluculuk!.kalemler_ozet)).toContain("Kıdem Tazminatı");
    expect(String(bv.arabuluculuk!.vadeler_ozet)).toContain("13.11.2026");

    // ANLAŞMAMA durumuna geçerse Ekim banka listesine geri döner
    guncelle(vt, "arabuluculuk", arabId, { durum: "ANLAŞMAMA" });
    expect(bankaListesi(vt, firma, 2026, 10, "TUMU").satirlar.map((r) => Number(r.sicil))).toEqual([ali, veli]);
  });
});
