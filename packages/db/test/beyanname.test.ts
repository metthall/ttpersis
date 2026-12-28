import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, aphbDosyalari, aphbVerisi, aphbXml, muhsgkDosyaAdiG, bildirgeKanunu, cikisKaydet, ekle, guncelle, iso88599, isyeriSiciliCoz, muhsgkVerisi, muhsgkXml, puantajKaydet,
  telefonCoz, unvanBol, type PuantajGirdi,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-beyan-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ticaret Ltd. Şti.", vergi_no: "1234567890", adres: "Deneme Cad. No:1" });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", sgk_sicil_no: "2 4772 07 07 1234567 034 24 94 000", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

let tc = 10000000000;
const personel = (alanlar: Record<string, string | number | null> = {}) =>
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2025-01-01", ucret_kurus: 3000000,
    tc_kimlik_no: String(tc++), meslek_kodu: "5223.03", ...alanlar });
const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });

describe("e-Bildirge (Faz 8)", () => {
  it("işyeri sicili 26 haneden çözülür; kanun kuralları", () => {
    expect(isyeriSiciliCoz("2 4772 07 07 1234567 034 24 94 000")).toEqual({ sicil: "247720707123456703424", kontrolNo: 94, araciNo: 0 });
    expect(isyeriSiciliCoz("123")).toBeNull();
    expect(bildirgeKanunu("EMEKLİ", "05510", "0.02")).toBe("00000");
    expect(bildirgeKanunu("NORMAL", "5510", "0.02")).toBe("05510");
    expect(bildirgeKanunu("NORMAL", "05510", "0")).toBe("00000");
    expect(bildirgeKanunu("ENGELLİ", "14857", "0.02")).toBe("14857");
  });

  it("belge türü/kanun grupları, ikramiye, giriş günü, eksik gün, çıkış; XML", () => {
    const a = personel();
    const e = personel({ grup: "EMEKLİ", ad: "Ayşe" });
    const g = personel({ ise_giris: "2026-05-11" });
    const y = personel({ grup: "YÖNETİM" });
    const c = personel({ ise_giris: "2020-01-01" });
    ekle(vt, "izin", { personel_id: a, tur: "RAPOR", baslangic: "2026-05-04", bitis: "2026-05-05", gun: 2 });
    cikisKaydet(vt, c, { cikisTarihi: "2026-05-20", cikisKodu: "04" });
    puantajKaydet(vt, firma, 2026, 5, [
      { personelId: a, puantaj: puantaj({ primGunuElle: false, odemeler: { "İKRAMİYE": 500000 } }) },
      { personelId: e, puantaj: puantaj() }, { personelId: g, puantaj: puantaj({ primGunu: 21 }) }, { personelId: y, puantaj: puantaj() },
    ]);
    const v = aphbVerisi(vt, firma, 2026, 5);
    const s = v.subeler[0]!;
    expect(s.bildirgeler.map((b) => `${b.belgeTuru}/${b.kanun}/${b.sigortalilar.length}`)).toEqual(["1/05510/3", "2/00000/1"]);
    const [sa, , sc] = s.bildirgeler[0]!.sigortalilar.sort((x, z) => x.personelId - z.personelId) as [any, any, any];
    expect(sa.gun).toBe(29); // 31 günlük ay: min(30, 31 − 2)
    expect(sa.eksikGunSayisi).toBe(1); // prim günü + eksik = 30
    expect(sa.eksikGunNedeni).toBe("01");
    expect(Number(sa.primIkramiye)).toBeGreaterThan(0);
    const gx = s.bildirgeler[0]!.sigortalilar.find((x) => x.personelId === g)!;
    expect(gx.girisGun).toBe("1105");
    expect(gx.eksikGunSayisi).toBe(0);
    expect(sc.cikisGun).toBe("2005");
    expect(sc.istenCikisNedeni).toBe("04");
    expect(sc.gun).toBe(20);
    const xml = aphbXml(v, sube);
    expect(xml).toContain('ISYERISICIL="247720707123456703424" KONTROLNO="94" ISYERIARACINO="0"');
    expect(xml).toContain('<BORDRO TAHAKKUKNEDEN="A" BELGEMAHIYET="A" DONEMAY="5" DONEMYIL="2026"/>');
    expect(xml).toContain('<BILDIRGELER BELGETURU="2" KANUN="00000">');
    expect(xml).toContain('AD="AYŞE"');
    expect(xml).toContain('EKSIKGUNNEDENI="1" EKSIKGUNSAYISI="1"');
    expect(xml).toContain('CIKISGUN="2005" ISTENCIKISNEDENI="4"');
    expect(xml.match(/<SIGORTALI /g)).toHaveLength(4);
  });

  it("çıkış kodu 41–50 kaldırılan 29'a çevrilmez: iki XML'de de kendisi gider; geçersiz kod uyarı verir", () => {
    guncelle(vt, "firma", firma, { vergi_dairesi_kodu: "034250", telefon: "0 (212) 555 12 34", eposta: "a@b.com" });
    const kodlar = ["41", "42", "43", "44", "45", "46", "47", "48", "49", "50"];
    for (const kod of kodlar) cikisKaydet(vt, personel({ ise_giris: "2025-01-01" }), { cikisTarihi: "2026-05-20", cikisKodu: kod });
    const eski = personel({ ise_giris: "2025-01-01", isten_cikis: "2026-05-20", cikis_nedeni: "29" });
    const v = aphbVerisi(vt, firma, 2026, 5);
    const aphb = aphbXml(v, sube), { xml } = muhsgkXml(vt, firma, 2026, 5);
    for (const kod of kodlar) {
      expect(aphb).toContain(`ISTENCIKISNEDENI="${kod}"`);
      expect(xml).toContain(`<istenCikisNedeni>${kod}</istenCikisNedeni>`);
    }
    const uyarilar = [...v.uyarilar, ...v.subeler.flatMap((s) => s.uyarilar)].join(" | ");
    expect(uyarilar).not.toContain("çıkış kodu 48"); // geçerli kod uyarı değildir
    expect(uyarilar).toContain(`Sicil ${eski}: çıkış kodu 29 SGK'nın geçerli kod listesinde yok`);
  });

  it("MuhSGK özeti ve mutabakat; eksik bilgide uyarı", () => {
    const a = personel({ ucret_tipi: "ASGARİ" });
    const b = personel({ meslek_kodu: null });
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: a, puantaj: puantaj() }, { personelId: b, puantaj: puantaj({ primGunu: 25 }) }]);
    const m = muhsgkVerisi(vt, firma, 2026, 5);
    expect(m.calisanlar).toEqual({ toplam: 2, asgariUcretli: 1, diger: 1, sgkKapsamDisi: 0 });
    expect(m.mutabakat.every((x) => Number(x.fark) === 0)).toBe(true);
    expect(m.sgk[0]!.gun).toBe(55);
    expect(Number(m.damga.toplam)).toBeCloseTo(Number(m.damga.ucretDamgasi), 2);
    const u = m.uyarilar.join(" | ");
    expect(u).toContain("kilitli değil");
    expect(u).toContain("meslek kodu yok");
    expect(u).toContain("eksik gün var ama nedeni yok");
  });
});

