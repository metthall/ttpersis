import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, ayDonemleri, ekle, faturaDonemi, kdvHesapla, mesaiSaati, taseronAnahtar, taseronDonemHesabi, taseronFaturaKaydet,
  satirTutari, taseronHesapla, taseronKontrol, taseronTeklifHesapla, taseronOzeti, taseronParametreDogrula, taseronPersonelKaydet, taseronPuantajAktar,
  taseronPuantajOnizle, taseronSgkKaydet, taseronSgkMutabakat, taseronSurumKaydet,
} from "../src/index.js";
import type { TaseronParametreleri, TaseronPuantajDosyasi, TaseronPuantajGirdisi } from "../src/index.js";

const P: TaseronParametreleri = {
  hesapBirimi: "GUN",
  fiyatlarKurus: { A: 310_000, B: 365_000 },
  mesai: { acik: true, esikCikis: "18:00", saatUcretiKurus: 27_500, yuvarlama: "TAM" },
  haftaSonuCarpan: 1,
  kdvOrani: 20,
  tevkifat: { pay: 9, payda: 10 },
};

const g = (o: Partial<TaseronPuantajGirdisi>): TaseronPuantajGirdisi => ({
  personelId: 1, ad: "Personel A", yerId: 1, yer: "Yer 1", grup: "A", tarih: "2026-12-01", giris: "08:30", cikis: "18:00", mesaiSaat: null, ...o,
});

describe("taşeron teklif (günlük maliyet → fatura)", () => {
  const T = {
    netKurus: 100_000, yolKurus: 20_000, yemekKurus: 30_000, kiyafetKurus: 2_000, isgKurus: 5_000, digerPersonelKurus: 0,
    sgkIsciKurus: 15_000, issizlikIsciKurus: 1_000, gvKurus: 8_000, damgaKurus: 500, sgkIsverenKurus: 22_000, issizlikIsverenKurus: 2_000,
    digerGiderKurus: 0, hizmetBedeliYuzde: 14,
  };
  it("personel + yasal = maliyet; hizmet bedeli eklenerek günlük fatura", () => {
    expect(taseronTeklifHesapla(T)).toEqual({ personelToplamKurus: 157_000, yasalToplamKurus: 48_500, gunlukMaliyetKurus: 205_500, hizmetBedeliKurus: 28_770, gunlukFaturaKurus: 234_270 });
  });
  it("hizmet bedeli kuruşa yarım yukarı yuvarlanır; ondalıklı oran çalışır", () => {
    // 2.754,27 × %14 = 385,5978 → 385,60
    const t = { ...T, netKurus: 275_427, yolKurus: 0, yemekKurus: 0, kiyafetKurus: 0, isgKurus: 0, sgkIsciKurus: 0, issizlikIsciKurus: 0, gvKurus: 0, damgaKurus: 0, sgkIsverenKurus: 0, issizlikIsverenKurus: 0 };
    expect(taseronTeklifHesapla(t)).toMatchObject({ hizmetBedeliKurus: 38_560, gunlukFaturaKurus: 313_987 });
    expect(taseronTeklifHesapla({ ...T, hizmetBedeliYuzde: 12.5 }).hizmetBedeliKurus).toBe(25_688);   // 205.500 × %12,5 = 25.687,5 kuruş → yarım yukarı 25.688
  });
  it("parametre doğrulaması teklifi korur; negatif/kesirli tutar reddedilir", () => {
    const p = taseronParametreDogrula({ ...P, teklif: { A: T } });
    expect(p.teklif?.A?.netKurus).toBe(100_000);
    expect(() => taseronParametreDogrula({ ...P, teklif: { A: { ...T, gvKurus: -1 } } })).toThrow(/gvKurus/);
    expect(() => taseronParametreDogrula({ ...P, teklif: { A: { ...T, hizmetBedeliYuzde: 120 } } })).toThrow(/oran/);
  });
});

