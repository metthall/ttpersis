import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bordroGetir, bordroKarsilastirma, demografiRaporu, ekle, guncelle,
  kalemAnalizi, kidemIzinKarsiligi, lokasyonGrupKaydet, lokasyonGrupUyeleriKaydet, lokasyonTipKaydet,
  maliyetRaporu, mesaiDevamsizlikRaporu, personelBordroKarnesi, puantajKaydet, raporSablonKaydet,
  raporSablonSil, raporSablonlari, tesvikRaporu, turnoverRaporu, type PuantajGirdi,
} from "../src/index.js";

/** Testlerde gerçek sicil numarası = kayıt numarası (ekranlar dahili id'yi sicil diye göstermez). */
const ekleSicilli = (vt: Veritabani, d: Record<string, string | number | null>) => { const id = ekle(vt, "personel", d); guncelle(vt, "personel", id, { sicil_no: String(id) }); return id; };


let klasor: string;
let vt: Veritabani;
let f1: number;
let s1: number;
let pAli: number;
let pVeli: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-rapor-merkezi-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  f1 = ekle(vt, "firma", { kod: "F1", unvan: "Birinci A.Ş." });
  s1 = ekle(vt, "sube", { firma_id: f1, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.05" });
  pAli = ekleSicilli(vt, {
    firma_id: f1, sube_id: s1, ad: "Ali", soyad: "Kaya", cinsiyet: "E", dogum_tarihi: "1990-05-10",
    ise_giris: "2022-01-01", ucret_kurus: 4_000_000, kanun_no: "05510",
  });
  pVeli = ekleSicilli(vt, {
    firma_id: f1, sube_id: s1, ad: "Ayşe", soyad: "Demir", cinsiyet: "K", dogum_tarihi: "1995-03-15",
    ise_giris: "2026-08-01", ucret_kurus: 3_500_000, kanun_no: "06111",
  });
});

afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({
  primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p,
});

