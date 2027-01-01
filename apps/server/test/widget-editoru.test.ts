import { describe, expect, it } from "vitest";
import { tasarimSema, yeniTasarim } from "../../desktop/src/shared/widget-tasarim";
import { duzenSema } from "../src/rpc/ana-widget.js";
import { boyutHesapla, cakismaCoz, cakisiyorMu, izgaraGoc, yerlesimiTamamla } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/izgara";
import { gostergeDegeri, kaynakSatirlari, satirlariSuz, tasarimAnahtarlari } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/tasarim-veri";
import type { WidgetBaglami } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/tipler";
import { ROL_PROFILLERI, yeniOge } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/katalog";

describe("widget editörü", () => {
  it("hazır profilleri yeni ölçekte üretir, yeni kartın ölçüsünü ikinci kez büyütmez", () => {
    expect(ROL_PROFILLERI[0]!.ogeler[0]).toMatchObject({ w: 6, h: 4, ayar: { izgaraSurumu: 2 } });
    expect(yeniOge("tasarim", 24, 16)).toMatchObject({ w: 24, h: 16 });
    for (const p of ROL_PROFILLERI) for (const o of p.ogeler) expect(izgaraGoc(o)).toBe(o);
  });
  it("eski koordinatları bir defa dönüştürür; fiziksel yüksekliği ve boşlukları korur", () => {
    const eski = { oid: "a", w: 3, h: 2, x: 7, y: 3, ayar: { baslik: "Özet" } };
    const yeni = izgaraGoc(eski);
    expect(yeni).toMatchObject({ w: 6, h: 8, x: 13, y: 9, ayar: { baslik: "Özet", izgaraSurumu: 2 } });
    expect(yeni.h * 25 + (yeni.h - 1) * 12).toBe(eski.h * 136 + (eski.h - 1) * 12);
    expect(izgaraGoc(yeni)).toBe(yeni);
    expect(eski.w).toBe(3);
  });
  it("24 sütunda 2 sütunluk kartları ve 3 satırdan büyük yükseklikleri destekler", () => {
    const liste = yerlesimiTamamla([{ oid: "a", w: 2, h: 8, x: 23, y: 1 }, { oid: "b", w: 2, h: 8, x: 23, y: 9 }]);
    const sonuc = cakismaCoz(liste, "a", { h: 12 });
    expect(sonuc.find((s) => s.oid === "a")).toMatchObject({ x: 23, h: 12 });
    expect(cakisiyorMu(sonuc[0]!, sonuc[1]!)).toBe(false);
    expect(boyutHesapla({ left: 0, top: 0, width: 1200 }, 0, 0, 2000, 2000, 23, 2, 3)).toEqual({ w: 2, h: 40 });
  });
  it("tasarımı, sekmeleri ve yeni ölçüleri kayıt sözleşmesinde korur", () => {
    const tasarim = yeniTasarim();
    tasarim.sekmeler.push({ ...tasarim.sekmeler[0]!, id: "ikinci", ad: "Eğilim", kaynak: "trend", sablon: "cizgi", metrikler: ["kisi"] });
    const oge = { oid: "a", wid: "tasarim", w: 24, h: 20, x: 1, y: 9, ayar: { izgaraSurumu: 2, tasarim } };
    expect(duzenSema.parse([{ profil: "yonetici", duzen: [oge], notMetin: "" }])[0].duzen[0]).toEqual(oge);
    expect(duzenSema.safeParse([{ profil: "yonetici", duzen: [{ ...oge, x: 2 }] }]).success).toBe(false);
    expect(duzenSema.safeParse([{ profil: "yonetici", duzen: [{ ...oge, ayar: { tasarim } }] }]).success).toBe(false);
  });
  it("yanlış alanları, tekrarlı sekmeleri, karma birimleri ve takvimsiz tarih şablonunu reddeder", () => {
    const t = yeniTasarim();
    const s = t.sekmeler[0]!;
    for (const yama of [{ metrikler: ["__proto__"] }, { metrikler: ["kisi", "kisi"] }, { sablon: "takvim" }, { kaynak: "trend", sablon: "cubuk", metrikler: ["kisi", "netOdenecekKurus"] }]) {
      expect(tasarimSema.safeParse({ ...t, sekmeler: [{ ...s, ...yama }] }).success).toBe(false);
    }
    expect(tasarimSema.safeParse({ ...t, sekmeler: [s, s] }).success).toBe(false);
    expect(tasarimSema.safeParse({ ...t, sekmeler: [{ ...s, metrikler: ["constructor"] }] }).success).toBe(false);
  });
  it("yalnız izinli sekmelerin veri anahtarlarını ister; not için veri istemez", () => {
    const t = yeniTasarim();
    t.sekmeler = [{ ...t.sekmeler[0]!, kaynak: "norm", metrikler: ["fiili"] }, { ...t.sekmeler[0]!, id: "b", kaynak: "tesvik", metrikler: ["tutarKurus"] }];
    expect(tasarimAnahtarlari(t, (i) => ["puantaj.oku", "lokasyon.oku"].includes(i))).toEqual(["normKadro"]);
    t.sekmeler[0]!.sablon = "not";
    expect(tasarimAnahtarlari(t, () => false)).toEqual([]);
  });
  it("KPI toplamını gösterim limitiyle kesmez; boş ve gizli tutarı sıfır yapmaz", () => {
    const s = { ...yeniTasarim().sekmeler[0]!, limit: 1, filtre: "şube" };
    const rows = [{ unvan: "Şube A", kisi: 2 }, { unvan: "Şube B", kisi: 3 }, { unvan: "Merkez", kisi: 20 }];
    expect(gostergeDegeri(satirlariSuz(rows, s), "kisi", "firmalar")).toBe(5);
    expect(gostergeDegeri([], "kisi", "firmalar")).toBeNull();
    expect(gostergeDegeri([{ tutarKurus: null }], "tutarKurus", "tesvik")).toBeNull();
    expect(gostergeDegeri([{ tutarKurus: 101 }, { tutarKurus: 202 }], "tutarKurus", "tesvik")).toBe(303);
    expect(gostergeDegeri([{ yil: 2026, ay: 12, kisi: 10 }, { yil: 2026, ay: 11, kisi: 99 }], "kisi", "trend")).toBe(10);
  });
  it("firma özeti farklı döneme aitse eski sayıları göstermez", () => {
    const b = { donem: { yil: 2027, ay: 1 }, ozet: { yil: 2026, ay: 12, firmalar: [{ firmaId: 1, kisi: 99 }] }, firma: null } as unknown as WidgetBaglami;
    expect(kaynakSatirlari("firmalar", b)).toBeNull();
    b.ozet!.yil = 2027; b.ozet!.ay = 1;
    expect(kaynakSatirlari("firmalar", b)).toEqual([{ firmaId: 1, kisi: 99 }]);
    b.firma = { id: 2 } as WidgetBaglami["firma"];
    expect(kaynakSatirlari("firmalar", b)).toEqual([]);
  });
  it("60 büyük kart kapasite sınırında çakışmaz; son satırda büyütme taşmaz", () => {
    const liste = yerlesimiTamamla(Array.from({ length: 60 }, (_, i) => ({ oid: String(i), w: 24, h: 40 })));
    expect(liste.at(-1)).toMatchObject({ x: 1, y: 2361, h: 40 });
    for (let i = 0; i < liste.length; i++) for (let j = i + 1; j < liste.length; j++) expect(cakisiyorMu(liste[i]!, liste[j]!)).toBe(false);
    const kenar = cakismaCoz([{ oid: "a", x: 1, y: 3198, w: 24, h: 3 }, { oid: "b", x: 1, y: 3195, w: 24, h: 3 }], "b", { h: 40 });
    expect(cakisiyorMu(kenar[0]!, kenar[1]!)).toBe(false);
    expect(kenar.every((o) => o.y + o.h - 1 <= 3200)).toBe(true);
  });
});
