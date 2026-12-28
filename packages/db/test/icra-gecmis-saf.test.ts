import { describe, expect, it } from "vitest";
import { aySutunu, dosyaNoAnahtari, dosyaNoAyir, gecmisCozumle, kurusaCevir, tarihCevir } from "../src/icra-gecmis-saf.js";

describe("haciz Excel çözümleyici (uydurma veri)", () => {
  it("ay sütunu başlıkları: yıllı, bitişik, çift boşluklu ve yılsız", () => {
    expect(aySutunu("2024 EKİM")).toEqual({ yil: 2024, ay: 10 });
    expect(aySutunu(" 2017NİSAN")).toEqual({ yil: 2017, ay: 4 });
    expect(aySutunu("2022  HAZİRAN")).toEqual({ yil: 2022, ay: 6 });
    expect(aySutunu("TEMMUZ")).toEqual({ yil: null, ay: 7 });
    expect(aySutunu("KALAN BORÇ")).toBeNull();
    expect(aySutunu("AD SOYADI")).toBeNull();
  });

  it("dosya no ve daire ayrılır; anahtar eki yok sayar", () => {
    expect(dosyaNoAyir("İzmir 15. İcra Müdürlüğü 2026/7376 E.")).toEqual({ icraDairesi: "İzmir 15. İcra Müdürlüğü", dosyaNo: "2026/7376 E." });
    expect(dosyaNoAyir("Örnek İcra Dairesi")).toEqual({ icraDairesi: "Örnek İcra Dairesi", dosyaNo: null });
    expect(dosyaNoAnahtari("2026/07376 E.")).toBe(dosyaNoAnahtari("2026 / 7376"));
    expect(dosyaNoAnahtari("yok")).toBe("");
  });

  it("tutar ve tarih dönüşümü", () => {
    expect(kurusaCevir(313.65)).toBe(31365);
    expect(kurusaCevir(4238.06)).toBe(423806);
    expect(kurusaCevir("1.234,50")).toBe(123450);
    expect(kurusaCevir("abc")).toBeNull();
    expect(tarihCevir(46290)).toBe("2026-09-25");
    expect(tarihCevir("05.12.2026")).toBe("2026-12-05");
  });

  it("satırlar dosyaya çevrilir: nafaka, yılsız aylar (2016), eksik borç, boş satır ve hata", () => {
    const basliklar = ["Sıra No:", "AD SOYADI", "İCRA  BİLGİLERİ", "", "Sicil No", "BORÇ MİKTARI", "TEMMUZ", "2017 OCAK", "2017 ŞUBAT", "KALAN BORÇ"];
    const r = gecmisCozumle("S", {
      basliklar,
      satirlar: [
        { no: 2, h: [1, "Kişi A", "Örnek 1. İcra 2016/5 E.", "ALACAKLI", 12, 1000, 100, 200.5, null, 700] },
        { no: 3, h: [null, "Kişi B", "Örnek 2. İcra 2017/9 E.", "NAFAKA", null, 313.65, null, 313.65, 313.65, null] },
        { no: 4, h: [null, null, null, null, null, null, null, null, null, null] },
        { no: 5, h: [null, "", "Örnek 3. İcra 2018/1 E.", "ALACAKLI", null, 50, null, null, null, null] },
        { no: 6, h: [null, "Kişi C", "Örnek 4. İcra", "ALACAKLI", null, "abc", "x", -5, 0, null] },
      ],
    });
    expect(r.genel).toEqual([]);
    expect(r.dosyalar).toHaveLength(4);
    const [a, b, bos, c] = r.dosyalar;
    expect(a).toMatchObject({ ad: "Kişi A", sicil: "12", tur: "HACİZ", dosyaNo: "2016/5 E.", toplamBorcKurus: 100_000 });
    expect(a!.kesintiler).toEqual([{ donem: "2016-07", tutarKurus: 10_000 }, { donem: "2017-01", tutarKurus: 20_050 }]);
    expect(b).toMatchObject({ tur: "NAFAKA", alacakli: null });
    expect(b!.kesintiler.map((x) => x.donem)).toEqual(["2017-01", "2017-02"]);
    expect(bos).toMatchObject({ hata: "Ad soyad boş" });
    expect(c!.uyarilar.join("|")).toMatch(/Borç miktarı sayı değil.*sayı değil.*eksi tutar/);
    expect(c!.kesintiler).toEqual([]);
  });

  it("zorunlu sütun yoksa genel hata verir, satır üretmez", () => {
    const r = gecmisCozumle("S", { basliklar: ["A", "B"], satirlar: [{ no: 2, h: [1, 2] }] });
    expect(r.dosyalar).toEqual([]);
    expect(r.genel.length).toBeGreaterThan(0);
  });
});