describe("taşeron hesap (saf)", () => {
  it("15 günlük dönem sınırları", () => {
    expect(faturaDonemi("2026-12-03")).toEqual({ bas: "2026-12-01", bit: "2026-12-15" });
    expect(faturaDonemi("2026-12-16")).toEqual({ bas: "2026-12-16", bit: "2026-12-31" });
    expect(faturaDonemi("2027-02-20")).toEqual({ bas: "2027-02-16", bit: "2027-02-28" });
    expect(ayDonemleri("2028-02")[1]!.bit).toBe("2028-02-29");
  });

  it("KDV ve tevkifat gerçek e-fatura örneğiyle kuruşu kuruşuna tutar (matrah 183.850,14 → ödenecek 187.527,14)", () => {
    expect(kdvHesapla(18_385_014, P)).toEqual({ kdvKurus: 3_677_003, tevkifatKurus: 3_309_303, odenecekKurus: 18_752_714 });
    expect(kdvHesapla(10_000, { kdvOrani: 20, tevkifat: null })).toEqual({ kdvKurus: 2_000, tevkifatKurus: 0, odenecekKurus: 12_000 });
  });

  it("mesai: eşikten sonrası, yuvarlama ve ertesi güne sarkma", () => {
    expect(mesaiSaati("08:30", "22:00", P)).toBe(4);
    expect(mesaiSaati("08:30", "18:00", P)).toBe(0);
    expect(mesaiSaati("08:30", "20:45", P)).toBe(2);
    expect(mesaiSaati("08:30", "20:45", { ...P, mesai: { ...P.mesai, yuvarlama: "YARIM" } })).toBe(2.5);
    expect(mesaiSaati("08:30", "20:45", { ...P, mesai: { ...P.mesai, yuvarlama: "YOK" } })).toBe(2.75);
    expect(mesaiSaati("20:00", "02:00", { ...P, mesai: { ...P.mesai, esikCikis: "23:00" } })).toBe(3);
    expect(mesaiSaati("08:30", "22:00", { ...P, mesai: { ...P.mesai, acik: false } })).toBe(0);
  });

  it("gün fiyatı yer grubuna göre; mesai saat ücretiyle eklenir; kişi-yer bazında toplanır", () => {
    const s = taseronHesapla([
      g({ tarih: "2026-12-01" }), g({ tarih: "2026-12-02", cikis: "22:00" }),
      g({ personelId: 2, ad: "Personel B", yerId: 2, yer: "Yer 2", grup: "B", tarih: "2026-12-01" }),
    ], P);
    expect(s.toplamGun).toBe(3);
    expect(s.gunTutarKurus).toBe(310_000 * 2 + 365_000);
    expect(s.mesaiTutarKurus).toBe(4 * 27_500);
    expect(s.matrahKurus).toBe(985_000 + 110_000);
    expect(s.odenecekKurus).toBe(s.matrahKurus + s.kdvKurus - s.tevkifatKurus);
    expect(s.satirlar).toHaveLength(2);
    expect(s.uyarilar).toEqual([]);
  });

  it("açık mesai saati (Excel'den) hesaplanan saati ezer; hafta sonu çarpanı; eksik fiyat ve mükerrer uyarısı", () => {
    const r = taseronHesapla([g({ cikis: "22:00", mesaiSaat: 1 })], P);
    expect(r.mesaiTutarKurus).toBe(27_500);
    // 2026-12-05 Cumartesi
    const h = taseronHesapla([g({ tarih: "2026-12-05" })], { ...P, haftaSonuCarpan: 1.5 });
    expect(h.gunTutarKurus).toBe(465_000);
    const u = taseronHesapla([g({ grup: "Z" }), g({ grup: "Z" })], P);
    expect(u.matrahKurus).toBe(0);
    expect(u.uyarilar.join(" ")).toMatch(/"Z" fiyat grubu/);
    expect(u.uyarilar.join(" ")).toMatch(/birden fazla/);
  });

  it("saat bazlı ve aylık sabit hesap", () => {
    const saat = taseronHesapla([g({})], { ...P, hesapBirimi: "SAAT", fiyatlarKurus: { A: 40_000 }, mesai: { ...P.mesai, acik: false } });
    expect(saat.gunTutarKurus).toBe(380_000); // 9,5 saat × 400 ₺
    const sabit = taseronHesapla([g({}), g({ tarih: "2026-12-02" }), g({ personelId: 2, ad: "B" })], { ...P, hesapBirimi: "AYLIK_SABIT", fiyatlarKurus: { A: 1_500_000 } });
    expect(sabit.gunTutarKurus).toBe(3_000_000); // kişi başına dönem başına bir kez
  });

  it("parametre doğrulama", () => {
    expect(taseronParametreDogrula(P)).toEqual(P);
    expect(() => taseronParametreDogrula({ ...P, hesapBirimi: "X" })).toThrow(/Hesap birimi/);
    expect(() => taseronParametreDogrula({ ...P, fiyatlarKurus: { A: 31.5 } })).toThrow(/fiyat/);
    expect(() => taseronParametreDogrula({ ...P, tevkifat: { pay: 11, payda: 10 } })).toThrow(/Tevkifat/);
    expect(taseronAnahtar("Ali  Ruşen KILIÇARSLAN")).toBe(taseronAnahtar("kılıçarslan ali RUSEN"));
  });
});

