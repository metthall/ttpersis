import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bankaListesi, bordroGetir, donemKilitle, ekle, guncelle, ibanGecerli,
  lokasyonGrupKaydet, lokasyonGrupUyeleriKaydet, lokasyonTipKaydet,
  maliyetRaporu, muhasebeFisi, personelListesi,
  puantajKaydet, ucretGecmisi, avansDokumu, izinDokumu, type PuantajGirdi,
} from "../src/index.js";

/** Testlerde gerçek sicil numarası = kayıt numarası (ekranlar dahili id'yi sicil diye göstermez). */
const ekleSicilli = (vt: Veritabani, d: Record<string, string | number | null>) => { const id = ekle(vt, "personel", d); guncelle(vt, "personel", id, { sicil_no: String(id) }); return id; };


let klasor: string;
let vt: Veritabani;
let firma: number;
let s1: number;
let s2: number;
let l1: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-rapor-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme" });
  s1 = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez" });
  s2 = ekle(vt, "sube", { firma_id: firma, kod: "02", ad: "Depo" });
  l1 = ekle(vt, "lokasyon", { firma_id: firma, kod: "L1", ad: "Şantiye" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const IBAN_GECERLI = "TR330006100519786457841326";
let tc = 20000000000;
const personel = (a: Record<string, string | number | null> = {}) =>
  ekleSicilli(vt, { firma_id: firma, sube_id: s1, ad: "Ali", soyad: "Veli", ise_giris: "2025-01-01", ucret_kurus: 4000000,
    tc_kimlik_no: String(tc++), ...a });
const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });

