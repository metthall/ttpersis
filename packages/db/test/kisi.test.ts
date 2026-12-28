import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bordroGetir, cikisKaydet, cikisSil, ekle, getir,
  kisiGetir, kisiIstihdamlari, kisiKaydet, kisiListe, kisiOzlukEkle, kisiOzlukListe,
  kisiSil, kisiTcAra, ozlukEkle, ozlukListe, pdksKadroTasi, pdksUygula,
  personelGecmisEkle, personelGecmisListe, personelGuncelle, personelIseGiris, personelNakil, normKadroOzeti, normKadroAta, bekleyenKadroOnerileri, kadroOneriKararVer,
  personelSilSonrasi, puantajKaydet, sil,
} from "../src/index.js";

const TC1 = "10000000146";
const TC2 = "11111111110";

let klasor: string;
let vt: Veritabani;
let firma1: number;
let firma2: number;
let sube1: number;
let sube2: number;
let lokA: number;
let lokB: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-kisi-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma1 = ekle(vt, "firma", { kod: "F1", unvan: "Birinci A.Ş." });
  firma2 = ekle(vt, "firma", { kod: "F2", unvan: "İkinci Ltd." });
  sube1 = ekle(vt, "sube", { firma_id: firma1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  sube2 = ekle(vt, "sube", { firma_id: firma2, kod: "01", ad: "Şube", isveren_istisna_orani: "0.02" });
  lokA = ekle(vt, "lokasyon", { firma_id: firma1, kod: "M01", ad: "Kadıköy Mağaza" });
  lokB = ekle(vt, "lokasyon", { firma_id: firma1, kod: "M02", ad: "Beşiktaş Mağaza" });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("kişi kartı ve istihdam ayrımı", () => {
  it("benzersiz TC doğrulaması, kan grubu ve özlük alanlarının bağlı personele yansıması", () => {
    expect(() => kisiKaydet(vt, { tc_kimlik_no: "12345678901", ad: "Ali", soyad: "Veli" })).toThrow(/TC/);
    const kisiId = kisiKaydet(vt, {
      tc_kimlik_no: TC1, ad: "Ayşe", soyad: "Demir", kan_grubu: "A Rh+", telefon: "05320000001", adres: "İstanbul",
    });
    expect(kisiGetir(vt, kisiId)!.durum).toBe("PASİF");
    expect(kisiGetir(vt, kisiId)!.kan_grubu).toBe("A Rh+");

    const { personelId } = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Ayşe", soyad: "Demir" },
      personel: { sube_id: sube1, ise_giris: "2026-01-01", ucret_kurus: 3500000 },
    });
    expect(kisiGetir(vt, kisiId)!.durum).toBe("AKTİF");
    expect(getir<{ bordro_no: string | null }>(vt, "personel", personelId)!.bordro_no).toBeNull();
    expect(getir<{ telefon: string }>(vt, "personel", personelId)!.telefon).toBe("05320000001");

    // Kişi kartında telefon/adres güncellenince bağlı personel kaydına da akar
    kisiKaydet(vt, { telefon: "05329999999", adres: "Ankara" }, kisiId);
    const guncelP = getir<{ telefon: string; adres: string }>(vt, "personel", personelId)!;
    expect(guncelP.telefon).toBe("05329999999");
    expect(guncelP.adres).toBe("Ankara");

    // Bağlı personeli olan kişi kartı silinemez
    expect(() => kisiSil(vt, kisiId)).toThrow(/bağlı personel/);
  });

  it("çıkış ve yeniden giriş: aynı firmada çift aktif engellenir, çıkış sonrası yeni bordro kaydı açılır ve devir taşınır", () => {
    const ilk = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Mehmet", soyad: "Kaya", telefon: "05001112233" },
      personel: { sube_id: sube1, lokasyon_id: lokA, ise_giris: "2026-01-01", ucret_kurus: 4000000, gorev: "Uzman" },
    });

    // Aynı firmada aktifken ikinci kayıt engellenir
    expect(() => personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Mehmet", soyad: "Kaya" },
      personel: { sube_id: sube1, ise_giris: "2026-02-01", ucret_kurus: 4000000 },
    })).toThrow(/zaten aktif/);

    // İkinci firmada aynı anda çalışabilir
    const digerFirma = personelIseGiris(vt, {
      firmaId: firma2,
      kisi: { tc_kimlik_no: TC1, ad: "Mehmet", soyad: "Kaya" },
      personel: { sube_id: sube2, ise_giris: "2026-01-15", ucret_kurus: 2000000 },
    });
    expect(kisiListe(vt)).toHaveLength(1);
    expect(kisiIstihdamlari(vt, ilk.kisiId)).toHaveLength(2);

    // Ocak bordrosunu hesaplayıp kaydet (GV devri oluşsun)
    const ocak = bordroGetir(vt, firma1, 2026, 1);
    puantajKaydet(vt, firma1, 2026, 1, [{ personelId: ilk.personelId, puantaj: ocak.satirlar[0]!.puantaj }]);

    // İlk firmada çıkış yap
    cikisKaydet(vt, ilk.personelId, { cikisTarihi: "2026-01-20", cikisKodu: "04" });
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("AKTİF"); // 2. firmada hala aktif
    cikisKaydet(vt, digerFirma.personelId, { cikisTarihi: "2026-01-25", cikisKodu: "03" });
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("PASİF"); // Her yerde çıkışlı -> PASİF

    // Çıkış geri alınırsa tekrar AKTİF
    cikisSil(vt, digerFirma.personelId);
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("AKTİF");
    cikisKaydet(vt, digerFirma.personelId, { cikisTarihi: "2026-01-25", cikisKodu: "03" });
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("PASİF");

    // 1. firmaya TC sorgusuyla güncellenmiş adresle yeni işe giriş -> ayrı personel kaydı
    const bulunan = kisiTcAra(vt, TC1)!;
    expect(bulunan.kisi.id).toBe(ilk.kisiId);
    const ikinci = personelIseGiris(vt, {
      firmaId: firma1,
      kisiId: bulunan.kisi.id,
      kisi: { tc_kimlik_no: TC1, ad: "Mehmet", soyad: "Kaya", adres: "İzmir" },
      personel: { sube_id: sube1, ise_giris: "2026-02-01", ucret_kurus: 4500000 },
    });
    expect(ikinci.personelId).not.toBe(ilk.personelId);
    expect(getir<{ sicil_no: string | null }>(vt, "personel", ikinci.personelId)!.sicil_no).toBeNull();
    expect(kisiGetir(vt, ilk.kisiId)!.adres).toBe("İzmir");
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("AKTİF");

    // Şubat bordrosu aynı firmadaki önceki girişin kümülatif GV matrahını devralır
    const subat = bordroGetir(vt, firma1, 2026, 2);
    const satir2 = subat.satirlar.find((s) => s.personelId === ikinci.personelId)!;
    expect(Number(satir2.devirMatrah)).toBeGreaterThan(0);
    expect(satir2.devirKaynagi).toContain("önceki giriş");

    // Kayıt silinince kişi durumu güncellenir
    sil(vt, "personel", ikinci.personelId);
    personelSilSonrasi(vt, ilk.kisiId);
    expect(kisiGetir(vt, ilk.kisiId)!.durum).toBe("PASİF");
  });

  it("aynı ayda çıkıp yeniden girişte iki ayrı personel satırı da bordroda kümülatif devir taşır", () => {
    const k1 = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC2, ad: "Zeynep", soyad: "Arslan" },
      personel: { sube_id: sube1, ise_giris: "2026-04-02", ucret_kurus: 4000000 },
    });
    cikisKaydet(vt, k1.personelId, { cikisTarihi: "2026-04-12", cikisKodu: "05" });
    const k2 = personelIseGiris(vt, {
      firmaId: firma1,
      kisiId: k1.kisiId,
      kisi: { tc_kimlik_no: TC2, ad: "Zeynep", soyad: "Arslan" },
      personel: { sube_id: sube1, ise_giris: "2026-04-15", ucret_kurus: 4000000 },
    });

    const nisan = bordroGetir(vt, firma1, 2026, 4);
    expect(nisan.satirlar).toHaveLength(2);
    const s1 = nisan.satirlar.find((s) => s.personelId === k1.personelId)!;
    const s2 = nisan.satirlar.find((s) => s.personelId === k2.personelId)!;
    expect(Number(s1.devirMatrah)).toBe(0);
    expect(Number(s2.devirMatrah)).toBeGreaterThan(0);
    expect(s2.devirKaynagi).toBe("aynı ayın önceki dönemi");
  });

  it("kara liste uyarısı ve onay akışı", () => {
    const kisiId = kisiKaydet(vt, {
      tc_kimlik_no: TC1, ad: "Veli", soyad: "Yılmaz", durum: "KARA_LİSTE", kara_liste_nedeni: "Disiplin feshi",
    });
    expect(kisiGetir(vt, kisiId)!.durum).toBe("KARA_LİSTE");

    expect(() => personelIseGiris(vt, {
      firmaId: firma1,
      kisiId,
      kisi: { tc_kimlik_no: TC1, ad: "Veli", soyad: "Yılmaz" },
      personel: { sube_id: sube1, ise_giris: "2026-03-01", ucret_kurus: 3500000 },
    })).toThrow(/KARA LİSTE/);

    // Onay ile işe alınabilir; kara listede kalır veya çıkarılabilir
    const alim = personelIseGiris(vt, {
      firmaId: firma1,
      kisiId,
      kisi: { tc_kimlik_no: TC1, ad: "Veli", soyad: "Yılmaz" },
      personel: { sube_id: sube1, ise_giris: "2026-03-01", ucret_kurus: 3500000 },
      karaListeOnay: true,
    });
    expect(kisiGetir(vt, kisiId)!.durum).toBe("KARA_LİSTE");
    cikisKaydet(vt, alim.personelId, { cikisTarihi: "2026-03-15", cikisKodu: "01" });
    expect(kisiGetir(vt, kisiId)!.durum).toBe("KARA_LİSTE");
  });

  it("ortak özlük dosyası kişi kartı üzerinden tüm istihdamlarda görünür", () => {
    const kisiId = kisiKaydet(vt, { tc_kimlik_no: TC1, ad: "Can", soyad: "Öztürk" });
    kisiOzlukEkle(vt, {
      kisiId, ad: "Kimlik Fotokopisi", tur: "KİMLİK", tarih: "2026-01-01",
      dosyaAdi: "kimlik.pdf", icerik: new Uint8Array([1, 2, 3]),
    });
    const p1 = personelIseGiris(vt, {
      firmaId: firma1, kisiId, kisi: { tc_kimlik_no: TC1, ad: "Can", soyad: "Öztürk" },
      personel: { sube_id: sube1, ise_giris: "2026-01-10", ucret_kurus: 3500000 },
    });
    ozlukEkle(vt, {
      personelId: p1.personelId, ad: "İş Sözleşmesi", tur: "SÖZLEŞME", tarih: "2026-01-10",
      dosyaAdi: "sozlesme.pdf", icerik: new Uint8Array([4, 5]),
    });
    cikisKaydet(vt, p1.personelId, { cikisTarihi: "2026-02-01", cikisKodu: "04" });

    const p2 = personelIseGiris(vt, {
      firmaId: firma1, kisiId, kisi: { tc_kimlik_no: TC1, ad: "Can", soyad: "Öztürk" },
      personel: { sube_id: sube1, ise_giris: "2026-03-01", ucret_kurus: 3800000 },
    });
    expect(kisiOzlukListe(vt, kisiId)).toHaveLength(2);
    expect(ozlukListe(vt, p2.personelId)).toHaveLength(2);
  });

  it("personel hareket geçmişi ve puantajdan kronolojik çalışma lokasyonu güncellemesi", () => {
    const { personelId } = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Deniz", soyad: "Ak" },
      personel: { sube_id: sube1, lokasyon_id: lokA, ise_giris: "2026-10-01", ucret_kurus: 4000000, gorev: "Satış Danışmanı" },
    });

    personelGuncelle(vt, personelId, { gorev: "Mağaza Sorumlusu", ucret_kurus: 4800000 });
    personelGecmisEkle(vt, personelId, { tarih: "2026-10-15", tur: "DİĞER", yeni_deger: "Performans notu", aciklama: "Terfi" });

    // PDKS aktarımı Aralık ayında günlük basımları yazar; 15 gün altında Norm Kadro lokasyonunu otomatik ezmez
    const sonuc = pdksUygula(vt, firma1, {
      dosya: "aralik-pdks.xlsx",
      sayfalar: [{ ad: "Sayfa1", bicim: "LISTE" }],
      sayfa: "Sayfa1",
      bicim: "LISTE",
      uyarilar: [],
      kayitlar: [
        { sicil: "100", ad: "Deniz Ak", lokasyon: "Kadıköy Mağaza", lokasyonKod: "M01", gorev: null, tarih: "2026-12-01", giris: "09:00", cikis: "18:00", kod: null },
        { sicil: "100", ad: "Deniz Ak", lokasyon: "Beşiktaş Mağaza", lokasyonKod: "M02", gorev: null, tarih: "2026-12-10", giris: "09:00", cikis: "18:00", kod: null },
      ],
    }, { "100": personelId });
    expect(sonuc.lokasyonDegisen).toBe(0);
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokA);

    // Kullanıcı onaylı kadro taşıma Beşiktaş'a günceller
    expect(pdksKadroTasi(vt, firma1, [{ personelId, lokasyonId: lokB, tarih: "2026-12-10" }])).toEqual({ tasinan: 1 });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokB);

    // Geçmiş Kasım taşıması daha yeni olan Aralık lokasyonunu geri almaz
    expect(pdksKadroTasi(vt, firma1, [{ personelId, lokasyonId: lokA, tarih: "2026-11-20" }])).toEqual({ tasinan: 1 });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", personelId)!.lokasyon_id).toBe(lokB);

    const gecmis = personelGecmisListe(vt, personelId);
    expect(gecmis.map((g) => g.tur)).toEqual(expect.arrayContaining(["GİRİŞ", "GÖREV", "ÜCRET", "DİĞER", "LOKASYON"]));
    const puantajKaydi = gecmis.find((g) => g.tur === "LOKASYON" && g.kaynak === "PUANTAJ")!;
    expect(puantajKaydi.eski_deger).toBe("Kadıköy Mağaza");
    expect(puantajKaydi.yeni_deger).toBe("Beşiktaş Mağaza");
  });
});