describe("taşeron veri katmanı (şema v47)", () => {
  let klasor: string;
  let vt: Veritabani;
  let firma: number;
  let iliski: number;
  let tf: number;

  beforeEach(() => {
    klasor = mkdtempSync(join(tmpdir(), "bordro-taseron-"));
    vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
    vt.migrasyonUygula();
    firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
    tf = ekle(vt, "taseron_firma", { ad: "Taşeron X" });
    iliski = ekle(vt, "taseron_iliski", { firma_id: firma, taseron_firma_id: tf, hizmet: "Depo personeli" });
    taseronSurumKaydet(vt, { iliskiId: iliski, gecerliFrom: "2026-01-01", parametre: P });
  });
  afterEach(() => {
    vt.kapat();
    rmSync(klasor, { recursive: true, force: true });
  });

  const dosya = (): TaseronPuantajDosyasi => ({
    sayfalar: [{ ad: "1-15 ARALIK", satir: 4, excelToplamKurus: 1_105_000 }],
    satirlar: [
      { sayfa: "s", tarih: "2026-12-01", ad: "Personel  A", yer: "Yer 1", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: 310_000 },
      { sayfa: "s", tarih: "2026-12-02", ad: "Personel A", yer: "Yer 1", giris: "08:30", cikis: "22:00", mesaiSaat: 4, excelTutarKurus: 420_000 },
      { sayfa: "s", tarih: "2026-12-01", ad: "Personel B", yer: "Yer 2", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: 365_000 },
      { sayfa: "s", tarih: "2026-12-16", ad: "Personel B", yer: "Yer 2", giris: "08:30", cikis: "18:00", mesaiSaat: null, excelTutarKurus: 365_000 },
    ],
  });
  const esle = [{ ad: "Yer 1", yerId: null, grup: "A" }, { ad: "Yer 2", yerId: null, grup: "B" }];

  it("önizleme, aktarım (yer/kişi oluşturur), tekrar aktarımda çoğalmaz", () => {
    const on = taseronPuantajOnizle(vt, iliski, dosya());
    expect(on).toMatchObject({ satir: 4, bas: "2026-12-01", bit: "2026-12-16", mevcutSatir: 0 });
    expect(on.kisiler.map((k) => [k.ad, k.gun, k.var])).toEqual([["Personel A", 2, false], ["Personel B", 2, false]]);

    expect(taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx")).toMatchObject({ yazilan: 4, yeniKisi: 2, yeniYer: 2, silinen: 0 });
    expect(taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx")).toMatchObject({ yazilan: 4, yeniKisi: 0, yeniYer: 0, silinen: 4 });
    expect(vt.tek<{ n: number }>("SELECT COUNT(*) AS n FROM taseron_puantaj")!.n).toBe(4);
    expect(taseronPuantajOnizle(vt, iliski, dosya()).mevcutSatir).toBe(4);
  });

  it("15 günlük dönem hesabı ve kayıtlı faturayla fark", () => {
    taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx");
    const h = taseronDonemHesabi(vt, iliski, "2026-12-01");
    expect(h.bit).toBe("2026-12-15");
    expect(h.hesap!.matrahKurus).toBe(310_000 + 310_000 + 110_000 + 365_000);
    expect(h.satirlar).toHaveLength(3); // 16 Aralık ikinci dönemde
    expect(h.fatura).toBeNull();

    taseronFaturaKaydet(vt, { iliskiId: iliski, bas: "2026-12-01", bit: "2026-12-15", faturaNo: "F1", tarih: "2026-12-15",
      matrahKurus: h.hesap!.matrahKurus, kdvKurus: h.hesap!.kdvKurus, tevkifatKurus: h.hesap!.tevkifatKurus, odenecekKurus: h.hesap!.odenecekKurus });
    expect(taseronDonemHesabi(vt, iliski, "2026-12-01").fark).toEqual({ matrahKurus: 0, kdvKurus: 0, tevkifatKurus: 0, odenecekKurus: 0 });
    // fatura güncelleme (aynı dönem tek kayıt) ve fark
    taseronFaturaKaydet(vt, { iliskiId: iliski, bas: "2026-12-01", bit: "2026-12-15", faturaNo: "F1", tarih: null,
      matrahKurus: h.hesap!.matrahKurus + 31_000, kdvKurus: 0, tevkifatKurus: 0, odenecekKurus: 0 });
    expect(vt.tek<{ n: number }>("SELECT COUNT(*) AS n FROM taseron_fatura")!.n).toBe(1);
    expect(taseronDonemHesabi(vt, iliski, "2026-12-01").fark!.matrahKurus).toBe(31_000);
    expect(() => taseronDonemHesabi(vt, iliski, "2026-12-02")).toThrow(/1'i veya 16'sı/);
    expect(() => taseronFaturaKaydet(vt, { iliskiId: iliski, bas: "2026-12-02", bit: "2026-12-15", faturaNo: null, tarih: null, matrahKurus: 0, kdvKurus: 0, tevkifatKurus: 0, odenecekKurus: 0 })).toThrow(/dönemi/);
  });

  it("fiyat sürümü: zam sonrası dönem yeni fiyatla hesaplanır", () => {
    taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx");
    taseronSurumKaydet(vt, { iliskiId: iliski, gecerliFrom: "2026-12-16", parametre: { ...P, fiyatlarKurus: { A: 400_000, B: 500_000 } } });
    expect(taseronDonemHesabi(vt, iliski, "2026-12-01").hesap!.gunTutarKurus).toBe(310_000 * 2 + 365_000);
    expect(taseronDonemHesabi(vt, iliski, "2026-12-16").hesap!.gunTutarKurus).toBe(500_000);
    expect(() => taseronSurumKaydet(vt, { iliskiId: iliski, gecerliFrom: "2026-13-01", parametre: P })).toThrow(/tarihi/);
  });

  it("eş çalışma: aynı firmada ikinci taşeron ayrı ilişki ve ayrı hesap", () => {
    const tf2 = ekle(vt, "taseron_firma", { ad: "Taşeron Y" });
    const il2 = ekle(vt, "taseron_iliski", { firma_id: firma, taseron_firma_id: tf2, hizmet: "Depo personeli" });
    expect(() => ekle(vt, "taseron_iliski", { firma_id: firma, taseron_firma_id: tf2, hizmet: "Depo personeli" })).toThrow();
    taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx");
    const o = taseronOzeti(vt, firma, "2026-12-01");
    expect(o.iliskiler.map((i) => i.taseron)).toEqual(["Taşeron X", "Taşeron Y"]);
    expect(o.donemler.find((d) => d.iliskiId === iliski)!.durum).toBe("FATURA_YOK");
    expect(o.donemler.find((d) => d.iliskiId === il2)!.durum).toBe("PUANTAJ_YOK");
  });

  it("kayıt kontrolleri: puantaj başka taşerona ait personeli reddeder", () => {
    const tf2 = ekle(vt, "taseron_firma", { ad: "Taşeron Y" });
    const pid = taseronPersonelKaydet(vt, { taseronFirmaId: tf2, adSoyad: "Başka Kişi" });
    expect(() => taseronKontrol(vt, "taseron_puantaj", { iliski_id: iliski, personel_id: pid, tarih: "2026-12-01" })).toThrow(/taşerona ait değil/);
    expect(() => taseronPersonelKaydet(vt, { taseronFirmaId: tf2, adSoyad: "kişi  BAŞKA" })).toThrow(/zaten var/);
    expect(() => taseronPersonelKaydet(vt, { taseronFirmaId: tf2, adSoyad: "X", tc: "123" })).toThrow(/11 haneli/);
  });

  it("SGK mutabakatı: ad/TC eşleştirme, fark, sıfır günlü kayıtlar ve puantajda olmayan prim", () => {
    taseronPuantajAktar(vt, iliski, dosya(), esle, "a.xlsx");
    const sgk = (satirlar: { tc: string; ad: string; soyad: string; primGun: number }[], belge: string) => taseronSgkKaydet(vt, tf, {
      donem: "2026-12", belgeCesidi: belge, isyeriSicil: "1", unvan: "X",
      satirlar: satirlar.map((s, i) => ({ sno: i + 1, tc: s.tc, ad: s.ad, soyad: s.soyad, ucretKurus: s.primGun * 110_100, ikramiyeKurus: 0, primGun: s.primGun,
        eksikGun: 31 - s.primGun, girisGg: 0, cikisGg: 0, cikisNedeni: "00", eksikGunNedeni: "06", meslekKodu: "9333.01" })),
    });
    sgk([{ tc: "11111111110", ad: "Personel", soyad: "A", primGun: 2 }, { tc: "11111111111", ad: "Kayıtlı", soyad: "Çalışmayan", primGun: 0 }], "01");
    sgk([{ tc: "11111111112", ad: "B", soyad: "Personel", primGun: 1 }, { tc: "11111111113", ad: "Puantajsız", soyad: "Kişi", primGun: 5 }], "02");
    const m = taseronSgkMutabakat(vt, iliski, "2026-12");
    const d = Object.fromEntries(m.satirlar.map((s) => [s.ad, s.durum]));
    // Personel B puantajı: 1 Aralık + 16 Aralık = 2 gün, SGK 1 gün → puantaj fazla
    expect(d).toEqual({ "Personel A": "UYUMLU", "Personel B": "PUANTAJ_FAZLA", "Puantajsız Kişi": "PUANTAJ_YOK" });
    expect(m.satirlar.find((s) => s.ad === "Personel B")).toMatchObject({ puantajGun: 2, sgkPrimGun: 1, fark: -1, tc: "11111111112" });
    expect(m.ozet).toEqual({ uyumlu: 1, fark: 2, sifirGun: 1, puantajdaSgkYok: 0 });
    // aynı belge çeşidi ikinci kez yüklenirse yerine geçer
    sgk([{ tc: "11111111110", ad: "Personel", soyad: "A", primGun: 2 }], "01");
    expect(vt.tek<{ n: number }>("SELECT COUNT(*) AS n FROM taseron_sgk_liste WHERE belge_cesidi = '01'")!.n).toBe(1);
  });
});

describe("taşeron mesai: grup bazlı kural, Pazar/resmî tatil çarpanı", () => {
  const PM: TaseronParametreleri = {
    ...P,
    mesai: { acik: true, esikCikis: "18:00", saatUcretiKurus: 27_500, yuvarlama: "TAM" },
    mesaiGrup: { B: { esikCikis: "17:00", saatUcretiKurus: 30_000, pazarCarpan: 2, tatilCarpan: 2 } },
    resmiTatiller: ["2026-12-02"],
  };
  // 2026-12-01 Salı, 2026-12-02 Çarşamba (tatil), 2026-12-06 Pazar
  it("grup ayarı yoksa varsayılan, varsa alan alan ezer", () => {
    const a = satirTutari(g({ grup: "A", cikis: "20:00" }), PM);
    expect(a.mesaiSaat).toBe(2); expect(a.mesaiKurus).toBe(55_000);
    const b = satirTutari(g({ grup: "B", cikis: "20:00" }), PM);
    expect(b.mesaiSaat).toBe(3); expect(b.mesaiKurus).toBe(90_000);
  });
  it("Pazar ve resmî tatilde saat ücreti × çarpan (%100 ek = 2); çarpan tanımsızsa 1", () => {
    expect(satirTutari(g({ grup: "B", tarih: "2026-12-06", cikis: "19:00" }), PM).mesaiKurus).toBe(120_000);
    expect(satirTutari(g({ grup: "B", tarih: "2026-12-02", cikis: "19:00" }), PM).mesaiKurus).toBe(120_000);
    expect(satirTutari(g({ grup: "A", tarih: "2026-12-06", cikis: "19:00" }), PM).mesaiKurus).toBe(27_500);
  });
  it("doğrulama grup mesai ve tatil biçimini denetler", () => {
    expect(() => taseronParametreDogrula({ ...PM })).not.toThrow();
    expect(() => taseronParametreDogrula({ ...PM, mesaiGrup: { B: { saatUcretiKurus: -1 } } })).toThrow();
    expect(() => taseronParametreDogrula({ ...PM, resmiTatiller: ["02.12.2026"] })).toThrow();
  });
});
