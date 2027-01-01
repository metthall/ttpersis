import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tanimlar } from "../src/bordro.js";
import {
  MIGRASYONLAR, Veritabani, bordroGetir, muhsgkVerisi, yilKilidi, kisiSenkronizePersonelden, zirveKarsilastir, zirvePuantajAktar, donemKilidiAc, donemKilitle, ekle, guncelle, puantajKaydet, varsayilanPrimGunu, kisiKilidi, kisiKilitleri,
  type PuantajGirdi,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-hesap-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const personel = (alanlar: Record<string, string | number | null> = {}) =>
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2026-01-01", ucret_kurus: 5000000, ...alanlar });
const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });
const sonuc = (yil: number, ay: number, id: number) => bordroGetir(vt, firma, yil, ay).satirlar.find((s) => s.personelId === id)!;

describe("2027 eksik parametre", () => {
  it("eksik istisnalı personel diğer bordro satırlarını durdurmaz", () => {
    const hatali = personel({ ad: "Personel", soyad: "A", ise_giris: "2027-01-01" });
    const saglam = personel({ ad: "Personel", soyad: "B", ise_giris: "2027-01-01" });
    const tanim = ekle(vt, "odeme_tanimi", { ad: "TEST YEMEK 2027", baslangic: "2027-01" });
    puantajKaydet(vt, firma, 2027, 1, [{ personelId: hatali, puantaj: puantaj({ istisnaGunu: 20, odemeler: { "TEST YEMEK 2027": 100000 } }) }]);
    vt.db.prepare("UPDATE odeme_tanimi SET istisna_turu = 'YEMEK' WHERE id = ?").run(tanim);
    const r = bordroGetir(vt, firma, 2027, 1);
    expect(r.satirlar.find((s) => s.personelId === hatali)?.hata).toContain("doğrulanmadı");
    expect(r.satirlar.find((s) => s.personelId === saglam)?.hata).toBeNull();
    expect(r.satirlar.find((s) => s.personelId === saglam)?.sonuc).not.toBeNull();
  });
});

