import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FM_ODEMESI, VARSAYILAN_KURALLAR, VARSAYILAN_MESAI_KURALLARI, Veritabani, ayHesapla, bordroGetir, dkMetni, donemKilitle,
  ekle, gunHesapla, guncelle, mesaiAyi, mesaiBordroyaOnayla, mesaiDepoyaYaz, mesaiDonemleri, mesaiExcelKaydet,
  mesaiExcelOnizle, mesaiExcelOtomatikEslestir, mesaiExcelSil, mesaiKurallari, mesaiKurallariKaydet, mesaiMahsup,
  mesaiOnayGeriAl, mesaiTutari, pdksAktarimSil, pdksAktarimlar, pdksCakisanSutunlar, pdksEslestir, pdksOnizle,
  pdksOtomatikEslestir, pdksSablonKaydet, pdksSablonListe, pdksSablonSil, pdksUygula, pdksZorunluEksikler, puantajAyi,
  puantajDuzelt, puantajDuzeltmeSil, puantajKirpmaKarar, puantajKurallari, puantajKurallariKaydet, sil, yenidenIseGiris,
} from "../src/index.js";
import type { IceKaynak, PdksKayit, PdksVeri } from "../src/tipler.js";

const K = VARSAYILAN_KURALLAR;
const gun = (giris: string | null, cikis: string | null, kod: string | null = null) => ({ giris, cikis, kod });

describe("puantaj hesabı", () => {
  it("mola eşikleri ve gece aşan vardiya", () => {
    expect(gunHesapla(gun("10:00", "19:00"), K)).toMatchObject({ sureDk: 540, molaDk: 90, normDk: 450, mola: "UZUN" });
    expect(gunHesapla(gun("10:00", "18:59"), K)).toMatchObject({ molaDk: 60, mola: "KISA" });
    expect(gunHesapla(gun("22:00", "06:00"), K).sureDk).toBe(480);
    expect(gunHesapla(gun("10:00", "12:00"), K)).toMatchObject({ molaDk: 0, calisilan: true, istisna: "KISA_GÜN" });
    expect(gunHesapla(gun("10:00", "10:30"), K)).toMatchObject({ calisilan: false, normDk: 0 });
  });

  it("kırpma önizlemesi", () => {
    expect(gunHesapla(gun("10:00", "18:40"), K, true)).toMatchObject({ sureDk: 480, molaDk: 60 });
    expect(gunHesapla(gun("08:00", "21:50"), K, true).sureDk).toBe(720);
    expect(gunHesapla(gun("10:00", "19:30"), K, true).sureDk).toBe(570);
  });

  it("istisnalar", () => {
    expect(gunHesapla(gun("10:00", null), K).istisna).toBe("EKSİK_BASIM");
    expect(gunHesapla(gun("10:00", null, "Hİ"), K).istisna).toBe("KOD_VE_BASIM");
    expect(gunHesapla(gun(null, null), K).istisna).toBe("BASIM_YOK");
    expect(gunHesapla(gun(null, null, "Hİ"), K).istisna).toBeNull();
  });

  it("ay: toplam yarım saate yuvarlanır; Gİ günü norm kadar düşer", () => {
    const a = ayHesapla([gun("08:00", "20:00"), gun("10:00", "18:05"), gun(null, null, "Gİ"), gun(null, null, "Hİ"), null], K);
    // 12:00 + 8:05 = 20:05 → 20:00; norm 7:30 × 3 (iki çalışma + Gİ) ; mola 1:30 + 1:00
    expect(a).toMatchObject({ cg: 2, toplamDk: 1205, csDk: 1200, normDk: 1350, molaDk: 150, mesaiDk: -300, uzunMolaGun: 1, kisaMolaGun: 1 });
    expect(a.kodlar).toEqual({ "Gİ": 1, "Hİ": 1 });
    expect(dkMetni(a.mesaiDk)).toBe("-5:00");
  });
});

let klasor: string;
let vt: Veritabani;
let firma: number;
let ali: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-puantaj-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  ali = ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Işık", ise_giris: "2020-01-01", ucret_kurus: 5000000 });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const kayit = (sicil: string, tarih: string, giris: string | null, cikis: string | null, ek: Partial<PdksKayit> = {}): PdksKayit =>
  ({ sicil, ad: sicil === "7" ? "ALİ IŞIK" : "Başka Kişi", gorev: "Satış", lokasyon: "Mağaza A", tarih, giris, cikis, kod: null, ...ek });
