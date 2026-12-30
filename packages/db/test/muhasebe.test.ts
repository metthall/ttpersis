import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, arabuluculukKaydet, bordroGetir, cikisKaydet, ekle,
  konsolideMaliyet, kurusa, maliyetTicariKaydet, maliyetTicariListe, maliyetTicariTopluKaydet,
  maliyetYanHakKaydet, maliyetYanHakListe, maliyetYanHakSil,
  puantajKaydet, reelMaliyet, tahakkukIcmali, yillikMaliyet,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;
let lokMagaza: number;
let lokMerkez: number;
let ali: number;
let veli: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-muhasebe-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "F1", unvan: "Birinci A.Ş.", otomatik_bes: "DAHIL" });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez Şube", isveren_istisna_orani: "0.05" });
  lokMagaza = ekle(vt, "lokasyon", {
    firma_id: firma, kod: "KT35", ad: "Adana REAL", birim: "MAĞAZA",
    konsept: "AVM", kategori: "B", bolge: "Akdeniz", il: "ADANA", norm_kadro: 5, durum: "NORMAL",
  });
  lokMerkez = ekle(vt, "lokasyon", {
    firma_id: firma, kod: "MRKZ", ad: "Genel Merkez", birim: "MERKEZ", durum: "NORMAL",
  });
  ali = ekle(vt, "personel", {
    firma_id: firma, sube_id: sube, lokasyon_id: lokMagaza, ad: "Ali", soyad: "Kaya",
    ise_giris: "2020-01-01", ucret_kurus: 4_000_000, gorev: "Mağaza Müdürü", departman: "MAĞAZA",
    bes_uygula: 1, bes_sekli: "TUTAR", bes_tutar_kurus: 100_000,
  });
  veli = ekle(vt, "personel", {
    firma_id: firma, sube_id: sube, lokasyon_id: lokMagaza, ad: "Veli", soyad: "Demir",
    ise_giris: "2022-05-01", ucret_kurus: 3_000_000, gorev: "Satış Temsilcisi", departman: "MAĞAZA",
    grup: "EMEKLİ",
  });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("muhasebe ve maliyet modülü (Faz 10d, şema v26)", () => {
  it("şema v26: lokasyon nitelikleri, yan hak ve ticari toplu kayıt", () => {
    const yhId = maliyetYanHakKaydet(vt, {
      firmaId: firma, yil: 2026, ay: 11, tur: "Multinet", birim: "MAĞAZA",
      toplamKurus: 500_000, indirimKurus: 50_000,
    });
    const yhListe = maliyetYanHakListe(vt, firma, 2026, 11);
    expect(yhListe).toHaveLength(1);
    expect(yhListe[0]).toMatchObject({ id: yhId, tur: "MULTİNET", netKurus: 450_000 });

    // Aynı anahtarla upsert günceller
    maliyetYanHakKaydet(vt, {
      firmaId: firma, yil: 2026, ay: 11, tur: "MULTİNET", birim: "MAĞAZA",
      toplamKurus: 600_000, indirimKurus: 100_000,
    });
    expect(maliyetYanHakListe(vt, firma, 2026, 11)[0]!.netKurus).toBe(500_000);

    const toplu = maliyetTicariTopluKaydet(vt, firma, 2026, 11, [
      { kod: "kt35", ciroKurus: 50_000_000, kotaKurus: 40_000_000, adet: 120 },
      { kod: "ONLINE", ciroKurus: 10_000_000, kotaKurus: 0, adet: 30 },
      { kod: "BILINMEYEN", ciroKurus: 100_000, kotaKurus: 0 },
    ]);
    expect(toplu).toEqual({ yazilan: 2, bulunamayan: ["BILINMEYEN"] });
    expect(maliyetTicariListe(vt, firma, 2026, 11)).toHaveLength(2);

    maliyetYanHakSil(vt, yhId);
    expect(maliyetYanHakListe(vt, firma, 2026, 11)).toHaveLength(0);
  });

  it("tahakkukIcmali: şube × NORMAL/EMEKLİ kırılımı ve kesintiler toplamı", () => {
    ekle(vt, "avans", { personel_id: ali, tarih: "2026-11-10", tutar_kurus: 200_000, kesinti_donemi: "2026-11" });
    const taslak = bordroGetir(vt, firma, 2026, 11);
    puantajKaydet(vt, firma, 2026, 11, taslak.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));

    const icmal = tahakkukIcmali(vt, firma, 2026, 11);
    const beklenenBes = taslak.satirlar.find((s) => s.personelId === ali)!.puantaj.kesintiler["BES KESİNTİSİ"]!;
    expect(icmal.tahakkuk).toHaveLength(2); // NORMAL ve EMEKLİ
    expect(icmal.tahakkukToplam.kisiSayisi).toBe(2);
    expect(icmal.tahakkukToplam.besKurus).toBe(beklenenBes);
    expect(icmal.kesintiToplam.avansKurus).toBe(200_000);
    expect(icmal.kesintiToplam.besKurus).toBe(beklenenBes);
    expect(icmal.kesintiToplam.toplamKesintiKurus).toBe(200_000 + beklenenBes);

    // Tahakkuk toplamında net + sgk + gv + damga + kesintiler === işveren maliyeti
    const t = icmal.tahakkukToplam;
    expect(t.netOdenecekKurus + t.netSgkPrimiKurus + t.odenecekGvKurus + t.damgaKurus + icmal.kesintiToplam.toplamKesintiKurus)
      .toBe(t.isverenMaliyetiKurus);
  });

  it("konsolideMaliyet: çoklu firma, vergi (GV+damga) kırılımı, kuruş eşitliği ve ticari oranlar", () => {
    const f2 = ekle(vt, "firma", { kod: "F2", unvan: "İkinci Ltd." });
    const s2 = ekle(vt, "sube", { firma_id: f2, kod: "01", ad: "Şube", isveren_istisna_orani: "0.02" });
    const can = ekle(vt, "personel", {
      firma_id: f2, sube_id: s2, ad: "Can", soyad: "Ak", ise_giris: "2023-01-01", ucret_kurus: 3_500_000,
    });
    const t1 = bordroGetir(vt, firma, 2026, 11);
    puantajKaydet(vt, firma, 2026, 11, t1.satirlar.map((s) => ({
      personelId: s.personelId,
      puantaj: s.personelId === ali
        ? { ...s.puantaj, odemeler: { ...s.puantaj.odemeler, "TEŞVİK PRİMİ": 500_000 } }
        : s.puantaj,
    })));
    const t2 = bordroGetir(vt, f2, 2026, 11);
    puantajKaydet(vt, f2, 2026, 11, [{ personelId: can, puantaj: t2.satirlar[0]!.puantaj }]);

    maliyetYanHakKaydet(vt, { firmaId: firma, yil: 2026, ay: 11, birim: "MAĞAZA", toplamKurus: 400_000, indirimKurus: 0 });
    maliyetTicariKaydet(vt, { firmaId: firma, yil: 2026, ay: 11, lokasyonId: lokMagaza, ciroKurus: 100_000_000, kotaKurus: 80_000_000, adet: 200 });
    maliyetTicariKaydet(vt, { firmaId: firma, yil: 2026, ay: 11, lokasyonId: null, kanal: "ONLINE", ciroKurus: 20_000_000 });

    const kon = konsolideMaliyet(vt, null, 2026, 11);
    expect(kon.firmalar.map((x) => x.firmaKod)).toEqual(["F1", "F2"]);

    const m = kon.toplam;
    expect(m.vergiKurus).toBe(m.gvKurus + m.damgaKurus);
    expect(m.netOdenecekKurus + m.sgkPrimiKurus + m.vergiKurus + m.kesintilerKurus).toBe(m.bordroKurus);
    expect(m.toplamMaliyetKurus).toBe(m.bordroKurus + m.yanHakKurus + m.tazminatKurus);
    expect(m.genelCiroKurus).toBe(120_000_000);
    expect(m.magazaPrimNetKurus).toBe(500_000);
    expect(m.kotaUstu100Sayisi).toBe(1);
    expect(m.maliyetCiroOrani).toBeCloseTo(m.toplamMaliyetKurus / 120_000_000, 6);
    expect(m.primCiroOrani).toBeCloseTo(500_000 / 100_000_000, 6);
    expect(m.kotaBasariOrani).toBeCloseTo(100_000_000 / 80_000_000, 6);
  });

  it("tazminat çift sayım koruması: arabuluculuk kıdemi çıkışı bastırır, bordroya giren ihbar tekrar eklenmez", () => {
    // Ali çıkış kaydı: kıdem + ihbar. Önce ihbar Tazminat Bordrosu'nda: tazminat gideri; sonra istisna: ücret bordrosunda
    const g = { cikisTarihi: "2026-11-20", cikisKodu: "04", kidemHak: true, ihbarHak: true, izinGun: "0" };
    const ayri = cikisKaydet(vt, ali, g);
    const ak = konsolideMaliyet(vt, firma, 2026, 11);
    expect(ak.toplam.ihbarKurus).toBe(kurusa(ayri.ihbar!.brut));
    expect(ak.tazminatlar.find((t) => t.tur === "IHBAR")).toMatchObject({ bordroyaDahil: false, netKurus: kurusa(ayri.ihbar!.vergi!.net), gvKurus: kurusa(ayri.ihbar!.vergi!.gelirVergisi), damgaKurus: kurusa(ayri.ihbar!.vergi!.damga) });
    const cikis = cikisKaydet(vt, ali, { ...g, ihbarBordroyaYaz: true });
    const b11 = bordroGetir(vt, firma, 2026, 11);
    puantajKaydet(vt, firma, 2026, 11, b11.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));

    // Önce sadece çıkış kaydı varken: kıdem tazminata girer, ihbar bordroda olduğu için tekrar eklenmez
    let kon = konsolideMaliyet(vt, firma, 2026, 11);
    expect(kon.toplam.kidemKurus).toBe(kurusa(cikis.kidem!.brut));
    expect(kon.toplam.ihbarKurus).toBe(0);
    expect(kon.tazminatlar.find((t) => t.tur === "IHBAR")?.bordroyaDahil).toBe(true);

    // Şimdi Ali için KIDEM kalemi içeren arabuluculuk anlaşması ve ortak ücret ekleyelim
    arabuluculukKaydet(vt, firma, {
      personelId: ali, basvurucu: null, basvuruTarihi: "2026-11-22", arabulucu: null, buroDosyaNo: null,
      toplantiTarihi: null, durum: "ANLAŞMA", anlasmaTarihi: "2026-11-25", anlasmaTutarKurus: 2_500_000,
      odemeVadesi: "2026-12-05", odemeTarihi: null, bordroDonemi: null,
      arabulucuUcretPayi: "ORTAK", arabulucuUcretKurus: 400_000, aciklama: null,
      kalemler: [{ yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "KIDEM", tutarKurus: 2_500_000, aciklama: null, sira: 1 }],
      vadeler: [{ vadeTarihi: "2026-12-05", tutarKurus: 2_500_000, odemeTarihi: null, aciklama: null, sira: 1 }],
    });

    kon = konsolideMaliyet(vt, firma, 2026, 11);
    // Çıkış kıdemi bastırıldı; yalnız arabuluculuk kıdemi (2.500.000) + ortak arabulucu ücreti (200.000)
    expect(kon.toplam.kidemKurus).toBe(2_500_000);
    expect(kon.toplam.arabulucuUcretKurus).toBe(200_000);
    expect(kon.toplam.tazminatKurus).toBe(2_700_000);
  });

  it("yillikMaliyet & reelMaliyet: 12 ay zaman serisi, departman ve görev bazlı kazançlar", () => {
    const can = ekle(vt, "personel", {
      firma_id: firma, sube_id: sube, lokasyon_id: lokMerkez, ad: "Can", soyad: "Öz",
      ise_giris: "2021-01-01", ucret_kurus: 5_000_000, gorev: "Muhasebe Uzmanı", departman: "MUHASEBE",
    });

    const b10 = bordroGetir(vt, firma, 2026, 10);
    puantajKaydet(vt, firma, 2026, 10, b10.satirlar.map((s) => ({ personelId: s.personelId, puantaj: s.puantaj })));
    const b11 = bordroGetir(vt, firma, 2026, 11);
    puantajKaydet(vt, firma, 2026, 11, b11.satirlar.map((s) => ({
      personelId: s.personelId,
      puantaj: s.personelId === ali ? { ...s.puantaj, fm1Saat: "10" } : s.puantaj,
    })));
    expect(can).toBeGreaterThan(0);

    maliyetTicariKaydet(vt, { firmaId: firma, yil: 2026, ay: 11, lokasyonId: lokMagaza, ciroKurus: 80_000_000, kotaKurus: 75_000_000, adet: 90 });

    const yil = yillikMaliyet(vt, firma, 2026);
    expect(yil.aylar.filter((a) => a.kayitli).map((a) => a.ay)).toEqual([10, 11]);
    expect(yil.departmanlar.map((d) => d.departman).sort()).toEqual(["MAĞAZA", "MUHASEBE"]);
    expect(yil.toplam.toplamMaliyetKurus).toBe(
      yil.aylar[9]!.metrik.toplamMaliyetKurus + yil.aylar[10]!.metrik.toplamMaliyetKurus,
    );

    const reel = reelMaliyet(vt, firma, 2026, 11);
    const kt35 = reel.satirlar.find((s) => s.kod === "KT35")!;
    expect(kt35.kisiSayisi).toBe(2);
    expect(kt35.normKadro).toBe(5);
    expect(kt35.ciroKurus).toBe(80_000_000);
    expect(kt35.mudurKurus).toBeGreaterThan(0);
    expect(kt35.satisMakKurus).toBeGreaterThan(0);
    expect(kt35.satisOrtKurus).toBe(kt35.satisMakKurus);
    expect(kt35.kasaKurus).toBeNull();
  });
});