describe("uyarı gruplama", () => {
  it("aynı uyarı kişi sayısıyla tek satır olur", async () => {
    const { uyariGrupla } = await import("../src/beyanname.js");
    expect(uyariGrupla(["Sicil 1: meslek kodu yok.", "Sicil 2: meslek kodu yok.", "Genel", "Sicil 3: TC kimlik no yok."]))
      .toEqual(["Genel", "Meslek kodu yok. — 2 kişi (sicil 1, 2)", "Sicil 3: TC kimlik no yok."]);
  });

  it("MuhSGK GİB XML'i: firma bilgisi zorunlu; matrah, çalışan, kişi satırları; ISO-8859-9", () => {
    const a = personel({ ucret_tipi: "ASGARİ", ad: "Şükrü" });
    const b = personel({ ise_giris: "2026-05-11" });
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: a, puantaj: puantaj() }, { personelId: b, puantaj: puantaj({ primGunu: 21 }) }]);
    expect(() => muhsgkXml(vt, firma, 2026, 5)).toThrow(/vergi dairesi kodu/);
    expect(muhsgkVerisi(vt, firma, 2026, 5).uyarilar.some((u) => u.startsWith("MuhSGK XML için"))).toBe(true);
    guncelle(vt, "firma", firma, { vergi_dairesi_kodu: "034250", telefon: "0 (212) 555 12 34", eposta: "a@b.com" });
    const { xml } = muhsgkXml(vt, firma, 2026, 5);
    const m = muhsgkVerisi(vt, firma, 2026, 5);
    expect(xml).toContain('<beyanname kodVer="MUHSGK_22"');
    expect(xml).toContain("<vdKodu>034250</vdKodu>");
    expect(xml).toContain("<tip>aylik</tip>");
    expect(xml).toContain("<alanKodu>212</alanKodu>");
    expect(xml).toContain("<telNo>5551234</telNo>");
    expect(xml).toContain("<turKodu>011</turKodu>");
    expect(xml).toContain("<turKodu>012</turKodu>");
    expect(xml).toContain(`<toplamKesintiTutari>${m.ucret.odenecekGv}</toplamKesintiTutari>`);
    expect(xml).toContain(`<tevkifatDamgaVergisi>${m.damga.toplam}</tevkifatDamgaVergisi>`);
    expect(xml).toContain("<calisanBilgisi>000</calisanBilgisi>");
    expect(xml.match(/<sgkCalisanBilgisi>/g)).toHaveLength(2);
    expect(xml).toContain("<isyeriYeniSubeKod>7</isyeriYeniSubeKod>");
    expect(xml).toContain("<isyeriSiraNo>1234567</isyeriSiraNo>");
    expect(xml).toContain("<isyeriIlKod>034</isyeriIlKod>");
    expect(xml).toContain("<isyeriAraciSiraNo>000</isyeriAraciSiraNo>");
    expect(xml).toContain("<iseGirisGun>11</iseGirisGun>");
    expect(xml).toContain("<ad>ŞÜKRÜ</ad>");
    const bayt = iso88599(xml);
    expect(bayt.length).toBe([...xml].length);
    expect(bayt.includes(0xde)).toBe(true); // Ş
  });

  it("telefon, unvan bölme", () => {
    expect(telefonCoz("+90 532 111 22 33")).toEqual({ alan: "532", no: "1112233" });
    expect(telefonCoz("555 12 34")).toBeNull();
    expect(unvanBol("Kısa Ltd")).toEqual(["KISA LTD", null]);
    const [s, a] = unvanBol("Çok Uzun Unvanlı Örnek Gıda Sanayi ve Ticaret Limited Şirketi");
    expect(s.length).toBeLessThanOrEqual(30);
    expect(a!.length).toBeLessThanOrEqual(30);
    expect(`${s} ${a}`.startsWith("ÇOK UZUN UNVANLI ÖRNEK GIDA")).toBe(true);
  });
});

