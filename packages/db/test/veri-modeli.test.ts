import { describe, expect, it } from "vitest";
import { Veritabani } from "../src/veritabani.js";
import { FONKSIYONLAR, cozumle, imzaKonumu } from "../src/olcu-dili.js";
import {
  ModelHatasi, OlcuHatasi, gorunurModelTablolari, ifadeDerle, kullanilabilirAlanlar, pivotla, sayfaSuzgecleri, sorguDerle,
} from "../src/veri-modeli.js";

describe("ölçü dili (saf)", () => {
  it("kıdem SQL ifadesi 2027 için NULL, 2026 için mevcut tavanı döndürür", () => {
    const vt = new Veritabani(":memory:", { kullanici: "test" });
    try {
      for (const [donem, beklenen] of [["2026-12", 73729.87], ["2027-01", null]] as const) {
        const d = ifadeDerle(`KIDEM_TAVANI("${donem}")`, "bordro");
        expect(vt.tek<{ v: number | null }>(`SELECT ${d.sql} AS v`, d.parametreler)?.v).toBe(beklenen);
      }
    } finally { vt.kapat(); }
  });
  it("katalog: 70+ fonksiyon, adlar tekil, her örnek ayrıştırılır", () => {
    expect(FONKSIYONLAR.length).toBeGreaterThanOrEqual(70);
    expect(new Set(FONKSIYONLAR.map((f) => f.ad)).size).toBe(FONKSIYONLAR.length);
    for (const f of FONKSIYONLAR) expect(() => cozumle(f.ornek), f.ad).not.toThrow();
  });

  it("her fonksiyon örneği kendi kaynağında derlenir", () => {
    const kaynak = (o: string) => (/\[izin\./.test(o) ? "izin" : /\[finans\./.test(o) ? "finans" : "bordro");
    for (const f of FONKSIYONLAR) expect(() => ifadeDerle(f.ornek, kaynak(f.ornek)), `${f.ad}: ${f.ornek}`).not.toThrow();
  });

  it("hata yerleri ve mesajlar", () => {
    const hata = (ifade: string, kaynak = "izin") => { try { ifadeDerle(ifade, kaynak); } catch (e) { return e as OlcuHatasi; } throw new Error("hata beklenirdi"); };
    expect(hata("TOPLAM([izin.gun]").message).toMatch(/kapanmamış/);
    expect(hata("TOPLAMA([izin.gun])").message).toMatch(/Bilinmeyen fonksiyon: TOPLAMA/);
    expect(hata("TOPLAMA([izin.gun])").bas).toBe(0);
    expect(hata("TOPLAM(TOPLAM([izin.gun]))").message).toMatch(/iç içe/);
    expect(hata("TOPLAM([izin.gun], 2)").message).toMatch(/;/);
    expect(hata("BÖL(1)").message).toMatch(/2–3 parametre/);
    expect(hata("YUVARLA(TOPLAM([izin.gun]); [izin.gun])").message).toMatch(/sabit/);
    expect(hata("TOPLAM([izin.gun]); DROP TABLE izin").message).toMatch(/Beklenmeyen: ;/);
  });

  it("metinler parametre olur, SQL'e gömülmez", () => {
    const d = ifadeDerle(`SAY_EĞER([izin.tur] = "x' OR 1=1 --")`, "izin");
    expect(d.sql).not.toContain("OR 1=1");
    expect(Object.values(d.parametreler)).toEqual(["x' OR 1=1 --"]);
  });

  it("bölme sıfıra karşı güvenli (PostgreSQL hata vermez, boş döner)", () => {
    expect(ifadeDerle("TOPLAM([izin.gun]) / TEKİL([izin.kisi])", "izin").sql).toContain("NULLIF(");
  });

  it("imza konumu (editör ipucu)", () => {
    expect(imzaKonumu("TOPLAM_EĞER([izin.gun]; ", 24)).toEqual({ ad: "TOPLAM_EĞER", indeks: 1 });
    expect(imzaKonumu('EĞER(VE(1; 2); "a;b"; ', 21)).toEqual({ ad: "EĞER", indeks: 2 });
    expect(imzaKonumu("1 + 2", 5)).toBeNull();
  });
});

describe("veri modeli (saf)", () => {
  it("kaynağa göre alanlar: boyutlar ilişkilerden gelir, ölçüler yalnız kaynağın", () => {
    const ids = kullanilabilirAlanlar("izin").map((a) => a.id);
    expect(ids).toContain("personel.departman");
    expect(ids).not.toContain("personel.ucret");
    expect(ids).not.toContain("bordro.yil");
  });

  it("yalnız gereken tablolar birleşir; firma kapsamı olgu tablosunun firma ifadesinde", () => {
    const d = sorguDerle({ kaynak: "izin", boyutlar: ["personel.departman"], olculer: [{ alan: "izin.gun", toplama: "toplam" }] }, 7);
    expect(d.sql).toContain("LEFT JOIN personel p");
    expect(d.sql).not.toContain("lokasyon");
    expect(d.sql).toContain("ip.firma_id = ANY(:firmalar)");
    expect(d.parametreler.firmalar).toEqual([7]);
  });

  it("yetki: izni olmayan tablo ve alan görünmez, sorguda reddedilir", () => {
    const izinsiz = (i: string) => i !== "alan.ucret";
    const ids = kullanilabilirAlanlar("bordro", izinsiz).map((a) => a.id);
    expect(ids).toContain("bordro.kisi");
    expect(ids).not.toContain("bordro.net");
    expect(() => sorguDerle({ kaynak: "bordro", boyutlar: [], olculer: [{ alan: "bordro.net", toplama: "toplam" }] }, null, undefined, { izin: izinsiz })).toThrow(/kullanılamaz/);
    expect(gorunurModelTablolari((i) => i === "personel.oku").map((t) => t.id)).toEqual(["personel"]);
    expect(() => sorguDerle({ kaynak: "finans", boyutlar: ["finans.tur"], olculer: [] }, null, undefined, { izin: () => false })).toThrow(/kaynak/);
    // ölçü dilinde de yetkisiz alan çözülmez
    expect(() => ifadeDerle("TOPLAM([bordro.net])", "bordro", undefined, izinsiz)).toThrow();
  });

  it("geçersiz girdiler reddedilir, kullanıcı SQL yazamaz", () => {
    expect(() => ifadeDerle("[izin.gun]; DROP TABLE izin", "izin")).toThrow(ModelHatasi);
    expect(() => ifadeDerle("[personel.ucret] * 2", "izin")).toThrow(/kullanılamayan/);
    expect(() => sorguDerle({ kaynak: "sube", boyutlar: ["sube.ad"], olculer: [] }, null)).toThrow(/kaynak/);
    expect(() => sorguDerle({ kaynak: "izin", boyutlar: ["bordro.yil"], olculer: [] }, null)).toThrow(/kullanılamaz/);
    const d = sorguDerle({ kaynak: "izin", boyutlar: ["izin.tur"], olculer: [], filtreler: [{ alan: "izin.tur", op: "esit", deger: "x' OR 1=1 --" }] }, null);
    expect(d.sql).not.toContain("OR 1=1");
    expect(Object.values(d.parametreler)).toContain("x' OR 1=1 --");
  });

  it("pivot ve sayfa süzgeçleri", () => {
    const p = pivotla({
      kolonlar: [
        { anahtar: "b0", ad: "Dept", tur: "boyut", veriTuru: "metin" },
        { anahtar: "s0", ad: "Ay", tur: "boyut", veriTuru: "metin", sutun: true },
        { anahtar: "o0", ad: "Net", tur: "olcu", veriTuru: "para" },
      ],
      satirlar: [{ b0: "A", s0: "01", o0: 1 }, { b0: "A", s0: "02", o0: 2 }, { b0: "B", s0: "01", o0: 3 }],
    });
    expect(p.kolonlar.map((k) => k.ad)).toEqual(["Dept", "01", "02"]);
    expect(p.satirlar).toEqual([{ b0: "A", p0_o0: 1, p1_o0: 2 }, { b0: "B", p0_o0: 3, p1_o0: null }]);
    const s = sayfaSuzgecleri({ kaynak: "izin", boyutlar: ["izin.tur"], olculer: [] }, 2026, [{ alan: "avans.donem", op: "esit", deger: "2026-01" }]);
    expect(s.uygulanmayan).toEqual(["Kesinti dönemi"]);
    expect(s.sorgu.filtreler).toEqual([{ alan: "izin.yil", op: "esit", deger: 2026 }]);
  });
});
