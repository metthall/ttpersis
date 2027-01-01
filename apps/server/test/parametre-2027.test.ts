import { describe, expect, it } from "vitest";
import { satirHesapla, type Baglam, type PersonelSatiri } from "../src/bordro/cekirdek.js";
import { bosPuantaj } from "@bordro/db/bordro-saf";

describe("2027 eksik parametre satır yalıtımı", () => {
  it("istisnası eksik satır hata verirken sonraki personeli hesaplar", () => {
    const b: Baglam = {
      firmaKod: "TEST", yil: 2027, ay: 1, subeler: new Map(), lokasyonlar: new Map(),
      odemeTanimlari: new Map([["TEST YEMEK", { ad: "TEST YEMEK", net_mi: 1, sgk_li: 1, sgk_devir_uygun: 0,
        gv_li: 1, damga_li: 1, tekrar: 0, istisna_turu: "YEMEK", sira: 0 }]]),
      kesintiTanimlari: new Map(), uyarilar: new Set(), onceki: [], kisiler: new Map(),
      izinler: new Map(), avanslar: new Map(), icra: new Map(), sgkAcilis: new Map(), cikislar: new Map(),
      firmaBesKapsam: "HARIC", firmaSigortaliSayisi: 0, firmaBesAktif: false,
    };
    const p: PersonelSatiri = {
      id: 1, firma_id: 1, kisi_id: null, sube_id: 1, lokasyon_id: null, ad: "Personel", soyad: "A",
      ise_giris: "2027-01-01", isten_cikis: null, cikis_nedeni: null, grup: "NORMAL", ucret_kurus: 4296600,
      ucret_sekli: "AYLIK", tahakkuk_sekli: "BRÜT", engelli_derece: null, ise_giris_devir_kurus: 0,
      ise_giris_au_devir_kurus: 0, asgari_istisna_uygula: 1, aktarim_donemi: null, aktarim_devir_kurus: 0,
      aktarim_au_devir_kurus: 0, bes_uygula: 0, bes_cikis_tarihi: null, bes_sekli: null, bes_orani: null,
      bes_tutar_kurus: null, kanun_no: "", evli: 0, cocuk_sayisi: 0, cocuk_0_6_sayisi: 0,
      istihdam_id: null, ay_ici_onceki: false,
    };
    const g = { ...bosPuantaj(30), istisnaGunu: 20, odemeler: { "TEST YEMEK": 100000 } };
    const hata = satirHesapla(b, p, g, false);
    expect(hata.sonuc).toBeNull();
    expect(hata.satir.hata).toContain("doğrulanmadı");
    const saglam = satirHesapla(b, { ...p, id: 2, soyad: "B" }, bosPuantaj(30), false);
    expect(saglam.satir.hata).toBeNull();
    expect(saglam.sonuc?.netOdenecek.toFixed(2)).toBe("36521.10");
  });
});
