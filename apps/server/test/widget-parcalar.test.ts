import { describe, expect, it } from "vitest";
import { yeniParca, yeniTasarim, tasarimSema } from "../../desktop/src/shared/widget-tasarim";
import { ornekParcalar, parcaYuzdesi } from "../../desktop/src/shared/widget-parcalar";
import { kaynakSatirlari, tasarimAnahtarlari } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/tasarim-veri";
import type { WidgetBaglami } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/tipler";
import { duzenSema } from "../src/rpc/ana-widget";
import { parcaMetni } from "../../desktop/src/renderer/src/sayfalar/ana-sayfa/parca-bicim";

const tasarim = () => { const t = yeniTasarim(); t.sekmeler[0] = { ...t.sekmeler[0]!, sablon: "serbest", parcalar: ornekParcalar("giris") }; return t; };
describe("parçalı widget", () => {
  it("sabit ve veri paydasını doğru para biriminde, ön ek ve işaretle biçimler", () => {
    const p = { ...yeniParca("oran"), kaynak: "odeme" as const, metrik: "tutarKurus", hedef: 2000, onEk: "Hedef ", isaret: true };
    expect(parcaMetni(p, 1000, p.hedef)).toBe("Hedef +10,00 ₺ / 20,00 ₺");
    expect(parcaMetni({ ...p, payda: "odenenKurus" }, -1000, 2000)).toBe("Hedef -10,00 ₺ / 20,00 ₺");
    expect(parcaMetni(p, null, null)).toBe("Hedef — / —");
  });
  it("iki örneği ortak kayıt sözleşmesinde konum, renk ve alanlarıyla korur", () => {
    for (const tip of ["kilit", "giris"] as const) {
      const t = tasarim(); t.sekmeler[0]!.parcalar = ornekParcalar(tip);
      const oge = { oid: "yerlesim", wid: "tasarim", w: 8, h: 4, ayar: { izgaraSurumu: 2, tasarimId: "ortak", tasarim: t } };
      expect(duzenSema.parse([{ profil: "yonetici", duzen: [oge], notMetin: "" }])[0]!.duzen[0]).toEqual(oge);
    }
    const eski = yeniTasarim(); expect(tasarimSema.parse(eski)).toEqual(eski);
  });
  it("sınır dışını, çakışmayı, mükerrer kimliği, yabancı alanı ve karma birimi reddeder", () => {
    const t = tasarim(), p = yeniParca();
    for (const parcalar of [[{ ...p, x: 11 }], [p, { ...p, id: "b" }], [p, { ...p, y: 4 }], [{ ...p, metrik: "__proto__" }], [{ ...p, payda: "constructor" }], [{ ...p, kaynak: "departman", metrik: "kisi", payda: "maliyetKurus" }], Array.from({ length: 25 }, (_, i) => ({ ...p, id: String(i) })), []]) {
      expect(tasarimSema.safeParse({ ...t, sekmeler: [{ ...t.sekmeler[0], parcalar }] }).success).toBe(false);
    }
  });
  it("parçaların izinli verisini ister; paydanın ücret iznini de denetler", () => {
    const t = tasarim(); t.sekmeler[0]!.parcalar = [
      { ...yeniParca(), kaynak: "norm", metrik: "fiili" },
      { ...yeniParca(), x: 4, kaynak: "departman", metrik: "kisi", payda: "maliyetKurus" },
      { ...yeniParca("metin"), x: 8, kaynak: "tesvik", metrik: "tutarKurus" },
    ];
    expect(tasarimAnahtarlari(t, (i) => ["puantaj.oku", "lokasyon.oku", "model.oku"].includes(i))).toEqual(["normKadro"]);
    expect(tasarimAnahtarlari(t, () => true)).toEqual(["normKadro", "veriModeli"]);
    expect(tasarimAnahtarlari(t, () => false)).toEqual([]);
  });
  it("örnekteki 3/4, yüzde75 ve +36/−21 Net+15 verisini firma ve döneme göre üretir", () => {
    const firmalar = Array.from({ length: 4 }, (_, i) => ({ firmaId: i + 1, kisi: 25, durum: i < 3 ? "KİLİTLİ" : "AÇIK", giris: 9, cikis: i === 0 ? 6 : 5 }));
    const b = { donem: { yil: 2027, ay: 1 }, firma: null, ozet: { yil: 2027, ay: 1, firmalar } } as unknown as WidgetBaglami;
    expect(kaynakSatirlari("kartOzet", b)?.[0]).toMatchObject({ kilitli: 3, toplamFirma: 4, acik: 1, kilitYuzde: 75, giris: 36, cikis: 21, net: 15, devirYuzde: 21 });
    b.firma = { id: 4 } as WidgetBaglami["firma"];
    expect(kaynakSatirlari("kartOzet", b)?.[0]).toMatchObject({ kilitli: 0, toplamFirma: 1, giris: 9, cikis: 5, net: 4 });
    b.donem.ay = 2; expect(kaynakSatirlari("kartOzet", b)).toBeNull();
    b.donem.ay = 1; b.ozet!.firmalar = []; expect(kaynakSatirlari("kartOzet", b)).toEqual([]);
  });
  it("aktif olmayan firmayı kilit paydasına katmaz; sıfır personelde oran uydurmaz", () => {
    const b = { donem: { yil: 2027, ay: 1 }, firma: null, ozet: { yil: 2027, ay: 1, firmalar: [{ firmaId: 1, kisi: 0, durum: "KİLİTLİ", giris: 0, cikis: 0 }] } } as unknown as WidgetBaglami;
    expect(kaynakSatirlari("kartOzet", b)?.[0]).toMatchObject({ toplamFirma: 0, kilitli: 0, kilitYuzde: null, devirYuzde: null });
    expect(parcaYuzdesi(3, 4)).toBe(75);
    expect(parcaYuzdesi(5, 4)).toBe(125);
    expect(parcaYuzdesi(-1, 4)).toBe(-25);
    for (const [a, b] of [[1, 0], [null, 2], [1, null], [1, -1], [Infinity, 2]]) expect(parcaYuzdesi(a!, b!)).toBeNull();
  });
});
