import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, aktarimKarsilastir, aktarimUygula, bordroGetir, ekle, getir, guncelle, puantajKaydet,
  zirvePuantajAktar, zirveSablonKaydet, zirveSablonListe, zirveSablonSil,
  type AktarimPersonel, type ZirveOnizleme,
} from "../src/index.js";
import { zirveOtomatikEslestir, zirveZorunluEksikler } from "../src/zirve-alanlar.js";

let klasor: string;
let vt: Veritabani;
let firma: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-aktarim-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  ekle(vt, "sube", { firma_id: firma, kod: "1", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const kisi = (p: Partial<AktarimPersonel> = {}): AktarimPersonel => ({
  tc_kimlik_no: "10000000146", ad: "Ayşe", soyad: "Deneme", cinsiyet: "K", dogum_tarihi: null, dogum_yeri: null,
  ise_giris: "2024-03-01", isten_cikis: null, cikis_nedeni: null, kidem_baslangic: null, grup: "NORMAL",
  ucret_kurus: 2807600, ucret_tipi: "DİĞER", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "05510",
  engelli_derece: null, sube_kod: "1", departman: "DEPO", gorev: null, ogrenim: null, telefon: null, adres: null,
  son_donem: "2026-10", aktarim_devir_kurus: 46877779, aktarim_au_devir_kurus: 28075500, devir_kaynagi: "2026-10", uyarilar: [],
  ...p,
});
const onizleme = (personeller: AktarimPersonel[]): ZirveOnizleme => ({
  dosya: "z.xlsx", donemler: ["2026-10"], sonDonem: "2026-10", baslangic: "2026-11", satirSayisi: personeller.length,
  subeler: [{ kod: "1", personelSayisi: 1, isveren_istisna_orani: "0.02" }, { kod: "7", personelSayisi: 1, isveren_istisna_orani: "0.05" }],
  personeller, uyarilar: [],
});

describe("Zirve aktarımı", () => {
  it("yeni personel + eksik şube eklenir, devir bordroda kullanılır (Vaka 1)", () => {
    const o = onizleme([kisi(), kisi({ tc_kimlik_no: "20000000000", sube_kod: "7", aktarim_devir_kurus: 0, aktarim_au_devir_kurus: 0 })]);
    const k = aktarimKarsilastir(vt, firma, o);
    expect(k.personeller.map((p) => p.durum)).toEqual(["YENİ", "YENİ"]);
    expect(k.subeler.map((s) => s.subeId === null)).toEqual([false, true]);
    expect(aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller))
      .toEqual({ eklenen: 2, guncellenen: 0, degismeyen: 0, subeEklenen: 1, donemEklenen: 0 });
    const yeniSube = vt.tek<{ ad: string; isveren_istisna_orani: string }>("SELECT ad, isveren_istisna_orani FROM sube WHERE kod = '7'");
    expect(yeniSube).toEqual({ ad: "Şube 7", isveren_istisna_orani: "0.05" });

    const id = vt.tek<{ id: number }>("SELECT id FROM personel WHERE tc_kimlik_no = '10000000146'")!.id;
    const [s] = puantajKaydet(vt, firma, 2026, 11, [{ personelId: id, puantaj: {
      primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: { "KASA TAZMİNATI": 350000 }, kesintiler: {} } }]);
    expect(s!.devirKaynagi).toBe("Zirve aktarımı (2026-11)");
    expect(s!.sonuc!.netOdenecek).toBe("31575.99");
    // Aralık: Kasım satırından devam eder
    const aralik = bordroGetir(vt, firma, 2026, 12).satirlar.find((x) => x.personelId === id)!;
    expect(aralik.devirKaynagi).toBe("11. ay bordrosu (kilitsiz)");
  });

  it("aynı dosya ikinci kez: değişiklik yok; değişen ücret güncellenir, elle düzeltilen ad korunur", () => {
    const o = onizleme([kisi()]);
    aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller);
    expect(aktarimKarsilastir(vt, firma, o).personeller[0]!.durum).toBe("AYNI");
    const id = vt.tek<{ id: number }>("SELECT id FROM personel")!.id;
    guncelle(vt, "personel", id, { ad: "Ayşe Nur", departman: "MERKEZ" });
    const o2 = onizleme([kisi({ ucret_kurus: 3000000 })]);
    const k = aktarimKarsilastir(vt, firma, o2).personeller[0]!;
    expect([k.durum, k.farklar]).toEqual(["GÜNCELLE", ["ücret"]]);
    expect(aktarimUygula(vt, firma, o2.baslangic, o2.subeler, o2.personeller).guncellenen).toBe(1);
    const p = getir<Record<string, unknown>>(vt, "personel", id)!;
    expect([p.ad, p.departman, p.ucret_kurus]).toEqual(["Ayşe Nur", "MERKEZ", 3000000]);
  });

  it("BES: Zirve bayrağı yazılır; oran yoksa karttaki tutar ayarı korunur", () => {
    const o = onizleme([kisi({ bes_uygula: true, bes_sekli: "ORAN", bes_orani: "10" })]);
    aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller);
    const id = vt.tek<{ id: number }>("SELECT id FROM personel")!.id;
    let p = getir<Record<string, unknown>>(vt, "personel", id)!;
    expect([p.bes_uygula, p.bes_sekli, p.bes_orani]).toEqual([1, "ORAN", "10"]);
    guncelle(vt, "personel", id, { bes_sekli: "TUTAR", bes_orani: null, bes_tutar_kurus: 500000 });
    const o2 = onizleme([kisi({ bes_uygula: false, bes_sekli: null, bes_orani: null })]);
    expect(aktarimKarsilastir(vt, firma, o2).personeller[0]!.farklar).toEqual(["BES"]);
    aktarimUygula(vt, firma, o2.baslangic, o2.subeler, o2.personeller);
    p = getir<Record<string, unknown>>(vt, "personel", id)!;
    expect([p.bes_uygula, p.bes_sekli, p.bes_tutar_kurus]).toEqual([0, "TUTAR", 500000]);
  });

  it("aktarım ayından önceki satırlar devirde yok sayılır; sonraki ayda aktarım devri eksik uyarısı", () => {
    const o = onizleme([kisi()]);
    aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller);
    const id = vt.tek<{ id: number }>("SELECT id FROM personel")!.id;
    puantajKaydet(vt, firma, 2026, 10, [{ personelId: id, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} } }]);
    expect(bordroGetir(vt, firma, 2026, 11).satirlar[0]!.devirKaynagi).toBe("Zirve aktarımı (2026-11)");
    vt.calistir("DELETE FROM bordro_satiri");
    const d = bordroGetir(vt, firma, 2026, 12);
    expect(d.satirlar[0]!.devirKaynagi).toBe("Zirve aktarımı (2026-11)");
    expect(d.uyarilar.some((u) => u.includes("önceki ay bordrosu yok"))).toBe(true);
  });

  it("geçersiz giriş reddedilir, hiçbir şey yazılmaz", () => {
    const o = onizleme([kisi(), kisi({ tc_kimlik_no: "30000000000", ise_giris: null })]);
    expect(() => aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller)).toThrow(/işe giriş/);
    expect(() => aktarimUygula(vt, firma, "2026-13", o.subeler, [])).toThrow(/başlangıç/);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM personel")!.n).toBe(0);
  });

  it("otomatik Zirve sütun önerisi ve zorunlu alan kontrolü çalışır", () => {
    const basliklar = ["Dönem", "Adı Soyadı", "Tc Kimlik No", "İşe Giriş Tar.", "Şube Kodu", "Ücret", "Lokasyon"];
    const oneri = zirveOtomatikEslestir("aktarim", basliklar);
    expect(oneri.donem).toEqual({ sutun: 0 });
    expect(oneri.ad_soyad).toEqual({ sutun: 1 });
    expect(oneri.tc_kimlik_no).toEqual({ sutun: 2 });
    expect(oneri.lokasyon).toEqual({ sutun: 6 });
    expect(zirveZorunluEksikler("aktarim", oneri)).toEqual([]);

    // Ayrı Ad + Soyad ve eksik Şube
    const alt = zirveOtomatikEslestir("aktarim", ["Ay", "TC", "Adı", "Soyadı", "İşe Giriş", "Maaş"]);
    expect(alt.ad).toEqual({ sutun: 2 });
    expect(alt.soyad).toEqual({ sutun: 3 });
    expect(zirveZorunluEksikler("aktarim", alt)).toEqual(["Şube kodu (SGK işyeri)"]);
  });

  it("çalışma lokasyonu kod/ön-ek ile eşleşir ve eşleşmeyen isteğe bağlı alan mevcut kartı ezmez", () => {
    const lokId = ekle(vt, "lokasyon", { firma_id: firma, kod: "KT15", ad: "İzmir Optimum" });
    const o1 = onizleme([kisi({ lokasyon_kod: "KT15 İzmir", eslesen_alanlar: ["donem", "tc_kimlik_no", "ad_soyad", "ise_giris", "sube_kod", "ucret", "lokasyon"] })]);
    const k1 = aktarimKarsilastir(vt, firma, o1);
    expect(k1.personeller[0]!.lokasyon_id).toBe(lokId);
    expect(k1.personeller[0]!.lokasyon_ad).toBe("KT15 İzmir Optimum");
    aktarimUygula(vt, firma, o1.baslangic, o1.subeler, o1.personeller);

    const pid = vt.tek<{ id: number }>("SELECT id FROM personel WHERE tc_kimlik_no = '10000000146'")!.id;
    expect(getir<Record<string, unknown>>(vt, "personel", pid)!.lokasyon_id).toBe(lokId);
    guncelle(vt, "personel", pid, { kanun_no: "06111" });

    // İkinci aktarımda kanun_no ve lokasyon eşleştirilmedi -> mevcut 06111 ve lokasyon korunur
    const o2 = onizleme([kisi({ kanun_no: "05510", lokasyon_kod: null, eslesen_alanlar: ["donem", "tc_kimlik_no", "ad_soyad", "ise_giris", "sube_kod", "ucret"] })]);
    const k2 = aktarimKarsilastir(vt, firma, o2);
    expect(k2.personeller[0]!.durum).toBe("AYNI");
    expect(getir<Record<string, unknown>>(vt, "personel", pid)!.kanun_no).toBe("06111");
    expect(getir<Record<string, unknown>>(vt, "personel", pid)!.lokasyon_id).toBe(lokId);

    // Olmayan lokasyon uyarısı
    const o3 = onizleme([kisi({ lokasyon_kod: "YOK99" })]);
    const k3 = aktarimKarsilastir(vt, firma, o3);
    expect(k3.personeller[0]!.uyarilar.some((u) => u.includes("YOK99"))).toBe(true);
  });

  it("kayıtlı Zirve sütun eşleştirme şablonlarını saklar, günceller ve siler", () => {
    zirveSablonKaydet(vt, {
      ad: "Zirve Standart",
      tur: "aktarim",
      baslikSatiri: 2,
      eslesme: { donem: { baslik: "Dönem" }, sube_kod: { sabit: "1" } },
    });
    expect(zirveSablonListe(vt)).toHaveLength(1);
    zirveSablonKaydet(vt, {
      ad: "Zirve Standart",
      tur: "aktarim",
      baslikSatiri: 3,
      eslesme: { donem: { baslik: "Ay" } },
    });
    const liste = zirveSablonListe(vt);
    expect(liste).toHaveLength(1);
    expect(liste[0]!.baslikSatiri).toBe(3);
    zirveSablonSil(vt, "aktarim", "Zirve Standart");
    expect(zirveSablonListe(vt)).toEqual([]);
  });

  it("zirvePuantajAktar geçmiş istihdam döneminde baz ücreti kart yerine o dönemin ücretiyle kıyaslar", () => {
    const pId = ekle(vt, "personel", {
      firma_id: firma, sube_id: vt.tek<{ id: number }>("SELECT id FROM sube WHERE firma_id = :f", { f: firma })!.id,
      tc_kimlik_no: "10000000146", ad: "Test", soyad: "Kullanıcı",
      ise_giris: "2026-10-01", grup: "EMEKLİ", ucret_kurus: 4000000, ucret_tipi: "DİĞER",
      ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "00000",
    });
    // Geçmiş istihdam dönemi farklı bir ücretle kayıtlı olsa bile o ayın Zirve ayUcreti baz alınmalı
    ekle(vt, "istihdam_gecmisi", {
      personel_id: pId, ise_giris: "2026-01-01", isten_cikis: "2026-07-31",
      ucret_kurus: 3500000, ucret_sekli: "AYLIK", grup: "EMEKLİ",
    });

    const r = zirvePuantajAktar(vt, firma, {
      donemler: ["2026-07"], alanlar: [], puantajli: true, uyarilar: [],
      satirlar: [{
        tc: "10000000146", donem: "2026-07", subeKodu: "1", iseGiris: "2026-01-01",
        grup: "EMEKLİ", ucret: 4000000, devir: 0, auDevir: 0,
        puantaj: {
          primGunu: 30, fm1Saat: "0", fm2Saat: "0",
          odemeler: { "TEŞVİK PRİMİ": { net: 4509000, brut: 0 } },
          kesintiler: {},
          ayUcreti: { kurus: 4000000, sekil: "AYLIK" },
        },
        zirve: {},
      }],
    }, ["2026-07"]);

    expect(r.aylar[0]!.aktarilan).toBe(1);
    const satir = bordroGetir(vt, firma, 2026, 7).satirlar[0]!;
    expect(satir.puantaj.ucretKurus).toBe(4000000);
    expect(satir.ucretKurus).toBe(4000000);
  });

  it("mevcut şube oranı yalnız oranTespit=true iken Zirve oranına göre güncellenir", () => {
    const sube2 = ekle(vt, "sube", { firma_id: firma, kod: "DEPO", ad: "Depo", isveren_istisna_orani: "0.02" });
    const sube3 = ekle(vt, "sube", { firma_id: firma, kod: "7", ad: "Şube 7", isveren_istisna_orani: "0.05" });
    aktarimUygula(vt, firma, "2026-01", [
      { kod: "DEPO", personelSayisi: 10, isveren_istisna_orani: "0.05", oranTespit: true },
      { kod: "7", personelSayisi: 1, isveren_istisna_orani: "0.02", oranTespit: false },
    ], []);
    expect(getir<{ isveren_istisna_orani: string }>(vt, "sube", sube2)!.isveren_istisna_orani).toBe("0.05");
    expect(getir<{ isveren_istisna_orani: string }>(vt, "sube", sube3)!.isveren_istisna_orani).toBe("0.05");
  });
});
