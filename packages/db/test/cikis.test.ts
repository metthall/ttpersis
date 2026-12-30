import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bordroGetir, cikisGetir, cikisKaydet, cikisOnizle, cikisSil, donemKilitle, ekle, finansSenkronize, konsolideMaliyet, muhsgkVerisi, personelGuncelle, yenidenIseGiris, puantajKaydet, tazminatBordrosu, type PuantajGirdi,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-cikis-"));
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
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2023-03-15", ucret_kurus: 5000000, ...alanlar });
const puantaj = (p: Partial<PuantajGirdi> = {}): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...p });

describe("işten çıkış (Faz 7)", () => {
  it("varsayılanlar: kod 04 kıdem+ihbar, brüt son aydan, izin kalanı kayıtlardan", () => {
    const id = personel();
    puantajKaydet(vt, firma, 2026, 4, [{ personelId: id, puantaj: puantaj() }]);
    const h = cikisOnizle(vt, id, { cikisTarihi: "2026-05-10", cikisKodu: "04" });
    expect(h.girdi.kidemHak).toBe(true);
    expect(h.girdi.ihbarHak).toBe(true);
    expect(h.brutKaynagi).toContain("2026-04 bordrosu");
    expect(h.hizmet).toEqual({ yil: 3, ay: 1, gun: 26 });
    expect(h.ihbar!.gun).toBe(56);
    expect(h.kidem!.tavan).toBe("64948.77");
    // 3 yıldönümü: 14 × 3 = 42 gün hak, kullanılmadı
    expect(h.izin!.gun).toBe("42");
    expect(h.izin!.tanim).toBe("YILLIK İZİN ÜCRETİ");
    expect(h.izin!.tutar).toBe("70000.00");
    expect(cikisOnizle(vt, id, { cikisTarihi: "2026-05-10", cikisKodu: "03" }).kidem).toBeNull();
  });

  const G = { cikisTarihi: "2026-05-10", cikisKodu: "04", giydirilmisBrutKurus: 6000000, izinGun: "5" };
  const IHBAR = "İHBAR TAZMİNATI", IZIN = "YILLIK İZİN ÜCRETİ";
  const satir = (id: number, ay = 5) => bordroGetir(vt, firma, 2026, ay).satirlar.find((x) => x.personelId === id)!;

  it("kayıt: kart güncellenir; ihbar Tazminat Bordrosu'na, izin ücreti ücret bordrosuna girer; önizleme kayıtla aynı", () => {
    const id = personel();
    const o = cikisOnizle(vt, id, G);
    expect(satir(id).puantaj.odemeler).toEqual({});
    const h = cikisKaydet(vt, id, G);
    expect({ ...o, kayitli: true }).toEqual(h);
    const p = vt.tek<{ isten_cikis: string; cikis_nedeni: string }>("SELECT isten_cikis, cikis_nedeni FROM personel WHERE id = :id", { id })!;
    expect(p).toEqual({ isten_cikis: "2026-05-10", cikis_nedeni: "04" });
    const s = satir(id);
    expect(s.puantaj.primGunu).toBe(10);
    expect(s.puantaj.odemeler).toEqual({ [IZIN]: 833333 });
    expect(h.girdi.ihbarBordroyaYaz).toBe(false);
    const v = h.ihbar!.vergi!;
    expect(Number(v.gelirVergisi)).toBeGreaterThan(0);
    expect(Number(v.net)).toBeCloseTo(112000 - Number(v.gelirVergisi) - Number(v.damga), 2);
    expect(Number(h.toplamOdenecek)).toBeCloseTo(Number(h.kidem!.net) + Number(v.net) + Number(h.bordro!.netOdenecek), 2);
    cikisSil(vt, id);
    expect(cikisGetir(vt, id)).toBeNull();
    expect(vt.tek<{ isten_cikis: string | null }>("SELECT isten_cikis FROM personel WHERE id = :id", { id })!.isten_cikis).toBeNull();
  });

  it("ihbar ayrı bordroda ya da ücret bordrosunda: toplam vergi, net ve muhtasar aynı; ücret bordrosunun kendisi ihbardan etkilenmez", () => {
    const id = personel({ tc_kimlik_no: "10000000146" });
    puantajKaydet(vt, firma, 2026, 4, [{ personelId: id, puantaj: puantaj() }]);
    cikisKaydet(vt, id, { ...G, ihbarHak: false });
    const ihbarsiz = satir(id).sonuc as unknown as Record<string, string>;
    const ayri = cikisKaydet(vt, id, G);
    const sa = satir(id).sonuc as unknown as Record<string, string>;
    const ma = muhsgkVerisi(vt, firma, 2026, 5);
    const istisna = cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: true });
    const si = satir(id);
    const mi = muhsgkVerisi(vt, firma, 2026, 5);
    for (const a of ["brutToplam", "odenecekGv", "damga", "netOdenecek", "isciSgk"]) expect(sa[a], a).toBe(ihbarsiz[a]);
    expect(si.puantaj.odemeler).toEqual({ [IHBAR]: 11200000, [IZIN]: 833333 });
    expect((si.sonuc as unknown as { tazminat?: unknown }).tazminat).toBeUndefined();
    expect(istisna.ihbar!.vergi).toBeNull();
    expect(istisna.toplamOdenecek).toBe(ayri.toplamOdenecek);
    expect(Number(ayri.bordro!.gelirVergisi) + Number(ayri.ihbar!.vergi!.gelirVergisi)).toBeCloseTo(Number(istisna.bordro!.gelirVergisi), 2);
    expect((si.sonuc as unknown as Record<string, string>).devirMatrahSonra).toBe(sa.devirMatrahSonra);
    expect(ma).toEqual(mi);
  });

  it("istisna ihbar elle silinir, geri gelmez; istisna kalkınca satırdaki ihbar gider, izin kalır; elle yazılan farklı tutar geri almada kalır", () => {
    const hazirla = (degis: Record<string, number>) => {
      const id = personel({ ad: `Personel ${Math.random()}` });
      cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: true });
      const p = satir(id).puantaj;
      puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: { ...p, cikisElle: true, fm1Saat: "2", odemeler: { ...p.odemeler, ...degis } } }]);
      return id;
    };
    const sil = { [IHBAR]: 0 };
    let id = hazirla(sil);
    expect(satir(id).puantaj.odemeler).toEqual({ [IZIN]: 833333 });
    cikisSil(vt, id);
    expect(satir(id).puantaj.odemeler).toEqual({});
    expect(satir(id).puantaj.fm1Saat).toBe("2");
    for (const degis of [sil, { [IHBAR]: 100 }, {}]) {
      id = hazirla(degis);
      const h = cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: false });
      expect(satir(id).puantaj.odemeler).toEqual({ [IZIN]: 833333 });
      expect(h.ihbar!.vergi).not.toBeNull();
    }
    id = hazirla(sil);
    cikisKaydet(vt, id, G);
    expect(satir(id).puantaj.odemeler).toEqual({ [IZIN]: 833333 });
    cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: true });
    expect(satir(id).puantaj.odemeler[IHBAR]).toBe(11200000);
    id = hazirla(sil);
    cikisKaydet(vt, id, { ...G, cikisTarihi: "2026-06-10" });
    expect(satir(id)?.puantaj.odemeler ?? {}).toEqual({});
    expect(satir(id, 6).puantaj.odemeler[IZIN]).toBe(833333);
    id = hazirla({ [IHBAR]: 100 });
    cikisSil(vt, id);
    expect(satir(id).puantaj.odemeler).toEqual({ [IHBAR]: 100 });
  });

  it("Tazminat Bordrosu raporu ve finans: net kıdem + net ihbar tek ödeme; istisnada ihbar listede yok", () => {
    const id = personel(), ihbarsiz = personel({ ad: "Ayşe" });
    const h = cikisKaydet(vt, id, G);
    cikisKaydet(vt, ihbarsiz, { ...G, cikisKodu: "08" });
    const r = tazminatBordrosu(vt, null, 2026, 5);
    expect(r.satirlar).toHaveLength(2);
    const x = r.satirlar.find((s) => s.personel === "Ali Veli")!;
    expect(x).toMatchObject({ firma: "ACME", kidemBrut: h.kidem!.brut, kidemNet: h.kidem!.net, ihbarBrut: h.ihbar!.brut, ihbarGv: h.ihbar!.vergi!.gelirVergisi, ihbarNet: h.ihbar!.vergi!.net });
    expect(Number(x.toplamNet)).toBeCloseTo(Number(h.kidem!.net) + Number(h.ihbar!.vergi!.net), 2);
    expect(r.uyarilar.join(" ")).toContain("kilitli değil");
    expect(tazminatBordrosu(vt, firma, 2026, 6).satirlar).toEqual([]);
    const odeme = (ay: number) => { finansSenkronize(vt, firma, 2026, ay); return vt.tum<{ baslik: string; tutar_kurus: number }>("SELECT baslik, tutar_kurus FROM finans_odeme WHERE tur = 'TAZMINAT' ORDER BY id"); };
    const beklenen = Math.round(Number(x.toplamNet) * 100);
    // satır hiç kaydedilmemişken başka aydan da aynı net bulunur
    expect(odeme(6).map((o) => o.tutar_kurus)).toContain(beklenen);
    expect(odeme(5)).toEqual([{ baslik: "Kıdem ve İhbar Tazminatı — Ali Veli", tutar_kurus: beklenen }, { baslik: "Kıdem Tazminatı — Ayşe Veli", tutar_kurus: Math.round(Number(h.kidem!.net) * 100) }]);
    cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: true });
    const y = tazminatBordrosu(vt, null, 2026, 5);
    expect(y.satirlar.find((s) => s.personel === "Ali Veli")).toMatchObject({ ihbarBrut: "0.00", not: "İhbar ücret bordrosunda" });
  });

  it("kilitli ayda çıkış değiştirilemez; 1 yıldan kısa hizmette kıdem yok", () => {
    const id = personel({ ise_giris: "2026-01-01" });
    puantajKaydet(vt, firma, 2026, 1, [{ personelId: id, puantaj: puantaj() }]);
    donemKilitle(vt, firma, 2026, 1);
    expect(() => cikisKaydet(vt, id, { cikisTarihi: "2026-01-20", cikisKodu: "04" })).toThrow(/kilitli/);
    const h = cikisOnizle(vt, id, { cikisTarihi: "2026-03-20", cikisKodu: "04" });
    expect(h.kidem).toBeNull();
    expect(h.uyarilar.join(" ")).toContain("1 yıldan az");
    expect(h.ihbar!.gun).toBe(14);
  });

  it("kilitli ayda önizleme yanlış net göstermez; karttan çıkış tarihi tek başına silinemez", () => {
    const id = personel();
    for (const ay of [1, 2, 3, 4, 5]) { puantajKaydet(vt, firma, 2026, ay, [{ personelId: id, puantaj: puantaj() }]); donemKilitle(vt, firma, 2026, ay); }
    const o = cikisOnizle(vt, id, G);
    expect(o.bordro).toBeNull();
    expect(o.ihbar!.vergi).toBeNull();
    expect(o.uyarilar.join(" ")).toContain("bordrosu kilitli");
    const b = personel({ ad: "Ayşe" });
    cikisKaydet(vt, b, { ...G, cikisTarihi: "2026-06-10" });
    expect(() => personelGuncelle(vt, b, { isten_cikis: null, cikis_nedeni: null })).toThrow(/Çıkışı geri al/);
    donemKilitle(vt, firma, 2026, 6);
    expect(cikisOnizle(vt, b, { ...G, cikisTarihi: "2026-06-10" }).ihbar!.vergi).not.toBeNull(); // kayıtlı çıkış kilitli ayda da okunur
  });

  const plan = () => vt.tum<{ durum: string; tutar_kurus: number }>("SELECT durum, tutar_kurus FROM finans_odeme WHERE tur = 'TAZMINAT' ORDER BY id");
  const toplamKurus = (h: { kidem: { net: string } | null; ihbar: { vergi: { net: string } | null } | null }) => Math.round((Number(h.kidem?.net ?? 0) + Number(h.ihbar?.vergi?.net ?? 0)) * 100);

  it("finans: karşılığı kalmayan tazminat planı iptal edilir, geri gelince açılır; ödenmişse yalnız uyarı", () => {
    const id = personel({ ise_giris: "2026-01-02" }); // yalnız ihbar
    const tutar = toplamKurus(cikisKaydet(vt, id, G));
    finansSenkronize(vt, firma, 2026, 5);
    expect(plan()).toEqual([{ durum: "PLANLANDI", tutar_kurus: tutar }]);
    cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: true });
    expect(finansSenkronize(vt, firma, 2026, 5).farkUyarilari.join(" ")).toContain("plan iptal edildi");
    expect(plan()[0]!.durum).toBe("IPTAL");
    cikisKaydet(vt, id, { ...G, ihbarBordroyaYaz: false });
    finansSenkronize(vt, firma, 2026, 5);
    expect(plan()).toEqual([{ durum: "PLANLANDI", tutar_kurus: tutar }]);
    // elle iptal edilen plan kendiliğinden açılmaz
    vt.calistir("UPDATE finans_odeme SET durum = 'IPTAL' WHERE tur = 'TAZMINAT'");
    finansSenkronize(vt, firma, 2026, 5);
    expect(plan()[0]!.durum).toBe("IPTAL");
    vt.calistir("UPDATE finans_odeme SET durum = 'ODENDI', odenen_kurus = tutar_kurus WHERE tur = 'TAZMINAT'");
    cikisSil(vt, id);
    expect(finansSenkronize(vt, firma, 2026, 5).farkUyarilari.join(" ")).toContain("karşılığı kalmamış");
    expect(plan()[0]!.durum).toBe("ODENDI");
    // silinen kaydın numarası yeniden verilse de başka kişinin tazminatı ayrı planlanır
    cikisKaydet(vt, personel({ ad: "Ayşe", ise_giris: "2026-01-02" }), G);
    finansSenkronize(vt, firma, 2026, 5);
    expect(plan().map((x) => x.durum)).toEqual(["ODENDI", "PLANLANDI"]);
  });

  it.each([["2026-05-28", true], ["2026-05-28", false], ["2026-07-06", true], ["2026-07-06", false]] as const)("yeniden işe giriş (%s, satır kayıtlı: %s): eski çıkışın tazminatı, vergisi, matrahı ve ödemesi yerinde kalır", (giris, kayitli) => {
    const id = personel();
    if (kayitli) puantajKaydet(vt, firma, 2026, 5, [{ personelId: id, puantaj: puantaj() }]);
    const h = cikisKaydet(vt, id, G);
    const oku = () => {
      const s = bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.istenCikis === G.cikisTarihi)!.sonuc as Record<string, unknown>;
      expect(s.kalemler).toContainEqual(expect.objectContaining({ ad: "YILLIK İZİN ÜCRETİ" }));
      finansSenkronize(vt, firma, 2026, 5);
      return { tazminat: s.tazminat, devir: s.devirMatrahSonra, rapor: tazminatBordrosu(vt, firma, 2026, 5).satirlar, plan: plan() };
    };
    const once = oku(), damga = muhsgkVerisi(vt, firma, 2026, 5);
    expect(once.tazminat).toBeTruthy();
    yenidenIseGiris(vt, id, giris);
    expect(oku()).toEqual(once);
    expect(once.plan).toEqual([{ durum: "PLANLANDI", tutar_kurus: toplamKurus(h) }]);
    if (giris > "2026-06") expect(muhsgkVerisi(vt, firma, 2026, 5)).toEqual(damga);
    // aynı ay: yeni dönemin satırı ihbarı içeren matrahtan sürer, tazminat ikinci kez eklenmez
    else {
      const yeni = bordroGetir(vt, firma, 2026, 5).satirlar.find((x) => x.istihdamId === null)!;
      expect(Number(yeni.devirMatrah)).toBeCloseTo(Number(once.devir), 2);
      expect((yeni.sonuc as Record<string, unknown>).tazminat).toBeUndefined();
    }
  });

  it("muhasebe: ihbar arabuluculuktan ödenince vergisi maliyette kalır", () => {
    const id = personel({ ise_giris: "2026-01-02" });
    const h = cikisKaydet(vt, id, G);
    const a = ekle(vt, "arabuluculuk", { firma_id: firma, personel_id: id, basvuru_tarihi: "2026-05-25", anlasma_tarihi: "2026-05-28", durum: "ANLAŞMA" });
    vt.calistir("INSERT INTO arabuluculuk_kalem (arabuluculuk_id, yon, tur, ad, tutar_kurus) VALUES (:a, 'HAKEDİŞ', 'IHBAR', 'İhbar', 1000000)", { a });
    const vergi = Math.round((Number(h.ihbar!.vergi!.gelirVergisi) + Number(h.ihbar!.vergi!.damga)) * 100);
    expect(konsolideMaliyet(vt, firma, 2026, 5).tazminatlar.filter((t) => t.tur === "IHBAR").map((t) => t.toplamKurus).sort()).toEqual([1000000, vergi].sort());
  });
});