const veri = (...kayitlar: PdksKayit[]): PdksVeri =>
  ({ dosya: "d.xlsx", sayfalar: [{ ad: "KASIM", bicim: "AYLIK" }], sayfa: "KASIM", bicim: "AYLIK", kayitlar, uyarilar: [] });

describe("PDKS aktarımı", () => {
  it("adla eşleşme önerir, yeniden aktarım çoğaltmaz, değişen gün güncellenir ve geri alınır", () => {
    const v = veri(kayit("7", "2026-11-01", "10:00", null), kayit("8", "2026-11-02", "10:00", "19:00"));
    const o = pdksOnizle(vt, firma, v);
    expect(o).toMatchObject({ yeni: 2, degisen: 0, ayni: 0, ilkTarih: "2026-11-01", sonTarih: "2026-11-02" });
    expect(o.kisiler.map((k) => [k.sicil, k.personelId, k.kaynak])).toEqual([["7", ali, "AD"], ["8", null, null]]);
    expect(pdksUygula(vt, firma, v, { "7": ali })).toMatchObject({ yeni: 2, kisi: 2, eslesen: 1 });
    expect(pdksUygula(vt, firma, v, {})).toMatchObject({ yeni: 0, degisen: 0, ayni: 2, eslesen: 1 });

    const duzeltilmis = veri(kayit("7", "2026-11-01", "10:00", "19:00"));
    const ikinci = pdksUygula(vt, firma, duzeltilmis, {});
    expect(ikinci).toMatchObject({ degisen: 1 });
    expect(vt.tek<{ n: number }>("SELECT count(*) AS n FROM pdks_basim")!.n).toBe(3);

    let ay = puantajAyi(vt, firma, 2026, 11);
    expect(ay.donemler).toEqual(["2026-11"]);
    expect(ay.gunSayisi).toBe(30);
    const satir = () => ay.kisiler.find((k) => k.sicil === "7")!;
    expect(satir().gunler[0]).toMatchObject({ cikis: "19:00" });
    expect(satir().personelAd).toBe("Ali Işık");

    pdksAktarimSil(vt, ikinci.aktarimId);
    ay = puantajAyi(vt, firma, 2026, 11);
    expect(satir().gunler[0]).toMatchObject({ cikis: null });
    for (const a of pdksAktarimlar(vt, firma)) pdksAktarimSil(vt, a.id);
    // eşleşmiş kişi kalır, eşleşmemiş ve basımsız kişi silinir
    expect(vt.tum<{ sicil: string }>("SELECT sicil FROM pdks_kisi").map((k) => k.sicil)).toEqual(["7"]);
  });

  it("eşleştirme kuralları; personel silinince eşleşme boşalır", () => {
    pdksUygula(vt, firma, veri(kayit("7", "2026-11-01", "10:00", "19:00"), kayit("8", "2026-11-01", "10:00", "19:00")), {});
    const [a, b] = puantajAyi(vt, firma, 2026, 11).kisiler.sort((x, y) => x.sicil.localeCompare(y.sicil));
    pdksEslestir(vt, a!.kisiId, ali);
    expect(() => pdksEslestir(vt, b!.kisiId, ali)).toThrow(/zaten/);
    const baskaFirma = ekle(vt, "firma", { kod: "B", unvan: "B" });
    const baskaSube = ekle(vt, "sube", { firma_id: baskaFirma, kod: "01", ad: "M" });
    const yabanci = ekle(vt, "personel", { firma_id: baskaFirma, sube_id: baskaSube, ad: "X", soyad: "Y", ise_giris: "2020-01-01" });
    expect(() => pdksEslestir(vt, b!.kisiId, yabanci)).toThrow(/firmaya ait değil/);
    sil(vt, "personel", ali);
    expect(puantajAyi(vt, firma, 2026, 11).kisiler.every((k) => k.personelId === null)).toBe(true);
  });

  it("karttaki sicil no adla eşleşmeden önce gelir; aynı sicil iki kartta ise önerilmez", () => {
    const sube = vt.tek<{ id: number }>("SELECT id FROM sube WHERE firma_id = :f", { f: firma })!.id;
    const kart = (soyad: string, sicil_no: string) =>
      ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Kart", soyad, ise_giris: "2020-01-01", sicil_no });
    const iki = kart("İki", "8");
    kart("Üç", "9");
    kart("Dört", "9");
    const v = veri(kayit("7", "2026-11-01", "10:00", "19:00"), kayit("8", "2026-11-01", "10:00", "19:00"), kayit("9", "2026-11-01", "10:00", "19:00"));
    expect(pdksOnizle(vt, firma, v).kisiler.map((k) => [k.personelId, k.kaynak])).toEqual([[ali, "AD"], [iki, "SİCİL"], [null, null]]);
  });

  it("hatalı girilmiş kodlar (RR, Ü) yok sayılır", () => {
    pdksUygula(vt, firma, veri(kayit("7", "2026-11-01", null, null, { kod: "RR" }), kayit("7", "2026-11-02", "10:00", "19:00", { kod: "Ü" })), {});
    const g = puantajAyi(vt, firma, 2026, 11).kisiler[0]!.gunler;
    expect(g[0]).toBeNull();
    expect(g[1]).toMatchObject({ giris: "10:00", kod: null });
  });

  it("düzeltme ham basımı değiştirmeden günün yerine geçer ve geri alınır", () => {
    pdksUygula(vt, firma, veri(kayit("7", "2026-11-01", "10:00", null)), {});
    const gunu = (g: number) => puantajAyi(vt, firma, 2026, 11).kisiler[0]?.gunler[g - 1];
    const kisiId = puantajAyi(vt, firma, 2026, 11).kisiler[0]!.kisiId;
    const d = { kisiId, tarih: "2026-11-01", giris: "10:00", cikis: "19:00", kod: null, kaynak: "TELEFON" as const, bildiren: "Mağaza", aciklama: "Çıkış basılmamış" };
    expect(() => puantajDuzelt(vt, firma, { ...d, aciklama: " " })).toThrow(/neden/);
    expect(() => puantajDuzelt(vt, firma, { ...d, cikis: "25:00" })).toThrow(/SS:DD/);
    expect(() => puantajDuzelt(vt, firma + 1, d)).toThrow(/bulunamadı/);
    puantajDuzelt(vt, firma, d);
    puantajDuzelt(vt, firma, { ...d, tarih: "2026-11-05", giris: null, cikis: null, kod: "Hİ" });
    expect(gunu(1)).toMatchObject({ cikis: "19:00", duzeltme: { kaynak: "TELEFON", kullanici: "test", ham: { cikis: null }, hamDegisti: false } });
    expect(gunu(5)).toMatchObject({ kod: "Hİ" });
    expect(vt.tek<{ n: number }>("SELECT count(*) AS n FROM pdks_basim")!.n).toBe(1);
    pdksUygula(vt, firma, veri(kayit("7", "2026-11-01", "10:00", "18:00")), {});
    expect(gunu(1)).toMatchObject({ cikis: "19:00", duzeltme: { hamDegisti: true } });
    puantajDuzeltmeSil(vt, firma, kisiId, "2026-11-01");
    expect(gunu(1)).toMatchObject({ cikis: "18:00", duzeltme: null });
    // basımları geri alınsa da düzeltmesi olan kişi silinmez
    for (const a of pdksAktarimlar(vt, firma)) pdksAktarimSil(vt, a.id);
    expect(gunu(5)).toMatchObject({ kod: "Hİ" });
  });

  it("kırpma onayı: toplu ya da tek; saat değişince karar düşer", () => {
    pdksUygula(vt, firma, veri(
      kayit("7", "2026-11-01", "10:00", "18:20"), kayit("7", "2026-11-02", "10:00", "18:10"),
      kayit("7", "2026-11-03", "08:00", "21:30"), kayit("7", "2026-11-04", "10:00", "19:30")), {});
    const ay = () => puantajAyi(vt, firma, 2026, 11);
    const kisiId = ay().kisiler[0]!.kisiId;
    const g = (n: number) => ({ kisiId, tarih: `2026-11-0${n}` });
    const toplam = () => ayHesapla(ay().kisiler[0]!.gunler, K).toplamDk;
    const ham = toplam();
    // bir gün kırpılamıyorsa toplu onayın hiçbiri yazılmaz
    expect(() => puantajKirpmaKarar(vt, firma, [g(1), g(4)], "ONAY")).toThrow(/kırpılacak/);
    expect(() => puantajKirpmaKarar(vt, firma, [g(4)], "ONAY")).toThrow(/kırpılacak/);
    expect(toplam()).toBe(ham);
    expect(puantajKirpmaKarar(vt, firma, [g(1), g(2), g(3)], "ONAY")).toBe(3);
    expect(toplam()).toBe(ham - 120);
    puantajKirpmaKarar(vt, firma, [g(3)], "RET");
    expect(ay().kisiler[0]!.gunler[2]).toMatchObject({ kirpma: "RET" });
    expect(toplam()).toBe(ham - 30);
    puantajKirpmaKarar(vt, firma, [g(1)], null);
    expect(toplam()).toBe(ham - 10);
    pdksUygula(vt, firma, veri(kayit("7", "2026-11-02", "10:00", "18:15")), {});
    expect(ay().kisiler[0]!.gunler[1]).toMatchObject({ cikis: "18:15", kirpma: null });
  });

  it("kurallar kaydedilir ve denetlenir", () => {
    puantajKurallariKaydet(vt, { ...K, uzunMolaEsigiDk: 660 });
    expect(puantajKurallari(vt).uzunMolaEsigiDk).toBe(660);
    expect(() => puantajKurallariKaydet(vt, { ...K, normDk: -1 })).toThrow();
  });
});