describe("Yıllık kilit ve birden fazla işyeri", () => {
  it("kayıtlı ayları sırayla kilitler ve ters sırayla açar", () => {
    const id = personel();
    for (const ay of [1, 2]) puantajKaydet(vt, firma, 2026, ay, [{ personelId: id, puantaj: puantaj() }]);
    vt.db.exec("CREATE TRIGGER ikinci BEFORE UPDATE OF durum ON bordro_donemi WHEN NEW.ay=2 BEGIN SELECT RAISE(ABORT, 'ikinci'); END");
    expect(() => yilKilidi(vt, firma, 2026, true)).toThrow("ikinci");
    expect(bordroGetir(vt, firma, 2026, 1).durum).toBe("TASLAK");
    vt.db.exec("DROP TRIGGER ikinci");
    expect(yilKilidi(vt, firma, 2026, true)).toEqual([1, 2]);
    expect(bordroGetir(vt, firma, 2026, 3).durum).toBe("TASLAK");
    expect(yilKilidi(vt, firma, 2026, false)).toEqual([2, 1]);
  });

  it("kişi kilidi yalnız o kişinin puantaj yazımını kapatır, açınca yazılır", () => {
    const a = personel(); const b = personel();
    kisiKilidi(vt, firma, 2026, 3, [a], true);
    expect(kisiKilitleri(vt, firma, 2026, 3)).toEqual([a]);
    expect(() => puantajKaydet(vt, firma, 2026, 3, [{ personelId: a, puantaj: puantaj() }])).toThrow("kilitli");
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: b, puantaj: puantaj() }]);
    puantajKaydet(vt, firma, 2026, 4, [{ personelId: a, puantaj: puantaj() }]);
    kisiKilidi(vt, firma, 2026, 3, [a], false);
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: a, puantaj: puantaj() }]);
  });

  it("kaynak brütünü kullanır, elle değişen kalemi yeniden hesaplar ve bildirgeyi bordrodan üretir", () => {
    const id = personel({ grup: "ENGELLİ", kanun_no: "14857" });
    const giris = puantaj({ fm1Saat: "1", odemeler: { "EK ÖDEME": 20000 } });
    const kaynak = { zirveIstisnaKurus: 0, zirveAcilis: {
      donem: "2026-11", gun: 30, ucret: 5000000, sekil: "AYLIK", fm1: "1", fm2: "0",
      aylikBrut: 7100000, mesaiBrut: 31000, odemeler: { "EK ÖDEME": { net: 20000, brut: 32000 } },
      devir: 20000000, auDevir: 10000000, sgk: [], indirim: 300000,
    } };
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: id, puantaj: giris }], new Map([[String(id), kaynak]]));
    const liste = () => muhsgkVerisi(vt, firma, 2026, 11).liste.satirlar[0]!.alanlar;
    expect(liste()).toHaveLength(36);
    expect(liste().slice(14, 16)).toEqual(["71310.00", "320.00"]);
    expect(bordroGetir(vt, firma, 2026, 11).uyarilar.join()).toContain("işveren istisnası farklı");
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: id, puantaj: { ...giris, fm1Saat: "0" } }]);
    expect(liste().slice(14, 16)).toEqual(["71000.00", "320.00"]);
    donemKilitle(vt, firma, 2026, 11);
    expect(liste().slice(14, 16)).toEqual(["71000.00", "320.00"]);
  });

  it("aynı TC'nin iki şubesini ayrı eşler, önceki şubenin devrini diğerine taşımaz", () => {
    const tc = "10000000146";
    const ikinci = ekle(vt, "sube", { firma_id: firma, kod: "02", ad: "Depo" });
    const a = personel({ tc_kimlik_no: tc });
    const b = personel({ tc_kimlik_no: tc, sube_id: ikinci });
    for (const id of [a, b]) kisiSenkronizePersonelden(vt, id);
    expect(() => personel({ tc_kimlik_no: tc })).toThrow();
    const veri = { donemler: ["2026-01"], puantajli: true, alanlar: ["isverenIstisna"], uyarilar: [],
      satirlar: ["02", "01"].map((subeKodu, i) => ({
        tc, donem: "2026-01", subeKodu, iseGiris: "2026-01-01", grup: "NORMAL", ucret: 5000000, devir: 0, auDevir: 0,
        puantaj: { primGunu: i + 1, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} },
        zirve: { isverenIstisna: 0 },
      })) };
    expect(zirvePuantajAktar(vt, firma, veri, veri.donemler).aylar[0]!.aktarilan).toBe(2);
    expect(sonuc(2026, 1, a).puantaj.primGunu).toBe(2);
    expect(sonuc(2026, 1, b).puantaj.primGunu).toBe(1);
    expect(sonuc(2026, 1, b).devirMatrah).toBe("0.00");
    expect(sonuc(2026, 2, a).devirMatrah).not.toBe(sonuc(2026, 2, b).devirMatrah);
    const rapor = zirveKarsilastir(vt, firma, veri, { bas: "2026-01", son: "2026-01", toleransKurus: 999999 });
    expect(rapor.aylar[0]!.eslesen).toBe(2);
    expect(rapor.tablo.satirlar.some(s => Number(s.f_isverenIstisna) > 0)).toBe(true);
    // Gösterim (SGK / Kadro lokasyon) için her satırda iki yer alanı bulunur
    expect(rapor.tablo.kolonlar.map((k) => k.alan)).toEqual(expect.arrayContaining(["sube", "lokasyon"]));
    expect(rapor.tablo.satirlar.every((s) => typeof s.sube === "string" && "lokasyon" in s)).toBe(true);
  });
});

describe("prim günü", () => {
  it("tam ay 30, ay içi giriş/çıkışta fiilî gün", () => {
    expect(varsayilanPrimGunu("2025-05-01", null, 2026, 2)).toBe(30);
    expect(varsayilanPrimGunu("2026-03-15", null, 2026, 3)).toBe(17);
    expect(varsayilanPrimGunu("2026-01-01", "2026-04-10", 2026, 4)).toBe(10);
    expect(varsayilanPrimGunu("2026-05-02", null, 2026, 4)).toBe(0);
  });
});

