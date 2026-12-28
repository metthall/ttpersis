import { describe, expect, it } from "vitest";
import { fteHesapla, golgeMi, pipelineHesapla, raporHesapla, threadSaat, type ThreadGirdi } from "../src/rpc/isa-hesap.js";

const t = (id: number, gorevId: number, dk: number, hacim: number, o: Partial<ThreadGirdi> = {}): ThreadGirdi =>
  ({ id, kod: `P-LD-01-T0${id}`, ad: `Thread ${id}`, gorevId, suresDk: dk, hacim, sinif: "KD", otomasyon: "DUSUK", maddeId: 10 + id, surecId: 1, ...o });

describe("iş analizi hesapları (uydurma veri)", () => {
  it("saat ve FTE", () => {
    expect(threadSaat({ suresDk: 6, hacim: 1000 })).toBe(100);
    expect(fteHesapla(150)).toBe(1);
    expect(fteHesapla(75, 150)).toBe(0.5);
    expect(fteHesapla(10, 0)).toBe(0);
  });
  it("rapor: doluluk kişi sayısına göre, gölge iş, değer ve otomasyon payı", () => {
    const r = raporHesapla(
      [t(1, 1, 6, 1000), t(2, 1, 3, 1000, { sinif: "KDS", otomasyon: "YUKSEK", maddeId: null }), t(3, 2, 60, 10, { sinif: "IG" })],
      [{ id: 1, kod: "LD-MK", ad: "Görev A", kisi: 1 }, { id: 2, kod: "LD-ST", ad: "Görev B", kisi: 0 }, { id: 3, kod: "LD-XX", ad: "Boş", kisi: 2 }],
    );
    expect(r.ozet).toMatchObject({ thread: 3, saat: 160, golgeSayi: 1, golgeSaat: 50, kdsSaat: 50, yuksekOtomasyonSaat: 50 });
    expect(r.ozet.kdsPay).toBeCloseTo(50 / 160);
    expect(r.gorevler.map((g) => g.kod)).toEqual(["LD-MK", "LD-ST"]); // thread'siz görev listelenmez
    expect(r.gorevler[0]!.doluluk).toBeCloseTo(150 / 150);
    expect(r.gorevler[1]!.doluluk).toBeNull(); // kişi sayısı yok → doluluk hesaplanamaz
    expect(r.golge[0]).toMatchObject({ kod: "P-LD-01-T02", gorev: "Görev A" });
    expect(golgeMi(t(9, 1, 1, 1, { maddeId: null }))).toBe(true);
  });
  it("pipeline: devir ve bekleme", () => {
    const p = pipelineHesapla([
      { sira: 2, etiket: "B", birimId: 20, beklemeSaat: 24 }, { sira: 1, etiket: "A", birimId: 10, beklemeSaat: 0 },
      { sira: 3, etiket: "C", birimId: 20, beklemeSaat: 5 }, { sira: 4, etiket: "D", birimId: null, beklemeSaat: 2 },
    ]);
    expect(p.adimlar.map((a) => a.etiket)).toEqual(["A", "B", "C", "D"]);
    expect(p).toMatchObject({ adimSayisi: 4, devirSayisi: 1, toplamBeklemeSaat: 31 });
    expect(p.enUzunBeklemeler[0]!.etiket).toBe("B");
  });
});