describe("Rapor Merkezi (Faz 9b)", () => {
  it("bordroKarsilastirma: yeni giriş, çıkış ve anomali tespiti", () => {
    const pCikan = ekleSicilli(vt, {
      firma_id: f1, sube_id: s1, ad: "Mehmet", soyad: "Ak",
      ise_giris: "2024-01-01", isten_cikis: "2026-10-31", ucret_kurus: 3_000_000,
    });
    const b10 = bordroGetir(vt, f1, 2026, 10);
    puantajKaydet(vt, f1, 2026, 10, b10.satirlar.map((s) => ({ personelId: s.personelId, puantaj: puantaj() })));

    // Kasım: pCikan yok (ÇIKIŞ), yeni giren pCan (YENİ GİRİŞ), pAli'ye yüksek prim (ANOMALİ)
    const pCan = ekleSicilli(vt, {
      firma_id: f1, sube_id: s1, ad: "Can", soyad: "Yılmaz",
      ise_giris: "2026-11-01", ucret_kurus: 3_000_000,
    });
    const b11 = bordroGetir(vt, f1, 2026, 11);
    puantajKaydet(vt, f1, 2026, 11, b11.satirlar.map((s) => ({
      personelId: s.personelId,
      puantaj: s.personelId === pAli
        ? puantaj({ odemeler: { "TEŞVİK PRİMİ": 2_000_000 } })
        : puantaj(),
    })));

    const k = bordroKarsilastirma(vt, f1, 2026, 10, 2026, 11);
    expect(k.satirlar.find((x) => Number(x.sicil) === pAli)!.durum).toBe("ANOMALİ");
    expect(k.satirlar.find((x) => Number(x.sicil) === pCan)!.durum).toBe("YENİ GİRİŞ");
    expect(k.satirlar.find((x) => Number(x.sicil) === pCikan)!.durum).toBe("ÇIKIŞ");
    expect(k.kpiler?.length).toBeGreaterThan(0);
    expect(k.grafikler?.length).toBeGreaterThan(0);
  });

  it("turnoverRaporu: ay, şube ve çıkış nedeni dağılımı", () => {
    guncelle(vt, "personel", pVeli, { isten_cikis: "2026-10-15", cikis_nedeni: "04" });
    const ayR = turnoverRaporu(vt, f1, "2026-08", "2026-10", "AY");
    expect(ayR.satirlar).toHaveLength(3);
    expect(ayR.toplam).toMatchObject({ giren: 1, cikan: 1 });

    const nedenR = turnoverRaporu(vt, f1, "2026-08", "2026-10", "NEDEN");
    expect(nedenR.satirlar[0]).toMatchObject({ kod: "04", adet: 1, pay: 100 });
  });

  it("kidemIzinKarsiligi: <1 yıl kıdem 0, ≥1 yıl kıdem + kalan izin karşılığı", () => {
    const r = kidemIzinKarsiligi(vt, f1, "2026-11-30");
    const ali = r.satirlar.find((s) => Number(s.sicil) === pAli)!;
    const veli = r.satirlar.find((s) => Number(s.sicil) === pVeli)!;
    expect(Number(ali.kidemBrut)).toBeGreaterThan(0);
    expect(Number(ali.izinGun)).toBeGreaterThan(0);
    expect(Number(ali.izinTutar)).toBeGreaterThan(0);
    // pVeli 2026-08-01 girişli -> 1 yıl dolmadığı için kıdem 0
    expect(Number(veli.kidemBrut)).toBe(0);
    expect(r.kpiler).toHaveLength(5);
    // ihbar: hizmeti 6 aydan kısa olan 2 hafta; karşılık toplamı ihbarsız kalır
    expect(Number(veli.ihbarBrut)).toBeGreaterThan(0);
    expect(Number(ali.toplam)).toBeCloseTo(Number(ali.kidemBrut) + Number(ali.izinTutar), 2);
    expect(Number(ali.yuk)).toBeCloseTo(Number(ali.toplam) + Number(ali.ihbarBrut), 2);
  });

  it("demografiRaporu: dağılım ve 50+ çalışan için %3 engelli kota uyarısı", () => {
    for (let i = 0; i < 49; i++) {
      ekleSicilli(vt, {
        firma_id: f1, sube_id: s1, ad: `P${i}`, soyad: "Test",
        ise_giris: "2025-01-01", ucret_kurus: 3_303_000,
      });
    }
    const d = demografiRaporu(vt, f1, "2026-11-30");
    expect(d.toplam!.kisi).toBe(51);
    expect(d.uyarilar.some((u) => u.includes("%3 engelli kotası"))).toBe(true);
    expect(d.grafikler?.length).toBe(2);
  });

  it("tesvik, kalemAnalizi, mesaiDevamsizlik (270s) ve personelBordroKarnesi", () => {
    ekle(vt, "avans", { personel_id: pAli, tarih: "2026-10-05", tutar_kurus: 150_000, kesinti_donemi: "2026-10" });
    ekle(vt, "izin", { personel_id: pVeli, tur: "RAPOR", baslangic: "2026-10-02", bitis: "2026-10-04", gun: 3 });

    for (const ay of [10, 11]) {
      const b = bordroGetir(vt, f1, 2026, ay);
      puantajKaydet(vt, f1, 2026, ay, b.satirlar.map((s) => ({
        personelId: s.personelId,
        puantaj: s.personelId === pAli
          ? puantaj({ fm1Saat: ay === 10 ? "150" : "130", odemeler: { "TEŞVİK PRİMİ": 300_000 } })
          : s.puantaj,
      })));
    }

    const tes = tesvikRaporu(vt, f1, "2026-10", "2026-11", "KANUN");
    expect(tes.satirlar.map((s) => s.grup)).toEqual(expect.arrayContaining(["05510", "06111"]));
    expect(Number(tes.toplam!.istisna)).toBeGreaterThan(0);

    const odKalem = kalemAnalizi(vt, f1, "2026-10", "2026-11", "ODEME");
    expect(odKalem.satirlar.some((s) => s.kalem === "TEŞVİK PRİMİ")).toBe(true);
    const kesKalem = kalemAnalizi(vt, f1, "2026-10", "2026-11", "KESINTI");
    expect(kesKalem.satirlar.some((s) => s.kalem === "AVANS KESİNTİSİ")).toBe(true);

    const md = mesaiDevamsizlikRaporu(vt, f1, 2026, 1, 12);
    const aliMd = md.satirlar.find((s) => Number(s.sicil) === pAli)!;
    expect(aliMd.fmSaat).toBe(280);
    expect(aliMd.sinirDurum).toBe("AŞTI (>270s)");
    expect(md.uyarilar.some((u) => u.includes("270 saat"))).toBe(true);

    const karne = personelBordroKarnesi(vt, pAli, 2026);
    expect(karne.satirlar.map((s) => s.ay)).toEqual(["2026-10", "2026-11"]);
  });

  it("çoklu firma (firmaId = null) ve özel sütun şablonları", () => {
    const f2 = ekle(vt, "firma", { kod: "F2", unvan: "İkinci Ltd." });
    const s2 = ekle(vt, "sube", { firma_id: f2, kod: "01", ad: "Şube", isveren_istisna_orani: "0.02" });
    ekleSicilli(vt, { firma_id: f2, sube_id: s2, ad: "Can", soyad: "Öz", ise_giris: "2025-01-01", ucret_kurus: 3_500_000 });

    puantajKaydet(vt, f1, 2026, 11, [{ personelId: pAli, puantaj: puantaj() }]);
    const b2 = bordroGetir(vt, f2, 2026, 11);
    puantajKaydet(vt, f2, 2026, 11, b2.satirlar.map((s) => ({ personelId: s.personelId, puantaj: puantaj() })));

    const mal = maliyetRaporu(vt, null, "2026-11", "2026-11", "SUBE");
    expect(mal.kolonlar[0]!.alan).toBe("firma");
    expect(mal.satirlar).toHaveLength(2);

    const liste = raporSablonKaydet(vt, { id: "s1", ad: "Yönetim", tur: "personel", kolonlar: ["sicil", "soyad", "ad"] });
    expect(liste).toHaveLength(1);
    expect(raporSablonlari(vt)).toHaveLength(1);
    expect(raporSablonSil(vt, "s1")).toHaveLength(0);
  });

  it("lokasyon grubu kırılımı ve süzmesi: turnover, teşvik ve demografi", () => {
    const l1 = ekle(vt, "lokasyon", { firma_id: f1, kod: "L1", ad: "Mağaza 1" });
    const l2 = ekle(vt, "lokasyon", { firma_id: f1, kod: "L2", ad: "Mağaza 2" });
    guncelle(vt, "personel", pAli, { lokasyon_id: l1 });
    guncelle(vt, "personel", pVeli, { lokasyon_id: l2, isten_cikis: "2026-11-15", cikis_nedeni: "04" });

    const b11 = bordroGetir(vt, f1, 2026, 11);
    puantajKaydet(vt, f1, 2026, 11, b11.satirlar.map((s) => ({ personelId: s.personelId, puantaj: puantaj() })));

    const bolTip = lokasyonTipKaydet(vt, { kod: "BLG_TEST", ad: "Bölge Test", gruplamali: true });
    const ust = lokasyonGrupKaydet(vt, { tip_id: bolTip, kod: "IST", ad: "İstanbul" });
    const alt = lokasyonGrupKaydet(vt, { tip_id: bolTip, ust_id: ust, kod: "AVR", ad: "Avrupa" });
    lokasyonGrupUyeleriKaydet(vt, ust, [l1]);
    lokasyonGrupUyeleriKaydet(vt, alt, [l2]);

    const tGrup = turnoverRaporu(vt, f1, "2026-10", "2026-11", "LOKASYON_GRUP", { lokasyonTipId: bolTip });
    expect(tGrup.satirlar.map((s) => s.sube)).toEqual(["AVR Avrupa", "IST İstanbul"]);
    expect(tGrup.toplam!.cikan).toBe(1);

    const tFiltre = turnoverRaporu(vt, f1, "2026-10", "2026-11", "AY", { lokasyonGrupId: alt });
    expect(tFiltre.toplam!.cikan).toBe(1);
    expect(tFiltre.toplam!.son).toBe(0);
    expect(tFiltre.baslik).toContain("AVR Avrupa");

    const tesGrup = tesvikRaporu(vt, f1, "2026-11", "2026-11", "LOKASYON_GRUP", { lokasyonTipId: bolTip });
    expect(tesGrup.satirlar.map((s) => s.grup)).toEqual(expect.arrayContaining(["AVR Avrupa", "IST İstanbul"]));
    const tesFiltre = tesvikRaporu(vt, f1, "2026-11", "2026-11", "KANUN", { lokasyonGrupId: ust });
    expect(tesFiltre.toplam!.kisiAy).toBe(2); // alt grup dahil

    const dmFiltre = demografiRaporu(vt, f1, "2026-11-10", alt);
    expect(dmFiltre.toplam!.kisi).toBe(1);
    expect(dmFiltre.baslik).toContain("AVR Avrupa");
  });
});