describe("aylık bordro", () => {
  it("Vaka 1: kart devri + SGK'sız Kasa Tazminatı (Zirve ile aynı)", () => {
    const id = personel({ ise_giris: "2026-11-01", ucret_kurus: 2807600, ise_giris_devir_kurus: 46877779, ise_giris_au_devir_kurus: 28075500 });
    const [s] = puantajKaydet(vt, firma, 2026, 11, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 350000 } }) }]);
    expect(s!.devirKaynagi).toBe("personel kartı (işe giriş devri)");
    expect(s!.sonuc!.aylikBrut).toBe("36237.29");
    expect(s!.sonuc!.netOdenecek).toBe("31576");
    const kayit = vt.tek<{ net_odenecek_kurus: number }>("SELECT net_odenecek_kurus FROM bordro_satiri")!;
    expect(kayit.net_odenecek_kurus).toBe(3157600);
    expect(sonuc(2026, 11, id).kayitli).toBe(true);
  });

  it("kayıtsız personel varsayılan puantajla görünür, yazılmaz", () => {
    const id = personel({ ise_giris: "2026-03-15" });
    const s = sonuc(2026, 3, id);
    expect(s.kayitli).toBe(false);
    expect(s.puantaj.primGunu).toBe(17);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM bordro_satiri")!.n).toBe(0);
    expect(bordroGetir(vt, firma, 2026, 2).satirlar).toHaveLength(0); // girişten önce yok
  });

  it("kümülatif matrah önceki aydan devreder", () => {
    const id = personel();
    const [oca] = puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj() }]);
    const sub = sonuc(2026, 2, id);
    expect(sub.devirMatrah).toBe(oca!.sonuc!.devirMatrahSonra);
    expect(sub.devirKaynagi).toBe("1. ay bordrosu (kilitsiz)");
    expect(bordroGetir(vt, firma, 2026, 2).uyarilar.join()).toMatch(/kilitlenmemiş/);
  });

  it("firmaya özel ödeme tanımı genel tanımı geçersiz kılar", () => {
    const id = personel();
    const p = puantaj({ odemeler: { "KASA TAZMİNATI": 100000 } });
    const genel = puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: p }])[0]!;
    ekle(vt, "odeme_tanimi", { firma_id: firma, baslangic: "2026-01", ad: "KASA TAZMİNATI", sgk_li: 1 });
    const ozel = puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: p }])[0]!;
    expect(Number(ozel.sonuc!.sgkMatrahi)).toBeGreaterThan(Number(genel.sonuc!.sgkMatrahi));
  });

  it("geçersiz puantaj reddedilir", () => {
    const id = personel();
    expect(() => puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj({ primGunu: 31 }) }])).toThrow(/0–30/);
    expect(() => puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj({ fm1Saat: "abc" }) }])).toThrow(/geçersiz/);
  });
});