describe("Resmi çıktılar: Tüm firmalar (firma ve işyeri başına ayrı dosya)", () => {
  it("iki firmanın dosyaları ayrı üretilir, birinin verisi ötekine karışmaz ve içerik tek firma seçiliykenkiyle aynıdır", () => {
    const firmaB = ekle(vt, "firma", { kod: "BETA", unvan: "Beta Gıda A.Ş.", vergi_no: "9876543210", adres: "Örnek Sok. No:2", vergi_dairesi_kodu: "034255", telefon: "0212 555 12 34" });
    const subeB1 = ekle(vt, "sube", { firma_id: firmaB, kod: "01", ad: "Merkez", sgk_sicil_no: "2 4772 07 07 7654321 034 24 94 000", isveren_istisna_orani: "0.02" });
    const subeB2 = ekle(vt, "sube", { firma_id: firmaB, kod: "02", ad: "Depo", sgk_sicil_no: "2 4772 07 07 7654322 034 24 94 000", isveren_istisna_orani: "0.02" });
    guncelle(vt, "firma", firma, { vergi_dairesi_kodu: "034001", telefon: "0212 555 00 11" });
    const a = personel({ ad: "Aylin" });
    const b1 = ekle(vt, "personel", { firma_id: firmaB, sube_id: subeB1, ad: "Berk", soyad: "Kaya", ise_giris: "2025-01-01", ucret_kurus: 3000000, tc_kimlik_no: "20000000001", meslek_kodu: "5223.03" });
    const b2 = ekle(vt, "personel", { firma_id: firmaB, sube_id: subeB2, ad: "Banu", soyad: "Kaya", ise_giris: "2025-01-01", ucret_kurus: 3000000, tc_kimlik_no: "20000000002", meslek_kodu: "5223.03" });
    puantajKaydet(vt, firma, 2026, 5, [{ personelId: a, puantaj: puantaj() }]);
    puantajKaydet(vt, firmaB, 2026, 5, [{ personelId: b1, puantaj: puantaj() }, { personelId: b2, puantaj: puantaj() }]);
    const tcA = vt.tek<{ t: string }>("SELECT tc_kimlik_no t FROM personel WHERE id = :i", { i: a })!.t;

    // "Tüm firmalar": her firma kendi verisiyle
    const hepsi = [firma, firmaB].flatMap((f) => {
      const kod = f === firma ? "ACME" : "BETA";
      return [...aphbDosyalari(kod, aphbVerisi(vt, f, 2026, 5)), { ad: muhsgkDosyaAdiG(kod, 2026, 5), icerik: muhsgkXml(vt, f, 2026, 5).xml }];
    });
    expect(hepsi.map((d) => d.ad)).toEqual([
      "ACME_2026_05_sube01_eBildirge.xml", "ACME_2026_05_MUHSGK.xml",
      "BETA_2026_05_sube01_eBildirge.xml", "BETA_2026_05_sube02_eBildirge.xml", "BETA_2026_05_MUHSGK.xml",
    ]);
    // Firma A'nın hiçbir dosyasında B'nin kişisi/işyeri yok ve tersi
    for (const d of hepsi.filter((x) => x.ad.startsWith("ACME"))) { expect(d.icerik).not.toContain("20000000001"); expect(d.icerik).not.toContain("7654321"); }
    for (const d of hepsi.filter((x) => x.ad.startsWith("BETA"))) { expect(d.icerik).not.toContain(tcA); expect(d.icerik).not.toContain("1234567"); }
    // Tek firma seçiliyken üretilenle birebir aynı içerik
    const tekB = [...aphbDosyalari("BETA", aphbVerisi(vt, firmaB, 2026, 5)), { ad: muhsgkDosyaAdiG("BETA", 2026, 5), icerik: muhsgkXml(vt, firmaB, 2026, 5).xml }];
    expect(hepsi.filter((x) => x.ad.startsWith("BETA")).map((d) => d.icerik)).toEqual(tekB.map((d) => d.icerik));
    // Tek işyeri seçimi de aynı metni verir
    expect(aphbDosyalari("BETA", aphbVerisi(vt, firmaB, 2026, 5), [subeB2])[0]!.icerik).toBe(tekB[1]!.icerik);
  });
});
