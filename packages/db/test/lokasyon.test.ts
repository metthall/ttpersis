import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, aktarimKarsilastir, ekle, getir, iceDenetle, lokasyonEslesmeHucreKaydet, lokasyonEslesmeTablosu,
  lokasyonEslesmeTopluKaydet, lokasyonGrupKaydet, lokasyonGrupListe, lokasyonGrupSil, lokasyonGrupUyeleriKaydet,
  lokasyonKatalogu, lokasyonKaynakKaydet, lokasyonKaynakListe, lokasyonKaynakSil, lokasyonTipKaydet,
  lokasyonTipListe, lokasyonTipSil, pdksKadroTasi, pdksOnizle, pdksUygula, pdksZorunluEksikler,
  personelIseGiris, puantajKaydet, reelMaliyet, puantajAyi, bekleyenKadroOnerileri, kadroOneriKararVer, pdksAktarimSil,
} from "../src/index.js";
import type { PdksKayit } from "../src/tipler.js";

const TC1 = "10000000146";
const gunler = (yil: number, ay: number, bas: number, bit: number, kod: string, ad: string): PdksKayit[] =>
  Array.from({ length: bit - bas + 1 }, (_, i) => ({
    sicil: "500",
    ad: "Deniz Test",
    gorev: "Satış Danışmanı",
    lokasyon: ad,
    lokasyonKod: kod,
    tarih: `${yil}-${String(ay).padStart(2, "0")}-${String(bas + i).padStart(2, "0")}`,
    giris: "09:00",
    cikis: "18:00",
    kod: null,
  }));