describe("SGK tavan aşımı devri", () => {
  it("v32'den yükseltme eski kilitli bordroyu değiştirmez, eksik devir bilgisini sıfır gibi göstermez", () => {
    const eski = new Veritabani(":memory:");
    try {
      eski.migrasyonUygula(MIGRASYONLAR.filter(m => m.surum <= 32));
      const f = ekle(eski, "firma", { kod: "ESKI", unvan: "Test" });
      const s = ekle(eski, "sube", { firma_id: f, kod: "01", ad: "Merkez" });
      const p = ekle(eski, "personel", { firma_id: f, sube_id: s, ad: "A", soyad: "B", ise_giris: "2026-01-01", ucret_kurus: 5000000 });
      const d = eski.calistir("INSERT INTO bordro_donemi (sube_id,yil,ay,durum) VALUES (:s,2026,1,'KİLİTLİ')", { s }).sonId;
      eski.calistir(`INSERT INTO bordro_satiri (donem_id,personel_id,girdi,sonuc,brut_toplam_kurus,net_odenecek_kurus,
        gv_matrahi_kurus,devir_sonra_kurus,au_devir_sonra_kurus) VALUES (:d,:p,:g,:r,6000000,5000000,0,0,0)`,
        { d, p, g: JSON.stringify({ puantaj: puantaj(), devirMatrah: "0", auDevirMatrah: "0" }), r: '{"netOdenecek":"50000"}' });
      const once = bordroGetir(eski, f, 2026, 1);
      expect(eski.migrasyonUygula()).toContain(33);
      const sonra = bordroGetir(eski, f, 2026, 1);
      expect(sonra.satirlar).toEqual(once.satirlar);
      expect(sonra.satirlar[0]!.sgkDevir).toBeUndefined();
      expect(bordroGetir(eski, f, 2026, 2).satirlar[0]!.sgkDevir!.gelen).toEqual([]);
    } finally { eski.kapat(); }
  });

  const calisan = () => personel({ ise_giris: "2025-12-01", tahakkuk_sekli: "BRÜT", ucret_kurus: 28_727_000 });
  function kaydet(id: number, yil: number, ay: number, p: Partial<PuantajGirdi>) {
    return puantajKaydet(vt, firma, yil, ay, [{ personelId: id, puantaj: puantaj(p) }])[0]!;
  }
  function aralik(id: number) {
    vt.calistir("UPDATE odeme_tanimi SET net_mi = 0 WHERE ad = 'İKRAMİYE'");
    return kaydet(id, 2025, 12, { ucretKurus: 19_504_140, odemeler: { "İKRAMİYE": 3_000_001 } });
  }

  it("yıl değişince bakiyeyi korur, ikinci ay sonunda kalan kuruşları düşürür", () => {
    const id = calisan();
    const a = aralik(id);
    const ilk = [{ yil: 2025, ay: 12, kurus: 3_000_001 }];
    expect(a.sgkDevir).toMatchObject({ yeniKurus: 3_000_001, kalan: ilk });
    donemKilitle(vt, firma, 2025, 12);
    expect(sonuc(2025, 12, id).sgkDevir).toEqual(a.sgkDevir);
    const ocak = kaydet(id, 2026, 1, {});
    expect(ocak.sonuc).toMatchObject({ sgkMatrahi: "297270", brutToplam: "287270", sgkDevirKullanilan: "10000" });
    expect(ocak.sgkDevir).toMatchObject({ gelen: ilk, kullanilanKurus: 1_000_000, kalan: [{ yil: 2025, ay: 12, kurus: 2_000_001 }] });
    expect(kaydet(id, 2026, 1, {}).sgkDevir).toEqual(ocak.sgkDevir);
    donemKilitle(vt, firma, 2026, 1);
    expect(sonuc(2026, 2, id).sgkDevir).toMatchObject({
      gelen: ocak.sgkDevir!.kalan, kullanilanKurus: 1_000_000, suresiDolanKurus: 1_000_001, kalan: [],
    });
    donemKilitle(vt, firma, 2026, 2);
    expect(sonuc(2026, 3, id).sgkDevir!.gelen).toEqual([]);
  });

  it("kayıtsız ayı atlar, sıfır günde tüketmez, dolu bakiye silinince eski kayda dönmez", () => {
    const id = calisan();
    aralik(id);
    expect(sonuc(2026, 2, id).sgkDevir!.kullanilanKurus).toBe(1_000_000);
    expect(kaydet(id, 2026, 1, { primGunu: 0 }).sgkDevir!.kullanilanKurus).toBe(0);
    expect(sonuc(2026, 2, id).sgkDevir!.suresiDolanKurus).toBe(2_000_001);
    kaydet(id, 2026, 1, { ucretKurus: 10_000_000 });
    expect(sonuc(2026, 2, id).sgkDevir!.gelen).toEqual([]);
    expect(sonuc(2026, 3, id).sgkDevir!.gelen).toEqual([]);
  });

  it("tanım değişikliği taslağa yansır, kilitli ayın bakiyesi kilit açılana kadar korunur", () => {
    const id = calisan();
    const diger = calisan();
    aralik(id);
    donemKilitle(vt, firma, 2025, 12);
    vt.calistir("UPDATE odeme_tanimi SET sgk_devir_uygun = 0 WHERE ad = 'İKRAMİYE'");
    expect(sonuc(2026, 1, id).sgkDevir!.gelen).toHaveLength(1);
    expect(sonuc(2026, 1, diger).sgkDevir!.gelen).toEqual([]);
    donemKilidiAc(vt, firma, 2025, 12);
    expect(sonuc(2025, 12, id).sgkDevir!.yeniKurus).toBe(0);
    donemKilitle(vt, firma, 2025, 12);
    expect(sonuc(2026, 1, id).sgkDevir!.gelen).toEqual([]);
  });

  it("firma tanımı, SGK bayrağı ve uygunluk seçimini birlikte uygular", () => {
    const id = calisan();
    const tanim = ekle(vt, "odeme_tanimi", { firma_id: firma, ad: "İKRAMİYE", baslangic: "2026-01", net_mi: 0 });
    const p = { odemeler: { "İKRAMİYE": 2_000_000 } };
    expect(kaydet(id, 2026, 1, p).sgkDevir!.yeniKurus).toBe(0);
    guncelle(vt, "odeme_tanimi", tanim, { sgk_devir_uygun: 1 });
    expect(kaydet(id, 2026, 1, p).sgkDevir!.yeniKurus).toBe(1_000_000);
    guncelle(vt, "odeme_tanimi", tanim, { sgk_li: 0 });
    expect(kaydet(id, 2026, 1, p).sgkDevir!.yeniKurus).toBe(0);
  });

  it("çift bordroda son kullanım ayı ikinci satıra kadar açıktır", () => {
    const id = calisan();
    aralik(id);
    ekle(vt, "istihdam_gecmisi", { personel_id: id, ise_giris: "2025-12-01", isten_cikis: "2026-02-12" });
    guncelle(vt, "personel", id, { ise_giris: "2026-02-14" });
    const satirlar = bordroGetir(vt, firma, 2026, 2).satirlar;
    expect(satirlar).toHaveLength(2);
    const [a, b] = puantajKaydet(vt, firma, 2026, 2, satirlar);
    expect(a!.sgkDevir).toMatchObject({ ilkSatir: true, sonSatir: false, kullanilanKurus: 400_000, suresiDolanKurus: 0 });
    expect(b!.sgkDevir).toMatchObject({ ilkSatir: false, sonSatir: true, gelen: a!.sgkDevir!.kalan,
      kullanilanKurus: 500_000, suresiDolanKurus: 2_100_001, kalan: [] });
    expect(sonuc(2026, 3, id).sgkDevir!.gelen).toEqual([]);
  });
});