describe("sicil kişi kartında tek", () => {
  it("personel sicili kişiye yazılır, ikinci kart sicilsiz açılsa da aynı sicili alır", () => {
    const { personelId: p1 } = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Ayşe", soyad: "Demir" },
      personel: { sube_id: sube1, ise_giris: "2026-01-01", ucret_kurus: 3500000, sicil_no: "V002" },
    });
    const kisiId = getir<{ kisi_id: number }>(vt, "personel", p1)!.kisi_id;
    expect(kisiGetir(vt, kisiId)!.sicil_no).toBe("V002");

    const { personelId: p2 } = personelIseGiris(vt, {
      firmaId: firma2,
      kisi: { tc_kimlik_no: TC1, ad: "Ayşe", soyad: "Demir" },
      personel: { sube_id: sube2, ise_giris: "2026-03-01", ucret_kurus: 3500000 },
    });
    expect(getir<{ sicil_no: string | null }>(vt, "personel", p2)!.sicil_no).toBe("V002");
  });
});

describe("nakil", () => {
  it("eski kart kapanır, yeni şubede kart açılır; sicil ve kıdem taşınır", () => {
    const sube1b = ekle(vt, "sube", { firma_id: firma1, kod: "02", ad: "Depo", isveren_istisna_orani: "0.02" });
    const { personelId: p1 } = personelIseGiris(vt, {
      firmaId: firma1,
      kisi: { tc_kimlik_no: TC1, ad: "Ayşe", soyad: "Demir" },
      personel: { sube_id: sube1, ise_giris: "2026-01-01", ucret_kurus: 3500000, sicil_no: "V002" },
    });
    expect(() => personelNakil(vt, p1, { cikisTarihi: "2026-11-24", girisTarihi: "2026-11-25", subeId: sube1 })).toThrow(/farklı/);
    const { personelId: p2 } = personelNakil(vt, p1, { cikisTarihi: "2026-11-24", girisTarihi: "2026-11-25", subeId: sube1b, lokasyonId: lokA });
    const eski = getir<{ isten_cikis: string }>(vt, "personel", p1)!;
    const yeni = getir<{ sube_id: number; ise_giris: string; sicil_no: string; kidem_baslangic: string; ucret_kurus: number; lokasyon_id: number; isten_cikis: string | null }>(vt, "personel", p2)!;
    expect(eski.isten_cikis).toBe("2026-11-24");
    expect(yeni).toMatchObject({ sube_id: sube1b, ise_giris: "2026-11-25", sicil_no: "V002", kidem_baslangic: "2026-01-01", ucret_kurus: 3500000, lokasyon_id: lokA, isten_cikis: null });
  });
});

