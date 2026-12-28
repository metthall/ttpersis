import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { D } from "@bordro/motor";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, aktarimKarsilastir, aktarimUygula, bordroGetir, donemKilitle, ekle, etkinDonem, getir, istihdamGecmisi, istihdamKontrol, puantajKaydet,
  yenidenIseGiris, type BordroSatiri,
  type AktarimPersonel, type ZirveOnizleme,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-istihdam-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "1", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const personel = (giris: string, cikis: string | null = null) => ekle(vt, "personel", {
  firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Deneme", tc_kimlik_no: "10000000146", ise_giris: giris, isten_cikis: cikis,
  cikis_nedeni: cikis ? "04" : null, ucret_kurus: 3000000,
});

describe("istihdam geçmişi", () => {
  it("etkin dönem: kart önce, yoksa örtüşen geçmiş dönem", () => {
    const kart = { ise_giris: "2026-06-15", isten_cikis: null, cikis_nedeni: null };
    const g = [{ ise_giris: "2026-01-10", isten_cikis: "2026-03-20", cikis_nedeni: "04" }];
    expect(etkinDonem(kart, g, "2026-02-01", "2026-02-28")).toBe(g[0]);
    expect(etkinDonem(kart, g, "2026-06-01", "2026-06-30")).toBe(kart);
    expect(etkinDonem(kart, g, "2026-04-01", "2026-04-30")).toBeNull();
  });

  it("kontroller: kartın girişinden önce bitmeli, çakışmamalı", () => {
    const id = personel("2026-06-15");
    expect(() => istihdamKontrol(vt, { personel_id: id, ise_giris: "2026-01-01", isten_cikis: "2026-07-01" })).toThrow(/önce bitmeli/);
    expect(() => istihdamKontrol(vt, { personel_id: id, ise_giris: "2026-03-01", isten_cikis: "2026-02-01" })).toThrow(/önce olamaz/);
    ekle(vt, "istihdam_gecmisi", { personel_id: id, ise_giris: "2026-01-01", isten_cikis: "2026-02-28" });
    expect(() => istihdamKontrol(vt, { personel_id: id, ise_giris: "2026-02-15", isten_cikis: "2026-03-31" })).toThrow(/çakışıyor/);
  });

  it("yeniden giriş: dönem geçmişe taşınır; bordro her ayı kendi dönemiyle hesaplar", () => {
    const id = personel("2026-01-10", "2026-03-20");
    expect(() => yenidenIseGiris(vt, id, "2026-03-01")).toThrow(/sonra olmalı/);
    yenidenIseGiris(vt, id, "2026-06-15");
    expect(getir<{ ise_giris: string; isten_cikis: string | null }>(vt, "personel", id))
      .toMatchObject({ ise_giris: "2026-06-15", isten_cikis: null });
    expect(istihdamGecmisi(vt, id).map((g) => [g.ise_giris, g.isten_cikis, g.cikis_nedeni])).toEqual([["2026-01-10", "2026-03-20", "04"]]);
    expect(() => yenidenIseGiris(vt, id, "2026-09-01")).toThrow(/çıkış tarihi yok/);

    const satir = (ay: number) => bordroGetir(vt, firma, 2026, ay).satirlar.find((s) => s.personelId === id);
    expect(satir(1)!.puantaj.primGunu).toBe(22); // 10–31 Ocak
    expect(satir(3)).toMatchObject({ iseGiris: "2026-01-10", istenCikis: "2026-03-20", cikisNedeni: "04" });
    expect(satir(3)!.puantaj.primGunu).toBe(20);
    expect(satir(4)).toBeUndefined();
    expect(satir(6)).toMatchObject({ iseGiris: "2026-06-15", istenCikis: null });
    expect(satir(6)!.puantaj.primGunu).toBe(16);
  });

  it("çift bordro: aynı ayda çıkış + yeniden giriş iki satır, kendi şube/grup/gün/devriyle", () => {
    const sube2 = ekle(vt, "sube", { firma_id: firma, kod: "2", ad: "Depo", isveren_istisna_orani: "0.05" });
    const id = personel("2026-01-01", "2026-03-10");
    bordroGetir(vt, firma, 2026, 1).satirlar.forEach((s) => puantajKaydet(vt, firma, 2026, 1, [s]));
    puantajKaydet(vt, firma, 2026, 2, bordroGetir(vt, firma, 2026, 2).satirlar);
    // Önce Mart'ın tek satırı kaydedilir (anahtar sonra önceki döneme taşınmalı)
    puantajKaydet(vt, firma, 2026, 3, bordroGetir(vt, firma, 2026, 3).satirlar);
    yenidenIseGiris(vt, id, "2026-03-16");
    vt.calistir("UPDATE personel SET sube_id = :s, grup = 'EMEKLİ' WHERE id = :p", { s: sube2, p: id });

    const mart = bordroGetir(vt, firma, 2026, 3).satirlar.filter((s) => s.personelId === id);
    expect(mart.map((s) => [s.subeId, s.grup, s.puantaj.primGunu, s.istihdamId === null])).toEqual([
      [sube, "NORMAL", 10, false], [sube2, "EMEKLİ", 16, true],
    ]);
    const [a, b] = mart as [BordroSatiri, BordroSatiri];
    expect(a.kayitli).toBe(true); // ilk kayıt önceki döneme taşındı
    // Sonraki satırın GV devri önceki satırın devri + GV matrahı, A.Ü. devri aynı ayın başı
    expect(D(b.devirMatrah).toFixed(2)).toBe(D(a.devirMatrah).plus(String(a.sonuc!.gvMatrahi)).toFixed(2));
    expect(b.auDevirMatrah).toBe(a.auDevirMatrah);

    // İkinci satırı kaydet: iki satır iki şube döneminde
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: id, istihdamId: null, puantaj: b.puantaj }]);
    expect(vt.tek<{ n: number }>("SELECT count(*) n FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id WHERE d.ay = 3 AND b.personel_id = :p", { p: id })!.n).toBe(2);
    // Nisan devri son satırdan
    const nisan = bordroGetir(vt, firma, 2026, 4).satirlar.find((s) => s.personelId === id)!;
    expect(D(nisan.devirMatrah).toFixed(2)).toBe(D(b.devirMatrah).plus(String(b.sonuc!.gvMatrahi)).toFixed(2));
    // Kilit iki satırı da kesinleştirir
    donemKilitle(vt, firma, 2026, 1);
    donemKilitle(vt, firma, 2026, 2);
    donemKilitle(vt, firma, 2026, 3);
    expect(bordroGetir(vt, firma, 2026, 3).satirlar.filter((s) => s.personelId === id).map((s) => s.subeId)).toEqual([sube, sube2]);
  });

  it("Zirve aktarımı önceki dönemleri yazar; ikinci kez yazmaz", () => {
    const p: AktarimPersonel = {
      tc_kimlik_no: "10000000146", ad: "Ali", soyad: "Deneme", cinsiyet: "E", dogum_tarihi: null, dogum_yeri: null,
      ise_giris: "2026-06-15", isten_cikis: null, cikis_nedeni: null, kidem_baslangic: null, grup: "NORMAL", ucret_kurus: 3000000,
      ucret_tipi: "DİĞER", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET", kanun_no: "05510", engelli_derece: null, sube_kod: "1",
      departman: null, gorev: null, ogrenim: null, telefon: null, adres: null, son_donem: "2026-10", aktarim_devir_kurus: 0,
      aktarim_au_devir_kurus: 0, devir_kaynagi: null, uyarilar: [],
      onceki_donemler: [{ ise_giris: "2026-01-10", isten_cikis: "2026-03-20", cikis_nedeni: "04" }],
    };
    const o: ZirveOnizleme = { dosya: "z.xlsx", donemler: ["2026-10"], sonDonem: "2026-10", baslangic: "2026-01", satirSayisi: 1,
      subeler: [{ kod: "1", personelSayisi: 1, isveren_istisna_orani: "0.02" }], personeller: [p], uyarilar: [] };
    expect(aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller)).toMatchObject({ eklenen: 1, donemEklenen: 1 });
    expect(aktarimKarsilastir(vt, firma, o).personeller[0]!.durum).toBe("AYNI");
    expect(aktarimUygula(vt, firma, o.baslangic, o.subeler, o.personeller)).toMatchObject({ degismeyen: 1, donemEklenen: 0 });
  });
});