describe("kilit", () => {
  it("sırayla kilitlenir, kilitli ay donar ve değiştirilemez", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj() }]);
    puantajKaydet(vt, firma, 2026, 2, [{ personelId: id, puantaj: puantaj() }]);
    expect(() => donemKilitle(vt, firma, 2026, 2)).toThrow(/Önce 1\/2026/);
    donemKilitle(vt, firma, 2026, 1);
    donemKilitle(vt, firma, 2026, 2);
    const once = sonuc(2026, 1, id).sonuc!.netOdenecek;

    guncelle(vt, "personel", id, { ucret_kurus: 6000000 });
    expect(sonuc(2026, 1, id).sonuc!.netOdenecek).toBe(once); // kilitli: kayıtlı sonuç
    expect(sonuc(2026, 3, id).sonuc!.netOdenecek).not.toBe(once); // taslak: güncel kart
    expect(sonuc(2026, 3, id).devirKaynagi).toBe("2. ay bordrosu");
    expect(() => puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj({ primGunu: 20 }) }])).toThrow(/kilitli/);

    expect(() => donemKilidiAc(vt, firma, 2026, 1)).toThrow(/Önce 2\/2026/);
    donemKilidiAc(vt, firma, 2026, 2);
    donemKilidiAc(vt, firma, 2026, 1);
    expect(bordroGetir(vt, firma, 2026, 1).durum).toBe("TASLAK");
    const iz = vt.tum<{ tablo: string }>("SELECT tablo FROM denetim_izi WHERE tablo LIKE 'bordro%'");
    expect(iz.filter((x) => x.tablo === "bordro_donemi")).toHaveLength(4);
  });

  it("kilitlerken kaydedilmemiş personel de yazılır", () => {
    personel();
    personel({ ad: "Ayşe", tc_kimlik_no: null });
    donemKilitle(vt, firma, 2026, 1);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM bordro_satiri")!.n).toBe(2);
    expect(bordroGetir(vt, firma, 2026, 1).durum).toBe("KİLİTLİ");
  });
});