describe("raporlar (Faz 9)", () => {
  it("maliyet: ay / şube / lokasyon / personel toplamları aynı; lokasyon kilitli ayda o ayki değer", () => {
    const a = personel({ lokasyon_id: l1, iban: IBAN_GECERLI });
    const b = personel({ sube_id: s2, soyad: "Kaya" });
    for (const ay of [1, 2]) puantajKaydet(vt, firma, 2026, ay, [{ personelId: a, puantaj: puantaj() }, { personelId: b, puantaj: puantaj() }]);
    donemKilitle(vt, firma, 2026, 1);
    guncelle(vt, "personel", a, { lokasyon_id: null });
    expect(bordroGetir(vt, firma, 2026, 1).satirlar.find((x) => x.personelId === a)!.lokasyonId).toBe(l1);
    expect(bordroGetir(vt, firma, 2026, 2).satirlar.find((x) => x.personelId === a)!.lokasyonId).toBeNull();

    const r = (g: "AY" | "SUBE" | "LOKASYON" | "PERSONEL") => maliyetRaporu(vt, firma, "2026-01", "2026-03", g);
    const ay = r("AY");
    expect(ay.satirlar.map((s) => s.grup)).toEqual(["2026-01", "2026-02"]);
    expect(ay.uyarilar.some((u) => u.includes("kilitli değil"))).toBe(true);
    for (const g of ["SUBE", "LOKASYON", "PERSONEL"] as const) expect(r(g).toplam!.maliyet).toBe(ay.toplam!.maliyet);
    const lok = r("LOKASYON");
    expect(lok.satirlar.map((s) => s.grup)).toEqual(["Şantiye", "(Lokasyon girilmemiş)"]);
    expect(lok.satirlar[0]!.gun).toBe(30);
    expect(r("PERSONEL").satirlar.every((s) => s.kisi === 2)).toBe(true);
    const t = ay.toplam!;
    expect(Number(t.maliyet)).toBeCloseTo(Number(t.brut) + Number(t.isverenSgk) - Number(t.istisna), 2);
    expect(() => maliyetRaporu(vt, firma, "2026-05", "2026-01", "AY")).toThrow(/önce/);
  });

  it("muhasebe fişi dengede; avans 196'ya", () => {
    const a = personel();
    ekle(vt, "avans", { personel_id: a, tarih: "2026-03-10", tutar_kurus: 500000, kesinti_donemi: "2026-03" });
    puantajKaydet(vt, firma, 2026, 3, [{ personelId: a, puantaj: puantaj() }]);
    const f = muhasebeFisi(vt, firma, 2026, 3);
    expect(f.toplam!.borc).toBe(f.toplam!.alacak);
    expect(f.satirlar.find((s) => s.hesap === "196")!.alacak).toBe("5000.00");
    expect(f.uyarilar.some((u) => u.includes("dengede değil"))).toBe(false);
    const av = avansDokumu(vt, firma, "2026-03-01", "2026-03-31");
    expect(av.toplam!.tutar).toBe("5000.00");
  });

  it("banka listesi: IBAN kontrolü, toplam = net", () => {
    personel({ iban: IBAN_GECERLI });
    personel({ iban: "TR330006100519786457841327" });
    personel({ iban: null });
    const d = bordroGetir(vt, firma, 2026, 4);
    const b = bankaListesi(vt, firma, 2026, 4);
    expect(b.satirlar).toHaveLength(3);
    expect(b.satirlar.map((s) => s.durum).sort()).toEqual(["", "IBAN hatalı", "IBAN yok"]);
    const net = d.satirlar.reduce((t, x) => t + Number(x.sonuc!.netOdenecek), 0);
    expect(Number(b.toplam!.tutar)).toBeCloseTo(net, 2);
    expect(ibanGecerli(IBAN_GECERLI)).toBe(true);
    expect(ibanGecerli("TR00")).toBe(false);
  });

  it("personel listesi tarih filtresi, ücret geçmişi, izin dökümü", () => {
    const a = personel({ lokasyon_id: l1 });
    personel({ ise_giris: "2026-06-01" });
    guncelle(vt, "personel", a, { ucret_kurus: 4400000 });
    guncelle(vt, "personel", a, { gorev: "Usta" });
    expect(personelListesi(vt, firma, "2026-03-01").satirlar).toHaveLength(1);
    expect(personelListesi(vt, firma, null).satirlar).toHaveLength(2);
    expect(personelListesi(vt, firma, null).satirlar.find((s) => Number(s.sicil) === a)!.lokasyon).toBe("Şantiye");
    const u = ucretGecmisi(vt, firma, null, null).satirlar.filter((s) => Number(s.sicil) === a);
    expect(u.map((s) => [s.islem, s.eski, s.yeni, s.oran])).toEqual([["İlk kayıt", null, "40000.00", null], ["Değişiklik", "40000.00", "44000.00", "10.00"]]);
    ekle(vt, "izin", { personel_id: a, tur: "YILLIK", baslangic: "2026-02-27", bitis: "2026-03-03", gun: 3 });
    expect(izinDokumu(vt, firma, "2026-03-01", "2026-03-31").satirlar).toHaveLength(1);
    expect(izinDokumu(vt, firma, "2026-04-01", "2026-04-30").satirlar).toHaveLength(0);
  });

  it("ortak lokasyon adı firmalar arası çözülür; lokasyon grupları kırılım ve süzgeç olarak çalışır", () => {
    const f2 = ekle(vt, "firma", { kod: "BETA", unvan: "Örnek Firma B A.Ş." });
    const sB = ekle(vt, "sube", { firma_id: f2, kod: "01", ad: "Merkez" });
    const l2 = ekle(vt, "lokasyon", { firma_id: f2, kod: "L2", ad: "Mağaza" });
    const a = personel({ lokasyon_id: l1 });
    const b = personel({ firma_id: f2, sube_id: sB, lokasyon_id: l1, soyad: "Ortak" });
    const c = personel({ firma_id: f2, sube_id: sB, lokasyon_id: l2, soyad: "AltGrup" });
    const d = personel({ lokasyon_id: null, soyad: "Lokasyonsuz" });

    puantajKaydet(vt, firma, 2026, 5, [{ personelId: a, puantaj: puantaj() }, { personelId: d, puantaj: puantaj() }]);
    puantajKaydet(vt, f2, 2026, 5, [{ personelId: b, puantaj: puantaj() }, { personelId: c, puantaj: puantaj() }]);
    donemKilitle(vt, firma, 2026, 5);
    donemKilitle(vt, f2, 2026, 5);

    const lok = maliyetRaporu(vt, null, "2026-05", "2026-05", "LOKASYON");
    expect(lok.satirlar.filter((s) => s.firma === "BETA").map((s) => s.grup)).toEqual(["Mağaza", "Şantiye"]);
    expect(lok.satirlar.some((s) => String(s.grup).startsWith("Lokasyon "))).toBe(false);

    const ay = maliyetRaporu(vt, null, "2026-05", "2026-05", "AY");
    const bolTip = vt.tek<{ id: number }>("SELECT id FROM lokasyon_tipi WHERE kod = 'BOLGESEL'")!.id;
    const ustGrup = lokasyonGrupKaydet(vt, { tip_id: bolTip, kod: "ISTAV", ad: "İstanbul Avrupa" });
    const altGrup = lokasyonGrupKaydet(vt, { tip_id: bolTip, ust_id: ustGrup, kod: "ALT", ad: "Alt Bölge" });
    lokasyonGrupUyeleriKaydet(vt, ustGrup, [l1]);
    lokasyonGrupUyeleriKaydet(vt, altGrup, [l2]);

    const grupRapor = maliyetRaporu(vt, null, "2026-05", "2026-05", "LOKASYON_GRUP", { lokasyonTipId: bolTip });
    expect(grupRapor.satirlar.map((s) => s.grup)).toEqual(["ALT Alt Bölge", "ISTAV İstanbul Avrupa", "(Gruba atanmamış)"]);
    expect(grupRapor.toplam!.maliyet).toBe(ay.toplam!.maliyet);

    const filtreli = maliyetRaporu(vt, null, "2026-05", "2026-05", "LOKASYON", { lokasyonGrupId: ustGrup });
    expect(filtreli.toplam!.kisi).toBe(3); // a, b (l1) + c (l2 alt grup); d dışarıda
    expect(filtreli.baslik).toContain("ISTAV İstanbul Avrupa");

    // Çoklu üyelik: l1 iki grupta da görünür, uyarı çıkar ve genel toplam tekil hesaplanır
    const cokluTip = lokasyonTipKaydet(vt, { kod: "COKLU", ad: "Çoklu Grup", gruplamali: true, coklu_uyelik: true });
    const g1 = lokasyonGrupKaydet(vt, { tip_id: cokluTip, kod: "G1", ad: "Grup 1" });
    const g2 = lokasyonGrupKaydet(vt, { tip_id: cokluTip, kod: "G2", ad: "Grup 2" });
    lokasyonGrupUyeleriKaydet(vt, g1, [l1]);
    lokasyonGrupUyeleriKaydet(vt, g2, [l1]);
    const cokluRapor = maliyetRaporu(vt, null, "2026-05", "2026-05", "LOKASYON_GRUP", { lokasyonTipId: cokluTip });
    expect(cokluRapor.satirlar.map((s) => s.grup)).toEqual(["G1 Grup 1", "G2 Grup 2", "(Gruba atanmamış)"]);
    expect(cokluRapor.uyarilar.some((u) => u.includes("Çoklu üyelikli"))).toBe(true);
    expect(cokluRapor.toplam!.maliyet).toBe(ay.toplam!.maliyet);
    expect(cokluRapor.toplam!.kisi).toBe(4);

    // Diğer temel raporlar: lokasyon grubu süzmesi (alt grup dahil) ve personelListesi lokasyon_grubu sütunu
    ekle(vt, "izin", { personel_id: a, tur: "YILLIK", baslangic: "2026-05-04", bitis: "2026-05-05", gun: 2 });
    ekle(vt, "izin", { personel_id: d, tur: "YILLIK", baslangic: "2026-05-04", bitis: "2026-05-05", gun: 2 });
    ekle(vt, "avans", { personel_id: c, tarih: "2026-05-10", tutar_kurus: 100000, kesinti_donemi: "2026-05" });
    ekle(vt, "avans", { personel_id: d, tarih: "2026-05-10", tutar_kurus: 200000, kesinti_donemi: "2026-05" });

    const pGrup = personelListesi(vt, null, null, ustGrup);
    expect(pGrup.satirlar).toHaveLength(3);
    expect(pGrup.kolonlar.some((k) => k.alan === "lokasyon_grubu")).toBe(true);
    expect(pGrup.satirlar.find((s) => Number(s.sicil) === a)!.lokasyon_grubu).toContain("ISTAV İstanbul Avrupa");

    const izGrup = izinDokumu(vt, null, "2026-05-01", "2026-05-31", ustGrup);
    expect(izGrup.satirlar).toHaveLength(1);
    expect(izGrup.baslik).toContain("ISTAV İstanbul Avrupa");

    const avGrup = avansDokumu(vt, null, "2026-05-01", "2026-05-31", ustGrup);
    expect(avGrup.satirlar).toHaveLength(1);
    expect(avGrup.toplam!.tutar).toBe("1000.00");

    const bnkGrup = bankaListesi(vt, null, 2026, 5, "TUMU", ustGrup);
    expect(bnkGrup.satirlar).toHaveLength(3);
    expect(bnkGrup.baslik).toContain("ISTAV İstanbul Avrupa");

    const fisGrup = muhasebeFisi(vt, null, 2026, 5, ustGrup);
    expect(fisGrup.satirlar.length).toBeGreaterThan(0);
    expect(fisGrup.toplam!.borc).toBe(fisGrup.toplam!.alacak);
    expect(fisGrup.baslik).toContain("ISTAV İstanbul Avrupa");
  });
});