describe("norm kadro özeti (dönemli)", () => {
  it("kart lokasyonuna düşer, elle atama önceliklidir, sayılmayan ayrılır", () => {
    const a = ekle(vt, "personel", { firma_id: firma1, sube_id: sube1, ad: "A", soyad: "Bir", tc_kimlik_no: TC1, ise_giris: "2026-01-01", ucret_kurus: 100, lokasyon_id: lokA });
    const b = ekle(vt, "personel", { firma_id: firma1, sube_id: sube1, ad: "B", soyad: "İki", tc_kimlik_no: TC2, ise_giris: "2026-01-01", ucret_kurus: 100 });
    ekle(vt, "personel", { firma_id: firma1, sube_id: sube1, ad: "C", soyad: "Üç", tc_kimlik_no: "22222222220", ise_giris: "2026-01-01", ucret_kurus: 100, lokasyon_id: lokA, norm_kadro_disi: 1 });
    let o = normKadroOzeti(vt, 2026, 11);
    expect(o.lokasyonlar.find((l) => l.id === lokA)!.fiili).toBe(1);
    expect(o.kadrosuz.map((k) => k.personelId)).toEqual([b]);
    expect(o.sayilmayan).toHaveLength(1);
    expect(normKadroAta(vt, 2026, 11, [b, a], lokB)).toBe(2);
    o = normKadroOzeti(vt, 2026, 11);
    expect(o.lokasyonlar.find((l) => l.id === lokB)!.fiili).toBe(2);
    expect(o.kadrosuz).toHaveLength(0);
    // başka ay etkilenmez; elle atama kaldırılınca kart/boş duruma döner
    expect(normKadroOzeti(vt, 2026, 12).kadrosuz.map((k) => k.personelId)).toEqual([b]);
    normKadroAta(vt, 2026, 11, [b], null);
    expect(normKadroOzeti(vt, 2026, 11).kadrosuz.map((k) => k.personelId)).toEqual([b]);
  });
});