describe("tanım bayrakları (Faz 6)", () => {
  it("firmaya özel GV'siz/damgasız ödeme tanımı motora gider; uyarı yok", () => {
    const id = personel();
    const once = sonuc(2026, 6, id);
    puantajKaydet(vt, firma, 2026, 6, [{ personelId: id, puantaj: puantaj({ odemeler: { "YOL ÜCRETİ": 150000 } }) }]);
    const vergili = sonuc(2026, 6, id);
    ekle(vt, "odeme_tanimi", { firma_id: firma, baslangic: "2026-06", ad: "YOL ÜCRETİ", net_mi: 1, sgk_li: 0, gv_li: 0, damga_li: 0, sekil: "AÜ" });
    const b = bordroGetir(vt, firma, 2026, 6);
    const s = b.satirlar.find((x) => x.personelId === id)!;
    expect(s.sonuc!.gvMatrahi).toBe(once.sonuc!.gvMatrahi);
    expect(s.sonuc!.damga).toBe(once.sonuc!.damga);
    expect(Number(s.sonuc!.brutToplam) - Number(once.sonuc!.brutToplam)).toBeCloseTo(1500, 2);
    expect(Number(s.sonuc!.brutToplam)).toBeLessThan(Number(vergili.sonuc!.brutToplam));
    expect(b.uyarilar.join(" ")).not.toMatch(/AÇIK/);
  });

  it("kesinti tanımı GV/damga matrahından düşülür; tanımsız kesinti uyarı verir", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 6, [{ personelId: id, puantaj: puantaj({ kesintiler: { "SENDİKA AİDATI": 100000 } }) }]);
    const tanimsiz = bordroGetir(vt, firma, 2026, 6);
    expect(tanimsiz.uyarilar.join(" ")).toMatch(/SENDİKA AİDATI.*tanımı yok/);
    const s0 = tanimsiz.satirlar[0]!.sonuc!;
    ekle(vt, "kesinti_tanimi", { firma_id: firma, baslangic: "2026-01", ad: "SENDİKA AİDATI", gv_matrahindan: 1, damga_matrahindan: 1 });
    const s1 = sonuc(2026, 6, id).sonuc!;
    expect(s1.brutToplam).toBe(s0.brutToplam);
    expect(Number(s0.gvMatrahi) - Number(s1.gvMatrahi)).toBeCloseTo(1000, 2);
    expect(Number(s1.netOdenecek)).toBeGreaterThan(Number(s0.netOdenecek));
  });
});