describe("mesai hesabı", () => {
  const SONRA = new Date(2027, 0, 15);
  const g = (ay: number, gunNo: number, giris: string | null, cikis: string | null, kod: string | null = null) =>
    kayit("7", `2026-${ay}-${String(gunNo).padStart(2, "0")}`, giris, cikis, { kod });
  const aktar = (...k: PdksKayit[]) => pdksUygula(vt, firma, veri(...k), { "7": ali });
  const satir = (ay: number) => mesaiAyi(vt, firma, 2026, ay, SONRA).satirlar[0]!;

  it("tutar: net / 225 × saat × 1,5, yarım kuruş yukarı", () => {
    expect(mesaiTutari(4_500_000, 600)).toBe(300_000);
    expect(mesaiTutari(100, 45)).toBe(1); // 0,5 kuruş → 1
    expect(mesaiTutari(5_000_000, 0)).toBe(0);
  });

  it("artı mesai ödenir; hafta tatilindeki çalışma hesaba girmez; ay bitmeden hesaplanmaz", () => {
    // 10:00 süre → mola 1:30, norm 7:30 → günde +1:00
    aktar(g(11, 2, "10:00", "20:00"), g(11, 3, "10:00", "20:00"), g(11, 8, "10:00", "18:00", "Hİ"));
    expect(satir(11)).toMatchObject({ mesaiDk: 120, htDk: 480, odenecekDk: 120, netAylikKurus: 5000000, tutarKurus: mesaiTutari(5000000, 120), bicim: "ÜCRET" });
    expect(mesaiAyi(vt, firma, 2026, 11, new Date(2026, 10, 30)).satirlar).toEqual([]);
    expect(() => mesaiDepoyaYaz(vt, firma, 2026, 11, new Date(2026, 10, 30))).toThrow(/bitmeden/);

    guncelle(vt, "personel", ali, { mesai_bicimi: "İZİN" });
    expect(satir(11)).toMatchObject({ mesaiDk: 120, odenecekDk: 0, tutarKurus: 0 });
  });

  it("eksi depoya yazılır, artı aydan elle mahsup edilir", () => {
    aktar(g(10, 1, "10:00", "15:00")); // 5:00 − (7:30 + 1:00) = −3:30
    aktar(g(11, 2, "10:00", "20:00"), g(11, 3, "10:00", "20:00"));
    expect(satir(10)).toMatchObject({ mesaiDk: -210, eksiDk: 210, depoEksiDk: 0, odenecekDk: 0 });
    expect(mesaiDepoyaYaz(vt, firma, 2026, 10, SONRA)).toEqual({ yazilan: 1, atlanan: 0 });
    expect(mesaiDepoyaYaz(vt, firma, 2026, 10, SONRA)).toEqual({ yazilan: 0, atlanan: 0 });
    expect(satir(11)).toMatchObject({ bakiyeDk: 210, odenecekDk: 120 });

    expect(() => mesaiMahsup(vt, firma, ali, 2026, 11, 180, SONRA)).toThrow(/artı saatinden/);
    mesaiMahsup(vt, firma, ali, 2026, 11, 90, SONRA);
    expect(satir(11)).toMatchObject({ mahsupDk: 90, odenecekDk: 30, bakiyeDk: 120 });

    // Ekim düzeltilip eksi kalmayınca depo yazımı mahsup yüzünden reddedilir, hiçbir şey değişmez
    aktar(g(10, 1, "10:00", "20:00"));
    expect(() => mesaiDepoyaYaz(vt, firma, 2026, 10, SONRA)).toThrow(/mahsubu geri alın/);
    expect(satir(11).bakiyeDk).toBe(120);
    mesaiMahsup(vt, firma, ali, 2026, 11, 0, SONRA);
    expect(mesaiDepoyaYaz(vt, firma, 2026, 10, SONRA)).toEqual({ yazilan: 1, atlanan: 0 });
    expect(satir(11)).toMatchObject({ bakiyeDk: 0, odenecekDk: 120 });
  });

  it("eksik basımı olan kişinin eksisi depoya yazılmaz", () => {
    aktar(g(11, 2, "10:00", "15:00"), g(11, 3, "10:00", null));
    expect(mesaiDepoyaYaz(vt, firma, 2026, 11, SONRA)).toEqual({ yazilan: 0, atlanan: 1 });
    expect(satir(11)).toMatchObject({ bakiyeDk: 0, eksikBasim: 1 });
  });

  const tcUret = (n: number) => {
    const s = String(100000000 + n).split("").map(Number);
    const tek = s[0]! + s[2]! + s[4]! + s[6]! + s[8]!;
    const cift = s[1]! + s[3]! + s[5]! + s[7]!;
    const d10 = (((tek * 7 - cift) % 10) + 10) % 10;
    const d11 = (s.reduce((a, b) => a + b, 0) + d10) % 10;
    return `${s.join("")}${d10}${d11}`;
  };
  const excelKaynak = (basliklar: string[], satirlar: Array<Array<string | number | null>>): IceKaynak => ({
    dosya: "mesai.xlsx", sayfalar: ["Sayfa1"], sayfa: "Sayfa1", baslikSatiri: 1, basliklar,
    satirlar: satirlar.map((h, i) => ({ no: i + 2, h })),
  });

  it("çarpan ayarları kaydedilir ve tutar hesabını günceller", () => {
    expect(mesaiKurallari(vt)).toEqual(VARSAYILAN_MESAI_KURALLARI);
    expect(mesaiTutari(4_500_000, 60, 150)).toBe(30_000);
    expect(mesaiTutari(4_500_000, 60, 100)).toBe(20_000);
    expect(() => mesaiKurallariKaydet(vt, { fazlaSaatYuzde: 0, resmiTatilYuzde: 100 })).toThrow();
    mesaiKurallariKaydet(vt, { fazlaSaatYuzde: 200, resmiTatilYuzde: 100 });
    expect(mesaiKurallari(vt)).toEqual({ fazlaSaatYuzde: 200, resmiTatilYuzde: 100 });

    aktar(g(11, 2, "10:00", "20:00")); // +1:00
    guncelle(vt, "personel", ali, { ucret_kurus: 4_500_000 });
    expect(satir(11).tutarKurus).toBe(40_000);
  });

  it("Excel sonucu (saat ve net tutar) PDKS olmadan işlenir, birleştirilir ve temizlenebilir", () => {
    const sube = vt.tek<{ id: number }>("SELECT id FROM sube WHERE firma_id = :f", { f: firma })!.id;
    const tcAli = tcUret(1);
    const tcVeli = tcUret(2);
    guncelle(vt, "personel", ali, { tc_kimlik_no: tcAli, ucret_kurus: 4_500_000 });
    const veli = ekle(vt, "personel", {
      firma_id: firma, sube_id: sube, ad: "Veli", soyad: "Demir", ise_giris: "2020-01-01",
      ucret_kurus: 6_000_000, tahakkuk_sekli: "BRÜT", sicil_no: "S99", mesai_bicimi: "İZİN",
    });
    const k = excelKaynak(
      ["TC Kimlik No", "Sicil No", "Fazla Saat", "Resmi Tatil Saati", "Net Tutar"],
      [
        [tcAli, null, "4", "2", null],
        [tcAli, null, "1:30", null, null], // toplam 5,5 saat × 1,5 + 2 saat × 1,0
        [null, "S99", null, null, "1250,50"], // Brüt ücretlide doğrudan net tutar
        ["11111111111", null, "2", null, null], // geçersiz TC → HATA
        [tcVeli, "YOK", "1", null, null], // bilinmeyen sicil (TC farklı/yok) → HATA
      ],
    );
    const eslesme = mesaiExcelOtomatikEslestir(k.basliklar);
    expect(eslesme).toEqual({ tc: 0, sicil: 1, fazlaSaat: 2, tatilSaat: 3, tutar: 4 });
    const onizleme = mesaiExcelOnizle(vt, firma, 2026, 11, k, eslesme);
    expect(onizleme.gecerli).toBe(2);
    expect(onizleme.hatali).toBe(2);

    expect(mesaiExcelKaydet(vt, firma, 2026, 11, k, eslesme, undefined, SONRA)).toEqual({ yazilan: 2, atlanan: 2 });
    expect(mesaiDonemleri(vt, firma)).toEqual(["2026-11"]);

    const ay = mesaiAyi(vt, firma, 2026, 11, SONRA);
    expect(ay.excelAdet).toBe(2);
    const aliSatir = ay.satirlar.find((s) => s.personelId === ali)!;
    const veliSatir = ay.satirlar.find((s) => s.personelId === veli)!;
    // Ali: 330 dk (5,5 saat) × 1,5 (165.000) + 120 dk (2 saat) × 1,0 (40.000) = 205.000 kuruş
    expect(aliSatir).toMatchObject({ kaynak: "EXCEL", odenecekDk: 330, tatilDk: 120, tutarKurus: 205_000, excelTutarMi: false });
    expect(veliSatir).toMatchObject({ kaynak: "EXCEL", tutarKurus: 125_050, excelTutarMi: true });

    expect(mesaiExcelSil(vt, firma, 2026, 11, [veli])).toBe(1);
    expect(mesaiAyi(vt, firma, 2026, 11, SONRA).satirlar.find((s) => s.personelId === veli)).toBeUndefined();
    expect(mesaiExcelSil(vt, firma, 2026, 11)).toBe(1);
    expect(mesaiAyi(vt, firma, 2026, 11, SONRA).satirlar).toEqual([]);
  });

  it("onayla bordroya: net ve brüt ücretliye FAZLA MESAİ yazar, değişimi izler, geri alınır, kilitli ayda reddedilir", () => {
    const sube = vt.tek<{ id: number }>("SELECT id FROM sube WHERE firma_id = :f", { f: firma })!.id;
    const tcVeli = tcUret(3);
    guncelle(vt, "personel", ali, { ucret_kurus: 4_500_000 });
    const veli = ekle(vt, "personel", {
      firma_id: firma, sube_id: sube, ad: "Veli", soyad: "Brüt", ise_giris: "2020-01-01",
      tc_kimlik_no: tcVeli, ucret_kurus: 6_000_000, tahakkuk_sekli: "BRÜT",
    });

    // Ali PDKS'den 2 saat (+1:00 × 2 gün = 120 dk → 60.000 kr), Veli Excel'den 100.000 kr net
    aktar(g(11, 2, "10:00", "20:00"), g(11, 3, "10:00", "20:00"));
    const k = excelKaynak(["TC", "Net Tutar"], [[tcVeli, "1000,00"]]);
    mesaiExcelKaydet(vt, firma, 2026, 11, k, { tc: 0, tutar: 1 }, undefined, SONRA);

    const onceVeliNet = Number(bordroGetir(vt, firma, 2026, 11).satirlar.find((s) => s.personelId === veli)!.sonuc!.netOdenecek);
    const onaySonuc = mesaiBordroyaOnayla(vt, firma, 2026, 11, [ali, veli], SONRA);
    expect(onaySonuc).toEqual({ onaylanan: 2, toplamKurus: 160_000 });

    const bordro = bordroGetir(vt, firma, 2026, 11);
    const bAli = bordro.satirlar.find((s) => s.personelId === ali)!;
    const bVeli = bordro.satirlar.find((s) => s.personelId === veli)!;
    expect(bAli.puantaj.odemeler[FM_ODEMESI]).toBe(60_000);
    expect(bVeli.puantaj.odemeler[FM_ODEMESI]).toBe(100_000);
    // Brüt ücretlide net mesai brütleştirilerek net ödeneceği tam tutar kadar artırır
    const sonraVeliNet = Number(bVeli.sonuc!.netOdenecek);
    expect(Math.round((sonraVeliNet - onceVeliNet) * 100)).toBe(100_000);

    // Onay sonrası puantaj değişince degisti=true olur
    aktar(g(11, 4, "10:00", "20:00")); // +1:00 daha → 90.000 kr
    const degisen = mesaiAyi(vt, firma, 2026, 11, SONRA).satirlar.find((s) => s.personelId === ali)!;
    expect(degisen.tutarKurus).toBe(90_000);
    expect(degisen.bordroTutarKurus).toBe(60_000);
    expect(degisen.onay).toMatchObject({ tutarKurus: 60_000, degisti: true });

    // Geri alma
    expect(mesaiOnayGeriAl(vt, firma, 2026, 11, [ali])).toEqual({ geriAlinan: 1 });
    expect(bordroGetir(vt, firma, 2026, 11).satirlar.find((s) => s.personelId === ali)!.puantaj.odemeler[FM_ODEMESI]).toBeUndefined();
    expect(mesaiAyi(vt, firma, 2026, 11, SONRA).satirlar.find((s) => s.personelId === ali)!.onay).toBeNull();

    // Kilitli bordroda onay, geri alma ve Excel yükleme reddedilir
    donemKilitle(vt, firma, 2026, 11);
    expect(() => mesaiBordroyaOnayla(vt, firma, 2026, 11, [ali], SONRA)).toThrow(/kilitli/);
    expect(() => mesaiOnayGeriAl(vt, firma, 2026, 11, [veli])).toThrow(/kilitli/);
    expect(() => mesaiExcelKaydet(vt, firma, 2026, 11, k, { tc: 0, tutar: 1 }, undefined, SONRA)).toThrow(/kilitli/);
    expect(() => mesaiExcelSil(vt, firma, 2026, 11)).toThrow(/kilitli/);
  });

  it("çift bordroda onay yalnız ayın son satırına (istihdamId: null) yazar", () => {
    guncelle(vt, "personel", ali, { isten_cikis: "2026-11-10", cikis_nedeni: "03", ucret_kurus: 4_500_000 });
    yenidenIseGiris(vt, ali, "2026-11-15");
    aktar(g(11, 20, "10:00", "20:00")); // +1:00 → 30.000 kr
    mesaiBordroyaOnayla(vt, firma, 2026, 11, [ali], SONRA);
    const satirlar = bordroGetir(vt, firma, 2026, 11).satirlar.filter((s) => s.personelId === ali);
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0]!.istihdamId).not.toBeNull();
    expect(satirlar[0]!.puantaj.odemeler[FM_ODEMESI]).toBeUndefined();
    expect(satirlar[1]!.istihdamId).toBeNull();
    expect(satirlar[1]!.puantaj.odemeler[FM_ODEMESI]).toBe(30_000);
  });
});