describe("bekleyen kadro önerileri", () => {
  it("puantajda farklı lokasyonda 15+ gün çalışan öner, onay rotasyon yazar, ret bir daha sormaz", () => {
    const a = ekle(vt, "personel", { firma_id: firma1, sube_id: sube1, ad: "A", soyad: "Bir", tc_kimlik_no: TC1, ise_giris: "2026-01-01", ucret_kurus: 100, lokasyon_id: lokA });
    const b = ekle(vt, "personel", { firma_id: firma1, sube_id: sube1, ad: "B", soyad: "İki", tc_kimlik_no: TC2, ise_giris: "2026-01-01", ucret_kurus: 100, lokasyon_id: lokA });
    const ak = vt.calistir("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES (:f, 'x', 'y', 'AYLIK', 'test', '2026-11-01', '2026-11-30', 0, 0, 0)", { f: firma1 }).sonId;
    for (const [pid, sicil, lok, gun] of [[a, "1", lokB, 20], [b, "2", lokA, 20]] as const) {
      const kisi = vt.calistir("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES (:f, :s, 'x', :p)", { f: firma1, s: sicil, p: pid }).sonId;
      for (let g = 1; g <= gun; g++) {
        vt.calistir("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, lokasyon_id, aktarim_id) VALUES (:k, :t, '09:00', '18:00', :l, :a)",
          { k: kisi, t: `2026-11-${String(g).padStart(2, "0")}`, l: lok, a: ak });
      }
    }
    const o = bekleyenKadroOnerileri(vt);
    expect(o.map((x) => x.personelId)).toEqual([a]);
    expect(o[0]!.onerilenLokasyonId).toBe(lokB);
    expect(kadroOneriKararVer(vt, [{ personelId: a, donem: "2026-11", karar: "ONAY" }])).toEqual({ onaylanan: 1, reddedilen: 0 });
    expect(getir<{ lokasyon_id: number }>(vt, "personel", a)!.lokasyon_id).toBe(lokB);
    expect(bekleyenKadroOnerileri(vt)).toHaveLength(0);
  });
});