describe("her ay tekrarlanan kalemler", () => {
  const ay = (a: number, id: number) => sonuc(2026, a, id);
  it("sabit (Kasa) sonraki aylara gelir; değişken (Teşvik) gelmez; elle değişiklik ileri taşınır, 0 durdurur", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 350000, "TEŞVİK PRİMİ": 200000 } }) }]);
    const nisan = ay(4, id);
    expect(nisan.puantaj.odemeler).toEqual({ "KASA TAZMİNATI": 350000 });
    expect(nisan.puantaj.elleTekrar).toEqual([]);
    expect(nisan.tekrar["o:KASA TAZMİNATI"]).toEqual({ kurus: 350000, donem: "2026-03" });
    // Nisan kaydedilmese de Mayıs Mart'tan alır
    expect(ay(5, id).puantaj.odemeler["KASA TAZMİNATI"]).toBe(350000);
    // Mayıs'ta elle 4.000 -> Haziran 4.000
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 400000 }, elleTekrar: ["o:KASA TAZMİNATI"] }) }]);
    expect(ay(6, id).puantaj.odemeler["KASA TAZMİNATI"]).toBe(400000);
    // Haziran'da elle 0 -> Haziran ve Temmuz'da yok
    puantajKaydet(vt, firma, 2026, 6, [{ personelId: id, puantaj: puantaj({ elleTekrar: ["o:KASA TAZMİNATI"] }) }]);
    expect(ay(6, id).puantaj.odemeler).toEqual({});
    expect(ay(7, id).puantaj.odemeler).toEqual({});
  });

  it("otomatik değer hesaba girer; boş bırakınca otomatiğe döner; eski kayıt elle sayılır", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 350000 } }) }]);
    const [nisan] = puantajKaydet(vt, firma, 2026, 4, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 100 }, elleTekrar: [] }) }]);
    expect(nisan!.puantaj.odemeler["KASA TAZMİNATI"]).toBe(350000); // elle listesinde değil -> otomatik
    expect(Number(nisan!.sonuc!.brutToplam)).toBeGreaterThan(50000);
    // elleTekrar alanı olmayan (eski) kayıt: girilen değer korunur
    const [eski] = puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: puantaj({ odemeler: { "KASA TAZMİNATI": 300000 } }) }]);
    expect(eski!.puantaj.odemeler["KASA TAZMİNATI"]).toBe(300000);
    expect(eski!.puantaj.elleTekrar).toEqual(["o:KASA TAZMİNATI"]);
  });

  it("tanımda tekrar kapatılırsa taşınmaz; nafaka kesintisi varsayılan tekrarlı", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: id, puantaj: puantaj({ odemeler: { "YOL ÜCRETİ": 50000 }, kesintiler: { "NAFAKA KESİNTİSİ": 120000 } }) }]);
    expect(ay(4, id).puantaj.kesintiler["NAFAKA KESİNTİSİ"]).toBe(120000);
    ekle(vt, "odeme_tanimi", { firma_id: firma, baslangic: "2026-04", ad: "YOL ÜCRETİ", tekrar: 0 });
    expect(ay(4, id).puantaj.odemeler["YOL ÜCRETİ"]).toBeUndefined();
  });
});