describe("PDKS sütun eşleştirme ve şablonlar", () => {
  it("Aylık Puantaj ve Passgage başlıklarını (yıldızlı şablon dahil) otomatik eşleştirir", () => {
    const aylik = pdksOtomatikEslestir(
      "AYLIK",
      ["Sicil No *", "Lokasyon Kodu *", "Lokasyon Adı", "Görevi", "Adı-Soyadı", "GİRİŞ1", "ÇIKIŞ1", "LOKASYON KODU1", "MAĞAZA1", "TARİH1"],
      [
        { onEk: "GİRİŞ", ornekBaslik: "GİRİŞ1", gunler: [1, 2], ornekler: ["09:00"] },
        { onEk: "ÇIKIŞ", ornekBaslik: "ÇIKIŞ1", gunler: [1, 2], ornekler: ["18:00"] },
        { onEk: "LOKASYON KODU", ornekBaslik: "LOKASYON KODU1", gunler: [1, 2], ornekler: ["KT10"] },
        { onEk: "MAĞAZA", ornekBaslik: "MAĞAZA1", gunler: [1, 2], ornekler: ["Mağaza A"] },
        { onEk: "TARİH", ornekBaslik: "TARİH1", gunler: [1, 2], ornekler: ["2026-12-01"] },
      ],
    );
    expect(aylik).toMatchObject({
      sicil: { sutun: 0 },
      lokasyon_kod: { sutun: 1 },
      lokasyon: { sutun: 2 },
      gorev: { sutun: 3 },
      ad: { sutun: 4 },
      gun_giris: { onEk: "GİRİŞ" },
      gun_cikis: { onEk: "ÇIKIŞ" },
      gun_lokasyon_kod: { onEk: "LOKASYON KODU" },
      gun_lokasyon: { onEk: "MAĞAZA" },
      gun_tarih: { onEk: "TARİH" },
    });
    expect(pdksZorunluEksikler("AYLIK", aylik)).toEqual([]);

    const liste = pdksOtomatikEslestir("LISTE", ["Tarih *", "Sicil No *", "Lokasyon Kodu *", "Lokasyon Adı", "Ad Soyad", "Giriş Saati", "Çıkış Saati", "İzin Türü", "İzin Tipi", "Vardiya"]);
    expect(liste).toMatchObject({
      tarih: { sutun: 0 },
      sicil: { sutun: 1 },
      lokasyon_kod: { sutun: 2 },
      lokasyon: { sutun: 3 },
      ad: { sutun: 4 },
      giris: { sutun: 5 },
      cikis: { sutun: 6 },
      izin_turu: { sutun: 7 },
      izin_tipi: { sutun: 8 },
      vardiya: { sutun: 9 },
    });
    expect(pdksZorunluEksikler("LISTE", liste)).toEqual([]);
  });

  it("zorunlu alan, sabit dönem biçimi ve çakışan sütunları denetler", () => {
    expect(pdksZorunluEksikler("AYLIK", {})).toHaveLength(5);
    expect(pdksZorunluEksikler("AYLIK", {
      sicil: { sutun: 0 },
      lokasyon_kod: { sabit: "KT10" },
      gun_giris: { onEk: "G" },
      gun_cikis: { onEk: "C" },
      gun_tarih: { sabit: "2026-13" },
    })[0]).toMatch(/YYYY-AA/);
    expect(pdksZorunluEksikler("AYLIK", {
      sicil: { sutun: 0 },
      gun_lokasyon_kod: { onEk: "LK" },
      gun_giris: { onEk: "G" },
      gun_cikis: { onEk: "C" },
      gun_tarih: { sabit: "2026-12" },
    })).toEqual([]);

    expect(pdksZorunluEksikler("LISTE", { tarih: { sutun: 0 }, sicil: { sutun: 1 } })).toHaveLength(2);
    expect(pdksZorunluEksikler("LISTE", { tarih: { sutun: 0 }, sicil: { sutun: 1 }, lokasyon_kod: { sutun: 2 }, izin_turu: { sutun: 3 } })).toEqual([]);

    const cakisan = pdksCakisanSutunlar({
      sicil: { sutun: 0 },
      ad: { sutun: 0 },
      gun_giris: { onEk: "G" },
      gun_cikis: { onEk: "g" },
      lokasyon: { sabit: "Merkez" },
    });
    expect([...cakisan].sort()).toEqual(["ad", "gun_cikis", "gun_giris", "sicil"]);
  });

  it("kayıtlı PDKS eşleştirme şablonlarını biçime göre saklar, günceller ve siler", () => {
    expect(pdksSablonListe(vt)).toEqual([]);
    pdksSablonKaydet(vt, { ad: "Standart", bicim: "LISTE", baslikSatiri: 2, eslesme: { tarih: { baslik: "Tarih" }, sicil: { baslik: "Kart No" } } });
    pdksSablonKaydet(vt, { ad: "Standart", bicim: "AYLIK", eslesme: { sicil: { baslik: "Sicil" }, gun_tarih: { sabit: "2026-12" } } });
    pdksSablonKaydet(vt, { ad: "Standart", bicim: "LISTE", baslikSatiri: 1, eslesme: { tarih: { baslik: "İşlem Günü" } } });
    const liste = pdksSablonListe(vt);
    expect(liste).toHaveLength(2);
    expect(liste.find((x) => x.bicim === "LISTE")).toMatchObject({ baslikSatiri: 1, eslesme: { tarih: { baslik: "İşlem Günü" } } });

    pdksSablonSil(vt, "LISTE", "Standart");
    expect(pdksSablonListe(vt)).toHaveLength(1);
    expect(pdksSablonListe(vt)[0]!.bicim).toBe("AYLIK");
  });
});