let klasor: string;
let vt: Veritabani;
let firmaA: number;
let firmaB: number;
let subeA: number;
let lokMetro: number;
let lokCadir: number;
let lokAvr: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-lokasyon-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firmaA = ekle(vt, "firma", { kod: "FIRM_A", unvan: "Firma A A.Ş." });
  firmaB = ekle(vt, "firma", { kod: "FIRM_B", unvan: "Firma B Ltd." });
  subeA = ekle(vt, "sube", { firma_id: firmaA, kod: "KT10", ad: "Ankara Ankamall", isveren_istisna_orani: "0.02" });
  lokMetro = ekle(vt, "lokasyon", { firma_id: firmaB, kod: "KT20", ad: "Ankara Metromall", norm_kadro: 5 });
  lokCadir = ekle(vt, "lokasyon", { firma_id: firmaA, kod: "CK84", ad: "Ankara Optimum Çadır", norm_kadro: 0 });
  lokAvr = ekle(vt, "lokasyon", { firma_id: firmaA, kod: "KT106", ad: "İstanbul Avrupa Axis", norm_kadro: 8 });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("Ortak lokasyon kataloğu, tipler ve gruplamalar", () => {
  it("lokasyon kodları tüm firmalar genelinde tekildir ve cross-firm personel atanabilir", () => {
    expect(() => ekle(vt, "lokasyon", { firma_id: firmaA, kod: "kt20", ad: "Çakışan Kod" })).toThrow(/UNIQUE|ux_lokasyon_kod/i);

    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA,
      kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test" },
      personel: { sube_id: subeA, lokasyon_id: lokMetro, ise_giris: "2026-10-01", ucret_kurus: 4_000_000, gorev: "Satış Danışmanı" },
    });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokMetro);
  });

  it("lokasyon tipleri, hiyerarşik gruplar ve tekil üyelik taşıma kurallarını uygular", () => {
    const tipler = lokasyonTipListe(vt);
    expect(tipler.map((t) => t.kod)).toEqual(["SGK", "KADRO", "CALISMA", "BOLGESEL", "OPERASYON"]);
    expect(() => lokasyonTipSil(vt, tipler.find((t) => t.kod === "SGK")!.id)).toThrow(/Sistem/);

    const bolgeselId = tipler.find((t) => t.kod === "BOLGESEL")!.id;
    const marmara = lokasyonGrupKaydet(vt, { tip_id: bolgeselId, kod: "MRM", ad: "Marmara" });
    const istAvr = lokasyonGrupKaydet(vt, { tip_id: bolgeselId, ust_id: marmara, kod: "IST-AVR", ad: "İstanbul Avrupa" });
    const ankara = lokasyonGrupKaydet(vt, { tip_id: bolgeselId, kod: "ANK", ad: "Ankara" });

    // Döngü engelleme
    expect(() => lokasyonGrupKaydet(vt, { tip_id: bolgeselId, ust_id: istAvr, kod: "MRM", ad: "Marmara" }, marmara)).toThrow(/döngü/i);

    // Tekil üyelik: aynı lokasyon başka gruba yazılınca önceki gruptan taşınır
    lokasyonGrupUyeleriKaydet(vt, istAvr, [lokAvr, lokMetro]);
    expect(lokasyonGrupListe(vt, bolgeselId).find((g) => g.id === istAvr)!.uyeIds).toEqual([lokAvr, lokMetro].sort((a, b) => a - b));

    lokasyonGrupUyeleriKaydet(vt, ankara, [lokMetro, lokCadir]);
    const gList = lokasyonGrupListe(vt, bolgeselId);
    expect(gList.find((g) => g.id === istAvr)!.uyeIds).toEqual([lokAvr]);
    expect(gList.find((g) => g.id === ankara)!.uyeIds).toEqual([lokMetro, lokCadir].sort((a, b) => a - b));

    const katalog = lokasyonKatalogu(vt);
    expect(katalog.find((l) => l.id === lokMetro)!.gruplar.map((g) => g.grupKod)).toEqual(["ANK"]);

    // Özel tip ekleme ve silme
    const ozelTip = lokasyonTipKaydet(vt, { kod: "KANAL", ad: "Satış Kanalı", gruplamali: true, coklu_uyelik: true });
    expect(lokasyonTipListe(vt).some((t) => t.id === ozelTip)).toBe(true);
    lokasyonGrupSil(vt, ankara);
    lokasyonTipSil(vt, ozelTip);
    expect(lokasyonTipListe(vt).some((t) => t.id === ozelTip)).toBe(false);
  });

  it("aylık sabit kadro günlük mağazadan ayrılır, 15 gün aşılırsa onayla değişir", () => {
    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA, kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test" },
      personel: { sube_id: subeA, lokasyon_id: lokCadir, ise_giris: "2026-10-01", ucret_kurus: 4_000_000 },
    });
    const kaynak = lokasyonKaynakListe(vt).find(x => x.ad === "Puantaj")!.id;
    lokasyonEslesmeHucreKaydet(vt, kaynak, lokMetro, "Metro");
    const kayitlar = gunler(2026, 12, 1, 17, "CK84", "Ankara Optimum Çadır")
      .map(k => ({ ...k, kadroLokasyon: "Metro" }));
    Object.assign(kayitlar[15]!, { giris: null, cikis: null, kod: "Hİ" });
    Object.assign(kayitlar[16]!, { giris: null, cikis: null, lokasyon: null, lokasyonKod: null });
    const veri = { dosya: "ay.xlsx", sayfalar: [], sayfa: "Ay", bicim: "AYLIK" as const, kayitlar, uyarilar: [] };
    const kart = () => getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id;
    const ay = () => puantajAyi(vt, firmaA, 2026, 12).kisiler[0]!;
    const oniz = () => pdksOnizle(vt, firmaA, veri, kaynak);
    const aktar = () => pdksUygula(vt, firmaA, veri, { "500": personelId }, kaynak);
    expect(oniz()).toMatchObject({ kadroDegisen: 1, kadroOnerileri: [], kadroKaydiGerekli: true });
    expect(kart()).toBe(lokCadir);
    expect(aktar().lokasyonDegisen).toBe(1);
    expect(kart()).toBe(lokMetro);
    expect(ay().lokasyon).toBe("Ankara Metromall");
    expect(ay().gunler[0]!.lokasyon).toBe("Ankara Optimum Çadır");
    expect(ay().gunler[16]!.lokasyon).toBeNull();
    expect(bekleyenKadroOnerileri(vt)).toHaveLength(0);
    expect(oniz()).toMatchObject({ ayni: 17, kadroDegisen: 0, kadroKaydiGerekli: false });
    Object.assign(kayitlar[15]!, { giris: "09:00", cikis: "18:00", kod: null });
    expect(oniz().kadroOnerileri[0]).toMatchObject({ calisilanGun: 16, mevcutLokasyonId: lokMetro, onerilenLokasyonId: lokCadir });
    expect(aktar().lokasyonDegisen).toBe(0);
    expect(bekleyenKadroOnerileri(vt)[0]?.calisilanGun).toBe(16);
    kadroOneriKararVer(vt, [{ personelId, donem: "2026-12", karar: "ONAY" }]);
    expect(kart()).toBe(lokCadir);
    expect(ay().lokasyon).toBe("Ankara Optimum Çadır");
    expect(aktar()).toMatchObject({ ayni: 17, lokasyonDegisen: 1 });
    expect(kart()).toBe(lokMetro);
    expect(bekleyenKadroOnerileri(vt)[0]?.onerilenLokasyonId).toBe(lokCadir);
    for (const k of kayitlar) k.kadroLokasyon = "Bilinmeyen";
    expect(oniz().kadroEslesmeyen).toEqual(["Bilinmeyen"]);
    expect(oniz().eslesmeyenLokasyonlar).toContainEqual({ kod: "Bilinmeyen", ad: "Bilinmeyen", gun: 0, kisi: 1, kaynak: "AD" });
    expect(aktar().lokasyonDegisen).toBe(0);
    expect(kart()).toBe(lokMetro);
    expect(ay().lokasyon).toBe("Bilinmeyen");
    for (const k of kayitlar) k.kadroLokasyon = "KT106";
    expect(oniz()).toMatchObject({ ayni: 17, kadroDegisen: 1 });
    const sonuc = aktar();
    expect(kart()).toBe(lokAvr);
    pdksAktarimSil(vt, sonuc.aktarimId);
    expect(kart()).toBe(lokMetro);
    expect(ay().lokasyon).toBe("Bilinmeyen");
    const eski = { ...veri, kayitlar: kayitlar.slice(0, 5) };
    expect(pdksUygula(vt, firmaA, eski, {}, kaynak).lokasyonDegisen).toBe(0);
    expect(kart()).toBe(lokMetro);
  });

  it("PDKS eşleşmeyen kodu yakalar, 15 gün altını kadroya yazmaz, 16 gün için öneri üretir", () => {
    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA,
      kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test" },
      personel: { sube_id: subeA, lokasyon_id: lokMetro, ise_giris: "2026-10-01", ucret_kurus: 4_000_000 },
    });

    // 10 gün çadır + 1 gün bilinmeyen kod
    const kayitlar10 = [
      ...gunler(2026, 11, 1, 10, "CK84", "Ankara Optimum Çadır"),
      ...gunler(2026, 11, 11, 11, "CK99", "Tanımsız Çadır"),
    ];
    const oniz10 = pdksOnizle(vt, firmaA, { dosya: "p.xlsx", sayfalar: [{ ad: "Passgage", bicim: "LISTE" }], sayfa: "Passgage", bicim: "LISTE", kayitlar: kayitlar10, uyarilar: [] });
    expect(oniz10.eslesmeyenLokasyonlar).toEqual([{ kod: "CK99", ad: "Tanımsız Çadır", gun: 1, kisi: 1, kaynak: "KOD" }]);
    expect(oniz10.kadroOnerileri).toEqual([]);

    const son10 = pdksUygula(vt, firmaA, { dosya: "p.xlsx", sayfalar: [{ ad: "Passgage", bicim: "LISTE" }], sayfa: "Passgage", bicim: "LISTE", kayitlar: kayitlar10, uyarilar: [] }, { "500": personelId });
    expect(son10.eslesmeyenLokasyonSayisi).toBe(1);
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokMetro);

    // 16 gün çadır -> öneri çıkmalı, aktarım kendi başına kadroyu ezmemeli
    const kayitlar16 = gunler(2026, 12, 1, 16, "CK84", "Ankara Optimum Çadır");
    const oniz16 = pdksOnizle(vt, firmaA, { dosya: "a.xlsx", sayfalar: [{ ad: "Passgage", bicim: "LISTE" }], sayfa: "Passgage", bicim: "LISTE", kayitlar: kayitlar16, uyarilar: [] });
    expect(oniz16.kadroOnerileri).toHaveLength(1);
    expect(oniz16.kadroOnerileri[0]).toMatchObject({ personelId, onerilenLokasyonId: lokCadir, calisilanGun: 16 });

    pdksUygula(vt, firmaA, { dosya: "a.xlsx", sayfalar: [{ ad: "Passgage", bicim: "LISTE" }], sayfa: "Passgage", bicim: "LISTE", kayitlar: kayitlar16, uyarilar: [] }, { "500": personelId });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokMetro);

    // Kullanıcı onaylayınca kadro taşınır
    expect(pdksKadroTasi(vt, firmaA, [{ personelId, lokasyonId: lokCadir, tarih: "2026-12-01" }])).toEqual({ tasinan: 1 });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokCadir);
  });

  it("reelMaliyet FIILI modda gün oranlı böler (kuruş toplamı korunur), KADRO modda kadroya yazar", () => {
    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA,
      kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test" },
      personel: { sube_id: subeA, lokasyon_id: lokMetro, ise_giris: "2026-10-01", ucret_kurus: 4_000_000, gorev: "Satış Danışmanı" },
    });
    puantajKaydet(vt, firmaA, 2026, 11, [{ personelId, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} } }]);

    // 15 gün Metromall + 15 gün Optimum Çadır
    const kayitlar = [
      ...gunler(2026, 11, 1, 15, "KT20", "Ankara Metromall"),
      ...gunler(2026, 11, 16, 30, "CK84", "Ankara Optimum Çadır"),
    ];
    pdksUygula(vt, firmaA, { dosya: "p.xlsx", sayfalar: [{ ad: "Passgage", bicim: "LISTE" }], sayfa: "Passgage", bicim: "LISTE", kayitlar, uyarilar: [] }, { "500": personelId });

    const kadro = reelMaliyet(vt, null, 2026, 11, "KADRO");
    expect(kadro.dagilim).toBe("KADRO");
    expect(kadro.satirlar).toHaveLength(1);
    expect(kadro.satirlar[0]).toMatchObject({ kod: "KT20", kisiSayisi: 1 });
    const toplamPm = kadro.toplam.personelMaliyetiKurus;

    const fiili = reelMaliyet(vt, null, 2026, 11, "FIILI");
    expect(fiili.dagilim).toBe("FIILI");
    expect(fiili.satirlar).toHaveLength(2);
    expect(fiili.toplam.kisiSayisi).toBe(1);
    expect(fiili.toplam.personelMaliyetiKurus).toBe(toplamPm);
    const mSatir = fiili.satirlar.find((s) => s.kod === "KT20")!;
    const cSatir = fiili.satirlar.find((s) => s.kod === "CK84")!;
    expect(mSatir.kisiSayisi).toBe(0.5);
    expect(cSatir.kisiSayisi).toBe(0.5);
    expect(mSatir.personelMaliyetiKurus + cSatir.personelMaliyetiKurus).toBe(toplamPm);
  });

  it("Lokasyon Tanım Eşleştirme: sütun ekleme, 2 sütunlu toplu aktarım ve tüm içe aktarlarda isimden kod çözümleme", () => {
    const kaynaklar = lokasyonKaynakListe(vt);
    expect(kaynaklar.map((k) => k.ad)).toEqual(["Korgün", "Puantaj", "Zirve"]);
    const puantajId = kaynaklar.find((k) => k.ad === "Puantaj")!.id;
    const zirveId = kaynaklar.find((k) => k.ad === "Zirve")!.id;

    // 2 sütunlu toplu kayıt + yeni sütun ("İSG") oluşturma
    const r = lokasyonEslesmeTopluKaydet(vt, "İSG", [
      { kod: "KT20", ad: "METROMALL AVM ANK" },
      { kod: "CK84", ad: "OPTIMUM CADIR" },
      { kod: "YOK9", ad: "Bilinmeyen" },
      { kod: "KT106", ad: "" }, // boş atlanır
    ]);
    expect(r).toMatchObject({ kaynakAd: "İSG", yazilan: 2, atlananBos: 1, bulunamayanKodlar: ["YOK9"] });
    const isgId = r.kaynakId;

    // Çakışan ad uyarısı
    const rCakisma = lokasyonEslesmeTopluKaydet(vt, puantajId, [
      { kod: "KT20", ad: "Ankara Metro Mağaza" },
      { kod: "CK84", ad: "Ankara Metro Mağaza" },
    ]);
    expect(rCakisma.cakisanAdlar).toHaveLength(1);
    lokasyonEslesmeHucreKaydet(vt, puantajId, lokCadir, "Optimum Garaj Satış");
    lokasyonEslesmeHucreKaydet(vt, zirveId, lokMetro, "ZIRVE-METROMALL");

    const tablo = lokasyonEslesmeTablosu(vt);
    expect(tablo.satirlar.find((s) => s.kod === "CK84")!.degerler[puantajId]).toBe("Optimum Garaj Satış");

    // PDKS isimle eşleştirme açıkken kod zorunluluğu kalkar, isim zorunlu olur
    expect(pdksZorunluEksikler("LISTE", { tarih: { sutun: 0 }, sicil: { sutun: 1 }, giris: { sutun: 2 } }, true)).toEqual(["Lokasyon Adı"]);
    expect(pdksZorunluEksikler("LISTE", { tarih: { sutun: 0 }, sicil: { sutun: 1 }, lokasyon: { sutun: 2 }, giris: { sutun: 3 } }, true)).toEqual([]);
    expect(pdksZorunluEksikler("AYLIK", { sicil: { sutun: 0 }, gun_giris: { onEk: "G" }, gun_cikis: { onEk: "C" }, gun_tarih: { sabit: "2026-12" }, gun_lokasyon: { onEk: "M" } }, true)).toEqual([]);

    // PDKS önizleme ve aktarım: harici isim -> ortak kod + ortak ad
    const pdksKayitlar: PdksKayit[] = [
      { sicil: "500", ad: "Deniz Test", gorev: null, lokasyon: "Optimum Garaj Satış", tarih: "2026-11-05", giris: "09:00", cikis: "18:00", kod: null },
      { sicil: "500", ad: "Deniz Test", gorev: null, lokasyon: "Eşleşmeyen İsim", tarih: "2026-11-06", giris: "09:00", cikis: "18:00", kod: null },
    ];
    const pdksVeri = { dosya: "p.xlsx", sayfalar: [{ ad: "P", bicim: "LISTE" as const }], sayfa: "P", bicim: "LISTE" as const, kayitlar: pdksKayitlar, uyarilar: [] };
    const oniz = pdksOnizle(vt, firmaA, pdksVeri, puantajId);
    expect(oniz.eslesmeyenLokasyonlar).toEqual([{ kod: "Eşleşmeyen İsim", ad: "Eşleşmeyen İsim", gun: 1, kisi: 1, kaynak: "AD" }]);
    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA,
      kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test" },
      personel: { sube_id: subeA, lokasyon_id: lokMetro, ise_giris: "2026-10-01", ucret_kurus: 4_000_000 },
    });
    pdksUygula(vt, firmaA, pdksVeri, { "500": personelId }, puantajId);
    const basim = vt.tek<{ lokasyon_kod: string | null; lokasyon_id: number | null; lokasyon: string | null }>(
      "SELECT lokasyon_kod, lokasyon_id, lokasyon FROM pdks_basim WHERE tarih = '2026-11-05'",
    )!;
    expect(basim).toEqual({ lokasyon_kod: "CK84", lokasyon_id: lokCadir, lokasyon: "Ankara Optimum Çadır" });

    // Excel Aktarım (personel) harici İSG ismiyle ortak lokasyon çözer
    const ice = iceDenetle(vt, firmaA, {
      dosya: "p.xlsx", sayfalar: ["S"], sayfa: "S", baslikSatiri: 1,
      basliklar: ["TC", "Ad", "Soyad", "Şube", "Lokasyon", "İşe Giriş", "Ücret"],
      satirlar: [{ no: 2, h: ["11111111110", "Test", "Kişi", "KT10", "OPTIMUM CADIR", "2026-11-01", 35000] }],
    }, {
      tur: "personel", guncelle: true, lokasyonKaynakId: isgId,
      eslesme: { tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 }, sube: { sutun: 3 }, lokasyon: { sutun: 4 }, ise_giris: { sutun: 5 }, ucret: { sutun: 6 } },
    });
    expect(ice.satirlar[0]!.durum).toBe("YENİ");
    expect(ice.satirlar[0]!.degerler.lokasyon).toBe("CK84 Ankara Optimum Çadır");

    // Zirve aktarımı harici Zirve ismiyle ortak lokasyon çözer
    const z = aktarimKarsilastir(vt, firmaA, {
      dosya: "zirve.xlsx",
      sonDonem: "2026-11",
      satirSayisi: 1,
      baslangic: "2026-11",
      donemler: ["2026-11"],
      subeler: [{ kod: "KT10", personelSayisi: 1, isveren_istisna_orani: "0.02" }],
      uyarilar: [],
      personeller: [{
        tc_kimlik_no: TC1, ad: "Deniz", soyad: "Test", cinsiyet: null, dogum_tarihi: null, dogum_yeri: null,
        ise_giris: "2026-10-01", isten_cikis: null, cikis_nedeni: null, kidem_baslangic: null, grup: "NORMAL",
        ucret_kurus: 4_000_000, ucret_tipi: "DİĞER", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "05510",
        engelli_derece: null, sube_kod: "KT10", lokasyon_kod: "ZIRVE-METROMALL", departman: null, gorev: null,
        ogrenim: null, telefon: null, adres: null, son_donem: "2026-11", aktarim_devir_kurus: 0, aktarim_au_devir_kurus: 0,
        devir_kaynagi: null, uyarilar: [],
      }],
    }, zirveId);
    expect(z.personeller[0]!.lokasyon_id).toBe(lokMetro);
    expect(z.personeller[0]!.lokasyon_ad).toBe("KT20 Ankara Metromall");

    // Kaynak sütun silme
    const yeniId = lokasyonKaynakKaydet(vt, "Finans");
    expect(lokasyonKaynakListe(vt).some((k) => k.id === yeniId)).toBe(true);
    lokasyonKaynakSil(vt, yeniId);
    expect(lokasyonKaynakListe(vt).some((k) => k.id === yeniId)).toBe(false);
  });

  it("isimle eşleştirme açıkken harici ad, ortak ad ve bilinmeyen ad sırasını doğru uygular", () => {
    const puantajId = lokasyonKaynakListe(vt).find((k) => k.ad === "Puantaj")!.id;
    lokasyonEslesmeHucreKaydet(vt, puantajId, lokCadir, "Optimum Çadır Özel");

    const kayitlar: PdksKayit[] = [
      { sicil: "600", ad: "Test Kullanıcı", gorev: null, lokasyon: "Optimum Çadır Özel", tarih: "2026-11-01", giris: "09:00", cikis: "18:00", kod: null },
      { sicil: "600", ad: "Test Kullanıcı", gorev: null, lokasyon: "Ankara Metromall", tarih: "2026-11-02", giris: "09:00", cikis: "18:00", kod: null },
      { sicil: "600", ad: "Test Kullanıcı", gorev: null, lokasyon: "Tanımsız Şube İsmi", tarih: "2026-11-03", giris: "09:00", cikis: "18:00", kod: null },
    ];
    const veri = { dosya: "p.xlsx", sayfalar: [{ ad: "Sheet1", bicim: "AYLIK" as const }], sayfa: "Sheet1", bicim: "AYLIK" as const, kayitlar, uyarilar: [] };
    const oniz = pdksOnizle(vt, firmaA, veri, puantajId);
    expect(oniz.eslesmeyenLokasyonlar).toEqual([
      { kod: "Tanımsız Şube İsmi", ad: "Tanımsız Şube İsmi", gun: 1, kisi: 1, kaynak: "AD" },
    ]);

    const { personelId } = personelIseGiris(vt, {
      firmaId: firmaA,
      kisi: { tc_kimlik_no: TC1, ad: "Test", soyad: "Kullanıcı" },
      personel: { sube_id: subeA, lokasyon_id: lokMetro, ise_giris: "2026-10-01", ucret_kurus: 4_000_000 },
    });
    pdksUygula(vt, firmaA, veri, { "600": personelId }, puantajId);

    const b1 = vt.tek<{ lokasyon_kod: string | null; lokasyon_id: number | null; lokasyon: string | null }>(
      "SELECT lokasyon_kod, lokasyon_id, lokasyon FROM pdks_basim WHERE tarih = '2026-11-01'",
    );
    const b2 = vt.tek<{ lokasyon_kod: string | null; lokasyon_id: number | null; lokasyon: string | null }>(
      "SELECT lokasyon_kod, lokasyon_id, lokasyon FROM pdks_basim WHERE tarih = '2026-11-02'",
    );
    const b3 = vt.tek<{ lokasyon_kod: string | null; lokasyon_id: number | null; lokasyon: string | null }>(
      "SELECT lokasyon_kod, lokasyon_id, lokasyon FROM pdks_basim WHERE tarih = '2026-11-03'",
    );
    expect(b1).toEqual({ lokasyon_kod: "CK84", lokasyon_id: lokCadir, lokasyon: "Ankara Optimum Çadır" });
    expect(b2).toEqual({ lokasyon_kod: "KT20", lokasyon_id: lokMetro, lokasyon: "Ankara Metromall" });
    expect(b3).toEqual({ lokasyon_kod: null, lokasyon_id: null, lokasyon: "Tanımsız Şube İsmi" });
  });
});