describe("teşvik, gruplar, kısmi istisna, icra (Faz 6)", () => {
  it("14857: asgari kısım tam, aşan kısım şube ayarına göre; emekli istisnasız", () => {
    const id = personel({ grup: "ENGELLİ", engelli_derece: 1, kanun_no: "14857", ucret_kurus: 10000000 });
    const s = sonuc(2026, 3, id).sonuc!;
    const m = Number(s.sgkMatrahi);
    expect(Number(s.isverenIstisna)).toBeCloseTo(6523.43 + (Math.round(m * 12) - Math.round(m * 10)) / 100, 2);
    guncelle(vt, "sube", sube, { engelli_asan_istisna: 0 });
    expect(sonuc(2026, 3, id).sonuc!.isverenIstisna).toBe(s.isverenIstisna);
    const e = personel({ grup: "EMEKLİ", kanun_no: "00000" });
    expect(sonuc(2026, 3, e).sonuc!.isverenIstisna).toBe("0");
    const t = personel({ kanun_no: "06111" });
    const st = sonuc(2026, 3, t).sonuc!;
    expect(st.isverenIstisna).toBe(st.isverenSgk);
  });

  it("kapıcı GV/damga yok; çocuk yardımı istisnası karttan", () => {
    const k = personel({ grup: "KAPICI" });
    const sk = sonuc(2026, 3, k).sonuc!;
    expect([sk.gelirVergisi, sk.damga]).toEqual(["0", "0"]);
    const c = personel({ cocuk_sayisi: 3, cocuk_0_6_sayisi: 1 });
    const [s] = puantajKaydet(vt, firma, 2026, 3, [{ personelId: c, puantaj: puantaj({ odemeler: { "ÇOCUK YARDIMI": 100000 } }) }]);
    const kalem = (s!.sonuc!.kalemler as Array<Record<string, string>>)[0]!;
    expect(kalem.sgkDisi).toBe("1000"); // 1.000 brüt < 2 x 660,60
    expect(Number(kalem.gvDisi)).toBe(1000);
  });

  it("yemek istisnası iş günü varsayılanı ve elle gün", () => {
    const id = personel();
    const [s] = puantajKaydet(vt, firma, 2026, 6, [{ personelId: id, puantaj: puantaj({ odemeler: { "YEMEK BEDELİ (KART)": 1000000 } }) }]);
    expect(s!.istisnaGunu).toBe(22); // Haziran 2026: 22 iş günü
    const [e] = puantajKaydet(vt, firma, 2026, 6, [{ personelId: id, puantaj: puantaj({ odemeler: { "YEMEK BEDELİ (KART)": 1000000 }, istisnaGunu: 10 }) }]);
    expect(e!.istisnaGunu).toBe(10);
    expect((e!.sonuc!.kalemler as Array<Record<string, string>>)[0]!.gvDisi).toBe("3000");
  });

  it("icra: nafaka önce, haciz 1/4 sıra ile; kalan borç aylar arasında azalır; elle girilirse otomasyon durur", () => {
    const id = personel();
    ekle(vt, "icra_dosyasi", { personel_id: id, tur: "NAFAKA", aylik_tutar_kurus: 300000, baslangic: "2026-03" });
    const h1 = ekle(vt, "icra_dosyasi", { personel_id: id, tur: "HACİZ", sira: 1, toplam_borc_kurus: 1500000, baslangic: "2026-03" });
    const h2 = ekle(vt, "icra_dosyasi", { personel_id: id, tur: "HACİZ", sira: 2, baslangic: "2026-03" });
    const [mart] = puantajKaydet(vt, firma, 2026, 3, [{ personelId: id, puantaj: puantaj() }]);
    expect(mart!.puantaj.kesintiler["NAFAKA KESİNTİSİ"]).toBe(300000);
    const esas = Number(mart!.sonuc!.netOdenecek) + Number(mart!.sonuc!.sairKesinti);
    expect(mart!.icra![String(h1)]).toBe(Math.floor(esas / 4) * 100);
    expect(mart!.icra![String(h2)]).toBeUndefined();
    // Nisan: ilk dosyanın kalanı (15.000 − Mart) kesilir, artan pay ikinci dosyaya
    const nisan = sonuc(2026, 4, id);
    expect(nisan.icra![String(h1)]).toBe(1500000 - mart!.icra![String(h1)]!);
    expect(nisan.icra![String(h2)]).toBe(Math.floor(esas / 4) * 100 - nisan.icra![String(h1)]!);
    // elle
    const [elle] = puantajKaydet(vt, firma, 2026, 4, [{ personelId: id, puantaj: puantaj({ kesintiler: { "HACİZ KESİNTİSİ": 50000 }, icraElle: true }) }]);
    expect(elle!.puantaj.kesintiler["HACİZ KESİNTİSİ"]).toBe(50000); // nafaka tanım gereği önceki aydan tekrar gelir
    expect(elle!.icra).toEqual({});
  });

  it("2025-11 gibi erken dönemlerde varsayılan ödeme/kesinti tanımları döner, ileri tarihli özel tanım sızmaz", () => {
    ekle(vt, "odeme_tanimi", { firma_id: firma, baslangic: "2026-06", ad: "ÖZEL PRİM", net_mi: 1, sgk_li: 1, gv_li: 1, damga_li: 1 });
    const odemeler2025 = tanimlar<{ ad: string }>(vt, "odeme_tanimi", firma, "2025-11");
    const kesintiler2025 = tanimlar<{ ad: string }>(vt, "kesinti_tanimi", firma, "2025-11");
    expect(odemeler2025.has("TEŞVİK PRİMİ")).toBe(true);
    expect(odemeler2025.has("KASA TAZMİNATI")).toBe(true);
    expect(kesintiler2025.has("AVANS KESİNTİSİ")).toBe(true);
    expect(odemeler2025.has("ÖZEL PRİM")).toBe(false);
    expect(tanimlar<{ ad: string }>(vt, "odeme_tanimi", firma, "2026-06").has("ÖZEL PRİM")).toBe(true);
  });
});
