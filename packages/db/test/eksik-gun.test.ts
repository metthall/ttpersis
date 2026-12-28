import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Veritabani, eksikGunMutabakati, eksikGunOnayGeriAl, eksikGunOnayla, ekle, pdksUygula, type PdksKayit, type PdksVeri } from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let ali: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-eksik-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Örnek Firma A.Ş." });
  const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
  ali = ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Personel", soyad: "A", ise_giris: "2020-01-01", ucret_kurus: 5000000 });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const kayit = (tarih: string, kod: string | null): PdksKayit =>
  ({ sicil: "7", ad: "PERSONEL A", gorev: "Satış", lokasyon: "Mağaza A", tarih, giris: kod ? null : "10:00", cikis: kod ? null : "19:00", kod });
const puantaj = (...k: PdksKayit[]): PdksVeri =>
  ({ dosya: "d.xlsx", sayfalar: [{ ad: "KASIM", bicim: "AYLIK" }], sayfa: "KASIM", bicim: "AYLIK", kayitlar: k, uyarilar: [] });
const izin = (tur: string, baslangic: string, bitis: string) =>
  ekle(vt, "izin", { personel_id: ali, tur, baslangic, bitis, gun: 1 });
const satir = () => eksikGunMutabakati(vt, firma, 2026, 11).satirlar.find((s) => s.personelId === ali);

describe("eksik gün mutabakatı", () => {
  it("puantaj R/Üİ/DZ kodları ile izin kayıtlarını tür bazında karşılaştırır", () => {
    pdksUygula(vt, firma, puantaj(kayit("2026-11-02", "R"), kayit("2026-11-03", "R"), kayit("2026-11-10", "Üİ"), kayit("2026-11-11", null)), { "7": ali });
    expect(satir()).toMatchObject({ durum: "YALNIZ_PUANTAJ", puantaj: { RAPOR: 2, "ÜCRETSİZ": 1, DEVAMSIZLIK: 0 } });

    izin("RAPOR", "2026-11-02", "2026-11-03");
    expect(satir()).toMatchObject({ durum: "FARK", fark: { RAPOR: 0, "ÜCRETSİZ": -1, DEVAMSIZLIK: 0 } });

    izin("ÜCRETSİZ", "2026-11-10", "2026-11-10");
    expect(satir()).toMatchObject({ durum: "ESIT" });
  });

  it("onay yalnız eşitken verilir; sonra değişirse bayat görünür; geri alınır", () => {
    pdksUygula(vt, firma, puantaj(kayit("2026-11-02", "R")), { "7": ali });
    expect(() => eksikGunOnayla(vt, firma, ali, 2026, 11, true, null)).toThrow(/eşit değil/);
    izin("RAPOR", "2026-11-02", "2026-11-02");
    eksikGunOnayla(vt, firma, ali, 2026, 11, true, "rapor belgesi geldi");
    expect(satir()).toMatchObject({ durum: "ONAYLI", belgeIslendi: true, onay: { not: "rapor belgesi geldi" } });

    izin("DEVAMSIZLIK", "2026-11-20", "2026-11-20");
    expect(satir()).toMatchObject({ durum: "ONAY_BAYAT" });

    eksikGunOnayGeriAl(vt, ali, 2026, 11);
    expect(satir()).toMatchObject({ durum: "FARK", fark: { RAPOR: 0, DEVAMSIZLIK: 1 } });
    expect(vt.tek<{ n: number }>("SELECT count(*) AS n FROM denetim_izi WHERE tablo = 'eksik_gun_onay'")!.n).toBe(2);
  });

  it("çakışan izin günleri tek sayılır; ay dışına taşan kısım kırpılır", () => {
    izin("RAPOR", "2026-10-28", "2026-11-03");
    izin("ÜCRETSİZ", "2026-11-02", "2026-11-04");
    expect(satir()!.izin).toEqual({ RAPOR: 3, "ÜCRETSİZ": 1, DEVAMSIZLIK: 0 });
  });
});
